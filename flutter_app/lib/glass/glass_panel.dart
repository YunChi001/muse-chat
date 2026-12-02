/// GlassPanel（重构版）—— 普通 Widget 实现，没有自定义 RenderObject、
/// 没有逐卡 RepaintBoundary、没有任何滚动期重绘信号。
///
/// 结构（规范 §1 三层，在新底层里的落法）：
///   1. 玻璃层：不在卡里。整页共享一层磨砂——页面背景层（GlassBackdrop）把
///      壁纸＋blur＋饱和渲成整屏纹理铺在最下方；卡片位置处透出的就是它。
///      卡片自身只叠一层半透明底色（透光参数决定）。
///   2. 边线/边光层：一个轻量 CustomPainter（RimPainter），按卡片当前绘制位置
///      从光源场 O(1) 查表算方向性边光，只在卡片（重）绘制时算一次；
///      滚动时整卡随列表图层平移，不重绘、不查表。
///   3. 内容层：普通 Padding+child，从不经过任何滤镜。
/// 悬浮件（mode = overlay：底栏 / 顶栏 / 弹层 / 对话框 / Toast / 聊天输入栏）：
/// 身后是会动的内容，页面级磨砂盖不住，用框架 BackdropFilter  widget 做
/// 真 backdrop（blur＋饱和，必要时再叠一层像素对齐的折射 shader），白名单仅此几处。
/// 外加一层只画在轮廓外面的淡阴影（规范 §8.3）。
library;

import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import 'glass_backdrop.dart';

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
  const GlassShape.circle() : circle = true, radius = null;

  /// null = 跟随全局「圆角」参数。
  final double? radius;
  final bool circle;

  double resolveRadius(Size size, GlassParams p) {
    final maxR = math.min(size.width, size.height) / 2;
    if (circle) return maxR;
    return math.min(radius ?? p.radius, maxR);
  }

  RRect rrect(Rect rect, GlassParams p) => RRect.fromRectAndRadius(
    rect,
    Radius.circular(resolveRadius(rect.size, p)),
  );

  @override
  bool operator ==(Object other) =>
      other is GlassShape && other.radius == radius && other.circle == circle;
  @override
  int get hashCode => Object.hash(radius, circle);
}

/// 玻璃的两种渲染模式：
/// - [flow]（默认）：流动内容用。零 BackdropFilter：页面背景层已是整屏共享磨砂，
///   卡片只叠底色＋边光（见类注释）。
/// - [overlay]：悬浮件用（标签栏 / 顶栏 / 弹层 / 对话框 / Toast / 聊天输入栏）。
///   身后是会动的内容，必须真 backdrop：框架 BackdropFilter（blur＋饱和＋可选折射）。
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

  /// 旧实现的 backdrop 分组键在新实现里不再需要（框架 BackdropFilter 独立采样），保留参数兼容调用点。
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

  /// 折射开关（仅 overlay 模式有效；flow 模式的折射以共享磨砂近似，见报告差距说明）。
  final bool refract;
  final double? width;
  final double? height;

  @override
  Widget build(BuildContext context) {
    final c = GlassScope.of(context);
    final p = c.params;
    final resolvedMode = mode ?? GlassModeScope.of(context) ?? GlassMode.flow;
    final base = c.isDark ? const Color(0xFF17141F) : const Color(0xFFFFFFFF);
    final op = (p.tintOpacity + emphasis * (0.85 - p.tintOpacity)).clamp(
      0.0,
      0.92,
    );
    var fill = base.withValues(alpha: op);
    final panelTint = c.theme.panelTint;
    if (panelTint != null) fill = Color.alphaBlend(panelTint, fill);
    if (tint != null) fill = Color.alphaBlend(tint!, fill);

    // 边光层（下）＋内容层（上）：与旧结构同一叠序，内容永远在边光之上、永不被滤镜碰。
    // 边光层自成一个小 RepaintBoundary（_RimHost），订阅本页滚动信号：
    // 滚动时只重录边光这几笔（按卡片当前屏幕位置查光源场，§4.3 逐帧跟随），
    // 卡片内容与阴影不重画。
    final rimAndContent = Stack(
      children: [
        Positioned.fill(
          child: IgnorePointer(
            child: _RimHost(
              motion: GlassMotionScope.maybeOf(context),
              child: CustomPaint(
                painter: RimPainter(controller: c, params: p, shape: shape),
              ),
            ),
          ),
        ),
        Padding(padding: padding, child: child),
      ],
    );
    final decoration = shape.circle
        ? BoxDecoration(color: fill, shape: BoxShape.circle)
        : BoxDecoration(
            color: fill,
            borderRadius: BorderRadius.circular(shape.radius ?? p.radius),
          );

    Widget glass;
    if (resolvedMode == GlassMode.flow) {
      glass = DecoratedBox(decoration: decoration, child: rimAndContent);
    } else {
      glass = _OverlayGlass(
        controller: c,
        params: p,
        shape: shape,
        refract: refract,
        // 悬浮件内部的玻璃（如标签栏选中块）已经在这层 backdrop 之上：
        // 一律按 flow 画（底色＋边光），不再嵌套第二层 backdrop（模糊的模糊）。
        child: GlassModeScope(
          mode: GlassMode.flow,
          child: DecoratedBox(decoration: decoration, child: rimAndContent),
        ),
      );
    }
    if (shadow) {
      glass = CustomPaint(
        painter: _ShadowPainter(shape: shape, params: p, dark: c.isDark),
        child: glass,
      );
    }
    if (width != null || height != null) {
      glass = SizedBox(width: width, height: height, child: glass);
    }
    return glass;
  }
}

