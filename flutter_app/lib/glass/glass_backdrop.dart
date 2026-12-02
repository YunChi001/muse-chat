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

class GlassBackdrop extends StatefulWidget {
  const GlassBackdrop({super.key, required this.child});
  final Widget child;

  @override
  State<GlassBackdrop> createState() => _GlassBackdropState();
}

/// 页内「运动信号」：本页任一滚动视图滚动时触发（每次 ScrollUpdate 一次，
/// markNeedsPaint 天然按帧合并）。只有边光层（各自独立 RepaintBoundary 的
/// 小图层）订阅它——滚动时只重录边光几笔，不 build、不 layout、不重画卡片内容。
class GlassMotion extends ChangeNotifier {
  void tick() => notifyListeners();
}

/// 向下提供本页的 [GlassMotion]（读取不建依赖：通知走 Listenable，不走 rebuild）。
class GlassMotionScope extends InheritedWidget {
  const GlassMotionScope({super.key, required this.motion, required super.child});
  final GlassMotion motion;

  static GlassMotion? maybeOf(BuildContext context) =>
      context.getInheritedWidgetOfExactType<GlassMotionScope>()?.motion;

  @override
  bool updateShouldNotify(GlassMotionScope old) => old.motion != motion;
}

class _GlassBackdropState extends State<GlassBackdrop> {
  final GlassMotion _motion = GlassMotion();
  Size? _lastViewport;
  double? _lastDpr;

  @override
  void dispose() {
    _motion.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = GlassScope.of(context);
    final size = MediaQuery.sizeOf(context);
    final dpr = MediaQuery.devicePixelRatioOf(context);
    // 视口尺寸变化（旋转 / 分屏）→ 控制器内部防抖 220ms 再重采样 / 重算纹理。
    // 只在尺寸真的变了时才排回调（原先每次 build 都排一个）。
    if (size != _lastViewport || dpr != _lastDpr) {
      _lastViewport = size;
      _lastDpr = dpr;
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => c.setViewport(size, devicePixelRatio: dpr),
      );
    }
    return GlassOrigin(
      child: NotificationListener<ScrollUpdateNotification>(
        onNotification: (_) {
          _motion.tick();
          return false;
        },
        child: GlassMotionScope(
          motion: _motion,
          // 悬浮件（顶栏钮 / 标签栏 / 输入栏）共用一次 backdrop 快照（BackdropGroup）：
          // Impeller 上每个独立 BackdropFilter 都要把整屏渲染目标结束、解析、拷贝一次，
          // 一页 6–8 个就是每帧 6–8 次整屏拷贝；分组后每帧只拷一次。
          child: BackdropGroup(
            child: Stack(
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
                widget.child,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// 页面原点标记：边光层用「到本标记的变换 + 本标记的布局位置」求自己在屏幕上的
/// 矩形——排除路由转场的位移（转场在标记之外），包含滚动偏移（滚动在标记之内）。
class GlassOrigin extends SingleChildRenderObjectWidget {
  const GlassOrigin({super.key, super.child});
  @override
  RenderGlassOrigin createRenderObject(BuildContext context) => RenderGlassOrigin();
}

class RenderGlassOrigin extends RenderProxyBox {
  /// 本标记在屏幕上的布局位置（逐级累加 parentData.offset，不含绘制变换）。
  Offset get screenOrigin {
    var origin = Offset.zero;
    RenderObject? n = this;
    while (n != null && n.parent is RenderBox) {
      final pd = n.parentData;
      if (pd is BoxParentData) origin += pd.offset;
      n = n.parent;
    }
    return origin;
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
