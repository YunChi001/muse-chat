/// 拟人回复引擎（移植自 src/engine/queue.ts + chatEngine.ts）：
///   发送 → 去抖 1.4s（期间再发会重新计时、并打断正在生成的回复）→ 选发言者 →
///   流式：思考块实时增长 → 正文按换行切成多条气泡逐条出现 → 执行动作标签 → 偶尔提取记忆。
library;

import 'dart:async';
import 'dart:convert';

import '../data/chat_store.dart';
import '../data/models.dart';
import '../data/settings.dart';
import 'actions.dart';
import 'agent_hub.dart';
import 'jobs.dart';
import 'llm.dart';
import 'prompt.dart';
import 'splitter.dart';
import 'stickers.dart';

class ReplyEngine {
  ReplyEngine({required this.store, required this.settings, required this.agents});
  final ChatStore store;
  final Settings settings;
  final AgentHub agents;

  /// 测试可替换模型客户端
  OpenAiClient Function(String? model)? clientFactory;

  /// 「正在一起听」描述（音乐服务提供）
  String? Function()? nowPlaying;

  final Map<String, Timer> _debounce = {};
  final Map<String, int> _gen = {};

  /// 测试可调
  Duration debounce = const Duration(milliseconds: 1400);

  /// 用户发了消息：重新计时，并打断该会话正在进行的回复。
  void onUserMessage(String convId) {
    _gen[convId] = (_gen[convId] ?? 0) + 1;
    _debounce[convId]?.cancel();
    _debounce[convId] = Timer(debounce, () => runTurn(convId));
  }

  void cancel(String convId) {
    _gen[convId] = (_gen[convId] ?? 0) + 1;
    _debounce[convId]?.cancel();
    store.state(convId).typing.value = const LiveTyping();
  }

  Future<void> runTurn(String convId) async {
    final conv = store.conv(convId);
    if (conv == null) return;
    final gen = _gen[convId] ?? 0;
    final speakers = conv.memberIds.map((id) => store.characters[id]).whereType<Character>().toList();
    for (final c in speakers) {
      if ((_gen[convId] ?? 0) != gen) return;
      if (c.agent != null) {
        await agents.userTurn(conv, c);
      } else {
        await _llmTurn(conv, c, gen);
      }
    }
    unawaited(_maybeExtractMemory(conv));
  }

  bool _stale(String convId, int gen) => (_gen[convId] ?? 0) != gen;