/* ───────────────────── 悬浮件玻璃层（框架 BackdropFilter） ───────────────────── */

/// overlay 模式的真 backdrop：Clip 裁形 → BackdropFilter(blur＋饱和) →
/// （可选）BackdropFilter(折射 shader，像素对齐 SDF，规范 §5) → 底色＋边光＋内容。
/// 折射 shader 的 uniform 需要元素的真实全局矩形：首帧后测量一次本组件的
/// render box（布局位置，不含转场变换），测得前只画 blur 层、不折射。
class _OverlayGlass extends StatefulWidget {
  const _OverlayGlass({
    required this.controller,
    required this.params,
    required this.shape,
    required this.refract,
    required this.child,
  });
  final GlassController controller;
  final GlassParams params;
  final GlassShape shape;
  final bool refract;
  final Widget child;

  @override
  State<_OverlayGlass> createState() => _OverlayGlassState();
}

class _OverlayGlassState extends State<_OverlayGlass> {
  ui.FragmentShader? _shader;
  Rect? _globalRect;
  bool _measureQueued = false;

  bool get _refractOn =>
      widget.refract &&
      widget.params.refraction > 0 &&
      GlassShaders.refract != null &&
      ui.ImageFilter.isShaderFilterSupported;

  @override
  void initState() {
    super.initState();
    _queueMeasure();
  }

  @override
  void didUpdateWidget(_OverlayGlass old) {
    super.didUpdateWidget(old);
    // 任何重建（参数、形状、父级随键盘移动等）都重新量一次；位置没变则不 setState。
    _queueMeasure();
  }

  @override
  void dispose() {
    _shader?.dispose();
    super.dispose();
  }

