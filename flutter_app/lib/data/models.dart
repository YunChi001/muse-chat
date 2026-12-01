/// 数据模型（对应旧版 src/types.ts）。复杂字段以 JSON 存进数据库。
library;

import 'dart:convert';

enum MsgType { text, image, sticker, music, system, media, voice, file }

enum MsgStatus { sending, sent, read, error }

T _enumOr<T extends Enum>(List<T> values, Object? name, T fallback) {
  for (final v in values) {
    if (v.name == name) return v;
  }
  return fallback;
}

class Thought {
  Thought({this.text = '', this.ms = 0, this.source = 'tag', this.steps = const []});
  String text;

  /// 思考耗时（毫秒）
  int ms;

  /// reasoning（模型原生）/ tag（<think> 标签）
  String source;
  List<String> steps;

  Map<String, Object?> toJson() => {'text': text, 'ms': ms, 'source': source, if (steps.isNotEmpty) 'steps': steps};
  static Thought? fromJson(Object? j) {
    if (j is! Map) return null;
    return Thought(
      text: (j['text'] ?? '') as String,
      ms: (j['ms'] as num?)?.toInt() ?? 0,
      source: (j['source'] ?? 'tag') as String,
      steps: [
        for (final s in (j['steps'] as List? ?? const []))
          if (s is String) s else if (s is Map) '${s['icon'] ?? ''} ${s['label'] ?? ''}'.trim()
      ],
    );
  }
}

class Quote {
  const Quote({required this.id, required this.text, required this.name});
  final String id;
  final String text;
  final String name;
  Map<String, Object?> toJson() => {'id': id, 'text': text, 'name': name};
  static Quote? fromJson(Object? j) =>
      j is Map ? Quote(id: '${j['id']}', text: '${j['text'] ?? ''}', name: '${j['name'] ?? ''}') : null;
}

enum AttachmentKind { image, video, audio, file }

class Attachment {
  Attachment({
    required this.id,
    required this.kind,
    required this.name,
    this.mime = 'application/octet-stream',
    this.size = 0,
    this.path,
    this.url,
    this.width,
    this.height,
    this.duration,
    this.waveform,
    this.transcript,
  });
  final String id;
  final AttachmentKind kind;
  final String name;
  final String mime;
  final int size;

  /// 本机文件路径（App 私有目录）；远端附件用 url
  final String? path;
  final String? url;
  final int? width;
  final int? height;

  /// 秒
  final double? duration;
  final List<double>? waveform;
  final String? transcript;

  Map<String, Object?> toJson() => {
        'id': id,
        'kind': kind.name,
        'name': name,
        'mime': mime,
        'size': size,
        if (path != null) 'path': path,
        if (url != null) 'url': url,
        if (width != null) 'width': width,
        if (height != null) 'height': height,
        if (duration != null) 'duration': duration,
        if (waveform != null) 'waveform': waveform,
        if (transcript != null) 'transcript': transcript,
      };

  static Attachment fromJson(Map j) => Attachment(
        id: '${j['id']}',
        kind: _enumOr(AttachmentKind.values, j['kind'], AttachmentKind.file),
        name: '${j['name'] ?? '文件'}',
        mime: '${j['mime'] ?? 'application/octet-stream'}',
        size: (j['size'] as num?)?.toInt() ?? 0,
        path: j['path'] as String?,
        url: j['url'] as String?,
        width: (j['width'] as num?)?.toInt(),
        height: (j['height'] as num?)?.toInt(),
        duration: (j['duration'] as num?)?.toDouble(),
        waveform: (j['waveform'] as List?)?.whereType<num>().map((e) => e.toDouble()).toList(),
        transcript: j['transcript'] as String?,
      );
}

class Message {
  Message({
    required this.id,
    required this.convId,
    required this.senderId,
    this.type = MsgType.text,
    this.content = '',
    this.thought,
    this.createdAt = 0,
    this.status = MsgStatus.sent,
    this.error,
    this.turnId,
    this.quote,
    this.attachments = const [],
    this.recalled = false,
    this.editedAt,
    this.reactions = const {},
    this.extra = const {},
  });

  final String id;
  final String convId;

  /// 'me' = 用户；'system' / 'system-ctx' = 系统；其余为角色 id
  final String senderId;
  MsgType type;
  String content;
  Thought? thought;
  int createdAt;
  MsgStatus status;
  String? error;
  String? turnId;
  Quote? quote;
  List<Attachment> attachments;
  bool recalled;
  int? editedAt;
  Map<String, List<String>> reactions;

