import 'dart:convert';

import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/data/backup.dart';
import 'package:musechat/data/chat_store.dart';
import 'package:musechat/data/db.dart';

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
}
