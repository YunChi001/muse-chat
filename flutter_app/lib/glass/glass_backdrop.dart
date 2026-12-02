/// 页面背景层（重构版）：整页一层共享磨砂。
///
/// 把控制器缓存的整屏磨砂纹理（壁纸＋blur＋饱和，只算一遍）按屏幕对齐铺满，
/// 内容（卡片、列表）全部在它之上滚动——卡片不再各自采样或滤镜。
/// 纹理未就绪时退回画原始壁纸（与分析画布同一个 painter，所见即所采样）。
/// 背景在自己的 RepaintBoundary 里，滚动 / 内容变化都不重画它。
library;

import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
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
    // 视口尺寸变化（旋转 / 分屏）→ 控制器内部防抖 220ms 再重采样 / 重算纹理
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => c.setViewport(
        size,
        devicePixelRatio: MediaQuery.devicePixelRatioOf(context),
      ),
    );
    return Stack(
      fit: StackFit.expand,
      children: [
        RepaintBoundary(
          child: _Bg(
            spec: c.background,
            image: c.image,
            frost: c.frostImage,
            frostScale: c.frostScale,
            screen: size,
          ),
        ),
        child,
      ],
    );
  }
}

class _Bg extends LeafRenderObjectWidget {
  const _Bg({
    required this.spec,
    required this.image,
    required this.frost,
    required this.frostScale,
    required this.screen,
  });
  final BackgroundSpec spec;
  final ui.Image? image;
  final ui.Image? frost;
  final double frostScale;
  final Size screen;

  @override
  RenderObject createRenderObject(BuildContext context) =>
      _RenderBg(spec, image, frost, frostScale, screen);

  @override
  void updateRenderObject(BuildContext context, _RenderBg r) {
    if (r.spec != spec ||
        r.image != image ||
        r.frost != frost ||
        r.frostScale != frostScale ||
        r.screen != screen) {
      r
        ..spec = spec
        ..image = image
        ..frost = frost
        ..frostScale = frostScale
        ..screen = screen
        ..markNeedsPaint();
    }
  }
}

class _RenderBg extends RenderBox {
  _RenderBg(this.spec, this.image, this.frost, this.frostScale, this.screen);
  BackgroundSpec spec;
  ui.Image? image;
  ui.Image? frost;
  double frostScale;
  Size screen;

  @override
  bool get sizedByParent => true;
  @override
  Size computeDryLayout(BoxConstraints constraints) => constraints.biggest;

  @override
  void paint(PaintingContext context, Offset offset) {
    final canvas = context.canvas;
    // 本页在屏幕上的位置（不含转场位移：用布局位置而不是绘制变换）
    var origin = Offset.zero;
    RenderObject? n = this;
    while (n != null && n.parent is RenderBox) {
      final pd = n.parentData;
      if (pd is BoxParentData) origin += pd.offset;
      n = n.parent;
    }
    canvas.save();
    canvas.clipRect(offset & size);
    final full = (offset - origin) & (screen.isEmpty ? size : screen);
    final f = frost;
    if (f != null && frostScale > 0) {
      // 共享磨砂纹理与屏幕 1:1 对应：本页只露出纹理中与自己重叠的那块，
      // 源/目标按比例裁剪（与旧逐卡取样同一套裁剪数学，现只在页级做一次）。
      final bounds =
          Offset.zero & Size(f.width.toDouble(), f.height.toDouble());
      final srcFull = Rect.fromLTWH(
        full.left * frostScale,
        full.top * frostScale,
        full.width * frostScale,
        full.height * frostScale,
      );
      final clipped = srcFull.intersect(bounds);
      if (!clipped.isEmpty) {
        final dst = Rect.fromLTWH(
          full.left + (clipped.left - srcFull.left) / frostScale,
          full.top + (clipped.top - srcFull.top) / frostScale,
          clipped.width / frostScale,
          clipped.height / frostScale,
        );
        canvas.drawImageRect(
          f,
          clipped,
          dst,
          Paint()..filterQuality = FilterQuality.low,
        );
      }
    } else {
      paintBackground(canvas, full, spec, image);
    }
    canvas.restore();
  }
}
