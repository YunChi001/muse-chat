/// 角色资料 / 编辑、我的资料（头像、签名、状态）、邀请 AI、一起听歌。
library;


import 'dart:async';
import 'dart:io';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../core/relay.dart';
import '../data/chat_store.dart';
import '../data/models.dart';
import '../glass/glass.dart';
import '../services.dart';
import '../music/lrc.dart';
import '../music/music.dart';
import 'avatar_crop.dart';
import 'chat_page.dart';
import 'common.dart';

/// 选图 → 裁剪页（双指缩放、圆形取景）→ 512px PNG 头像路径。取消返回 null。
Future<String?> pickAvatar(BuildContext context) async {
  final x = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 2048, maxHeight: 2048, imageQuality: 95);
  if (x == null || !context.mounted) return null;
  return Navigator.of(context).push<String>(glassRoute(AvatarCropPage(path: x.path)));
}

/// 页面内容：顶栏下方的可滚动列表。
class _Body extends StatelessWidget {
  const _Body({
    required this.title,
    required this.children,
    this.actions = const [],
  });
  final String title;
  final List<Widget> children;
  final List<Widget> actions;
  @override
  Widget build(BuildContext context) {
    final kb = MediaQuery.viewInsetsOf(context).bottom;
    return GlassPage(
      child: Stack(
        children: [
          Positioned.fill(
            child: ListView.builder(
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              padding: EdgeInsets.fromLTRB(
                14,
                GlassTopBar.heightOf(context) + 4,
                14,
                MediaQuery.paddingOf(context).bottom + 24 + kb,
              ),
              itemCount: children.length,
              itemBuilder: (context, i) => children[i],
            ),
          ),
          Positioned(
            left: 0,
            right: 0,
            top: 0,
            child: GlassTopBar(title: title, actions: actions),
          ),
        ],
      ),
    );
  }
}

