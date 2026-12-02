/// 一条消息：头像 + 玻璃气泡 + 思考块 + 引用 + 表情回应；长按菜单、右滑回复。
/// 每条只监听自己的 rev（流式追加文字只重建这一条）。
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../core/stickers.dart';
import '../data/chat_store.dart';
import '../data/models.dart';
import '../glass/glass.dart';
import '../services.dart';
import 'common.dart';
import 'media_views.dart';

class MessageItem extends StatelessWidget {
  const MessageItem({
    super.key,
    required this.state,
    required this.message,
    required this.showAvatar,
    required this.showTime,
    required this.onReply,
    required this.onMenu,
    required this.onRetry,
  });
  final ConvState state;
  final Message message;
  final bool showAvatar;
  final bool showTime;
  final void Function(Message) onReply;
  final void Function(Message, Rect) onMenu;
  final void Function(Message) onRetry;

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<int>(
      valueListenable: state.rev(message.id),
      builder: (context, _, __) => _build(context),
    );
  }

  Widget _build(BuildContext context) {
    final m = message;
    final children = <Widget>[];
    if (showTime) {
      children.add(Padding(
        padding: const EdgeInsets.only(top: 12, bottom: 6),
        child: Center(child: Text(dayLabel(m.createdAt), style: glassText(context, size: 12, opacity: 0.55))),
      ));
    }
    if (m.isSystem) {
      children.add(Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Center(
          child: GlassPanel(
            shape: const GlassShape.rrect(14),
            shadow: false,
            refract: false,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
            child: Text(m.content, style: glassText(context, size: 12.5, opacity: 0.72)),
          ),
        ),
      ));
      return Column(children: children);
    }
    final svc = context.svc;
    final ch = svc.store.characters[m.senderId];
    final me = m.isMe;
    final avatar = me
        ? Avatar(avatar: svc.settings.userAvatar, name: svc.settings.userName, size: 38)
        : Avatar(avatar: ch?.avatar ?? 'preset:muse', name: ch?.name ?? '?', size: 38);
    final maxW = (MediaQuery.sizeOf(context).width * (MediaQuery.sizeOf(context).width > 700 ? 0.5 : 0.72)).clamp(160.0, 520.0);
    final column = Column(
      crossAxisAlignment: me ? CrossAxisAlignment.end : CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (m.thought != null && m.thought!.text.isNotEmpty) ThoughtBlock(message: m),
        if (m.extra['forwardedFrom'] is String)
          Padding(
            padding: const EdgeInsets.only(bottom: 3, left: 4, right: 4),
            child: Text('转发自 ${m.extra['forwardedFrom']}', style: glassText(context, size: 11.5, opacity: 0.5)),
          ),
        if (m.content.isNotEmpty || m.type != MsgType.text || m.status == MsgStatus.error) _Bubble(message: m, maxWidth: maxW, onRetry: onRetry),
        if (m.reactions.isNotEmpty) _Reactions(message: m),
      ],
    );
    children.add(_SwipeToReply(
      onReply: () => onReply(m),
      child: Padding(
        padding: EdgeInsets.only(top: showAvatar ? 8 : 3, left: 10, right: 10),
        child: Row(
          mainAxisAlignment: me ? MainAxisAlignment.end : MainAxisAlignment.start,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (!me) SizedBox(width: 40, child: showAvatar ? avatar : null),
            if (!me) const SizedBox(width: 8),
            Flexible(
              child: Builder(
                builder: (bctx) => GestureDetector(
                  onLongPress: () {
                    HapticFeedback.mediumImpact();
                    final box = bctx.findRenderObject() as RenderBox;
                    onMenu(m, box.localToGlobal(Offset.zero) & box.size);
                  },
                  child: column,
                ),
              ),
            ),
            if (me) const SizedBox(width: 8),
            if (me) SizedBox(width: 40, child: showAvatar ? avatar : null),
          ],
        ),
      ),
    ));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children);
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.message, required this.maxWidth, required this.onRetry});
  final Message message;
  final double maxWidth;
  final void Function(Message) onRetry;

  @override
  Widget build(BuildContext context) {
    final m = message;
    final me = m.isMe;
    if (m.recalled) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Text(me ? '你撤回了一条消息' : '对方撤回了一条消息', style: glassText(context, size: 13, opacity: 0.5)),
      );
    }
    Widget body;
    switch (m.type) {
      case MsgType.sticker:
        final st = stickerByName(m.content);
        final path = m.extra['path'] as String?;
        body = path != null
            ? ClipRRect(borderRadius: BorderRadius.circular(14), child: Image.file(File(path), width: 120, height: 120, fit: BoxFit.cover, cacheWidth: 360))
            : Text(st?.glyph ?? m.content, style: TextStyle(fontSize: st != null ? 64 : 22, color: glassFg(context)));
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 2),
          child: GlassPanel(
            shape: const GlassShape.rrect(22),
            padding: const EdgeInsets.all(10),
            child: body,
          ),
        );
      case MsgType.media:
      case MsgType.image:
        return MediaGrid(message: m, maxWidth: maxWidth);
      case MsgType.voice:
        body = VoiceBubbleBody(message: m);
      case MsgType.file:
        body = FileBubbleBody(message: m);
      case MsgType.music:
        body = Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.music_note_rounded, color: glassFg(context), size: 20),
          const SizedBox(width: 8),
          Flexible(child: Text(m.content, style: glassText(context, size: 15, weight: FontWeight.w600))),
        ]);
      case MsgType.text:
      case MsgType.system:
        body = Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          if (m.quote != null)
            Container(
              margin: const EdgeInsets.only(bottom: 6),
              padding: const EdgeInsets.only(left: 8),
              decoration: BoxDecoration(border: Border(left: BorderSide(color: accentOf(context).withValues(alpha: 0.7), width: 2.5))),
              child: Text('${m.quote!.name}：${m.quote!.text}',
                  maxLines: 2, overflow: TextOverflow.ellipsis, style: glassText(context, size: 13, opacity: 0.62)),
            ),
          Text(m.content, style: glassText(context, size: 16)),
          if (m.editedAt != null) Text('已编辑', style: glassText(context, size: 11, opacity: 0.45)),
        ]);
    }
    final error = m.status == MsgStatus.error;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [
        if (error && me) _retry(context),
        ConstrainedBox(
          constraints: BoxConstraints(maxWidth: maxWidth),
          child: GlassPanel(
            shape: const GlassShape.rrect(20),
            tint: error
                ? const Color(0x33E5546F)
                : me
                    ? museTheme(context).meTint
                    : museTheme(context).aiTint,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            child: body,
          ),
        ),
        if (error && !me) _retry(context),
      ]),
    );
  }

  Widget _retry(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6),
        child: GlassRoundButton(icon: Icons.refresh_rounded, size: 30, tooltip: '重试', onTap: () => onRetry(message)),
      );
}

