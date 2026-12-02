/// 后台小任务：系统通知（提醒 / 定时消息）与定时发送。
///
/// - 角色的 `<remind>`、手动提醒：存进 extras.reminders，并向系统登记一个到点闹钟
///   （MainActivity 的 musechat/notify → AlarmManager → ReminderReceiver 发通知；进程被杀也会响）。
/// - 定时发送：存进 extras.scheduled；App 在前台时每 15 秒、回到前台时立即检查，到点就以「我」
///   发出并触发回复；同时登记一个系统通知，App 不在前台时到点提示「打开应用发送」。
///   （没有服务端，App 被杀时消息要等下次打开才真正发出——到时会立即补发。）
library;

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../data/chat_store.dart';
import '../data/extras.dart';
import '../data/models.dart';

class Notify {
  Notify._();
  static const _ch = MethodChannel('musechat/notify');

  static Future<bool> requestPermission() async {
    try {
      return await _ch.invokeMethod<bool>('requestPermission') ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<void> schedule(int id, DateTime at, String title, String body) async {
    try {
      await _ch.invokeMethod('schedule', {'id': id, 'at': at.millisecondsSinceEpoch, 'title': title, 'body': body});
    } catch (_) {}
  }

  static Future<void> cancel(int id) async {
    try {
      await _ch.invokeMethod('cancel', {'id': id});
    } catch (_) {}
  }

  static Future<void> show(int id, String title, String body) async {
    try {
      await _ch.invokeMethod('show', {'id': id, 'title': title, 'body': body});
    } catch (_) {}
  }
}

int _notifyIdOf(String id) => id.hashCode & 0x7fffffff;

/// 新建提醒：落库 + 登记系统闹钟。
Future<Reminder> addReminder(ChatStore store, {required DateTime at, required String title, String? convId, String? characterId}) async {
  await Notify.requestPermission();
  final r = Reminder(id: newId('rm'), at: at.millisecondsSinceEpoch, title: title, convId: convId, characterId: characterId);
  await store.extras.reminders.add(r);
  final who = characterId == null ? null : store.characters[characterId]?.name;
  await Notify.schedule(r.notifyId, at, who == null ? '提醒' : '$who 提醒你', title);
  return r;
}

/// 新建定时消息。
Future<ScheduledMsg> scheduleMessage(ChatStore store, {required String convId, required String content, required DateTime at}) async {
  await Notify.requestPermission();
  final s = ScheduledMsg(id: newId('sc'), convId: convId, content: content, at: at.millisecondsSinceEpoch);
  await store.extras.scheduled.add(s, front: false);
  await Notify.schedule(_notifyIdOf(s.id), at, '定时消息到点了', '发给 ${store.conv(convId)?.title ?? ''}：$content');
  return s;
}

Future<void> cancelScheduled(ChatStore store, ScheduledMsg s) async {
  await store.extras.scheduled.removeWhere((x) => x.id == s.id);
  await Notify.cancel(_notifyIdOf(s.id));
}

class BackgroundJobs with WidgetsBindingObserver {
  BackgroundJobs({required this.store, required this.onSend});
  final ChatStore store;

  /// 定时消息到点：调用方负责触发角色回复。
  final void Function(String convId) onSend;
  Timer? _timer;
  bool _running = false;

  Future<void> start() async {
    await store.extras.loadAll();
    // 重启手机后系统闹钟会丢：把未到点的提醒重新登记一遍
    final now = DateTime.now().millisecondsSinceEpoch;
    for (final r in store.extras.reminders.items) {
      if (!r.fired && r.at > now) {
        await Notify.schedule(r.notifyId, DateTime.fromMillisecondsSinceEpoch(r.at), '提醒', r.title);
      }
    }
    WidgetsBinding.instance.addObserver(this);
    _timer = Timer.periodic(const Duration(seconds: 15), (_) => tick());
    unawaited(tick());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(tick());
  }

  /// 检查一次：发出到点的定时消息，把到点的提醒标为已响并在会话里留一条系统消息。
  Future<void> tick([int? nowMs]) async {
    if (_running) return;
    _running = true;
    try {
      final now = nowMs ?? DateTime.now().millisecondsSinceEpoch;
      final due = dueScheduled(store.extras.scheduled.items, now);
      for (final s in due) {
        await store.extras.scheduled.removeWhere((x) => x.id == s.id);
        if (store.conv(s.convId) == null) continue;
        await store.addMessage(Message(
          id: newId('m'),
          convId: s.convId,
          senderId: 'me',
          content: s.content,
          createdAt: now,
          extra: const {'scheduled': true},
        ));
        onSend(s.convId);
      }
      var changed = false;
      for (final r in store.extras.reminders.items) {
        if (r.fired || r.at > now) continue;
        r.fired = true;
        changed = true;
        if (r.convId != null && store.conv(r.convId!) != null) {
          await store.addMessage(Message(
            id: newId('s'),
            convId: r.convId!,
            senderId: 'system',
            type: MsgType.system,
            content: '⏰ 提醒：${r.title}',
            createdAt: now,
          ));
        }
      }
      if (changed) await store.extras.reminders.touch();
    } finally {
      _running = false;
    }
  }

  void dispose() {
    _timer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
  }
}
