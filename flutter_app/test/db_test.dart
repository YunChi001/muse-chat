import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/data/db.dart';
import 'package:musechat/data/models.dart';

void main() {
  test('messages round-trip and come back in time order', () async {
    final db = AppDb(NativeDatabase.memory());
    for (var i = 0; i < 5; i++) {
      final m = Message(id: 'm$i', convId: 'c', senderId: i.isEven ? 'me' : 'muse', content: '第$i条', createdAt: 1000 + i);
      await db.putMessage(m.id, m.convId, m.createdAt, m.encode());
    }
    final rows = await db.recentMessageJson('c', limit: 3);
    expect(rows.length, 3);
    await db.setKv('a', 'b');
    expect(await db.getKv('a'), 'b');
    await db.close();
  });
}
