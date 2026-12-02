// 性能修复回归（docs/PERF.md）：
// - 边光内晕不再用 MaskFilter（Impeller 每帧离屏 pass 的头号来源）；剖面与旧 σ3 口径一致；
// - 悬浮件内部的玻璃不再嵌套第二层 backdrop；悬浮件共用页面级 BackdropGroup；
// - 边光层自成 RepaintBoundary，滚动时按卡片屏幕位置重算光照；
// - 帧统计纯函数。
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/core/perf.dart';
import 'package:musechat/glass/glass.dart';

Widget _host(GlassController c, Widget child) => MediaQuery(
      data: const MediaQueryData(size: Size(400, 800)),
      child: Directionality(
        textDirection: TextDirection.ltr,
        child: GlassScope(controller: c, child: GlassBackdrop(child: child)),
      ),
    );

void main() {
  test('inner glow profile matches 4px stroke blurred by sigma 3, clipped inside', () {
    expect(innerGlowProfile(0), closeTo(0.495, 0.01));
    expect(innerGlowProfile(2), closeTo(0.408, 0.01));
    expect(innerGlowProfile(4), closeTo(0.229, 0.01));
    expect(innerGlowProfile(8), lessThan(0.03));
    expect(innerGlowProfile(kInnerGlowDepth), lessThan(0.01));
    // 单调递减
    for (var d = 0.0; d < 9; d += 0.5) {
      expect(innerGlowProfile(d + 0.5), lessThanOrEqualTo(innerGlowProfile(d)));
    }
  });

  test('rim painting code never builds a MaskFilter', () {
    final src = File('lib/glass/glass_panel.dart').readAsStringSync();
    final start = src.indexOf('void paintRim(');
    final end = src.indexOf('/* ───────────────────────── 阴影');
    expect(start, greaterThan(0));
    expect(end, greaterThan(start));
    // 去掉注释再查（注释里会提到 MaskFilter）
    final rim = src.substring(start, end).split('\n').where((l) => !l.trimLeft().startsWith('//')).join('\n');
    expect(rim.contains('MaskFilter('), isFalse);
    expect(rim.contains('MaskFilter.blur'), isFalse);
  });

  testWidgets('nested glass inside an overlay panel does not add a second backdrop', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = GlassController();
    addTearDown(c.dispose);
    await tester.pumpWidget(_host(
      c,
      const Center(
        child: GlassPanel(
          mode: GlassMode.overlay,
          width: 300,
          height: 80,
          child: Center(child: GlassPanel(width: 100, height: 40)),
        ),
      ),
    ));
    await tester.pump();
    expect(find.byType(BackdropFilter), findsOneWidget);
    expect(find.byType(BackdropGroup), findsOneWidget);
  });

  testWidgets('rim layer is its own repaint boundary and lighting follows scroll position', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = GlassController();
    addTearDown(c.dispose);
    final ctrl = ScrollController();
    addTearDown(ctrl.dispose);
    await tester.pumpWidget(_host(
      c,
      ListView(
        controller: ctrl,
        children: [
          const SizedBox(height: 300),
          const GlassPanel(height: 80),
          const SizedBox(height: 2000),
        ],
      ),
    ));
    await tester.pump();
    final rp = tester.widgetList<CustomPaint>(find.byType(CustomPaint)).map((w) => w.painter).whereType<RimPainter>().first;
    expect(rp.screenRect, isNotNull);
    expect(rp.screenRect!.top, closeTo(300, 0.5));
    ctrl.jumpTo(120);
    await tester.pump();
    final rp2 = tester.widgetList<CustomPaint>(find.byType(CustomPaint)).map((w) => w.painter).whereType<RimPainter>().first;
    expect(rp2.screenRect!.top, closeTo(180, 0.5));
    // 宿主是独立重绘边界
    final custom = tester.renderObject(find.byWidgetPredicate((w) => w is CustomPaint && w.painter is RimPainter));
    expect(custom.parent!.isRepaintBoundary, isTrue);
  });

  test('FrameStats aggregates fps, p90 and over-budget frames', () {
    final s = FrameStats.of([for (var i = 0; i < 10; i++) (i.toDouble(), i >= 8 ? 20.0 : 4.0)], 120);
    expect(s.frames, 10);
    expect(s.budgetMs, closeTo(8.33, 0.01));
    expect(s.rasterP90Ms, 20);
    expect(s.jank, 2); // i=8、i=9 两帧光栅 20ms 超预算（i=9 的 build 9ms 也超，同帧只算一次）
  });
}
