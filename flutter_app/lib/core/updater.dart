/// 应用内自更新：先读自家服务器上的 version.json（兜底 GitHub flutter-preview 预发布），
/// 比较 versionCode；能用 bsdiff 增量时只下小差分包、在本机合成新 APK 并校验
/// SHA-256，任何一步失败自动回退全量下载（全量也验 SHA-256）；最后交给系统安装器。
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path_provider/path_provider.dart';

import 'bspatch.dart';

/// 自家服务器（主源）：version.json / 全量 APK / 差分包都在这一个目录。
const kServerBaseUrl = 'http://39.107.40.172:8090/muse-releases/';
const kServerVersionJsonUrl = '${kServerBaseUrl}version.json';

/// GitHub 兜底源（服务器不可达时用）。
const kVersionJsonUrl = 'https://github.com/YunChi001/muse-chat/releases/download/flutter-preview/version.json';
const kApkUrl = 'https://github.com/YunChi001/muse-chat/releases/download/flutter-preview/MuseChat-flutter-preview.apk';

/// 国内无 VPN 时的 GitHub 加速前缀（直连失败后依次尝试）。
const kMirrorPrefixes = ['https://ghfast.top/', 'https://gh-proxy.com/'];

/// 自动检查的最小间隔。
const kAutoCheckInterval = Duration(hours: 6);

/// 把 version.json 里的地址字段解析成绝对 URL：
/// http(s) 原样用；裸文件名 / 相对路径 → 拼到自家服务器目录；其余（如 file://）→ [fallback]。
String resolveUpdateUrl(String raw, {required String fallback}) {
  final u = raw.trim();
  if (u.startsWith('http://') || u.startsWith('https://')) return u;
  if (u.isNotEmpty && !u.contains('://') && !u.startsWith('/')) return '$kServerBaseUrl$u';
  return fallback;
}

/// version.json 里的 bsdiff 增量信息（patch 块）。缺失 / 格式不对时为 null → 走全量。
@immutable
class UpdatePatch {
  const UpdatePatch({required this.fromVersionCode, required this.url, this.sha256 = '', this.size = 0});

  /// 差分基于哪个 versionCode 的全量包合成。
  final int fromVersionCode;

  /// 差分包地址（已解析为绝对 URL）。
  final String url;

  /// 差分包的 SHA-256（十六进制小写）；为空表示不校验。
  final String sha256;

  /// 差分包大小（字节）；0 表示未知。
  final int size;

  static UpdatePatch? tryParse(Object? v) {
    if (v is! Map) return null;
    final from = UpdateInfo._int(v['fromVersionCode']);
    final rawUrl = (v['url'] ?? '').toString().trim();
    if (from == null || from <= 0 || rawUrl.isEmpty) return null;
    final url = resolveUpdateUrl(rawUrl, fallback: '');
    if (url.isEmpty) return null;
    return UpdatePatch(
      fromVersionCode: from,
      url: url,
      sha256: (v['sha256'] ?? '').toString().trim().toLowerCase(),
      size: UpdateInfo._int(v['size']) ?? 0,
    );
  }
}

/// 增量是否适用：有 patch，且它正好是从本机当前 build 升上去的那一版。
bool patchApplies(UpdatePatch? patch, int currentBuild) =>
    patch != null && currentBuild > 0 && patch.fromVersionCode == currentBuild;

/// version.json 的内容。
@immutable
class UpdateInfo {
  const UpdateInfo(
      {required this.versionCode,
      required this.versionName,
      this.commit = '',
      this.notes = '',
      this.apk = kApkUrl,
      this.size = 0,
      this.apkSha256 = '',
      this.patch,
      this.patches = const []});
  final int versionCode;
  final String versionName;
  final String commit;
  final String notes;
  final String apk;

  /// 全量 APK 大小（version.json 的 apkSize；旧格式回落 size 字段）。
  final int size;

  /// 全量 APK 的 SHA-256（十六进制小写）；旧 version.json 没有时为空 → 不校验。
  final String apkSha256;

  /// bsdiff 增量信息；没有时为 null → 走全量。经 [forBuild] 特化后＝适用于本机的那一个。
  final UpdatePatch? patch;

  /// 多基线增量（CI 发布：从最近几个已发布 build 各出一个差分）。旧格式没有 → 空。
  final List<UpdatePatch> patches;

