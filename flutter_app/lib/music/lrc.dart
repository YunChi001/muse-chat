/// LRC 歌词（移植自旧版 music/lrc.ts）：一行多时间标签、[mm:ss.xx] / [mm:ss:xx] / [mm:ss]、offset 标签。
library;

class LrcLine {
  const LrcLine(this.time, this.text);

  /// 秒
  final double time;
  final String text;
}

List<LrcLine> parseLrc(String src) {
  final lines = <LrcLine>[];
  var offset = 0.0;
  final tagRe = RegExp(r'\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]');
  for (final raw in src.split(RegExp(r'\r?\n'))) {
    final off = RegExp(r'^\[offset:\s*([+-]?\d+)\]', caseSensitive: false).firstMatch(raw.trim());
    if (off != null) {
      offset = int.parse(off[1]!) / 1000;
      continue;
    }
    final tags = tagRe.allMatches(raw).toList();
    if (tags.isEmpty) continue;
    final text = raw.replaceAll(RegExp(r'\[[^\]]*\]'), '').trim();
    for (final t in tags) {
      final frac = t[3] == null ? 0.0 : int.parse(t[3]!) / _pow10(t[3]!.length);
      lines.add(LrcLine(int.parse(t[1]!) * 60 + int.parse(t[2]!) + frac, text));
    }
  }
  final out = [for (final l in lines) LrcLine((l.time - offset) < 0 ? 0 : l.time - offset, l.text)];
  out.sort((a, b) => a.time.compareTo(b.time));
  return out;
}

double _pow10(int n) {
  var v = 1.0;
  for (var i = 0; i < n; i++) {
    v *= 10;
  }
  return v;
}

/// 二分查找当前歌词行（t 秒）；还没到第一行返回 -1。
int currentLineIndex(List<LrcLine> lines, double t) {
  var lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) {
    final mid = (lo + hi) >> 1;
    if (lines[mid].time <= t + 0.05) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}
