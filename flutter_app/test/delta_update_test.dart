// 增量更新端到端（不含网络与安装器）：真 bsdiff（python bsdiff4 生成的 BSDIFF40）
// → applyPatchFiles（客户端在 Isolate 里跑的同一个函数）→ 大小与 SHA-256 校验。
import 'dart:io';
import 'dart:isolate';

import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/core/updater.dart';

void main() {
  final expected = File('test/fixtures/delta_new.sha256').readAsStringSync().trim().split(' ');
  final sha = expected[0];
  final size = int.parse(expected[1]);

  test('real bsdiff patch applies in an isolate and verifies sha256', () async {
    final dir = Directory.systemTemp.createTempSync('delta');
    addTearDown(() => dir.deleteSync(recursive: true));
    final out = '${dir.path}/new.apk';
    final err = await Isolate.run(() => applyPatchFiles(
          oldPath: 'test/fixtures/delta_old.bin',
          patchPath: 'test/fixtures/delta.bsdiff',
          outPath: out,
          expectedSize: size,
          expectedSha256: sha,
        ));
    expect(err, isNull);
    expect(File(out).lengthSync(), size);
    expect(sha256OfFileSync(out), sha);
  });

  test('wrong expected hash is rejected and nothing is written', () {
    final dir = Directory.systemTemp.createTempSync('delta');
    addTearDown(() => dir.deleteSync(recursive: true));
    final out = '${dir.path}/new.apk';
    final err = applyPatchFiles(
      oldPath: 'test/fixtures/delta_old.bin',
      patchPath: 'test/fixtures/delta.bsdiff',
      outPath: out,
      expectedSize: size,
      expectedSha256: '0' * 64,
    );
    expect(err, contains('SHA-256'));
    expect(File(out).existsSync(), isFalse);
  });

  test('patch against the wrong base fails the hash check (falls back to full)', () {
    final dir = Directory.systemTemp.createTempSync('delta');
    addTearDown(() => dir.deleteSync(recursive: true));
    final wrongBase = File('${dir.path}/other.bin')..writeAsBytesSync(List.filled(64 * 1024, 7));
    final err = applyPatchFiles(
      oldPath: wrongBase.path,
      patchPath: 'test/fixtures/delta.bsdiff',
      outPath: '${dir.path}/new.apk',
      expectedSize: size,
      expectedSha256: sha,
    );
    expect(err, isNotNull);
  });
}
