/// 角色动作标签（移植自 src/engine/actions.ts）。
library;

sealed class Action {
  const Action();
}

class RemindAction extends Action {
  const RemindAction(this.at, this.title);
  final DateTime at;
  final String title;
}

class RememberAction extends Action {
  const RememberAction(this.content);
  final String content;
}

class StickerAction extends Action {
  const StickerAction(this.name);
  final String name;
}

class NudgeAction extends Action {
  const NudgeAction();
}

class StatusAction extends Action {
  const StatusAction(this.text, {this.emoji, this.minutes});
  final String text;
  final String? emoji;
  final int? minutes;
}

final RegExp _tagRe = RegExp(
  r'<remind\s+at\s*=\s*["“]?([^"”>]+)["”]?\s*>([\s\S]*?)</remind>|<remember>([\s\S]*?)</remember>|<sticker>([\s\S]*?)</sticker>|<nudge\s*/?>(?:</nudge>)?|<status([^>]*)>([\s\S]*?)</status>',
  caseSensitive: false,
);

String? _attr(String s, String k) => RegExp('$k\\s*=\\s*["“\']?([^"”\'\\s>]+)').firstMatch(s)?.group(1);

DateTime? parseWhen(String raw, [DateTime? now]) {
  final n = now ?? DateTime.now();
  final s = raw.trim();
  var m = RegExp(r'^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?\s*(\d{1,2})[:：点](\d{1,2})?').firstMatch(s);
  if (m != null) {
    return DateTime(int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!), int.parse(m[4]!), int.tryParse(m[5] ?? '') ?? 0);
  }
  m = RegExp(r'^(\d{1,2})[-/.月](\d{1,2})日?\s*(\d{1,2})[:：点](\d{1,2})?').firstMatch(s);
  if (m != null) {
    return DateTime(n.year, int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!), int.tryParse(m[4] ?? '') ?? 0);
  }
  m = RegExp(r'^(今天|明天|后天)?\s*(早上|上午|中午|下午|晚上|凌晨)?\s*(\d{1,2})[:：点](\d{1,2}|半)?').firstMatch(s);
  if (m != null) {
    var d = DateTime(n.year, n.month, n.day);
    if (m[1] == '明天') d = d.add(const Duration(days: 1));
    if (m[1] == '后天') d = d.add(const Duration(days: 2));
    var h = int.parse(m[3]!);
    if ((m[2] == '下午' || m[2] == '晚上') && h < 12) h += 12;
    final min = m[4] == '半' ? 30 : int.tryParse(m[4] ?? '') ?? 0;
    var t = DateTime(d.year, d.month, d.day, h, min);
    if (m[1] == null && !t.isAfter(n)) t = t.add(const Duration(days: 1));
    return t;
  }
  m = RegExp(r'^(\d+)\s*(分钟|小时)后?$').firstMatch(s);
  if (m != null) return n.add(Duration(minutes: int.parse(m[1]!) * (m[2] == '小时' ? 60 : 1)));
  return null;
}

(String, List<Action>) extractActions(String text, [DateTime? now]) {
  final actions = <Action>[];
  final out = text.replaceAllMapped(_tagRe, (m) {
    if (m[6] != null) {
      final t = m[6]!.trim();
      final min = int.tryParse(_attr(m[5] ?? '', 'minutes') ?? '');
      if (t.isNotEmpty) {
        actions.add(StatusAction(t.length > 20 ? t.substring(0, 20) : t,
            emoji: _attr(m[5] ?? '', 'emoji'), minutes: min != null && min > 0 ? (min > 1440 ? 1440 : min) : null));
      }
    } else if (m[1] != null) {
      final at = parseWhen(m[1]!, now);
      if (at != null) actions.add(RemindAction(at, m[2]!.trim().isEmpty ? '提醒' : m[2]!.trim()));
    } else if (m[3] != null) {
      if (m[3]!.trim().isNotEmpty) actions.add(RememberAction(m[3]!.trim()));
    } else if (m[4] != null) {
      actions.add(StickerAction(m[4]!.trim()));
    } else {
      actions.add(const NudgeAction());
    }
    return '';
  });
  return (out.replaceAll(RegExp(r'[ \t]{2,}'), ' ').trim(), actions);
}

/// 流式展示时去掉未闭合的半截标签
String stripPartialTags(String text) => text
    .replaceAll(_tagRe, '')
    .replaceFirst(RegExp(r'<(remind|remember|sticker|nudge|status)[^>]*>?[^<]*$', caseSensitive: false), '')
    .replaceFirst(RegExp(r'<[a-z/]*$', caseSensitive: false), '');

String actionsPrompt(List<String> stickers) => '''【你可以做的小动作（需要时才用，标签单独一行，对方看不到标签本身）】
- 设提醒/闹钟：<remind at="YYYY-MM-DD HH:mm">提醒内容</remind>（比如对方说要早起、要吃药、约好的事）
- 记住重要的事：<remember>关于对方的一句事实</remember>
- 拍一拍对方：<nudge/>
- 改自己的状态（比如去洗澡、在听歌、困了）：<status emoji="🎧" minutes="30">听歌中</status>${stickers.isNotEmpty ? '\n- 发表情包：<sticker>名字</sticker>，可用：${stickers.take(60).join('、')}' : ''}''';

String actionLabel(Action a) => switch (a) {
      RemindAction(:final at, :final title) =>
        '⏰ 定提醒 · ${at.hour.toString().padLeft(2, '0')}:${at.minute.toString().padLeft(2, '0')} $title',
      RememberAction(:final content) => '✎ 记下来 · ${content.length > 12 ? '${content.substring(0, 12)}…' : content}',
      StickerAction(:final name) => '☺ 挑表情包 · $name',
      NudgeAction() => '👋 拍一拍',
      StatusAction(:final text) => '◐ 改状态 · $text',
    };
