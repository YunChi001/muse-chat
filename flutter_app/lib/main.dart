import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'core/agent_hub.dart';
import 'core/reply_engine.dart';
import 'data/chat_store.dart';
import 'data/db.dart';
import 'data/settings.dart';
import 'glass/glass.dart';
import 'music/music.dart';
import 'services.dart';
import 'ui/home_shell.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(
    statusBarColor: Color(0x00000000),
    systemNavigationBarColor: Color(0x00000000),
    systemNavigationBarContrastEnforced: false,
  ));
  final settings = await Settings.load();
  final db = AppDb();
  final store = ChatStore(db);
  final glass = GlassController(
    params: settings.glass,
    background: BackgroundSpec.decode(settings.background),
    onParamsChanged: (p) => settings.glass = p,
    onBackgroundChanged: (b) => settings.background = b.encode(),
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
  // 媒体会话在首帧之后再起，避免拖慢启动
  unawaited(MusicService.init(db).then((m) {
    if (m == null) return;
    services.music = m;
    engine.nowPlaying = m.nowPlayingText;
  }));
}

class MuseApp extends StatelessWidget {
  const MuseApp({super.key, required this.services});
  final Services services;

  @override
  Widget build(BuildContext context) {
    return ServicesScope(
      services: services,
      child: GlassScope(
        controller: services.glass,
        child: MaterialApp(
          title: '星瞳 Muse',
          debugShowCheckedModeBanner: false,
          theme: ThemeData(
            useMaterial3: true,
            colorScheme: ColorScheme.fromSeed(seedColor: kAccent),
            scaffoldBackgroundColor: const Color(0x00000000),
            splashFactory: NoSplash.splashFactory,
            highlightColor: const Color(0x00000000),
            textSelectionTheme: TextSelectionThemeData(
              cursorColor: kAccent,
              selectionColor: kAccent.withValues(alpha: 0.3),
              selectionHandleColor: kAccent,
            ),
          ),
          home: const HomeShell(),
        ),
      ),
    );
  }
}
