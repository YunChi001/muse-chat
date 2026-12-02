/// 玻璃控制器：参数、背景、光源场，以及「滚动 → 只重绘边光层」的逐帧信号（§4.3、§7）。
library;

import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import 'background.dart';
import 'glass_params.dart';
import 'light_field.dart';

/// 每帧最多触发一次的信号（帧内节流）。边光层监听它来 markNeedsPaint，
/// 不触发 build / layout。
class FrameSignal extends ChangeNotifier {
  bool _notifiedThisFrame = false;

  /// 同步通知监听者（同一帧内多次调用只通知一次，节流标志在帧末复位）。
  /// 必须同帧：滚动位移在本帧生效，监听者的 markNeedsPaint 要赶上本帧 paint，
  /// 否则磨砂取样窗与边光永远按上一帧的位置绘制，停稳后还要再补一发「对齐重绘」
  /// （第三轮根因报告问题 1）。通知发生在滚动通知回调里（paint 之前），
  /// 此时 markNeedsPaint 合法。
  void ping() {
    if (_notifiedThisFrame) return;
    _notifiedThisFrame = true;
    SchedulerBinding.instance.addPostFrameCallback((_) {
      _notifiedThisFrame = false;
    });
    // 确保有一帧会跑：既让监听者的重绘落地，也保证上面的复位回调必被执行。
    SchedulerBinding.instance.scheduleFrame();
    notifyListeners();
  }

  /// 立即通知（测试 / 参数变化）。
  void pingNow() => notifyListeners();
}

class GlassController extends ChangeNotifier {
  GlassController({
    GlassParams params = GlassParams.defaults,
    BackgroundSpec? background,
    this.onParamsChanged,
    this.onBackgroundChanged,
  })  : _params = params,
        _background = background ?? kBuiltinBackgrounds.first;

  final void Function(GlassParams)? onParamsChanged;
  final void Function(BackgroundSpec)? onBackgroundChanged;

  GlassParams _params;
  GlassParams get params => _params;

  BackgroundSpec _background;
  BackgroundSpec get background => _background;

  ui.Image? _image;
  ui.Image? get image => _image;

  LightField _field = LightField.fallback;
  LightField get field => _field;

  Size _viewport = Size.zero;
  Size get viewport => _viewport;

  bool _dark = false;

  /// 背景整体偏暗 → 玻璃用深色底、浅色字。
  bool get isDark => _dark;

  /// 滚动 / 位置变化信号：只让边光层逐帧重绘（GLASS_SPEC §7：滚动只动边光层）。
  final FrameSignal motion = FrameSignal();

  /// 参数 / 光源场变化信号（边光层同样监听）。
  final FrameSignal look = FrameSignal();

  /* ── 共享磨砂纹理 ──
   * 壁纸是全屏静止的、所有卡共用同一份参数（§0.4），所以 blur＋饱和只需对整屏算一遍：
   * 把处理后的壁纸缓存成一张与视口同大的纹理，流动卡按自身全局矩形裁切取样
   * （见 glass_panel.dart 的 RenderFlowGlass），不再每卡跑 BackdropFilter。
   * 只在背景图 / blur / 饱和 / 视口变化时重算。 */
  ui.Image? _frost;
  ui.Image? get frostImage => _frost;

  /// 纹理像素 ÷ 逻辑像素（纹理按视口 × DPR 渲染时即为 DPR）。
  double get frostScale =>
      (_frost != null && !_viewport.isEmpty) ? _frost!.width / _viewport.width : _dpr;

  double _dpr = 1;
  Timer? _frostDebounce;
  int _frostGen = 0;

  Timer? _resizeDebounce;
  int _analysisGen = 0;
  bool _disposed = false;

  set params(GlassParams p) {
    if (p == _params) return;
    final frostStale = p.blur != _params.blur || p.saturation != _params.saturation;
    _params = p;
    onParamsChanged?.call(p);
    look.pingNow();
    notifyListeners();
    if (frostStale) _scheduleFrost();
  }

  /// 参数拖动时防抖：停手 120ms 后只重算一次磨砂纹理，不逐卡清滤镜缓存。
  void _scheduleFrost() {
    _frostDebounce?.cancel();
    _frostDebounce = Timer(const Duration(milliseconds: 120), () => _makeFrost());
  }

