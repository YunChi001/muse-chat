/// 应用内自更新：读取 flutter-preview 预发布里的 version.json，比较 versionCode，
/// 流式下载 APK（直连优先，失败再走国内镜像前缀），然后交给系统安装器。
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path_provider/path_provider.dart';

const kVersionJsonUrl = 'https://github.com/YunChi001/muse-chat/releases/download/flutter-preview/version.json';
const kApkUrl = 'https://github.com/YunChi001/muse-chat/releases/download/flutter-preview/MuseChat-flutter-preview.apk';

/// 国内无 VPN 时的 GitHub 加速前缀（直连失败后依次尝试）。
const kMirrorPrefixes = ['https://ghfast.top/', 'https://gh-proxy.com/'];

/// 自动检查的最小间隔。
const kAutoCheckInterval = Duration(hours: 6);

/// version.json 的内容。
@immutable
class UpdateInfo {
  const UpdateInfo({required this.versionCode, required this.versionName, this.commit = '', this.notes = '', this.apk = kApkUrl, this.size = 0});
  final int versionCode;
  final String versionName;
  final String commit;
  final String notes;
  final String apk;
  final int size;

  /// 解析 version.json；格式不对返回 null（不抛异常）。
  static UpdateInfo? tryParse(String body) {
    try {
      final j = jsonDecode(body);
      if (j is! Map) return null;
      final code = _int(j['versionCode']);
      if (code == null || code <= 0) return null;
      final apk = (j['apk'] ?? '').toString().trim();
      return UpdateInfo(
        versionCode: code,
        versionName: (j['versionName'] ?? '').toString().trim(),
        commit: (j['commit'] ?? '').toString().trim(),
        notes: (j['notes'] ?? '').toString().trim(),
        apk: apk.startsWith('http') ? apk : kApkUrl,
        size: _int(j['size']) ?? 0,
      );
    } catch (_) {
      return null;
    }
  }

  static int? _int(Object? v) => switch (v) {
        int i => i,
        num n => n.toInt(),
        String s => int.tryParse(s.trim()),
        _ => null,
      };

  /// 「2.0.0（build 20042 · a1b2c3d）」
  String get label => '${versionName.isEmpty ? '?' : versionName}（build $versionCode${commit.isEmpty ? '' : ' · $commit'}）';
}

/// 远端是否比本机新。buildNumber 解析不了时按 0 处理（总是提示）。
bool isNewer(UpdateInfo remote, String currentBuild) => remote.versionCode > (int.tryParse(currentBuild.trim()) ?? 0);

/// 直连 + 镜像的候选地址；只给 github.com 的地址加镜像前缀。
List<String> candidateUrls(String url) => [
      url,
      if (url.startsWith('https://github.com/') || url.startsWith('https://objects.githubusercontent.com/'))
        for (final p in kMirrorPrefixes) '$p$url',
    ];

String formatBytes(int b) {
  if (b <= 0) return '未知大小';
  if (b < 1024) return '$b B';
  if (b < 1024 * 1024) return '${(b / 1024).toStringAsFixed(0)} KB';
  return '${(b / 1024 / 1024).toStringAsFixed(1)} MB';
}

/// 6 小时节流：上次检查时间（毫秒）到现在是否已够间隔。
bool autoCheckDue(int lastCheckMs, DateTime now, {Duration interval = kAutoCheckInterval}) =>
    lastCheckMs <= 0 || now.millisecondsSinceEpoch - lastCheckMs >= interval.inMilliseconds || now.millisecondsSinceEpoch < lastCheckMs;

class UpdateException implements Exception {
  UpdateException(this.message);
  final String message;
  @override
  String toString() => message;
}

class DownloadCancelled implements Exception {
  @override
  String toString() => '已取消下载';
}

/// 本机版本（package_info_plus），读不到时给空串。
class AppVersion {
  const AppVersion(this.name, this.build);
  final String name;
  final String build;
  static Future<AppVersion> load() async {
    try {
      final p = await PackageInfo.fromPlatform();
      return AppVersion(p.version, p.buildNumber);
    } catch (_) {
      return const AppVersion('', '');
    }
  }

  String get label => name.isEmpty ? '未知版本' : '$name（build $build）';
}

class Updater {
  Updater._();

  static const _ch = MethodChannel('musechat/updater');

