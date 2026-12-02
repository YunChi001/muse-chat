/// GlassPanel —— 每个玻璃元素的三层结构（GLASS_SPEC §1）：
///   1. 玻璃层：分组 BackdropFilter（blur + 饱和矩阵 + 可选折射着色器）+ 半透明底色；折射只作用于这一层；
///   2. 边线 / 边光层：独立 render object，放在 RepaintBoundary 后面；滚动只重绘这一层；
///   3. 内容层：从不经过任何滤镜。
/// 外加一层只画在轮廓外面的淡阴影（§8.3）。
library;

import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import 'glass_controller.dart';
import 'glass_params.dart';
import 'light_field.dart';

/// 折射着色器（启动时加载一次；失败或非 Impeller 时为 null → 自动不折射）。
class GlassShaders {
  static ui.FragmentProgram? refract;
  static bool _loading = false;

  static Future<void> load() async {
    if (refract != null || _loading) return;
    _loading = true;
    try {
      if (ui.ImageFilter.isShaderFilterSupported) {
        refract = await ui.FragmentProgram.fromAsset('shaders/refract.frag');
      }
    } catch (_) {
      refract = null;
    }
    _loading = false;
  }
}

/// 玻璃轮廓几何（圆角矩形或圆）。
@immutable
class GlassShape {
  const GlassShape.rrect([this.radius]) : circle = false;
  const GlassShape.circle()
      : circle = true,
        radius = null;

  /// null = 跟随全局「圆角」参数。
  final double? radius;
  final bool circle;

  double resolveRadius(Size size, GlassParams p) {
    final maxR = math.min(size.width, size.height) / 2;
    if (circle) return maxR;
    return math.min(radius ?? p.radius, maxR);
  }

  RRect rrect(Rect rect, GlassParams p) => RRect.fromRectAndRadius(rect, Radius.circular(resolveRadius(rect.size, p)));

  @override
  bool operator ==(Object other) => other is GlassShape && other.radius == radius && other.circle == circle;
  @override
  int get hashCode => Object.hash(radius, circle);
}

/// 玻璃的两种渲染模式：
/// - [flow]（默认）：流动内容用。不带任何 BackdropFilter，直接从控制器缓存的
///   整屏共享磨砂纹理按自身全局矩形裁切取样（见 RenderFlowGlass）＋底色＋边光。
/// - [overlay]：悬浮件用（标签栏 / 顶栏 / 弹层 / 对话框 / Toast / 聊天输入栏）。
///   身后是会动的内容，必须真 backdrop：保留分组 BackdropFilter＋折射的原结构。
enum GlassMode { flow, overlay }

/// 给一整个子树指定玻璃模式（如顶栏、标签栏、弹层内容）；GlassPanel 的显式 mode 优先。
class GlassModeScope extends InheritedWidget {
  const GlassModeScope({super.key, required this.mode, required super.child});
  final GlassMode mode;

  static GlassMode? of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<GlassModeScope>()?.mode;

  @override
  bool updateShouldNotify(GlassModeScope old) => old.mode != mode;
}

class GlassPanel extends StatelessWidget {
  const GlassPanel({
    super.key,
    this.child,
    this.shape = const GlassShape.rrect(),
    this.padding = EdgeInsets.zero,
    this.tint,
    this.emphasis = 0,
    this.shadow = true,
    this.refract = true,
    this.width,
    this.height,
    this.grouped = true,
    this.mode,
  });

  /// 嵌在另一块玻璃里面的玻璃（如分段控件的指示块）不能和外层共享 backdrop key。
  final bool grouped;

  /// 渲染模式；null = 先看 [GlassModeScope]，再默认 [GlassMode.flow]。
  final GlassMode? mode;

  final Widget? child;
  final GlassShape shape;
  final EdgeInsetsGeometry padding;

  /// 额外着色（如「我」的气泡带一点主题色）。null = 中性玻璃。
  final Color? tint;

  /// 0–1：弹层 / 对话框需要更可读时加厚底色（只调底色，不改材质）。
  final double emphasis;
  final bool shadow;
  final bool refract;
  final double? width;
  final double? height;