  /// 所有已知差分（patches ∪ patch，去重）。
  List<UpdatePatch> get allPatches => [
        ...patches,
        if (patch != null && !patches.any((p) => p.fromVersionCode == patch!.fromVersionCode)) patch!,
      ];

  /// 从 [currentBuild] 升级时能用的差分；没有返回 null。
  UpdatePatch? patchFor(int currentBuild) {
    for (final p in allPatches) {
      if (patchApplies(p, currentBuild)) return p;
    }
    return null;
  }

  /// 把 [patch] 换成适用于 [currentBuild] 的那一个（没有则为 null → 全量）。
  UpdateInfo forBuild(int currentBuild) => UpdateInfo(
        versionCode: versionCode,
        versionName: versionName,
        commit: commit,
        notes: notes,
        apk: apk,
        size: size,
        apkSha256: apkSha256,
        patch: patchFor(currentBuild),
        patches: patches,
      );

  /// 解析 version.json；格式不对返回 null（不抛异常）。新字段缺失时行为与旧版一致。
  static UpdateInfo? tryParse(String body) {
    try {
      final j = jsonDecode(body);
      if (j is! Map) return null;
      final code = _int(j['versionCode']);
      if (code == null || code <= 0) return null;
      final apkRaw = (j['apk'] ?? '').toString().trim();
      return UpdateInfo(
        versionCode: code,
        versionName: (j['versionName'] ?? '').toString().trim(),
        commit: (j['commit'] ?? '').toString().trim(),
        notes: (j['notes'] ?? '').toString().trim(),
        apk: resolveUpdateUrl(apkRaw, fallback: kApkUrl),
        size: _int(j['apkSize']) ?? _int(j['size']) ?? 0,
        apkSha256: (j['apkSha256'] ?? '').toString().trim().toLowerCase(),
        patch: UpdatePatch.tryParse(j['patch']),
        patches: [
          if (j['patches'] is List)
            for (final x in j['patches'] as List)
              if (UpdatePatch.tryParse(x) case final p?) p,
        ],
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

/// 两个源的 version.json 取哪份：versionCode 大者；相等时带本机可用差分者；再相等取 [server]。
UpdateInfo? pickBestInfo(UpdateInfo? server, UpdateInfo? github, int currentBuild) {
  if (server == null) return github;
  if (github == null) return server;
  if (github.versionCode != server.versionCode) {
    return github.versionCode > server.versionCode ? github : server;
  }
  final sp = server.patchFor(currentBuild) != null, gp = github.patchFor(currentBuild) != null;
  if (gp && !sp) return github;
  return server;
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

/// [Updater.prepare] 的产物：可直接交给安装器的 APK，以及这次实际下的是增量还是全量。
class PreparedUpdate {
  const PreparedUpdate({required this.file, required this.usedPatch, required this.downloadSize});
  final File file;

  /// true = 增量合成；false = 全量下载。
  final bool usedPatch;

  /// 实际下载量（增量 = 差分包大小，全量 = APK 大小）；未知时为 0。
  final int downloadSize;
}

class Updater {
  Updater._();

  static const _ch = MethodChannel('musechat/updater');

  /// 拉取 version.json：自家服务器与 GitHub（直连→镜像）**并行**查，取 versionCode 较大的那份；
  /// 一样大时优先带本机可用差分的那份，再优先自家服务器（国内快）。
  /// （旧逻辑是「服务器有就用服务器」：服务器只靠手动脚本发布，落后于 CI 时客户端会误判「已是最新」。）
  /// 给了 [currentBuild] 时返回的 info 已按本机 build 选好差分（[UpdateInfo.forBuild]）。
  /// 全部失败抛 [UpdateException]。
  static Future<UpdateInfo> fetchInfo({http.Client? client, int currentBuild = 0}) async {
    final c = client ?? http.Client();
    Object? last;
    Future<UpdateInfo?> one(String u, Duration timeout) async {
      try {
        final r = await c.get(Uri.parse(u), headers: const {'Accept': 'application/json, */*', 'Cache-Control': 'no-cache'})
            .timeout(timeout);
        if (r.statusCode != 200) {
          last = 'HTTP ${r.statusCode}';
          return null;
        }
        final info = UpdateInfo.tryParse(utf8.decode(r.bodyBytes, allowMalformed: true));
        if (info == null) last = '版本信息格式不对';
        return info;
      } catch (e) {
        last = e;
        return null;
      }
    }

    Future<UpdateInfo?> github() async {
      var first = true;
      for (final u in candidateUrls(kVersionJsonUrl)) {
        final i = await one(u, Duration(seconds: first ? 6 : 7));
        first = false;
        if (i != null) return i;
      }
      return null;
    }

    try {
      final results = await Future.wait([one(kServerVersionJsonUrl, const Duration(seconds: 5)), github()]);
      final best = pickBestInfo(results[0], results[1], currentBuild);
      if (best != null) return currentBuild > 0 ? best.forBuild(currentBuild) : best;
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

  /// 文件 SHA-256：放 Isolate 里算（47MB 在 UI 线程上算要好几百毫秒，会卡动画）。
  static Future<String> _sha256OfFile(File f) => _hashInIsolate(f.path);

  /// 把 [urls] 依次尝试下载到 [out]，带进度（received, total；total ≤ 0 表示未知）。
  /// 每个源下完都验大小：与 [expectedSize] 不符或小于 [minSize] 视为不完整，换下一个源。
  /// [isCancelled] 返回 true 时中断并抛 [DownloadCancelled]。全部失败抛 [UpdateException]。
  static Future<void> _fetchFile({
    required List<String> urls,
    required File out,
    required int expectedSize,
    required int minSize,
    required void Function(int received, int total) onProgress,
    required bool Function() isCancelled,
    void Function(String source)? onSource,
  }) async {
    Object? last;
    var first = true;
    for (final u in urls) {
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
        final total = (resp.contentLength ?? 0) > 0 ? resp.contentLength! : expectedSize;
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
        if (got < minSize || (expectedSize > 0 && got != expectedSize)) {
          last = '文件不完整（${formatBytes(got)}）';
          continue;
        }
        return;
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

  /// 下载全量 APK 到应用缓存目录 updates/（沿用旧行为：先清掉旧安装包）。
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
    await _fetchFile(
      urls: candidateUrls(info.apk),
      out: out,
      expectedSize: info.size,
      minSize: 1024 * 1024,
      onProgress: onProgress,
      isCancelled: isCancelled,
      onSource: onSource,
    );
    return out;
  }

  /// 准备好可安装的 APK：增量可用先走增量（下载差分 → Isolate 里 bspatch 合成 →
  /// 验大小与 SHA-256），任何一步失败自动回退全量下载（全量下完同样验 SHA-256，
  /// 有 apkSha256 时验不过直接报错、不给安装）。用户取消不回退、直接抛 [DownloadCancelled]。
  /// [onMode] 在开始下载前回调一次，告知这次下的是增量还是全量、多大。
  static Future<PreparedUpdate> prepare(
    UpdateInfo info, {
    required int currentBuild,
    required void Function(int received, int total) onProgress,
    required bool Function() isCancelled,
    void Function(String source)? onSource,
    void Function(bool isPatch, int downloadSize)? onMode,
  }) async {
    final patch = info.patch;
    if (patch != null && patchApplies(patch, currentBuild) && Platform.isAndroid) {
      try {
        return await _prepareViaPatch(info, patch,
            onProgress: onProgress, isCancelled: isCancelled, onSource: onSource, onMode: onMode);
      } on DownloadCancelled {
        rethrow;
      } catch (_) {
        // 增量任何一步失败 → 回退全量（下面）
      }
    }
    onMode?.call(false, info.size);
    final f = await download(info, onProgress: onProgress, isCancelled: isCancelled, onSource: onSource);
    if (info.apkSha256.isNotEmpty && await _sha256OfFile(f) != info.apkSha256) {
      throw UpdateException('安装包校验失败（SHA-256 不一致），已取消安装，请重试');
    }
    return PreparedUpdate(file: f, usedPatch: false, downloadSize: info.size);
  }

  static Future<PreparedUpdate> _prepareViaPatch(
    UpdateInfo info,
    UpdatePatch patch, {
    required void Function(int received, int total) onProgress,
    required bool Function() isCancelled,
    void Function(String source)? onSource,
    void Function(bool isPatch, int downloadSize)? onMode,
  }) async {
    final oldPath = await installedApkPath();
    if (oldPath == null || oldPath.isEmpty) throw UpdateException('读不到本机安装包路径');
    final oldFile = File(oldPath);
    if (!await oldFile.exists()) throw UpdateException('本机安装包不存在');

    onMode?.call(true, patch.size);
    final dir = Directory('${(await getTemporaryDirectory()).path}/updates');
    await dir.create(recursive: true);
    final patchFile = File('${dir.path}/patch-${info.versionCode}.bsdiff');
    await _fetchFile(
      urls: candidateUrls(patch.url),
      out: patchFile,
      expectedSize: patch.size,
      minSize: 0,
      onProgress: onProgress,
      isCancelled: isCancelled,
      onSource: onSource,
    );
    if (patch.sha256.isNotEmpty && await _sha256OfFile(patchFile) != patch.sha256) {
      throw UpdateException('增量包校验失败（SHA-256 不一致）');
    }
    if (isCancelled()) throw DownloadCancelled();

    // 读旧包 → bspatch → 验大小 / SHA-256 → 写新包，整段在后台 Isolate 里做：
    // 只传路径进去，47MB 的字节不经过 UI 线程、也不跨 Isolate 拷贝。
    final out = File('${dir.path}/MuseChat-${info.versionCode}.apk');
    final err = await _applyInIsolate(oldPath, patchFile.path, out.path, info.size, info.apkSha256);
    if (err != null) throw UpdateException(err);
    try {
      await patchFile.delete();
    } catch (_) {}
    return PreparedUpdate(file: out, usedPatch: true, downloadSize: patch.size);
  }

  /// 本机已装 APK 的路径（applicationInfo.sourceDir）。非 Android / 读不到返回 null。
  static Future<String?> installedApkPath() async {
    if (!Platform.isAndroid) return null;
    try {
      return await _ch.invokeMethod<String>('apkPath');
    } catch (_) {
      return null;
    }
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


/// 顶层函数包一层：闭包只捕获这几个基本类型参数，发往 Isolate 时不会连带
/// 捕获调用方的回调 / State。
Future<String?> _applyInIsolate(String oldPath, String patchPath, String outPath, int size, String sha) =>
    Isolate.run(() => applyPatchFiles(
          oldPath: oldPath,
          patchPath: patchPath,
          outPath: outPath,
          expectedSize: size,
          expectedSha256: sha,
        ));

Future<String> _hashInIsolate(String path) => Isolate.run(() => sha256OfFileSync(path));

/// 同步算文件 SHA-256（给 Isolate 用）。
String sha256OfFileSync(String path) {
  final raf = File(path).openSync();
  try {
    final out = _DigestSink();
    final input = sha256.startChunkedConversion(out);
    final buf = Uint8List(1 << 20);
    while (true) {
      final n = raf.readIntoSync(buf);
      if (n <= 0) break;
      input.add(Uint8List.sublistView(buf, 0, n));
    }
    input.close();
    return out.value.toString();
  } finally {
    raf.closeSync();
  }
}

class _DigestSink implements Sink<Digest> {
  late Digest value;
  @override
  void add(Digest data) => value = data;
  @override
  void close() {}
}

/// 在当前 Isolate 同步合成新包：旧包 + bsdiff 差分 → [outPath]，验大小与 SHA-256。
/// 成功返回 null，失败返回给用户看的原因（并删掉半成品）。供 Isolate.run 调用。
String? applyPatchFiles({
  required String oldPath,
  required String patchPath,
  required String outPath,
  int expectedSize = 0,
  String expectedSha256 = '',
}) {
  try {
    final newBytes = bspatch(File(oldPath).readAsBytesSync(), File(patchPath).readAsBytesSync());
    if (expectedSize > 0 && newBytes.length != expectedSize) {
      return '合成的安装包大小不对（${formatBytes(newBytes.length)}）';
    }
    if (expectedSha256.isNotEmpty && sha256.convert(newBytes).toString() != expectedSha256) {
      return '合成的安装包校验失败（SHA-256 不一致）';
    }
    File(outPath).writeAsBytesSync(newBytes, flush: true);
    return null;
  } on BspatchException catch (e) {
    return '增量合成失败：${e.message}';
  } catch (e) {
    try {
      File(outPath).deleteSync();
    } catch (_) {}
    return '增量合成失败：$e';
  }
}
