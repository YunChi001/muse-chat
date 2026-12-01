import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/glass/glass_params.dart';

void main() {
  test('§6 ranges and defaults', () {
    const p = GlassParams.defaults;
    expect(p.hairline, 0.5);
    expect(p.refraction, 40);
    expect(p.refractPx, closeTo(12, 1e-9));
    expect(kGlassRanges[GlassKey.blur]!.max, 80);
    expect(kGlassRanges[GlassKey.saturation]!.max, 300);
    expect(kGlassRanges[GlassKey.radius]!.max, 60);
    expect(kGlassRanges[GlassKey.hairline]!.step, 0.25);
    expect(kGlassRanges[GlassKey.hairline]!.max, 3);
  });

  test('rim factor = slider/100 × 1.2', () {
    expect(const GlassParams(rim: 100).rimK, closeTo(1.2, 1e-9));
    expect(const GlassParams(rim: 50).rimK, closeTo(0.6, 1e-9));
  });

  test('clamp + snap + fromJson tolerates garbage', () {
    final p = GlassParams.fromJson({'blur': 999, 'hairline': 1.13, 'rim': 'x', 'radius': -5});
    expect(p.blur, 80);
    expect(p.hairline, 1.25);
    expect(p.rim, GlassParams.defaults.rim);
    expect(p.radius, 0);
    expect(GlassParams.fromJson(null), GlassParams.defaults);
    expect(GlassParams.fromJson(p.toJson()), p);
  });

  test('refraction band stays within 6–22px, displacement ≤ 30px', () {
    for (var r = 0.0; r <= 100; r += 10) {
      final p = GlassParams(refraction: r);
      expect(p.refractBand, inInclusiveRange(6, 22));
      expect(p.refractPx, inInclusiveRange(0, 30));
    }
  });

  test('§3 directional falloff: peak, ±34° > half, ±78° a trace, back ≈ 4%', () {
    expect(rimFalloff(0), closeTo(1, 1e-9));
    expect(rimFalloff(34), greaterThan(0.5));
    expect(rimFalloff(34), lessThan(0.56));
    expect(rimFalloff(-34), rimFalloff(34));
    expect(rimFalloff(78), inInclusiveRange(0.05, 0.08));
    expect(rimFalloff(180), closeTo(0.04, 0.005));
    // 单调
    for (var d = 0; d < 180; d++) {
      expect(rimFalloff(d + 1.0), lessThanOrEqualTo(rimFalloff(d.toDouble())));
    }
  });

  test('angleDiff', () {
    expect(angleDiff(350, 10), 20);
    expect(angleDiff(90, 270), 180);
    expect(angleDiff(0, 0), 0);
  });
}