  void _queueMeasure() {
    if (_measureQueued) return;
    _measureQueued = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _measureQueued = false;
      if (!mounted) return;
      final box = context.findRenderObject() as RenderBox?;
      if (box == null || !box.hasSize || !box.attached) return;
      final g = glassScreenRect(box);
      if (g != _globalRect) setState(() => _globalRect = g);
    });
  }

  ui.ImageFilter get _blurSat {
    final p = widget.params;
    final blur = ui.ImageFilter.blur(
      sigmaX: p.blurSigma,
      sigmaY: p.blurSigma,
      tileMode: TileMode.clamp,
    );
    final sat = ColorFilter.matrix(saturationMatrix(p.saturation / 100));
    return ui.ImageFilter.compose(outer: sat, inner: blur);
  }

  /// 折射滤镜（只做位移，不含模糊）。测得全局矩形前 / 不支持时返回 null。
  ui.ImageFilter? _refractFilter(double dpr, Size screen) {
    final program = GlassShaders.refract;
    final rect = _globalRect;
    if (!_refractOn || program == null || rect == null) return null;
    try {
      final s = _shader ??= program.fragmentShader();
      final r = widget.shape.resolveRadius(rect.size, widget.params);
      s
        ..setFloat(0, 0)
        ..setFloat(1, 0)
        ..setFloat(2, rect.left * dpr)
        ..setFloat(3, rect.top * dpr)
        ..setFloat(4, rect.width * dpr)
        ..setFloat(5, rect.height * dpr)
        ..setFloat(6, r * dpr)
        ..setFloat(7, widget.shape.circle ? 1 : 0)
        ..setFloat(8, widget.params.refractBand * dpr)
        ..setFloat(9, widget.params.refractPx * dpr)
        ..setFloat(10, screen.width * dpr)
        ..setFloat(11, screen.height * dpr);
      return ui.ImageFilter.shader(s);
    } catch (_) {
      return null;
    }
  }

  @override
  Widget build(BuildContext context) {
    final dpr = MediaQuery.devicePixelRatioOf(context);
    final screen = MediaQuery.sizeOf(context);
    // blur＋饱和＋（可选）折射合成一个滤镜、挂一个 BackdropFilter.grouped：
    // 同页所有悬浮件共用 GlassBackdrop 里 BackdropGroup 的那一次快照。
    // 旧写法是两层 BackdropFilter（折射层读取模糊层的结果），每个悬浮件每帧
    // 两次整屏快照；compose(outer: 折射, inner: 模糊饱和) 语义相同（先模糊再弯折）。
    final rf = _refractFilter(dpr, screen);
    var filter = _blurSat;
    if (rf != null) {
      try {
        filter = ui.ImageFilter.compose(outer: rf, inner: _blurSat);
      } catch (_) {
        filter = _blurSat;
      }
    }
    Widget content = BackdropFilter.grouped(filter: filter, child: widget.child);
    if (widget.shape.circle) return ClipOval(child: content);
    return ClipRRect(
      borderRadius: BorderRadius.circular(
        widget.shape.radius ?? widget.params.radius,
      ),
      child: content,
    );
  }
}

/// [box] 在屏幕上的矩形：到最近的页面原点标记（[RenderGlassOrigin]）的变换
/// 加上标记的布局位置——含滚动偏移，不含路由转场位移（转场途中量到的也是
/// 停稳后的位置）。没有标记（弹层等）时退回 localToGlobal。
Rect glassScreenRect(RenderBox box) {
  RenderObject? n = box.parent;
  while (n != null && n is! RenderGlassOrigin) {
    n = n.parent;
  }
  if (n is RenderGlassOrigin) {
    final p = MatrixUtils.transformPoint(box.getTransformTo(n), Offset.zero);
    return (p + n.screenOrigin) & box.size;
  }
  return box.localToGlobal(Offset.zero) & box.size;
}

/// 边光层宿主：独立 RepaintBoundary，订阅本页 [GlassMotion]（滚动）后只重画自己；
/// 绘制前把本卡的屏幕矩形交给 [RimPainter]（RepaintBoundary 内画布变换是图层本地的，
/// 不能再从 canvas 变换里读全局位置）。
class _RimHost extends SingleChildRenderObjectWidget {
  const _RimHost({required this.motion, super.child});
  final Listenable? motion;

  @override
  _RenderRimHost createRenderObject(BuildContext context) => _RenderRimHost(motion);

  @override
  void updateRenderObject(BuildContext context, _RenderRimHost r) => r.motion = motion;
}

class _RenderRimHost extends RenderProxyBox {
  _RenderRimHost(this._motion);
  Listenable? _motion;

  set motion(Listenable? m) {
    if (identical(m, _motion)) return;
    if (attached) _motion?.removeListener(_onMotion);
    _motion = m;
    if (attached) _motion?.addListener(_onMotion);
  }

  // 滚动通知发生在布局之前（此时变换还是上一帧的），所以这里不比较位置，
  // 直接标脏；markNeedsPaint 同帧多次只算一次，重画的只是边光这一个小图层。
  void _onMotion() {
    if (attached) markNeedsPaint();
  }

  /// 上次绘制时的屏幕矩形。非滚动导致的移动（布局变化、插入新消息把旧气泡顶上去）
  /// 不会让独立图层重画——由帧末检查兜底：位置变了就标脏，下一帧补画（滞后 1 帧）。
  Rect? _paintedRect;

