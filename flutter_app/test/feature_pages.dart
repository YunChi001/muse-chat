// feature_pages_test.dart 用的页面清单（每移植一个功能页就加一行）。
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:musechat/ui/avatar_crop.dart';
import 'package:musechat/ui/call_page.dart';
import 'package:musechat/ui/moments_page.dart';
import 'package:musechat/ui/saved_page.dart';

class FeaturePage {
  const FeaturePage(this.name, this.build, this.expectTexts, {this.after, this.settles = true});
  final String name;
  final Widget Function() build;
  final List<String> expectTexts;
  final Future<void> Function(WidgetTester)? after;
  /// false：页面有常驻动画（Ticker 一直跑），不能 pumpAndSettle，改为固定时长 pump。
  final bool settles;
}

final featurePages = <FeaturePage>[
  FeaturePage('moments_diary', () => const MomentsPage(), ['今天下了点小雨', '心情']),
  FeaturePage('moments_journey', () => const MomentsPage(), ['日程'], after: (t) async {
    await t.tap(find.text('日程'));
    await t.pumpAndSettle();
    expect(find.text('喝水'), findsOneWidget);
  }),
  FeaturePage('avatar_crop', () => const AvatarCropPage(path: 'assets/icon.png'), ['裁剪头像']),
  FeaturePage('call', () => const CallPage(convId: 'c_muse', characterId: 'muse'), ['正在接通', '00:00'], settles: false),
  FeaturePage('saved', () => const SavedPage(), ['那我陪你听会儿歌']),
];
