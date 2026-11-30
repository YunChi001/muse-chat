# Muse Chat · 星瞳

> 一个**像真人一样聊天**的 AI 伴侣 App（Android 手机 + 平板）。奶油/薰衣草色的柔和界面、连发短消息、可展开的“内心独白”思考块、一起听歌、记忆星河、像素小岛。
> 视觉与交互参考抖音创作者「不容忆」自建的 AI 伴侣 App（逐张分析见 [docs/REFERENCE_ANALYSIS.md](docs/REFERENCE_ANALYSIS.md)）。

[![Android APK](https://github.com/YunChi001/muse-chat/actions/workflows/android.yml/badge.svg)](https://github.com/YunChi001/muse-chat/actions/workflows/android.yml)
[![Release](https://img.shields.io/github/v/release/YunChi001/muse-chat)](https://github.com/YunChi001/muse-chat/releases/latest)
![License](https://img.shields.io/badge/license-MIT-blue)

**下载安装：** 到 [Releases](https://github.com/YunChi001/muse-chat/releases/latest) 下载 `MuseChat-v1.3.0.apk`，在手机上打开安装（需允许“安装未知来源应用”）。支持 Android 7.0+，手机与平板通用。

---

## 截图

| 聊天（薰衣草） | 思考块（鼠尾草） | Music Deck | Disc 唱片 |
|---|---|---|---|
| ![](docs/screenshots/01-chat-lavender.png) | ![](docs/screenshots/02-thought-block-clover.png) | ![](docs/screenshots/03-music-deck.png) | ![](docs/screenshots/04-disc-now-playing.png) |

| 像素小岛 | 记忆星河 | 主题 | 夜色 |
|---|---|---|---|
| ![](docs/screenshots/06-pixel-island.png) | ![](docs/screenshots/07-memory-galaxy.png) | ![](docs/screenshots/08-themes.png) | ![](docs/screenshots/11-chat-night.png) |

| 我 · Anniversary | Journey 日程 | Music Deck（夜色） | 自定义照片背景 |
|---|---|---|---|
| ![](docs/screenshots/09-myself.png) | ![](docs/screenshots/10-journey.png) | ![](docs/screenshots/05-music-deck-night.png) | ![](docs/screenshots/14-custom-photo.png) |

v1.3 玻璃工坊 / 媒体聊天 / Agent 邀请：

| 玻璃工坊（极光背景） | 图片 · 语音 · 表情 · 引用 | 邀请 Agent |
|---|---|---|
| ![](docs/screenshots/16-glass-studio.png) | ![](docs/screenshots/17-chat-media.png) | ![](docs/screenshots/18-agent-invite.png) |

v1.1 玻璃材质与参考对照（左参考 / 右 Muse）：

![](docs/screenshots/15-glass-vs-reference.png)

平板双栏：

![](docs/screenshots/13-tablet-chat.png)
![](docs/screenshots/12-tablet-disc.png)

---

## 功能

### ✨ v1.3 新增
- **玻璃工坊**（我 → 外观 → 玻璃工坊）：模糊 / 饱和 / 透光 / 边光 / 边线 / 折射 / 圆角 七个滑杆实时预览；**自适应边光**按背景亮度自动调强弱；**SVG 折射**让玻璃边缘扭曲背景；5 张新背景照片 + 渐变 + 相册自选，作为全局背景，与配色主题独立。
- **邀请你的 Agent**：给不能配置 API Key 的个人 Agent 生成房间码和中文邀请提示词，经免费 ntfy 中继聊天（可自建）；Agent 不能上网时用“手动桥接”复制粘贴。可拉进群聊。
- **媒体消息**：相册多图 / 视频、任意文件、按住说话语音（波形）、表情包面板（动态“团子”贴纸、emoji、颜文字、收藏）。
- **个人资料**：头像裁剪、个性签名、状态（在线 / 忙碌 / 听歌中 / 自定义）。
- **微信 / TG / QQ 风格**：引用回复、右滑回复、撤回、编辑、转发、置顶、免打扰、会话分组、收藏、定时发送、表情回应，以及 TG 风格弹性动效。
- **系统媒体通知**：放歌时通知栏 / 锁屏 / ColorOS 流体云显示封面与控制（替代 App 内的假灵动岛）。
- **真机修复与性能**：OPPO/ColorOS 启动色带、键盘把输入栏顶飞、时间压头像；Android 默认轻量玻璃、切页只做 transform、进聊天先渲染最后 12 条。

### 🫧 玻璃材质（v1.1）
- 全局磨砂玻璃：气泡、思考胶囊/卡片、头部按钮与胶囊、置顶音乐卡、输入栏、迷你播放器、Music Deck、Disc、设置卡片、联系人、弹层，全部是半透明 + 背景模糊 + 饱和。
- **边缘光**：1px 渐变描边，上缘与左缘最亮、向下向右衰减，外加柔光与柔和投影；浅色主题为奶白玻璃 + 近白边缘，深色主题为烟熏玻璃 + 浅色细描边（亮度按参考截图实测校准）。
- 用户气泡为主题色玻璃（鼠尾草/薄荷/薰衣草…），AI 气泡为奶白或烟灰玻璃；大卡片带一抹“液态玻璃”镜面高光与细颗粒。
- 每个主题配一张柔和的照片拼贴背景，让玻璃真正透出东西；自定义照片背景下玻璃最出效果。
- 外观 → 玻璃质感：自动 / 全玻璃 / 轻量 / 关闭。自动档在 4 核及以下或 3GB 内存及以下的设备、或不支持 backdrop-filter 的 WebView 上用“轻量”（气泡不做实时模糊），长聊天保持流畅。

### 💬 像真人一样聊天
- **多气泡短句**：回复边生成边按行切成多个气泡，按长度模拟打字时间；第一条立刻送达。
- **非阻塞消息队列**：你连发几条会被合并（去抖 1.4s，正在输入时顺延）；TA 回复途中你插话，可选择“打断改口”或“说完再答”。
- **已读、时间分隔、连发追问、主动找你**（前台横幅 + 系统通知）。
- **思考块**：DeepSeek `reasoning_content`、Claude thinking、Gemini thought、以及 `<think>` 标签统一显示为 `✦ Thinking 2.8s` / `Conducted 1m29s` 胶囊，点开是内心独白卡片，长按看全文；TA 做过的事（听歌、定提醒、记住、发表情包、拍一拍）会以步骤显示在思考里。
- **动作标签**：角色可以 `<remind>` 帮你定提醒/闹钟（系统通知）、`<remember>` 记住一件事、`<sticker>` 发表情包、`<nudge/>` 拍一拍你。
- 引用回复、搜索、长按菜单（复制/引用回复/重新生成/收进记忆/删除）、颜文字/图片表情、发图片（识图模型）。
- **感知**：TA 知道你的手机电量和是否在充电，会在合适的时候提醒你“把手机插上电”。

### 🧠 角色与记忆
- 默认角色「星瞳 (Muse)」+ 拟人人设模板；可新建任意角色（名字、头像、人设、说话风格、关系、示例对话、开场白、专属模型）。
- 自动记忆：每 16 条新消息在后台提取事实并滚动摘要，注入之后的对话。
- **记忆星河**：所有记忆化作星系里的星星，可拖动旋转、点选查看、编辑删除。
- 自动日记、TA 写给你的**信**、Journey 日程/提醒/闹钟。

### 🎵 一起听歌
- 导入本地音乐（读取 ID3 标题/歌手/封面，同名 `.lrc` 自动配歌词）或添加网络直链；内置一首代码合成的示例曲。
- **Music Deck**：带小兔耳的用户卡、歌单小卡、**扇形可滑动卡片选曲**、滚动歌词、底部迷你播放条。
- **Disc 唱片页**：黑胶 + 拍立得滑出动画、滚动歌词、竖排控制、喜欢 ✿、循环/单曲/随机。
- 歌单 / 心动 / **留声**（收藏一句歌词并写下想法）。
- **一起听**：聊天顶部固定音乐卡片；正在播放的歌和当前歌词会注入上下文，TA 会接着聊。

### 🎨 外观
- 12 套主题：薰衣草奶、鼠尾草、蜜桃粉、夜色、银缎、手账拼贴、血色报纸、薄荷、深海、像素复古、纸笺、经典绿；切换时整屏交叉淡化（同参考录屏）。
- 自定义背景图（模糊/暗化）、气泡样式（实心/描边/玻璃/无尾）、圆角、字号。

### 🏝️ 玩法
- **像素小岛**：海边小岛，你是白发小天使、TA 是戴巫师帽的小螃蟹；点地面走路、捡金币、戳小动物，在底部 HUD 里和 TA 用游戏口吻聊天。
- **语音通话**：形变光环 + 实时字幕，TA 用系统 TTS 说话（输入用打字）。
- 拍一拍（文案可自定义）、群聊（@ 点名、随机 1~N 人接话）、备份导入导出。

### 📱 平台
- 平板 ≥ 820px 宽自动双栏；手机 iOS 式推入 + 左边缘右滑返回。
- Android 返回键（先关弹层再退页面）、刘海/手势栏安全区、键盘顶起。
- 所有数据只存本机 IndexedDB，API Key 只发往你选择的服务商。

---

## 快速开始：接入 DeepSeek

1. 打开 [platform.deepseek.com/api_keys](https://platform.deepseek.com/api_keys) 注册并创建 API Key（形如 `sk-xxxx`），账户里充值少量余额。
2. 打开 Muse → **我 → Develop 模型**（或 设置 → 模型）。
3. 服务商选 **DeepSeek 深度求索**，Base URL 保持 `https://api.deepseek.com`。
4. 粘贴 API Key，模型选：
   - `deepseek-chat`：速度快，日常聊天推荐；
   - `deepseek-reasoner`：会返回思考过程（`reasoning_content`），聊天里显示为可展开的思考块。
5. 点 **测试连接**，看到首字延迟即成功；也可以点 **获取模型列表** 选择其他模型。
6. 回到「消息」，和星瞳打个招呼吧。

其它服务商同理，内置预设：OpenAI、Anthropic Claude（原生 Messages API）、Google Gemini、通义千问、Kimi、智谱 GLM、硅基流动、OpenRouter、Ollama（局域网本地模型）、自定义 OpenAI 兼容服务。浏览器端跨域被拒时，App 会自动改用原生 HTTP 请求。

---

## 架构

```
React 19 + TypeScript + Vite 7  ──  Capacitor 8（Android WebView）
│
├─ src/providers/   模型服务层（与 UI 无关，可单测）
│   ├─ openai.ts / anthropic.ts / gemini.ts   三种协议的流式实现
│   ├─ sse.ts / http.ts / thinkParser.ts      SSE 解析、CORS 原生回退、<think> 分离
│   └─ presets.ts / index.ts                  服务商预设、createProvider、测试连接
├─ src/engine/      拟人引擎：ReplyQueue 队列、StreamingSplitter 切气泡、延迟、提示词、动作标签、记忆、日记
├─ src/transport/   Transport 抽象：LocalTransport（本机）/ WebSocketTransport（联机客户端桩）/ relay（v1.3 Agent 中继）
├─ src/glass/       v1.3 玻璃工坊：参数、亮度图与自适应边光、折射滤镜、全局背景库
├─ src/store/       Zustand：settings / chat / ui（导航栈、弹层、返回键）
├─ src/music/       播放器、LRC、ID3、示例曲合成
├─ src/themes/      12 套主题 CSS 变量 + View Transitions 交叉淡化
├─ src/db.ts        Dexie（IndexedDB）
└─ src/pages, src/components   界面
```

一次回复的流程：发送 → 落库上屏 → 队列去抖 → 选发言者 → 构建系统提示（人设 + 记忆 + 一起听 + 感知 + 动作说明）→ 流式请求 → 思考内容进入实时思考块、正文边收边切气泡 → 按打字节奏逐条送达并执行动作标签 → 可能追问 / 提取记忆。详见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

---

## 如何新增一个模型服务商

**OpenAI 兼容的服务（绝大多数国产模型都是）**：只需在 `src/providers/presets.ts` 的 `PRESETS` 里加一项：

```ts
{
  id: 'myai', name: '我的模型', kind: 'openai',
  baseUrl: 'https://api.example.com/v1',
  models: ['my-model-pro', 'my-model-mini'],
  keyUrl: 'https://example.com/keys', needsKey: true,
  note: '可选的说明文字，会显示在设置页',
},
```

思考内容会自动从 `reasoning_content` / `reasoning` 字段或 `<think>` 标签中解析。

**全新协议**：
1. 在 `src/providers/types.ts` 的 `ProviderKind` 里加一个值；
2. 新建 `src/providers/xxx.ts`，实现 `ModelProvider` 接口：
   ```ts
   export interface ModelProvider {
     readonly kind: ProviderKind;
     stream(req: ChatRequest): AsyncGenerator<Delta>;   // 逐块产出 { reasoning?, content? }
     listModels(signal?: AbortSignal): Promise<string[]>;
   }
   ```
   网络请求请用 `http.ts` 里的封装（自带 CORS 原生回退与中文错误）；
3. 在 `src/providers/index.ts` 的 `createProvider()` 里加一个 `case`；
4. 在 `tests/providers.test.ts` 里补流式解析测试，`npm test` 通过即可。

---

## 如何连接好友 / 让别人的 AI 加入（Transport 协议）

Muse 的消息层通过 `Transport` 接口收发 **Envelope**（JSON，`"v": 1`），v1.0 默认使用 `LocalTransport`（AI 在本机运行）。联机需要你自备一个中转服务，协议详见 [docs/PROTOCOL.md](docs/PROTOCOL.md)。

```ts
interface Transport {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  send(env: Envelope): Promise<void>;
  onEnvelope(cb: (env: Envelope) => void): () => void;
  onStatus(cb: (s: TransportStatus) => void): () => void;
}
```

| op | 方向 | 内容 |
|---|---|---|
| `hello` | 客户端 → 服务器 | 自己的 `peer`、可选 `token` |
| `join` / `leave` | 客户端 → 服务器 | 进入/离开房间 |
| `message` | 双向 | `room, id, from, type(text/image/sticker/music/system/media/voice/file), content, attachments?, quote?, ts` |
| `typing` / `read` | 双向 | 正在输入 / 已读到哪条 |
| `presence` | 服务器 → 客户端 | 房间里的成员 |
| `ping` | 客户端 → 服务器 | 25s 心跳 |

- **真人好友**：双方客户端用 `user:<uuid>` 身份 `join` 同一个 room，互相广播 `message`。
- **别人的 AI**：AI 的拥有者客户端以 `ai:<owner>/<characterId>` 身份 `join` 房间，在**拥有者自己的设备上**运行 ChatEngine 生成回复再广播——模型 Key 永远不离开拥有者设备。
- 现成的 `WebSocketTransport`（`src/transport/websocket.ts`）已实现握手、心跳与指数退避重连，服务器可以是任意 WebSocket 广播服务或 Supabase Realtime（每个 room 一个 channel，事件名即 `op`）。
- 「联系人 → 联机」页可以填写服务器地址并测试连接。

### 邀请不能配 API Key 的 Agent（v1.3）
联系人 → 邀请 Agent：生成 16 位房间码 + 邀请提示词，发给你的 Agent。它只要会发 HTTP：
- 轮询 `GET https://ntfy.sh/muse-<房间码>-in/json?poll=1&since=<上次 id>` 读你的消息；
- `POST https://ntfy.sh/muse-<房间码>-out` 回复（换行 = 多条气泡，`<think>…</think>` = 思考块）。

房间码就是密钥，公共中继是明文。完全不能上网的 Agent 用“手动桥接”。详见 [docs/PROTOCOL.md](docs/PROTOCOL.md) 第 6 节。

---

## 从源码构建

```bash
git clone https://github.com/YunChi001/muse-chat.git && cd muse-chat
npm ci
npm test               # 单元测试（vitest）
npm run dev            # 浏览器里调试（Esc = 返回键）；加 ?demo=1 载入演示数据
npm run build && npx cap sync android
cd android && ./gradlew assembleRelease   # 需要 JDK 21 + Android SDK
```

**CI / 发布**：`.github/workflows/android.yml` 在每次推送时类型检查、跑测试、构建 Web、`assembleRelease` 并上传 APK；推送 `v*` 标签时自动创建 GitHub Release 并附上 `MuseChat-vX.Y.Z.apk`。

**签名**：仓库自带一把**公开的演示签名密钥**（`android/keystore/release.p12`，密码 `musechat-public`），保证每个版本签名一致、可以直接覆盖安装。它是公开的，不能证明 APK 出自谁之手；如果你要自己发布，请在仓库 Secrets 里设置 `ANDROID_KEYSTORE_BASE64` 与 `ANDROID_KEYSTORE_PASSWORD`（别名 `musechat`），CI 会改用你的密钥。

---

## 已知限制

- 语音通话只有 TTS（TA 说话），没有语音识别，需要打字。
- 联机只提供协议与客户端，没有官方服务器。
- 后台主动消息受 Android 省电策略影响，App 被系统杀掉后不会再推送。
- 参考图中的桌面小组件、桌宠尚未实现；Android 16 “实时更新（Live Update）”通知在路线图中。
- Agent 中继消息为明文（端到端加密在路线图中）；ntfy.sh 公共服务消息约保留 12 小时、附件数小时。
- SVG 折射只在 Chromium / Android WebView 生效，“轻量”玻璃档下关闭。
- 撤回 / 编辑 / 表情回应只在本机生效，尚未通过联机协议同步。

交接与开发说明见 [docs/HANDOFF.md](docs/HANDOFF.md)。

## 许可证

MIT。字体（Cormorant Garamond、Great Vibes、Caveat、Quicksand）为 SIL OFL，见 `NOTICE`。示例曲为代码实时合成，无版权素材。