class CharacterPage extends StatelessWidget {
  const CharacterPage({super.key, required this.characterId});
  final String characterId;
  @override
  Widget build(BuildContext context) {
    final svc = context.svc;
    return ListenableBuilder(
      listenable: svc.store,
      builder: (context, _) {
        final c = svc.store.characters[characterId];
        if (c == null) return const GlassPage(child: SizedBox());
        return _Body(
          title: c.name,
          actions: [
            GlassRoundButton(
              icon: Icons.more_horiz_rounded,
              tooltip: '更多',
              onTap: () => showActionSheet(
                context,
                actions: [
                  SheetAction(
                    '编辑角色',
                    Icons.edit_outlined,
                    () => push(context, CharacterEditPage(character: c)),
                  ),
                  if (!c.builtin)
                    SheetAction('删除角色', Icons.delete_outline_rounded, () async {
                      if (!await confirm(
                        context,
                        '删除 ${c.name}？',
                        message: '和 TA 的单聊记录也会删除',
                        ok: '删除',
                        danger: true,
                      ))
                        return;
                      svc.agents.disconnect(c.id);
                      await svc.store.deleteCharacter(c.id);
                      if (context.mounted) Navigator.of(context).pop();
                    }, danger: true),
                ],
              ),
            ),
          ],
          children: [
            GlassPanel(
              padding: const EdgeInsets.all(20),
              child: Column(
                children: [
                  Avatar(avatar: c.avatar, name: c.name, size: 84),
                  const SizedBox(height: 12),
                  Text(
                    c.name,
                    style: glassText(
                      context,
                      size: 24,
                      weight: FontWeight.w800,
                    ),
                  ),
                  if (c.status != null && !c.status!.expired)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        '${c.status!.emoji ?? ''} ${c.status!.label}',
                        style: glassText(context, size: 14, opacity: 0.7),
                      ),
                    ),
                  if ((c.signature ?? '').isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(
                        c.signature!,
                        textAlign: TextAlign.center,
                        style: glassText(context, size: 14, opacity: 0.6),
                      ),
                    ),
                  const SizedBox(height: 16),
                  GlassPillButton(
                    label: '发消息',
                    icon: Icons.chat_bubble_outline_rounded,
                    accent: true,
                    onTap: () async {
                      final conv = await svc.store.directWith(c);
                      if (context.mounted) await openChat(context, conv.id);
                    },
                  ),
                ],
              ),
            ),
            if (c.agent != null) ...[
              const SectionLabel('Agent 接入'),
              GlassTile(
                title: c.agent!.kind == 'relay'
                    ? '中继 · ${normalizeBase(c.agent!.base)}'
                    : '手动桥接',
                subtitle: c.agent!.kind == 'relay'
                    ? '房间码 ${c.agent!.room}（点我复制邀请提示词）'
                    : '在聊天页「···」里复制提示词 / 粘贴回复',
                onTap: c.agent!.kind == 'relay'
                    ? () async {
                        await Clipboard.setData(
                          ClipboardData(text: svc.agents.invitePromptFor(c)),
                        );
                        if (context.mounted) toast(context, '已复制邀请提示词');
                      }
                    : null,
              ),
            ],
            if (c.persona.isNotEmpty) ...[
              const SectionLabel('人设'),
              GlassPanel(
                padding: const EdgeInsets.all(16),
                child: Text(
                  c.persona,
                  style: glassText(context, size: 14, opacity: 0.8),
                ),
              ),
            ],
            const SectionLabel('TA 记得的事'),
            FutureBuilder<List<MemoryItem>>(
              future: svc.store.memories(c.id),
              builder: (context, snap) {
                final items = snap.data ?? const [];
                if (items.isEmpty)
                  return GlassPanel(
                    padding: const EdgeInsets.all(16),
                    child: Text(
                      '还没有记忆，多聊聊吧',
                      style: glassText(context, size: 14, opacity: 0.6),
                    ),
                  );
                return GlassPanel(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      for (final m in items)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Text(
                            '${m.kind == 'summary' ? '📝' : '·'} ${m.content}',
                            style: glassText(context, size: 14, opacity: 0.8),
                          ),
                        ),
                    ],
                  ),
                );
              },
            ),
          ],
        );
      },
    );
  }
}

class CharacterEditPage extends StatefulWidget {
  const CharacterEditPage({super.key, this.character});
  final Character? character;
  @override
  State<CharacterEditPage> createState() => _CharacterEditPageState();
}

class _CharacterEditPageState extends State<CharacterEditPage> {
  late final Character _c =
      widget.character ??
      Character(
        id: newId('ch'),
        name: '',
        createdAt: nowMs(),
        avatar: 'preset:muse',
      );
  late final _name = TextEditingController(text: _c.name);
  late final _persona = TextEditingController(
    text: _c.persona.isEmpty && widget.character == null
        ? '【名字】，【年龄】岁，【身份/职业】。喜欢【爱好】，讨厌【讨厌的东西】。性格【性格关键词】，有自己的小脾气和生活。对对方真心在意，会记住对方说过的事。'
        : _c.persona,
  );
  late final _style = TextEditingController(text: _c.style);
  late final _rel = TextEditingController(text: _c.relationship);
  late final _greet = TextEditingController(text: _c.greeting);
  late final _sig = TextEditingController(text: _c.signature ?? '');
  late final _model = TextEditingController(text: _c.model ?? '');
  late String _avatar = _c.avatar;

