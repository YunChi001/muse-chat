/// 性能诊断（藏在 设置 → 关于 连点 5 下打开的「开发者」区）：
/// - 帧率浮层（PerfHud）：每秒统计一次真实帧数、UI(build) / 光栅(raster) 耗时的
///   平均与 P90、超预算帧数，以及系统报告的屏幕刷新率；
/// - 框架自带的 PerformanceOverlay（两条帧时间曲线）；
/// - 屏幕刷新模式（MainActivity 的 musechat/perf 通道）：当前刷新率、支持的模式、
///   本应用请求的模式——用来确认 ColorOS 没把本应用锁在 60Hz。
library;

import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

/// 浮层开关（不放进 Settings 的 notify，免得切开关时整个 MaterialApp 重建）。
class PerfFlags {
  PerfFlags._();
  static final ValueNotifier<bool> hud = ValueNotifier(false);
  static final ValueNotifier<bool> overlay = ValueNotifier(false);
}

/// 一秒窗口内的帧统计（纯数据，便于单测）。
@immutable
class FrameStats {
  const FrameStats({
    required this.frames,
    required this.buildAvgMs,
    required this.buildP90Ms,
    required this.rasterAvgMs,
    required this.rasterP90Ms,
    required this.jank,
    required this.budgetMs,
  });
  final int frames;
  final double buildAvgMs;
  final double buildP90Ms;
  final double rasterAvgMs;
  final double rasterP90Ms;

  /// UI 或光栅任一超过帧预算的帧数。
  final int jank;
  final double budgetMs;

  static const empty = FrameStats(
      frames: 0, buildAvgMs: 0, buildP90Ms: 0, rasterAvgMs: 0, rasterP90Ms: 0, jank: 0, budgetMs: 16.7);

  /// 由一组 (buildMs, rasterMs) 计算；[refreshHz] 决定帧预算。
  static FrameStats of(List<(double, double)> samples, double refreshHz) {
    final budget = 1000 / (refreshHz <= 0 ? 60 : refreshHz);
    if (samples.isEmpty) {
      return FrameStats(
          frames: 0, buildAvgMs: 0, buildP90Ms: 0, rasterAvgMs: 0, rasterP90Ms: 0, jank: 0, budgetMs: budget);
    }
    double avg(Iterable<double> xs) => xs.fold<double>(0, (a, b) => a + b) / samples.length;
    double p90(List<double> xs) {
      final s = [...xs]..sort();
      return s[((s.length - 1) * 0.9).round()];
    }

    final b = [for (final s in samples) s.$1];
    final r = [for (final s in samples) s.$2];
    return FrameStats(
      frames: samples.length,
      buildAvgMs: avg(b),
      buildP90Ms: p90(b),
      rasterAvgMs: avg(r),
      rasterP90Ms: p90(r),
      jank: samples.where((s) => s.$1 > budget || s.$2 > budget).length,
      budgetMs: budget,
    );
  }
}

/// 屏幕刷新信息（Android）。
@immutable
class DisplayInfo {
  const DisplayInfo({required this.refreshRate, required this.modes, required this.preferredModeId, required this.modeId});
  final double refreshRate;
  final List<String> modes;
  final int preferredModeId;
  final int modeId;

  static const _ch = MethodChannel('musechat/perf');

  static Future<DisplayInfo?> load() async {
    try {
      final m = await _ch.invokeMapMethod<String, Object?>('display');
      if (m == null) return null;
      return DisplayInfo(
        refreshRate: (m['refreshRate'] as num?)?.toDouble() ?? 0,
        modes: [for (final x in (m['modes'] as List? ?? const [])) '$x'],
        preferredModeId: (m['preferredModeId'] as num?)?.toInt() ?? 0,
        modeId: (m['modeId'] as num?)?.toInt() ?? 0,
      );
    } catch (_) {
      return null;
    }
  }

  /// 让原生侧重新请求最高刷新率（返回请求后的信息）。
  static Future<void> requestMax() async {
    try {
      await _ch.invokeMethod<void>('requestMaxRefreshRate');
    } catch (_) {}
  }
}

/// 当前是否 Impeller（shader 滤镜只在 Impeller 上可用，借它判断）。
String get rendererLabel => ui.ImageFilter.isShaderFilterSupported ? 'Impeller' : 'Skia';

/// 左上角的小帧率浮层。只在 [PerfFlags.hud] 打开时挂 timings 回调。
class PerfHud extends StatefulWidget {
  const PerfHud({super.key});
  @override
  State<PerfHud> createState() => _PerfHudState();
}

class _PerfHudState extends State<PerfHud> {
  final List<(double, double)> _window = [];
  FrameStats _stats = FrameStats.empty;
  Timer? _tick;
  double _hz = 60;

  @override
  void initState() {
    super.initState();
    SchedulerBinding.instance.addTimingsCallback(_onTimings);
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      final s = FrameStats.of(_window, _hz);
      _window.clear();
      if (mounted) setState(() => _stats = s);
    });
    DisplayInfo.load().then((d) {
      if (d != null && d.refreshRate > 0 && mounted) setState(() => _hz = d.refreshRate);
    });
  }

  void _onTimings(List<ui.FrameTiming> ts) {
    for (final t in ts) {
      _window.add((t.buildDuration.inMicroseconds / 1000, t.rasterDuration.inMicroseconds / 1000));
    }
  }

  @override
  void dispose() {
    SchedulerBinding.instance.removeTimingsCallback(_onTimings);
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = _stats;
    String f(double v) => v.toStringAsFixed(1);
    final text = '${s.frames} fps · ${_hz.round()}Hz · $rendererLabel\n'
        'UI ${f(s.buildAvgMs)}/${f(s.buildP90Ms)}ms  光栅 ${f(s.rasterAvgMs)}/${f(s.rasterP90Ms)}ms\n'
        '超预算 ${s.jank} 帧（预算 ${f(s.budgetMs)}ms）';
    return IgnorePointer(
      child: Align(
        alignment: Alignment.topLeft,
        child: Padding(
          padding: EdgeInsets.only(top: MediaQuery.paddingOf(context).top + 2, left: 6),
          child: DecoratedBox(
            decoration: BoxDecoration(color: const Color(0xB3000000), borderRadius: BorderRadius.circular(6)),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
              child: Text(
                text,
                style: TextStyle(
                  color: s.jank > 3 ? const Color(0xFFFF8A8A) : const Color(0xFFB8FFB8),
                  fontSize: 10,
                  height: 1.3,
                  fontFeatures: const [ui.FontFeature.tabularFigures()],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