  @override
  Widget build(BuildContext context) {
    final c = GlassScope.of(context);
    final p = c.params;
    final dpr = MediaQuery.devicePixelRatioOf(context);
    final resolvedMode = mode ?? GlassModeScope.of(context) ?? GlassMode.flow;
    final base = c.isDark ? const Color(0xFF17141F) : const Color(0xFFFFFFFF);
    final op = (p.tintOpacity + emphasis * (0.85 - p.tintOpacity)).clamp(0.0, 0.92);
    var fill = base.withValues(alpha: op);
    if (tint != null) fill = Color.alphaBlend(tint!, fill);

    final rimAndContent = Stack(
      children: [
        Positioned.fill(
          child: IgnorePointer(
            child: RepaintBoundary(
              child: _RimLayer(controller: c, params: p, shape: shape),
            ),
          ),
        ),
        Padding(padding: padding, child: child),
      ],
    );

    Widget glass;
    if (resolvedMode == GlassMode.flow) {
      // 流动卡：零 BackdropFilter，从共享磨砂纹理取样。折射是 overlay 专属，这里忽略。
      glass = _FlowGlassLayer(
        controller: c,
        params: p,
        shape: shape,
        fill: fill,
        child: rimAndContent,
      );
    } else {
      final group = grouped ? BackdropGroup.of(context) : null;
      final useRefract = refract && p.refraction > 0 && GlassShaders.refract != null;
      Widget content = Padding(padding: padding, child: child);
      if (useRefract) content = RepaintBoundary(child: content);
      glass = _GlassLayer(
        controller: c,
        params: p,
        shape: shape,
        fill: fill,
        dpr: dpr,
        refract: useRefract,
        backdropKey: group?.backdropKey,
        child: Stack(
          children: [
            Positioned.fill(
              child: IgnorePointer(
                child: RepaintBoundary(
                  child: _RimLayer(controller: c, params: p, shape: shape),
                ),
              ),
            ),
            content,
          ],
        ),
      );
    }
    if (shadow) {
      glass = CustomPaint(painter: _ShadowPainter(shape: shape, params: p, dark: c.isDark), child: glass);
    }
    if (width != null || height != null) {
      glass = SizedBox(width: width, height: height, child: glass);
    }
    return glass;
  }
}

/* ───────────────────────── 玻璃层 ───────────────────────── */

class _GlassLayer extends SingleChildRenderObjectWidget {
  const _GlassLayer({
    required this.controller,
    required this.params,
    required this.shape,
    required this.fill,
    required this.dpr,
    required this.refract,
    required this.backdropKey,
    super.child,
  });

  final GlassController controller;
  final GlassParams params;
  final GlassShape shape;
  final Color fill;
  final double dpr;
  final bool refract;
  final BackdropKey? backdropKey;

  @override
  RenderGlass createRenderObject(BuildContext context) => RenderGlass(
        controller: controller,
        params: params,
        shape: shape,
        fill: fill,
        dpr: dpr,
        refract: refract,
        backdropKey: backdropKey,
      );

  @override
  void updateRenderObject(BuildContext context, RenderGlass r) {
    r
      ..controller = controller
      ..params = params
      ..shape = shape
      ..fill = fill
      ..dpr = dpr
      ..refract = refract
      ..backdropKey = backdropKey;
  }
}

class RenderGlass extends RenderProxyBox {
  RenderGlass({
    required GlassController controller,
    required GlassParams params,
    required GlassShape shape,
    required Color fill,
    required double dpr,
    required bool refract,
    BackdropKey? backdropKey,
  })  : _controller = controller,
        _params = params,
        _shape = shape,
        _fill = fill,
        _dpr = dpr,
        _refract = refract,
        _backdropKey = backdropKey;

  GlassController _controller;
  set controller(GlassController v) {
    if (v == _controller) return;
    if (attached && _refract) _controller.motion.removeListener(markNeedsPaint);
    _controller = v;
    if (attached && _refract) _controller.motion.addListener(markNeedsPaint);
  }

  GlassParams _params;
  set params(GlassParams v) {
    if (v == _params) return;
    _params = v;
    _baseFilter = null;
    markNeedsPaint();
  }

  GlassShape _shape;
  set shape(GlassShape v) {
    if (v == _shape) return;
    _shape = v;
    markNeedsPaint();
  }

