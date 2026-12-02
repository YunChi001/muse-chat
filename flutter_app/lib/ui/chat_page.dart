/// 聊天页：反向 ListView.builder（新消息在底部、键盘弹出时内容跟着底边走）、
/// 悬浮玻璃顶栏（圆形返回 / ··· 钮）、玻璃输入栏（引用预览、表情面板、+ 媒体、按住说话）。
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:material_ui/material_ui.dart';

import '../core/stickers.dart';
import '../data/chat_store.dart';
import '../data/models.dart';
import '../glass/glass.dart';
import '../services.dart';
import 'common.dart';
import 'media_views.dart';
import 'message_item.dart';
import 'profile_pages.dart';
import 'call_page.dart';
import 'saved_page.dart';
import '../data/extras.dart';
import '../core/actions.dart' show parseWhen;
import '../core/jobs.dart';

class ChatPage extends StatefulWidget {
  const ChatPage({super.key, required this.convId, this.embedded = false});
  final String convId;

  /// 平板双栏右侧：不显示返回钮。
  final bool embedded;

  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> {
  final TextEditingController _text = TextEditingController();
  final FocusNode _focus = FocusNode();
  final ScrollController _scroll = ScrollController();
  final ValueNotifier<double> _composerH = ValueNotifier(70);
  final ValueNotifier<Quote?> _quote = ValueNotifier(null);
  final ValueNotifier<bool> _stickers = ValueNotifier(false);
  final ValueNotifier<bool> _voiceMode = ValueNotifier(false);
  final ValueNotifier<bool> _recording = ValueNotifier(false);
  final VoiceRecorder _rec = VoiceRecorder();
  ConvState? _state;
  late final Services _svc;

  @override
  void initState() {
    super.initState();
    _svc = context.svc;
    _svc.store.openConvId = widget.convId;
    _svc.store.load(widget.convId).then((s) {
      if (!mounted) return;
      setState(() => _state = s);
      _svc.store.markRead(widget.convId);
    });
    final draft = _svc.store.conv(widget.convId)?.draft;
    if (draft != null) _text.text = draft;
    _focus.addListener(() {
      if (_focus.hasFocus) _stickers.value = false;
    });
  }

  @override
  void didUpdateWidget(ChatPage old) {
    super.didUpdateWidget(old);
    if (old.convId != widget.convId) {
      _saveDraft(old.convId);
      _state = null;
      _svc.store.openConvId = widget.convId;
      _svc.store.load(widget.convId).then((s) {
        if (mounted) setState(() => _state = s);
        _svc.store.markRead(widget.convId);
      });
      _text.text = _svc.store.conv(widget.convId)?.draft ?? '';
    }
  }

  void _saveDraft(String convId) {
    final c = _svc.store.conv(convId);
    if (c != null && (c.draft ?? '') != _text.text) {
      c.draft = _text.text.isEmpty ? null : _text.text;
      _svc.store.upsertConversation(c);
    }
  }

  @override
  void dispose() {
    _saveDraft(widget.convId);
    if (_svc.store.openConvId == widget.convId) _svc.store.openConvId = null;
    _text.dispose();
    _focus.dispose();
    _scroll.dispose();
    _rec.dispose();
    super.dispose();
  }

  Conversation? get _conv => _svc.store.conv(widget.convId);

  Future<void> _send({
    MsgType type = MsgType.text,
    String? content,
    List<Attachment> attachments = const [],
    Map<String, Object?> extra = const {},
  }) async {
    final text = content ?? _text.text.trim();
    if (type == MsgType.text && text.isEmpty) return;
    final q = _quote.value;
    final m = Message(
      id: newId('m'),
      convId: widget.convId,
      senderId: 'me',
      type: type,
      content: text,
      createdAt: nowMs(),
      quote: type == MsgType.text ? q : null,
      attachments: attachments,
      extra: extra,
    );
    if (type == MsgType.text) {
      _text.clear();
      _quote.value = null;
    }
    await _svc.store.addMessage(m);
    _jumpToBottom();
    _svc.engine.onUserMessage(widget.convId);
  }

  void _jumpToBottom() {
    if (_scroll.hasClients && _scroll.offset > 0) {
      _scroll.animateTo(
        0,
        duration: const Duration(milliseconds: 260),
        curve: Curves.easeOutCubic,
      );
    }
  }

  void _reply(Message m) {
    _quote.value = Quote(
      id: m.id,
      text: m.content.isEmpty ? previewOf(m) : m.content,
      name: _svc.store.nameOf(m.senderId, _svc.settings.userName),
    );
    _focus.requestFocus();
  }

  Future<void> _retry(Message m) async {
    await _svc.store.removeMessage(m);
    _svc.engine.onUserMessage(widget.convId);
  }

  Future<void> _menu(Message m, Rect rect) async {
    final s = _state;
    if (s == null) return;
    final res = await Navigator.of(context).push<String>(
      _MenuRoute(
        glass: GlassScope.read(context),
        anchor: rect,
        me: m.isMe,
        canRecall: m.isMe && nowMs() - m.createdAt < 2 * 60 * 1000,
        canEdit: m.isMe && m.type == MsgType.text,
        canRegen: !m.isMe && s.messages.lastOrNull?.turnId == m.turnId,
      ),
    );
    if (res == null || !mounted) return;
    if (res.startsWith('react:')) {
      final e = res.substring(6);
      final list = [...(m.reactions[e] ?? const <String>[])];
      list.contains('me') ? list.remove('me') : list.add('me');
      m.reactions = {...m.reactions}..removeWhere((k, v) => k == e);
      if (list.isNotEmpty) m.reactions[e] = list;
      await _svc.store.updateMessage(m);
      return;
    }
    switch (res) {
      case 'copy':
        await Clipboard.setData(ClipboardData(text: m.content));
        if (mounted) toast(context, '已复制');
      case 'quote':
        _reply(m);
      case 'forward':
        await forwardMessage(context, m);
      case 'save':
        final ok = await saveMessage(_svc.store, m, userName: _svc.settings.userName);
        if (mounted) toast(context, ok ? '已收藏' : '已经收藏过了');
      case 'recall':
        m.recalled = true;
        await _svc.store.updateMessage(m);
      case 'edit':
        final t = await promptText(
          context,
          '编辑消息',
          initial: m.content,
          maxLines: 5,
        );
        if (t != null && t.trim().isNotEmpty) {
          m.content = t.trim();
          m.editedAt = nowMs();
          await _svc.store.updateMessage(m);
        }
      case 'delete':
        await _svc.store.removeMessage(m);
      case 'regen':
        final turn = m.turnId;
        for (final x in [
          ...s.messages.where((x) => x.turnId == turn && x.turnId != null),
        ]) {
          await _svc.store.removeMessage(x);
        }
        _svc.engine.onUserMessage(widget.convId);
    }
  }

  Future<void> _more() async {
    final c = _conv;
    if (c == null) return;
    final agent = c.memberIds
        .map((id) => _svc.store.characters[id])
        .whereType<Character>()
        .where((x) => x.agent != null)
        .firstOrNull;
    await showActionSheet(
      context,
      title: c.title,
      actions: [
        if (!c.isGroup)
          SheetAction('查看资料', Icons.person_outline_rounded, () {
            final ch = _svc.store.characters[c.memberIds.first];
            if (ch != null) push(context, CharacterPage(characterId: ch.id));
          }),
        if (agent?.agent?.kind == 'manual') ...[
          SheetAction('复制提示词（给 Agent）', Icons.copy_rounded, () async {
            await Clipboard.setData(
              ClipboardData(
                text: _svc.agents.bridgePrompt(widget.convId, agent!),
              ),
            );
            if (mounted) toast(context, '已复制，粘贴给你的 Agent');
          }),
          SheetAction('粘贴 Agent 的回复', Icons.content_paste_rounded, () async {
            final d = await Clipboard.getData('text/plain');
            final t = d?.text?.trim() ?? '';
            if (t.isEmpty) {
              if (mounted) toast(context, '剪贴板是空的');
              return;
            }
            await _svc.agents.deliverReply(widget.convId, agent!, t);
          }),
        ],
        if (agent?.agent?.kind == 'relay')
          SheetAction('复制邀请提示词', Icons.link_rounded, () async {
            await Clipboard.setData(
              ClipboardData(text: _svc.agents.invitePromptFor(agent!)),
            );
            if (mounted) toast(context, '已复制邀请提示词');
          }),
        SheetAction('定时消息', Icons.schedule_send_outlined, _scheduledList),
        SheetAction(c.pinned ? '取消置顶' : '置顶聊天', Icons.push_pin_outlined, () {
          c.pinned = !c.pinned;
          _svc.store.upsertConversation(c);
        }),
        SheetAction(
          c.muted ? '取消免打扰' : '消息免打扰',
          Icons.notifications_off_outlined,
          () {
            c.muted = !c.muted;
            _svc.store.upsertConversation(c);
          },
        ),
        SheetAction('清空聊天记录', Icons.delete_outline_rounded, () async {
          if (!await confirm(
            context,
            '清空聊天记录？',
            message: '只删除本机记录，不可恢复',
            ok: '清空',
            danger: true,
          ))
            return;
          final s = _state;
          if (s == null) return;
          for (final m in [...s.messages]) {
            await _svc.store.removeMessage(m);
          }
        }, danger: true),
      ],
    );
  }

  /// 定时发送：选时间 → 存起来，到点以「我」发出（见 core/jobs.dart）。
  Future<void> _scheduleSend() async {
    final text = _text.text.trim();
    if (text.isEmpty) return;
    HapticFeedback.mediumImpact();
    final now = DateTime.now();
    DateTime at(int h, int m, {int addDays = 0}) {
      var d = DateTime(now.year, now.month, now.day + addDays, h, m);
      if (!d.isAfter(now)) d = d.add(const Duration(days: 1));
      return d;
    }

    DateTime? picked;
    await showActionSheet(
      context,
      title: '定时发送',
      actions: [
        SheetAction('10 分钟后', Icons.timer_outlined, () => picked = now.add(const Duration(minutes: 10))),
        SheetAction('1 小时后', Icons.schedule_rounded, () => picked = now.add(const Duration(hours: 1))),
        SheetAction('今晚 22:00', Icons.nights_stay_outlined, () => picked = at(22, 0)),
        SheetAction('明早 8:00', Icons.wb_sunny_outlined, () => picked = at(8, 0, addDays: 1)),
        SheetAction('自定义时间…', Icons.edit_calendar_outlined, () => picked = DateTime(0)),
      ],
    );
    if (!mounted || picked == null) return;
    if (picked!.year == 0) {
      final t = await promptText(context, '什么时候发？', hint: '如 明天 9:30、12-25 20:00、2027-01-01 00:00');
      if (t == null || !mounted) return;
      picked = parseWhen(t);
      if (picked == null || !picked!.isAfter(DateTime.now())) {
        toast(context, '没看懂这个时间，或者已经过去了');
        return;
      }
    }
    await scheduleMessage(_svc.store, convId: widget.convId, content: text, at: picked!);
    _text.clear();
    if (mounted) toast(context, '将在 ${_fmtWhen(picked!)} 发送');
  }

  String _fmtWhen(DateTime d) =>
      '${d.month}月${d.day}日 ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

  Future<void> _scheduledList() async {
    final x = _svc.store.extras.scheduled;
    await x.load();
    if (!mounted) return;
    final mine = x.items.where((s) => s.convId == widget.convId).toList();
    if (mine.isEmpty) {
      toast(context, '没有待发送的定时消息（长按发送钮可定时）');
      return;
    }
    await showActionSheet(
      context,
      title: '待发送（点一条取消）',
      actions: [
        for (final s in mine)
          SheetAction('${_fmtWhen(DateTime.fromMillisecondsSinceEpoch(s.at))}  ${s.content}', Icons.cancel_schedule_send_outlined, () async {
            await cancelScheduled(_svc.store, s);
            if (mounted) toast(context, '已取消');
          }),
      ],
    );
  }

  Future<void> _plus() async {
    FocusScope.of(context).unfocus();
    await showActionSheet(
      context,
      actions: [
        SheetAction('相册（图片 / 视频）', Icons.photo_library_outlined, () async {
          try {
            final xs = await pickPhotos();
            if (xs.isNotEmpty)
              await _send(type: MsgType.media, content: '', attachments: xs);
          } catch (e) {
            if (mounted) toast(context, '$e');
          }
        }),
        SheetAction('拍照', Icons.photo_camera_outlined, () async {
          final a = await pickCamera();
          if (a != null)
            await _send(type: MsgType.media, content: '', attachments: [a]);
        }),
        SheetAction('文件', Icons.attach_file_rounded, () async {
          try {
            final a = await pickAnyFile();
            if (a != null)
              await _send(type: MsgType.file, content: '', attachments: [a]);
          } catch (e) {
            if (mounted) toast(context, '$e');
          }
        }),
        if (_svc.music?.current != null)
          SheetAction('分享正在听的歌', Icons.music_note_outlined, () {
            final t = _svc.music!.current!;
            _send(
              type: MsgType.music,
              content:
                  '${t.title}${t.artist.isNotEmpty ? ' - ${t.artist}' : ''}',
            );
          }),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = _state;
    final topH = GlassTopBar.heightOf(context);
    // 返回键：先收起表情面板 / 引用，再退出
    return ValueListenableBuilder<bool>(
      valueListenable: _stickers,
      builder: (context, stickersOpen, child) => PopScope(
        canPop: !stickersOpen,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) _stickers.value = false;
        },
        child: child!,
      ),
      child: _page(s, topH),
    );
  }

  Widget _page(ConvState? s, double topH) {
    return GlassPage(
      child: Stack(
        children: [
          Positioned.fill(
            child: s == null
                ? const SizedBox()
                : ValueListenableBuilder<double>(
                    valueListenable: _composerH,
                    builder: (context, ch, _) {
                      final kb = MediaQuery.viewInsetsOf(context).bottom;
                      final bottom = ch + (kb > 0 ? kb : 0) + 8;
                      return _MessageList(
                        state: s,
                        controller: _scroll,
                        padding: EdgeInsets.only(top: topH + 4, bottom: bottom),
                        onReply: _reply,
                        onMenu: _menu,
                        onRetry: _retry,
                      );
                    },
                  ),
          ),
          Positioned(left: 0, right: 0, top: 0, child: _header()),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: MeasureSize(
              onChange: (sz) => _composerH.value = sz.height,
              // Builder：只有输入栏依赖键盘高度，键盘动画不重建整页
              child: Builder(builder: _composer),
            ),
          ),
        ],
      ),
    );
  }

