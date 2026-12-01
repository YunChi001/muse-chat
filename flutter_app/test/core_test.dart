import 'package:flutter_test/flutter_test.dart';
import 'package:musechat/core/actions.dart';
import 'package:musechat/core/llm.dart';
import 'package:musechat/core/relay.dart';
import 'package:musechat/core/splitter.dart';

void main() {
  test('splitter: newline / ||| / skip / names', () {
    expect(splitBubbles('在等你\n你呢 怎么还不睡'), ['在等你', '你呢 怎么还不睡']);
    expect(splitBubbles('a|||b[split]c'), ['a', 'b', 'c']);
    expect(splitBubbles('[skip]'), isEmpty);
    expect(splitBubbles('星瞳：哈哈哈', names: ['星瞳']), ['哈哈哈']);
  });

  test('streaming splitter emits complete bubbles early', () {
    final s = StreamingSplitter();
    expect(s.push('在'), isEmpty);
    expect(s.partial, '在');
    expect(s.push('等你\n你'), ['在等你']);
    expect(s.end(), ['你']);
  });

  test('think parser handles tags split across chunks', () {
    final p = ThinkParser();
    final out = p.push('<thi') + p.push('nk>她累了</th') + p.push('ink>先陪着\n') + p.flush();
    expect(p.thought.toString(), '她累了');
    expect(out, '先陪着\n');
    expect(extractThink('<think>x</think>hi').$2, 'hi');
  });

  test('actions: status / remind / remember / nudge', () {
    final now = DateTime(2026, 12, 1, 22, 0);
    final (text, acts) = extractActions('好 七点叫你<remind at="明天 7:00">起床</remind><status emoji="🎧" minutes="30">听歌中</status><nudge/>', now);
    expect(text, '好 七点叫你');
    expect(acts.length, 3);
    expect((acts[0] as RemindAction).at, DateTime(2026, 12, 2, 7, 0));
    expect((acts[1] as StatusAction).minutes, 30);
    expect(stripPartialTags('嗯<remind at="'), '嗯');
  });

  test('SSE line parsing (content + reasoning_content + DONE)', () {
    expect(parseSseLine('data: {"choices":[{"delta":{"content":"你好"}}]}')!.content, '你好');
    expect(parseSseLine('data: {"choices":[{"delta":{"reasoning_content":"想"}}]}')!.reasoning, '想');
    expect(parseSseLine(': keep-alive'), isNull);
    expect(() => parseSseLine('data: [DONE]'), throwsA(isA<SseDone>()));
  });

  test('relay: room codes, invite link, events, byte splitting', () {
    final code = genRoomCode();
    expect(code.length, 16);
    expect(isValidRoomCode(code), isTrue);
    final link = inviteLink('ntfy.sh/', code, 'Dawn');
    final p = parseInviteLink(link)!;
    expect(p.room, code);
    expect(p.base, 'https://ntfy.sh');
    expect(p.name, 'Dawn');
    expect(parseRelayEvent('{"event":"open","id":"x"}'), isNull);
    final m = parseRelayEvent('{"event":"message","id":"a1","time":10,"message":"嗨\\n在吗"}')!;
    expect(m.text, '嗨\n在吗');
    final f = parseRelayEvent('{"event":"message","id":"a2","message":"You received a file: a.png","attachment":{"name":"a.png","url":"https://x/a.png"}}')!;
    expect(f.text, '');
    expect(f.attachmentUrl, 'https://x/a.png');
    final parts = splitForRelay('中' * 3000);
    expect(parts.length, 3);
    expect(parts.join(), '中' * 3000);
    expect(RelayUrls('https://ntfy.sh', 'abc').sseOut, 'https://ntfy.sh/muse-abc-out/sse');
  });
}