  Color _fill;
  set fill(Color v) {
    if (v == _fill) return;
    _fill = v;
    markNeedsPaint();
  }

  double _dpr;
  set dpr(double v) {
    if (v == _dpr) return;
    _dpr = v;
    markNeedsPaint();
  }

  bool _refract;
  set refract(bool v) {
    if (v == _refract) return;
    if (attached) {
      v ? _controller.motion.addListener(markNeedsPaint) : _controller.motion.removeListener(markNeedsPaint);
    }
    _refract = v;
    markNeedsPaint();
  }

  BackdropKey? _backdropKey;
  set backdropKey(BackdropKey? v) {
    if (v == _backdropKey) return;
    _backdropKey = v;
    markNeedsPaint();
  }

  ui.FragmentShader? _shader;
  ui.ImageFilter? _baseFilter;
  final LayerHandle<ClipRRectLayer> _clip = LayerHandle<ClipRRectLayer>();
  final LayerHandle<BackdropFilterLayer> _backdrop = LayerHandle<BackdropFilterLayer>();

  @override
  bool get isRepaintBoundary => true;

  @override
  bool get alwaysNeedsCompositing => true;

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    if (_refract) _controller.motion.addListener(markNeedsPaint);
  }

  @override
  void detach() {
    if (_refract) _controller.motion.removeListener(markNeedsPaint);
    super.detach();
  }

  @override
  void dispose() {
    _clip.layer = null;
    _backdrop.layer = null;
    _refractLayer.layer = null;
    _shader?.dispose();
    super.dispose();
  }

  ui.ImageFilter _blurSat() {
    return _baseFilter ??= () {
      final p = _params;
      final blur = ui.ImageFilter.blur(sigmaX: p.blurSigma, sigmaY: p.blurSigma, tileMode: TileMode.clamp);
      final sat = ColorFilter.matrix(saturationMatrix(p.saturation / 100));
      return ui.ImageFilter.compose(outer: sat, inner: blur);
    }();
  }

  /// 折射着色器滤镜（只做位移，不含模糊）。不支持时返回 null。
  ui.ImageFilter? _refractFilter(Rect localRect) {
    final program = GlassShaders.refract;
    if (!_refract || program == null || !ui.ImageFilter.isShaderFilterSupported) return null;
    try {
      final global = MatrixUtils.transformRect(getTransformTo(null), localRect);
      final screen = owner?.rootNode?.paintBounds.size ?? Size.zero;
      final s = _shader ??= program.fragmentShader();
      final r = _shape.resolveRadius(localRect.size, _params);
      s
        ..setFloat(0, 0)
        ..setFloat(1, 0)
        ..setFloat(2, global.left * _dpr)
        ..setFloat(3, global.top * _dpr)
        ..setFloat(4, global.width * _dpr)
        ..setFloat(5, global.height * _dpr)
        ..setFloat(6, r * _dpr)
        ..setFloat(7, _shape.circle ? 1 : 0)
        ..setFloat(8, _params.refractBand * _dpr)
        ..setFloat(9, _params.refractPx * _dpr)
        ..setFloat(10, screen.width * _dpr)
        ..setFloat(11, screen.height * _dpr);
      return ui.ImageFilter.shader(s);
    } catch (_) {
      return null;
    }
  }

  final LayerHandle<BackdropFilterLayer> _refractLayer = LayerHandle<BackdropFilterLayer>();

  /// 两段式玻璃层：
  ///   ① 分组 BackdropFilter：blur + 饱和（同组同参数 → 引擎只做一次模糊，所有卡共享）；
  ///   ② 折射：在已模糊的背景上再做一次只位移不模糊的着色器 pass（每张卡单独，但很便宜）；
  ///   然后画底色，再画内容（内容不经过任何滤镜）。
  @override
  void paint(PaintingContext context, Offset offset) {
    final rr = _shape.rrect(offset & size, _params);
    _clip.layer = context.pushClipRRect(
      true,
      offset,
      Offset.zero & size,
      _shape.rrect(Offset.zero & size, _params),
      (ctx, off) {
        final bl = _backdrop.layer ??= BackdropFilterLayer();
        bl
          ..filter = _blurSat()
          ..blendMode = BlendMode.srcOver
          ..backdropKey = _backdropKey;
        ctx.pushLayer(bl, (c2, o2) {
          final rf = _refractFilter(Offset.zero & size);
          void body(PaintingContext c3, Offset o3) {
            c3.canvas.drawRRect(rr.shift(o3 - offset), Paint()..color = _fill);
            if (child != null) c3.paintChild(child!, o3);
          }

          if (rf == null) {
            _refractLayer.layer = null;
            body(c2, o2);
          } else {
            final l = _refractLayer.layer ??= BackdropFilterLayer();
            l
              ..filter = rf
              // srcOver：采样坐标偶发错位时只会叠错一层，绝不整片冲掉卡面（src 会）。
              ..blendMode = BlendMode.srcOver
              ..backdropKey = null;
            c2.pushLayer(l, body, o2);
          }
        }, off);
      },
      oldLayer: _clip.layer,
    );
  }

  @override
  bool hitTestSelf(Offset position) => false;
}

