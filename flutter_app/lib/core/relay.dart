/// Agent 中继（ntfy 兼容，协议见 docs/PROTOCOL.md §6）。
library;

import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:http/http.dart' as http;

const String kDefaultRelay = 'https://ntfy.sh';
const String _alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';

String genRoomCode([int len = 16, Random? rnd]) {
  final r = rnd ?? Random.secure();
  return List.generate(len, (_) => _alphabet[r.nextInt(_alphabet.length)]).join();
}

bool isValidRoomCode(String code) => RegExp(r'^[a-z0-9]{8,40}$').hasMatch(code);

String normalizeBase(String? base) {
  var b = (base == null || base.trim().isEmpty ? kDefaultRelay : base).trim();
  while (b.endsWith('/')) {
    b = b.substring(0, b.length - 1);
  }
  return RegExp(r'^https?://').hasMatch(b) ? b : 'https://$b';
}

String topicIn(String code) => 'muse-$code-in';
String topicOut(String code) => 'muse-$code-out';

class RelayUrls {
  RelayUrls(String base, String code)
      : publishIn = '${normalizeBase(base)}/${topicIn(code)}',
        publishOut = '${normalizeBase(base)}/${topicOut(code)}',
        pollIn = '${normalizeBase(base)}/${topicIn(code)}/json?poll=1&since=all',
        sseOut = '${normalizeBase(base)}/${topicOut(code)}/sse';
  final String publishIn, publishOut, pollIn, sseOut;
}

String inviteLink(String base, String code, String name) =>
    'musechat://join?room=$code&relay=${Uri.encodeComponent(normalizeBase(base))}&name=${Uri.encodeComponent(name)}';

({String room, String base, String? name})? parseInviteLink(String link) {
  final m = RegExp(r'^musechat://join\?(.+)$').firstMatch(link.trim());
  if (m == null) return null;
  final q = Uri.splitQueryString(m[1]!);
  final room = q['room'] ?? '';
  if (!isValidRoomCode(room)) return null;
  return (room: room, base: normalizeBase(q['relay'] ?? kDefaultRelay), name: q['name']);
}

String buildInvitePrompt({required String base, required String code, required String agentName, required String userName, String? persona}) {
  final u = RelayUrls(base, code);
  return '''你好，$agentName！我想请你加入我的聊天 App「星瞳 Muse」，在里面以「$agentName」的身份和我（$userName）聊天。不需要任何 API Key 或账号，只要会发 HTTP 请求就行。

【房间码】$code（这是密钥，请不要公开）

【读取我的新消息】
GET ${u.pollIn.replaceFirst('since=all', 'since=<上次读到的消息 id，第一次用 all>')}
返回每行一个 JSON；只看 "event":"message" 的行，"message" 字段就是我说的话，"id" 记下来下次作为 since。
有附件时会有 "attachment":{"name","url"}，可以直接打开 url 查看图片/文件。

【发消息给我】
POST ${u.publishOut}
请求体直接放你要说的话（纯文本，UTF-8）。
- 想连发几条：用换行分隔，每行会变成一条单独的气泡。
- 想展示内心想法：放在 <think>…</think> 里，会显示成可折叠的思考块。
- 不要用 markdown。

【聊天方式】
像真人发微信一样：口语、短句、一次 1~4 条；每隔几秒到十几秒检查一次新消息，收到后再回复。${persona != null && persona.isNotEmpty ? '\n\n【你的人设】\n$persona' : ''}

准备好了就先 POST 一句打招呼吧～''';
}

class RelayMessage {
  const RelayMessage({required this.id, required this.time, required this.text, this.title, this.attachmentName, this.attachmentUrl, this.attachmentType});
  final String id;
  final int time;
  final String text;
  final String? title;
  final String? attachmentName;
  final String? attachmentUrl;
  final String? attachmentType;
}

RelayMessage? parseRelayEvent(Object raw) {
  Object? o = raw;
  if (raw is String) {
    try {
      o = jsonDecode(raw);
    } catch (_) {
      return null;
    }
  }
  if (o is! Map || o['event'] != 'message' || o['id'] is! String) return null;
  final text = o['message'] is String ? o['message'] as String : '';
  final att = o['attachment'];
  final hasAtt = att is Map && att['url'] is String;
  final clean = hasAtt && text.startsWith('You received a file: ') ? '' : text;
  if (clean.trim().isEmpty && !hasAtt) return null;
  return RelayMessage(
    id: o['id'] as String,
    time: ((o['time'] as num?) ?? 0).toInt() * 1000,
    text: clean,
    title: o['title'] as String?,
    attachmentName: hasAtt ? '${att['name'] ?? '附件'}' : null,
    attachmentUrl: hasAtt ? att['url'] as String : null,
    attachmentType: hasAtt ? att['type'] as String? : null,
  );
}

