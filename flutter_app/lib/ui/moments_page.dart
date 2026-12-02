/// 动态（Moments，移植自旧版 pages/Moments.tsx）：日记 / 信 / 日程 三段。
/// - 日记：主角色每天自动写一篇（见 core/writings.dart），也可以点按钮让 TA 现在写；
/// - 信：TA 根据你们的回忆给你写一封信，点开读全文；
/// - 日程：按天查看提醒（角色 <remind> 定的、自己加的），到点系统通知。
library;

import 'package:material_ui/material_ui.dart';

import '../core/actions.dart' show parseWhen;
import '../core/jobs.dart';
import '../core/prompt.dart' show kDefaultCharacterId;
import '../core/writings.dart';
import '../data/extras.dart';
import '../data/models.dart';
import '../glass/glass.dart';
import '../services.dart';
import 'common.dart';
import 'page_scaffold.dart';

class MomentsPage extends StatefulWidget {
  const MomentsPage({super.key});
  @override
  State<MomentsPage> createState() => _MomentsPageState();
}

class _MomentsPageState extends State<MomentsPage> {
  String _seg = 'diary';
  bool _busy = false;
  late DateTime _day = _today();

  static DateTime _today() {
    final n = DateTime.now();
    return DateTime(n.year, n.month, n.day);
  }

  @override
  void initState() {
    super.initState();
    final x = context.svc.store.extras;
    x.diaries.load();
    x.reminders.load();
  }

  Character? get _who {
    final cs = context.svc.store.characters;
    return cs[kDefaultCharacterId] ?? cs.values.firstOrNull;
  }

  Future<void> _write() async {
    final who = _who;
    if (who == null || _busy) return;
    setState(() => _busy = true);
    final svc = context.svc;
    toast(context, _seg == 'diary' ? '${who.name} 正在写日记…' : '${who.name} 正在给你写信…');
    try {
      if (_seg == 'diary') {
        await writeDiary(svc.store, svc.settings, who.id);
      } else {
        await writeLetter(svc.store, svc.settings, who.id);
      }
      if (mounted) toast(context, _seg == 'diary' ? '写好了 ✎' : '你有一封新的信 ✉');
    } catch (e) {
      if (mounted) toast(context, e is StateError ? e.message : '$e');
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final x = context.svc.store.extras;
    return ListenableBuilder(
      listenable: Listenable.merge([x.diaries, x.reminders]),
      builder: (context, _) {
        final header = Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            GlassSegmented<String>(
              values: const ['diary', 'letter', 'journey'],
              labels: const ['日记', '信', '日程'],
              selected: _seg,
              onChanged: (v) => setState(() => _seg = v),
            ),
            const SizedBox(height: 12),
            if (_seg != 'journey')
              GlassPillButton(
                label: _busy
                    ? '正在写…'
                    : _seg == 'diary'
                        ? '让 ${_who?.name ?? 'TA'} 写今天的日记'
                        : '让 ${_who?.name ?? 'TA'} 给我写封信',
                icon: Icons.edit_note_rounded,
                accent: true,
                expand: true,
                height: 46,
                onTap: _busy ? null : _write,
              )
            else
              _DayBar(
                day: _day,
                onPrev: () => setState(() => _day = _day.subtract(const Duration(days: 1))),
                onNext: () => setState(() => _day = _day.add(const Duration(days: 1))),
                onAdd: _addReminder,
              ),
            const SizedBox(height: 12),
          ],
        );
        if (_seg == 'journey') {
          final start = _day.millisecondsSinceEpoch, end = _day.add(const Duration(days: 1)).millisecondsSinceEpoch;
          final list = x.reminders.items.where((r) => r.at >= start && r.at < end).toList()..sort((a, b) => a.at.compareTo(b.at));
          return GlassListPage(
            title: '动态',
            header: header,
            itemCount: list.length,
            empty: '这天没有日程。点右上「＋」加一个，或在聊天里让 TA 帮你定提醒',
            itemBuilder: (context, i) => _ReminderTile(r: list[i]),
          );
        }
        final list = x.diaries.items.where((d) => d.kind == _seg).toList();
        return GlassListPage(
          title: '动态',
          header: header,
          itemCount: list.length,
          empty: _seg == 'diary' ? '✎(｡･ω･｡)\nTA 每天会自动写一篇日记，也可以点上面让 TA 现在写' : '✉(〃∀〃)\n还没有信。点上面，TA 会根据你们的回忆写一封信给你',
          itemBuilder: (context, i) => _WritingTile(d: list[i]),
        );
      },
    );
  }

  Future<void> _addReminder() async {
    final title = await promptText(context, '提醒什么？', hint: '如 吃药、给妈妈打电话');
    if (title == null || title.trim().isEmpty || !mounted) return;
    final when = await promptText(context, '什么时候？', hint: '如 明天 9:30、12-25 20:00');
    if (when == null || !mounted) return;
    final at = parseWhen(when);
    if (at == null || !at.isAfter(DateTime.now())) {
      toast(context, '没看懂这个时间，或者已经过去了');
      return;
    }
    await addReminder(context.svc.store, at: at, title: title.trim());
    if (mounted) {
      setState(() => _day = DateTime(at.year, at.month, at.day));
      toast(context, '到点会发系统通知');
    }
  }
}