  /// 拉取 version.json：直连 4s 超时，失败依次试镜像（各 7s）。全部失败抛 [UpdateException]。
  static Future<UpdateInfo> fetchInfo({http.Client? client}) async {
    final c = client ?? http.Client();
    Object? last;
    try {
      var first = true;
      for (final u in candidateUrls(kVersionJsonUrl)) {
        try {
          final r = await c.get(Uri.parse(u), headers: const {'Accept': 'application/json, */*', 'Cache-Control': 'no-cache'})
              .timeout(Duration(seconds: first ? 4 : 7));
          first = false;
          if (r.statusCode != 200) {
            last = 'HTTP ${r.statusCode}';
            continue;
          }
          final info = UpdateInfo.tryParse(utf8.decode(r.bodyBytes, allowMalformed: true));
          if (info != null) return info;
          last = '版本信息格式不对';
        } catch (e) {
          first = false;
          last = e;
        }
      }
    } finally {
      if (client == null) c.close();
    }
    throw UpdateException('检查更新失败（${_short(last)}），请检查网络后重试');
  }

  static String _short(Object? e) {
    if (e is TimeoutException) return '连接超时';
    if (e is SocketException) return '网络不可用';
    if (e is HandshakeException) return '安全连接失败';
    final s = '$e';
    return s.length > 60 ? '${s.substring(0, 60)}…' : s;
  }

  /// 下载 APK 到应用缓存目录 updates/，带进度（received, total；total ≤ 0 表示未知）。
  /// [isCancelled] 返回 true 时中断并抛 [DownloadCancelled]。
  static Future<File> download(
    UpdateInfo info, {
    required void Function(int received, int total) onProgress,
    required bool Function() isCancelled,
    void Function(String source)? onSource,
  }) async {
    final dir = Directory('${(await getTemporaryDirectory()).path}/updates');
    await dir.create(recursive: true);
    // 清掉旧安装包
    await for (final f in dir.list()) {
      try {
        await f.delete();
      } catch (_) {}
    }
    final out = File('${dir.path}/MuseChat-${info.versionCode}.apk');
    Object? last;
    var first = true;
    for (final u in candidateUrls(info.apk)) {
      if (isCancelled()) throw DownloadCancelled();
      final client = http.Client();
      IOSink? sink;
      try {
        onSource?.call(first ? '直连' : Uri.parse(u).host);
        final resp = await client.send(http.Request('GET', Uri.parse(u))).timeout(Duration(seconds: first ? 8 : 12));
        first = false;
        if (resp.statusCode != 200) {
          last = 'HTTP ${resp.statusCode}';
          continue;
        }
        final total = (resp.contentLength ?? 0) > 0 ? resp.contentLength! : info.size;
        var got = 0;
        final w = out.openWrite();
        sink = w;
        var lastTick = 0;
        await for (final chunk in resp.stream.timeout(const Duration(seconds: 25))) {
          if (isCancelled()) throw DownloadCancelled();
          w.add(chunk);
          got += chunk.length;
          final now = DateTime.now().millisecondsSinceEpoch;
          if (now - lastTick > 80) {
            lastTick = now;
            onProgress(got, total);
          }
        }
        await w.flush();
        await w.close();
        sink = null;
        onProgress(got, total);
        if (got < 1024 * 1024 || (info.size > 0 && got != info.size)) {
          last = '安装包不完整（${formatBytes(got)}）';
          continue;
        }
        return out;
      } on DownloadCancelled {
        rethrow;
      } catch (e) {
        first = false;
        last = e;
      } finally {
        try {
          await sink?.close();
        } catch (_) {}
        client.close();
        if (isCancelled()) {
          try {
            await out.delete();
          } catch (_) {}
        }
      }
    }
    throw UpdateException('下载失败（${_short(last)}）');
  }

  /// Android 8+ 是否允许本应用「安装未知应用」。非 Android 返回 false。
  static Future<bool> canInstall() async {
    if (!Platform.isAndroid) return false;
    try {
      return await _ch.invokeMethod<bool>('canInstall') ?? false;
    } catch (_) {
      return false;
    }
  }

  /// 打开本应用的「安装未知应用」设置页。
  static Future<bool> openInstallSettings() async {
    try {
      return await _ch.invokeMethod<bool>('openInstallSettings') ?? false;
    } catch (_) {
      return false;
    }
  }

  /// 通过 FileProvider 调起系统安装器。
  static Future<void> install(File apk) async {
    if (!Platform.isAndroid) throw UpdateException('当前平台不支持应用内安装');
    try {
      await _ch.invokeMethod<bool>('install', {'path': apk.path});
    } on PlatformException catch (e) {
      throw UpdateException('无法打开安装器：${e.message ?? e.code}');
    } on MissingPluginException {
      throw UpdateException('无法打开安装器');
    }
  }

  /// 用系统浏览器打开（兜底下载）。
  static Future<bool> openInBrowser(String url) async {
    try {
      return await _ch.invokeMethod<bool>('openUrl', {'url': url}) ?? false;
    } catch (_) {
      return false;
    }
  }
}
