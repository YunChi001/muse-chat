import 'dart:typed_data';
import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/glass/light_field.dart';

/// 160×320 合成壁纸：左上角亮、右下角暗的径向渐变。
Uint8List sideLit(int w, int h) {
  final px = Uint8List(w * h * 4);
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      final dx = x / w, dy = y / h;
      final d = (dx * dx + dy * dy * 0.6);
      final v = (255 * (1 - (d * 1.6).clamp(0, 1))).round().clamp(10, 255);
      final i = (y * w + x) * 4;
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
      px[i + 3] = 255;
    }
  }
  return px;
}

void main() {
  const w = 160, h = 320;
  final field = LightField.fromRgba(sideLit(w, h), w, h);

  test('centroid sits toward the bright corner', () {
    expect(field.isFallback, isFalse);
    expect(field.light.dx, lessThan(0.35));
    expect(field.light.dy, lessThan(0.35));
    expect(field.p92, greaterThan(field.p8));
  });

  test('angle = atan2(dx, -dy): card at bottom-right points up-left', () {
    final a = field.angleAt(const Offset(0.8, 0.8), const Size(400, 800));
    expect(a, inInclusiveRange(270, 360));
  });

  test('local factor range 0.30–1.85 and ≈5× bright/dark contrast', () {
    final bright = field.localFactor(const Rect.fromLTWH(0, 0, 0.2, 0.1));
    final dark = field.localFactor(const Rect.fromLTWH(0.8, 0.88, 0.2, 0.1));
    expect(bright, lessThanOrEqualTo(kLocalMax));
    expect(dark, greaterThanOrEqualTo(kLocalMin));
    expect(bright / dark, greaterThan(4.5));
  });

  test('local factor varies continuously as a card slides (no jumps)', () {
    double? prev;
    var maxStep = 0.0;
    for (var i = 0; i <= 200; i++) {
      final t = i / 200 * 0.88;
      final f = field.localFactor(Rect.fromLTWH(t, t, 0.12, 0.06));
      if (prev != null) maxStep = (f - prev).abs() > maxStep ? (f - prev).abs() : maxStep;
      prev = f;
    }
    expect(maxStep, lessThan(0.08));
  });

  test('meanLuma is O(1) summed-area lookup and matches brute force', () {
    const r = Rect.fromLTWH(0.25, 0.4, 0.3, 0.2);
    final px = sideLit(w, h);
    double s = 0;
    var n = 0;
    for (var y = (r.top * h).floor(); y < (r.bottom * h).ceil(); y++) {
      for (var x = (r.left * w).floor(); x < (r.right * w).ceil(); x++) {
        final i = (y * w + x) * 4;
        s += LightField.luma(px[i], px[i + 1], px[i + 2]);
        n++;
      }
    }
    expect(field.meanLuma(r), closeTo(s / n, 1e-9));
  });

  test('flat / missing image falls back to fixed top light', () {
    final flat = Uint8List(16 * 16 * 4)..fillRange(0, 16 * 16 * 4, 128);
    final f = LightField.fromRgba(flat, 16, 16);
    expect(f.angleAt(const Offset(0.5, 0.5), const Size(100, 100)), 0);
    expect(LightField.fromRgba(Uint8List(0), 0, 0).isFallback, isTrue);
    expect(LightField.fallback.localFactor(const Rect.fromLTWH(0, 0, 1, 1)), 1);
  });

  test('cover/center source rect', () {
    final r = coverSourceRect(const Size(720, 1607), const Size(1080, 1080));
    expect(r.width, 720);
    expect(r.height, closeTo(720, 1e-9));
    expect(r.top, closeTo((1607 - 720) / 2, 1e-9));
    expect(analysisSize(const Size(400, 800)), const Size(160, 320));
  });
}
