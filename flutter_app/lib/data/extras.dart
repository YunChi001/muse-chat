/// 旧版 v1.3.0 的附加数据：收藏、定时发送、提醒、日记 / 信件、朋友圈、自定义图片表情。
/// 都是小集合，存成 KV 里的 JSON 列表（不动 drift 表结构，免迁移）。
library;

import 'dart:convert';

import 'package:flutter/foundation.dart';

import 'chat_store.dart';
import 'db.dart';
import 'models.dart';

/// KV 里的一个 JSON 列表，带内存缓存与变更通知。
class KvList<T> extends ChangeNotifier {
  KvList(this._db, this.key, this._from, this._to);
  final AppDb _db;
  final String key;
  final T Function(Map) _from;
  final Map<String, Object?> Function(T) _to;
  List<T> _items = [];
  bool _loaded = false;

  List<T> get items => List.unmodifiable(_items);
  bool get loaded => _loaded;

  Future<List<T>> load() async {
    if (_loaded) return items;
    try {
      final raw = await _db.getKv(key);
      final j = raw == null ? const [] : jsonDecode(raw);
      _items = [for (final x in (j as List)) if (x is Map) _from(x)];
    } catch (_) {
      _items = [];
    }
    _loaded = true;
    notifyListeners();
    return items;
  }

  Future<void> _save() async {
    notifyListeners();
    await _db.setKv(key, jsonEncode([for (final x in _items) _to(x)]));
  }

  Future<void> add(T x, {bool front = true}) async {
    await load();
    front ? _items.insert(0, x) : _items.add(x);
    await _save();
  }

  Future<void> removeWhere(bool Function(T) test) async {
    await load();
    _items.removeWhere(test);
    await _save();
  }

  /// 丢弃缓存，下次 load 从库里重读（导入备份后）。
  void invalidate() {
    _loaded = false;
    _items = [];
    notifyListeners();
  }

  /// 原地修改后调用。
  Future<void> touch() => _save();

  /// 测试 / 导入用：整表替换。
  Future<void> replaceAll(List<T> xs) async {
    _items = [...xs];
    _loaded = true;
    await _save();
  }
}

/* ───────────── 收藏 ───────────── */

class SavedItem {
  SavedItem({required this.id, required this.message, required this.senderName, required this.convTitle, required this.savedAt});
  final String id;
  final Message message;
  final String senderName;
  final String convTitle;
  final int savedAt;

  Map<String, Object?> toJson() =>
      {'id': id, 'message': message.toJson(), 'senderName': senderName, 'convTitle': convTitle, 'savedAt': savedAt};
  static SavedItem fromJson(Map j) => SavedItem(
        id: '${j['id']}',
        message: Message.fromJson((j['message'] as Map?) ?? const {}),
        senderName: '${j['senderName'] ?? ''}',
        convTitle: '${j['convTitle'] ?? ''}',
        savedAt: (j['savedAt'] as num?)?.toInt() ?? 0,
      );
}

/* ───────────── 定时发送 ───────────── */

class ScheduledMsg {
  ScheduledMsg({required this.id, required this.convId, required this.content, required this.at});
  final String id;
  final String convId;
  final String content;
  final int at;

  Map<String, Object?> toJson() => {'id': id, 'convId': convId, 'content': content, 'at': at};
  static ScheduledMsg fromJson(Map j) => ScheduledMsg(
        id: '${j['id']}',
        convId: '${j['convId']}',
        content: '${j['content'] ?? ''}',
        at: (j['at'] as num?)?.toInt() ?? 0,
      );
}

/* ───────────── 提醒（角色 <remind> / 手动） ───────────── */

class Reminder {
  Reminder({required this.id, required this.at, required this.title, this.convId, this.characterId, this.fired = false});
  final String id;
  final int at;
  final String title;
  final String? convId;
  final String? characterId;
  bool fired;

  /// 系统通知用的稳定整数 id。
  int get notifyId => id.hashCode & 0x7fffffff;

  Map<String, Object?> toJson() =>
      {'id': id, 'at': at, 'title': title, 'convId': convId, 'characterId': characterId, 'fired': fired};
  static Reminder fromJson(Map j) => Reminder(
        id: '${j['id']}',
        at: (j['at'] as num?)?.toInt() ?? 0,
        title: '${j['title'] ?? ''}',
        convId: j['convId'] as String?,
        characterId: j['characterId'] as String?,
        fired: j['fired'] == true,
      );
}

/* ───────────── 日记 / 信件 ───────────── */

class DiaryEntry {
  DiaryEntry({required this.id, required this.characterId, required this.kind, required this.title, required this.content, required this.createdAt, this.mood = '', this.read = false});
  final String id;
  final String characterId;

  /// 'diary' 日记 | 'letter' 写给你的信
  final String kind;
  final String title;
  final String content;
  final int createdAt;

  /// 日记末尾「心情：」那一行。
  final String mood;
  bool read;