  Future<void> _save() async {
    final svc = context.svc;
    if (_name.text.trim().isEmpty) {
      toast(context, '先起个名字');
      return;
    }
    _c
      ..name = _name.text.trim()
      ..persona = _persona.text.trim()
      ..style = _style.text.trim()
      ..relationship = _rel.text.trim()
      ..greeting = _greet.text.trim()
      ..signature = _sig.text.trim().isEmpty ? null : _sig.text.trim()
      ..model = _model.text.trim().isEmpty ? null : _model.text.trim()
      ..avatar = _avatar;
    await svc.store.upsertCharacter(_c);
    if (widget.character == null) {
      final conv = await svc.store.directWith(_c);
      final lines = _c.greeting
          .split('\n')
          .where((e) => e.trim().isNotEmpty)
          .toList();
      for (var i = 0; i < lines.length; i++) {
        await svc.store.addMessage(
          Message(
            id: newId('m'),
            convId: conv.id,
            senderId: _c.id,
            content: lines[i],
            createdAt: nowMs() + i,
          ),
        );
      }
    }
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    return _Body(
      title: widget.character == null ? '新建角色' : '编辑角色',
      actions: [
        GlassRoundButton(
          icon: Icons.check_rounded,
          tooltip: '保存',
          onTap: _save,
        ),
      ],
      children: [
        Center(
          child: Pressable(
            onTap: () async {
              final p = await pickAvatar(context);
              if (p != null) setState(() => _avatar = p);
            },
            child: Avatar(
              avatar: _avatar,
              name: _name.text.isEmpty ? '新' : _name.text,
              size: 84,
            ),
          ),
        ),
        const SizedBox(height: 14),
        GlassField(controller: _name, label: '名字', hint: '比如：星瞳'),
        const SizedBox(height: 12),
        GlassField(controller: _sig, label: '个性签名'),
        const SizedBox(height: 12),
        GlassField(controller: _rel, label: '和你的关系', hint: '无话不谈的好朋友'),
        const SizedBox(height: 12),
        GlassField(controller: _persona, label: '人设', maxLines: 6, minLines: 3),
        const SizedBox(height: 12),
        GlassField(
          controller: _style,
          label: '说话风格',
          maxLines: 4,
          minLines: 2,
          hint: '短句、口语、一次 1~4 条',
        ),
        const SizedBox(height: 12),
        GlassField(controller: _greet, label: '开场白（每行一条气泡）', maxLines: 3),
        const SizedBox(height: 12),
        GlassField(controller: _model, label: '单独使用的模型（可空）', hint: '留空则用全局模型'),
        const SizedBox(height: 18),
        GlassPillButton(label: '保存', accent: true, expand: true, onTap: _save),
      ],
    );
  }
}

class MyProfilePage extends StatefulWidget {
  const MyProfilePage({super.key});
  @override
  State<MyProfilePage> createState() => _MyProfilePageState();
}

class _MyProfilePageState extends State<MyProfilePage> {
  late final _name = TextEditingController(text: context.svc.settings.userName);
  late final _sig = TextEditingController(text: context.svc.settings.signature);

  @override
  void dispose() {
    final s = context.svc.settings;
    s.userName = _name.text;
    s.signature = _sig.text.trim();
    super.dispose();
  }

