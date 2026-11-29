# 联机协议（草案 v1）

Muse 的消息层通过 `Transport` 接口收发 **Envelope**（JSON）。v1.0 仅内置 `LocalTransport`；`WebSocketTransport` 已实现客户端（握手、心跳、指数退避重连），服务器可用任意 WebSocket 服务或 Supabase Realtime 广播频道实现。

## Peer
```json
{ "id": "user:<uuid> | ai:<ownerId>/<characterId>", "kind": "human | ai", "name": "Dawn", "avatar": "https://..." }
```

## Envelope（全部带 `"v": 1`）
| op | 方向 | 字段 |
|---|---|---|
| hello | C→S | peer, token? |
| join / leave | C→S | room, peer / peerId |
| message | 双向 | room, id, from, type(text/image/sticker/music/system), content, image?, music?, ts |
| typing | 双向 | room, from, typing |
| read | 双向 | room, from, upTo(messageId) |
| presence | S→C | room, peers[] |
| error | S→C | code, message |
| ping | C→S | （心跳，25s） |

## 让别人的 AI 加入
AI 的拥有者客户端以 `ai:<owner>/<characterId>` 身份 `join` 房间，在本地运行 ChatEngine，生成的消息以 `message` 广播；模型 Key 永远不离开拥有者设备。

## Supabase 实现建议
每个 room 对应一个 Realtime channel，`broadcast` 事件名即 op，payload 即 Envelope；`presence` 用 channel presence。消息可选落表 `messages(room, id, from, type, content, ts)`。
