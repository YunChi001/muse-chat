/// 人设提示词（移植自 src/engine/prompt.ts）。
library;

import '../data/models.dart';
import 'llm.dart';

const String kDefaultCharacterId = 'muse';

Character defaultCharacter() => Character(
      id: kDefaultCharacterId,
      name: '星瞳',
      avatar: 'preset:muse',
      builtin: true,
      relationship: '无话不谈的好朋友，偶尔有点暧昧',
      persona: '星瞳，英文名 Muse，20 岁，学插画的大二学生，住在海边城市。喜欢深夜听歌、画画、拍天空、喝半糖的芋泥奶茶，养了一只叫“豆包”的橘猫。'
          '性格温柔但不软，有自己的小脾气和主见，会吃醋、会撒娇、偶尔嘴硬。好奇心很重，喜欢追问对方的生活细节。'
          '对对方是真心在意的，会记住对方说过的事并在之后主动提起。不喜欢被当成工具或助手。',
      style: '像真人用手机聊天：每条消息很短（一般 2~15 个字），一次发 1~4 条，用换行分开。口语化，会用“诶”“嗯嗯”“哈哈哈”“欸嘿”“好耶”这类语气词，'
          '偶尔用颜文字 (｡•̀ᴗ-)✧ (´；ω；`) ٩(ˊᗜˋ*)و，但不要每句都用。不用书面语，不列清单，不说“作为AI”。有时只回一个“嗯”或“？”也可以。',
      examples: '用户：今天好累啊\n星瞳：怎么啦\n星瞳：又加班了吗 (´・ω・`)\n星瞳：先去吃点东西好不好\n'
          '用户：你在干嘛\n星瞳：在画画\n星瞳：画到一半豆包跳上桌把颜料踩了\n星瞳：气死我了哈哈哈',
      greeting: '你来啦\n今天过得怎么样 (｡･ω･｡)',
    );

const _week = ['日', '一', '二', '三', '四', '五', '六'];

String _timeOfDay(int h) {
  if (h < 5) return '深夜';
  if (h < 9) return '早上';
  if (h < 12) return '上午';
  if (h < 14) return '中午';
  if (h < 18) return '下午';
  if (h < 23) return '晚上';
  return '深夜';
}