  Widget _header() {
    return ListenableBuilder(
      listenable: _svc.store,
      builder: (context, _) {
        final c = _conv;
        final ch = c == null || c.isGroup
            ? null
            : _svc.store.characters[c.memberIds.firstOrNull];
        final status = ch?.status;
        final sub = ch?.agent != null
            ? (ch!.agent!.kind == 'relay'
                  ? '中继 Agent · 房间 ${ch.agent!.room}'
                  : '手动桥接')
            : (status != null && !status.expired
                  ? '${status.emoji ?? ''} ${status.label}'.trim()
                  : (ch?.model ?? _svc.settings.model));
        return GlassTopBar(
          showBack: !widget.embedded,
          titleWidget: Row(
            children: [
              if (ch != null) ...[
                Avatar(avatar: ch.avatar, name: ch.name, size: 38),
                const SizedBox(width: 10),
              ],
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      c?.title ?? '',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: glassText(
                        context,
                        size: 17,
                        weight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      c?.isGroup == true ? '${c!.memberIds.length + 1} 人' : sub,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: glassText(context, size: 12, opacity: 0.6),
                    ),
                  ],
                ),
              ),
            ],
          ),
          actions: [
            if (ch != null && ch.agent == null)
              GlassRoundButton(
                icon: Icons.call_outlined,
                tooltip: '语音通话',
                size: 44,
                onTap: () => push(context, CallPage(convId: widget.convId, characterId: ch.id)),
              ),
            GlassRoundButton(
              icon: Icons.more_horiz_rounded,
              tooltip: '更多',
              size: 44,
              onTap: _more,
            ),
          ],
        );
      },
    );
  }

  Widget _composer(BuildContext context) {
    final kb = MediaQuery.viewInsetsOf(context).bottom;
    final safe = MediaQuery.paddingOf(context).bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(10, 6, 10, (kb > 0 ? kb : safe) + 8),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ValueListenableBuilder<Quote?>(
            valueListenable: _quote,
            builder: (context, q, _) => q == null
                ? const SizedBox()
                : Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: GlassPanel(
                      shape: const GlassShape.rrect(16),
                      padding: const EdgeInsets.fromLTRB(14, 8, 6, 8),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              '回复 ${q.name}：${q.text}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: glassText(context, size: 13, opacity: 0.7),
                            ),
                          ),
                          GlassRoundButton(
                            icon: Icons.close_rounded,
                            size: 28,
                            tooltip: '取消引用',
                            onTap: () => _quote.value = null,
                          ),
                        ],
                      ),
                    ),
                  ),
          ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              ValueListenableBuilder<bool>(
                valueListenable: _voiceMode,
                builder: (context, v, _) => GlassRoundButton(
                  icon: v
                      ? Icons.keyboard_alt_outlined
                      : Icons.mic_none_rounded,
                  tooltip: v ? '键盘' : '语音',
                  size: 46,
                  onTap: () {
                    _voiceMode.value = !v;
                    if (!v) FocusScope.of(context).unfocus();
                  },
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: ValueListenableBuilder<bool>(
                  valueListenable: _voiceMode,
                  builder: (context, v, _) => v ? _holdToTalk() : _input(),
                ),
              ),
              const SizedBox(width: 8),
              GlassRoundButton(
                icon: Icons.emoji_emotions_outlined,
                tooltip: '表情',
                size: 46,
                onTap: () {
                  FocusScope.of(context).unfocus();
                  _stickers.value = !_stickers.value;
                },
              ),
              const SizedBox(width: 8),
              ListenableBuilder(
                listenable: _text,
                builder: (context, _) => _text.text.trim().isEmpty
                    ? GlassRoundButton(
                        icon: Icons.add_rounded,
                        tooltip: '更多',
                        size: 46,
                        onTap: _plus,
                      )
                    : Pressable(
                        onTap: _send,
                        // 长按发送：定时发送
                        onLongPress: _scheduleSend,
                        child: GlassPanel(
                          shape: const GlassShape.circle(),
                          width: 46,
                          height: 46,
                          tint: accentOf(context).withValues(alpha: 0.7),
                          child: const Center(
                            child: Icon(
                              Icons.arrow_upward_rounded,
                              color: Color(0xFFFFFFFF),
                              size: 24,
                            ),
                          ),
                        ),
                      ),
              ),
            ],
          ),
          ValueListenableBuilder<bool>(
            valueListenable: _stickers,
            builder: (context, open, _) => AnimatedSwitcher(
              duration: const Duration(milliseconds: 200),
              transitionBuilder: (c, a) => FadeTransition(
                opacity: a,
                child: SlideTransition(
                  position: Tween(
                    begin: const Offset(0, 0.1),
                    end: Offset.zero,
                  ).animate(a),
                  child: c,
                ),
              ),
              child: open
                  ? _StickerPanel(
                      onPick: (name, glyph) =>
                          _send(type: MsgType.sticker, content: name),
                      onPickImage: (st) {
                        st.usedAt = nowMs();
                        _svc.store.extras.stickers.touch();
                        _send(type: MsgType.sticker, content: st.name, extra: {'path': st.path});
                      },
                    )
                  : const SizedBox(key: ValueKey(0)),
            ),
          ),
        ],
      ),
    );
  }

  Widget _input() => GlassPanel(
    mode: GlassMode.overlay,
    shape: const GlassShape.rrect(23),
    padding: const EdgeInsets.symmetric(horizontal: 16),
    child: ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 46),
      child: Center(
        child: TextField(
          controller: _text,
          focusNode: _focus,
          minLines: 1,
          maxLines: 5,
          cursorColor: accentOf(context),
          textInputAction: _svc.settings.enterToSend
              ? TextInputAction.send
              : TextInputAction.newline,
          onSubmitted: (_) => _send(),
          style: glassText(context, size: 16),
          decoration: InputDecoration(
            border: InputBorder.none,
            isDense: true,
            contentPadding: const EdgeInsets.symmetric(vertical: 12),
            hintText: '说点什么…',
            hintStyle: glassText(context, size: 16, opacity: 0.45),
          ),
        ),
      ),
    ),
  );

  Widget _holdToTalk() => GestureDetector(
    onLongPressStart: (_) async {
      HapticFeedback.mediumImpact();
      final ok = await _rec.start();
      if (!ok) {
        if (mounted) toast(context, '需要麦克风权限');
        return;
      }
      _recording.value = true;
    },
    onLongPressEnd: (d) async {
      final cancel = d.localPosition.dy < -60;
      _recording.value = false;
      final a = await _rec.stop(cancel: cancel);
      if (a != null)
        await _send(type: MsgType.voice, content: '', attachments: [a]);
    },
    child: ValueListenableBuilder<bool>(
      valueListenable: _recording,
      builder: (context, rec, _) => GlassPanel(
        shape: const GlassShape.rrect(23),
        height: 46,
        tint: rec ? accent2Of(context).withValues(alpha: 0.35) : null,
        child: Center(
          child: Text(
            rec ? '松开发送 · 上滑取消' : '按住说话',
            style: glassText(context, size: 15, weight: FontWeight.w600),
          ),
        ),
      ),
    ),
  );
}

