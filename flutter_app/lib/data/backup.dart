/// 导入旧版（Capacitor / IndexedDB）导出的备份 JSON：角色、会话、消息、记忆。
/// dataURL 头像 / 图片会解码成本机文件；旧版本机媒体（mediaId）没有随备份导出，显示为「文件不可用」。
library;

import 'dart:convert';
import 'dart:io';

import 'package:path_provider/path_provider.dart';

import 'chat_store.dart';
import 'models.dart';

class ImportResult {
  ImportResult(this.characters, this.conversations, this.messages, this.memories);
  final int characters, conversations, messages, memories;
  @override
  String toString() => '导入 $characters 个角色、$conversations 个会话、$messages 条消息、$memories 条记忆';
}

Future<String?> _dataUrlToFile(String s, String dirName) async {
  final m = RegExp(r'^data:([^;,]+)?(;base64)?,(.*)$', dotAll: true).firstMatch(s);
  if (m == null) return null;
  final mime = m[1] ?? 'application/octet-stream';
  if (mime.contains('svg')) return null;
  final bytes = m[2] != null ? base64Decode(m[3]!) : utf8.encode(Uri.decodeComponent(m[3]!));
  final ext = mime.contains('png') ? '.png' : mime.contains('webp') ? '.webp' : mime.contains('gif') ? '.gif' : '.jpg';
  final dir = Directory('${(await getApplicationDocumentsDirectory()).path}/$dirName');
  await dir.create(recursive: true);
  final f = File('${dir.path}/${newId('imp')}$ext');
  await f.writeAsBytes(bytes);
  return f.path;
}

Future<ImportResult> importLegacyBackup(ChatStore store, String text) async {
  final Object? data;
  try {
    data = jsonDecode(text);
  } catch (_) {
    throw const FormatException('文件不是合法的 JSON');
  }
  if (data is! Map || data['app'] != 'muse-chat' || data['tables'] is! Map) throw const FormatException('不是有效的 Muse 备份文件');
  final t = data['tables'] as Map;
  var nc = 0, nv = 0, nm = 0, nmem = 0;
  for (final r in (t['characters'] as List? ?? const [])) {
    if (r is! Map) continue;
    final c = Character.fromJson(r);
    if (c.avatar.startsWith('data:')) c.avatar = await _dataUrlToFile(c.avatar, 'avatars') ?? 'preset:muse';
    await store.upsertCharacter(c);
    nc++;
  }
  for (final r in (t['conversations'] as List? ?? const [])) {
    if (r is! Map) continue;
    await store.upsertConversation(Conversation.fromJson(r));
    nv++;
  }
  for (final r in (t['messages'] as List? ?? const [])) {
    if (r is! Map) continue;
    final m = Message.fromJson(r);
    final img = r['image'];
    if (img is String && img.startsWith('data:') && (m.type == MsgType.image)) {
      final p = await _dataUrlToFile(img, 'media');
      if (p != null) {
        m.type = MsgType.media;
        m.attachments = [Attachment(id: newId('a'), kind: AttachmentKind.image, name: 'image', path: p)];
      }
    }
    if (m.type == MsgType.music && r['music'] is Map) {
      final mu = r['music'] as Map;
      m.content = '${mu['title'] ?? ''}${(mu['artist'] ?? '').toString().isNotEmpty ? ' - ${mu['artist']}' : ''}';
    }
    await store.db.putMessage(m.id, m.convId, m.createdAt, m.encode());
    nm++;
  }
  for (final r in (t['memories'] as List? ?? const [])) {
    if (r is! Map) continue;
    await store.addMemory(MemoryItem.fromJson(r));
    nmem++;
  }
  await importExtraTables(store, t);
  store.invalidateMessages();
  return ImportResult(nc, nv, nm, nmem);
}


/* ───────────── 导出（与旧版 v1.3.0 同一格式：app=muse-chat, version=1, tables） ───────────── */

/// 附加集合在备份里的表名（旧版导入器会忽略不认识的表）。
const kExtraTables = {
  'saved': 'x.saved',
  'scheduled': 'x.scheduled',
  'reminders2': 'x.reminders',
  'diaries2': 'x.diaries',
  'moments': 'x.moments',
};

Future<String?> _fileToDataUrl(String path) async {
  try {
    final f = File(path);
    if (!await f.exists()) return null;
    final bytes = await f.readAsBytes();
    if (bytes.length > 2 * 1024 * 1024) return null; // 头像应很小；过大的不内联
    final lower = path.toLowerCase();
    final mime = lower.endsWith('.png') ? 'image/png' : lower.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    return 'data:$mime;base64,${base64Encode(bytes)}';
  } catch (_) {
    return null;
  }
}

/// 生成备份 JSON：角色（头像内联为 dataURL）、会话、全部消息、记忆、收藏 / 定时 / 提醒 / 日记 / 朋友圈。
/// 图片 / 视频 / 语音等本机媒体不内联（体积太大），导入后显示为「文件不可用」。
Future<String> buildBackupJson(ChatStore store) async {
  final chars = <Map<String, Object?>>[];
  for (final c in store.characters.values) {
    final j = c.toJson();
    if (!c.avatar.startsWith('preset:')) j['avatar'] = await _fileToDataUrl(c.avatar) ?? 'preset:muse';
    chars.add(j);
  }
  final tables = <String, Object?>{
    'characters': chars,
    'conversations': [for (final c in store.conversations) c.toJson()],
    'messages': [for (final j in await store.db.allMessageJson()) jsonDecode(j)],
    'memories': [for (final j in await store.db.allMemoryJson()) jsonDecode(j)],
  };
  for (final e in kExtraTables.entries) {
    final raw = await store.db.getKv(e.value);
    tables[e.key] = raw == null ? [] : jsonDecode(raw);
  }
  return jsonEncode({'app': 'muse-chat', 'version': 1, 'exportedAt': DateTime.now().millisecondsSinceEpoch, 'flavor': 'flutter', 'tables': tables});
}

/// 导入新版备份里的附加集合（旧版备份没有这些表 → 什么都不做）。
Future<int> importExtraTables(ChatStore store, Map tables) async {
  var n = 0;
  for (final e in kExtraTables.entries) {
    final v = tables[e.key];
    if (v is! List || v.isEmpty) continue;
    await store.db.setKv(e.value, jsonEncode(v));
    n += v.length;
  }
  if (n > 0) {
    // 让内存里的集合下次重读
    final x = store.extras;
    for (final l in [x.saved, x.scheduled, x.reminders, x.diaries, x.moments]) {
      l.invalidate();
    }
  }
  return n;
}

String backupFileName(DateTime d) =>
    'muse-backup-${d.year}${d.month.toString().padLeft(2, '0')}${d.day.toString().padLeft(2, '0')}-${d.hour.toString().padLeft(2, '0')}${d.minute.toString().padLeft(2, '0')}.json';