String formatOutgoing(String name, String text) => '$name：$text';

List<String> splitForRelay(String text, [int maxBytes = 3800]) {
  if (utf8.encode(text).length <= maxBytes) return [text];
  final out = <String>[];
  final cur = StringBuffer();
  var curBytes = 0;
  for (final r in text.runes) {
    final ch = String.fromCharCode(r);
    final b = utf8.encode(ch).length;
    if (curBytes + b > maxBytes) {
      out.add(cur.toString());
      cur.clear();
      curBytes = 0;
    }
    cur.write(ch);
    curBytes += b;
  }
  if (cur.isNotEmpty) out.add(cur.toString());
  return out;
}

enum RelayStatus { connecting, online, offline }

/// SSE 订阅 `-out` + 发布到 `-in`；断线指数退避（1.5s 起，最长 30s）。
class RelayClient {
  RelayClient({required this.base, required this.code, required this.onMessage, this.since = '', this.onStatus, http.Client? client})
      : _client = client ?? http.Client();
  final String base;
  final String code;
  final void Function(RelayMessage) onMessage;
  final void Function(RelayStatus)? onStatus;
  String since;
  final http.Client _client;
  bool _closed = false;
  int _retry = 0;
  StreamSubscription<String>? _sub;
  RelayStatus status = RelayStatus.offline;

  void _set(RelayStatus s) {
    status = s;
    onStatus?.call(s);
  }

  Future<void> connect() async {
    _closed = false;
    final url = RelayUrls(base, code).sseOut + (since.isNotEmpty ? '?since=${Uri.encodeComponent(since)}' : '');
    _set(RelayStatus.connecting);
    try {
      final req = http.Request('GET', Uri.parse(url))..headers['Accept'] = 'text/event-stream';
      final res = await _client.send(req);
      if (res.statusCode != 200) throw Exception('HTTP ${res.statusCode}');
      _retry = 0;
      _set(RelayStatus.online);
      _sub = res.stream.transform(utf8.decoder).transform(const LineSplitter()).listen((line) {
        if (!line.startsWith('data:')) return;
        final m = parseRelayEvent(line.substring(5).trim());
        if (m == null) return;
        since = m.id;
        onMessage(m);
      }, onDone: _reconnect, onError: (_) => _reconnect(), cancelOnError: true);
    } catch (_) {
      _reconnect();
    }
  }

  void _reconnect() {
    _sub = null;
    _set(RelayStatus.offline);
    if (_closed) return;
    final wait = min(30000, (1500 * pow(2, _retry++)).toInt());
    Timer(Duration(milliseconds: wait), () {
      if (!_closed) connect();
    });
  }

  void close() {
    _closed = true;
    _sub?.cancel();
    _sub = null;
    _set(RelayStatus.offline);
  }

  Future<void> publish(String text, {String? title}) async {
    final url = RelayUrls(base, code).publishIn;
    for (final part in splitForRelay(text)) {
      final u = title != null ? '$url?title=${Uri.encodeComponent(title)}' : url;
      final r = await _client.post(Uri.parse(u), body: utf8.encode(part));
      if (r.statusCode >= 300) throw Exception('中继发送失败（HTTP ${r.statusCode}）');
    }
  }

  Future<String?> publishFile(List<int> bytes, String name, {String caption = ''}) async {
    final url = RelayUrls(base, code).publishIn;
    final q = '?filename=${Uri.encodeComponent(name)}${caption.isNotEmpty ? '&message=${Uri.encodeComponent(caption)}' : ''}';
    final r = await _client.put(Uri.parse(url + q), body: bytes);
    if (r.statusCode >= 300) return null;
    try {
      final j = jsonDecode(r.body);
      return (j is Map && j['attachment'] is Map) ? (j['attachment'] as Map)['url'] as String? : null;
    } catch (_) {
      return null;
    }
  }
}
