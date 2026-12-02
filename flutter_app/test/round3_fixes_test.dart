// 第三轮修复的结构回归测试：
// - 2a：Pressable 的 dimWhenDisabled 开关——默认（true）不可点时仍压暗 0.45；
//   传 false 时不可点也不压暗；GlassTile 接线后无 onTap 的行不被压暗。
// - 1a：FrameSignal.ping 同帧同步通知、同帧节流、下一帧可再通知。
// 注意：测试环境无 Impeller，这里只验结构/语义，视觉与流畅度以真机录屏为准。
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/glass/glass.dart';
import 'package:musechat/ui/common.dart';

void main() {
  group('2a Pressable dimWhenDisabled', () {
    Future<double> opacityOf(WidgetTester tester, Widget w) async {
      await tester.pumpWidget(Directionality(textDirection: TextDirection.ltr, child: w));
      final ao = tester.widget<AnimatedOpacity>(find.byType(AnimatedOpacity));
      return ao.opacity;
    }

    testWidgets('default: disabled pressable dims to 0.45', (tester) async {
      final op = await opacityOf(tester, const Pressable(child: SizedBox(width: 10, height: 10)));
      expect(op, 0.45);
    });

    testWidgets('dimWhenDisabled: false keeps full opacity when disabled', (tester) async {
      final op = await opacityOf(
          tester, const Pressable(dimWhenDisabled: false, child: SizedBox(width: 10, height: 10)));
      expect(op, 1.0);
    });

    testWidgets('enabled pressable stays at full opacity', (tester) async {
      final op = await opacityOf(
          tester, Pressable(onTap: () {}, child: const SizedBox(width: 10, height: 10)));
      expect(op, 1.0);
    });

    testWidgets('GlassTile without onTap is not dimmed', (tester) async {
      tester.view.physicalSize = const Size(400, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final c = GlassController();
      addTearDown(c.dispose);
      await tester.pumpWidget(MediaQuery(
        data: const MediaQueryData(size: Size(400, 800)),
        child: Directionality(
          textDirection: TextDirection.ltr,
          child: GlassScope(
            controller: c,
            child: const GlassBackdrop(
              child: Center(child: GlassTile(title: '内心独白', trailing: SizedBox(width: 10, height: 10))),
            ),
          ),
        ),
      ));
      final ao = tester.widget<AnimatedOpacity>(
        find.descendant(of: find.byType(GlassTile), matching: find.byType(AnimatedOpacity)),
      );
      expect(ao.opacity, 1.0);
    });
  });

  group('1a FrameSignal same-frame ping', () {
    testWidgets('ping notifies synchronously, throttled within the frame', (tester) async {
      final s = FrameSignal();
      addTearDown(s.dispose);
      var n = 0;
      s.addListener(() => n++);
      s.ping();
      expect(n, 1, reason: '同帧同步通知，不等下一帧开头');
      s.ping();
      expect(n, 1, reason: '同一帧内第二次 ping 被节流');
      await tester.pump(); // 帧末 post-frame 回调复位节流标志
      s.ping();
      expect(n, 2, reason: '下一帧可再次通知');
    });
  });
}
