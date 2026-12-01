/// 光源场（§4）：把壁纸按 cover/center 画进 160px 宽的分析图，得到
///   1. 全局光源位置 = 亮度加权质心（权重 (lum − p8)²，只认真正亮的地方）；
///   2. 每张卡身后区域的平均亮度 → 局部系数 0.30–1.85（8–92 分位归一化 + t^1.3）。
/// 用积分图（summed-area table）做 O(1) 区域均值，滚动时每帧查表也不费力。
library;

import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui';

import 'package:flutter/foundation.dart';

/// 分析画布宽度（§7：只在 160px 宽的小画布上采样）。
const int kAnalysisWidth = 160;

/// 局部系数范围（§4.2）。
const double kLocalMin = 0.30;
const double kLocalMax = 1.85;

@immutable
class LightField {
  const LightField._({
    required this.width,
    required this.height,
    required Float64List? sat,
    required this.p8,
    required this.p92,
    required this.light,
    required this.isFallback,
  }) : _sat = sat;

  /// 没有可采样图片时（跨域失败 / 解码失败 / 纯平背景）：固定顶部光、局部系数 1。
  static const LightField fallback = LightField._(
    width: 0,
    height: 0,
    sat: null,
    p8: 0,
    p92: 1,
    light: Offset(0.5, -0.6),
    isFallback: true,
  );

  final int width;
  final int height;

  /// (w+1)×(h+1) 积分图。
  final Float64List? _sat;
  final double p8;
  final double p92;

  /// 光源位置，归一化到视口（0–1；fallback 时在视口上方）。
  final Offset light;
  final bool isFallback;

  /// 感知亮度 0–1（Rec.709 系数）。
  static double luma(int r, int g, int b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

  /// 从 RGBA 像素构建（纯函数，可单测）。
  static LightField fromRgba(Uint8List rgba, int w, int h) {
    if (w <= 0 || h <= 0 || rgba.length < w * h * 4) return fallback;
    final n = w * h;
    final lum = Float64List(n);
    final hist = Int32List(256);
    for (var i = 0; i < n; i++) {
      final l = luma(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
      lum[i] = l;
      hist[(l * 255).round().clamp(0, 255)]++;
    }
    double pct(double q) {
      final target = q * n;
      var acc = 0;
      for (var b = 0; b < 256; b++) {
        acc += hist[b];
        if (acc >= target) return b / 255;
      }
      return 1;
    }

    final lo = pct(0.08), hi = pct(0.92);

    // 亮度加权质心
    double sw = 0, sx = 0, sy = 0;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        final e = lum[y * w + x] - lo;
        if (e <= 0) continue;
        final wgt = e * e;
        sw += wgt;
        sx += wgt * (x + 0.5);
        sy += wgt * (y + 0.5);
      }
    }

    // 积分图
    final sat = Float64List((w + 1) * (h + 1));
    for (var y = 0; y < h; y++) {
      double row = 0;
      for (var x = 0; x < w; x++) {
        row += lum[y * w + x];
        sat[(y + 1) * (w + 1) + x + 1] = sat[y * (w + 1) + x + 1] + row;
      }
    }

    final flat = (hi - lo) < 0.02 || sw < 1e-6;
    return LightField._(
      width: w,
      height: h,
      sat: sat,
      p8: lo,
      p92: flat ? lo + 0.02 : hi,
      light: flat ? fallback.light : Offset(sx / sw / w, sy / sw / h),
      isFallback: false,
    );
  }

  /// 归一化矩形（0–1）内的平均亮度，O(1)。
  double meanLuma(Rect r01) {
    final s = _sat;
    if (s == null) return 0.5;
    final x0 = (r01.left * width).floor().clamp(0, width - 1);
    final y0 = (r01.top * height).floor().clamp(0, height - 1);
    final x1 = (r01.right * width).ceil().clamp(x0 + 1, width);
    final y1 = (r01.bottom * height).ceil().clamp(y0 + 1, height);
    final W = width + 1;
    final sum = s[y1 * W + x1] - s[y0 * W + x1] - s[y1 * W + x0] + s[y0 * W + x0];
    return sum / ((x1 - x0) * (y1 - y0));
  }

  /// 局部明暗系数 0.30–1.85（§4.2）。fallback 时恒为 1。
  double localFactor(Rect r01) {
    if (isFallback) return 1.0;
    final t = ((meanLuma(r01) - p8) / (p92 - p8)).clamp(0.0, 1.0);
    return kLocalMin + (kLocalMax - kLocalMin) * math.pow(t, 1.3).toDouble();
  }

  /// 从卡片中心指向光源的角度（度；0 = 朝上、顺时针，atan2(dx, −dy)）。
  /// [center01] 为卡片中心的归一化坐标，[viewport] 用于把归一化差值还原成真实像素比例。
  double angleAt(Offset center01, Size viewport) {
    if (isFallback) return 0;
    final dx = (light.dx - center01.dx) * viewport.width;
    final dy = (light.dy - center01.dy) * viewport.height;
    if (dx.abs() < 1e-6 && dy.abs() < 1e-6) return 0;
    final deg = math.atan2(dx, -dy) * 180 / math.pi;
    return (deg + 360) % 360;
  }
}

/// 分析画布尺寸：160 × (160·vh/vw)。
Size analysisSize(Size viewport) {
  if (viewport.isEmpty) return const Size(kAnalysisWidth * 1.0, kAnalysisWidth * 2.0);
  final h = (kAnalysisWidth * viewport.height / viewport.width).round().clamp(1, 1024);
  return Size(kAnalysisWidth.toDouble(), h.toDouble());
}

/// cover / center：把 [src] 尺寸的图铺满 [dst] 所需的源矩形（与背景层显示方式一致）。
Rect coverSourceRect(Size src, Size dst) {
  final sAspect = src.width / src.height, dAspect = dst.width / dst.height;
  if (sAspect > dAspect) {
    final w = src.height * dAspect;
    return Rect.fromLTWH((src.width - w) / 2, 0, w, src.height);
  } else {
    final h = src.width / dAspect;
    return Rect.fromLTWH(0, (src.height - h) / 2, src.width, h);
  }
}
