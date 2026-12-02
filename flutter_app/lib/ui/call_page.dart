/// 语音通话页（移植自旧版 pages/CallPage.tsx）：接通后 TA 先开口；你打字说话，TA 流式想、
/// 系统 TTS 读出来；中间有随音量起伏的有机光环；挂断时把通话内容和「语音通话 mm:ss」记进聊天。
/// 光环是一个独立 RepaintBoundary 里的 CustomPainter（5 条 120 点闭合路径，无模糊、无 saveLayer），
/// 页面离开 / 被覆盖时 Ticker 自动停（TickerMode）。
library;

import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../core/llm.dart';
import '../core/prompt.dart';
import '../core/splitter.dart';
import '../data/chat_store.dart';
import '../data/models.dart';
import '../glass/glass.dart';
import '../services.dart';
import 'common.dart';

class Tts {
  Tts._();
  static const _ch = MethodChannel('musechat/tts');

  /// 读完返回 true；失败 / 被打断返回 false。非 Android 时按字数估个时长。
  static Future<bool> speak(String text, {double rate = 1.0}) async {
    final clean = cleanForSpeech(text);
    try {
      return await _ch.invokeMethod<bool>('speak', {'text': clean, 'rate': rate}) ?? false;
    } catch (_) {
      await Future<void>.delayed(Duration(milliseconds: math.min(6000, clean.length * 180)));
      return false;
    }
  }

  static Future<void> stop() async {
    try {
      await _ch.invokeMethod('stop');
    } catch (_) {}
  }
}

/// 朗读前去掉括号里的动作描写和装饰符号。
String cleanForSpeech(String s) => s.replaceAll(RegExp(r'[\(（][^)）]*[\)）]'), '').replaceAll(RegExp(r'[~～♡✧✦*]'), '').trim();

String formatCallDuration(int sec) => '${(sec ~/ 60).toString().padLeft(2, '0')}:${(sec % 60).toString().padLeft(2, '0')}';

enum CallState { connecting, listening, thinking, speaking }

class CallPage extends StatefulWidget {
  const CallPage({super.key, required this.convId, required this.characterId});
  final String convId;
  final String characterId;
  @override
  State<CallPage> createState() => _CallPageState();
}

class _CallPageState extends State<CallPage> {
  final _input = TextEditingController();
  final _lines = <(bool me, String text)>[];
  final _started = DateTime.now();
  final ValueNotifier<double> _level = ValueNotifier(0.1);
  final ValueNotifier<int> _sec = ValueNotifier(0);
  CallState _state = CallState.connecting;
  String _sub = '';
  int _gen = 0;
  Timer? _clock;
  Timer? _kickoff;
  bool _ended = false;

  @override
  void initState() {
    super.initState();
    _clock = Timer.periodic(const Duration(milliseconds: 500), (_) => _sec.value = DateTime.now().difference(_started).inSeconds);
    _kickoff = Timer(const Duration(milliseconds: 900), () => _say());
  }

  @override
  void dispose() {
    _gen++;
    _clock?.cancel();
    _kickoff?.cancel();
    Tts.stop();
    _input.dispose();
    _level.dispose();
    _sec.dispose();
    super.dispose();
  }

