/// 一起听歌：just_audio 播放 + audio_service 系统媒体会话（通知栏 / 锁屏 / ColorOS 流体云）。
/// MainActivity 继承 AudioServiceActivity，清单里注册了 AudioService（foregroundServiceType=mediaPlayback）。
library;

import 'dart:convert';
import 'dart:io';

import 'package:audio_service/audio_service.dart';
import 'package:flutter/foundation.dart';
import 'package:just_audio/just_audio.dart';
import 'package:path_provider/path_provider.dart';

import '../data/db.dart';

class Track {
  Track({required this.id, required this.title, required this.artist, required this.path, this.liked = false, this.lrcPath});
  final String id;
  final String title;
  final String artist;
  final String path;
  bool liked;

  /// 本机 .lrc 歌词文件（可选）。
  String? lrcPath;

  Map<String, Object?> toJson() => {'id': id, 'title': title, 'artist': artist, 'path': path, 'liked': liked, 'lrc': lrcPath};
  static Track fromJson(Map j) => Track(
      id: '${j['id']}',
      title: '${j['title']}',
      artist: '${j['artist'] ?? ''}',
      path: '${j['path']}',
      liked: j['liked'] == true,
      lrcPath: j['lrc'] as String?);

  MediaItem toMediaItem() => MediaItem(id: id, title: title, artist: artist.isEmpty ? '星瞳 Muse' : artist, album: '一起听歌');
}

class MuseAudioHandler extends BaseAudioHandler with QueueHandler, SeekHandler {
  MuseAudioHandler() {
    player.playbackEventStream.map(_transform).pipe(playbackState);
    player.durationStream.listen((d) {
      final item = mediaItem.value;
      if (item != null && d != null) mediaItem.add(item.copyWith(duration: d));
    });
    player.processingStateStream.listen((s) {
      if (s == ProcessingState.completed) onCompleted?.call();
    });
  }

  final AudioPlayer player = AudioPlayer();
  VoidCallback? onCompleted;
  VoidCallback? onNext;
  VoidCallback? onPrev;

  Future<void> playTrack(Track t) async {
    mediaItem.add(t.toMediaItem());
    await player.setFilePath(t.path);
    await player.play();
  }

  @override
  Future<void> play() => player.play();
  @override
  Future<void> pause() => player.pause();
  @override
  Future<void> seek(Duration position) => player.seek(position);
  @override
  Future<void> stop() async {
    await player.stop();
    await super.stop();
  }

  @override
  Future<void> skipToNext() async => onNext?.call();
  @override
  Future<void> skipToPrevious() async => onPrev?.call();

  PlaybackState _transform(PlaybackEvent e) => PlaybackState(
        controls: [MediaControl.skipToPrevious, if (player.playing) MediaControl.pause else MediaControl.play, MediaControl.skipToNext],
        systemActions: const {MediaAction.seek, MediaAction.seekForward, MediaAction.seekBackward},
        androidCompactActionIndices: const [0, 1, 2],
        processingState: const {
          ProcessingState.idle: AudioProcessingState.idle,
          ProcessingState.loading: AudioProcessingState.loading,
          ProcessingState.buffering: AudioProcessingState.buffering,
          ProcessingState.ready: AudioProcessingState.ready,
          ProcessingState.completed: AudioProcessingState.completed,
        }[player.processingState]!,
        playing: player.playing,
        updatePosition: player.position,
        bufferedPosition: player.bufferedPosition,
        speed: player.speed,
        queueIndex: e.currentIndex,
      );
}

class MusicService extends ChangeNotifier {
  MusicService._(this.handler, this.db);
  final MuseAudioHandler handler;
  final AppDb db;
  final List<Track> tracks = [];
  int index = -1;

  Track? get current => index >= 0 && index < tracks.length ? tracks[index] : null;
  bool get playing => handler.player.playing;
  AudioPlayer get player => handler.player;