  static final Set<_RenderRimHost> _live = {};
  static bool _hooked = false;

  static void _endOfFrame(Duration _) {
    var any = false;
    for (final h in _live) {
      if (!h.attached || !h.hasSize || h._paintedRect == null) continue;
      try {
        if (glassScreenRect(h) != h._paintedRect) {
          h.markNeedsPaint();
          any = true;
        }
      } catch (_) {}
    }
    // 持久回调阶段里 markNeedsPaint 不会自己排帧（框架以为本帧会处理），手动排下一帧。
    if (any) SchedulerBinding.instance.scheduleFrame();
  }

  @override
  bool get isRepaintBoundary => true;

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _motion?.addListener(_onMotion);
    _live.add(this);
    if (!_hooked) {
      _hooked = true;
      SchedulerBinding.instance.addPersistentFrameCallback(_endOfFrame);
    }
  }

  @override
  void detach() {
    _motion?.removeListener(_onMotion);
    _live.remove(this);
    super.detach();
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    final c = child;
    if (c is RenderCustomPaint && c.painter is RimPainter) {
      final r = glassScreenRect(this);
      _paintedRect = r;
      (c.painter! as RimPainter).screenRect = r;
    }
    super.paint(context, offset);
  }
}

/* ───────────────────────── 边光层 ───────────────────────── */

/// 边线 + 方向性边光 + 贴边内晕（规范 §2/§3）。轻量 CustomPainter：
/// 绘制时从 canvas 当前变换读出本卡在根画布（＝屏幕）上的矩形，
/// 向光源场 O(1) 查表得到角度与局部系数——只在绘制这一帧算，不订阅任何信号。
class RimPainter extends CustomPainter {
  RimPainter({
    required this.controller,
    required this.params,
    required this.shape,
  })  : field = controller.field,
        viewport = controller.viewport;

  final GlassController controller;
  final GlassParams params;
  final GlassShape shape;

  /// 构造时快照的光源场 / 视口（shouldRepaint 靠它判变化——经 controller 间接
  /// 比较永远相等，因为新旧 painter 握着的是同一个 controller 对象）。
  final LightField field;
  final Size viewport;

  /// 宿主（_RimHost）在绘制前写入的本卡屏幕矩形；为空时退回从画布变换推算。
  Rect? screenRect;

  /// 最近一次实际绘制用到的光照（静态调试钩子，测试读取——painter 实例会随
  /// 重建更换，实例字段读到的可能是还没绘制过的新实例）。
  static RimLighting? debugLastPaintedLighting;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final lighting = _lighting(canvas, size);
    debugLastPaintedLighting = lighting;
    if (lighting.k <= 0.001) return;
    paintRim(canvas, Offset.zero & size, shape, params, lighting);
  }

  /// 依据卡片在视口里的位置计算光照（O(1)）。
  RimLighting _lighting(Canvas canvas, Size size) {
    final m = canvas.getTransform();
    final sx = m[0], sy = m[5];
    final Rect global;
    final sr = screenRect;
    if (sr != null) {
      global = Offset(sr.left, sr.top) & size;
    } else if (sx > 0 && sy > 0) {
      // 根画布以物理像素计（变换含 DPR 缩放），平移量除回缩放即逻辑坐标。
      global = Rect.fromLTWH(m[12] / sx, m[13] / sy, size.width, size.height);
    } else {
      global = Offset.zero & size;
    }
    final vp = viewport.isEmpty ? const Size(400, 800) : viewport;
    return lightingFor(field, params, global, vp);
  }

  @override
  bool shouldRepaint(RimPainter old) =>
      old.params != params ||
      old.shape != shape ||
      !identical(old.controller, controller) ||
      old.field != field ||
      old.viewport != viewport;
}

@immutable
class RimLighting {
  const RimLighting({
    required this.angle,
    required this.local,
    required this.k,
  });

  /// 光源方向（度，0 = 上，顺时针）。
  final double angle;

  /// 局部明暗系数 0.30–1.85。
  final double local;

  /// 总强度 = 全局滑杆系数 × 局部系数。
  final double k;

