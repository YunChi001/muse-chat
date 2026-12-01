/// 全屏背景层：按 cover/center 画壁纸（与分析画布同一个 painter），并把视口尺寸告诉控制器。
/// 背景放在自己的 RepaintBoundary 里，滚动 / 内容变化都不会重画它。
library;

import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import 'background.dart';
import 'glass_controller.dart';

class GlassBackdrop extends StatelessWidget {
  const GlassBackdrop({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = GlassScope.of(context);
    final size = MediaQuery.sizeOf(context);
    // 视口尺寸变化（旋转 / 分屏）→ 控制器内部防抖 220ms 再重采样
    WidgetsBinding.instance.addPostFrameCallback((_) => c.setViewport(size));
    return Stack(fit: StackFit.expand, children: [
      RepaintBoundary(
        child: CustomPaint(
          painter: _BgPainter(c.background, c.image),
          size: Size.infinite,
        ),
      ),
      BackdropGroup(child: child),
    ]);
  }
}

class _BgPainter extends CustomPainter {
  _BgPainter(this.spec, this.image);
  final BackgroundSpec spec;
  final ui.Image? image;

  @override
  void paint(Canvas canvas, Size size) {
    paintBackground(canvas, Offset.zero & size, spec, image);
  }

  @override
  bool shouldRepaint(_BgPainter old) => old.spec != spec || old.image != image;
}
