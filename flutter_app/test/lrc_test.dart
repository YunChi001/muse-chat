import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/music/lrc.dart';

void main() {
  test('parses multi-tag lines, fractions and offset; binary search picks the line', () {
    final l = parseLrc('[ti:x]\n[offset:500]\n[00:01.50][00:10.00]副歌\n[00:05:3]第二句\n[00:03]第一句\n无标签行');
    expect(l.map((e) => e.text), ['副歌', '第一句', '第二句', '副歌']);
    expect(l.first.time, closeTo(1.0, 1e-9)); // 1.5 - 0.5
    expect(l[2].time, closeTo(4.8, 1e-9)); // 5.3 - 0.5
    expect(currentLineIndex(l, 0.2), -1);
    expect(currentLineIndex(l, 2.6), 1);
    expect(currentLineIndex(l, 100), 3);
    expect(currentLineIndex(const [], 3), -1);
  });
}
