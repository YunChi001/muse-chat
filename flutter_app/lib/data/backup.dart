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
  store.invalidateMessages();
  return ImportResult(nc, nv, nm, nmem);
}