  /// 外法线为 [normalDeg] 的那段边光的透明度（0–1）。
  double alphaFor(double normalDeg) =>
      (kRimPeak * rimFalloff(angleDiff(normalDeg, angle)) * k).clamp(0.0, 1.0);
}

const Color _rimWhite = Color(0xFFFFFFFF);

/// 画边光（纯函数，可在测试里单独调用）。
void paintRim(
  Canvas canvas,
  Rect rect,
  GlassShape shape,
  GlassParams p,
  RimLighting l,
) {
  final w = p.hairline;
  final r = shape.resolveRadius(rect.size, p);

  // 1) 贴边内晕：视觉口径与旧实现相同（4px 描边压在轮廓上、σ3 高斯、只留轮廓内，
  //    深度 ≤ 9px），但不再用 MaskFilter.blur——Impeller 没有光栅缓存，每个带
  //    MaskFilter 的描边每帧都要开一个离屏 pass 再做两遍高斯；一屏十几张卡 × 8 段
  //    就是每帧上百个离屏 pass（本轮查到的头号卡顿源）。现在把同一条高斯剖面
  //    直接算成渐变：直边 = 一块垂直于边的线性渐变矩形，圆角 = 几圈沿法线走的
  //    sweep 渐变细环。全部是普通填充/描边，无离屏、无裁剪。
  _paintInnerGlow(canvas, rect, r, shape.circle, l, 0.42);

  // 2) 发丝边线（宽度只由参数决定；亮度只靠透明度）。描边中心压在 deflate(w/2) 的
  //    轮廓上，即一条真实宽度的边（规范 §2：宽度由真实 border 提供，不用 mask 镂空）。
  if (w > 0) {
    final inset = rect.deflate(w / 2);
    _strokeDirectional(
      canvas,
      inset,
      math.max(0, r - w / 2),
      shape.circle,
      w,
      l,
      1.0,
    );
  }
}

/// 内晕剖面：宽 4px、居中压在轮廓上的描边经 σ=3 高斯模糊后，在轮廓内距边 [d] 处的
/// 相对强度（= Φ((2−d)/3) − Φ((−2−d)/3)）。d=0 ≈ 0.50，d=4 ≈ 0.23，d=8 ≈ 0.025。
double innerGlowProfile(double d) {
  double phi(double x) => 0.5 * (1 + _erf(x / math.sqrt2));
  return (phi((2 - d) / 3) - phi((-2 - d) / 3)).clamp(0.0, 1.0);
}

