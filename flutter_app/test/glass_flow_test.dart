// 结构重构（第二轮）回归测试：
// - flow 模式（默认）的 GlassPanel 图层树里不许出现 BackdropFilterLayer；
// - overlay 模式保留原 BackdropFilter 结构；
// - 共享磨砂纹理在背景/视口就绪后生成，且 flow 卡取样后仍无 BackdropFilterLayer。
// 注意：测试环境无 Impeller、折射自动关，overlay 只会产生分组 blur 那一层——足够区分两种模式。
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
  testWidgets('flow panel (default) has no BackdropFilterLayer', (tester) async {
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
    expect(
      find.byElementPredicate((e) => e.renderObject is RenderFlowGlass),
      findsWidgets,
    );
    final tree = _layerTree(tester, key);
    expect(tree.contains('BackdropFilterLayer'), isFalse, reason: tree);
  });

  testWidgets('overlay panel keeps BackdropFilterLayer', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = GlassController();
    addTearDown(c.dispose);
    final key = GlobalKey();
    await tester.pumpWidget(_host(
      c,
      const Center(
        child: GlassPanel(mode: GlassMode.overlay, width: 300, height: 120, child: SizedBox.expand()),
      ),
      key,
    ));
    await tester.pump();
    expect(
      find.byElementPredicate((e) => e.renderObject is RenderGlass),
      findsWidgets,
    );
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
      const Center(
        child: GlassModeScope(
          mode: GlassMode.overlay,
          child: GlassPanel(width: 300, height: 120, child: SizedBox.expand()),
        ),
      ),
      key,
    ));
    await tester.pump();
    final tree = _layerTree(tester, key);
    expect(tree.contains('BackdropFilterLayer'), isTrue, reason: tree);
  });

  testWidgets('shared frost texture is generated; flow card samples it filter-free', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = GlassController();
    addTearDown(c.dispose);
    await tester.runAsync(() async {
      await c.setBackground(_bg);
    });
    final key = GlobalKey();
    await tester.pumpWidget(_host(
      c,
      const Center(child: GlassPanel(width: 300, height: 120, child: SizedBox.expand())),
      key,
    ));
    c.setViewport(const Size(400, 800));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
    await tester.pump();
    expect(c.frostImage, isNotNull);
    expect(c.frostImage!.width, 400);
    expect(c.frostImage!.height, 800);
    final tree = _layerTree(tester, key);
    expect(tree.contains('BackdropFilterLayer'), isFalse, reason: tree);
  });
}
