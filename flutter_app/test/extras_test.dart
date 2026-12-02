// 附加数据（收藏 / 转发 / 定时 / 提醒 / 日记 / 朋友圈 / 自定义表情）持久化与纯逻辑。
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/core/jobs.dart';
import 'package:musechat/data/chat_store.dart';
import 'package:musechat/data/db.dart';
import 'package:musechat/data/extras.dart';
import 'package:musechat/data/models.dart';

void main() {
  test('saved messages persist across a reload and are deduplicated', () async {
    final db = AppDb(NativeDatabase.memory());
    addTearDown(db.close);
    final store = ChatStore(db);
    final m = Message(id: 'm1', convId: 'c', senderId: 'muse', content: '晚安');
    expect(await saveMessage(store, m, userName: '我'), isTrue);
    expect(await saveMessage(store, m, userName: '我'), isFalse);
    final again = Extras(db);
    await again.loadAll();
    expect(again.saved.items.single.message.content, '晚安');
  });

  test('forwardCopy sends as me with source name and shared attachments', () {
    final a = Attachment(id: 'a', kind: AttachmentKind.image, name: 'x', path: '/p.jpg');
    final m = Message(id: 'm1', convId: 'c1', senderId: 'muse', type: MsgType.media, attachments: [a]);
    final f = forwardCopy(m, toConvId: 'c2', fromName: '星瞳');
    expect(f.convId, 'c2');
    expect(f.senderId, 'me');
    expect(f.id, isNot('m1'));
    expect(f.attachments.single.path, '/p.jpg');
    expect(f.extra['forwardedFrom'], '星瞳');
  });

  test('due scheduled messages', () {
    final xs = [
      ScheduledMsg(id: '1', convId: 'c', content: 'a', at: 100),
      ScheduledMsg(id: '2', convId: 'c', content: 'b', at: 300),
    ];
    expect(dueScheduled(xs, 200).map((e) => e.id), ['1']);
  });

  test('moments / diaries / reminders / stickers json round-trip', () async {
    final db = AppDb(NativeDatabase.memory());
    addTearDown(db.close);
    final x = Extras(db);
    await x.moments.add(Moment(id: 'mo', authorId: 'muse', text: '今天的云', createdAt: 1, likes: ['me'],
        comments: [MomentComment(authorId: 'me', text: '好看', at: 2)]));
    await x.diaries.add(DiaryEntry(id: 'd', characterId: 'muse', kind: 'letter', title: '给你', content: '…', createdAt: 3));
    await x.reminders.add(Reminder(id: 'r', at: 4, title: '喝水'));
    await x.stickers.add(CustomSticker(id: 's', path: '/s.png', name: '猫'));
    final y = Extras(db);
    await y.loadAll();
    expect(y.moments.items.single.comments.single.text, '好看');
    expect(y.moments.items.single.likes, ['me']);
    expect(y.diaries.items.single.kind, 'letter');
    expect(y.reminders.items.single.notifyId, Reminder(id: 'r', at: 0, title: '').notifyId);
    expect(y.stickers.items.single.name, '猫');
  });

  testWidgets('BackgroundJobs.tick sends due scheduled messages and fires reminders', (tester) async {
    final db = AppDb(NativeDatabase.memory());
    final store = ChatStore(db);
    final sent = <String>[];
    await tester.runAsync(() async {
      await store.upsertConversation(Conversation(id: 'c', title: '星瞳', memberIds: const ['muse'], updatedAt: 0));
      await store.extras.scheduled.add(ScheduledMsg(id: 's1', convId: 'c', content: '早安', at: 1000));
      await store.extras.scheduled.add(ScheduledMsg(id: 's2', convId: 'c', content: '以后再说', at: 999999));
      await store.extras.reminders.add(Reminder(id: 'r1', at: 500, title: '喝水', convId: 'c'));
      final jobs = BackgroundJobs(store: store, onSend: sent.add);
      await jobs.tick(2000);
      final msgs = (await store.load('c')).messages;
      expect(msgs.where((m) => m.isMe).single.content, '早安');
      expect(msgs.where((m) => m.isSystem).single.content, contains('喝水'));
      expect(store.extras.scheduled.items.single.id, 's2');
      expect(store.extras.reminders.items.single.fired, isTrue);
      expect(sent, ['c']);
      await db.close();
    });
  });
}