class _DayBar extends StatelessWidget {
  const _DayBar({required this.day, required this.onPrev, required this.onNext, required this.onAdd});
  final DateTime day;
  final VoidCallback onPrev, onNext, onAdd;
  @override
  Widget build(BuildContext context) {
    String p(int n) => n.toString().padLeft(2, '0');
    const w = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    return GlassPanel(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
      child: Row(
        children: [
          GlassRoundButton(icon: Icons.chevron_left_rounded, size: 38, tooltip: '前一天', onTap: onPrev),
          Expanded(
            child: Column(
              children: [
                Text('${day.year}.${p(day.month)}.${p(day.day)}', style: glassText(context, size: 18, weight: FontWeight.w700)),
                Text('${w[day.weekday - 1]} · every day, a little closer', style: glassText(context, size: 11, opacity: 0.55)),
              ],
            ),
          ),
          GlassRoundButton(icon: Icons.chevron_right_rounded, size: 38, tooltip: '后一天', onTap: onNext),
          const SizedBox(width: 6),
          GlassRoundButton(icon: Icons.add_rounded, size: 38, tooltip: '加日程', onTap: onAdd),
        ],
      ),
    );
  }
}

class _ReminderTile extends StatelessWidget {
  const _ReminderTile({required this.r});
  final Reminder r;
  @override
  Widget build(BuildContext context) {
    final t = DateTime.fromMillisecondsSinceEpoch(r.at);
    final who = r.characterId == null ? null : context.svc.store.characters[r.characterId];
    return GlassTile(
      title: r.title,
      subtitle: '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}'
          '${who == null ? '' : ' · ${who.name} 帮你定的'}${r.fired ? ' · 已提醒' : ''}',
      leading: Icon(r.fired ? Icons.alarm_on_rounded : Icons.alarm_rounded, color: glassFg(context, opacity: r.fired ? 0.45 : 1)),
      onLongPress: () async {
        if (await confirm(context, '删除这个提醒？', ok: '删除', danger: true)) {
          await Notify.cancel(r.notifyId);
          if (context.mounted) await context.svc.store.extras.reminders.removeWhere((x) => x.id == r.id);
        }
      },
    );
  }
}

class _WritingTile extends StatelessWidget {
  const _WritingTile({required this.d});
  final DiaryEntry d;
  @override
  Widget build(BuildContext context) {
    final c = context.svc.store.characters[d.characterId];
    final letter = d.kind == 'letter';
    return Pressable(
      scale: 0.98,
      onTap: letter ? () => _openLetter(context, d, c?.name ?? '') : null,
      dimWhenDisabled: false,
      onLongPress: () async {
        if (await confirm(context, '删除这篇？', ok: '删除', danger: true) && context.mounted) {
          await context.svc.store.extras.diaries.removeWhere((x) => x.id == d.id);
        }
      },
      child: GlassPanel(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Avatar(avatar: c?.avatar ?? 'preset:muse', name: c?.name ?? '?', size: 38),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(letter ? (d.title.isEmpty ? '${c?.name ?? ''} 的信' : d.title) : c?.name ?? '',
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: glassText(context, size: 15, weight: FontWeight.w700)),
                      Text(shortTime(d.createdAt), style: glassText(context, size: 12, opacity: 0.5)),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Text(d.content, maxLines: letter ? 4 : null, overflow: letter ? TextOverflow.ellipsis : null, style: glassText(context, size: 15)),
            if (d.mood.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('心情：${d.mood}', style: glassText(context, size: 13, opacity: 0.6)),
            ],
            if (letter) ...[
              const SizedBox(height: 8),
              Text('展开阅读 ›', style: glassText(context, size: 12, weight: FontWeight.w600).copyWith(color: accentOf(context), letterSpacing: 2)),
            ],
          ],
        ),
      ),
    );
  }
}

void _openLetter(BuildContext context, DiaryEntry d, String sign) {
  showGlassSheet<void>(
    context,
    (ctx) => ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(ctx).height * 0.75),
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(d.title, style: glassText(ctx, size: 18, weight: FontWeight.w800)),
            const SizedBox(height: 12),
            Text(d.content, style: glassText(ctx, size: 16).copyWith(height: 1.7)),
            const SizedBox(height: 14),
            Align(alignment: Alignment.centerRight, child: Text(sign, style: glassText(ctx, size: 15, weight: FontWeight.w600))),
          ],
        ),
      ),
    ),
  );
}
