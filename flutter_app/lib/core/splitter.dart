/// 气泡切分（移植自 src/engine/bubbleSplitter.ts）：换行 / ||| / [split] / <br> 分隔，代码块不拆，过长按句末标点切。
library;

const String kSkipToken = '[skip]';
final RegExp _delim = RegExp(r'\|\|\||\[split\]|<split\s*/?>|<br\s*/?>', caseSensitive: false);

String cleanBubble(String s, [List<String> names = const []]) {
  var t = s.replaceAll('\u200b', '').trim();
  for (final n in names) {
    if (n.isEmpty) continue;
    t = t.replaceFirst(RegExp('^(?:\\[?${RegExp.escape(n)}\\]?)\\s*[:：]\\s*'), '');
  }
  t = t.replaceFirst(RegExp(r'^[-*•]\s+'), '');
  if (RegExp(r'^「[^「」]*」$').hasMatch(t) || RegExp(r'^"[^"]*"$').hasMatch(t) || RegExp(r'^“[^“”]*”$').hasMatch(t)) {
    t = t.substring(1, t.length - 1).trim();
  }
  return t;
}

const _ends = '。！？!?…~～';

List<int> _sentenceCuts(String text) {
  final cuts = <int>[];
  var depth = 0;
  final chars = text.runes.map(String.fromCharCode).toList();
  var pos = 0;
  for (var i = 0; i < chars.length; i++) {
    final c = chars[i];
    pos += c.length;
    if ('(（[【「'.contains(c)) {
      depth++;
    } else if (')）]】」'.contains(c)) {
      depth = depth > 0 ? depth - 1 : 0;
    } else if (depth == 0 && _ends.contains(c)) {
      if (i + 1 < chars.length && _ends.contains(chars[i + 1])) continue;
      cuts.add(pos);
    }
  }
  return cuts.where((c) => c < text.length).toList();
}

List<String> splitLong(String text, int maxLen) {
  if (maxLen <= 0 || text.length <= maxLen) return [text];
  final out = <String>[];
  var rest = text;
  while (rest.length > maxLen) {
    final cuts = _sentenceCuts(rest).where((c) => c >= 4).toList();
    if (cuts.isEmpty) break;
    final within = cuts.where((c) => c <= maxLen).toList();
    final cut = within.isNotEmpty ? within.last : cuts.first;
    out.add(rest.substring(0, cut).trim());
    rest = rest.substring(cut).trim();
  }
  if (rest.isNotEmpty) out.add(rest);
  return out.where((e) => e.isNotEmpty).toList();
}

List<String> splitBubbles(String text, {int maxLen = 0, List<String> names = const []}) {
  final s = StreamingSplitter(maxLen: maxLen, names: names);
  return [...s.push(text), ...s.end()];
}

class StreamingSplitter {
  StreamingSplitter({this.maxLen = 0, this.names = const []});
  final int maxLen;
  final List<String> names;
  String _buf = '';
  bool _inFence = false;

  /// 当前未完成气泡（流式展示用）
  String get partial => cleanBubble(_buf.replaceAll(_delim, ''), names);

  List<String> push(String text) {
    _buf += text;
    final out = <String>[];
    while (true) {
      final cut = _findCut();
      if (cut == null) break;
      final piece = _buf.substring(0, cut.$1);
      _buf = _buf.substring(cut.$1 + cut.$2);
      _emit(piece, out);
    }
    return out;
  }

  List<String> end() {
    final out = <String>[];
    final rest = _buf;
    _buf = '';
    _inFence = false;
    _emit(rest, out);
    return out;
  }

  void _emit(String piece, List<String> out) {
    final c = cleanBubble(piece, names);
    if (c.isEmpty || c.toLowerCase() == kSkipToken) return;
    if (c.startsWith('```')) {
      out.add(c);
      return;
    }
    out.addAll(splitLong(c, maxLen));
  }

  (int, int)? _findCut() {
    final b = _buf;
    if (_inFence || b.trimLeft().startsWith('```')) {
      final start = b.indexOf('```');
      final close = b.indexOf('```', start + 3);
      if (close == -1) {
        _inFence = true;
        return null;
      }
      final nl = b.indexOf('\n', close + 3);
      if (nl == -1) return null;
      _inFence = false;
      return (nl, 1);
    }
    (int, int)? best;
    final nl = RegExp(r'\r?\n+').firstMatch(b);
    if (nl != null) best = (nl.start, nl.end - nl.start);
    final dm = _delim.firstMatch(b);
    if (dm != null && (best == null || dm.start < best.$1)) best = (dm.start, dm.end - dm.start);
    final fence = b.indexOf('```');
    if (fence > 0 && (best == null || fence < best.$1)) best = (fence, 0);
    return best;
  }
}

/// 流式 <think>…</think> 解析：把正文和内心独白分开。
class ThinkParser {
  final StringBuffer thought = StringBuffer();
  bool _inThink = false;
  bool get inThink => _inThink;
  String _pending = '';

  /// 输入一段增量，返回属于正文的部分。
  String push(String delta) {
    var s = _pending + delta;
    _pending = '';
    final out = StringBuffer();
    while (s.isNotEmpty) {
      if (_inThink) {
        final i = s.indexOf('</think>');
        if (i == -1) {
          final keep = _partialTagSuffix(s, '</think>');
          thought.write(s.substring(0, s.length - keep));
          _pending = s.substring(s.length - keep);
          break;
        }
        thought.write(s.substring(0, i));
        s = s.substring(i + 8);
        _inThink = false;
      } else {
        final i = s.indexOf('<think>');
        if (i == -1) {
          final keep = _partialTagSuffix(s, '<think>');
          out.write(s.substring(0, s.length - keep));
          _pending = s.substring(s.length - keep);
          break;
        }
        out.write(s.substring(0, i));
        s = s.substring(i + 7);
        _inThink = true;
      }
    }
    return out.toString();
  }

  String flush() {
    final p = _pending;
    _pending = '';
    if (_inThink) {
      thought.write(p);
      return '';
    }
    return p;
  }

  static int _partialTagSuffix(String s, String tag) {
    for (var k = tag.length - 1; k > 0; k--) {
      if (s.length >= k && s.endsWith(tag.substring(0, k))) return k;
    }
    return 0;
  }
}

/// 一次性拆出 <think>。
(String thought, String body) extractThink(String text) {
  final p = ThinkParser();
  final body = p.push(text) + p.flush();
  return (p.thought.toString().trim(), body);
}
