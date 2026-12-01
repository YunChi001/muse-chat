/// 玻璃控制器：参数、背景、光源场，以及「滚动 → 只重绘边光层」的逐帧信号（§4.3、§7）。
library;

import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import 'background.dart';
import 'glass_params.dart';
import 'light_field.dart';

/// 每帧最多触发一次的信号（rAF 节流）。边光层监听它来 markNeedsPaint，
/// 不触发 build / layout。
class FrameSignal extends ChangeNotifier {
  bool _scheduled = false;

  /// 请求在下一帧通知监听者（同一帧内多次调用只通知一次）。
  void ping() {
    if (_scheduled) return;
    _scheduled = true;
    SchedulerBinding.instance.scheduleFrameCallback((_) {
      _scheduled = false;
      notifyListeners();
    });
    SchedulerBinding.instance.scheduleFrame();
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

  /// 滚动结束信号：玻璃层（分组 BackdropFilter + 折射）只监听它——滚动中冻结不重绘，
  /// 停稳后对齐重绘一次。逐帧重跑 backdrop 采样是卡顿与「滚动中整片变透明」的根源。
  final FrameSignal settled = FrameSignal();

  /// 参数 / 光源场变化信号（边光层同样监听）。
  final FrameSignal look = FrameSignal();

  Timer? _resizeDebounce;
  int _analysisGen = 0;
  bool _disposed = false;

  set params(GlassParams p) {
    if (p == _params) return;
    _params = p;
    onParamsChanged?.call(p);
    look.pingNow();
    notifyListeners();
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
  }

  /// 视口变化：防抖 220ms 后按新比例重画分析画布（§4.3）。
  void setViewport(Size size) {
    if (size == _viewport || size.isEmpty) return;
    final first = _viewport.isEmpty;
    _viewport = size;
    _resizeDebounce?.cancel();
    if (first) {
      _analyse(_analysisGen);
    } else {
      _resizeDebounce = Timer(const Duration(milliseconds: 220), () => _analyse(_analysisGen));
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
    _image?.dispose();
    motion.dispose();
    settled.dispose();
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
/// （只喂边光层）；滚动结束 ping [GlassController.settled]（玻璃层这时才对齐重绘一次）。
class GlassScrollSignal extends StatelessWidget {
  const GlassScrollSignal({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = GlassScope.read(context);
    return NotificationListener<ScrollNotification>(
      onNotification: (n) {
        if (n is ScrollUpdateNotification || n is OverscrollNotification) c.motion.ping();
        if (n is ScrollEndNotification) c.settled.ping();
        return false;
      },
      child: child,
    );
  }
}
