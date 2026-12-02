/// 头像裁剪（移植自旧版 components/AvatarCrop.tsx）：双指缩放 / 拖动，圆形取景框，
/// 输出 512×512 PNG。图片只在进入页面时解码一次（限 2048px 宽），手势只改变换矩阵。
library;

import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';

import '../data/chat_store.dart';
import '../glass/glass.dart';
import 'common.dart';

/// 取景几何：图片以 [scale]（屏幕 px / 图像 px）、左上角 [offset] 显示时，
/// 圆形取景框（圆心 [center]、半径 [radius]）覆盖的图像区域。纯函数，便于测试。
Rect cropSourceRect({required Offset offset, required double scale, required Offset center, required double radius}) =>
    Rect.fromLTWH((center.dx - radius - offset.dx) / scale, (center.dy - radius - offset.dy) / scale, 2 * radius / scale, 2 * radius / scale);

/// 把 [image] 的 [src] 区域渲染成 [out]×[out] 的 PNG 字节。
Future<List<int>> renderCrop(ui.Image image, Rect src, {int out = 512}) async {
  final rec = ui.PictureRecorder();
  final c = Canvas(rec);
  c.drawImageRect(image, src, Rect.fromLTWH(0, 0, out.toDouble(), out.toDouble()), Paint()..filterQuality = FilterQuality.high);
  final pic = rec.endRecording();
  final img = await pic.toImage(out, out);
  pic.dispose();
  final data = await img.toByteData(format: ui.ImageByteFormat.png);
  img.dispose();
  return data!.buffer.asUint8List();
}

class AvatarCropPage extends StatefulWidget {
  const AvatarCropPage({super.key, required this.path});
  final String path;
  @override
  State<AvatarCropPage> createState() => _AvatarCropPageState();
}

class _AvatarCropPageState extends State<AvatarCropPage> {
  ui.Image? _img;
  double _scale = 1, _minScale = 1;
  Offset _offset = Offset.zero;
  double _startScale = 1;
  Offset _startFocal = Offset.zero, _startOffset = Offset.zero;
  Size _view = Size.zero;
  bool _saving = false;
  bool _fitted = false;

  double get _radius => math.min(_view.width, _view.height) * 0.4;
  Offset get _center => _view.center(Offset.zero);

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final bytes = await File(widget.path).readAsBytes();
      final codec = await ui.instantiateImageCodec(bytes);
      var frame = await codec.getNextFrame();
      var img = frame.image;
      if (img.width > 2048) {
        final c2 = await ui.instantiateImageCodec(bytes, targetWidth: 2048);
        frame = await c2.getNextFrame();
        img.dispose();
        img = frame.image;
      }
      if (mounted) setState(() => _img = img);
    } catch (_) {
      if (mounted) {
        toast(context, '图片读不出来');
        Navigator.of(context).pop();
      }
    }
  }

  @override
  void dispose() {
    _img?.dispose();
    super.dispose();
  }

  void _fit() {
    final img = _img;
    if (img == null || _view.isEmpty) return;
    // 最小缩放：图片短边刚好盖满取景圆
    _minScale = 2 * _radius / math.min(img.width, img.height);
    _scale = _minScale;
    _offset = _center - Offset(img.width * _scale / 2, img.height * _scale / 2);
  }

  void _clamp() {
    final img = _img!;
    _scale = _scale.clamp(_minScale, _minScale * 8);
    final w = img.width * _scale, h = img.height * _scale;
    final l = _center.dx - _radius, t = _center.dy - _radius, r = _center.dx + _radius, b = _center.dy + _radius;
    _offset = Offset(_offset.dx.clamp(r - w, l), _offset.dy.clamp(b - h, t));
  }

  Future<void> _done() async {
    final img = _img;
    if (img == null || _saving) return;
    setState(() => _saving = true);
    try {
      final src = cropSourceRect(offset: _offset, scale: _scale, center: _center, radius: _radius);
      final png = await renderCrop(img, src);
      final dir = Directory('${(await getApplicationDocumentsDirectory()).path}/avatars');
      await dir.create(recursive: true);
      final dst = '${dir.path}/${newId('av')}.png';
      await File(dst).writeAsBytes(png);
      if (mounted) Navigator.of(context).pop(dst);
    } catch (e) {
      if (mounted) {
        toast(context, '裁剪失败：$e');
        setState(() => _saving = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final img = _img;
    return GlassPage(
      child: LayoutBuilder(
        builder: (context, cons) {
          final size = cons.biggest;
          if (size != _view) {
            _view = size;
            _fitted = false;
          }
          if (img != null && !_fitted) {
            _fit();
            _fitted = true;
          }
          return Stack(
            children: [
              Positioned.fill(
                child: ColoredBox(
                  color: const Color(0xB3000000),
                  child: img == null
                      ? const SizedBox()
                      : GestureDetector(
                          onScaleStart: (d) {
                            _startScale = _scale;
                            _startFocal = d.localFocalPoint;
                            _startOffset = _offset;
                          },
                          onScaleUpdate: (d) => setState(() {
                            final s = (_startScale * d.scale).clamp(_minScale, _minScale * 8);
                            // 以手指焦点为中心缩放
                            final k = s / _startScale;
                            _scale = s;
                            _offset = d.localFocalPoint - (_startFocal - _startOffset) * k;
                            _clamp();
                          }),
                          child: CustomPaint(
                            size: Size.infinite,
                            painter: _CropPainter(img, _offset, _scale, _center, _radius),
                          ),
                        ),
                ),
              ),
              Positioned(left: 0, right: 0, top: 0, child: GlassTopBar(title: '裁剪头像')),
              Positioned(
                left: 24,
                right: 24,
                bottom: MediaQuery.paddingOf(context).bottom + 24,
                child: Row(
                  children: [
                    Expanded(child: GlassPillButton(label: '取消', expand: true, height: 46, onTap: () => Navigator.of(context).pop())),
                    const SizedBox(width: 12),
                    Expanded(
                      child: GlassPillButton(label: _saving ? '保存中…' : '完成', accent: true, expand: true, height: 46, onTap: _saving ? null : _done),
                    ),
                  ],
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _CropPainter extends CustomPainter {
  _CropPainter(this.img, this.offset, this.scale, this.center, this.radius);
  final ui.Image img;
  final Offset offset;
  final double scale;
  final Offset center;
  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    final dst = offset & Size(img.width * scale, img.height * scale);
    canvas.drawImageRect(img, Offset.zero & Size(img.width.toDouble(), img.height.toDouble()), dst, Paint()..filterQuality = FilterQuality.medium);
    // 圆外压暗（even-odd 挖洞），不用 saveLayer
    final mask = Path()
      ..fillType = PathFillType.evenOdd
      ..addRect(Offset.zero & size)
      ..addOval(Rect.fromCircle(center: center, radius: radius));
    canvas.drawPath(mask, Paint()..color = const Color(0x99000000));
    canvas.drawCircle(center, radius, Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2
      ..color = const Color(0xCCFFFFFF));
  }

  @override
  bool shouldRepaint(_CropPainter o) => o.img != img || o.offset != offset || o.scale != scale || o.center != center || o.radius != radius;
}