  Map<String, Object?> toJson() =>
      {'id': id, 'characterId': characterId, 'kind': kind, 'title': title, 'content': content, 'createdAt': createdAt, 'mood': mood, 'read': read};
  static DiaryEntry fromJson(Map j) => DiaryEntry(
        id: '${j['id']}',
        characterId: '${j['characterId'] ?? ''}',
        kind: '${j['kind'] ?? 'diary'}',
        title: '${j['title'] ?? ''}',
        content: '${j['content'] ?? ''}',
        createdAt: (j['createdAt'] as num?)?.toInt() ?? 0,
        mood: '${j['mood'] ?? ''}',
        read: j['read'] == true,
      );
}

/* ───────────── 朋友圈 ───────────── */

class MomentComment {
  MomentComment({required this.authorId, required this.text, required this.at, this.replyTo});
  final String authorId;
  final String text;
  final int at;
  final String? replyTo;
  Map<String, Object?> toJson() => {'authorId': authorId, 'text': text, 'at': at, 'replyTo': replyTo};
  static MomentComment fromJson(Map j) => MomentComment(
        authorId: '${j['authorId']}',
        text: '${j['text'] ?? ''}',
        at: (j['at'] as num?)?.toInt() ?? 0,
        replyTo: j['replyTo'] as String?,
      );
}

class Moment {
  Moment({required this.id, required this.authorId, required this.text, required this.createdAt, this.images = const [], List<String>? likes, List<MomentComment>? comments})
      : likes = likes ?? [],
        comments = comments ?? [];
  final String id;

  /// 'me' 或角色 id
  final String authorId;
  final String text;
  final List<String> images;
  final int createdAt;
  final List<String> likes;
  final List<MomentComment> comments;

  Map<String, Object?> toJson() => {
        'id': id,
        'authorId': authorId,
        'text': text,
        'images': images,
        'createdAt': createdAt,
        'likes': likes,
        'comments': [for (final c in comments) c.toJson()],
      };
  static Moment fromJson(Map j) => Moment(
        id: '${j['id']}',
        authorId: '${j['authorId']}',
        text: '${j['text'] ?? ''}',
        images: [for (final x in (j['images'] as List? ?? const [])) '$x'],
        createdAt: (j['createdAt'] as num?)?.toInt() ?? 0,
        likes: [for (final x in (j['likes'] as List? ?? const [])) '$x'],
        comments: [for (final c in (j['comments'] as List? ?? const [])) if (c is Map) MomentComment.fromJson(c)],
      );
}

/* ───────────── 自定义图片表情 ───────────── */

class CustomSticker {
  CustomSticker({required this.id, required this.path, required this.name, this.usedAt = 0});
  final String id;
  final String path;
  String name;
  int usedAt;
  Map<String, Object?> toJson() => {'id': id, 'path': path, 'name': name, 'usedAt': usedAt};
  static CustomSticker fromJson(Map j) =>
      CustomSticker(id: '${j['id']}', path: '${j['path']}', name: '${j['name'] ?? ''}', usedAt: (j['usedAt'] as num?)?.toInt() ?? 0);
}

/// 全部附加集合。挂在 [ChatStore.extras] 上。
class Extras {
  Extras(AppDb db)
      : saved = KvList(db, 'x.saved', SavedItem.fromJson, (x) => x.toJson()),
        scheduled = KvList(db, 'x.scheduled', ScheduledMsg.fromJson, (x) => x.toJson()),
        reminders = KvList(db, 'x.reminders', Reminder.fromJson, (x) => x.toJson()),
        diaries = KvList(db, 'x.diaries', DiaryEntry.fromJson, (x) => x.toJson()),
        moments = KvList(db, 'x.moments', Moment.fromJson, (x) => x.toJson()),
        stickers = KvList(db, 'x.stickers', CustomSticker.fromJson, (x) => x.toJson());

  final KvList<SavedItem> saved;
  final KvList<ScheduledMsg> scheduled;
  final KvList<Reminder> reminders;
  final KvList<DiaryEntry> diaries;
  final KvList<Moment> moments;
  final KvList<CustomSticker> stickers;

  Future<void> loadAll() => Future.wait([saved.load(), scheduled.load(), reminders.load(), diaries.load(), moments.load(), stickers.load()]);
}

/// 收藏一条消息（同一条只收藏一次；返回 false 表示已收藏过）。
Future<bool> saveMessage(ChatStore store, Message m, {required String userName}) async {
  final x = store.extras.saved;
  await x.load();
  if (x.items.any((s) => s.message.id == m.id)) return false;
  await x.add(SavedItem(
    id: newId('sv'),
    message: Message.fromJson(m.toJson()),
    senderName: store.nameOf(m.senderId, userName),
    convTitle: store.conv(m.convId)?.title ?? '',
    savedAt: nowMs(),
  ));
  return true;
}

/// 转发：把消息以「我」的身份复制到目标会话（附件路径共用），带转发来源。
Message forwardCopy(Message m, {required String toConvId, required String fromName}) => Message(
      id: newId('m'),
      convId: toConvId,
      senderId: 'me',
      type: m.type == MsgType.system ? MsgType.text : m.type,
      content: m.content,
      createdAt: nowMs(),
      attachments: m.attachments,
      extra: {...m.extra, 'forwardedFrom': fromName},
    );

/// 到点的定时消息（不修改列表）。
List<ScheduledMsg> dueScheduled(List<ScheduledMsg> all, int nowMs) => [for (final s in all) if (s.at <= nowMs) s];