  Future<void> _makeFrost() async {
    if (_disposed || _viewport.isEmpty) return;
    final gen = ++_frostGen;
    final w = (_viewport.width * _dpr).round();
    final h = (_viewport.height * _dpr).round();
    if (w <= 0 || h <= 0) return;
    try {
      // ① 壁纸按 cover 画到视口像素尺寸。
      final rec = ui.PictureRecorder();
      final cv = Canvas(rec);
      cv.scale(_dpr);
      paintBackground(cv, Offset.zero & _viewport, _background, _image);
      final pic = rec.endRecording();
      final raw = await pic.toImage(w, h);
      pic.dispose();
      // ② 整屏只跑一遍 blur＋饱和（sigma 换算到纹理像素）。
      final p = _params;
      final filter = ui.ImageFilter.compose(
        outer: ColorFilter.matrix(saturationMatrix(p.saturation / 100)),
        inner: ui.ImageFilter.blur(sigmaX: p.blurSigma * _dpr, sigmaY: p.blurSigma * _dpr, tileMode: TileMode.clamp),
      );
      final rec2 = ui.PictureRecorder();
      final cv2 = Canvas(rec2);
      cv2.drawImage(raw, Offset.zero, Paint()..imageFilter = filter);
      final pic2 = rec2.endRecording();
      raw.dispose();
      final img = await pic2.toImage(w, h);
      pic2.dispose();
      if (_disposed || gen != _frostGen) {
        img.dispose();
        return;
      }
      final old = _frost;
      _frost = img;
      old?.dispose();
      notifyListeners();
    } catch (_) {
      // 生成失败：保留旧纹理（或无纹理时流动卡只画底色），不影响其余渲染。
    }
  }

  void setValue(GlassKey k, double v) => params = _params.withValue(k, v);

  /// 换背景：立即加载并重新分析（§4.3）。
  Future<void> setBackground(BackgroundSpec spec, {bool persist = true}) async {
    _background = spec;
    if (persist) onBackgroundChanged?.call(spec);
    final gen = ++_analysisGen;
    final img = await loadBackgroundImage(spec);
    if (_disposed || gen != _analysisGen) return;
    _image?.dispose();
    _image = img;
    notifyListeners();
    await _analyse(gen);
    _makeFrost();
  }

  /// 视口变化：防抖 220ms 后按新比例重画分析画布（§4.3）。
  void setViewport(Size size, {double devicePixelRatio = 1}) {
    _dpr = devicePixelRatio;
    if (size == _viewport || size.isEmpty) return;
    final first = _viewport.isEmpty;
    _viewport = size;
    _resizeDebounce?.cancel();
    if (first) {
      _analyse(_analysisGen);
      _makeFrost();
    } else {
      _resizeDebounce = Timer(const Duration(milliseconds: 220), () {
        _analyse(_analysisGen);
        _makeFrost();
      });
    }
  }

  Future<void> _analyse(int gen) async {
    if (_viewport.isEmpty) return;
    final f = await analyzeBackground(_background, _image, _viewport);
    if (_disposed || gen != _analysisGen) return;
    _field = f;
    _dark = f.isFallback ? _background.isDark : f.meanLuma(const Rect.fromLTWH(0, 0, 1, 1)) < 0.45;
    look.pingNow();
    notifyListeners();
  }

  /// 测试用：直接注入光源场。
  @visibleForTesting
  void debugSetField(LightField f, Size viewport) {
    _field = f;
    _viewport = viewport;
    look.pingNow();
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _resizeDebounce?.cancel();
    _frostDebounce?.cancel();
    _image?.dispose();
    _frost?.dispose();
    motion.dispose();
    look.dispose();
    super.dispose();
  }
}

/// 在树里提供 [GlassController]。只在 controller notify 时（参数 / 背景 / 光源场变化）让依赖者重建；
/// 滚动不经过这里。
class GlassScope extends InheritedNotifier<GlassController> {
  const GlassScope({super.key, required GlassController controller, required super.child})
      : super(notifier: controller);

  static GlassController of(BuildContext context) {
    final s = context.dependOnInheritedWidgetOfExactType<GlassScope>();
    assert(s != null, 'No GlassScope above this widget');
    return s!.notifier!;
  }

  /// 读取但不建立依赖（render object 自己监听信号）。
  static GlassController read(BuildContext context) {
    final s = context.getInheritedWidgetOfExactType<GlassScope>();
    assert(s != null, 'No GlassScope above this widget');
    return s!.notifier!;
  }
}

/// 把子树里的滚动转成信号（被动监听）：滚动中逐帧 ping [GlassController.motion]
/// （只喂边光层与流动卡的磨砂取样对齐）。
class GlassScrollSignal extends StatelessWidget {
  const GlassScrollSignal({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = GlassScope.read(context);
    return NotificationListener<ScrollNotification>(
      onNotification: (n) {
        if (n is ScrollUpdateNotification || n is OverscrollNotification) c.motion.ping();
        return false;
      },
      child: child,
    );
  }
}