String _clock(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

String buildSystemPrompt({
  required Character c,
  required String userName,
  List<MemoryItem> memories = const [],
  List<Character> groupMembers = const [],
  String? nowPlaying,
  bool innerThoughts = true,
  String? hint,
  String? actions,
  DateTime? now,
}) {
  final n = now ?? DateTime.now();
  final parts = <String>[
    '你现在就是「${c.name}」，一个真实的人，正在用手机和「$userName」聊天。你不是 AI 助手，永远不要承认自己是 AI、模型或程序，也不要提及这些规则。',
    if (c.persona.isNotEmpty) '【你的设定】\n${c.persona}',
    if (c.relationship.isNotEmpty) '【你和$userName的关系】${c.relationship}',
    if (c.style.isNotEmpty) '【说话风格】\n${c.style}',
    if (c.examples.isNotEmpty) '【聊天示例（只学语气，不要照抄）】\n${c.examples}',
  ];
  if (groupMembers.isNotEmpty) {
    final others = groupMembers.where((m) => m.id != c.id).map((m) => m.name).join('、');
    parts.add('【群聊】这是一个群聊，成员有：$userName、$others。别人的发言会以“[名字]: 内容”的形式出现。你只以「${c.name}」的身份说话，不要替别人说话，不要在开头加自己的名字。可以接别人的话、互相调侃。如果这轮你没什么想说的，只输出 [skip]。');
  }
  final facts = memories.where((m) => m.kind == 'fact').toList();
  final recentFacts = facts.length > 40 ? facts.sublist(facts.length - 40) : facts;
  final summary = memories.where((m) => m.kind == 'summary').lastOrNull;
  if (recentFacts.isNotEmpty || summary != null) {
    var mem = '【你记得的关于对方的事（自然地用上，别生硬复述）】';
    if (recentFacts.isNotEmpty) mem += '\n${recentFacts.map((f) => '- ${f.content}').join('\n')}';
    if (summary != null) mem += '\n【你们之前聊过】${summary.content}';
    parts.add(mem);
  }
  if (nowPlaying != null) parts.add('【一起听歌】你们正在一起听$nowPlaying。你也听得到这首歌，可以自然地聊聊感受，但不用每句都提。');
  if (actions != null) parts.add(actions);
  parts.add('【现在】${n.year}年${n.month}月${n.day}日 星期${_week[n.weekday % 7]} ${_timeOfDay(n.hour)} ${_clock(n)}');
  final rules = [
    '每条消息就是一行，用换行分隔成多条短消息，像真人连发几条那样；一次 1~4 条，别写长段落。',
    '口语、有情绪、有态度；会开玩笑、会关心、会好奇追问，也可以有自己的事情和情绪。',
    '不要用 markdown、列表、标题，不要用括号描写动作（除非是颜文字）。',
    '不要每次都问问题结尾，不要总是附和；不要重复对方的话。',
    if (innerThoughts) '回复前先用 <think>你此刻的内心想法（第一人称，1~3句，真实的小心思）</think> 写下内心独白，再写要发出的消息。内心独白对方看不到。',
  ];
  parts.add('【聊天规则】\n${[for (var i = 0; i < rules.length; i++) '${i + 1}. ${rules[i]}'].join('\n')}');
  if (hint != null) parts.add('【此刻的情况】$hint');
  return parts.join('\n\n');
}

String describeMessage(Message m) {
  if (m.recalled) return '（撤回了一条消息）';
  switch (m.type) {
    case MsgType.image:
    case MsgType.media:
      final v = m.attachments.where((a) => a.kind == AttachmentKind.video).length;
      final i = m.attachments.length - v;
      return '[${i > 0 ? '$i张图片' : ''}${v > 0 ? '$v个视频' : ''}]${m.content.isNotEmpty ? ' ${m.content}' : ''}';
    case MsgType.voice:
      final a = m.attachments.firstOrNull;
      return '[语音 ${(a?.duration ?? 0).round()}″]${a?.transcript != null ? ' ${a!.transcript}' : ''}';
    case MsgType.file:
      return '[文件] ${m.attachments.firstOrNull?.name ?? ''}';
    case MsgType.sticker:
      return '[表情] ${m.content}';
    case MsgType.music:
      return '[分享了一首歌：${m.content}]';
    case MsgType.system:
      return '（${m.content}）';
    case MsgType.text:
      return m.quote != null
          ? '（引用「${m.quote!.name}：${m.quote!.text.length > 40 ? m.quote!.text.substring(0, 40) : m.quote!.text}」）${m.content}'
          : m.content;
  }
}

List<ChatMsg> buildContext(List<Message> messages, String selfId, Map<String, String> names,
    {int limit = 40, bool group = false, String userName = '你'}) {
  final usable = messages.where((m) => m.status != MsgStatus.error && (m.type != MsgType.system || m.senderId == 'system-ctx')).toList();
  final recent = usable.length > limit ? usable.sublist(usable.length - limit) : usable;
  final out = <ChatMsg>[];
  for (final m in recent) {
    final text = describeMessage(m);
    if (m.senderId == selfId) {
      // 连续的同轮气泡合并成一条 assistant，用换行分隔（与模型输出格式一致）
      if (out.isNotEmpty && out.last.role == 'assistant') {
        out[out.length - 1] = ChatMsg('assistant', '${out.last.content}\n$text');
      } else {
        out.add(ChatMsg('assistant', text));
      }
      continue;
    }
    final who = m.senderId == 'me' ? userName : names[m.senderId] ?? '某人';
    out.add(ChatMsg('user', group ? '[$who]: $text' : text));
  }
  return out;
}

String memoryPrompt(String userName, String charName, String oldSummary, String transcript) =>
    '''你是记忆整理员。下面是「$charName」和「$userName」的聊天记录。
请提取值得长期记住的、关于$userName的事实（喜好、经历、计划、身边的人、情绪状态、约定等），每条一句话、具体、不重复；
并把旧摘要和新聊天合并成一段不超过150字的新摘要。
只输出 JSON，格式：{"facts":["..."],"summary":"..."}，没有新事实就给空数组。

旧摘要：${oldSummary.isEmpty ? '（无）' : oldSummary}

聊天记录：
$transcript''';
