/// 会话 / 消息 / 角色的内存状态 + 落库。
///
/// 细粒度通知：
///   - [ChatStore] 本身只在会话列表、角色变化时 notify（列表页监听）；
///   - 每个会话一个 [ConvState]：消息条数 / 顺序变化时 notify（聊天页 ListView 监听）；
///   - 每条消息一个 rev（ValueNotifier<int>）：流式追加文字只让那一条气泡重建。
library;

import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';

import '../core/prompt.dart';
import 'db.dart';
import 'extras.dart';
import 'models.dart';

String newId([String prefix = '']) {
  final r = Random();
  return '$prefix${DateTime.now().microsecondsSinceEpoch.toRadixString(36)}${r.nextInt(1 << 20).toRadixString(36)}';
}

int nowMs() => DateTime.now().millisecondsSinceEpoch;

class LiveTyping {
  const LiveTyping({this.senderId, this.thinking = false, this.thinkingSince = 0, this.tool});
  final String? senderId;
  final bool thinking;
  final int thinkingSince;
  final String? tool;
  bool get active => senderId != null;
}

class ConvState extends ChangeNotifier {
  ConvState(this.id);
  final String id;
  final List<Message> messages = [];
  final Map<String, ValueNotifier<int>> _rev = {};
  bool loaded = false;

  /// 「对方正在输入 / 思考中」
  final ValueNotifier<LiveTyping> typing = ValueNotifier(const LiveTyping());

  ValueNotifier<int> rev(String msgId) => _rev.putIfAbsent(msgId, () => ValueNotifier(0));

  void bump(String msgId) {
    final r = _rev[msgId];
    if (r != null) r.value++;
  }

  Message? byId(String id) {
    for (var i = messages.length - 1; i >= 0; i--) {
      if (messages[i].id == id) return messages[i];
    }
    return null;
  }

  void changed() => notifyListeners();

  @override
  void dispose() {
    for (final r in _rev.values) {
      r.dispose();
    }
    typing.dispose();
    super.dispose();
  }
}

class ChatStore extends ChangeNotifier {
  ChatStore(this.db);
  final AppDb db;

  /// 收藏 / 定时发送 / 提醒 / 日记 / 朋友圈 / 自定义表情（KV JSON 列表）。
  late final Extras extras = Extras(db);

  final Map<String, Character> characters = {};
  final List<Conversation> conversations = [];
  final Map<String, ConvState> _convs = {};

  /// 当前打开的会话（用于未读计数）
  String? openConvId;

  Future<void> init({required String userName}) async {
    for (final j in await db.allCharacterJson()) {
      final c = Character.fromJson(jsonDecode(j) as Map);
      characters[c.id] = c;
    }
    for (final j in await db.allConversationJson()) {
      conversations.add(Conversation.fromJson(jsonDecode(j) as Map));
    }
    if (!characters.containsKey(kDefaultCharacterId)) {
      final c = defaultCharacter();
      await upsertCharacter(c);
    }
    if (conversations.isEmpty) {
      final c = characters[kDefaultCharacterId]!;
      final conv = Conversation(id: 'c_muse', title: c.name, memberIds: [c.id], updatedAt: nowMs());
      await upsertConversation(conv);
      final lines = c.greeting.split('\n').where((e) => e.trim().isNotEmpty).toList();
      final turn = newId('t');
      for (var i = 0; i < lines.length; i++) {
        await addMessage(Message(
            id: newId('m'), convId: conv.id, senderId: c.id, content: lines[i], createdAt: nowMs() + i, turnId: turn, status: MsgStatus.read));
      }
    }
    _sort();
    notifyListeners();
  }

