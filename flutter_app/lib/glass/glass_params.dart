/// 玻璃参数体系 —— 严格按 docs/GLASS_SPEC.md §6。
///
/// 纯数据 + 纯函数，便于单测。所有 GlassPanel 共用同一份参数（§0.4 所有元素一套材质）。
library;

import 'dart:math' as math;

import 'package:flutter/foundation.dart';

/// 一个滑杆的定义：范围、步进、单位、中文名。
@immutable
class GlassRange {
  const GlassRange(this.min, this.max, this.step, this.unit, this.label);
  final double min;
  final double max;
  final double step;
  final String unit;
  final String label;

  double clampSnap(double v) {
    if (!v.isFinite) return min;
    final c = v.clamp(min, max).toDouble();
    final snapped = ((c - min) / step).round() * step + min;
    return double.parse(snapped.clamp(min, max).toStringAsFixed(4));
  }

  String format(double v) {
    final s = step < 1 ? v.toStringAsFixed(2).replaceFirst(RegExp(r'0$'), '') : v.round().toString();
    return '$s$unit';
  }
}

enum GlassKey { blur, saturation, transmission, radius, rim, hairline, refraction }

/// §6 参数表。
const Map<GlassKey, GlassRange> kGlassRanges = {
  GlassKey.blur: GlassRange(0, 80, 1, 'px', '模糊'),
  GlassKey.saturation: GlassRange(0, 300, 5, '%', '饱和'),
  GlassKey.transmission: GlassRange(0, 100, 1, '%', '透光'),
  GlassKey.radius: GlassRange(0, 60, 1, 'px', '圆角'),
  GlassKey.rim: GlassRange(0, 100, 1, '', '边光'),
  GlassKey.hairline: GlassRange(0, 3, 0.25, 'px', '边线'),
  GlassKey.refraction: GlassRange(0, 100, 1, '%', '折射'),
};

@immutable
class GlassParams {
  const GlassParams({
    this.blur = 26,
    this.saturation = 180,
    this.transmission = 62,
    this.radius = 24,
    this.rim = 70,
    this.hairline = 0.5,
    this.refraction = 40,
  });

  /// backdrop 模糊半径（px，0–80）。实际传给 ImageFilter.blur 的 sigma = blur / 2。
  final double blur;

  /// 饱和度 %（0–300）。
  final double saturation;

  /// 透光 %（0–100）：玻璃底色不透明度的反向调节。
  final double transmission;

  /// 圆角 px（0–60）。
  final double radius;

  /// 边光全局强度 0–100；实际系数 = rim/100 × 1.2（§3 强度构成，20% 余量）。
  final double rim;

  /// 发丝边线宽度 px（0–3，步进 0.25，默认 0.5）。
  final double hairline;

  /// 折射 %（0–100 → 位移 0–30px，默认 40% ≈ 12px）。
  final double refraction;

  static const GlassParams defaults = GlassParams();

  /// 边光系数（滑杆 /100 × 1.2）。
  double get rimK => rim / 100 * 1.2;

  /// 折射位移量 px（0–30）。
  double get refractPx => refraction / 100 * 30;

  /// 折射带宽 px：只弯折贴边 6–22px 的窄带（§5），随强度在区间内变宽。
  double get refractBand => 6 + 16 * (refraction / 100);

  /// 模糊 sigma（Flutter 的 blur 用 sigma，CSS blur 半径 ≈ 2σ）。
  double get blurSigma => blur / 2;

  /// 玻璃底色不透明度：透光 0% → 0.62，100% → 0.0。
  double get tintOpacity => 0.62 * (1 - transmission / 100);

  double operator [](GlassKey k) => switch (k) {
        GlassKey.blur => blur,
        GlassKey.saturation => saturation,
        GlassKey.transmission => transmission,
        GlassKey.radius => radius,
        GlassKey.rim => rim,
        GlassKey.hairline => hairline,
        GlassKey.refraction => refraction,
      };

  GlassParams withValue(GlassKey k, double v) {
    final c = kGlassRanges[k]!.clampSnap(v);
    return GlassParams(
      blur: k == GlassKey.blur ? c : blur,
      saturation: k == GlassKey.saturation ? c : saturation,
      transmission: k == GlassKey.transmission ? c : transmission,
      radius: k == GlassKey.radius ? c : radius,
      rim: k == GlassKey.rim ? c : rim,
      hairline: k == GlassKey.hairline ? c : hairline,
      refraction: k == GlassKey.refraction ? c : refraction,
    );
  }

  Map<String, double> toJson() => {for (final k in GlassKey.values) k.name: this[k]};

  /// 任意（残缺 / 被篡改的）存档 → 合法完整参数。
  static GlassParams fromJson(Object? json) {
    var p = defaults;
    if (json is! Map) return p;
    for (final k in GlassKey.values) {
      final v = json[k.name];
      if (v is num) p = p.withValue(k, v.toDouble());
    }
    return p;
  }

  @override
  bool operator ==(Object other) =>
      other is GlassParams && GlassKey.values.every((k) => this[k] == other[k]);

  @override
  int get hashCode => Object.hashAll(GlassKey.values.map((k) => this[k]));

  @override
  String toString() => 'GlassParams(${toJson()})';
}

/// 饱和度颜色矩阵（与 CSS saturate() 相同的系数，s = 1 为原样）。
List<double> saturationMatrix(double s) {
  const lr = 0.2126, lg = 0.7152, lb = 0.0722;
  final a = (1 - s);
  return <double>[
    lr * a + s, lg * a, lb * a, 0, 0, //
    lr * a, lg * a + s, lb * a, 0, 0, //
    lr * a, lg * a, lb * a + s, 0, 0, //
    0, 0, 0, 1, 0,
  ];
}

/// 边光方向衰减（§3）：d 为「边的外法线」与「光源方向」的夹角（度，0–180）。
/// 返回 0–1 的相对亮度：峰值 1，±34° ≈ 0.52，±78° ≈ 0.06，背光 ≈ 0.04（峰值的约 4%）。
double rimFalloff(double dDeg) {
  final d = dDeg.abs() % 360;
  final dd = d > 180 ? 360 - d : d;
  const floor = 0.04, sigma = 40.6;
  return floor + (1 - floor) * math.exp(-math.pow(dd / sigma, 2).toDouble());
}

/// 峰值透明度（§3：0.95）。
const double kRimPeak = 0.95;

/// 两个角度（度，0=上、顺时针）的最小夹角 0–180。
double angleDiff(double a, double b) {
  final d = ((a - b) % 360 + 360) % 360;
  return d > 180 ? 360 - d : d;
}