double _erf(double x) {
  // Abramowitz–Stegun 7.1.26（误差 < 1.5e-7）
  final t = 1 / (1 + 0.3275911 * x.abs());
  final y = 1 -
      (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
          t *
          math.exp(-x * x);
  return x >= 0 ? y : -y;
}

/// 内晕深度（逻辑 px）：剖面到 9px 已 < 0.01。
const double kInnerGlowDepth = 9;
const List<double> _glowStops = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
const int _glowRings = 6;

void _paintInnerGlow(Canvas canvas, Rect rect, double r, bool circle, RimLighting l, double gain) {
  Color col(double normal, double d) => _rimWhite.withValues(
        alpha: (l.alphaFor(normal) * gain * innerGlowProfile(d)).clamp(0.0, 1.0),
      );
  const depth = kInnerGlowDepth;
  const ringW = depth / _glowRings;

  // 一圈沿法线变色的细环（圆心 c、半径 rad、角度区间），第 j 圈对应距边 d。
  void ring(Offset c, double rad, double startRad, double sweep, double d, int n) {
    if (rad <= ringW / 2) return;
    final colors = <Color>[];
    final stops = <double>[];
    for (var i = 0; i <= n; i++) {
      final t = i / n;
      colors.add(col((startRad + t * sweep) * 180 / math.pi + 90, d));
      stops.add(t);
    }
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = ringW
      ..shader = ui.Gradient.sweep(c, colors, stops, TileMode.clamp, startRad, startRad + sweep);
    if (sweep >= math.pi * 2 - 1e-6) {
      canvas.drawCircle(c, rad, paint);
    } else {
      canvas.drawArc(Rect.fromCircle(center: c, radius: rad), startRad, sweep, false, paint);
    }
  }

  if (circle) {
    final c = rect.center;
    final rad = math.min(rect.width, rect.height) / 2;
    for (var j = 0; j < _glowRings; j++) {
      final d = (j + 0.5) * ringW;
      ring(c, rad - d, 0, math.pi * 2, d, 36);
    }
    return;
  }

  final rr = r.clamp(0.0, math.min(rect.width, rect.height) / 2).toDouble();
  final dep = math.min(depth, math.min(rect.width, rect.height) / 2);
  // 直边：垂直于边的线性渐变带（剖面精确，无分段）
  void band(Rect area, Offset from, Offset to, double normal) {
    if (area.width <= 0.01 || area.height <= 0.01) return;
    final colors = [for (final t in _glowStops) col(normal, t * depth)];
    canvas.drawRect(
      area,
      Paint()..shader = ui.Gradient.linear(from, to, colors, _glowStops),
    );
  }

  band(Rect.fromLTRB(rect.left + rr, rect.top, rect.right - rr, rect.top + dep),
      Offset(0, rect.top), Offset(0, rect.top + depth), 0);
  band(Rect.fromLTRB(rect.right - dep, rect.top + rr, rect.right, rect.bottom - rr),
      Offset(rect.right, 0), Offset(rect.right - depth, 0), 90);
  band(Rect.fromLTRB(rect.left + rr, rect.bottom - dep, rect.right - rr, rect.bottom),
      Offset(0, rect.bottom), Offset(0, rect.bottom - depth), 180);
  band(Rect.fromLTRB(rect.left, rect.top + rr, rect.left + dep, rect.bottom - rr),
      Offset(rect.left, 0), Offset(rect.left + depth, 0), 270);
  if (rr <= 0.01) return;
  // 圆角：几圈细环（法线从圆角圆心辐射，颜色随法线走）
  for (final (c, start) in [
    (Offset(rect.right - rr, rect.top + rr), -math.pi / 2),
    (Offset(rect.right - rr, rect.bottom - rr), 0.0),
    (Offset(rect.left + rr, rect.bottom - rr), math.pi / 2),
    (Offset(rect.left + rr, rect.top + rr), math.pi),
  ]) {
    for (var j = 0; j < _glowRings; j++) {
      final d = (j + 0.5) * ringW;
      if (d >= rr) break;
      ring(c, rr - d, start, math.pi / 2, d, 8);
    }
  }
}

/// 沿圆角矩形描边，每段颜色 = 该段外法线方向的边光透明度。
/// 直边法线恒定 → 纯色；圆角段法线从圆心辐射 → 以圆角圆心为中心的 SweepGradient，精确跟随法线。
void _strokeDirectional(
  Canvas canvas,
  Rect rect,
  double r,
  bool circle,
  double width,
  RimLighting l,
  double gain,
) {
  Paint paintFor() => Paint()
    ..style = PaintingStyle.stroke
    ..strokeWidth = width
    ..isAntiAlias = true;

  Color col(double normal) =>
      _rimWhite.withValues(alpha: (l.alphaFor(normal) * gain).clamp(0.0, 1.0));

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
      ..shader = ui.Gradient.sweep(
        c,
        colors,
        stops,
        TileMode.clamp,
        0,
        math.pi * 2,
      );
    canvas.drawCircle(c, rad, pnt);
    return;
  }

  final rr = r.clamp(0.0, math.min(rect.width, rect.height) / 2).toDouble();
  // 直边：上(0°) 右(90°) 下(180°) 左(270°)
  void line(Offset a, Offset b, double normal) {
    if ((b - a).distance < 0.01) return;
    canvas.drawLine(
      a,
      b,
      paintFor()
        ..color = col(normal)
        ..strokeCap = StrokeCap.butt,
    );
  }

  line(Offset(rect.left + rr, rect.top), Offset(rect.right - rr, rect.top), 0);
  line(
    Offset(rect.right, rect.top + rr),
    Offset(rect.right, rect.bottom - rr),
    90,
  );
  line(
    Offset(rect.right - rr, rect.bottom),
    Offset(rect.left + rr, rect.bottom),
    180,
  );
  line(
    Offset(rect.left, rect.bottom - rr),
    Offset(rect.left, rect.top + rr),
    270,
  );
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
      ..shader = ui.Gradient.sweep(
        center,
        colors,
        stops,
        TileMode.clamp,
        startRad,
        startRad + math.pi / 2,
      );
    final path = Path()
      ..addArc(
        Rect.fromCircle(center: center, radius: rr),
        startRad,
        math.pi / 2,
      );
    canvas.drawPath(path, pnt);
  }

  corner(Offset(rect.right - rr, rect.top + rr), -math.pi / 2); // 右上：法线 0→90
  corner(Offset(rect.right - rr, rect.bottom - rr), 0); // 右下：90→180
  corner(Offset(rect.left + rr, rect.bottom - rr), math.pi / 2); // 左下：180→270
  corner(Offset(rect.left + rr, rect.top + rr), math.pi); // 左上：270→360
}

