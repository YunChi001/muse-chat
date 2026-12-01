// §9 验收 1–2 的「准 golden」测试：渲染真实 widget 树，读取每张卡实际用于绘制的边光参数，
// 并把截图写到 test/output/*.png 供人工对照。
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/glass/glass.dart';

const _diag = GradientBackground('t-diag', '测试：左上来光', [Color(0xFFFFFFFF), Color(0xFF9A8FB0), Color(0xFF1A1426)]);
const _side = GradientBackground('t-side', '测试：左侧来光', [Color(0xFFFFFFFF), Color(0xFF6E6585), Color(0xFF120E1C)],
    begin: Alignment.centerLeft, end: Alignment.centerRight);

Future<void> _save(WidgetTester tester, GlobalKey key, String name) async {
  await tester.runAsync(() async {
    final ro = key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
    final img = await ro.toImage(pixelRatio: 1);
    final bytes = await img.toByteData(format: ui.ImageByteFormat.png);
    final f = File('test/output/$name.png');
    f.parent.createSync(recursive: true);
    f.writeAsBytesSync(bytes!.buffer.asUint8List());
  });
}

Future<GlassController> _controller(WidgetTester tester, BackgroundSpec bg, {GlassParams? params}) async {
  final c = GlassController(params: params ?? GlassParams.defaults);
  await tester.runAsync(() async {
    await c.setBackground(bg);
  });
  return c;
}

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

void main() {
  setUp(() {});

  testWidgets('§9-1 side light: lit edge vs back edge difference is obvious', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = await _controller(tester, _side);
    final key = GlobalKey();
    await tester.pumpWidget(_host(
      c,
      const Align(
        alignment: Alignment(0, -0.2),
        child: GlassPanel(width: 300, height: 120, child: SizedBox.expand()),
      ),
      key,
    ));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
    c.setViewport(const Size(400, 800));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
    await tester.pump();
    await tester.pump();

    expect(c.field.isFallback, isFalse);
    final rim = tester.renderObject<RenderRim>(find.byType(GlassPanel).first.evaluate().isEmpty
        ? find.byType(GlassPanel)
        : find.descendant(of: find.byType(GlassPanel), matching: find.byWidgetPredicate((w) => w.runtimeType.toString() == '_RimLayer')));
    final l = rim.debugLastLighting!;
    // 光从左侧来：左边明显亮，右边几乎无光
    final left = l.alphaFor(270), right = l.alphaFor(90), top = l.alphaFor(0), bottom = l.alphaFor(180);
    // ignore: avoid_print
    print('§9-1 angle=${l.angle.toStringAsFixed(1)} local=${l.local.toStringAsFixed(2)} '
        'L=${left.toStringAsFixed(3)} R=${right.toStringAsFixed(3)} T=${top.toStringAsFixed(3)} B=${bottom.toStringAsFixed(3)}');
    expect(l.angle, inInclusiveRange(240, 300));
    expect(left / right, greaterThan(5));
    expect(left - right, greaterThan(0.3)); // 一眼可见：绝对差也大
    expect(top, closeTo(bottom, 0.15));
    await _save(tester, key, 'rim_item1_side_light');
  });

  testWidgets('§9-2 sliding from bright to dark: rim strength changes continuously', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = await _controller(tester, _diag);
    final key = GlobalKey();
    final sc = ScrollController();
    await tester.pumpWidget(_host(
      c,
      GlassScrollSignal(
        child: ListView(
          controller: sc,
          padding: const EdgeInsets.only(top: 700, bottom: 900),
          children: const [GlassPanel(height: 80, child: SizedBox.expand())],
        ),
      ),
      key,
    ));
    c.setViewport(const Size(400, 800));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
    await tester.pump();
    final rim = tester.renderObject<RenderRim>(
        find.byWidgetPredicate((w) => w.runtimeType.toString() == '_RimLayer'));
    final ks = <double>[];
    for (var i = 0; i <= 60; i++) {
      sc.jumpTo(i * 11.0);
      await tester.pump(); // 逐帧信号
      await tester.pump();
      ks.add(rim.debugLastLighting!.k);
    }
    var maxStep = 0.0;
    for (var i = 1; i < ks.length; i++) {
      maxStep = (ks[i] - ks[i - 1]).abs() > maxStep ? (ks[i] - ks[i - 1]).abs() : maxStep;
    }
    // ignore: avoid_print
    print('§9-2 k from ${ks.first.toStringAsFixed(3)} (bottom, dark) to ${ks.last.toStringAsFixed(3)} (top, bright); max step ${maxStep.toStringAsFixed(3)}');
    expect(ks.last / ks.first, greaterThan(3)); // 亮处明显更强
    expect(maxStep, lessThan(0.12)); // 无跳变
    await _save(tester, key, 'rim_item2_after_scroll');
  });

  testWidgets('§9-3 hairline / rim sliders take effect on the edge immediately', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = await _controller(tester, _diag);
    final key = GlobalKey();
    await tester.pumpWidget(_host(c, const Center(child: GlassPanel(width: 300, height: 120)), key));
    c.setViewport(const Size(400, 800));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
    await tester.pump();
    final rim = tester.renderObject<RenderRim>(find.byWidgetPredicate((w) => w.runtimeType.toString() == '_RimLayer'));
    final k0 = rim.debugLastLighting!.k;
    c.setValue(GlassKey.rim, 20);
    await tester.pump();
    expect(rim.debugLastLighting!.k, lessThan(k0 * 0.5));
    c.setValue(GlassKey.hairline, 3);
    await tester.pump();
    await _save(tester, key, 'rim_item3_hairline3');
  });

  testWidgets('real wallpapers analyse without fallback and render', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    for (final bg in kBuiltinBackgrounds.take(4)) {
      final c = await _controller(tester, bg);
      c.setViewport(const Size(400, 800));
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 150)));
      final key = GlobalKey();
      await tester.pumpWidget(_host(
        c,
        ListView(padding: const EdgeInsets.fromLTRB(20, 60, 20, 20), children: [
          for (var i = 0; i < 6; i++)
            const Padding(padding: EdgeInsets.only(bottom: 16), child: GlassPanel(height: 90)),
        ]),
        key,
      ));
      await tester.pump();
      // ignore: avoid_print
      print('${bg.id}: fallback=${c.field.isFallback} light=${c.field.light} p8=${c.field.p8.toStringAsFixed(2)} p92=${c.field.p92.toStringAsFixed(2)}');
      expect(c.field.isFallback, isFalse);
      await _save(tester, key, 'wallpaper_${bg.id}');
      await tester.pumpWidget(const SizedBox());
      c.dispose();
    }
  });
}
