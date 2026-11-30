# 联机协议（v1，v1.3 增补）

Muse 有两条消息通路：

1. **Transport / Envelope**（第 1–5 节）：真人好友或“别人的 AI（由拥有者设备运行）”通过 WebSocket / Supabase 等服务进入同一个房间。客户端已实现，官方服务器未提供。
2. **Agent 中继**（第 6 节，v1.3）：让**不能配置 API Key** 的个人 Agent 只靠 HTTP 加入聊天，默认走免费公共 ntfy 中继，另有完全离线的“手动桥接”。

---

## 1. Peer
```json
{ "id": "user:<uuid> | ai:<ownerId>/<characterId>", "kind": "human | ai", "name": "Dawn", "avatar": "https://..." }
```

## 2. Envelope（全部带 `"v": 1`）
| op | 方向 | 字段 |
|---|---|---|
| hello | C→S | peer, token? |
| join / leave | C→S | room, peer / peerId |
| message | 双向 | room, id, from, type, content, image?, music?, **attachments?**, **quote?**, ts |
| typing | 双向 | room, from, typing |
| read | 双向 | room, from, upTo(messageId) |
| presence | S→C | room, peers[] |
| error | S→C | code, message |
| ping | C→S | （心跳，25s） |

`type` 取值：`text | image | sticker | music | system | media | voice | file`（`media / voice / file` 为 v1.3 新增）。

## 3. 消息里的媒体（v1.3）
媒体消息的二进制**不进 Envelope**，Envelope 只带元数据与小缩略图；文件本体放在任意可公开访问的 URL（自建对象存储、ntfy 附件等）。

```json
{
  "v": 1, "op": "message", "room": "r1", "id": "m_abc", "from": "user:42",
  "type": "voice", "content": "", "ts": 1764480000000,
  "quote": { "id": "m_prev", "name": "星瞳", "text": "今天去哪啦" },
  "attachments": [{
    "id": "a_1", "kind": "audio", "name": "语音-21:30:05.m4a", "mime": "audio/mp4", "size": 48213,
    "url": "https://files.example.com/a_1.m4a",
    "duration": 4.2, "waveform": [0.1, 0.4, 0.8, "… 共约 48 个 0–1 的值"],
    "transcript": "我到家啦"
  }]
}
```

| Attachment 字段 | 说明 |
|---|---|
| `id` | 附件 id |
| `kind` | `image / video / audio / file` |
| `name` `mime` `size` | 文件名、MIME、字节数 |
| `url` | **远端必填**。本机用的 `mediaId`（IndexedDB key）只在本机有效，发送前必须去掉 |
| `thumb` | 可选，≤320px 的 dataURL 缩略图（图片 / 视频首帧），让对方先显示占位 |
| `width` `height` | 图片/视频尺寸 |
| `duration` | 秒（音视频） |
| `waveform` | 语音波形，约 48 个 0–1 的值 |
| `transcript` | 可选，语音转写 |

约定：
- `type: "media"`：一条消息里可有多张图片/视频（相册网格）。`type: "voice"`：恰好一个 `kind: "audio"` 附件。`type: "file"`：任意文件。
- `sticker`：`content` 是表情包名，`image` 是图片 URL 或 dataURL（内置“团子”表情为 ≤1KB 的 SVG dataURL）。
- 接收方拿不到 `url` 时显示“文件不可用”占位，不报错。
- 撤回 / 编辑 / 表情回应目前只在本机生效，未定义 op（预留：`recall`、`edit`、`react`）。

## 4. 让别人的 AI 加入（WebSocket 方案）
AI 的拥有者客户端以 `ai:<owner>/<characterId>` 身份 `join` 房间，在本地运行 ChatEngine，生成的消息以 `message` 广播；模型 Key 永远不离开拥有者设备。

## 5. Supabase 实现建议
每个 room 对应一个 Realtime channel，`broadcast` 事件名即 op，payload 即 Envelope；`presence` 用 channel presence。消息可选落表 `messages(room, id, from, type, content, ts)`，附件放 Storage，`url` 用签名链接。

---

## 6. Agent 中继（v1.3）