/* ───────────────────────── 阴影 ───────────────────────── */

/// 阴影模糊半径 σ（与旧实现 MaskFilter.blur(…, 7) 同值，口径不许改）。
const double _shadowSigma = 7;

/// 阴影相对卡面的下移（与旧实现同值）。
const Offset _shadowShift = Offset(0, 2.5);

/// 阴影向卡外延展的边距（与旧实现的 clip 外扩 inflate(40) 同值）：
/// 纹理覆盖范围＝卡面外扩 40px，之外旧实现本来就被 clip 截断。
const double _shadowPad = 40;

/// 九宫格纹理中段（可拉伸区）的取样长度（逻辑 px）。
const double _shadowStretch = 8;

/// 阴影纹理的超采样倍数（逻辑 px → 图像 px），保证高 DPR 真机上不发糊。
const double _shadowScale = 3;

/// 阴影绘制（进入链审计改法 B）：不再每卡每帧现算 σ7 高斯模糊，改贴
/// [GlassShadowCache] 预渲染的九宫格纹理——角部是该圆角的真实模糊轮廓，
/// 中段是可任意拉伸的直边/平坦区，paint 只剩 9 次 drawImageRect。
/// 视觉口径与旧实现逐项一致：同一圆角轮廓、同一 σ、同一颜色/alpha、
/// 同一下移、同样的「只画在轮廓外」（clip 差集已烘焙进纹理，
/// 卡面之下保持透明，不会透过半透明卡面把卡底压暗）。
class _ShadowPainter extends CustomPainter {
  _ShadowPainter({
    required this.shape,
    required this.params,
    required this.dark,
  }) : super(repaint: GlassShadowCache.instance);
  final GlassShape shape;
  final GlassParams params;
  final bool dark;

  @override
  void paint(Canvas canvas, Size size) {
    final radius = GlassShadowCache.quantizeRadius(
      shape.resolveRadius(size, params),
    );
    final image = GlassShadowCache.instance.imageFor(
      radius: radius,
      sigma: _shadowSigma,
      color: Color.fromRGBO(20, 12, 40, dark ? 0.28 : 0.10),
    );
    if (image == null) return; // 该键纹理生成中：完成时缓存通知重绘补上
    final dst = (Offset.zero & size).inflate(_shadowPad);
    final border = _shadowPad + radius;
    final srcBorder = border * _shadowScale;
    final srcCenter = _shadowStretch * _shadowScale;
    final paint = Paint()..filterQuality = FilterQuality.low;
    final dx = [dst.left, dst.left + border, dst.right - border, dst.right];
    final dy = [dst.top, dst.top + border, dst.bottom - border, dst.bottom];
    final sx = [0.0, srcBorder, srcBorder + srcCenter, image.width.toDouble()];
    final sy = [0.0, srcBorder, srcBorder + srcCenter, image.height.toDouble()];
    for (var i = 0; i < 3; i++) {
      for (var j = 0; j < 3; j++) {
        final s = Rect.fromLTRB(sx[i], sy[j], sx[i + 1], sy[j + 1]);
        final d = Rect.fromLTRB(dx[i], dy[j], dx[i + 1], dy[j + 1]);
        if (s.width <= 0 || s.height <= 0 || d.width <= 0 || d.height <= 0) {
          continue;
        }
        canvas.drawImageRect(image, s, d, paint);
      }
    }
  }

  @override
  bool shouldRepaint(_ShadowPainter old) =>
      old.shape != shape ||
      old.params.radius != params.radius ||
      old.dark != dark;
}