  Future<void> _llmTurn(Conversation conv, Character c, int gen) async {
    final s = await store.load(conv.id);
    final userName = settings.userName;
    final mems = await store.memories(c.id);
    final names = {for (final ch in store.characters.values) ch.id: ch.name};
    final group = conv.isGroup;
    final sys = buildSystemPrompt(
      c: c,
      userName: userName,
      memories: mems,
      groupMembers: group ? conv.memberIds.map((id) => store.characters[id]).whereType<Character>().toList() : const [],
      innerThoughts: settings.innerThoughts,
      nowPlaying: nowPlaying?.call(),
      actions: actionsPrompt([
        ...store.extras.stickers.items.map((e) => e.name).where((n) => n.isNotEmpty),
        ...kBuiltinStickers.map((e) => e.name),
      ]),
    );
    final ctx = [ChatMsg('system', sys), ...buildContext(s.messages, c.id, names, group: group, userName: userName)];
    final client = clientFactory?.call(c.model) ?? settings.client(model: c.model);

    final start = DateTime.now();
    s.typing.value = LiveTyping(senderId: c.id, thinking: true, thinkingSince: start.millisecondsSinceEpoch);
    final turnId = newId('t');
    final splitter = StreamingSplitter(maxLen: 60, names: [c.name]);
    final think = ThinkParser();
    final reasoning = StringBuffer();
    final steps = <String>[];
    final actions = <Action>[];
    Message? live;
    Message? first;
    var thoughtDoneAt = 0;
    Timer? throttle;

    String thoughtText() {
      final a = reasoning.toString().trim(), b = think.thought.toString().trim();
      return [a, b].where((e) => e.isNotEmpty).join('\n');
    }

    Future<Message> ensureLive() async {
      if (live != null) return live!;
      final m = Message(
        id: newId('m'),
        convId: conv.id,
        senderId: c.id,
        content: '',
        createdAt: nowMs(),
        turnId: turnId,
        status: MsgStatus.sending,
      );
      if (first == null) {
        first = m;
        final t = thoughtText();
        if (t.isNotEmpty) m.thought = Thought(text: t, ms: 0, source: reasoning.isNotEmpty ? 'reasoning' : 'tag');
      }
      live = m;
      await store.addMessage(m);
      return m;
    }

    void refresh(Message m) {
      if (throttle?.isActive ?? false) return;
      throttle = Timer(const Duration(milliseconds: 33), () => store.updateMessage(m, persist: false));
    }

    Future<void> finalizeBubble(String raw) async {
      final (text, acts) = extractActions(raw);
      actions.addAll(acts);
      for (final a in acts) {
        steps.add(actionLabel(a));
      }
      if (text.isEmpty) return;
      final m = await ensureLive();
      m.content = text;
      m.status = MsgStatus.sent;
      await store.updateMessage(m, structural: true);
      live = null;
      s.typing.value = LiveTyping(senderId: c.id);
    }

    try {
      await for (final d in client.stream(ctx)) {
        if (_stale(conv.id, gen)) break;
        if (d.reasoning != null && d.reasoning!.isNotEmpty) {
          reasoning.write(d.reasoning);
          final m = first ?? await ensureLive();
          m.thought ??= Thought(source: 'reasoning');
          m.thought!.text = thoughtText();
          refresh(m);
        }
        if (d.content != null && d.content!.isNotEmpty) {
          final body = think.push(d.content!);
          if (think.thought.isNotEmpty && (first == null || first!.content.isEmpty)) {
            final m = first ?? await ensureLive();
            m.thought ??= Thought(source: 'tag');
            m.thought!.text = thoughtText();
            refresh(m);
          }
          if (body.isNotEmpty) {
            if (thoughtDoneAt == 0) {
              thoughtDoneAt = DateTime.now().millisecondsSinceEpoch;
              if (first?.thought != null) first!.thought!.ms = thoughtDoneAt - start.millisecondsSinceEpoch;
            }
            for (final b in splitter.push(body)) {
              await finalizeBubble(b);
            }
            final partial = stripPartialTags(splitter.partial);
            if (partial.isNotEmpty) {
              final m = await ensureLive();
              m.content = partial;
              refresh(m);
            }
          }
        }
      }
      if (!_stale(conv.id, gen)) {
        final tail = think.flush();
        for (final b in [...splitter.push(tail), ...splitter.end()]) {
          await finalizeBubble(b);
        }
      }
    } on LlmError catch (e) {
      await _error(conv, c, e.message);
    } on TimeoutException {
      await _error(conv, c, '连接超时，检查网络或 Base URL');
    } catch (e) {
      await _error(conv, c, '出错了：$e');
    } finally {
      throttle?.cancel();
      s.typing.value = const LiveTyping();
    }

    // 收尾：空的 live（只有思考或什么都没有）
    final l = live;
    if (l != null) {
      if (l.content.isEmpty && (l.thought == null || l.thought!.text.isEmpty)) {
        await store.removeMessage(l);
        if (first == l) first = null;
      } else {
        l.status = MsgStatus.sent;
        await store.updateMessage(l, structural: true);
      }
    }
    final f = first;
    if (f != null && f.thought != null) {
      if (f.thought!.ms == 0) f.thought!.ms = DateTime.now().difference(start).inMilliseconds;
      f.thought!.steps = steps;
      await store.updateMessage(f);
    }
    await _runActions(conv, c, actions, turnId);
  }

  Future<void> _error(Conversation conv, Character c, String msg) => store.addMessage(Message(
        id: newId('e'),
        convId: conv.id,
        senderId: c.id,
        content: msg,
        createdAt: nowMs(),
        status: MsgStatus.error,
        error: msg,
      ));

