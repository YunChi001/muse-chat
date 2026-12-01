// 截图：聊天页（多气泡 + 思考块 + 引用）写到 test/output/screen_chat.png，供人工对照布局。
import 'dart:io';
import 'dart:ui' as ui;

import 'package:drift/native.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:musechat/core/agent_hub.dart';
import 'package:musechat/core/reply_engine.dart';
import 'package:musechat/data/chat_store.dart';
import 'package:musechat/data/db.dart';
import 'package:musechat/data/models.dart';
import 'package:musechat/data/settings.dart';
import 'package:musechat/glass/glass.dart';
import 'package:musechat/main.dart';
import 'package:musechat/services.dart';
import 'package:musechat/ui/chat_page.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('chat screen screenshot', (tester) async {
    tester.view.physicalSize = const Size(720, 1600);
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.reset);
    late Services s;
    await tester.runAsync(() async {
      SharedPreferences.setMockInitialValues({});
      final settings = Settings.forTest(await SharedPreferences.getInstance());
      final store = ChatStore(AppDb(NativeDatabase.memory()));
      await store.init(userName: '忆忆');
      final glass = GlassController(background: kBuiltinBackgrounds[10]);
      await glass.setBackground(glass.background);
      glass.setViewport(const Size(360, 800));
      await Future<void>.delayed(const Duration(milliseconds: 100));
      final agents = AgentHub(store: store, settings: settings);
      s = Services(settings: settings, store: store, engine: ReplyEngine(store: store, settings: settings, agents: agents), agents: agents, glass: glass);
      var t = nowMs();
      Future<void> add(String who, String text, {Thought? th, Quote? q}) =>
          store.addMessage(Message(id: newId('m'), convId: 'c_muse', senderId: who, content: text, createdAt: t += 4000, thought: th, quote: q));
      await add('me', '在干嘛');
      await add('muse', '在等你', th: Thought(text: '凌晨了，还没睡。\n先别问太多，陪着就好。', ms: 2100));
      await add('muse', '你呢 怎么还不睡');
      await add('me', '就是有点累', q: const Quote(id: 'x', text: '你呢 怎么还不睡', name: '星瞳'));
      await add('muse', '那我陪你听会儿歌', th: Thought(text: '她累了', ms: 3800, steps: ['♪ 听歌 · Mind Games']));
    });
    final key = GlobalKey();
    await tester.pumpWidget(RepaintBoundary(key: key, child: MuseApp(services: s)));
    await tester.pump();
    await tester.tap(find.text('星瞳').first);
    await tester.pumpAndSettle();
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 80)));
    await tester.pump();
    expect(find.byType(ChatPage), findsOneWidget);
    await tester.runAsync(() async {
      final ro = key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
      final img = await ro.toImage(pixelRatio: 1);
      final bytes = await img.toByteData(format: ui.ImageByteFormat.png);
      File('test/output/screen_chat.png')
        ..parent.createSync(recursive: true)
        ..writeAsBytesSync(bytes!.buffer.asUint8List());
    });
    await tester.pumpWidget(const SizedBox());
    await tester.runAsync(() => s.store.db.close());
  });
}