  static Future<MusicService?> init(AppDb db) async {
    try {
      final h = await AudioService.init(
        builder: MuseAudioHandler.new,
        config: const AudioServiceConfig(
          androidNotificationChannelId: 'com.yunchi.musechat.music',
          androidNotificationChannelName: '一起听歌',
          androidNotificationOngoing: true,
          androidStopForegroundOnPause: true,
        ),
      );
      final s = MusicService._(h, db);
      h.onCompleted = s.next;
      h.onNext = s.next;
      h.onPrev = s.prev;
      h.player.playingStream.listen((_) => s.notifyListeners());
      await s._load();
      return s;
    } catch (e) {
      debugPrint('audio_service init failed: $e');
      return null;
    }
  }

  Future<void> _load() async {
    final j = await db.getKv('tracks');
    if (j == null) return;
    try {
      tracks.addAll([for (final t in jsonDecode(j) as List) Track.fromJson(t as Map)]);
    } catch (_) {}
  }

  Future<void> _save() => db.setKv('tracks', jsonEncode([for (final t in tracks) t.toJson()]));

  /// 导入本地音频（复制进 App 私有目录）。
  Future<Track> importFile(String srcPath, String name) async {
    final dir = Directory('${(await getApplicationDocumentsDirectory()).path}/music');
    await dir.create(recursive: true);
    final id = DateTime.now().microsecondsSinceEpoch.toRadixString(36);
    final ext = name.contains('.') ? name.substring(name.lastIndexOf('.')) : '.mp3';
    final dst = '${dir.path}/$id$ext';
    await File(srcPath).copy(dst);
    var base = name.contains('.') ? name.substring(0, name.lastIndexOf('.')) : name;
    var artist = '';
    final dash = base.indexOf(' - ');
    if (dash > 0) {
      artist = base.substring(dash + 3).trim();
      base = base.substring(0, dash).trim();
    }
    final t = Track(id: id, title: base, artist: artist, path: dst);
    tracks.add(t);
    await _save();
    notifyListeners();
    return t;
  }

  /// 给某首歌挂上歌词（复制进应用目录）。
  Future<void> attachLyrics(Track t, String srcPath) async {
    final dir = Directory('${(await getApplicationDocumentsDirectory()).path}/music');
    await dir.create(recursive: true);
    final dst = '${dir.path}/${t.id}.lrc';
    await File(srcPath).copy(dst);
    t.lrcPath = dst;
    await _save();
    notifyListeners();
  }

  Future<void> remove(Track t) async {
    final i = tracks.indexOf(t);
    if (i == index) await handler.stop();
    tracks.remove(t);
    if (i < index) index--;
    if (i == index) index = -1;
    try {
      await File(t.path).delete();
    } catch (_) {}
    await _save();
    notifyListeners();
  }

  Future<void> playAt(int i) async {
    if (i < 0 || i >= tracks.length) return;
    index = i;
    notifyListeners();
    try {
      await handler.playTrack(tracks[i]);
    } catch (e) {
      debugPrint('play failed: $e');
    }
  }

  Future<void> toggle() async => playing ? handler.pause() : (current == null ? playAt(0) : handler.play());
  Future<void> next() async => tracks.isEmpty ? null : playAt((index + 1) % tracks.length);
  Future<void> prev() async => tracks.isEmpty ? null : playAt((index - 1 + tracks.length) % tracks.length);

  Future<void> toggleLike(Track t) async {
    t.liked = !t.liked;
    await _save();
    notifyListeners();
  }

  /// 给 AI 看的「正在一起听」描述。
  String? nowPlayingText() {
    final t = current;
    if (t == null || !playing) return null;
    final p = player.position;
    return '《${t.title}》${t.artist.isNotEmpty ? '- ${t.artist}' : ''}，播放到 ${p.inMinutes}:${(p.inSeconds % 60).toString().padLeft(2, '0')}';
  }
}