  Future<void> _runActions(Conversation conv, Character c, List<Action> acts, String turnId) async {
    for (final a in acts) {
      switch (a) {
        case RememberAction(:final content):
          await store.addMemory(MemoryItem(id: newId('mem'), characterId: c.id, content: content, createdAt: nowMs()));
        case StatusAction(:final text, :final emoji, :final minutes):
          c.status = UserStatus(
              kind: 'custom', text: text, emoji: emoji, until: minutes == null ? null : nowMs() + minutes * 60000);
          await store.upsertCharacter(c);
        case StickerAction(:final name):
          // 先找用户自己加的图片表情，再找内置团子
          final mine = store.extras.stickers.items.where((e) => e.name == name.trim()).firstOrNull;
          final st = stickerByName(name);
          await store.addMessage(Message(
              id: newId('m'),
              convId: conv.id,
              senderId: c.id,
              type: MsgType.sticker,
              content: mine?.name ?? st?.name ?? name,
              createdAt: nowMs(),
              turnId: turnId,
              extra: mine == null ? const {} : {'path': mine.path}));
        case NudgeAction():
          await store.addMessage(Message(
              id: newId('s'), convId: conv.id, senderId: 'system', type: MsgType.system, content: '${c.name} 拍了拍你', createdAt: nowMs()));
        case RemindAction(:final at, :final title):
          final hh = '${at.month}月${at.day}日 ${at.hour.toString().padLeft(2, '0')}:${at.minute.toString().padLeft(2, '0')}';
          // 真提醒：到点系统通知（旧版 lib/notify.ts 的原生版）
          if (at.isAfter(DateTime.now())) await addReminder(store, at: at, title: title, convId: conv.id, characterId: c.id);
          await store.addMessage(Message(
              id: newId('s'), convId: conv.id, senderId: 'system', type: MsgType.system, content: '${c.name} 帮你定了提醒：$hh $title', createdAt: nowMs()));
      }
    }
  }

  Future<void> _maybeExtractMemory(Conversation conv) async {
    if (conv.isGroup || settings.apiKey.isEmpty) return;
    final cid = conv.memberIds.firstOrNull;
    final c = cid == null ? null : store.characters[cid];
    if (c == null || c.agent != null) return;
    final s = store.state(conv.id);
    final key = 'memCursor.${conv.id}';
    final cursor = int.tryParse(await store.db.getKv(key) ?? '') ?? 0;
    final fresh = s.messages.where((m) => m.createdAt > cursor && !m.isSystem && m.status != MsgStatus.error).toList();
    if (fresh.length < 16) return;
    final transcript = fresh.map((m) => '${store.nameOf(m.senderId, settings.userName)}：${describeMessage(m)}').join('\n');
    final mems = await store.memories(c.id);
    final old = mems.where((m) => m.kind == 'summary').lastOrNull;
    try {
      final out = await settings.client().complete([ChatMsg('user', memoryPrompt(settings.userName, c.name, old?.content ?? '', transcript))]);
      final js = RegExp(r'\{[\s\S]*\}').firstMatch(out)?.group(0);
      if (js == null) return;
      final j = jsonDecode(js) as Map;
      for (final f in (j['facts'] as List? ?? const [])) {
        if (f is String && f.trim().isNotEmpty && !mems.any((m) => m.content == f.trim())) {
          await store.addMemory(MemoryItem(id: newId('mem'), characterId: c.id, content: f.trim(), createdAt: nowMs()));
        }
      }
      final sum = j['summary'];
      if (sum is String && sum.trim().isNotEmpty) {
        await store.addMemory(MemoryItem(
            id: old?.id ?? newId('sum'), characterId: c.id, kind: 'summary', content: sum.trim(), createdAt: nowMs()));
      }
      await store.db.setKv(key, '${fresh.last.createdAt}');
    } catch (_) {/* 后台任务，失败下次再试 */}
  }
}
