/// 全局背景：内置照片 / 渐变 / 相册图片。
/// 背景层显示与光源分析共用同一个 [paintBackground]（cover / center），保证采样与所见一致（§4.1）。
library;

import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/painting.dart';
import 'package:flutter/services.dart';

import 'light_field.dart';

sealed class BackgroundSpec {
  const BackgroundSpec(this.id, this.name);
  final String id;
  final String name;

  /// 序列化成字符串存进设置。
  String encode();

  static BackgroundSpec decode(String? s) {
    if (s == null || s.isEmpty) return kBuiltinBackgrounds.first;
    for (final b in kBuiltinBackgrounds) {
      if (b.id == s) return b;
    }
    if (s.startsWith('file:')) return FileBackground(s.substring(5));
    return kBuiltinBackgrounds.first;
  }

  bool get isDark;
}

class AssetBackground extends BackgroundSpec {
  const AssetBackground(super.id, super.name, this.asset, {this.isDark = false});
  final String asset;
  @override
  final bool isDark;
  @override
  String encode() => id;
}

class FileBackground extends BackgroundSpec {
  FileBackground(this.path) : super('file:$path', '相册图片');
  final String path;
  @override
  bool get isDark => false;
  @override
  String encode() => id;
}

class GradientBackground extends BackgroundSpec {
  const GradientBackground(super.id, super.name, this.colors,
      {this.isDark = false, this.begin = Alignment.topLeft, this.end = Alignment.bottomRight});
  final List<Color> colors;
  final Alignment begin;
  final Alignment end;
  @override
  final bool isDark;
  @override
  String encode() => id;

  Gradient get gradient => LinearGradient(
        begin: begin,
        end: end,
        colors: colors,
      );
}

const List<BackgroundSpec> kBuiltinBackgrounds = [
  AssetBackground('sunset', '日落', 'assets/bg/sunset.webp'),
  AssetBackground('lavender', '薰衣草', 'assets/bg/lavender.webp'),
  AssetBackground('sea', '海', 'assets/bg/sea.webp'),
  AssetBackground('aurora', '极光', 'assets/bg/aurora.webp', isDark: true),
  AssetBackground('city', '城市', 'assets/bg/city.webp', isDark: true),
  AssetBackground('night', '夜', 'assets/bg/night.webp', isDark: true),
  AssetBackground('stars', '星空', 'assets/bg/stars.webp', isDark: true),
  AssetBackground('ocean', '大洋', 'assets/bg/ocean.webp'),
  AssetBackground('peach', '蜜桃', 'assets/bg/peach.webp'),
  AssetBackground('mint', '薄荷', 'assets/bg/mint.webp'),
  AssetBackground('clover', '三叶草', 'assets/bg/clover.webp'),
  AssetBackground('satin', '缎面', 'assets/bg/satin.webp'),
  AssetBackground('scrapbook', '手账', 'assets/bg/scrapbook.webp'),
  AssetBackground('vampire', '暗夜', 'assets/bg/vampire.webp', isDark: true),
  GradientBackground('g-dawn', '晨曦', [Color(0xFFFFE3C9), Color(0xFFF7B5C8), Color(0xFF9FB6F2)]),
  GradientBackground('g-dusk', '暮色', [Color(0xFF241B4B), Color(0xFF6A3E8C), Color(0xFFE88A6B)], isDark: true),
  // 旧版无照片的三套主题的场景（像素复古 / 纸笺 / 经典绿）
  GradientBackground('t-pixel', '像素夜', [Color(0xFF2B2340), Color(0xFF3A3058), Color(0xFF2B2340)], isDark: true, begin: Alignment.topCenter, end: Alignment.bottomCenter),
  GradientBackground('t-paper', '纸笺', [Color(0xFFFBF7EE), Color(0xFFF3EBDB), Color(0xFFEDE2CC)]),
  GradientBackground('t-classic', '浅灰', [Color(0xFFF2F2F2), Color(0xFFEDEDED), Color(0xFFE6E6E6)], begin: Alignment.topCenter, end: Alignment.bottomCenter),
];

/// 加载背景对应的位图（渐变返回 null）。
Future<ui.Image?> loadBackgroundImage(BackgroundSpec spec, {AssetBundle? bundle}) async {
  try {
    Uint8List bytes;
    switch (spec) {
      case AssetBackground(:final asset):
        final data = await (bundle ?? rootBundle).load(asset);
        bytes = data.buffer.asUint8List();
      case FileBackground(:final path):
        bytes = await File(path).readAsBytes();
      case GradientBackground():
        return null;
    }
    final codec = await ui.instantiateImageCodec(bytes);
    final frame = await codec.getNextFrame();
    return frame.image;
  } catch (_) {
    return null;
  }
}

/// 按 cover / center 把背景画进 [dst]。
void paintBackground(Canvas canvas, Rect dst, BackgroundSpec spec, ui.Image? image) {
  if (image != null) {
    final src = coverSourceRect(Size(image.width.toDouble(), image.height.toDouble()), dst.size);
    canvas.drawImageRect(image, src, dst, Paint()..filterQuality = FilterQuality.medium);
    return;
  }
  if (spec is GradientBackground) {
    canvas.drawRect(dst, Paint()..shader = spec.gradient.createShader(dst));
    return;
  }
  canvas.drawRect(dst, Paint()..color = const Color(0xFFEDE7F3));
}

/// 把背景画进 160px 宽的离屏画布并分析（§4.1）。失败时退回固定顶部光（§4.3）。
Future<LightField> analyzeBackground(BackgroundSpec spec, ui.Image? image, Size viewport) async {
  try {
    if (spec is! GradientBackground && image == null) return LightField.fallback;
    final size = analysisSize(viewport);
    final rec = ui.PictureRecorder();
    final canvas = Canvas(rec);
    paintBackground(canvas, Offset.zero & size, spec, image);
    final pic = rec.endRecording();
    final img = await pic.toImage(size.width.toInt(), size.height.toInt());
    final data = await img.toByteData(format: ui.ImageByteFormat.rawRgba);
    img.dispose();
    pic.dispose();
    if (data == null) return LightField.fallback;
    return LightField.fromRgba(data.buffer.asUint8List(), size.width.toInt(), size.height.toInt());
  } catch (_) {
    return LightField.fallback;
  }
}