/* ───────────────────── 流动玻璃层（共享磨砂纹理） ───────────────────── */

class _FlowGlassLayer extends SingleChildRenderObjectWidget {
  const _FlowGlassLayer({
    required this.controller,
    required this.params,
    required this.shape,
    required this.fill,
    super.child,
  });

  final GlassController controller;
  final GlassParams params;
  final GlassShape shape;
  final Color fill;

  @override
  RenderFlowGlass createRenderObject(BuildContext context) => RenderFlowGlass(
        controller: controller,
        params: params,
        shape: shape,
        fill: fill,
      );

  @override
  void updateRenderObject(BuildContext context, RenderFlowGlass r) {
    r
      ..controller = controller
      ..params = params
      ..shape = shape
      ..fill = fill;
  }
}

/// 流动卡的玻璃层：不带任何 BackdropFilter。
/// 绘制顺序：从控制器缓存的整屏磨砂纹理按本卡全局矩形裁切取样 → 底色 → 子树（边光＋内容）。
/// 滚动时订阅 motion 重绘——只是一次小矩形纹理取样（drawImageRect），
/// 目的是让取样窗口始终与屏幕对齐（磨砂是屏幕空间的函数，不是卡片空间的）；
/// 但全局位移不足 1 个纹理像素时取样结果与上次绘制无差别，跳过重绘
/// （图层由合成器平移呈现，误差 <1 texel 不可见）——第三轮根因报告问题 1 的 1b。
class RenderFlowGlass extends RenderProxyBox {
  RenderFlowGlass({
    required GlassController controller,
    required GlassParams params,
    required GlassShape shape,
    required Color fill,
  })  : _controller = controller,
        _params = params,
        _shape = shape,
        _fill = fill;

  GlassController _controller;
  set controller(GlassController v) {
    if (v == _controller) return;
    if (attached) _unlisten();
    _controller = v;
    if (attached) _listen();
    markNeedsPaint();
  }

  GlassParams _params;
  set params(GlassParams v) {
    if (v == _params) return;
    _params = v;
    markNeedsPaint();
  }

  GlassShape _shape;
  set shape(GlassShape v) {
    if (v == _shape) return;
    _shape = v;
    markNeedsPaint();
  }

  Color _fill;
  set fill(Color v) {
    if (v == _fill) return;
    _fill = v;
    markNeedsPaint();
  }

  /// 上次绘制实际用过的取样源矩形（纹理像素，已取整）与当时的磨砂纹理。
  Rect? _lastSrc;
  ui.Image? _lastFrost;

  void _listen() {
    _controller.motion.addListener(_onMotion);
    _controller.look.addListener(markNeedsPaint);
  }

  void _unlisten() {
    _controller.motion.removeListener(_onMotion);
    _controller.look.removeListener(markNeedsPaint);
  }

  /// 量化后的取样源矩形：全局矩形 × frostScale 后逐边取整到纹理像素。
  /// 纹理未就绪 / 尺寸为空 / 缩放异常时返回 null（不许跳过重绘）。
  Rect? _quantizedSrc() {
    final frost = _controller.frostImage;
    if (frost == null || size.isEmpty) return null;
    final scale = _controller.frostScale;
    if (scale <= 0) return null;
    final global = MatrixUtils.transformRect(getTransformTo(null), Offset.zero & size);
    return Rect.fromLTRB(
      (global.left * scale).roundToDouble(),
      (global.top * scale).roundToDouble(),
      (global.right * scale).roundToDouble(),
      (global.bottom * scale).roundToDouble(),
    );
  }