/// 阴影纹理缓存：按（圆角, σ, 颜色/alpha）预渲染九宫格阴影纹理，全站共用。
/// 生成是一次性的小图高斯（ tile 边长 ≈ 2×(40＋圆角)＋8 逻辑 px），
/// 之后每卡 paint 只是贴图。纹理落地时 notifyListeners，
/// 挂在 painter 的 repaint 上把等待中的阴影补画出来。
class GlassShadowCache extends ChangeNotifier {
  GlassShadowCache._();
  static final GlassShadowCache instance = GlassShadowCache._();

  static const int _maxEntries = 48;
  final Map<_ShadowKey, ui.Image?> _entries = {};

  /// 圆角量化到 0.5px 档，避免圆角滑杆拖动时按 0.01px 粒度狂生成纹理；
  /// ≤0.25px 的轮廓差在 σ7 模糊下不可见（参数来源与实际轮廓绘制不受影响，
  /// 量化的只是阴影纹理的复用键）。
  static double quantizeRadius(double radius) => (radius * 2).round() / 2;

  /// 已生成的纹理数（测试用）。
  int get cachedTextureCount =>
      _entries.values.whereType<ui.Image>().length;

  /// 取纹理；未生成过则启动生成并返回 null（生成完会通知重绘）。
  ui.Image? imageFor({
    required double radius,
    required double sigma,
    required Color color,
  }) {
    final key = _ShadowKey(quantizeRadius(radius), sigma, color);
    if (_entries.containsKey(key)) return _entries[key];
    _entries[key] = null; // 占位：生成中，防重复生成
    _renderTile(key).then(
      (image) {
        if (!_entries.containsKey(key)) {
          image.dispose(); // 生成期间已被逐出
          return;
        }
        _entries[key] = image;
        notifyListeners();
      },
      onError: (Object _) {
        _entries.remove(key); // 失败不缓存，下次 paint 再试
      },
    );
    while (_entries.length > _maxEntries) {
      _entries.remove(_entries.keys.first)?.dispose();
    }
    return null;
  }

  /// 按旧实现的原样几何渲染一张纹理 tile：卡片居中、四周留 [_shadowPad]，
  /// clip 差集（只留轮廓外）＋下移＋σ 模糊，全部烘焙进图。
  static Future<ui.Image> _renderTile(_ShadowKey key) async {
    final r = key.radius;
    final tile = 2 * (_shadowPad + r) + _shadowStretch;
    final px = (tile * _shadowScale).ceil();
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    canvas.scale(_shadowScale);
    final card = Rect.fromLTWH(
      _shadowPad,
      _shadowPad,
      2 * r + _shadowStretch,
      2 * r + _shadowStretch,
    );
    final rr = RRect.fromRectAndRadius(card, Radius.circular(r));
    canvas.save();
    canvas.clipPath(
      Path.combine(
        PathOperation.difference,
        Path()..addRect(Rect.fromLTWH(0, 0, tile, tile)),
        Path()..addRRect(rr),
      ),
    );
    canvas.drawRRect(
      rr.shift(_shadowShift),
      Paint()
        ..color = key.color
        ..maskFilter = MaskFilter.blur(BlurStyle.normal, key.sigma),
    );
    canvas.restore();
    final picture = recorder.endRecording();
    try {
      return await picture.toImage(px, px);
    } finally {
      picture.dispose();
    }
  }
}

class _ShadowKey {
  const _ShadowKey(this.radius, this.sigma, this.color);
  final double radius;
  final double sigma;
  final Color color;

  @override
  bool operator ==(Object other) =>
      other is _ShadowKey &&
      other.radius == radius &&
      other.sigma == sigma &&
      other.color == color;

  @override
  int get hashCode => Object.hash(radius, sigma, color);
}

/// 测试辅助：用给定 LightField 直接得到某个全局矩形的光照。
RimLighting lightingFor(
  LightField field,
  GlassParams p,
  Rect global,
  Size viewport,
) {
  final r01 = Rect.fromLTRB(
    global.left / viewport.width,
    global.top / viewport.height,
    global.right / viewport.width,
    global.bottom / viewport.height,
  );
  final local = field.localFactor(r01);
  return RimLighting(
    angle: field.angleAt(r01.center, viewport),
    local: local,
    k: p.rimK * local,
  );
}
