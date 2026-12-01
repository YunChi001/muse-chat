// 自更新：version.json 解析、版本比较、镜像候选地址、节流。
import 'package:flutter_test/flutter_test.dart';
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
}
