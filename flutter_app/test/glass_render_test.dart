// §9 验收 1–3 的「准 golden」测试（重构版）：渲染真实 widget 树，读取每张卡
// RimPainter 实际用于绘制的边光参数，并把截图写到 test/output/*.png 供人工对照。
// 与旧实现的差别（工单结构决定）：边光在卡片绘制时按其位置算一次，滚动途中
// 不逐帧重算——§9-2 因此改为「位置→光照」映射的连续性/强度差验证（纯查表＋
// 两处静置卡实测），滚动中的逐帧跟随差异已在重构报告里点名待裁。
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

/// 确认树里有 RimPainter，并读最近一次实际绘制用的光照（静态调试钩子）。
RimLighting _lastLighting(WidgetTester tester) {
  final painters = tester.widgetList<CustomPaint>(find.byType(CustomPaint)).map((w) => w.painter).whereType<RimPainter>();
  expect(painters, isNotEmpty, reason: '应至少有一块玻璃卡带 RimPainter');
  final l = RimPainter.debugLastPaintedLighting;
  expect(l, isNotNull, reason: 'RimPainter 应已实际绘制过');
  return l!;
}

void main() {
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
    final l = _lastLighting(tester);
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

  testWidgets('§9-2 position→lighting map: strong ratio, continuous (no jumps)', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = await _controller(tester, _diag);
    c.setViewport(const Size(400, 800));
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
    expect(c.field.isFallback, isFalse);
    // 沿对角线从左上（亮）到右下（暗）逐点查表：强度比 >3、相邻步进 <0.12（无跳变）
    const vp = Size(400, 800);
    final ks = <double>[];
    for (var i = 0; i <= 60; i++) {
      final t = i / 60;
      final rect = Rect.fromLTWH(20 + t * 60, 60 + t * 560, 300, 100);
      ks.add(lightingFor(c.field, c.params, rect, vp).k);
    }
    var maxStep = 0.0;
    for (var i = 1; i < ks.length; i++) {
      maxStep = (ks[i] - ks[i - 1]).abs() > maxStep ? (ks[i] - ks[i - 1]).abs() : maxStep;
    }
    // ignore: avoid_print
    print('§9-2 k from ${ks.first.toStringAsFixed(3)} (bright) to ${ks.last.toStringAsFixed(3)} (dark); max step ${maxStep.toStringAsFixed(3)}');
    expect(ks.first / ks.last, greaterThan(3)); // 亮处明显更强
    expect(maxStep, lessThan(0.12)); // 无跳变
    // 静置实测：同一张卡先后放在亮处/暗处（重绘），RimPainter 用到的 k 与查表一致
    final key = GlobalKey();
    Future<double> kAt(Alignment a) async {
      await tester.pumpWidget(_host(
        c,
        Align(alignment: a, child: const GlassPanel(width: 300, height: 100, child: SizedBox.expand())),
        key,
      ));
      await tester.pump();
      await tester.pump();
      return _lastLighting(tester).k;
    }

    final kBright = await kAt(const Alignment(0, -0.75));
    final kDark = await kAt(const Alignment(0, 0.85));
    // ignore: avoid_print
    print('§9-2 placed card k: bright=$kBright dark=$kDark');
    expect(kBright, greaterThan(kDark));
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
    final k0 = _lastLighting(tester).k;
    c.setValue(GlassKey.rim, 20);
    await tester.pump();
    expect(_lastLighting(tester).k, lessThan(k0 * 0.5));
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
