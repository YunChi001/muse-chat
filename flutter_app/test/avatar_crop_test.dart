// 头像裁剪几何 + 渲染。
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/ui/avatar_crop.dart';

void main() {
  test('crop source rect maps the on-screen circle back to image pixels', () {
    // 图片缩放 0.5 显示、左上角在 (10, 20)；取景圆心 (110, 120) 半径 50
    final r = cropSourceRect(offset: const Offset(10, 20), scale: 0.5, center: const Offset(110, 120), radius: 50);
    expect(r, const Rect.fromLTWH(100, 100, 200, 200));
  });

  testWidgets('renderCrop produces a square PNG', (tester) async {
    await tester.runAsync(() async {
      final rec = ui.PictureRecorder();
      Canvas(rec).drawRect(const Rect.fromLTWH(0, 0, 300, 200), Paint()..color = const Color(0xFFFF0000));
      final img = await rec.endRecording().toImage(300, 200);
      final png = await renderCrop(img, const Rect.fromLTWH(50, 0, 200, 200), out: 64);
      expect(png.sublist(1, 4), 'PNG'.codeUnits);
      final codec = await ui.instantiateImageCodec(Uint8List.fromList(png));
      final f = await codec.getNextFrame();
      expect(f.image.width, 64);
      expect(f.image.height, 64);
    });
  });
}