  void _sort() => conversations.sort((a, b) {
        if (a.pinned != b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt.compareTo(a.updatedAt);
      });

  Conversation? conv(String id) => conversations.where((c) => c.id == id).firstOrNull;

  String nameOf(String senderId, String userName) =>
      senderId == 'me' ? userName : characters[senderId]?.name ?? (senderId.startsWith('system') ? '系统' : '某人');

  Future<void> upsertCharacter(Character c) async {
    characters[c.id] = c;
    await db.putCharacter(c.id, jsonEncode(c.toJson()));
    for (final cv in conversations) {
      if (!cv.isGroup && cv.memberIds.contains(c.id)) cv.title = c.name;
    }
    notifyListeners();
  }

  Future<void> deleteCharacter(String id) async {
    characters.remove(id);
    await db.deleteCharacter(id);
    final drop = conversations.where((c) => !c.isGroup && c.memberIds.contains(id)).toList();
    for (final c in drop) {
      await deleteConversation(c.id);
    }
    notifyListeners();
  }

  Future<void> upsertConversation(Conversation c) async {
    final i = conversations.indexWhere((x) => x.id == c.id);
    if (i == -1) {
      conversations.add(c);
    } else {
      conversations[i] = c;
    }
    _sort();
    await db.putConversation(c.id, c.updatedAt, jsonEncode(c.toJson()));
    notifyListeners();
  }

  Future<void> deleteConversation(String id) async {
    conversations.removeWhere((c) => c.id == id);
    _convs.remove(id)?.dispose();
    await db.deleteConversation(id);
    notifyListeners();
  }

  /// 单聊会话（没有就建）
  Future<Conversation> directWith(Character c) async {
    final ex = conversations.where((x) => !x.isGroup && x.memberIds.length == 1 && x.memberIds.first == c.id).firstOrNull;
    if (ex != null) return ex;
    final conv = Conversation(id: newId('c'), title: c.name, memberIds: [c.id], updatedAt: nowMs());
    await upsertConversation(conv);
    return conv;
  }

  ConvState state(String convId) => _convs.putIfAbsent(convId, () => ConvState(convId));

  Future<ConvState> load(String convId) async {
    final s = state(convId);
    if (s.loaded) return s;
    final rows = await db.recentMessageJson(convId, limit: 600);
    s.messages
      ..clear()
      ..addAll(rows.map((j) => Message.fromJson(jsonDecode(j) as Map)));
    s.loaded = true;
    s.changed();
    return s;
  }

  Future<void> addMessage(Message m, {bool countUnread = true}) async {
    final s = state(m.convId);
    s.messages.add(m);
    s.changed();
    await db.putMessage(m.id, m.convId, m.createdAt, m.encode());
    if (!m.isSystem || m.senderId == 'system-ctx') await _touch(m, countUnread: countUnread);
  }

  Future<void> _touch(Message m, {bool countUnread = true}) async {
    final c = conv(m.convId);
    if (c == null) return;
    c.lastPreview = m.isMe ? previewOf(m) : '${c.isGroup ? '${nameOf(m.senderId, '')}：' : ''}${previewOf(m)}';
    c.updatedAt = m.createdAt;
    if (countUnread && !m.isMe && openConvId != m.convId) c.unread++;
    await upsertConversation(c);
  }

  /// 原地修改（流式文字等）。[persist] 为 false 时只刷新界面不写库（流式中途）。
  Future<void> updateMessage(Message m, {bool persist = true, bool structural = false}) async {
    final s = state(m.convId);
    s.bump(m.id);
    if (structural) s.changed();
    if (persist) await db.putMessage(m.id, m.convId, m.createdAt, m.encode());
  }

  Future<void> removeMessage(Message m) async {
    final s = state(m.convId);
    s.messages.removeWhere((x) => x.id == m.id);
    s.changed();
    await db.deleteMessage(m.id);
  }

  Future<void> markRead(String convId) async {
    final c = conv(convId);
    if (c == null || c.unread == 0) return;
    c.unread = 0;
    await upsertConversation(c);
  }

  /// 导入后：丢弃内存里的消息缓存，下次打开会话从库里重读。
  void invalidateMessages() {
    for (final s in _convs.values) {
      s.loaded = false;
    }
    notifyListeners();
  }

  Future<List<MemoryItem>> memories(String characterId) async =>
      [for (final j in await db.memoryJson(characterId)) MemoryItem.fromJson(jsonDecode(j) as Map)];

  Future<void> addMemory(MemoryItem m) => db.putMemory(m.id, m.characterId, jsonEncode(m.toJson()));
}
