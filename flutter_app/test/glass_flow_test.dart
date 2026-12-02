// UI 底层重构（2026-12-02）结构回归测试：
// - flow 模式（默认）的 GlassPanel 是普通 Widget：树里不许出现 BackdropFilter；
// - overlay 模式（悬浮件白名单）保留框架 BackdropFilter（图层树有 BackdropFilterLayer）；
// - 共享磨砂纹理在背景/视口就绪后由控制器生成一次（页面背景层整屏共用）；
// - 边光是轻量 CustomPainter（RimPainter），不是自定义 RenderObject。
// 注意：测试环境无 Impeller、折射自动关；这里只验结构，视觉/流畅度以真机录屏为准。
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/glass/glass.dart';

const _bg = GradientBackground('t-flow', '测试背景', [Color(0xFFFFE3C9), Color(0xFFF7B5C8), Color(0xFF9FB6F2)]);

Widget _host(GlassController c, Widget child, GlobalKey key) => RepaintBoundary(
      key: key,
      child: MediaQuery(
        data: const MediaQueryData(size: Size(400, 800)),
        child: Directionality(
          textDirection: TextDirection.ltr,
          child: GlassScope(controller: c, child: GlassBackdrop(child: child)),
        ),
      ),
    );

String _layerTree(WidgetTester tester, GlobalKey key) {
  final ro = key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
  return ro.debugLayer?.toStringDeep() ?? '';
}

void main() {
  testWidgets('flow panel (default) is a plain widget: no BackdropFilter anywhere', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = GlassController();
    addTearDown(c.dispose);
    final key = GlobalKey();
    await tester.pumpWidget(_host(
      c,
      const Center(child: GlassPanel(width: 300, height: 120, child: SizedBox.expand())),
      key,
    ));
    await tester.pump();
    expect(find.byType(BackdropFilter), findsNothing);
    final tree = _layerTree(tester, key);
    expect(tree.contains('BackdropFilterLayer'), isFalse, reason: tree);
    // 边光来自 CustomPainter，不是自定义渲染对象
    final painters = tester.widgetList<CustomPaint>(find.byType(CustomPaint)).map((w) => w.painter);
    expect(painters.whereType<RimPainter>(), isNotEmpty);
  });

  testWidgets('overlay panel keeps framework BackdropFilter', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = GlassController();
    addTearDown(c.dispose);
    final key = GlobalKey();
    await tester.pumpWidget(_host(
      c,
      const Center(child: GlassPanel(mode: GlassMode.overlay, width: 300, height: 120, child: SizedBox.expand())),
      key,
    ));
    await tester.pump();
    expect(find.byType(BackdropFilter), findsWidgets);
    final tree = _layerTree(tester, key);
    expect(tree.contains('BackdropFilterLayer'), isTrue, reason: tree);
  });

  testWidgets('GlassModeScope forces overlay for descendants', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = GlassController();
    addTearDown(c.dispose);
    final key = GlobalKey();
    await tester.pumpWidget(_host(
      c,
      const GlassModeScope(
        mode: GlassMode.overlay,
        child: Center(child: GlassPanel(width: 300, height: 120, child: SizedBox.expand())),
      ),
      key,
    ));
    await tester.pump();
    expect(find.byType(BackdropFilter), findsWidgets);
  });

  testWidgets('shared frost texture is generated once by the controller', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = GlassController();
    addTearDown(c.dispose);
    await tester.runAsync(() async {
      await c.setBackground(_bg);
    });
    c.setViewport(const Size(400, 800));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 150)));
    expect(c.frostImage, isNotNull);
    expect(c.frostImage!.width, 400);
    expect(c.frostImage!.height, 800);
  });
}
