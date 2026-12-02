/// 日记 / 信（移植自旧版 engine/memory.ts 的 writeDiary / writeLetter 与 autoDiary.ts）。
library;

import '../data/chat_store.dart';
import '../data/extras.dart';
import '../data/models.dart';
import '../data/settings.dart';
import 'llm.dart';

String diaryPrompt(String charName, String userName, String recent, String date) =>
    '以「$charName」的第一人称写一篇今天（$date）的私人日记，像真人发在朋友圈/手账里的那种，100~200字，口语、有细节、有情绪，可以提到和$userName的聊天，也可以写自己的生活。\n'
    '最后单独一行写“心情：”加一个词或颜文字。不要标题。\n'
    '最近的聊天片段：\n${recent.isEmpty ? '（今天还没怎么聊）' : recent}';

String letterPrompt(String charName, String userName, String recent, String memories) =>
    '以「$charName」的身份给「$userName」写一封手写信，像真的恋人/好友写在信纸上那样：\n'
    '第一行写“标题：”加一个简短的标题；然后另起一行以“$userName：”开头写正文，300~500字，真诚、具体，提到你们之间真实发生过的小事和你记得的细节，不要空泛的抒情，不用 markdown；\n'
    '最后一行署名。\n'
    '你记得的事：${memories.isEmpty ? '（还不多）' : memories}\n'
    '最近的聊天：\n${recent.isEmpty ? '（暂无）' : recent}';

/// 拆出日记正文与心情。
(String content, String mood) splitDiary(String text) {
  final m = RegExp(r'(?:^|\n)\s*心情[:：]\s*(.+)\s*$').firstMatch(text);
  if (m == null) return (text.trim(), '');
  return (text.substring(0, m.start).trim(), m.group(1)!.trim());
}

/// 拆出信的标题与正文。
(String title, String content) splitLetter(String text) {
  final lines = text.trim().split('\n');
  final title = lines.first.replaceFirst(RegExp(r'^标题[:：]\s*'), '').trim();
  final body = lines.skip(1).join('\n').trim();
  return (title.length > 30 ? title.substring(0, 30) : title, body.isEmpty ? text.trim() : body);
}

Conversation? _directConv(ChatStore store, String characterId) =>
    store.conversations.where((c) => !c.isGroup && c.memberIds.firstOrNull == characterId).firstOrNull;

Future<String> _recent(ChatStore store, Settings s, Character ch, int n, {bool textOnly = false}) async {
  final conv = _directConv(store, ch.id);
  if (conv == null) return '';
  final msgs = (await store.load(conv.id)).messages.where((m) => !m.isSystem && (!textOnly || m.type == MsgType.text)).toList();
  final tail = msgs.length > n ? msgs.sublist(msgs.length - n) : msgs;
  return tail.map((m) => '${m.isMe ? s.userName : ch.name}: ${m.type == MsgType.text ? m.content : '[${m.type.name}]'}').join('\n');
}

Future<DiaryEntry> writeDiary(ChatStore store, Settings s, String characterId) async {
  final ch = store.characters[characterId];
  if (ch == null) throw StateError('角色不存在');
  if (s.apiKey.isEmpty) throw StateError('先在设置里填好模型 API Key');
  final recent = await _recent(store, s, ch, 30);
  final d = DateTime.now();
  final text = await s.client(model: ch.model).complete([
    ChatMsg('system', '你是${ch.name}。${ch.persona}'),
    ChatMsg('user', diaryPrompt(ch.name, s.userName, recent, '${d.month}月${d.day}日')),
  ], temperature: 0.9);
  final (content, mood) = splitDiary(text);
  if (content.isEmpty) throw StateError('模型没有写出日记内容');
  final e = DiaryEntry(id: newId('d'), characterId: ch.id, kind: 'diary', title: '', content: content, mood: mood, createdAt: nowMs());
  await store.extras.diaries.add(e);
  await store.db.setKv('diary.lastAt', '${e.createdAt}');
  return e;
}

Future<DiaryEntry> writeLetter(ChatStore store, Settings s, String characterId) async {
  final ch = store.characters[characterId];
  if (ch == null) throw StateError('角色不存在');
  if (s.apiKey.isEmpty) throw StateError('先在设置里填好模型 API Key');
  final recent = await _recent(store, s, ch, 40, textOnly: true);
  final mems = (await store.memories(ch.id)).map((m) => m.content).toList();
  final memText = (mems.length > 20 ? mems.sublist(mems.length - 20) : mems).join('；');
  final text = await s.client(model: ch.model).complete([
    ChatMsg('system', '你是${ch.name}。${ch.persona}'),
    ChatMsg('user', letterPrompt(ch.name, s.userName, recent, memText)),
  ], temperature: 0.9);
  final (title, content) = splitLetter(text);
  final e = DiaryEntry(id: newId('d'), characterId: ch.id, kind: 'letter', title: title, content: content, createdAt: nowMs());
  await store.extras.diaries.add(e);
  return e;
}

/// 每天自动让主角色写一篇日记：已配置模型、距上次 > 20 小时、24 小时内聊过天。静默失败。
Future<void> maybeAutoDiary(ChatStore store, Settings s, String mainId) async {
  try {
    if (s.apiKey.isEmpty) return;
    final last = int.tryParse(await store.db.getKv('diary.lastAt') ?? '') ?? 0;
    final now = nowMs();
    if (now - last < 20 * 3600 * 1000) return;
    final conv = _directConv(store, mainId);
    if (conv == null || now - conv.updatedAt > 24 * 3600 * 1000) return;
    await writeDiary(store, s, mainId);
  } catch (_) {}
}