  /// 其余字段（music / sticker 图片 等）
  Map<String, Object?> extra;

  bool get isMe => senderId == 'me';
  bool get isSystem => type == MsgType.system;

  Map<String, Object?> toJson() => {
        'id': id,
        'convId': convId,
        'senderId': senderId,
        'type': type.name,
        'content': content,
        if (thought != null) 'thought': thought!.toJson(),
        'createdAt': createdAt,
        'status': status.name,
        if (error != null) 'error': error,
        if (turnId != null) 'turnId': turnId,
        if (quote != null) 'quote': quote!.toJson(),
        if (attachments.isNotEmpty) 'attachments': [for (final a in attachments) a.toJson()],
        if (recalled) 'recalled': true,
        if (editedAt != null) 'editedAt': editedAt,
        if (reactions.isNotEmpty) 'reactions': reactions,
        if (extra.isNotEmpty) 'extra': extra,
      };

  static Message fromJson(Map j) => Message(
        id: '${j['id']}',
        convId: '${j['convId']}',
        senderId: '${j['senderId']}',
        type: _enumOr(MsgType.values, j['type'], MsgType.text),
        content: '${j['content'] ?? ''}',
        thought: Thought.fromJson(j['thought']),
        createdAt: (j['createdAt'] as num?)?.toInt() ?? 0,
        status: _enumOr(MsgStatus.values, j['status'], MsgStatus.sent),
        error: j['error'] as String?,
        turnId: j['turnId'] as String?,
        quote: Quote.fromJson(j['quote']),
        attachments: [for (final a in (j['attachments'] as List? ?? const [])) if (a is Map) Attachment.fromJson(a)],
        recalled: j['recalled'] == true,
        editedAt: (j['editedAt'] as num?)?.toInt(),
        reactions: {
          for (final e in ((j['reactions'] as Map?) ?? const {}).entries)
            '${e.key}': [for (final v in (e.value as List? ?? const [])) '$v']
        },
        extra: Map<String, Object?>.from((j['extra'] as Map?) ?? const {}),
      );

  String encode() => jsonEncode(toJson());
}

class UserStatus {
  const UserStatus({this.kind = 'online', this.emoji, this.text, this.until});
  final String kind; // online busy music custom away
  final String? emoji;
  final String? text;
  final int? until;

  bool get expired => until != null && DateTime.now().millisecondsSinceEpoch > until!;
  String get label {
    if (expired) return '在线';
    return switch (kind) {
      'busy' => text ?? '忙碌',
      'music' => text ?? '听歌中',
      'away' => text ?? '离开',
      'custom' => text ?? '',
      _ => text ?? '在线',
    };
  }

  Map<String, Object?> toJson() => {'kind': kind, 'emoji': emoji, 'text': text, 'until': until};
  static UserStatus? fromJson(Object? j) => j is Map
      ? UserStatus(
          kind: '${j['kind'] ?? 'online'}',
          emoji: j['emoji'] as String?,
          text: j['text'] as String?,
          until: (j['until'] as num?)?.toInt())
      : null;
}

class AgentLink {
  AgentLink({required this.kind, this.room, this.base, this.since, this.sentUpTo, this.joinedAt, this.lastSeen});
  final String kind; // relay | manual
  String? room;
  String? base;
  String? since;
  int? sentUpTo;
  int? joinedAt;
  int? lastSeen;

  Map<String, Object?> toJson() => {
        'kind': kind,
        'room': room,
        'base': base,
        'since': since,
        'sentUpTo': sentUpTo,
        'joinedAt': joinedAt,
        'lastSeen': lastSeen,
      };
  static AgentLink? fromJson(Object? j) => j is Map
      ? AgentLink(
          kind: '${j['kind'] ?? 'relay'}',
          room: j['room'] as String?,
          base: j['base'] as String?,
          since: j['since'] as String?,
          sentUpTo: (j['sentUpTo'] as num?)?.toInt(),
          joinedAt: (j['joinedAt'] as num?)?.toInt(),
          lastSeen: (j['lastSeen'] as num?)?.toInt(),
        )
      : null;
}

class Character {
  Character({
    required this.id,
    required this.name,
    this.avatar = 'preset:muse',
    this.persona = '',
    this.style = '',
    this.relationship = '',
    this.examples = '',
    this.greeting = '',
    this.model,
    this.builtin = false,
    this.createdAt = 0,
    this.signature,
    this.status,
    this.agent,
  });
  final String id;
  String name;

