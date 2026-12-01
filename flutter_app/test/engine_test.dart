import 'dart:convert';

import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:musechat/core/agent_hub.dart';
import 'package:musechat/core/llm.dart';
import 'package:musechat/core/reply_engine.dart';
import 'package:musechat/data/chat_store.dart';
import 'package:musechat/data/db.dart';
import 'package:musechat/data/models.dart';
import 'package:musechat/data/settings.dart';
import 'package:shared_preferences/shared_preferences.dart';

String sse(List<Map<String, Object?>> deltas) =>
    '${deltas.map((d) => 'data: ${jsonEncode({'choices': [{'delta': d}]})}\n\n').join()}data: [DONE]\n\n';

void main() {
  test('streams thinking + multi-bubble reply + actions', () async {
    SharedPreferences.setMockInitialValues({});
    final settings = Settings.forTest(await SharedPreferences.getInstance());
    final store = ChatStore(AppDb(NativeDatabase.memory()));
    await store.init(userName: '忆忆');
    final agents = AgentHub(store: store, settings: settings);
    final engine = ReplyEngine(store: store, settings: settings, agents: agents)..debounce = const Duration(milliseconds: 10);
    late Map<String, Object?> sent;
    engine.clientFactory = (m) => OpenAiClient(
          baseUrl: 'https://x/v1',
          apiKey: 'k',
          model: 'deepseek-chat',
          client: MockClient.streaming((req, body) async {
            sent = jsonDecode(await utf8.decodeStream(body)) as Map<String, Object?>;
            return http.StreamedResponse(
              Stream.fromIterable([
                utf8.encode(sse([
                  {'reasoning_content': '她累了，'},
                  {'reasoning_content': '先陪着。'},
                  {'content': '那我陪'},
                  {'content': '你听会儿歌\n<remember>她今天很累</remember>\n早点'},
                  {'content': '睡哦'},
                ]))
              ]),
              200,
            );
          }),
        );
    const conv = 'c_muse';
    await store.load(conv);
    await store.addMessage(Message(id: 'u1', convId: conv, senderId: 'me', content: '就是有点累', createdAt: nowMs()));
    await engine.runTurn(conv);
    final msgs = store.state(conv).messages.where((m) => m.senderId == 'muse').toList();
    final reply = msgs.where((m) => m.turnId == msgs.last.turnId).toList();
    final texts = reply.map((m) => m.content).toList();
    expect(texts, ['那我陪你听会儿歌', '早点睡哦']);
    final first = reply.first;
    expect(first.thought!.text, '她累了，先陪着。');
    expect(first.thought!.steps.single, contains('记下来'));
    expect(reply.every((m) => m.status == MsgStatus.sent), isTrue);
    expect((await store.memories('muse')).single.content, '她今天很累');
    expect((sent['messages'] as List).first['role'], 'system');
    expect(sent['stream'], true);
    await store.db.close();
  });
}
