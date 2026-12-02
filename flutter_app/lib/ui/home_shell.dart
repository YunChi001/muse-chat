/// 首页：消息 / 联系人 / 我 三个标签 + 悬浮玻璃标签栏（键盘弹出时隐藏）；
/// 宽屏（≥ 840）左右双栏：左边列表，右边聊天。
library;

import 'package:material_ui/material_ui.dart';

import '../data/chat_store.dart';
import '../data/models.dart';
import '../glass/glass.dart';
import '../services.dart';
import 'chat_page.dart';
import 'common.dart';
import 'profile_pages.dart';
import 'moments_page.dart';
import 'saved_page.dart';
import 'settings_pages.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});
  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _tab = 0;
  String? _splitConv;

  bool _wide(BuildContext c) => MediaQuery.sizeOf(c).width >= 840;

  void _open(String convId) {
    if (_wide(context)) {
      setState(() => _splitConv = convId);
    } else {
      openChat(context, convId);
    }
  }

  // 三个标签页只建一次：HomeShell 重建（切标签、键盘、宽窄屏）时不连带重建整页列表。
  late final List<Widget> _pages = [
    ChatListView(onOpen: _open),
    ContactsView(onOpen: _open),
    const MeView(),
  ];

  @override
  Widget build(BuildContext context) {
    final wide = _wide(context);
    final left = GlassPage(
      child: Stack(
        children: [
          Positioned.fill(
            child: IndexedStack(index: _tab, children: _pages),
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            // 只有这一小块依赖键盘高度（原先整个 HomeShell 都依赖：聊天页里
            // 键盘动画的每一帧，压在下面的首页三个标签都要整页重建一次）
            child: Builder(
              builder: (context) {
                final kbOpen = MediaQuery.viewInsetsOf(context).bottom > 0;
                return IgnorePointer(
                  ignoring: kbOpen,
                  child: AnimatedSlide(
                    offset: kbOpen ? const Offset(0, 1.4) : Offset.zero,
                    duration: const Duration(milliseconds: 200),
                    curve: Curves.easeOutCubic,
                    child: AnimatedOpacity(
                      opacity: kbOpen ? 0 : 1,
                      duration: const Duration(milliseconds: 160),
                      child: _TabBar(
                        index: _tab,
                        onTap: (i) => setState(() => _tab = i),
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
    if (!wide) return left;
    return Row(
      children: [
        SizedBox(width: 380, child: left),
        Expanded(
          child: _splitConv == null
              ? GlassPage(
                  child: Center(
                    child: Text(
                      '选择一个聊天',
                      style: glassText(context, size: 16, opacity: 0.5),
                    ),
                  ),
                )
              : ChatPage(
                  key: ValueKey(_splitConv),
                  convId: _splitConv!,
                  embedded: true,
                ),
        ),
      ],
    );
  }
}

class _TabBar extends StatelessWidget {
  const _TabBar({required this.index, required this.onTap});
  final int index;
  final ValueChanged<int> onTap;

  @override
  Widget build(BuildContext context) {
    const items = [
      (Icons.chat_bubble_outline_rounded, Icons.chat_bubble_rounded, '消息'),
      (Icons.people_outline_rounded, Icons.people_rounded, '联系人'),
      (Icons.person_outline_rounded, Icons.person_rounded, '我'),
    ];
    final unread = context.svc.store;
    return Padding(
      padding: EdgeInsets.fromLTRB(
        24,
        0,
        24,
        MediaQuery.paddingOf(context).bottom + 10,
      ),
      child: GlassModeScope(
        mode: GlassMode.overlay,
        child: GlassPanel(
          shape: const GlassShape.rrect(30),
          height: 62,
          padding: const EdgeInsets.all(5),
          child: LayoutBuilder(
            builder: (context, cons) {
              final w = cons.maxWidth / items.length;
              return Stack(
                children: [
                  AnimatedSlide(
                    offset: Offset(index.toDouble(), 0),
                    duration: const Duration(milliseconds: 280),
                    curve: Curves.easeOutCubic,
                    child: GlassPanel(
                      shape: const GlassShape.rrect(26),
                      width: w,
                      height: 52,
                      emphasis: 0.45,
                      grouped: false,
                      refract: false,
                      shadow: false,
                    ),
                  ),
                  Row(
                    children: [
                      for (var i = 0; i < items.length; i++)
                        Expanded(
                          child: Pressable(
                            onTap: () => onTap(i),
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Stack(
                                  clipBehavior: Clip.none,
                                  children: [
                                    Icon(
                                      i == index ? items[i].$2 : items[i].$1,
                                      size: 22,
                                      color: glassFg(
                                        context,
                                        opacity: i == index ? 1 : 0.6,
                                      ),
                                    ),
                                    if (i == 0)
                                      ListenableBuilder(
                                        listenable: unread,
                                        builder: (context, _) {
                                          final n = unread.conversations
                                              .where((c) => !c.muted)
                                              .fold<int>(
                                                0,
                                                (a, c) => a + c.unread,
                                              );
                                          return n == 0
                                              ? const SizedBox()
                                              : Positioned(
                                                  right: -10,
                                                  top: -4,
                                                  child: _Badge(n),
                                                );
                                        },
                                      ),
                                  ],
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  items[i].$3,
                                  style: glassText(
                                    context,
                                    size: 11,
                                    weight: i == index
                                        ? FontWeight.w700
                                        : FontWeight.w500,
                                    opacity: i == index ? 1 : 0.6,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge(this.n);
  final int n;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
    constraints: const BoxConstraints(minWidth: 18),
    decoration: BoxDecoration(
      color: const Color(0xFFFF5D7A),
      borderRadius: BorderRadius.circular(10),
    ),
    child: Text(
      n > 99 ? '99+' : '$n',
      textAlign: TextAlign.center,
      style: const TextStyle(
        color: Color(0xFFFFFFFF),
        fontSize: 11,
        fontWeight: FontWeight.w700,
      ),
    ),
  );
}

/// 页面标题行（大标题 + 右侧圆形玻璃钮）。
class _LargeTitle extends StatelessWidget {
  const _LargeTitle(this.title, {this.actions = const []});
  final String title;
  final List<Widget> actions;
  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.fromLTRB(
      20,
      MediaQuery.paddingOf(context).top + 10,
      14,
      8,
    ),
    child: Row(
      children: [
        Expanded(
          child: Text(
            title,
            style: glassText(context, size: 28, weight: FontWeight.w800),
          ),
        ),
        for (final a in actions)
          Padding(padding: const EdgeInsets.only(left: 8), child: a),
      ],
    ),
  );
}

double _tabBarSpace(BuildContext c) => MediaQuery.paddingOf(c).bottom + 86;

class ChatListView extends StatelessWidget {
  const ChatListView({super.key, required this.onOpen});
  final ValueChanged<String> onOpen;

  @override
  Widget build(BuildContext context) {
    final svc = context.svc;
    return ListenableBuilder(
      listenable: svc.store,
      builder: (context, _) {
        final convs = svc.store.conversations;
        return CustomScrollView(
          slivers: [
            SliverToBoxAdapter(
              child: _LargeTitle(
                '消息',
                actions: [
                  GlassRoundButton(
                    icon: Icons.add_rounded,
                    tooltip: '新建',
                    onTap: () => push(context, const CharacterEditPage()),
                  ),
                ],
              ),
            ),
            SliverPadding(
              padding: EdgeInsets.fromLTRB(14, 4, 14, _tabBarSpace(context)),
              sliver: SliverList.builder(
                itemCount: convs.length,
                itemBuilder: (context, i) => Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  // 无逐项 RepaintBoundary：卡片随列表整体光栅（UI 底层重构口径）。
                  child: _ConvTile(conv: convs[i], onOpen: onOpen),
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _ConvTile extends StatelessWidget {
  const _ConvTile({required this.conv, required this.onOpen});
  final Conversation conv;
  final ValueChanged<String> onOpen;

  @override
  Widget build(BuildContext context) {
    final store = context.svc.store;
    final ch = conv.isGroup
        ? null
        : store.characters[conv.memberIds.firstOrNull];
    final preview = (conv.draft?.isNotEmpty ?? false)
        ? '[草稿] ${conv.draft}'
        : conv.lastPreview;
    return Pressable(
      scale: 0.98,
      onTap: () => onOpen(conv.id),
      onLongPress: () => showActionSheet(
        context,
        title: conv.title,
        actions: [
          SheetAction(conv.pinned ? '取消置顶' : '置顶', Icons.push_pin_outlined, () {
            conv.pinned = !conv.pinned;
            store.upsertConversation(conv);
          }),
          SheetAction(
            conv.unread > 0 ? '标为已读' : '标为未读',
            Icons.mark_chat_read_outlined,
            () {
              conv.unread = conv.unread > 0 ? 0 : 1;
              store.upsertConversation(conv);
            },
          ),
          SheetAction('删除聊天', Icons.delete_outline_rounded, () async {
            if (await confirm(
              context,
              '删除这个聊天？',
              message: '聊天记录会一起删除',
              ok: '删除',
              danger: true,
            ))
              await store.deleteConversation(conv.id);
          }, danger: true),
        ],
      ),
      child: GlassPanel(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        child: Row(
          children: [
            Avatar(
              avatar: ch?.avatar ?? 'preset:agent',
              name: conv.title,
              size: 48,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      if (conv.pinned)
                        Padding(
                          padding: const EdgeInsets.only(right: 4),
                          child: Icon(
                            Icons.push_pin_rounded,
                            size: 13,
                            color: glassFg(context, opacity: 0.5),
                          ),
                        ),
                      Expanded(
                        child: Text(
                          conv.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: glassText(
                            context,
                            size: 16,
                            weight: FontWeight.w700,
                          ),
                        ),
                      ),
                      Text(
                        conv.updatedAt == 0 ? '' : dayLabel(conv.updatedAt),
                        style: glassText(context, size: 12, opacity: 0.5),
                      ),
                    ],
                  ),
                  const SizedBox(height: 3),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          preview,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: glassText(context, size: 14, opacity: 0.62),
                        ),
                      ),
                      if (conv.muted)
                        Icon(
                          Icons.notifications_off_outlined,
                          size: 14,
                          color: glassFg(context, opacity: 0.4),
                        ),
                      if (conv.unread > 0)
                        Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: _Badge(conv.unread),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class ContactsView extends StatelessWidget {
  const ContactsView({super.key, required this.onOpen});
  final ValueChanged<String> onOpen;

  @override
  Widget build(BuildContext context) {
    final svc = context.svc;
    return ListenableBuilder(
      listenable: svc.store,
      builder: (context, _) {
        final chars = svc.store.characters.values.toList()
          ..sort((a, b) => (b.builtin ? 1 : 0) - (a.builtin ? 1 : 0));
        // builder 化：角色行走 SliverList.builder，其余结构/间距与旧 ListView 逐项一致。
        return CustomScrollView(
          slivers: [
            SliverToBoxAdapter(
              child: _LargeTitle(
                '联系人',
                actions: [
                  GlassRoundButton(
                    icon: Icons.person_add_alt_rounded,
                    tooltip: '新角色',
                    onTap: () => push(context, const CharacterEditPage()),
                  ),
                ],
              ),
            ),
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 4, 14, 0),
                child: Row(
                  children: [
                    Expanded(
                      child: GlassPillButton(
                        label: '邀请 AI',
                        icon: Icons.link_rounded,
                        expand: true,
                        onTap: () => push(context, const InviteAgentPage()),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: GlassPillButton(
                        label: '新建群聊',
                        icon: Icons.groups_outlined,
                        expand: true,
                        onTap: () => _newGroup(context),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SliverToBoxAdapter(child: SizedBox(height: 10)),
            SliverPadding(
              padding: EdgeInsets.only(bottom: _tabBarSpace(context)),
              sliver: SliverList.builder(
                itemCount: chars.length,
                itemBuilder: (context, i) {
                  final c = chars[i];
                  return Padding(
                    padding: const EdgeInsets.fromLTRB(14, 0, 14, 10),
                    child: GlassTile(
                      title: c.name,
                      subtitle:
                          c.signature ??
                          (c.agent != null ? '外部 Agent' : c.relationship),
                      leading: Avatar(avatar: c.avatar, name: c.name, size: 44),
                      trailing: GlassRoundButton(
                        icon: Icons.chat_bubble_outline_rounded,
                        size: 36,
                        tooltip: '聊天',
                        onTap: () async =>
                            onOpen((await svc.store.directWith(c)).id),
                      ),
                      onTap: () =>
                          push(context, CharacterPage(characterId: c.id)),
                    ),
                  );
                },
              ),
            ),
          ],
        );
      },
    );
  }
}

class MeView extends StatelessWidget {
  const MeView({super.key});
  @override
  Widget build(BuildContext context) {
    final svc = context.svc;
    return ListenableBuilder(
      listenable: svc.settings,
      builder: (context, _) {
        final s = svc.settings;
        final st = s.status;
        final children = <Widget>[
          _LargeTitle(
            '我',
            actions: [
              GlassRoundButton(
                icon: Icons.settings_outlined,
                tooltip: '设置',
                onTap: () => push(context, const SettingsPage()),
              ),
            ],
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 6, 14, 0),
            child: Pressable(
              scale: 0.98,
              onTap: () => push(context, const MyProfilePage()),
              child: GlassPanel(
                padding: const EdgeInsets.all(18),
                child: Row(
                  children: [
                    Avatar(avatar: s.userAvatar, name: s.userName, size: 64),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            s.userName,
                            style: glassText(
                              context,
                              size: 22,
                              weight: FontWeight.w800,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${st.emoji ?? '●'} ${st.label}',
                            style: glassText(context, size: 14, opacity: 0.7),
                          ),
                          if (s.signature.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 4),
                              child: Text(
                                s.signature,
                                maxLines: 2,
                                style: glassText(
                                  context,
                                  size: 13,
                                  opacity: 0.6,
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                    Icon(
                      Icons.chevron_right_rounded,
                      color: glassFg(context, opacity: 0.4),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: Column(
              children: [
                GlassTile(
                  title: '一起听歌',
                  subtitle: svc.music?.current?.title ?? '导入本地音乐，和 TA 一起听',
                  leading: Icon(
                    Icons.headphones_rounded,
                    color: glassFg(context),
                  ),
                  onTap: () => push(context, const MusicPage()),
                ),
                const SizedBox(height: 10),
                GlassTile(
                  title: '动态',
                  subtitle: 'TA 的日记、写给你的信、日程提醒',
                  leading: Icon(Icons.auto_stories_outlined, color: glassFg(context)),
                  onTap: () => push(context, const MomentsPage()),
                ),
                const SizedBox(height: 10),
                GlassTile(
                  title: '收藏',
                  subtitle: '长按消息收藏的内容',
                  leading: Icon(Icons.bookmark_border_rounded, color: glassFg(context)),
                  onTap: () => push(context, const SavedPage()),
                ),
                const SizedBox(height: 10),
                GlassTile(
                  title: '背景',
                  subtitle: '照片 / 渐变 / 相册',
                  leading: Icon(
                    Icons.wallpaper_rounded,
                    color: glassFg(context),
                  ),
                  onTap: () => push(context, const BackgroundPickerPage()),
                ),
                const SizedBox(height: 10),
                GlassTile(
                  title: '邀请 AI 加入',
                  subtitle: '让你自己的 Agent 用房间码加入，无需 API Key',
                  leading: Icon(Icons.link_rounded, color: glassFg(context)),
                  onTap: () => push(context, const InviteAgentPage()),
                ),
                const SizedBox(height: 10),
                GlassTile(
                  title: '设置',
                  subtitle: '模型、聊天、外观',
                  leading: Icon(Icons.tune_rounded, color: glassFg(context)),
                  onTap: () => push(context, const SettingsPage()),
                ),
              ],
            ),
          ),
        ];
        return ListView.builder(
          padding: EdgeInsets.only(bottom: _tabBarSpace(context)),
          itemCount: children.length,
          itemBuilder: (context, i) => children[i],
        );
      },
    );
  }
}

Future<void> _newGroup(BuildContext context) async {
  final store = context.svc.store;
  final chars = store.characters.values.toList();
  final picked = <String>{};
  final name = TextEditingController(text: '我们的小群');
  final ok = await showGlassSheet<bool>(
    context,
    (ctx) => StatefulBuilder(
      builder: (ctx, set) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            '新建群聊',
            style: glassText(ctx, size: 17, weight: FontWeight.w700),
          ),
          const SizedBox(height: 10),
          GlassField(controller: name, hint: '群名'),
          const SizedBox(height: 10),
          ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 300),
            child: ListView(
              shrinkWrap: true,
              children: [
                for (final c in chars)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: GlassTile(
                      title: c.name,
                      leading: Avatar(avatar: c.avatar, name: c.name, size: 36),
                      trailing: GlassSwitch(
                        value: picked.contains(c.id),
                        onChanged: (v) => set(
                          () => v ? picked.add(c.id) : picked.remove(c.id),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 6),
          GlassPillButton(
            label: '创建',
            accent: true,
            expand: true,
            onTap: () => Navigator.of(ctx).pop(true),
          ),
        ],
      ),
    ),
  );
  if (ok != true || picked.isEmpty || !context.mounted) return;
  final conv = Conversation(
    id: newId('g'),
    title: name.text.trim().isEmpty ? '群聊' : name.text.trim(),
    kind: 'group',
    memberIds: picked.toList(),
    updatedAt: nowMs(),
  );
  await store.upsertConversation(conv);
  if (context.mounted) await openChat(context, conv.id);
}