  Future<void> _status() async {
    final s = context.svc.settings;
    const opts = [
      ('online', '🟢', '在线'),
      ('busy', '⛔', '忙碌'),
      ('music', '🎧', '听歌中'),
      ('away', '🌙', '离开'),
      ('custom', '💭', '自定义…'),
    ];
    await showActionSheet(
      context,
      title: '设置状态',
      actions: [
        for (final o in opts)
          SheetAction('${o.$2}  ${o.$3}', Icons.circle_outlined, () async {
            var text = o.$3;
            if (o.$1 == 'custom') {
              final t = await promptText(context, '自定义状态', hint: '比如：在图书馆');
              if (t == null || t.trim().isEmpty) return;
              text = t.trim();
            }
            s.status = UserStatus(
              kind: o.$1,
              emoji: o.$2,
              text: o.$1 == 'online' ? null : text,
              until: o.$1 == 'online' ? null : nowMs() + 4 * 3600 * 1000,
            );
          }),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = context.svc.settings;
    return ListenableBuilder(
      listenable: s,
      builder: (context, _) => _Body(
        title: '我的资料',
        children: [
          Center(
            child: Pressable(
              onTap: () async {
                final p = await pickAvatar(context);
                if (p != null) s.userAvatar = p;
              },
              child: Avatar(avatar: s.userAvatar, name: s.userName, size: 96),
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(top: 8, bottom: 14),
            child: Center(
              child: Text(
                '点头像更换',
                style: glassText(context, size: 12, opacity: 0.55),
              ),
            ),
          ),
          GlassField(controller: _name, label: '昵称（TA 会这样叫你）'),
          const SizedBox(height: 12),
          GlassField(controller: _sig, label: '个性签名'),
          const SizedBox(height: 12),
          GlassTile(
            title: '状态',
            subtitle: '${s.status.emoji ?? '🟢'} ${s.status.label}',
            onTap: _status,
          ),
        ],
      ),
    );
  }
}

class InviteAgentPage extends StatefulWidget {
  const InviteAgentPage({super.key});
  @override
  State<InviteAgentPage> createState() => _InviteAgentPageState();
}

class _InviteAgentPageState extends State<InviteAgentPage> {
  final _name = TextEditingController(text: 'Muse');
  final _relay = TextEditingController(text: kDefaultRelay);
  final _link = TextEditingController();
  String _kind = 'relay';

  Future<void> _create() async {
    final svc = context.svc;
    final c = await svc.agents.create(
      name: _name.text,
      kind: _kind,
      base: _relay.text,
    );
    if (_kind == 'relay')
      await Clipboard.setData(
        ClipboardData(text: svc.agents.invitePromptFor(c)),
      );
    final conv = await svc.store.directWith(c);
    if (!mounted) return;
    toast(context, _kind == 'relay' ? '已创建，邀请提示词已复制' : '已创建，在聊天页「···」里桥接');
    Navigator.of(context).pop();
    await openChat(context, conv.id);
  }

  Future<void> _join() async {
    final p = parseInviteLink(_link.text);
    if (p == null) {
      toast(context, '不是有效的邀请链接');
      return;
    }
    final svc = context.svc;
    final c = await svc.agents.create(
      name: p.name ?? 'Agent',
      kind: 'relay',
      base: p.base,
    );
    c.agent!.room = p.room;
    await svc.store.upsertCharacter(c);
    svc.agents.disconnect(c.id);
    svc.agents.connect(c);
    final conv = await svc.store.directWith(c);
    if (mounted) await openChat(context, conv.id);
  }

  @override
  Widget build(BuildContext context) {
    return _Body(
      title: '邀请 AI',
      children: [
        GlassPanel(
          padding: const EdgeInsets.all(16),
          child: Text(
            '让你自己的个人 Agent（不能填 API Key 的那种）加入聊天：\n· 中继：Agent 只要会发 HTTP，用房间码收发消息（默认免费的 ntfy.sh）\n· 手动桥接：Agent 不能上网时，复制提示词给它、再把回复粘贴回来',
            style: glassText(context, size: 14, opacity: 0.75),
          ),
        ),
        const SizedBox(height: 14),
        GlassSegmented<String>(
          values: const ['relay', 'manual'],
          labels: const ['中继', '手动桥接'],
          selected: _kind,
          onChanged: (v) => setState(() => _kind = v),
        ),
        const SizedBox(height: 14),
        GlassField(controller: _name, label: 'Agent 名字'),
        if (_kind == 'relay') ...[
          const SizedBox(height: 12),
          GlassField(controller: _relay, label: '中继服务器（ntfy 兼容）'),
        ],
        const SizedBox(height: 16),
        GlassPillButton(
          label: _kind == 'relay' ? '创建并复制邀请提示词' : '创建',
          accent: true,
          expand: true,
          onTap: _create,
        ),
        const SectionLabel('已有邀请链接'),
        GlassField(controller: _link, hint: 'musechat://join?room=…'),
        const SizedBox(height: 10),
        GlassPillButton(label: '加入', expand: true, onTap: _join),
      ],
    );
  }
}

class MusicPage extends StatelessWidget {
  const MusicPage({super.key});
  @override
  Widget build(BuildContext context) {
    final m = context.svc.music;
    if (m == null) {
      return _Body(
        title: '一起听歌',
        children: [
          GlassPanel(
            padding: const EdgeInsets.all(16),
            child: Text(
              '系统媒体服务没有启动成功，重启 App 再试试',
              style: glassText(context, size: 14),
            ),
          ),
        ],
      );
    }
    return ListenableBuilder(
      listenable: m,
      builder: (context, _) {
        final cur = m.current;
        return _Body(
          title: '一起听歌',
          actions: [
            GlassRoundButton(
              icon: Icons.library_add_outlined,
              tooltip: '导入音乐',
              onTap: () async {
                final r = await openFiles(
                  acceptedTypeGroups: const [
                    XTypeGroup(
                      label: '音频',
                      mimeTypes: ['audio/*'],
                      extensions: ['mp3', 'm4a', 'aac', 'flac', 'wav', 'ogg', 'lrc'],
                    ),
                  ],
                );
                // 同名 .lrc 一起选上就自动挂歌词（「歌名 - 歌手.mp3」+「歌名 - 歌手.lrc」）
                String base(String n) => n.contains('.') ? n.substring(0, n.lastIndexOf('.')) : n;
                final byBase = <String, Track>{};
                for (final f in r.where((f) => !f.name.toLowerCase().endsWith('.lrc'))) {
                  byBase[base(f.name)] = await m.importFile(f.path, f.name);
                }
                for (final f in r.where((f) => f.name.toLowerCase().endsWith('.lrc'))) {
                  final t = byBase[base(f.name)] ?? (m.current != null && byBase.isEmpty ? m.current : null);
                  if (t != null) await m.attachLyrics(t, f.path);
                }
              },
            ),
          ],
          children: [
            GlassPanel(
              padding: const EdgeInsets.all(20),
              child: Column(
                children: [
                  Container(
                    width: 120,
                    height: 120,
                    decoration: const BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: SweepGradient(
                        colors: [
                          Color(0xFF221B33),
                          Color(0xFF4B3D70),
                          Color(0xFF221B33),
                          Color(0xFF6B5A9A),
                          Color(0xFF221B33),
                        ],
                      ),
                    ),
                    child: const Center(
                      child: Icon(
                        Icons.music_note_rounded,
                        color: Color(0xDDFFFFFF),
                        size: 40,
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    cur?.title ?? '还没有在播放',
                    style: glassText(
                      context,
                      size: 20,
                      weight: FontWeight.w800,
                    ),
                  ),
                  if (cur != null && cur.artist.isNotEmpty)
                    Text(
                      cur.artist,
                      style: glassText(context, size: 14, opacity: 0.65),
                    ),
                  if (cur != null) LyricsView(key: ValueKey(cur.id + (cur.lrcPath ?? '')), music: m, track: cur),
                  const SizedBox(height: 10),
                  StreamBuilder<Duration>(
                    stream: m.player.positionStream,
                    builder: (context, snap) {
                      final pos = snap.data ?? Duration.zero;
                      final dur = m.player.duration ?? Duration.zero;
                      final max = dur.inMilliseconds <= 0
                          ? 1.0
                          : dur.inMilliseconds.toDouble();
                      return GlassSlider(
                        value: pos.inMilliseconds.clamp(0, max).toDouble(),
                        min: 0,
                        max: max,
                        onChanged: (v) =>
                            m.handler.seek(Duration(milliseconds: v.round())),
                      );
                    },
                  ),
                  const SizedBox(height: 12),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      GlassRoundButton(
                        icon: Icons.skip_previous_rounded,
                        tooltip: '上一首',
                        onTap: m.prev,
                      ),
                      const SizedBox(width: 18),
                      GlassRoundButton(
                        icon: m.playing
                            ? Icons.pause_rounded
                            : Icons.play_arrow_rounded,
                        size: 62,
                        tooltip: '播放/暂停',
                        onTap: m.toggle,
                      ),
                      const SizedBox(width: 18),
                      GlassRoundButton(
                        icon: Icons.skip_next_rounded,
                        tooltip: '下一首',
                        onTap: m.next,
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SectionLabel('歌单'),
            if (m.tracks.isEmpty)
              GlassPanel(
                padding: const EdgeInsets.all(16),
                child: Text(
                  '右上角导入本地音乐（文件名「歌名 - 歌手」会自动识别）',
                  style: glassText(context, size: 14, opacity: 0.7),
                ),
              ),
            for (var i = 0; i < m.tracks.length; i++)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: GlassTile(
                  title: m.tracks[i].title,
                  subtitle: m.tracks[i].artist,
                  leading: Icon(
                    i == m.index && m.playing
                        ? Icons.graphic_eq_rounded
                        : Icons.music_note_outlined,
                    color: glassFg(context),
                  ),
                  trailing: GlassRoundButton(
                    icon: m.tracks[i].liked
                        ? Icons.favorite_rounded
                        : Icons.favorite_border_rounded,
                    size: 34,
                    tooltip: '喜欢',
                    onTap: () => m.toggleLike(m.tracks[i]),
                  ),
                  onTap: () => m.playAt(i),
                  onLongPress: () async {
                    if (await confirm(
                      context,
                      '移除这首歌？',
                      ok: '移除',
                      danger: true,
                    ))
                      await m.remove(m.tracks[i]);
                  },
                ),
              ),
          ],
        );
      },
    );
  }
}


/// 当前歌曲的滚动歌词：上一行 / 当前行（高亮）/ 下一行。只在行号变化时重建；
/// 没有歌词时给一个「加载歌词」入口（选 .lrc）。
class LyricsView extends StatefulWidget {
  const LyricsView({super.key, required this.music, required this.track});
  final MusicService music;
  final Track track;
  @override
  State<LyricsView> createState() => _LyricsViewState();
}

class _LyricsViewState extends State<LyricsView> {
  List<LrcLine> _lines = const [];
  int _idx = -1;
  StreamSubscription<Duration>? _sub;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final p = widget.track.lrcPath;
    if (p == null) return;
    try {
      final lines = parseLrc(await File(p).readAsString());
      if (!mounted) return;
      setState(() => _lines = lines);
      _sub = widget.music.player.positionStream.listen((pos) {
        final i = currentLineIndex(_lines, pos.inMilliseconds / 1000);
        if (i != _idx && mounted) setState(() => _idx = i);
      });
    } catch (_) {}
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_lines.isEmpty) {
      return Padding(
        padding: const EdgeInsets.only(top: 8),
        child: GlassPillButton(
          label: '加载歌词（.lrc）',
          icon: Icons.lyrics_outlined,
          onTap: () async {
            final f = await openFile(acceptedTypeGroups: const [XTypeGroup(label: '歌词', extensions: ['lrc'], mimeTypes: ['text/plain', 'application/octet-stream'])]);
            if (f != null) await widget.music.attachLyrics(widget.track, f.path);
          },
        ),
      );
    }
    String at(int i) => i >= 0 && i < _lines.length ? _lines[i].text : '';
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Column(
        children: [
          Text(at(_idx - 1), maxLines: 1, overflow: TextOverflow.ellipsis, style: glassText(context, size: 13, opacity: 0.45)),
          const SizedBox(height: 4),
          AnimatedSwitcher(
            duration: const Duration(milliseconds: 220),
            child: Text(
              _idx < 0 ? '♪' : at(_idx),
              key: ValueKey(_idx),
              textAlign: TextAlign.center,
              maxLines: 2,
              style: glassText(context, size: 16, weight: FontWeight.w700).copyWith(color: accentOf(context)),
            ),
          ),
          const SizedBox(height: 4),
          Text(at(_idx + 1), maxLines: 1, overflow: TextOverflow.ellipsis, style: glassText(context, size: 13, opacity: 0.45)),
        ],
      ),
    );
  }
}
