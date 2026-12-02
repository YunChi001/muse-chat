/// 媒体：相册网格（图片 / 视频）、语音气泡（波形 + 播放）、文件气泡、全屏查看；导入与录音。
library;

import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:file_selector/file_selector.dart';
import 'package:image_picker/image_picker.dart';
import 'package:just_audio/just_audio.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:video_player/video_player.dart';

import '../data/chat_store.dart';
import '../data/models.dart';
import '../glass/glass.dart';
import 'common.dart';

String fmtSize(int b) {
  if (b < 1024) return '${b}B';
  if (b < 1024 * 1024) return '${(b / 1024).toStringAsFixed(0)}KB';
  return '${(b / 1024 / 1024).toStringAsFixed(1)}MB';
}

/// 把选中的文件复制进 App 私有目录 media/。
Future<Attachment> ingest(String srcPath, String name, AttachmentKind kind, {String? mime}) async {
  final dir = Directory('${(await getApplicationDocumentsDirectory()).path}/media');
  await dir.create(recursive: true);
  final id = newId('a');
  final ext = name.contains('.') ? name.substring(name.lastIndexOf('.')) : '';
  final dst = '${dir.path}/$id$ext';
  final f = await File(srcPath).copy(dst);
  int? w, h;
  if (kind == AttachmentKind.image) {
    try {
      final img = await decodeImageFromList(await f.readAsBytes());
      w = img.width;
      h = img.height;
      img.dispose();
    } catch (_) {}
  }
  return Attachment(id: id, kind: kind, name: name, mime: mime ?? _mimeOf(name, kind), size: await f.length(), path: dst, width: w, height: h);
}

String _mimeOf(String name, AttachmentKind k) {
  final e = name.toLowerCase().split('.').last;
  return switch (e) {
    'jpg' || 'jpeg' => 'image/jpeg',
    'png' => 'image/png',
    'webp' => 'image/webp',
    'gif' => 'image/gif',
    'mp4' => 'video/mp4',
    'mov' => 'video/quicktime',
    'm4a' => 'audio/mp4',
    'mp3' => 'audio/mpeg',
    'pdf' => 'application/pdf',
    _ => k == AttachmentKind.image ? 'image/*' : 'application/octet-stream',
  };
}

Future<List<Attachment>> pickPhotos() async {
  final xs = await ImagePicker().pickMultipleMedia(imageQuality: 90, maxWidth: 2560);
  final out = <Attachment>[];
  for (final x in xs) {
    final isVideo = RegExp(r'\.(mp4|mov|3gp|webm|mkv)$', caseSensitive: false).hasMatch(x.name);
    out.add(await ingest(x.path, x.name, isVideo ? AttachmentKind.video : AttachmentKind.image));
  }
  return out;
}

Future<Attachment?> pickCamera() async {
  final x = await ImagePicker().pickImage(source: ImageSource.camera, imageQuality: 88, maxWidth: 2560);
  return x == null ? null : ingest(x.path, x.name, AttachmentKind.image);
}

Future<Attachment?> pickAnyFile() async {
  final f = await openFile();
  if (f == null) return null;
  if (await f.length() > 200 * 1024 * 1024) throw Exception('文件超过 200MB');
  return ingest(f.path, f.name, AttachmentKind.file);
}

/// 按住说话录音。
class VoiceRecorder {
  AudioRecorder? _r;
  AudioRecorder get _rec => _r ??= AudioRecorder();
  final List<double> _levels = [];
  StreamSubscription<Amplitude>? _amp;
  DateTime? _start;
  String? _path;

  Future<bool> start() async {
    if (!await _rec.hasPermission()) return false;
    final dir = Directory('${(await getApplicationDocumentsDirectory()).path}/media');
    await dir.create(recursive: true);
    _path = '${dir.path}/${newId('v')}.m4a';
    _levels.clear();
    await _rec.start(const RecordConfig(encoder: AudioEncoder.aacLc, bitRate: 64000, sampleRate: 44100), path: _path!);
    _start = DateTime.now();
    _amp = _rec.onAmplitudeChanged(const Duration(milliseconds: 80)).listen((a) {
      _levels.add(((a.current + 50) / 50).clamp(0.05, 1.0));
    });
    return true;
  }

  Future<Attachment?> stop({bool cancel = false}) async {
    await _amp?.cancel();
    final p = await _rec.stop();
    final secs = _start == null ? 0.0 : DateTime.now().difference(_start!).inMilliseconds / 1000;
    if (cancel || p == null || secs < 0.8) {
      if (p != null) unawaited(File(p).delete().catchError((_) => File(p)));
      return null;
    }
    final wave = _resample(_levels, 48);
    final f = File(p);
    final d = DateTime.fromMillisecondsSinceEpoch(nowMs());
    return Attachment(
      id: newId('a'),
      kind: AttachmentKind.audio,
      name: '语音-${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}:${d.second.toString().padLeft(2, '0')}.m4a',
      mime: 'audio/mp4',
      size: await f.length(),
      path: p,
      duration: secs,
      waveform: wave,
    );
  }

