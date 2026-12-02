/// 玻璃控制器（重构版）：只管四件事——参数、背景、光源场、共享磨砂纹理。
///
/// 与旧实现的根本区别：没有任何滚动信号链。滚动不经过控制器，
/// 玻璃卡不订阅任何逐帧信号；参数 / 背景 / 光源场变化时通过 notifyListeners
/// 让依赖的 widget 正常重建（规范 §4.3：换图立即重分析、resize 防抖）。
library;

import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import 'background.dart';
import 'glass_params.dart';
import 'light_field.dart';
import 'muse_theme.dart';

class GlassController extends ChangeNotifier {
  GlassController({
    GlassParams params = GlassParams.defaults,
    BackgroundSpec? background,
    this.onParamsChanged,
    this.onBackgroundChanged,
    MuseTheme theme = kDefaultTheme,
    this.onThemeChanged,
  }) : _params = params,
       _theme = theme,
       _background = background ?? kBuiltinBackgrounds.first;

  final void Function(MuseTheme)? onThemeChanged;

  MuseTheme _theme;

  /// 当前配色主题（强调色 / 气泡色调 / 文字色）。
  MuseTheme get theme => _theme;

  /// 只在换主题时通知（MaterialApp 的 ThemeData 只订阅这个，调玻璃参数时不重建整棵 App）。
  late final ValueNotifier<MuseTheme> themeListenable = ValueNotifier(_theme);

  /// 换主题：配色立即生效；[withScene] 时连同主题自带的场景背景一起换。
  Future<void> setTheme(MuseTheme t, {bool withScene = true}) async {
    final changed = t.id != _theme.id;
    _theme = t;
    if (changed) {
      onThemeChanged?.call(t);
      themeListenable.value = t;
      notifyListeners();
    }
    if (withScene && _background.id != t.background) {
      final bg = kBuiltinBackgrounds.where((b) => b.id == t.background).firstOrNull;
      if (bg != null) await setBackground(bg);
    }
  }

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

  /* ── 共享磨砂纹理 ──
   * 壁纸全屏静止、所有元素共用同一份参数（规范 §0.4 / §1 玻璃层），
   * 所以 blur＋饱和只对整屏算一遍：处理后的壁纸缓存成一张与视口同大的纹理，
   * 由页面背景层（GlassBackdrop）整屏铺设；卡片只是它之上的半透明色调＋边光，
   * 不再逐卡采样、逐卡滤镜。只在背景图 / blur / 饱和 / 视口变化时重算。 */
  ui.Image? _frost;
  ui.Image? get frostImage => _frost;

  /// 纹理像素 ÷ 逻辑像素。
  double get frostScale => (_frost != null && !_viewport.isEmpty)
      ? _frost!.width / _viewport.width
      : _dpr;

  double _dpr = 1;
  Timer? _frostDebounce;
  int _frostGen = 0;

  Timer? _resizeDebounce;
  int _analysisGen = 0;
  bool _disposed = false;

  set params(GlassParams p) {
    if (p == _params) return;
    final frostStale =
        p.blur != _params.blur || p.saturation != _params.saturation;
    _params = p;
    onParamsChanged?.call(p);
    notifyListeners();
    if (frostStale) _scheduleFrost();
  }

  /// 参数拖动时防抖：停手 120ms 后只重算一次磨砂纹理。
  void _scheduleFrost() {
    _frostDebounce?.cancel();
    _frostDebounce = Timer(
      const Duration(milliseconds: 120),
      () => _makeFrost(),
    );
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
        inner: ui.ImageFilter.blur(
          sigmaX: p.blurSigma * _dpr,
          sigmaY: p.blurSigma * _dpr,
          tileMode: TileMode.clamp,
        ),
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
      // 生成失败：保留旧纹理（或无纹理时背景层画原壁纸），不影响其余渲染。
    }
  }

  void setValue(GlassKey k, double v) => params = _params.withValue(k, v);

  /// 换背景：立即加载并重新分析（规范 §4.3）。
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

  /// 视口变化：防抖 220ms 后按新比例重画分析画布（规范 §4.3）。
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
    _dark = f.isFallback
        ? _background.isDark
        : f.meanLuma(const Rect.fromLTWH(0, 0, 1, 1)) < 0.45;
    notifyListeners();
  }

  /// 测试用：直接注入光源场。
  @visibleForTesting
  void debugSetField(LightField f, Size viewport) {
    _field = f;
    _viewport = viewport;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _resizeDebounce?.cancel();
    _frostDebounce?.cancel();
    _image?.dispose();
    _frost?.dispose();
    themeListenable.dispose();
    super.dispose();
  }
}

/// 在树里提供 [GlassController]：只在参数 / 背景 / 光源场 / 磨砂纹理变化
/// （controller notify）时让依赖者重建；滚动不经过这里。
class GlassScope extends InheritedNotifier<GlassController> {
  const GlassScope({
    super.key,
    required GlassController controller,
    required super.child,
  }) : super(notifier: controller);

  static GlassController of(BuildContext context) {
    final s = context.dependOnInheritedWidgetOfExactType<GlassScope>();
    assert(s != null, 'No GlassScope above this widget');
    return s!.notifier!;
  }

  /// 读取但不建立依赖。
  static GlassController read(BuildContext context) {
    final s = context.getInheritedWidgetOfExactType<GlassScope>();
    assert(s != null, 'No GlassScope above this widget');
    return s!.notifier!;
  }
}
