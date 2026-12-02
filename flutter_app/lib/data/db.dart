/// 本机数据库（drift / SQLite）。每张表存 JSON 文档 + 少量索引列，
/// 模型演进时只改 models.dart，不必做表结构迁移。
library;

import 'package:drift/drift.dart';
import 'package:drift_flutter/drift_flutter.dart';

part 'db.g.dart';

@DataClassName('CharacterRow')
class Characters extends Table {
  TextColumn get id => text()();
  TextColumn get json => text()();
  @override
  Set<Column> get primaryKey => {id};
}

@DataClassName('ConversationRow')
class Conversations extends Table {
  TextColumn get id => text()();
  IntColumn get updatedAt => integer()();
  TextColumn get json => text()();
  @override
  Set<Column> get primaryKey => {id};
}

@DataClassName('MessageRow')
@TableIndex(name: 'msg_conv_time', columns: {#convId, #createdAt})
class Messages extends Table {
  TextColumn get id => text()();
  TextColumn get convId => text()();
  IntColumn get createdAt => integer()();
  TextColumn get json => text()();
  @override
  Set<Column> get primaryKey => {id};
}

@TableIndex(name: 'mem_char', columns: {#characterId})
@DataClassName('MemoryRow')
class Memories extends Table {
  TextColumn get id => text()();
  TextColumn get characterId => text()();
  TextColumn get json => text()();
  @override
  Set<Column> get primaryKey => {id};
}

@DataClassName('StickerRow')
class Stickers extends Table {
  TextColumn get id => text()();
  IntColumn get usedAt => integer().withDefault(const Constant(0))();
  TextColumn get json => text()();
  @override
  Set<Column> get primaryKey => {id};
}

@DataClassName('KvRow')
class KvStore extends Table {
  TextColumn get key => text()();
  TextColumn get value => text()();
  @override
  Set<Column> get primaryKey => {key};
}

@DriftDatabase(tables: [Characters, Conversations, Messages, Memories, Stickers, KvStore])
class AppDb extends _$AppDb {
  AppDb([QueryExecutor? executor]) : super(executor ?? driftDatabase(name: 'muse'));

  @override
  int get schemaVersion => 1;

  // ── 角色 ──
  Future<List<String>> allCharacterJson() => (select(characters)).map((r) => r.json).get();
  Future<void> putCharacter(String id, String json) =>
      into(characters).insertOnConflictUpdate(CharactersCompanion.insert(id: id, json: json));
  Future<void> deleteCharacter(String id) => (delete(characters)..where((t) => t.id.equals(id))).go();

  // ── 会话 ──
  Future<List<String>> allConversationJson() =>
      (select(conversations)..orderBy([(t) => OrderingTerm.desc(t.updatedAt)])).map((r) => r.json).get();
  Future<void> putConversation(String id, int updatedAt, String json) => into(conversations)
      .insertOnConflictUpdate(ConversationsCompanion.insert(id: id, updatedAt: updatedAt, json: json));
  Future<void> deleteConversation(String id) async {
    await (delete(conversations)..where((t) => t.id.equals(id))).go();
    await (delete(messages)..where((t) => t.convId.equals(id))).go();
  }

  // ── 消息 ──
  /// 最新的 [limit] 条（按时间正序返回）。
  Future<List<String>> recentMessageJson(String convId, {int limit = 400, int? before}) async {
    final q = select(messages)
      ..where((t) => t.convId.equals(convId) & (before == null ? const Constant(true) : t.createdAt.isSmallerThanValue(before)))
      ..orderBy([(t) => OrderingTerm.desc(t.createdAt)])
      ..limit(limit);
    final rows = await q.get();
    return rows.reversed.map((r) => r.json).toList();
  }

  Future<void> putMessage(String id, String convId, int createdAt, String json) => into(messages)
      .insertOnConflictUpdate(MessagesCompanion.insert(id: id, convId: convId, createdAt: createdAt, json: json));
  /// 备份导出：全部消息（按会话、时间排序）。
  Future<List<String>> allMessageJson() =>
      (select(messages)..orderBy([(t) => OrderingTerm.asc(t.convId), (t) => OrderingTerm.asc(t.createdAt)]))
          .map((r) => r.json)
          .get();
  Future<List<String>> allMemoryJson() => select(memories).map((r) => r.json).get();

  Future<void> deleteMessage(String id) => (delete(messages)..where((t) => t.id.equals(id))).go();

  // ── 记忆 ──
  Future<List<String>> memoryJson(String characterId) =>
      (select(memories)..where((t) => t.characterId.equals(characterId))).map((r) => r.json).get();
  Future<void> putMemory(String id, String characterId, String json) =>
      into(memories).insertOnConflictUpdate(MemoriesCompanion.insert(id: id, characterId: characterId, json: json));
  Future<void> deleteMemory(String id) => (delete(memories)..where((t) => t.id.equals(id))).go();

  // ── 表情 ──
  Future<List<String>> stickerJson() =>
      (select(stickers)..orderBy([(t) => OrderingTerm.desc(t.usedAt)])).map((r) => r.json).get();
  Future<void> putSticker(String id, int usedAt, String json) =>
      into(stickers).insertOnConflictUpdate(StickersCompanion.insert(id: id, usedAt: Value(usedAt), json: json));
  Future<void> deleteSticker(String id) => (delete(stickers)..where((t) => t.id.equals(id))).go();

  // ── KV ──
  Future<String?> getKv(String key) =>
      (select(kvStore)..where((t) => t.key.equals(key))).map((r) => r.value).getSingleOrNull();
  Future<void> setKv(String key, String value) =>
      into(kvStore).insertOnConflictUpdate(KvStoreCompanion.insert(key: key, value: value));
}
