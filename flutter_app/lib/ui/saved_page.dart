/// 收藏页 + 转发选择器（移植自旧版 pages/Saved.tsx 与消息菜单「转发」）。
library;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../data/extras.dart';
import '../data/models.dart';
import '../glass/glass.dart';
import '../services.dart';
import 'common.dart';
import 'page_scaffold.dart';

class SavedPage extends StatefulWidget {
  const SavedPage({super.key});
  @override
  State<SavedPage> createState() => _SavedPageState();
}

class _SavedPageState extends State<SavedPage> {
  @override
  void initState() {
    super.initState();
    context.svc.store.extras.saved.load();
  }

  @override
  Widget build(BuildContext context) {
    final saved = context.svc.store.extras.saved;
    return ListenableBuilder(
      listenable: saved,
      builder: (context, _) {
        final items = saved.items;
        return GlassListPage(
          title: '收藏',
          itemCount: items.length,
          empty: '长按聊天里的消息 →「收藏」\n收藏的内容会出现在这里',
          itemBuilder: (context, i) => _SavedTile(item: items[i]),
        );
      },
    );
  }
}

class _SavedTile extends StatelessWidget {
  const _SavedTile({required this.item});
  final SavedItem item;

  @override
  Widget build(BuildContext context) {
    final m = item.message;
    final text = m.content.isNotEmpty ? m.content : previewOf(m);
    return Pressable(
      scale: 0.98,
      onTap: () async {
        await Clipboard.setData(ClipboardData(text: text));
        if (context.mounted) toast(context, '已复制');
      },
      onLongPress: () => showActionSheet(
        context,
        actions: [
          SheetAction('转发', Icons.forward_rounded, () => forwardMessage(context, m)),
          SheetAction('取消收藏', Icons.bookmark_remove_outlined, () {
            context.svc.store.extras.saved.removeWhere((s) => s.id == item.id);
          }, danger: true),
        ],
      ),
      child: GlassPanel(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(text, maxLines: 6, overflow: TextOverflow.ellipsis, style: glassText(context, size: 15)),
            const SizedBox(height: 8),
            Text(
              '${item.senderName}${item.convTitle.isEmpty ? '' : ' · ${item.convTitle}'} · 收藏于 ${shortTime(item.savedAt)}',
              style: glassText(context, size: 12, opacity: 0.5),
            ),
          ],
        ),
      ),
    );
  }
}

/// 选一个会话转发过去；目标会话里的角色照常回复。
Future<void> forwardMessage(BuildContext context, Message m) async {
  final svc = context.svc;
  final store = svc.store;
  final from = store.nameOf(m.senderId, svc.settings.userName);
  await showActionSheet(
    context,
    title: '转发给…',
    actions: [
      for (final c in store.conversations)
        SheetAction(c.title, c.isGroup ? Icons.groups_rounded : Icons.chat_bubble_outline_rounded, () async {
          final copy = forwardCopy(m, toConvId: c.id, fromName: from);
          await store.addMessage(copy);
          svc.engine.onUserMessage(c.id);
          if (context.mounted) toast(context, '已转发给 ${c.title}');
        }),
    ],
  );
}