  Future<void> _say([String? userText]) async {
    if (!mounted) return;
    final svc = context.svc;
    final ch = svc.store.characters[widget.characterId];
    if (ch == null) return;
    if (svc.settings.apiKey.isEmpty) {
      toast(context, '先在设置里填好模型 API Key');
      setState(() => _state = CallState.listening);
      return;
    }
    if (userText != null) _lines.add((true, userText));
    final gen = ++_gen;
    await Tts.stop();
    setState(() => _state = CallState.thinking);
    _level.value = 0.25;
    try {
      final history = (await svc.store.load(widget.convId)).messages;
      final names = {for (final c in svc.store.characters.values) c.id: c.name};
      final ctx = buildContext(history, ch.id, names, limit: 16, userName: svc.settings.userName);
      for (final l in _lines) {
        ctx.add(ChatMsg(l.$1 ? 'user' : 'assistant', l.$2));
      }
      if (ctx.isEmpty || ctx.last.role != 'user') ctx.add(const ChatMsg('user', '（电话接通了）'));
      final sys = '${buildSystemPrompt(c: ch, userName: svc.settings.userName, memories: await svc.store.memories(ch.id), innerThoughts: false)}'
          '\n\n【现在你们在打语音电话】说话要口语、自然、简短，一次说 1~2 句，不要用颜文字和表情符号，不要换行，不要动作描写。';
      final think = ThinkParser();
      var text = '';
      await for (final d in svc.settings.client(model: ch.model).stream([ChatMsg('system', sys), ...ctx], maxTokens: 300)) {
        if (gen != _gen || !mounted) return;
        final c = d.content;
        if (c != null) {
          text += think.push(c);
          setState(() => _sub = text.replaceAll('\n', ' '));
        }
      }
      text = (text + think.flush()).replaceAll(RegExp(r'\n+'), ' ').trim();
      if (gen != _gen || !mounted || text.isEmpty) return;
      _lines.add((false, text));
      setState(() {
        _sub = text;
        _state = CallState.speaking;
      });
      _level.value = 1;
      await Tts.speak(text);
      if (gen != _gen || !mounted) return;
      _level.value = 0.15;
      setState(() => _state = CallState.listening);
    } catch (e) {
      if (gen == _gen && mounted) {
        toast(context, e is LlmError ? e.message : '$e');
        setState(() => _state = CallState.listening);
      }
    }
  }

  Future<void> _hangup() async {
    if (_ended) return;
    _ended = true;
    _gen++;
    await Tts.stop();
    if (!mounted) return;
    final store = context.svc.store;
    final dur = DateTime.now().difference(_started).inSeconds;
    var at = nowMs() - _lines.length * 10;
    for (final l in _lines) {
      await store.addMessage(Message(
          id: newId('m'), convId: widget.convId, senderId: l.$1 ? 'me' : widget.characterId, content: l.$2, createdAt: at++, status: MsgStatus.read),
          countUnread: false);
    }
    await store.addMessage(Message(
        id: newId('m'), convId: widget.convId, senderId: 'system-ctx', type: MsgType.system, content: '语音通话 ${formatCallDuration(dur)}', createdAt: at++));
    if (mounted) Navigator.of(context).maybePop();
  }

  void _send() {
    final t = _input.text.trim();
    _input.clear();
    if (t.isNotEmpty) _say(t);
  }