  /// 滚动信号：量化后的取样窗与上次绘制一致（位移 <1 texel）且磨砂纹理未换时，
  /// 呈现结果无差别，跳过重绘。
  void _onMotion() {
    final q = _quantizedSrc();
    if (q != null && q == _lastSrc && identical(_lastFrost, _controller.frostImage)) return;
    markNeedsPaint();
  }

  @override
  bool get isRepaintBoundary => true;

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _listen();
  }

  @override
  void detach() {
    _unlisten();
    super.detach();
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    final canvas = context.canvas;
    final rect = offset & size;
    final rr = _shape.rrect(rect, _params);
    canvas.save();
    canvas.clipRRect(rr);
    _paintFrost(canvas, rect);
    canvas.drawRRect(rr, Paint()..color = _fill);
    canvas.restore();
    if (child != null) context.paintChild(child!, offset);
  }

  /// 从共享磨砂纹理取本卡对应的那块。取样窗先取整到纹理像素：亚像素滚动时
  /// 窗口不再每帧挪 1/3 像素把整卡重采样一遍（根因报告问题 1 第 4 点）。
  /// 卡片部分移出屏幕时 src/dst 按比例裁剪，绝不采到纹理外。
  void _paintFrost(Canvas canvas, Rect rect) {
    final frost = _controller.frostImage;
    final vp = _controller.viewport;
    if (frost == null || vp.isEmpty || size.isEmpty) return;
    final scale = _controller.frostScale;
    if (scale <= 0) return;
    final src = _quantizedSrc();
    if (src == null) return;
    _lastSrc = src;
    _lastFrost = frost;
    final bounds = Offset.zero & Size(frost.width.toDouble(), frost.height.toDouble());
    final clipped = src.intersect(bounds);
    if (clipped.isEmpty) return;
    final dst = Rect.fromLTWH(
      rect.left + (clipped.left - src.left) / scale,
      rect.top + (clipped.top - src.top) / scale,
      clipped.width / scale,
      clipped.height / scale,
    );
    canvas.drawImageRect(frost, clipped, dst, Paint()..filterQuality = FilterQuality.low);
  }

  @override
  bool hitTestSelf(Offset position) => false;
}

/* ───────────────────────── 边光层 ───────────────────────── */

class _RimLayer extends LeafRenderObjectWidget {
  const _RimLayer({required this.controller, required this.params, required this.shape});
  final GlassController controller;
  final GlassParams params;
  final GlassShape shape;

  @override
  RenderRim createRenderObject(BuildContext context) =>
      RenderRim(controller: controller, params: params, shape: shape);

  @override
  void updateRenderObject(BuildContext context, RenderRim r) {
    r
      ..controller = controller
      ..params = params
      ..shape = shape;
  }
}

/// 边线 + 方向性边光 + 贴边内晕。亮度只靠透明度，宽度只由「边线」参数决定（§0.2）。
class RenderRim extends RenderBox {
  RenderRim({required GlassController controller, required GlassParams params, required GlassShape shape})
      : _controller = controller,
        _params = params,
        _shape = shape;

  GlassController _controller;
  set controller(GlassController v) {
    if (v == _controller) return;
    if (attached) _unlisten();
    _controller = v;
    if (attached) _listen();
    markNeedsPaint();
  }

  GlassParams _params;
  set params(GlassParams v) {
    if (v == _params) return;
    _params = v;
    markNeedsPaint();
  }

  GlassShape _shape;
  set shape(GlassShape v) {
    if (v == _shape) return;
    _shape = v;
    markNeedsPaint();
  }

  /// 上次绘制时的全局矩形（量化到纹理像素网格，1b 的跳过判据）。
  Rect? _lastGlobalQ;

  void _listen() {
    _controller.motion.addListener(_onMotion);
    _controller.look.addListener(markNeedsPaint);
  }

  void _unlisten() {
    _controller.motion.removeListener(_onMotion);
    _controller.look.removeListener(markNeedsPaint);
  }

