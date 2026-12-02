// 哈克 UI 规则自检（规则二/四）：图标按钮 = 固定方盒 + 布局居中，
// 逐钮断言「图标包围盒中心 vs 控件几何中心」差值 ≤ 0.5px（结构居中应为 0）；
// 播放三角为例外：断言其右移量恰为具名常量 kPlayTriangleShiftFactor × 钮宽。
// 注：这里量的是 Icon 控件盒中心（结构层）；字形墨迹级包围盒需真机截图量测，
// 已在重构报告里点名。
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:musechat/glass/glass.dart';
import 'package:musechat/ui/media_views.dart';

Widget _host(GlassController c, Widget child) => MediaQuery(
      data: const MediaQueryData(size: Size(400, 800)),
      child: Directionality(
        textDirection: TextDirection.ltr,
        child: GlassScope(controller: c, child: GlassBackdrop(child: Center(child: child))),
      ),
    );

void main() {
  // App 里实际用到的全部 GlassRoundButton 尺寸（见 layout-freeze.md）
  const sizes = [28.0, 30.0, 34.0, 36.0, 42.0, 44.0, 46.0, 62.0, 64.0];

  for (final s in sizes) {
    testWidgets('round button ${s.toInt()}px: icon centered within 0.5px', (tester) async {
      tester.view.physicalSize = const Size(400, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final c = GlassController();
      addTearDown(c.dispose);
      await tester.pumpWidget(_host(c, GlassRoundButton(icon: Icons.favorite_border_rounded, size: s, onTap: () {})));
      await tester.pump();
      final btn = find.byType(GlassRoundButton);
      final icon = find.descendant(of: btn, matching: find.byType(Icon));
      final bc = tester.getCenter(btn);
      final ic = tester.getCenter(icon);
      final dx = (ic.dx - bc.dx).abs(), dy = (ic.dy - bc.dy).abs();
      // ignore: avoid_print
      print('round $s: dx=$dx dy=$dy');
      expect(dx, lessThanOrEqualTo(0.5));
      expect(dy, lessThanOrEqualTo(0.5));
    });
  }

  testWidgets('play triangle: shifted right by the named-constant factor only', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = GlassController();
    addTearDown(c.dispose);
    await tester.pumpWidget(_host(c, const GlassRoundButton(icon: Icons.play_arrow_rounded, size: 62, onTap: null)));
    await tester.pump();
    final btn = find.byType(GlassRoundButton);
    final icon = find.descendant(of: btn, matching: find.byType(Icon));
    final bc = tester.getCenter(btn);
    final ic = tester.getCenter(icon);
    final dx = ic.dx - bc.dx, dy = (ic.dy - bc.dy).abs();
    // ignore: avoid_print
    print('play 62: dx=$dx (expect ${62 * kPlayTriangleShiftFactor}) dy=$dy');
    expect(dx, closeTo(62 * kPlayTriangleShiftFactor, 0.5));
    expect(dy, lessThanOrEqualTo(0.5));
  });

  testWidgets('video play badge (44px static): shifted by the named-constant factor', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = GlassController();
    addTearDown(c.dispose);
    await tester.pumpWidget(_host(c, const GlassRoundButtonStatic(icon: Icons.play_arrow_rounded)));
    await tester.pump();
    final btn = find.byType(GlassRoundButtonStatic);
    final icon = find.descendant(of: btn, matching: find.byType(Icon));
    final bc = tester.getCenter(btn);
    final ic = tester.getCenter(icon);
    final dx = ic.dx - bc.dx, dy = (ic.dy - bc.dy).abs();
    // ignore: avoid_print
    print('badge 44: dx=$dx (expect ${44 * kPlayTriangleShiftFactor}) dy=$dy');
    expect(dx, closeTo(44 * kPlayTriangleShiftFactor, 0.5));
    expect(dy, lessThanOrEqualTo(0.5));
  });
}
