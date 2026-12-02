/// 通用的「顶栏 + 懒构建列表」玻璃页骨架（收藏、朋友圈、日记等共用）。
library;

import 'package:material_ui/material_ui.dart';

import 'common.dart';

class GlassListPage extends StatelessWidget {
  const GlassListPage({
    super.key,
    required this.title,
    required this.itemCount,
    required this.itemBuilder,
    this.actions = const [],
    this.empty,
    this.header,
  });
  final String title;
  final int itemCount;
  final IndexedWidgetBuilder itemBuilder;
  final List<Widget> actions;

  /// itemCount 为 0 时显示的提示。
  final String? empty;
  final Widget? header;

  @override
  Widget build(BuildContext context) {
    final top = GlassTopBar.heightOf(context) + 4;
    final bottom = MediaQuery.paddingOf(context).bottom + 24;
    return GlassPage(
      child: Stack(
        children: [
          Positioned.fill(
            child: itemCount == 0 && header == null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(32),
                      child: Text(
                        empty ?? '这里还空空的',
                        textAlign: TextAlign.center,
                        style: glassText(context, size: 15, opacity: 0.55),
                      ),
                    ),
                  )
                : ListView.builder(
                    padding: EdgeInsets.fromLTRB(14, top, 14, bottom),
                    itemCount: itemCount + (header == null ? 0 : 1) + (itemCount == 0 && empty != null ? 1 : 0),
                    itemBuilder: (context, i) {
                      if (header != null) {
                        if (i == 0) return header!;
                        i -= 1;
                      }
                      if (itemCount == 0) {
                        return Padding(
                          padding: const EdgeInsets.all(32),
                          child: Text(
                            empty!,
                            textAlign: TextAlign.center,
                            style: glassText(context, size: 15, opacity: 0.55),
                          ),
                        );
                      }
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: itemBuilder(context, i),
                      );
                    },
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

/// 「12月3日 14:05」/「昨天 09:00」这类时间标签。
String shortTime(int ms) {
  final d = DateTime.fromMillisecondsSinceEpoch(ms);
  final now = DateTime.now();
  String hm() => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(d.year, d.month, d.day);
  final diff = today.difference(day).inDays;
  if (diff == 0) return hm();
  if (diff == 1) return '昨天 ${hm()}';
  if (d.year == now.year) return '${d.month}月${d.day}日 ${hm()}';
  return '${d.year}/${d.month}/${d.day} ${hm()}';
}