class _MessageList extends StatefulWidget {
  const _MessageList({
    required this.state,
    required this.controller,
    required this.padding,
    required this.onReply,
    required this.onMenu,
    required this.onRetry,
  });
  final ConvState state;
  final ScrollController controller;
  final EdgeInsets padding;
  final void Function(Message) onReply;
  final void Function(Message, Rect) onMenu;
  final void Function(Message) onRetry;

  @override
  State<_MessageList> createState() => _MessageListState();
}

/// 子项委托只在消息列表结构变化（ConvState 通知）时换新。
/// 键盘弹出 / 输入栏变高只改 [padding]：同一个委托实例 → 框架不重建任何气泡，
/// 只做一次 sliver 重排（原先每个键盘动画帧都把可见气泡全部重建一遍）。
class _MessageListState extends State<_MessageList> {
  SliverChildBuilderDelegate? _delegate;

  @override
  void initState() {
    super.initState();
    widget.state.addListener(_onChanged);
  }

  @override
  void didUpdateWidget(_MessageList old) {
    super.didUpdateWidget(old);
    if (old.state != widget.state) {
      old.state.removeListener(_onChanged);
      widget.state.addListener(_onChanged);
      _delegate = null;
    }
  }

  @override
  void dispose() {
    widget.state.removeListener(_onChanged);
    super.dispose();
  }

