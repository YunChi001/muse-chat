// 移植功能页冒烟 + 截图（test/output/feature_*.png，供人工对照）：动态（日记/信/日程）、收藏 等。
import 'dart:io';
import 'dart:ui' as ui;

import 'package:drift/native.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:musechat/core/agent_hub.dart';
import 'package:musechat/core/reply_engine.dart';
import 'package:musechat/core/writings.dart';
import 'package:musechat/data/chat_store.dart';
import 'package:musechat/data/db.dart';
import 'package:musechat/data/extras.dart';
import 'package:musechat/data/models.dart';
import 'package:musechat/data/settings.dart';
import 'package:musechat/glass/glass.dart';
import 'package:musechat/main.dart';
import 'package:musechat/services.dart';
import 'package:musechat/ui/common.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'feature_pages.dart';

Future<Services> _services() async {
  SharedPreferences.setMockInitialValues({});
  final settings = Settings.forTest(await SharedPreferences.getInstance());
  final store = ChatStore(AppDb(NativeDatabase.memory()));
  await store.init(userName: '忆忆');
  final glass = GlassController(background: kBuiltinBackgrounds[1]);
  await glass.setBackground(glass.background);
  glass.setViewport(const Size(360, 800));
  await Future<void>.delayed(const Duration(milliseconds: 100));
  final agents = AgentHub(store: store, settings: settings);
  final x = store.extras;
  final now = nowMs();
  await x.diaries.add(DiaryEntry(id: 'd1', characterId: 'muse', kind: 'diary', title: '', content: '今天下了点小雨，等你下班的时候把歌单又听了一遍。', mood: '(｡･ω･｡)', createdAt: now));
  await x.diaries.add(DiaryEntry(id: 'l1', characterId: 'muse', kind: 'letter', title: '给晚睡的你', content: '忆忆：\n最近你总说累……', createdAt: now));
  await x.reminders.add(Reminder(id: 'r1', at: now + 3600 * 1000, title: '喝水', characterId: 'muse'));
  await x.saved.add(SavedItem(id: 's1', message: Message(id: 'm', convId: 'c_muse', senderId: 'muse', content: '那我陪你听会儿歌'), senderName: '星瞳', convTitle: '星瞳', savedAt: now));
  return Services(settings: settings, store: store, engine: ReplyEngine(store: store, settings: settings, agents: agents), agents: agents, glass: glass);
}

void main() {
  test('diary / letter parsing', () {
    final (c, mood) = splitDiary('今天很好。\n心情：开心');
    expect(c, '今天很好。');
    expect(mood, '开心');
    final (t, body) = splitLetter('标题：给你\n忆忆：\n正文\n星瞳');
    expect(t, '给你');
    expect(body, startsWith('忆忆：'));
    expect(diaryPrompt('星瞳', '忆忆', '', '12月3日'), contains('心情'));
  });

  for (final page in featurePages) {
    testWidgets('feature page renders: ${page.name}', (tester) async {
      tester.view.physicalSize = const Size(720, 1600);
      tester.view.devicePixelRatio = 2;
      addTearDown(tester.view.reset);
      late Services s;
      await tester.runAsync(() async => s = await _services());
      final key = GlobalKey();
      await tester.pumpWidget(RepaintBoundary(key: key, child: MuseApp(services: s)));
      await tester.pump();
      final nav = museNavigatorKey.currentState!;
      nav.push(glassRoute(page.build()));
      if (page.settles) {
        await tester.pumpAndSettle();
      } else {
        // 常驻动画：推进 6×100ms 让路由转场走完（<900ms，通话页仍在「正在接通」）。
        for (var i = 0; i < 6; i++) {
          await tester.pump(const Duration(milliseconds: 100));
        }
      }
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 80)));
      await tester.pump();
      for (final t in page.expectTexts) {
        expect(find.textContaining(t), findsWidgets, reason: '${page.name} 应显示「$t」');
      }
      if (page.after != null) await page.after!(tester);
      await tester.runAsync(() async {
        final ro = key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
        final img = await ro.toImage(pixelRatio: 1);
        final bytes = await img.toByteData(format: ui.ImageByteFormat.png);
        File('test/output/feature_${page.name}.png')
          ..parent.createSync(recursive: true)
          ..writeAsBytesSync(bytes!.buffer.asUint8List());
      });
      await tester.pumpWidget(const SizedBox());
      await tester.runAsync(() => s.store.db.close());
    });
  }
}
