// 自更新：version.json 解析、版本比较、镜像候选地址、节流、增量字段解析与源顺序。
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:musechat/core/updater.dart';

void main() {
  group('UpdateInfo.tryParse', () {
    test('完整字段', () {
      final i = UpdateInfo.tryParse('{"versionCode":20042,"versionName":"2.0.0","commit":"a1b2c3d","notes":"修了点东西\\n又修了点","apk":"https://example.com/a.apk","size":23456789}')!;
      expect(i.versionCode, 20042);
      expect(i.versionName, '2.0.0');
      expect(i.commit, 'a1b2c3d');
      expect(i.notes, '修了点东西\n又修了点');
      expect(i.apk, 'https://example.com/a.apk');
      expect(i.size, 23456789);
      expect(i.label, '2.0.0（build 20042 · a1b2c3d）');
    });

    test('字符串数字 / 缺字段 → 默认值', () {
      final i = UpdateInfo.tryParse('{"versionCode":"20007","size":"1024"}')!;
      expect(i.versionCode, 20007);
      expect(i.size, 1024);
      expect(i.apk, kApkUrl);
      expect(i.notes, '');
    });

    test('非法内容返回 null', () {
      expect(UpdateInfo.tryParse('not json'), isNull);
      expect(UpdateInfo.tryParse('[1,2]'), isNull);
      expect(UpdateInfo.tryParse('{"versionName":"2.0.0"}'), isNull);
      expect(UpdateInfo.tryParse('{"versionCode":0}'), isNull);
      expect(UpdateInfo.tryParse('{"versionCode":"abc"}'), isNull);
      expect(UpdateInfo.tryParse('<html>404</html>'), isNull);
    });

    test('apk 不是 http 地址时回落默认', () {
      expect(UpdateInfo.tryParse('{"versionCode":1,"apk":"file:///x"}')!.apk, kApkUrl);
    });
  });

  group('isNewer', () {
    const remote = UpdateInfo(versionCode: 20005, versionName: '2.0.0');
    test('比较 versionCode', () {
      expect(isNewer(remote, '20000'), isTrue);
      expect(isNewer(remote, '20005'), isFalse);
      expect(isNewer(remote, '20006'), isFalse);
      expect(isNewer(remote, ' 20004 '), isTrue);
    });
    test('本机 build 读不到 → 视为 0', () {
      expect(isNewer(remote, ''), isTrue);
      expect(isNewer(remote, 'x'), isTrue);
    });
  });

  test('candidateUrls：直连优先，github 地址加镜像', () {
    final c = candidateUrls(kVersionJsonUrl);
    expect(c.first, kVersionJsonUrl);
    expect(c, contains('https://ghfast.top/$kVersionJsonUrl'));
    expect(c, contains('https://gh-proxy.com/$kVersionJsonUrl'));
    expect(candidateUrls('https://example.com/a.apk'), ['https://example.com/a.apk']);
  });

  test('autoCheckDue：6 小时节流', () {
    final now = DateTime(2026, 12, 1, 12);
    expect(autoCheckDue(0, now), isTrue);
    expect(autoCheckDue(now.subtract(const Duration(hours: 1)).millisecondsSinceEpoch, now), isFalse);
    expect(autoCheckDue(now.subtract(const Duration(hours: 6)).millisecondsSinceEpoch, now), isTrue);
    // 时钟被往回调 → 允许检查
    expect(autoCheckDue(now.add(const Duration(hours: 2)).millisecondsSinceEpoch, now), isTrue);
  });

  test('formatBytes', () {
    expect(formatBytes(0), '未知大小');
    expect(formatBytes(512), '512 B');
    expect(formatBytes(2048), '2 KB');
    expect(formatBytes(25 * 1024 * 1024 + 300000), '25.3 MB');
  });

  group('增量字段（apkSha256 / apkSize / patch）', () {
    test('完整解析：apkSize 优先于 size、sha 统一小写、patch 相对地址拼服务器目录', () {
      final i = UpdateInfo.tryParse(
          '{"versionCode":20010,"versionName":"2.0.0","apk":"MuseChat-20010.apk","size":111,"apkSize":46823626,'
          '"apkSha256":"ABCDEF0123","patch":{"fromVersionCode":20009,"url":"patch-20009-20010.bsdiff","sha256":"FF00AA","size":123456}}')!;
      expect(i.apk, '${kServerBaseUrl}MuseChat-20010.apk');
      expect(i.size, 46823626);
      expect(i.apkSha256, 'abcdef0123');
      expect(i.patch, isNotNull);
      expect(i.patch!.fromVersionCode, 20009);
      expect(i.patch!.url, '${kServerBaseUrl}patch-20009-20010.bsdiff');
      expect(i.patch!.sha256, 'ff00aa');
      expect(i.patch!.size, 123456);
    });

    test('patch 是绝对地址时原样保留', () {
      final i = UpdateInfo.tryParse(
          '{"versionCode":3,"patch":{"fromVersionCode":2,"url":"https://example.com/p.bsdiff","size":7}}')!;
      expect(i.patch!.url, 'https://example.com/p.bsdiff');
      expect(i.patch!.sha256, '');
    });

    test('缺失新字段 → 行为与旧版一致', () {
      final i = UpdateInfo.tryParse('{"versionCode":20007,"size":1024}')!;
      expect(i.apkSha256, '');
      expect(i.patch, isNull);
      expect(i.size, 1024);
    });

    test('patch 格式不对 → null（不影响其余字段）', () {
      expect(UpdateInfo.tryParse('{"versionCode":3,"patch":{"fromVersionCode":0,"url":"p"}}')!.patch, isNull);
      expect(UpdateInfo.tryParse('{"versionCode":3,"patch":{"fromVersionCode":2}}')!.patch, isNull);
      expect(UpdateInfo.tryParse('{"versionCode":3,"patch":"x"}')!.patch, isNull);
      expect(UpdateInfo.tryParse('{"versionCode":3,"patch":{"fromVersionCode":2,"url":"file:///p"}}')!.patch, isNull);
    });
  });

  group('patchApplies', () {
    const p = UpdatePatch(fromVersionCode: 20009, url: 'https://example.com/p', size: 1);
    test('正好从本机 build 升上去才适用', () {
      expect(patchApplies(p, 20009), isTrue);
      expect(patchApplies(p, 20008), isFalse);
      expect(patchApplies(p, 20010), isFalse);
      expect(patchApplies(null, 20009), isFalse);
      expect(patchApplies(p, 0), isFalse);
    });
  });

  group('fetchInfo 源顺序', () {
    test('两源并查取较新：服务器落后于 CI 时用 GitHub', () async {
      final client = MockClient((req) async {
        if (req.url.toString() == kServerVersionJsonUrl) {
          return http.Response('{"versionCode":20010,"versionName":"2.0.0"}', 200);
        }
        return http.Response('{"versionCode":29999,"versionName":"9.9.9"}', 200);
      });
      final info = await Updater.fetchInfo(client: client);
      expect(info.versionCode, 29999);
    });

    test('同版本时优先自家服务器；但只有 GitHub 带本机可用差分时用 GitHub', () async {
      final client = MockClient((req) async {
        if (req.url.toString() == kServerVersionJsonUrl) {
          return http.Response('{"versionCode":20030,"apk":"MuseChat-20030.apk"}', 200);
        }
        return http.Response(
            '{"versionCode":20030,"apk":"https://github.com/x/a.apk","patches":[{"fromVersionCode":20028,"url":"https://github.com/x/p","size":9}]}',
            200);
      });
      final a = await Updater.fetchInfo(client: client, currentBuild: 20020);
      expect(a.apk, '${kServerBaseUrl}MuseChat-20030.apk');
      final b = await Updater.fetchInfo(client: client, currentBuild: 20028);
      expect(b.apk, 'https://github.com/x/a.apk');
      expect(b.patch!.fromVersionCode, 20028);
    });

    test('服务器挂了回退 GitHub', () async {
      final client = MockClient((req) async {
        if (req.url.toString() == kServerVersionJsonUrl) return http.Response('down', 503);
        if (req.url.toString() == kVersionJsonUrl) {
          return http.Response('{"versionCode":20011,"versionName":"2.0.0"}', 200);
        }
        return http.Response('nope', 404);
      });
      final info = await Updater.fetchInfo(client: client);
      expect(info.versionCode, 20011);
    });
  });

  group('多基线差分 patches', () {
    test('按本机 build 选差分，没有匹配走全量', () {
      final i = UpdateInfo.tryParse('{"versionCode":20030,'
          '"patch":{"fromVersionCode":20029,"url":"https://github.com/p29","size":1},'
          '"patches":[{"fromVersionCode":20029,"url":"https://github.com/p29","size":1},'
          '{"fromVersionCode":20027,"url":"https://github.com/p27","size":2},{"bad":1}]}')!;
      expect(i.patches.length, 2);
      expect(i.allPatches.length, 2);
      expect(i.forBuild(20027).patch!.url, 'https://github.com/p27');
      expect(i.forBuild(20029).patch!.fromVersionCode, 20029);
      expect(i.forBuild(20020).patch, isNull);
    });
  });
}