  static List<double> _resample(List<double> src, int n) {
    if (src.isEmpty) return List.filled(n, 0.2);
    return List.generate(n, (i) => src[(i * src.length / n).floor().clamp(0, src.length - 1)]);
  }

  void dispose() {
    _amp?.cancel();
    _r?.dispose();
  }
}

/* ───────────── 气泡 ───────────── */

class MediaGrid extends StatelessWidget {
  const MediaGrid({super.key, required this.message, required this.maxWidth});
  final Message message;
  final double maxWidth;

  @override
  Widget build(BuildContext context) {
    final items = message.attachments;
    if (items.isEmpty) return const SizedBox();
    final dpr = MediaQuery.devicePixelRatioOf(context);
    final w = math.min(maxWidth, 260.0);
    Widget tile(Attachment a, double size, {double? h}) => Pressable(
          scale: 0.97,
          onTap: () => push(context, MediaViewer(items: items, initial: items.indexOf(a))),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(14),
            child: SizedBox(
              width: size,
              height: h ?? size,
              child: Stack(fit: StackFit.expand, children: [
                if (a.kind == AttachmentKind.image)
                  _img(a, (size * dpr).round())
                else
                  const ColoredBox(color: Color(0x55201A30)),
                if (a.kind == AttachmentKind.video)
                  const Center(child: GlassRoundButtonStatic(icon: Icons.play_arrow_rounded)),
              ]),
            ),
          ),
        );
    Widget grid;
    if (items.length == 1) {
      final a = items.first;
      final ratio = (a.width != null && a.height != null && a.height! > 0) ? a.width! / a.height! : 0.8;
      final h = (w / ratio).clamp(120.0, 340.0);
      grid = tile(a, w, h: h);
    } else {
      final cols = items.length == 2 || items.length == 4 ? 2 : 3;
      final s = (w - (cols - 1) * 4) / cols;
      grid = SizedBox(width: w, child: Wrap(spacing: 4, runSpacing: 4, children: [for (final a in items) tile(a, s)]));
    }
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: GlassPanel(shape: const GlassShape.rrect(18), padding: const EdgeInsets.all(4), child: grid),
    );
  }

  Widget _img(Attachment a, int cacheW) {
    if (a.path != null) {
      return Image.file(File(a.path!), fit: BoxFit.cover, cacheWidth: cacheW, gaplessPlayback: true, errorBuilder: (_, __, ___) => _missing());
    }
    if (a.url != null) return Image.network(a.url!, fit: BoxFit.cover, cacheWidth: cacheW, errorBuilder: (_, __, ___) => _missing());
    return _missing();
  }

  Widget _missing() => const Center(child: Text('文件不可用', style: TextStyle(fontSize: 12, color: Color(0x99FFFFFF))));
}

/// 不可点的圆形玻璃钮（视频角标）。
class GlassRoundButtonStatic extends StatelessWidget {
  const GlassRoundButtonStatic({super.key, required this.icon});
  final IconData icon;
  @override
  Widget build(BuildContext context) => GlassPanel(
        shape: const GlassShape.circle(),
        width: 44,
        height: 44,
        grouped: false,
        refract: false,
        // 播放三角走具名常量视觉修正（kPlayTriangleShiftFactor），其余图标结构居中。
        child: Center(
          child: icon == Icons.play_arrow_rounded
              ? Transform.translate(offset: const Offset(44 * kPlayTriangleShiftFactor, 0), child: Icon(icon, color: const Color(0xFFFFFFFF), size: 26))
              : Icon(icon, color: const Color(0xFFFFFFFF), size: 26),
        ),
      );
}

final AudioPlayer _voicePlayer = AudioPlayer();
final ValueNotifier<String?> _voicePlaying = ValueNotifier(null);

class VoiceBubbleBody extends StatelessWidget {
  const VoiceBubbleBody({super.key, required this.message});
  final Message message;

  Future<void> _toggle() async {
    final a = message.attachments.firstOrNull;
    if (a == null) return;
    if (_voicePlaying.value == a.id) {
      await _voicePlayer.stop();
      _voicePlaying.value = null;
      return;
    }
    try {
      _voicePlaying.value = a.id;
      if (a.path != null) {
        await _voicePlayer.setFilePath(a.path!);
      } else if (a.url != null) {
        await _voicePlayer.setUrl(a.url!);
      }
      await _voicePlayer.play();
    } catch (_) {}
    if (_voicePlaying.value == a.id) _voicePlaying.value = null;
  }