/// 可折叠思考块：「已深度思考 x.xs」；生成中显示「思考中 x.xs」（只这一小块每 100ms 刷新）。
class ThoughtBlock extends StatefulWidget {
  const ThoughtBlock({super.key, required this.message});
  final Message message;
  @override
  State<ThoughtBlock> createState() => _ThoughtBlockState();
}

class _ThoughtBlockState extends State<ThoughtBlock> {
  bool _open = false;
  Timer? _tick;

  bool get _live => widget.message.status == MsgStatus.sending && widget.message.content.isEmpty;

  @override
  void initState() {
    super.initState();
    _sync();
  }

  @override
  void didUpdateWidget(ThoughtBlock old) {
    super.didUpdateWidget(old);
    _sync();
  }

  void _sync() {
    if (_live && _tick == null) {
      _tick = Timer.periodic(const Duration(milliseconds: 100), (_) {
        if (!mounted) return;
        if (!_live) {
          _tick?.cancel();
          _tick = null;
        }
        setState(() {});
      });
    }
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.message.thought!;
    final live = _live;
    final secs = live ? (nowMs() - widget.message.createdAt) / 1000 : t.ms / 1000;
    final label = live ? '思考中 ${secs.toStringAsFixed(1)}s' : '已深度思考 ${secs.toStringAsFixed(1)}s';
    final open = _open || live;
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Pressable(
        scale: 0.98,
        onTap: () => setState(() => _open = !_open),
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: (MediaQuery.sizeOf(context).width * 0.72).clamp(160, 480)),
          child: GlassPanel(
            shape: const GlassShape.rrect(18),
            padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 8),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
              Row(mainAxisSize: MainAxisSize.min, children: [
                Text('✦', style: TextStyle(color: accentOf(context).withValues(alpha: 0.9), fontSize: 13)),
                const SizedBox(width: 6),
                Text(label, style: glassText(context, size: 13, weight: FontWeight.w600, opacity: 0.7)),
                const SizedBox(width: 4),
                AnimatedRotation(
                  turns: open ? 0.5 : 0,
                  duration: const Duration(milliseconds: 200),
                  child: Icon(Icons.expand_more_rounded, size: 18, color: glassFg(context, opacity: 0.55)),
                ),
              ]),
              AnimatedSize(
                duration: const Duration(milliseconds: 220),
                curve: Curves.easeOutCubic,
                alignment: Alignment.topLeft,
                child: open
                    ? Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(t.text, style: glassText(context, size: 14, opacity: 0.72)),
                          for (final s in t.steps)
                            Padding(padding: const EdgeInsets.only(top: 4), child: Text(s, style: glassText(context, size: 12.5, opacity: 0.6))),
                        ]),
                      )
                    : const SizedBox(width: 0),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