  /// 全局矩形量化到纹理像素网格（逻辑坐标）。尺寸为空 / 缩放异常时返回 null。
  Rect? _quantizedGlobal() {
    if (size.isEmpty) return null;
    final scale = _controller.frostScale;
    if (scale <= 0) return null;
    final g = MatrixUtils.transformRect(getTransformTo(null), Offset.zero & size);
    double q(double v) => (v * scale).roundToDouble() / scale;
    return Rect.fromLTRB(q(g.left), q(g.top), q(g.right), q(g.bottom));
  }

  /// 滚动信号：全局位移 <1 texel 时光照与上次绘制无差别，跳过重绘（1b）。
  void _onMotion() {
    final q = _quantizedGlobal();
    if (q != null && q == _lastGlobalQ) return;
    markNeedsPaint();
  }

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _listen();
  }

  @override
  void detach() {
    _unlisten();
    super.detach();
  }

  @override
  bool get sizedByParent => true;

  @override
  Size computeDryLayout(BoxConstraints constraints) => constraints.biggest;

  /// 最近一次绘制用到的光照（测试读取）。
  RimLighting? debugLastLighting;

  @override
  void paint(PaintingContext context, Offset offset) {
    if (size.isEmpty) return;
    _lastGlobalQ = _quantizedGlobal();
    final lighting = computeLighting();
    debugLastLighting = lighting;
    if (lighting.k <= 0.001) return;
    paintRim(context.canvas, offset & size, _shape, _params, lighting);
  }

  /// 依据卡片在视口里的位置计算光照（O(1)）。
  RimLighting computeLighting() {
    final c = _controller;
    var vp = c.viewport;
    final global = MatrixUtils.transformRect(getTransformTo(null), Offset.zero & size);
    if (vp.isEmpty) vp = const Size(400, 800);
    final r01 = Rect.fromLTRB(global.left / vp.width, global.top / vp.height, global.right / vp.width,
        global.bottom / vp.height);
    final local = c.field.localFactor(r01);
    final angle = c.field.angleAt(r01.center, vp);
    return RimLighting(angle: angle, local: local, k: _params.rimK * local);
  }
}

@immutable
class RimLighting {
  const RimLighting({required this.angle, required this.local, required this.k});

  /// 光源方向（度，0 = 上，顺时针）。
  final double angle;

  /// 局部明暗系数 0.30–1.85。
  final double local;

  /// 总强度 = 全局滑杆系数 × 局部系数。
  final double k;

  /// 外法线为 [normalDeg] 的那段边光的透明度（0–1）。
  double alphaFor(double normalDeg) => (kRimPeak * rimFalloff(angleDiff(normalDeg, angle)) * k).clamp(0.0, 1.0);
}

const Color _rimWhite = Color(0xFFFFFFFF);

/// 画边光（纯函数，可在测试里单独调用）。
void paintRim(Canvas canvas, Rect rect, GlassShape shape, GlassParams p, RimLighting l) {
  final w = p.hairline;
  final r = shape.resolveRadius(rect.size, p);
  final rr = RRect.fromRectAndRadius(rect, Radius.circular(r));

  // 1) 贴边内晕：裁在轮廓内，深度 ≤ 9px（stroke 4px 只有一半在内 + blur σ3）。
  canvas.save();
  canvas.clipRRect(rr);
  _strokeDirectional(canvas, rect, r, shape.circle, 4.0, l, 0.42,
      maskFilter: const MaskFilter.blur(BlurStyle.normal, 3));
  canvas.restore();

  // 2) 发丝边线（宽度只由参数决定；亮度只靠透明度）。
  if (w > 0) {
    final inset = rect.deflate(w / 2);
    _strokeDirectional(canvas, inset, math.max(0, r - w / 2), shape.circle, w, l, 1.0);
  }
}