  @override
  Widget build(BuildContext context) {
    final ch = context.svc.store.characters[widget.characterId];
    final name = ch?.name ?? 'TA';
    final label = switch (_state) {
      CallState.connecting => '正在接通…',
      CallState.listening => '在听你说…',
      CallState.thinking => '$name 在想…',
      CallState.speaking => '$name 在说…',
    };
    final kb = MediaQuery.viewInsetsOf(context).bottom;
    return PopScope(
      canPop: _ended,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _hangup();
      },
      child: GlassPage(
        child: Padding(
          padding: EdgeInsets.only(top: MediaQuery.paddingOf(context).top + 16, bottom: (kb > 0 ? kb : MediaQuery.paddingOf(context).bottom) + 16),
          child: Column(
            children: [
              Avatar(avatar: ch?.avatar ?? 'preset:muse', name: name, size: 72),
              const SizedBox(height: 10),
              Text(name, style: glassText(context, size: 22, weight: FontWeight.w800)),
              ValueListenableBuilder<int>(
                valueListenable: _sec,
                builder: (context, s, _) => Text(formatCallDuration(s), style: glassText(context, size: 14, opacity: 0.6)),
              ),
              Expanded(
                child: RepaintBoundary(
                  child: _Blob(level: _level, color: glassFg(context)),
                ),
              ),
              AnimatedSwitcher(
                duration: const Duration(milliseconds: 200),
                child: Text(label, key: ValueKey(_state), style: glassText(context, size: 14, opacity: 0.7)),
              ),
              const SizedBox(height: 10),
              if (_sub.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  child: GlassPanel(
                    padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
                    child: Text(_sub, maxLines: 4, overflow: TextOverflow.ellipsis, style: glassText(context, size: 15)),
                  ),
                ),
              const SizedBox(height: 14),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: Row(
                  children: [
                    Expanded(
                      child: GlassPanel(
                        mode: GlassMode.overlay,
                        shape: const GlassShape.rrect(23),
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        child: TextField(
                          controller: _input,
                          onSubmitted: (_) => _send(),
                          textInputAction: TextInputAction.send,
                          style: glassText(context, size: 16),
                          cursorColor: accentOf(context),
                          decoration: InputDecoration(
                            border: InputBorder.none,
                            hintText: '说点什么…',
                            hintStyle: glassText(context, size: 16, opacity: 0.45),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    GlassRoundButton(icon: Icons.arrow_upward_rounded, size: 46, tooltip: '发送', onTap: _send),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              Pressable(
                onTap: _hangup,
                child: Semantics(
                  button: true,
                  label: '挂断',
                  child: GlassPanel(
                    shape: const GlassShape.circle(),
                    width: 68,
                    height: 68,
                    tint: const Color(0xCCE5546F),
                    child: const Center(child: Icon(Icons.call_end_rounded, color: Color(0xFFFFFFFF), size: 30)),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// 有机形变的同心光环 + 浮尘（旧版 Blob 的 Canvas 版）。
class _Blob extends StatefulWidget {
  const _Blob({required this.level, required this.color});
  final ValueListenable<double> level;
  final Color color;
  @override
  State<_Blob> createState() => _BlobState();
}

class _BlobState extends State<_Blob> with SingleTickerProviderStateMixin {
  late final Ticker _ticker;
  final ValueNotifier<double> _t = ValueNotifier(0);
  double _amp = 0.2;
  late final List<(double a, double r, double s, double v)> _dust;

  @override
  void initState() {
    super.initState();
    final rnd = math.Random(7);
    _dust = List.generate(70, (_) => (rnd.nextDouble() * math.pi * 2, 0.25 + rnd.nextDouble() * 0.75, rnd.nextDouble() * 1.4 + 0.3, (rnd.nextDouble() - 0.5) * 0.002));
    _ticker = createTicker((e) {
      _amp += (widget.level.value - _amp) * 0.08;
      _t.value = e.inMicroseconds / 1e6;
    })
      ..start();
  }

  @override
  void dispose() {
    _ticker.dispose();
    _t.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => CustomPaint(painter: _BlobPainter(_t, () => _amp, _dust, widget.color), size: Size.infinite);
}

class _BlobPainter extends CustomPainter {
  _BlobPainter(this.t, this.amp, this.dust, this.color) : super(repaint: t);
  final ValueListenable<double> t;
  final double Function() amp;
  final List<(double, double, double, double)> dust;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final cx = size.width / 2, cy = size.height / 2, r0 = math.min(size.width, size.height) * 0.3;
    final time = t.value, a0 = amp();
    canvas.drawCircle(
      Offset(cx, cy),
      r0 * 1.1,
      Paint()
        ..shader = RadialGradient(colors: const [Color(0x59787882), Color(0x1FA0A0AA), Color(0x00A0A0AA)], stops: const [0, 0.6, 1])
            .createShader(Rect.fromCircle(center: Offset(cx, cy), radius: r0 * 1.1)),
    );
    for (var k = 0; k < 5; k++) {
      final path = Path();
      for (var i = 0; i <= 120; i++) {
        final a = i / 120 * math.pi * 2;
        final wob = math.sin(a * 3 + time * (0.9 + k * 0.2) + k) * (0.05 + a0 * 0.07) +
            math.sin(a * 5 - time * 1.3 + k * 2) * (0.03 + a0 * 0.05) +
            math.sin(a * 2 + time * 0.6) * 0.03;
        final r = r0 * (0.82 + k * 0.09) * (1 + wob);
        final p = Offset(cx + math.cos(a) * r, cy + math.sin(a) * r);
        i == 0 ? path.moveTo(p.dx, p.dy) : path.lineTo(p.dx, p.dy);
      }
      path.close();
      canvas.drawPath(
        path,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.1 - k * 0.12
          ..color = color.withValues(alpha: 0.55 - k * 0.08),
      );
    }
    final dot = Paint();
    for (final d in dust) {
      final a = d.$1 + d.$4 * time * 60;
      final rr = r0 * 1.6 * d.$2 + math.sin(time + a * 3) * 4;
      dot.color = color.withValues(alpha: (0.25 + 0.25 * math.sin(time * 2 + a * 5)).clamp(0.0, 1.0));
      canvas.drawRect(Rect.fromLTWH(cx + math.cos(a) * rr, cy + math.sin(a) * rr, d.$3, d.$3), dot);
    }
  }

  @override
  bool shouldRepaint(_BlobPainter o) => o.color != color;
}
