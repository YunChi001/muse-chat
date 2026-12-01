// bspatch：测试内手工编一个合法的 BSDIFF40 patch（offtin 编码 + bzip2 三块），
// 验证合成结果逐字节相等；坏 patch 必须抛 BspatchException（上层据此回退全量）。
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/core/bspatch.dart';

/// offtin 编码：int64 小端、符号-幅值（最高字节 0x80 位为符号）。
Uint8List offtout(int v) {
  final b = Uint8List(8);
  var m = v.abs();
  for (var i = 0; i < 8; i++) {
    b[i] = m & 0xff;
    m >>= 8;
  }
  if (v < 0) b[7] |= 0x80;
  return b;
}

/// 拼一个合法 patch：[triples] 是展平的 (x, y, z) 序列。
Uint8List buildPatch({required List<int> triples, required List<int> diff, required List<int> extra, required int newSize}) {
  final ctrlRaw = BytesBuilder();
  for (final v in triples) {
    ctrlRaw.add(offtout(v));
  }
  final ctrlC = BZip2Encoder().encode(ctrlRaw.toBytes());
  final diffC = BZip2Encoder().encode(diff);
  final extraC = BZip2Encoder().encode(extra);
  final out = BytesBuilder()
    ..add('BSDIFF40'.codeUnits)
    ..add(offtout(ctrlC.length))
    ..add(offtout(diffC.length))
    ..add(offtout(newSize))
    ..add(ctrlC)
    ..add(diffC)
    ..add(extraC);
  return out.toBytes();
}

void main() {
  test('diff 相加 + extra 直拷 + 负 z 回退旧指针，逐字节相等', () {
    final old = Uint8List.fromList([1, 2, 3, 4, 5]);
    // 三元组1：拷 diff 3 字节与 old[0..3) 相加 → 11,12,13；extra 2 字节 → 99,98；旧指针 -2 回到 1
    // 三元组2：拷 diff 2 字节与 old[1..3) 相加 → 22,23
    final patch = buildPatch(
      triples: [3, 2, -2, 2, 0, 0],
      diff: [10, 10, 10, 20, 20],
      extra: [99, 98],
      newSize: 7,
    );
    expect(bspatch(old, patch), [11, 12, 13, 99, 98, 22, 23]);
  });

  test('纯 extra 拷贝（x=0，旧文件为空）', () {
    final patch = buildPatch(triples: [0, 3, 0], diff: const [], extra: [7, 8, 9], newSize: 3);
    expect(bspatch(Uint8List(0), patch), [7, 8, 9]);
  });

  test('新文件为空 → 空结果', () {
    final patch = buildPatch(triples: const [], diff: const [], extra: const [], newSize: 0);
    expect(bspatch(Uint8List.fromList([1, 2]), patch), isEmpty);
  });

  group('坏 patch 抛 BspatchException', () {
    test('太短', () {
      expect(() => bspatch(Uint8List(0), Uint8List.fromList([1, 2, 3])), throwsA(isA<BspatchException>()));
    });

    test('魔数不对', () {
      final p = buildPatch(triples: [0, 1, 0], diff: const [], extra: [42], newSize: 1);
      p[0] = 0x58; // 'X'
      expect(() => bspatch(Uint8List(0), p), throwsA(isA<BspatchException>()));
    });

    test('头部声明的块长超过实际大小', () {
      final p = BytesBuilder()
        ..add('BSDIFF40'.codeUnits)
        ..add(offtout(999999))
        ..add(offtout(0))
        ..add(offtout(1));
      expect(() => bspatch(Uint8List(0), p.toBytes()), throwsA(isA<BspatchException>()));
    });

    test('ctrl 块不是合法 bzip2', () {
      final p = BytesBuilder()
        ..add('BSDIFF40'.codeUnits)
        ..add(offtout(4))
        ..add(offtout(0))
        ..add(offtout(1))
        ..add([1, 2, 3, 4]);
      expect(() => bspatch(Uint8List(0), p.toBytes()), throwsA(isA<BspatchException>()));
    });

    test('ctrl 三元组拷贝越界（x 超过剩余新文件长度）', () {
      final p = buildPatch(triples: [5, 0, 0], diff: [0, 0, 0, 0, 0], extra: const [], newSize: 2);
      expect(() => bspatch(Uint8List.fromList([1, 2, 3, 4, 5]), p), throwsA(isA<BspatchException>()));
    });
  });
}