  void _onChanged() => setState(() => _delegate = null);

  SliverChildBuilderDelegate _build() {
    final state = widget.state;
    final msgs = state.messages;
    final n = msgs.length;
    return SliverChildBuilderDelegate(
      (context, i) {
        if (i == 0) return TypingRow(state: state);
        final idx = n - i;
        final m = msgs[idx];
        final prev = idx > 0 ? msgs[idx - 1] : null;
        final showTime =
            prev == null || m.createdAt - prev.createdAt > 5 * 60 * 1000;
        final showAvatar =
            showTime || prev.senderId != m.senderId || prev.isSystem;
        return MessageItem(
          key: ValueKey<String>(m.id),
          state: state,
          message: m,
          showAvatar: showAvatar,
          showTime: showTime,
          onReply: widget.onReply,
          onMenu: widget.onMenu,
          onRetry: widget.onRetry,
        );
      },
      childCount: n + 1,
      // 用 id 做 key：新消息插到底部时已有气泡的 State（思考块展开等）不丢
      findChildIndexCallback: (key) {
        if (key is ValueKey<String>) {
          final i = msgs.indexWhere((m) => m.id == key.value);
          return i == -1 ? null : n - i;
        }
        return null;
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListView.custom(
      controller: widget.controller,
      reverse: true,
      padding: widget.padding,
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      physics: const BouncingScrollPhysics(
        parent: AlwaysScrollableScrollPhysics(),
      ),
      childrenDelegate: _delegate ??= _build(),
    );
  }
}

class _StickerPanel extends StatefulWidget {
  const _StickerPanel({required this.onPick, required this.onPickImage});
  final void Function(String name, String glyph) onPick;
  final void Function(CustomSticker s) onPickImage;
  @override
  State<_StickerPanel> createState() => _StickerPanelState();
}

class _StickerPanelState extends State<_StickerPanel> {
  int _tab = 0;
  @override
  Widget build(BuildContext context) {
    return Padding(
      key: const ValueKey(1),
      padding: const EdgeInsets.only(top: 8),
      child: GlassPanel(
        shape: const GlassShape.rrect(24),
        padding: const EdgeInsets.all(10),
        child: SizedBox(
          height: 230,
          child: Column(
            children: [
              GlassSegmented<int>(
                values: const [0, 1, 2],
                labels: const ['团子', '颜文字', '我的'],
                selected: _tab,
                onChanged: (v) => setState(() => _tab = v),
              ),
              const SizedBox(height: 8),
              Expanded(
                child: _tab == 2
                    ? _MyStickers(onPick: widget.onPickImage)
                    : _tab == 0
                    ? GridView.count(
                        crossAxisCount: 5,
                        mainAxisSpacing: 6,
                        crossAxisSpacing: 6,
                        children: [
                          for (final s in kBuiltinStickers)
                            Pressable(
                              onTap: () => widget.onPick(s.name, s.glyph),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    s.glyph,
                                    style: const TextStyle(fontSize: 30),
                                  ),
                                  Text(
                                    s.name,
                                    style: glassText(
                                      context,
                                      size: 11,
                                      opacity: 0.6,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                        ],
                      )
                    : GridView.count(
                        crossAxisCount: 3,
                        childAspectRatio: 2.4,
                        mainAxisSpacing: 6,
                        crossAxisSpacing: 6,
                        children: [
                          for (final k in kKaomoji)
                            Pressable(
                              onTap: () => context
                                  .findAncestorStateOfType<_ChatPageState>()
                                  ?._send(content: k),
                              child: Center(
                                child: Text(
                                  k,
                                  maxLines: 1,
                                  style: glassText(context, size: 14),
                                ),
                              ),
                            ),
                        ],
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// 「我的」图片表情：网格 + 末尾「＋」从相册添加（复制进应用目录、起个名字，角色也能用这个名字发）。
class _MyStickers extends StatefulWidget {
  const _MyStickers({required this.onPick});
  final void Function(CustomSticker s) onPick;
  @override
  State<_MyStickers> createState() => _MyStickersState();
}

class _MyStickersState extends State<_MyStickers> {
  @override
  void initState() {
    super.initState();
    context.svc.store.extras.stickers.load();
  }

  Future<void> _add() async {
    final x = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 512, maxHeight: 512, imageQuality: 90);
    if (x == null || !mounted) return;
    final name = await promptText(context, '给表情起个名字', hint: '如 摸摸头、委屈（角色按名字发）');
    if (name == null || !mounted) return;
    final dir = Directory('${(await getApplicationDocumentsDirectory()).path}/stickers');
    await dir.create(recursive: true);
    final ext = x.path.toLowerCase().endsWith('.gif') ? '.gif' : x.path.toLowerCase().endsWith('.png') ? '.png' : '.jpg';
    final dst = '${dir.path}/${newId('st')}$ext';
    await File(x.path).copy(dst);
    if (!mounted) return;
    await context.svc.store.extras.stickers.add(CustomSticker(id: newId('st'), path: dst, name: name.trim().isEmpty ? '表情' : name.trim(), usedAt: nowMs()));
  }

  @override
  Widget build(BuildContext context) {
    final list = context.svc.store.extras.stickers;
    return ListenableBuilder(
      listenable: list,
      builder: (context, _) {
        final items = [...list.items]..sort((a, b) => b.usedAt.compareTo(a.usedAt));
        return GridView.builder(
          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 4, mainAxisSpacing: 8, crossAxisSpacing: 8),
          itemCount: items.length + 1,
          itemBuilder: (context, i) {
            if (i == items.length) {
              return Center(child: GlassRoundButton(icon: Icons.add_photo_alternate_outlined, size: 52, tooltip: '添加表情', onTap: _add));
            }
            final st = items[i];
            return Pressable(
              onTap: () => widget.onPick(st),
              onLongPress: () async {
                if (await confirm(context, '删除表情「${st.name}」？', ok: '删除', danger: true) && context.mounted) {
                  await context.svc.store.extras.stickers.removeWhere((e) => e.id == st.id);
                }
              },
              child: ClipRRect(
                borderRadius: BorderRadius.circular(12),
                // 缩略图按格子尺寸解码（不按原图）
                child: Image.file(File(st.path), fit: BoxFit.cover, cacheWidth: 200, errorBuilder: (_, _, _) => const SizedBox()),
              ),
            );
          },
        );
      },
    );
  }
}

/// 长按菜单：表情回应 + 操作；从被按的气泡附近弹出（opacity + scale）。
class _MenuRoute extends PopupRoute<String> {
  _MenuRoute({
    required this.glass,
    required this.anchor,
    required this.me,
    required this.canRecall,
    required this.canEdit,
    required this.canRegen,
  });
  final GlassController glass;
  final Rect anchor;
  final bool me, canRecall, canEdit, canRegen;

  @override
  Color? get barrierColor => const Color(0x22100A1E);
  @override
  bool get barrierDismissible => true;
  @override
  String? get barrierLabel => '关闭菜单';
  @override
  Duration get transitionDuration => const Duration(milliseconds: 200);

  @override
  Widget buildPage(
    BuildContext context,
    Animation<double> a,
    Animation<double> sa,
  ) {
    final size = MediaQuery.sizeOf(context);
    const menuH = 340.0;
    final below = anchor.bottom + menuH < size.height - 40;
    final top = below
        ? anchor.bottom + 6
        : (anchor.top - menuH - 6).clamp(40.0, size.height - menuH);
    final items = <(String, IconData, String)>[
      ('复制', Icons.copy_rounded, 'copy'),
      ('引用', Icons.format_quote_rounded, 'quote'),
      ('转发', Icons.forward_rounded, 'forward'),
      ('收藏', Icons.bookmark_border_rounded, 'save'),
      if (canEdit) ('编辑', Icons.edit_outlined, 'edit'),
      if (canRecall) ('撤回', Icons.undo_rounded, 'recall'),
      if (canRegen) ('重新生成', Icons.autorenew_rounded, 'regen'),
      ('删除', Icons.delete_outline_rounded, 'delete'),
    ];
    return GlassScope(
      controller: glass,
      child: Stack(
        children: [
          Positioned(
            top: top,
            left: me ? null : 56,
            right: me ? 56 : null,
            child: FadeTransition(
              opacity: a,
              child: ScaleTransition(
                scale: Tween(begin: 0.92, end: 1.0).animate(
                  CurvedAnimation(parent: a, curve: Curves.easeOutBack),
                ),
                alignment: me ? Alignment.topRight : Alignment.topLeft,
                child: Column(
                  crossAxisAlignment: me
                      ? CrossAxisAlignment.end
                      : CrossAxisAlignment.start,
                  children: [
                    GlassPanel(
                      shape: const GlassShape.rrect(24),
                      emphasis: 0.5,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 6,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          for (final e in const [
                            '❤️',
                            '😂',
                            '😮',
                            '😢',
                            '👍',
                            '🙏',
                          ])
                            Pressable(
                              onTap: () =>
                                  Navigator.of(context).pop('react:$e'),
                              child: Padding(
                                padding: const EdgeInsets.all(6),
                                child: Text(
                                  e,
                                  style: const TextStyle(fontSize: 24),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                    GlassPanel(
                      shape: const GlassShape.rrect(20),
                      emphasis: 0.55,
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: IntrinsicWidth(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            for (final it in items)
                              Pressable(
                                scale: 0.97,
                                onTap: () => Navigator.of(context).pop(it.$3),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 18,
                                    vertical: 10,
                                  ),
                                  child: Row(
                                    children: [
                                      Icon(
                                        it.$2,
                                        size: 19,
                                        color: it.$3 == 'delete'
                                            ? const Color(0xFFE5546F)
                                            : glassFg(context),
                                      ),
                                      const SizedBox(width: 12),
                                      Text(
                                        it.$1,
                                        style: glassText(context, size: 15)
                                            .copyWith(
                                              color: it.$3 == 'delete'
                                                  ? const Color(0xFFE5546F)
                                                  : null,
                                            ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// 给其它页面用：打开某个会话。
Future<void> openChat(BuildContext context, String convId) =>
    push(context, ChatPage(convId: convId));

/// 延迟执行，避免在 build 中改状态
void later(VoidCallback f) => scheduleMicrotask(f);