  @override
  Widget build(BuildContext context) {
    final a = message.attachments.firstOrNull;
    final secs = (a?.duration ?? 0).round();
    final wave = a?.waveform ?? List.filled(24, 0.3);
    final bars = (12 + secs * 1.5).clamp(12, 36).toInt();
    return GestureDetector(
      onTap: _toggle,
      child: ValueListenableBuilder<String?>(
        valueListenable: _voicePlaying,
        builder: (context, playing, _) {
          final on = playing == a?.id;
          return Row(mainAxisSize: MainAxisSize.min, children: [
            Icon(on ? Icons.stop_rounded : Icons.play_arrow_rounded, size: 22, color: glassFg(context)),
            const SizedBox(width: 6),
            for (var i = 0; i < bars; i++)
              Container(
                width: 2.6,
                height: 4 + 18 * wave[(i * wave.length / bars).floor().clamp(0, wave.length - 1)],
                margin: const EdgeInsets.symmetric(horizontal: 1),
                decoration: BoxDecoration(color: glassFg(context, opacity: on ? 0.9 : 0.55), borderRadius: BorderRadius.circular(2)),
              ),
            const SizedBox(width: 8),
            Text('$secs″', style: glassText(context, size: 14, opacity: 0.75)),
          ]);
        },
      ),
    );
  }
}

class FileBubbleBody extends StatelessWidget {
  const FileBubbleBody({super.key, required this.message});
  final Message message;
  @override
  Widget build(BuildContext context) {
    final a = message.attachments.firstOrNull;
    return GestureDetector(
      onTap: () => toast(context, a?.path != null ? '已保存在 App 内' : (a?.url ?? '文件不可用')),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(Icons.insert_drive_file_rounded, size: 30, color: glassFg(context, opacity: 0.8)),
        const SizedBox(width: 10),
        Flexible(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Text(a?.name ?? '文件', maxLines: 2, overflow: TextOverflow.ellipsis, style: glassText(context, size: 15, weight: FontWeight.w600)),
            Text(a == null ? '' : fmtSize(a.size), style: glassText(context, size: 12, opacity: 0.6)),
          ]),
        ),
      ]),
    );
  }
}

/* ───────────── 全屏查看 ───────────── */

class MediaViewer extends StatefulWidget {
  const MediaViewer({super.key, required this.items, required this.initial});
  final List<Attachment> items;
  final int initial;
  @override
  State<MediaViewer> createState() => _MediaViewerState();
}

class _MediaViewerState extends State<MediaViewer> {
  late final PageController _pc = PageController(initialPage: widget.initial);

  @override
  void dispose() {
    _pc.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: const Color(0xFF000000),
      child: Stack(children: [
        PageView.builder(
          controller: _pc,
          itemCount: widget.items.length,
          itemBuilder: (_, i) {
            final a = widget.items[i];
            if (a.kind == AttachmentKind.video) return _VideoView(a: a);
            final img = a.path != null ? Image.file(File(a.path!), fit: BoxFit.contain) : Image.network(a.url ?? '', fit: BoxFit.contain);
            return InteractiveViewer(maxScale: 5, child: Center(child: img));
          },
        ),
        Positioned(
          left: 14,
          top: MediaQuery.paddingOf(context).top + 8,
          child: GlassRoundButton(icon: Icons.close_rounded, tooltip: '关闭', onTap: () => Navigator.of(context).pop()),
        ),
      ]),
    );
  }
}

class _VideoView extends StatefulWidget {
  const _VideoView({required this.a});
  final Attachment a;
  @override
  State<_VideoView> createState() => _VideoViewState();
}

class _VideoViewState extends State<_VideoView> {
  VideoPlayerController? _c;

  @override
  void initState() {
    super.initState();
    final a = widget.a;
    _c = a.path != null ? VideoPlayerController.file(File(a.path!)) : VideoPlayerController.networkUrl(Uri.parse(a.url ?? ''));
    _c!.initialize().then((_) {
      if (mounted) {
        setState(() {});
        _c!.play();
      }
    });
  }

  @override
  void dispose() {
    _c?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = _c;
    if (c == null || !c.value.isInitialized) return const Center(child: CircularProgressIndicator());
    return GestureDetector(
      onTap: () => setState(() => c.value.isPlaying ? c.pause() : c.play()),
      child: Center(child: AspectRatio(aspectRatio: c.value.aspectRatio, child: VideoPlayer(c))),
    );
  }
}
