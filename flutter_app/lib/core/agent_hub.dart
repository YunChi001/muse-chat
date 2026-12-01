/// 外部 Agent（中继 / 手动桥接）接入，协议见 docs/PROTOCOL.md §6。
library;

import 'dart:async';
import 'dart:io';

import '../data/chat_store.dart';
import '../data/models.dart';
import '../data/settings.dart';
import 'prompt.dart';
import 'relay.dart';
import 'splitter.dart';

class AgentHub {
  AgentHub({required this.store, required this.settings});
  final ChatStore store;
  final Settings settings;
  final Map<String, RelayClient> _clients = {};
  final Map<String, String> _lastConv = {};
  final Map<String, Timer> _waiting = {};

  /// 启动时连接所有中继 Agent。
  void connectAll() {
    for (final c in store.characters.values) {
      if (c.agent?.kind == 'relay') connect(c);
    }
  }

  void connect(Character c) {
    final a = c.agent;
    if (a == null || a.kind != 'relay' || a.room == null || _clients.containsKey(c.id)) return;
    final client = RelayClient(
      base: a.base ?? kDefaultRelay,
      code: a.room!,
      since: a.since ?? '',
      onMessage: (m) => _incoming(c.id, m),
    );
    _clients[c.id] = client;
    client.connect();
  }

  void disconnect(String charId) => _clients.remove(charId)?.close();

  Future<Character> create({required String name, required String kind, String? base, String? persona}) async {
    final now = nowMs();
    final d = defaultCharacter();
    final c = Character(
      id: newId('agent_'),
      name: name.trim().isEmpty ? 'Muse' : name.trim(),
      avatar: 'preset:agent',
      persona: persona ?? '$name 是用户自己的个人 AI 助手，通过${kind == 'relay' ? '邀请码中继' : '手动桥接'}加入聊天。',
      style: d.style,
      createdAt: now,
      signature: kind == 'relay' ? '通过邀请码加入 · 无需 API Key' : '手动桥接',
      agent: AgentLink(kind: kind, room: kind == 'relay' ? genRoomCode() : null, base: normalizeBase(base), joinedAt: now, sentUpTo: now),
    );
    await store.upsertCharacter(c);
    if (kind == 'relay') connect(c);
    return c;
  }

  String invitePromptFor(Character c) => buildInvitePrompt(
      base: c.agent?.base ?? kDefaultRelay, code: c.agent?.room ?? '', agentName: c.name, userName: settings.userName, persona: c.persona);

  /// 轮到 Agent：中继 → 把没看过的消息 POST 到 -in；手动桥接 → 什么都不做。
  Future<void> userTurn(Conversation conv, Character c) async {
    final a = c.agent;
    if (a == null || a.kind != 'relay') return;
    final s = await store.load(conv.id);
    final since = a.sentUpTo ?? 0;
    final fresh = s.messages.where((m) => m.createdAt > since && m.senderId != c.id && !m.isSystem && !m.recalled).toList();
    if (fresh.isEmpty) return;
    _lastConv[c.id] = conv.id;
    connect(c);
    final client = _clients[c.id];
    if (client == null) return;
    final lines = <String>[];
    for (final m in fresh) {
      final who = store.nameOf(m.senderId, settings.userName);
      for (final at in m.attachments) {
        if (at.path != null) {
          final f = File(at.path!);
          if (await f.exists() && await f.length() <= 15 * 1024 * 1024) {
            final url = await client.publishFile(await f.readAsBytes(), at.name, caption: conv.isGroup ? '$who 发来' : '').catchError((_) => null);
            if (url != null) continue;
          }
        }
        lines.add(formatOutgoing(who, '[${at.kind.name}：${at.name}（未能上传）]'));
      }
      final text = m.attachments.isNotEmpty && m.content.isEmpty ? '' : describeMessage(m);
      if (text.isNotEmpty) lines.add(conv.isGroup || !m.isMe ? formatOutgoing(who, text) : text);
    }
    try {
      if (lines.isNotEmpty) await client.publish(lines.join('\n'));
      a.sentUpTo = fresh.last.createdAt;
      await store.upsertCharacter(c);
      s.typing.value = LiveTyping(senderId: c.id);
      _waiting[conv.id]?.cancel();
      _waiting[conv.id] = Timer(const Duration(seconds: 90), () {
        if (s.typing.value.senderId == c.id) s.typing.value = const LiveTyping();
      });
    } catch (e) {
      await store.addMessage(Message(
          id: newId('e'), convId: conv.id, senderId: c.id, content: '$e', status: MsgStatus.error, error: '$e', createdAt: nowMs()));
    }
  }

  Future<void> _incoming(String charId, RelayMessage m) async {
    final c = store.characters[charId];
    if (c == null) return;
    c.agent?.since = m.id;
    c.agent?.lastSeen = nowMs();
    await store.upsertCharacter(c);
    final convId = _lastConv[charId] ?? (await store.directWith(c)).id;
    await store.load(convId);
    store.state(convId).typing.value = const LiveTyping();
    _waiting.remove(convId)?.cancel();
    if (m.attachmentUrl != null) {
      final isImg = (m.attachmentType ?? '').startsWith('image/');
      await store.addMessage(Message(
        id: newId('m'),
        convId: convId,
        senderId: charId,
        type: isImg ? MsgType.media : MsgType.file,
        createdAt: nowMs(),
        attachments: [
          Attachment(id: newId('a'), kind: isImg ? AttachmentKind.image : AttachmentKind.file, name: m.attachmentName ?? '附件', url: m.attachmentUrl, mime: m.attachmentType ?? '')
        ],
      ));
    }
    if (m.text.trim().isNotEmpty) await deliverReply(convId, c, m.text);
  }

  /// Agent 回复（中继收到 / 手动粘贴）：识别 <think>、按换行切多气泡。
  Future<void> deliverReply(String convId, Character c, String raw) async {
    final (thought, body) = extractThink(raw);
    final bubbles = splitBubbles(body, names: [c.name]);
    final turn = newId('t');
    for (var i = 0; i < bubbles.length; i++) {
      await store.addMessage(Message(
        id: newId('m'),
        convId: convId,
        senderId: c.id,
        content: bubbles[i],
        createdAt: nowMs(),
        turnId: turn,
        thought: i == 0 && thought.isNotEmpty ? Thought(text: thought, source: 'tag') : null,
      ));
      if (i < bubbles.length - 1) await Future<void>.delayed(const Duration(milliseconds: 380));
    }
  }

  /// 手动桥接：复制给 Agent 的提示词（角色设定 + 最近上下文 + 最新消息）。
  String bridgePrompt(String convId, Character c) {
    final s = store.state(convId);
    final list = s.messages.where((m) => !m.recalled && (!m.isSystem || m.senderId == 'system-ctx')).toList();
    final recent = list.length > 30 ? list.sublist(list.length - 30) : list;
    final lines = recent.map((m) => '${m.senderId == c.id ? c.name : store.nameOf(m.senderId, settings.userName)}：${describeMessage(m)}');
    return '''请你以「${c.name}」的身份，继续下面这段手机聊天，回复「${settings.userName}」。
${c.persona.isNotEmpty ? '【你的人设】${c.persona}\n' : ''}【规则】像真人发消息：口语、短句，一次 1~4 条，每条一行；想展示内心想法就写在 <think>…</think> 里；不要 markdown。

【最近的聊天】
${lines.join('\n')}

请直接给出「${c.name}」接下来要发的消息：''';
  }

  void dispose() {
    for (final c in _clients.values) {
      c.close();
    }
    for (final t in _waiting.values) {
      t.cancel();
    }
  }
}
