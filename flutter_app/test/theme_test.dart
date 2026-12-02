// 主题：旧版 12 套配色完整移植、每套的场景背景都存在、选主题即生效并持久化。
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
import 'package:musechat/data/settings.dart';
import 'package:musechat/glass/glass.dart';
import 'package:musechat/main.dart';
import 'package:musechat/services.dart';
import 'package:musechat/ui/common.dart';
import 'package:musechat/ui/settings_pages.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  test('12 themes from web v1.3.0, unique ids, scenes exist', () {
    expect(kThemes.length, 12);
    expect(kThemes.map((t) => t.id).toList(),
        ['lavender', 'clover', 'peach', 'night', 'satin', 'scrapbook', 'vampire', 'mint', 'ocean', 'pixel', 'paper', 'classic']);
    final ids = kAllThemes.map((t) => t.id).toSet();
    expect(ids.length, kAllThemes.length);
    for (final t in kAllThemes) {
      final bg = kBuiltinBackgrounds.where((b) => b.id == t.background);
      expect(bg, isNotEmpty, reason: '${t.id} 的场景 ${t.background} 不存在');
    }
    expect(themeById('nope').id, 'muse');
    expect(themeById('ocean').accent, const Color(0xFF4FD1E8));
  });

  testWidgets('theme picker: tap → applied + persisted + scene switched', (tester) async {
    tester.view.physicalSize = const Size(720, 1600);
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.reset);
    late Services s;
    await tester.runAsync(() async {
      SharedPreferences.setMockInitialValues({});
      final settings = Settings.forTest(await SharedPreferences.getInstance());
      final store = ChatStore(AppDb(NativeDatabase.memory()));
      await store.init(userName: '忆忆');
      final glass = GlassController(
        background: kBuiltinBackgrounds[1],
        theme: themeById(settings.theme),
        onThemeChanged: (t) => settings.theme = t.id,
        onBackgroundChanged: (b) => settings.background = b.encode(),
      );
      await glass.setBackground(glass.background);
      glass.setViewport(const Size(360, 800));
      final agents = AgentHub(store: store, settings: settings);
      s = Services(settings: settings, store: store, engine: ReplyEngine(store: store, settings: settings, agents: agents), agents: agents, glass: glass);
    });
    expect(s.glass.theme.id, 'muse');
    final key = GlobalKey();
    await tester.pumpWidget(RepaintBoundary(key: key, child: MuseApp(services: s)));
    await tester.pump();
    museNavigatorKey.currentState!.push(glassRoute(const ThemePickerPage()));
    await tester.pumpAndSettle();
    expect(find.text('薰衣草奶'), findsOneWidget);

    final ocean = find.byKey(const ValueKey('theme_ocean'));
    await tester.scrollUntilVisible(ocean, 200, scrollable: find.byType(Scrollable).first);
    await tester.tap(ocean);
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 400)));
    await tester.pumpAndSettle();
    expect(s.glass.theme.id, 'ocean');
    expect(s.settings.theme, 'ocean');
    expect(s.glass.background.id, 'ocean');
    expect(s.settings.background, 'ocean');
    // MaterialApp 的光标色跟主题走
    final ctx = tester.element(find.byType(ThemePickerPage));
    expect(Theme.of(ctx).textSelectionTheme.cursorColor, const Color(0xFF4FD1E8));
    expect(accentOf(ctx), const Color(0xFF4FD1E8));

    await tester.runAsync(() async {
      final ro = key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
      final img = await ro.toImage(pixelRatio: 1);
      final bytes = await img.toByteData(format: ui.ImageByteFormat.png);
      File('test/output/theme_picker.png')
        ..parent.createSync(recursive: true)
        ..writeAsBytesSync(bytes!.buffer.asUint8List());
    });
    await tester.pumpWidget(const SizedBox());
    await tester.runAsync(() => s.store.db.close());
  });
}
