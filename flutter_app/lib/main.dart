import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'core/agent_hub.dart';
import 'core/jobs.dart';
import 'core/prompt.dart' show kDefaultCharacterId;
import 'core/writings.dart';
import 'core/perf.dart';
import 'core/reply_engine.dart';
import 'data/chat_store.dart';
import 'data/db.dart';
import 'data/settings.dart';
import 'glass/glass.dart';
import 'music/music.dart';
import 'services.dart';
import 'ui/home_shell.dart';
import 'ui/update_dialog.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(
    statusBarColor: Color(0x00000000),
    systemNavigationBarColor: Color(0x00000000),
    systemNavigationBarContrastEnforced: false,
  ));
  final settings = await Settings.load();
  PerfFlags.hud.value = settings.perfHud;
  PerfFlags.overlay.value = settings.perfOverlay;
  final db = AppDb();
  final store = ChatStore(db);
  final glass = GlassController(
    params: settings.glass,
    background: BackgroundSpec.decode(settings.background),
    onParamsChanged: (p) => settings.glass = p,
    onBackgroundChanged: (b) => settings.background = b.encode(),
    theme: themeById(settings.theme),
    onThemeChanged: (t) => settings.theme = t.id,
  );
  await Future.wait([
    GlassShaders.load(),
    store.init(userName: settings.userName),
    glass.setBackground(glass.background, persist: false),
  ]);
  final agents = AgentHub(store: store, settings: settings);
  final engine = ReplyEngine(store: store, settings: settings, agents: agents);
  final services = Services(settings: settings, store: store, engine: engine, agents: agents, glass: glass);
  runApp(MuseApp(services: services));
  agents.connectAll();
  // 提醒通知 + 定时发送
  unawaited(BackgroundJobs(store: store, onSend: engine.onUserMessage).start());
  // 每天一篇自动日记（条件不满足时什么都不做）
  unawaited(Future<void>.delayed(const Duration(seconds: 20), () => maybeAutoDiary(store, settings, kDefaultCharacterId)));
  // 自更新：首帧后几秒检查（≤ 每 6 小时一次），不阻塞启动
  scheduleAutoUpdateCheck(museNavigatorKey, settings);
  // 媒体会话在首帧之后再起，避免拖慢启动
  unawaited(MusicService.init(db).then((m) {
    if (m == null) return;
    services.music = m;
    engine.nowPlaying = m.nowPlayingText;
  }));
}

/// 全局 Navigator（启动后的更新弹层要用）。
final museNavigatorKey = GlobalKey<NavigatorState>();

class MuseApp extends StatelessWidget {
  const MuseApp({super.key, required this.services});
  final Services services;

  @override
  Widget build(BuildContext context) {
    return ServicesScope(
      services: services,
      child: GlassScope(
        controller: services.glass,
        child: ValueListenableBuilder<bool>(
          valueListenable: PerfFlags.overlay,
          builder: (context, perfOverlay, _) => ValueListenableBuilder<MuseTheme>(
          valueListenable: services.glass.themeListenable,
          builder: (context, museTheme, _) => MaterialApp(
          showPerformanceOverlay: perfOverlay,
          builder: (context, child) => Stack(
            children: [
              ?child,
              ValueListenableBuilder<bool>(
                valueListenable: PerfFlags.hud,
                builder: (context, on, _) => on ? const PerfHud() : const SizedBox.shrink(),
              ),
            ],
          ),
          navigatorKey: museNavigatorKey,
          title: '星瞳 Muse',
          debugShowCheckedModeBanner: false,
          theme: ThemeData(
            useMaterial3: true,
            colorScheme: ColorScheme.fromSeed(seedColor: museTheme.accent),
            scaffoldBackgroundColor: const Color(0x00000000),
            splashFactory: NoSplash.splashFactory,
            highlightColor: const Color(0x00000000),
            textSelectionTheme: TextSelectionThemeData(
              cursorColor: museTheme.accent,
              selectionColor: museTheme.accent.withValues(alpha: 0.3),
              selectionHandleColor: museTheme.accent,
            ),
          ),
          home: const HomeShell(),
          ),
          ),
        ),
      ),
    );
  }
}
