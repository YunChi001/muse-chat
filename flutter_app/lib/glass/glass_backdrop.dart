/// 背景层：按 cover/center 画壁纸（与分析画布同一个 painter），并把视口尺寸告诉控制器。
/// 背景始终按「整块屏幕」铺（平板双栏的半屏页面也一样），保证光源分析与所见一致。
/// 背景放在自己的 RepaintBoundary 里，滚动 / 内容变化都不会重画它。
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
    // 视口尺寸变化（旋转 / 分屏）→ 控制器内部防抖 220ms 再重采样
    WidgetsBinding.instance.addPostFrameCallback(
        (_) => c.setViewport(size, devicePixelRatio: MediaQuery.devicePixelRatioOf(context)));
    return Stack(fit: StackFit.expand, children: [
      RepaintBoundary(child: _Bg(spec: c.background, image: c.image, screen: size)),
      BackdropGroup(child: child),
    ]);
  }
}

class _Bg extends LeafRenderObjectWidget {
  const _Bg({required this.spec, required this.image, required this.screen});
  final BackgroundSpec spec;
  final ui.Image? image;
  final Size screen;

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderBg(spec, image, screen);

  @override
  void updateRenderObject(BuildContext context, _RenderBg r) {
    if (r.spec != spec || r.image != image || r.screen != screen) {
      r
        ..spec = spec
        ..image = image
        ..screen = screen
        ..markNeedsPaint();
    }
  }
}

class _RenderBg extends RenderBox {
  _RenderBg(this.spec, this.image, this.screen);
  BackgroundSpec spec;
  ui.Image? image;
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
    paintBackground(canvas, full, spec, image);
    canvas.restore();
  }
}
