/// 纯 Dart 的 bspatch：把 bsdiff 格式的差分包应用到旧文件上，得到新文件。
///
/// bsdiff 格式（BSDIFF40）：
///   头 32 字节：「BSDIFF40」魔数 + ctrl 块长 + diff 块长 + 新文件长，
///   三个长度均为 int64 小端「符号-幅值」编码（offtin：最低字节在前，
///   最高字节的 0x80 位是符号位，其余 63 位是绝对值）；
///   之后依次是 bzip2(ctrl)、bzip2(diff)、bzip2(extra) 三个压缩块。
/// ctrl 是若干 24 字节三元组 (x, y, z)：
///   从 diff 块取 x 字节，与旧文件当前指针处逐字节相加写入输出；
///   从 extra 块取 y 字节直接写入输出；旧文件指针再前进 z（可为负）。
/// 任何格式问题都抛 [BspatchException]，由调用方回退全量下载。
library;

import 'dart:typed_data';

import 'package:archive/archive.dart';

class BspatchException implements Exception {
  BspatchException(this.message);
  final String message;
  @override
  String toString() => 'BspatchException: $message';
}

/// 读 offtin 编码的 int64（符号-幅值、小端）。越界抛异常。
int _offtin(Uint8List buf, int offset) {
  if (offset < 0 || offset + 8 > buf.length) {
    throw BspatchException('offtin 越界（offset=$offset, len=${buf.length}）');
  }
  var v = buf[offset + 7] & 0x7f;
  for (var i = 6; i >= 0; i--) {
    v = (v << 8) | buf[offset + i];
  }
  return (buf[offset + 7] & 0x80) != 0 ? -v : v;
}

Uint8List _bunzip(Uint8List data, String what) {
  try {
    return Uint8List.fromList(BZip2Decoder().decodeBytes(data));
  } catch (e) {
    throw BspatchException('$what 块 bzip2 解压失败：$e');
  }
}

/// 把 [patch]（bsdiff 格式）应用到 [oldBytes]，返回新文件字节。
Uint8List bspatch(Uint8List oldBytes, Uint8List patch) {
  if (patch.length < 32) throw BspatchException('patch 太短（${patch.length} 字节）');
  const magic = 'BSDIFF40';
  for (var i = 0; i < 8; i++) {
    if (patch[i] != magic.codeUnitAt(i)) throw BspatchException('魔数不是 BSDIFF40');
  }
  final ctrlLen = _offtin(patch, 8);
  final diffLen = _offtin(patch, 16);
  final newSize = _offtin(patch, 24);
  if (ctrlLen < 0 || diffLen < 0 || newSize < 0) {
    throw BspatchException('头部长度为负（ctrl=$ctrlLen, diff=$diffLen, new=$newSize）');
  }
  if (32 + ctrlLen + diffLen > patch.length) {
    throw BspatchException('头部声明长度超过 patch 实际大小');
  }
  final ctrl = _bunzip(Uint8List.sublistView(patch, 32, 32 + ctrlLen), 'ctrl');
  final diff = _bunzip(Uint8List.sublistView(patch, 32 + ctrlLen, 32 + ctrlLen + diffLen), 'diff');
  final extra = _bunzip(Uint8List.sublistView(patch, 32 + ctrlLen + diffLen), 'extra');
  if (ctrl.length % 24 != 0) throw BspatchException('ctrl 块长度 ${ctrl.length} 不是 24 的倍数');

  final out = Uint8List(newSize);
  var newPos = 0;
  var oldPos = 0;
  var ctrlPos = 0;
  var diffPos = 0;
  var extraPos = 0;
  while (newPos < newSize) {
    if (ctrlPos + 24 > ctrl.length) throw BspatchException('ctrl 块提前耗尽（newPos=$newPos/$newSize）');
    final x = _offtin(ctrl, ctrlPos);
    final y = _offtin(ctrl, ctrlPos + 8);
    final z = _offtin(ctrl, ctrlPos + 16);
    ctrlPos += 24;
    if (x < 0 || y < 0) throw BspatchException('ctrl 三元组含负的拷贝长度（x=$x, y=$y）');
    if (newPos + x > newSize || diffPos + x > diff.length) {
      throw BspatchException('diff 拷贝越界（x=$x, newPos=$newPos, diffPos=$diffPos）');
    }
    for (var i = 0; i < x; i++) {
      var v = diff[diffPos + i];
      final oi = oldPos + i;
      if (oi >= 0 && oi < oldBytes.length) v = (v + oldBytes[oi]) & 0xff;
      out[newPos + i] = v;
    }
    newPos += x;
    oldPos += x;
    diffPos += x;
    if (newPos + y > newSize || extraPos + y > extra.length) {
      throw BspatchException('extra 拷贝越界（y=$y, newPos=$newPos, extraPos=$extraPos）');
    }
    out.setRange(newPos, newPos + y, extra, extraPos);
    newPos += y;
    extraPos += y;
    oldPos += z;
  }
  return out;
}
