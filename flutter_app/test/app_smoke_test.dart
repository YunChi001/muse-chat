// 冒烟：真实的首页 / 聊天页 / 设置 / 玻璃工坊在测试环境里能渲染，所有按钮都是 GlassPanel。
import 'package:drift/native.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:musechat/core/agent_hub.dart';
import 'package:musechat/core/reply_engine.dart';
import 'package:musechat/data/chat_store.dart';
import 'package:musechat/data/db.dart';
import 'package:musechat/data/settings.dart';
import 'package:musechat/glass/glass.dart';
import 'package:musechat/main.dart';
import 'package:musechat/services.dart';
import 'package:musechat/ui/chat_page.dart';
import 'package:musechat/ui/settings_pages.dart';
import 'package:shared_preferences/shared_preferences.dart';

Future<Services> _services(WidgetTester tester) async {
  late Services s;
  await tester.runAsync(() async {
    SharedPreferences.setMockInitialValues({});
    final settings = Settings.forTest(await SharedPreferences.getInstance());
    final store = ChatStore(AppDb(NativeDatabase.memory()));
    await store.init(userName: '忆忆');
    final glass = GlassController(background: kBuiltinBackgrounds[1]);
    await glass.setBackground(glass.background);
    final agents = AgentHub(store: store, settings: settings);
    s = Services(settings: settings, store: store, engine: ReplyEngine(store: store, settings: settings, agents: agents), agents: agents, glass: glass);
  });
  return s;
}

void main() {
  testWidgets('home → chat → settings → glass studio render', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.75;
    addTearDown(tester.view.reset);
    final s = await _services(tester);
    await tester.pumpWidget(MuseApp(services: s));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('消息'), findsWidgets);
    expect(find.text('星瞳'), findsWidgets);

    // 打开聊天
    await tester.tap(find.text('星瞳').first);
    await tester.pumpAndSettle(const Duration(milliseconds: 100));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
    await tester.pump();
    expect(find.byType(ChatPage), findsOneWidget);
    expect(find.text('你来啦'), findsOneWidget);

    // 发一条消息（无 API Key → 1.4s 后出错误气泡，不崩）
    await tester.enterText(find.byType(TextField), '在干嘛');
    await tester.pump();
    await tester.tap(find.byIcon(Icons.arrow_upward_rounded));
    await tester.pump();
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    await tester.pump();
    expect(find.text('在干嘛'), findsOneWidget);
    s.engine.cancel(s.store.conversations.first.id);

    // 每个 GlassRoundButton 都是一块 GlassPanel（§8.1）
    for (final e in find.byType(GlassRoundButton).evaluate()) {
      expect(find.descendant(of: find.byWidget(e.widget), matching: find.byType(GlassPanel)), findsWidgets);
    }

    // 设置 / 玻璃工坊
    final nav = tester.state<NavigatorState>(find.byType(Navigator).first);
    nav.pop();
    await tester.pumpAndSettle();
    nav.push(MaterialPageRoute(builder: (_) => const SettingsPage()));
    await tester.pumpAndSettle();
    expect(find.text('模型服务'), findsOneWidget);
    nav.push(MaterialPageRoute(builder: (_) => const GlassStudioPage()));
    await tester.pumpAndSettle();
    expect(find.byType(GlassSlider), findsNWidgets(GlassKey.values.length));
    await tester.pumpWidget(const SizedBox());
    await tester.runAsync(() => s.store.db.close());
  });
}
