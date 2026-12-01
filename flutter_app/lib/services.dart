/// 全局服务容器（设置、数据、引擎、Agent、音乐）。
library;

import 'package:flutter/widgets.dart';

import 'core/agent_hub.dart';
import 'core/reply_engine.dart';
import 'data/chat_store.dart';
import 'data/settings.dart';
import 'glass/glass.dart';
import 'music/music.dart';

class Services {
  Services({required this.settings, required this.store, required this.engine, required this.agents, required this.glass, this.music});
  final Settings settings;
  final ChatStore store;
  final ReplyEngine engine;
  final AgentHub agents;
  final GlassController glass;
  MusicService? music;
}

class ServicesScope extends InheritedWidget {
  const ServicesScope({super.key, required this.services, required super.child});
  final Services services;

  static Services of(BuildContext context) => context.getInheritedWidgetOfExactType<ServicesScope>()!.services;

  @override
  bool updateShouldNotify(ServicesScope old) => old.services != services;
}

extension ServicesX on BuildContext {
  Services get svc => ServicesScope.of(this);
}
