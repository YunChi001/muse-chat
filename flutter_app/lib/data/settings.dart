/// 持久化设置（shared_preferences）。
library;

import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../core/llm.dart';
import '../glass/glass_params.dart';
import 'models.dart';

class Settings extends ChangeNotifier {
  Settings._(this._p);
  final SharedPreferences _p;

  static Future<Settings> load() async => Settings._(await SharedPreferences.getInstance());

  @visibleForTesting
  static Settings forTest(SharedPreferences p) => Settings._(p);

  String _s(String k, String d) => _p.getString(k) ?? d;

  String get userName => _s('userName', '你');
  set userName(String v) => _set('userName', v.trim().isEmpty ? '你' : v.trim());

  String get userAvatar => _s('userAvatar', 'preset:me');
  set userAvatar(String v) => _set('userAvatar', v);

  String get signature => _s('signature', '');
  set signature(String v) => _set('signature', v);

  UserStatus get status {
    try {
      return UserStatus.fromJson(jsonDecode(_s('status', '{}'))) ?? const UserStatus();
    } catch (_) {
      return const UserStatus();
    }
  }

  set status(UserStatus v) => _set('status', jsonEncode(v.toJson()));

  String get providerId => _s('provider', 'deepseek');
  set providerId(String v) {
    final p = presetById(v);
    _p.setString('provider', v);
    if (p.baseUrl.isNotEmpty) _p.setString('baseUrl.$v', _p.getString('baseUrl.$v') ?? p.baseUrl);
    notifyListeners();
  }

  String get baseUrl => _p.getString('baseUrl.$providerId') ?? presetById(providerId).baseUrl;
  set baseUrl(String v) => _set('baseUrl.$providerId', v.trim());

  String get apiKey => _s('apiKey.$providerId', '');
  set apiKey(String v) => _set('apiKey.$providerId', v.trim());

  String get model => _p.getString('model.$providerId') ?? (presetById(providerId).models.firstOrNull ?? '');
  set model(String v) => _set('model.$providerId', v.trim());

  bool get innerThoughts => _p.getBool('innerThoughts') ?? true;
  set innerThoughts(bool v) {
    _p.setBool('innerThoughts', v);
    notifyListeners();
  }

  bool get enterToSend => _p.getBool('enterToSend') ?? false;
  set enterToSend(bool v) {
    _p.setBool('enterToSend', v);
    notifyListeners();
  }

  GlassParams get glass {
    try {
      return GlassParams.fromJson(jsonDecode(_s('glass', '{}')));
    } catch (_) {
      return GlassParams.defaults;
    }
  }

  set glass(GlassParams v) => _p.setString('glass', jsonEncode(v.toJson())); // 不 notify：玻璃自己的控制器负责重绘

  /// 配色主题 id（见 glass/muse_theme.dart；默认 muse = 星瞳原配色）。
  String get theme => _s('theme', 'muse');
  set theme(String v) => _p.setString('theme', v); // 不 notify：GlassController 负责通知

  String get background => _s('background', 'sunset');
  set background(String v) => _p.setString('background', v);

  bool get seeded => _p.getBool('seeded') ?? false;
  set seeded(bool v) => _p.setBool('seeded', v);

  /// 自动检查更新：上次检查时间（毫秒）与「忽略此版本」的 versionCode。
  int get updateLastCheck => _p.getInt('update.lastCheck') ?? 0;
  set updateLastCheck(int v) => _p.setInt('update.lastCheck', v);

  int get updateIgnoredCode => _p.getInt('update.ignored') ?? 0;
  set updateIgnoredCode(int v) => _p.setInt('update.ignored', v);

  /// 开发者：性能诊断（设置 → 关于 连点 5 下显示）。
  bool get devMode => _p.getBool('dev.mode') ?? false;
  set devMode(bool v) {
    _p.setBool('dev.mode', v);
    notifyListeners();
  }

  bool get perfHud => _p.getBool('dev.perfHud') ?? false;
  set perfHud(bool v) => _p.setBool('dev.perfHud', v);

  bool get perfOverlay => _p.getBool('dev.perfOverlay') ?? false;
  set perfOverlay(bool v) => _p.setBool('dev.perfOverlay', v);

  void _set(String k, String v) {
    _p.setString(k, v);
    notifyListeners();
  }

  OpenAiClient client({String? model}) => OpenAiClient(baseUrl: baseUrl, apiKey: apiKey, model: model ?? this.model);
}