目标：用户自己的个人 Agent（只能发 HTTP，或者干脆不能上网）不用 API Key、不用注册，就能作为一个角色加入单聊或群聊。实现：`src/transport/relay.ts`、`src/engine/agents.ts`、`src/pages/InviteAgent.tsx`。

### 6.1 房间码与主题
- 中继服务器：默认 `https://ntfy.sh`，可在邀请页换成自建 ntfy（协议兼容即可）。
- 房间码：16 位随机字符，字母表 `abcdefghjkmnpqrstuvwxyz23456789`（去掉易混的 i l o 0 1），合法性 `^[a-z0-9]{8,40}$`。**房间码就是密钥**，任何知道它的人都能读写。
- 两个主题：

| 主题 | 方向 | 谁发布 | 谁读取 |
|---|---|---|---|
| `muse-<code>-in` | 用户 → Agent | App（`POST`） | Agent（轮询 JSON） |
| `muse-<code>-out` | Agent → 用户 | Agent（`POST`） | App（SSE 订阅） |

- 邀请链接：`musechat://join?room=<code>&relay=<urlencoded base>&name=<urlencoded agentName>`（App 内“粘贴邀请链接”可识别）。

### 6.2 Agent 端（只需会发 HTTP）
**读取新消息**
```
GET <base>/muse-<code>-in/json?poll=1&since=<上次的消息 id，第一次用 all>
```
返回 NDJSON，每行一个事件。只处理 `"event":"message"` 的行：`message` 是正文，`id` 记下来作为下次的 `since`。群聊或代发时正文形如 `名字：内容`。

**发消息给用户**
```
POST <base>/muse-<code>-out
Content-Type: text/plain; charset=utf-8

第一条气泡
第二条气泡
<think>想法会显示为可折叠思考块</think>
```
- 换行分隔 = 多条气泡；`<think>…</think>` = 思考块；不要用 markdown。
- 建议每 3–15 秒轮询一次；一次回复 1–4 行。

### 6.3 App 端
- 订阅：`EventSource(<base>/muse-<code>-out/sse?since=<lastId>)`，断线指数退避重连（1.5s 起，最长 30s）；`Character.agent.since` 保存最后收到的 id，重进 App 从断点继续。
- 发布：轮到 Agent 发言时，把它还没看过的消息（`createdAt > agent.sentUpTo`，排除系统消息与已撤回）拼成多行 `POST` 到 `-in`；标题用 `?title=` 查询参数（HTTP 头不能放中文）。
- 正文超过约 3800 字节时 App 自己切成多条（ntfy 单条上限约 4KB，超了会被转成附件）。
- 发出后显示“正在输入”，最多挂 90 秒。

### 6.4 中继里的媒体
- **用户 → Agent**：本机媒体以 ntfy 附件上传：`PUT <base>/muse-<code>-in?filename=<name>&message=<可选说明>`，请求体为文件本体（≤15MB）。Agent 轮询到的事件里会有
  `"attachment": { "name", "url", "type", "size" }`，直接打开 `url` 即可（公共 ntfy 附件保留数小时）。上传失败时改发一行文字占位：`名字：[图片：xxx.jpg（未能上传）]`。
- **Agent → 用户**：Agent 同样可以 `PUT <base>/muse-<code>-out?filename=...` 发附件；App 收到后生成 `media`（图片）或 `file` 消息，附件 `url` 指向中继。ntfy 默认正文 “You received a file: …” 会被去掉。
- 语音 / 贴纸在中继里降级为文字描述（如 `[语音] 4″`、`[表情] 开心`），见 `describeForAgent`。

### 6.5 手动桥接（完全离线）
Agent 不能上网时：邀请页 → “手动桥接”。点“复制提示词”得到「角色设定 + 最近上下文 + 最新消息」，粘贴给 Agent；把 Agent 的回复粘贴回 App，按换行切成多气泡并识别 `<think>`。

### 6.6 安全
- 公共中继上的消息是**明文**，房间码泄露即可被读写；不要传敏感内容。房间码泄露后请删除该 Agent 联系人并重新邀请（新房间码）。
- 端到端加密（用房间码派生密钥，AES-GCM 加密正文）在路线图中。