/// 沿圆角矩形描边，每段颜色 = 该段外法线方向的边光透明度。
/// 直边法线恒定 → 纯色；圆角段法线从圆心辐射 → 以圆角圆心为中心的 SweepGradient，精确跟随法线。
void _strokeDirectional(Canvas canvas, Rect rect, double r, bool circle, double width, RimLighting l, double gain,
    {MaskFilter? maskFilter}) {
  Paint paintFor() => Paint()
    ..style = PaintingStyle.stroke
    ..strokeWidth = width
    ..maskFilter = maskFilter
    ..isAntiAlias = true;

  Color col(double normal) => _rimWhite.withValues(alpha: (l.alphaFor(normal) * gain).clamp(0.0, 1.0));

  if (circle) {
    final c = rect.center;
    final rad = math.min(rect.width, rect.height) / 2;
    const n = 36;
    final colors = <Color>[];
    final stops = <double>[];
    for (var i = 0; i <= n; i++) {
      final t = i / n;
      // Flutter 的 sweep 角 0 = +x、顺时针；法线角 θ（0 = 上）= sweep + 90°
      colors.add(col(t * 360 + 90));
      stops.add(t);
    }
    final pnt = paintFor()
      ..shader = ui.Gradient.sweep(c, colors, stops, TileMode.clamp, 0, math.pi * 2);
    canvas.drawCircle(c, rad, pnt);
    return;
  }

  final rr = r.clamp(0.0, math.min(rect.width, rect.height) / 2).toDouble();
  // 直边：上(0°) 右(90°) 下(180°) 左(270°)
  void line(Offset a, Offset b, double normal) {
    if ((b - a).distance < 0.01) return;
    canvas.drawLine(a, b, paintFor()..color = col(normal)..strokeCap = StrokeCap.butt);
  }

  line(Offset(rect.left + rr, rect.top), Offset(rect.right - rr, rect.top), 0);
  line(Offset(rect.right, rect.top + rr), Offset(rect.right, rect.bottom - rr), 90);
  line(Offset(rect.right - rr, rect.bottom), Offset(rect.left + rr, rect.bottom), 180);
  line(Offset(rect.left, rect.bottom - rr), Offset(rect.left, rect.top + rr), 270);
  if (rr <= 0.01) return;

  // 圆角：sweep 起始角（弧度，0 = +x 顺时针）与对应法线起始角（度，0 = 上）
  void corner(Offset center, double startRad) {
    const n = 8;
    final colors = <Color>[];
    final stops = <double>[];
    for (var i = 0; i <= n; i++) {
      final t = i / n;
      final sweepDeg = startRad * 180 / math.pi + t * 90;
      colors.add(col(sweepDeg + 90));
      stops.add(t);
    }
    final pnt = paintFor()
      ..shader = ui.Gradient.sweep(center, colors, stops, TileMode.clamp, startRad, startRad + math.pi / 2);
    final path = Path()..addArc(Rect.fromCircle(center: center, radius: rr), startRad, math.pi / 2);
    canvas.drawPath(path, pnt);
  }

  corner(Offset(rect.right - rr, rect.top + rr), -math.pi / 2); // 右上：法线 0→90
  corner(Offset(rect.right - rr, rect.bottom - rr), 0); // 右下：90→180
  corner(Offset(rect.left + rr, rect.bottom - rr), math.pi / 2); // 左下：180→270
  corner(Offset(rect.left + rr, rect.top + rr), math.pi); // 左上：270→360
}

/* ───────────────────────── 阴影 ───────────────────────── */

class _ShadowPainter extends CustomPainter {
  _ShadowPainter({required this.shape, required this.params, required this.dark});
  final GlassShape shape;
  final GlassParams params;
  final bool dark;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final rr = shape.rrect(rect, params);
    canvas.save();
    // 只画在轮廓外面（§8.3：一点点淡淡的阴影）
    canvas.clipPath(Path.combine(
      PathOperation.difference,
      Path()..addRect(rect.inflate(40)),
      Path()..addRRect(rr),
    ));
    canvas.drawRRect(
      rr.shift(const Offset(0, 2.5)),
      Paint()
        ..color = Color.fromRGBO(20, 12, 40, dark ? 0.28 : 0.10)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 7),
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(_ShadowPainter old) => old.shape != shape || old.params.radius != params.radius || old.dark != dark;
}

/// 测试辅助：用给定 LightField 直接得到某个全局矩形的光照。
RimLighting lightingFor(LightField field, GlassParams p, Rect global, Size viewport) {
  final r01 = Rect.fromLTRB(global.left / viewport.width, global.top / viewport.height, global.right / viewport.width,
      global.bottom / viewport.height);
  final local = field.localFactor(r01);
  return RimLighting(angle: field.angleAt(r01.center, viewport), local: local, k: p.rimK * local);
}
