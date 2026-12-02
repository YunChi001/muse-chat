// 进入链修法 A＋B 结构回归测试（2026-12-02，依据 settings-switch-audit）：
// - A：glassRoute 的页面内容外包 RepaintBoundary——推入转场期间内容子树
//   光栅复用、不逐帧重绘（断言：路由的 SlideTransition 之下、页面之上
//   存在一层 RepaintBoundary）。
// - B：GlassPanel 的阴影不再实时高斯——_ShadowPainter.paint 只贴缓存纹理
//   （源码断言：该类内无 MaskFilter 构造、走 drawImageRect；模糊只发生在
//   GlassShadowCache 的一次性纹理生成里），且纹理能真实落地进缓存。
// 注意：测试环境无 Impeller，这里只验结构；流畅度/视觉以真机录屏为准。
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/glass/glass.dart';
import 'package:musechat/ui/common.dart';

void main() {
  testWidgets('A: glassRoute wraps page content in a RepaintBoundary', (
    tester,
  ) async {
    final navKey = GlobalKey<NavigatorState>();
    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Navigator(
          key: navKey,
          onGenerateRoute: (_) => PageRouteBuilder<void>(
            pageBuilder: (context, a, sa) => const SizedBox.expand(),
          ),
        ),
      ),
    );
    const pageKey = Key('entry-fix-target');
    navKey.currentState!.push(
      glassRoute(const SizedBox(key: pageKey, width: 10, height: 10)),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(pageKey), findsOneWidget);
    // 转场层（SlideTransition）之下必须有 RepaintBoundary 钉住内容图层
    final slide = find.ancestor(
      of: find.byKey(pageKey),
      matching: find.byType(SlideTransition),
    );
    expect(slide, findsWidgets);
    expect(
      find.descendant(of: slide, matching: find.byType(RepaintBoundary)),
      findsWidgets,
    );
    expect(
      find.ancestor(
        of: find.byKey(pageKey),
        matching: find.byType(RepaintBoundary),
      ),
      findsWidgets,
    );
  });

  test('B: _ShadowPainter paints cached texture, never builds a MaskFilter', () {
    final src = File('lib/glass/glass_panel.dart').readAsStringSync();
    final start = src.indexOf('class _ShadowPainter');
    final end = src.indexOf('class GlassShadowCache', start);
    expect(start, greaterThanOrEqualTo(0));
    expect(end, greaterThan(start));
    final painter = src.substring(start, end);
    expect(
      painter.contains('MaskFilter'),
      isFalse,
      reason: '阴影 paint 不许再构造 MaskFilter（实时高斯已改缓存纹理）',
    );
    expect(painter.contains('drawImageRect'), isTrue);
    // 模糊没有被偷工减掉：它只发生在缓存的一次性纹理生成里
    final cache = src.substring(end);
    expect(cache.contains('MaskFilter.blur'), isTrue);
  });

  testWidgets('B: shadow texture actually lands in the cache', (tester) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = GlassController();
    addTearDown(c.dispose);
    await tester.pumpWidget(
      MediaQuery(
        data: const MediaQueryData(size: Size(400, 800)),
        child: Directionality(
          textDirection: TextDirection.ltr,
          child: GlassScope(
            controller: c,
            child: const GlassBackdrop(
              child: Center(
                child: GlassPanel(
                  width: 300,
                  height: 120,
                  child: SizedBox.expand(),
                ),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    // 纹理生成是异步的（Picture.toImage）：给真实引擎时间落地再重绘一帧
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 300)),
    );
    await tester.pump();
    expect(GlassShadowCache.instance.cachedTextureCount, greaterThan(0));
  });
}
