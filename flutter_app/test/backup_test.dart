import 'dart:convert';

import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/data/backup.dart';
import 'package:musechat/data/chat_store.dart';
import 'package:musechat/data/db.dart';
import 'package:musechat/data/extras.dart';
import 'package:musechat/data/models.dart';

void main() {
  test('imports a legacy (v1.3) backup', () async {
    final store = ChatStore(AppDb(NativeDatabase.memory()));
    await store.init(userName: '忆忆');
    final backup = {
      'app': 'muse-chat',
      'version': 1,
      'exportedAt': 0,
      'tables': {
        'characters': [
          {'id': 'dawn', 'name': 'Dawn', 'avatar': 'preset:muse', 'persona': 'p', 'style': '', 'relationship': '', 'examples': '', 'greeting': '', 'createdAt': 1}
        ],
        'conversations': [
          {'id': 'c1', 'title': 'Dawn', 'kind': 'single', 'memberIds': ['dawn'], 'updatedAt': 5, 'lastPreview': 'hi', 'unread': 0}
        ],
        'messages': [
          {'id': 'm1', 'convId': 'c1', 'senderId': 'dawn', 'type': 'text', 'content': '在等你', 'createdAt': 3, 'status': 'read',
            'thought': {'text': '凌晨了', 'ms': 2100, 'source': 'tag', 'steps': [{'icon': '♪', 'label': '听歌'}]}},
          {'id': 'm2', 'convId': 'c1', 'senderId': 'me', 'type': 'music', 'content': 'x', 'createdAt': 4, 'status': 'read', 'music': {'title': 'Mind Games', 'artist': 'Sickick'}},
        ],
        'memories': [
          {'id': 'k1', 'characterId': 'dawn', 'kind': 'fact', 'content': '不吃香菜', 'createdAt': 1, 'updatedAt': 1}
        ],
      }
    };
    final r = await importLegacyBackup(store, jsonEncode(backup));
    expect(r.messages, 2);
    final s = await store.load('c1');
    expect(s.messages.first.thought!.steps.single, '♪ 听歌');
    expect(s.messages.last.content, 'Mind Games - Sickick');
    expect((await store.memories('dawn')).single.content, '不吃香菜');
    expect(() => importLegacyBackup(store, '{}'), throwsFormatException);
    await store.db.close();
  });

  test('export → import round-trip (new format keeps extras)', () async {
    final a = ChatStore(AppDb(NativeDatabase.memory()));
    await a.init(userName: '我');
    await a.upsertCharacter(Character(id: 'dawn', name: 'Dawn'));
    await a.upsertConversation(Conversation(id: 'c1', title: 'Dawn', memberIds: const ['dawn'], updatedAt: 1));
    await a.addMessage(Message(id: 'm1', convId: 'c1', senderId: 'dawn', content: '你好', createdAt: 2));
    await a.extras.moments.add(Moment(id: 'mo', authorId: 'dawn', text: '云', createdAt: 3));
    final json = await buildBackupJson(a);
    final decoded = jsonDecode(json) as Map;
    expect(decoded['app'], 'muse-chat');
    expect((decoded['tables'] as Map)['moments'], isNotEmpty);

    final b = ChatStore(AppDb(NativeDatabase.memory()));
    await b.init(userName: '我');
    final r = await importLegacyBackup(b, json);
    expect(r.messages, greaterThanOrEqualTo(1));
    expect((await b.load('c1')).messages.any((m) => m.content == '你好'), isTrue);
    await b.extras.moments.load();
    expect(b.extras.moments.items.single.text, '云');
    expect(backupFileName(DateTime(2026, 12, 3, 9, 5)), 'muse-backup-20261203-0905.json');
    await a.db.close();
    await b.db.close();
  });
}