class _Reactions extends StatelessWidget {
  const _Reactions({required this.message});
  final Message message;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 3),
        child: Wrap(spacing: 4, children: [
          for (final e in message.reactions.entries)
            GlassPanel(
              shape: const GlassShape.rrect(12),
              shadow: false,
              refract: false,
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              child: Text('${e.key} ${e.value.length > 1 ? e.value.length : ''}'.trim(), style: const TextStyle(fontSize: 13)),
            ),
        ]),
      );
}

/// 右滑回复：只动 transform；超过 64px 松手触发。
class _SwipeToReply extends StatefulWidget {
  const _SwipeToReply({required this.child, required this.onReply});
  final Widget child;
  final VoidCallback onReply;
  @override
  State<_SwipeToReply> createState() => _SwipeToReplyState();
}

class _SwipeToReplyState extends State<_SwipeToReply> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, upperBound: 90, duration: const Duration(milliseconds: 200));
  bool _fired = false;

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onHorizontalDragUpdate: (d) {
        final v = (_c.value + d.delta.dx * 0.7).clamp(0.0, 90.0);
        _c.value = v;
        if (v > 64 && !_fired) {
          _fired = true;
          HapticFeedback.lightImpact();
        }
      },
      onHorizontalDragEnd: (_) {
        if (_fired) widget.onReply();
        _fired = false;
        _c.animateBack(0, curve: Curves.easeOutBack);
      },
      child: AnimatedBuilder(
        animation: _c,
        builder: (context, child) => Stack(children: [
          Positioned(
            left: 14,
            top: 0,
            bottom: 0,
            child: Opacity(
              opacity: (_c.value / 64).clamp(0.0, 1.0),
              child: Center(child: Icon(Icons.reply_rounded, color: glassFg(context, opacity: 0.7))),
            ),
          ),
          Transform.translate(offset: Offset(_c.value, 0), child: child),
        ]),
        child: widget.child,
      ),
    );
  }
}

/// 「对方正在输入 / 思考中」行（列表第 0 项，不活跃时为 0 高度）。
class TypingRow extends StatelessWidget {
  const TypingRow({super.key, required this.state});
  final ConvState state;
  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<LiveTyping>(
      valueListenable: state.typing,
      builder: (context, t, _) {
        if (!t.active) return const SizedBox(height: 4);
        // 已经有正在流式的 live 气泡时不重复显示
        final last = state.messages.lastOrNull;
        if (last != null && last.senderId == t.senderId && last.status == MsgStatus.sending) return const SizedBox(height: 4);
        final ch = context.svc.store.characters[t.senderId];
        return Padding(
          padding: const EdgeInsets.fromLTRB(10, 8, 10, 4),
          child: Row(children: [
            Avatar(avatar: ch?.avatar ?? 'preset:muse', name: ch?.name ?? '', size: 38),
            const SizedBox(width: 8),
            const GlassPanel(
              shape: GlassShape.rrect(20),
              padding: EdgeInsets.symmetric(horizontal: 16, vertical: 13),
              child: _Dots(),
            ),
          ]),
        );
      },
    );
  }
}

class _Dots extends StatefulWidget {
  const _Dots();
  @override
  State<_Dots> createState() => _DotsState();
}

class _DotsState extends State<_Dots> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1100))..repeat();
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final col = glassFg(context, opacity: 0.6);
    return Row(mainAxisSize: MainAxisSize.min, children: [
      for (var i = 0; i < 3; i++)
        AnimatedBuilder(
          animation: _c,
          builder: (_, __) {
            final t = ((_c.value - i * 0.18) % 1.0);
            final y = t < 0.4 ? -4 * (1 - (t / 0.2 - 1).abs()) : 0.0;
            return Transform.translate(
              offset: Offset(0, y),
              child: Container(
                width: 7,
                height: 7,
                margin: const EdgeInsets.symmetric(horizontal: 2.5),
                decoration: BoxDecoration(color: col, shape: BoxShape.circle),
              ),
            );
          },
        ),
    ]);
  }
}