  /// 'preset:xxx' 或本机图片路径
  String avatar;
  String persona;
  String style;
  String relationship;
  String examples;
  String greeting;
  String? model;
  bool builtin;
  int createdAt;
  String? signature;
  UserStatus? status;
  AgentLink? agent;

  Map<String, Object?> toJson() => {
        'id': id,
        'name': name,
        'avatar': avatar,
        'persona': persona,
        'style': style,
        'relationship': relationship,
        'examples': examples,
        'greeting': greeting,
        'model': model,
        'builtin': builtin,
        'createdAt': createdAt,
        'signature': signature,
        'status': status?.toJson(),
        'agent': agent?.toJson(),
      };

  static Character fromJson(Map j) => Character(
        id: '${j['id']}',
        name: '${j['name'] ?? '未命名'}',
        avatar: '${j['avatar'] ?? 'preset:muse'}',
        persona: '${j['persona'] ?? ''}',
        style: '${j['style'] ?? ''}',
        relationship: '${j['relationship'] ?? ''}',
        examples: '${j['examples'] ?? ''}',
        greeting: '${j['greeting'] ?? ''}',
        model: j['model'] as String?,
        builtin: j['builtin'] == true,
        createdAt: (j['createdAt'] as num?)?.toInt() ?? 0,
        signature: j['signature'] as String?,
        status: UserStatus.fromJson(j['status']),
        agent: AgentLink.fromJson(j['agent']),
      );
}

class Conversation {
  Conversation({
    required this.id,
    required this.title,
    this.kind = 'single',
    this.memberIds = const [],
    this.pinned = false,
    this.updatedAt = 0,
    this.lastPreview = '',
    this.unread = 0,
    this.muted = false,
    this.draft,
  });
  final String id;
  String title;
  String kind; // single | group
  List<String> memberIds;
  bool pinned;
  int updatedAt;
  String lastPreview;
  int unread;
  bool muted;
  String? draft;

  bool get isGroup => kind == 'group';

  Map<String, Object?> toJson() => {
        'id': id,
        'title': title,
        'kind': kind,
        'memberIds': memberIds,
        'pinned': pinned,
        'updatedAt': updatedAt,
        'lastPreview': lastPreview,
        'unread': unread,
        'muted': muted,
        'draft': draft,
      };

  static Conversation fromJson(Map j) => Conversation(
        id: '${j['id']}',
        title: '${j['title'] ?? ''}',
        kind: '${j['kind'] ?? 'single'}',
        memberIds: [for (final m in (j['memberIds'] as List? ?? const [])) '$m'],
        pinned: j['pinned'] == true,
        updatedAt: (j['updatedAt'] as num?)?.toInt() ?? 0,
        lastPreview: '${j['lastPreview'] ?? ''}',
        unread: (j['unread'] as num?)?.toInt() ?? 0,
        muted: j['muted'] == true,
        draft: j['draft'] as String?,
      );
}

class MemoryItem {
  MemoryItem({required this.id, required this.characterId, this.kind = 'fact', required this.content, this.createdAt = 0});
  final String id;
  final String characterId;
  final String kind; // fact | summary
  String content;
  final int createdAt;
  Map<String, Object?> toJson() =>
      {'id': id, 'characterId': characterId, 'kind': kind, 'content': content, 'createdAt': createdAt};
  static MemoryItem fromJson(Map j) => MemoryItem(
      id: '${j['id']}',
      characterId: '${j['characterId']}',
      kind: '${j['kind'] ?? 'fact'}',
      content: '${j['content'] ?? ''}',
      createdAt: (j['createdAt'] as num?)?.toInt() ?? 0);
}

/// 列表预览文字（对应旧版 previewOf）。
String previewOf(Message m) {
  if (m.recalled) return '撤回了一条消息';
  return switch (m.type) {
    MsgType.image => '[图片]',
    MsgType.sticker => '[表情] ${m.content}',
    MsgType.music => '[音乐] ${m.content}',
    MsgType.media => m.attachments.any((a) => a.kind == AttachmentKind.video) ? '[视频]' : '[图片]',
    MsgType.voice => '[语音] ${(m.attachments.firstOrNull?.duration ?? 0).round()}″',
    MsgType.file => '[文件] ${m.attachments.firstOrNull?.name ?? ''}',
    _ => m.content.replaceAll('\n', ' '),
  };
}
