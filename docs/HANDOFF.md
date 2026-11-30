# 星瞳 Muse · 交接文档（HANDOFF）

> 本文档随每次改动更新。最后更新：**v1.3.0 已发布**（2026-11-30）。
> 下载：https://github.com/YunChi001/muse-chat/releases/tag/v1.3.0
> 仓库：https://github.com/YunChi001/muse-chat  ·  许可：MIT

## 1. 一句话
拟人 AI 聊天 App（仿“星瞳”）：多气泡、思考块、工具调用、记忆、一起听歌、磨砂玻璃 UI；React + TypeScript + Vite 网页打包进 Capacitor 8 安卓壳。所有数据存本机（IndexedDB），模型 Key 只在本机。

## 1.1 当前版本包含什么（v1.3.0）
| 方面 | 内容 | 主要代码 |
|---|---|---|
| 真机修复（OPPO/ColorOS） | 启动图不再作为 View 背景（粉色色带、头部被压扁）；键盘高度不再算两遍；时间标签不压头像 | `android/app/src/main/res/values/styles.xml`、`src/lib/keyboard.ts`、`capacitor.config.ts` |
| 性能 | Android 默认轻量玻璃；路由切换只动 transform/opacity；进聊天先渲染最后 12 条再补齐；像素小岛懒加载、隐藏即停 | `src/glass.css`、`src/App.tsx`（StackLayer）、`src/pages/ChatView.tsx`、`src/pages/Island.tsx` |
| 系统媒体会话 | 去掉 App 内假灵动岛，改用 `@capgo/capacitor-media-session`（通知栏/锁屏/流体云）；网页回退 `navigator.mediaSession` | `src/music/mediaSession.ts` |
| 玻璃工坊 | 模糊/饱和/透光/边光/边线/折射/圆角滑杆，自适应边光，SVG 折射，5 张新背景 + 渐变 + 相册，全局背景 | `src/pages/GlassStudio.tsx`、`src/glass/*` |
| Agent 邀请 | 房间码、邀请提示词、ntfy 中继、手动复制/粘贴桥接 | `src/transport/relay.ts`、`src/engine/agents.ts`、`src/pages/InviteAgent.tsx` |
| 媒体 | 相册多图/视频、文件（≤200MB）、按住说话语音（波形）、表情包面板（动态团子 SVG / emoji / 颜文字 / 收藏） | `src/lib/media.ts`、`src/lib/recorder.ts`、`src/lib/stickerPacks.ts`、`src/components/Media.tsx`、`StickerPanel.tsx`、`Composer.tsx` |
| 个人资料 | 头像裁剪、签名、状态（可过期；AI 用 `<status>` 标签改自己的） | `src/components/AvatarCrop.tsx`、`StatusPicker.tsx`、`src/lib/status.ts` |
| 聊天功能 | 引用回复、右滑回复、撤回、编辑、转发、置顶、免打扰、会话分组、收藏、定时发送、表情回应 | `src/components/MsgMenu.tsx`、`MessageItem.tsx`、`src/store/chat.ts`、`src/lib/scheduler.ts` |
| 动效 | TG 风格：消息进入、长按菜单、弹层、表情回应的弹性动画 | `src/v13.css`、Framer Motion |
| 测试 | 77 个单测全部通过 | `tests/` |

## 1.2 架构一览
```
React UI（pages / components）
   │  Zustand：settings（持久化） · chat（会话/消息/角色/live 状态） · ui（导航栈、弹层、返回键）
   ▼
拟人引擎 engine/：queue 去抖/打断 → chatEngine 一轮回复 → prompt 拼人设+记忆+感知
   │            → providers/ 流式请求 → bubbleSplitter 切气泡 → actions 执行动作标签
   │            → agents.ts（若发言者是外部 Agent，走中继而不是模型）
   ▼
Dexie（IndexedDB）：characters conversations messages memories diaries tracks kv reminders stickers media scheduled
   ▼
Capacitor 8 原生壳：Keyboard(resize:none) + adjustResize、SystemBars(css 安全区)、MediaSession、LocalNotifications …
```
一次回复：发送 → 落库上屏 → 队列去抖 1.4s → 选发言者（AI 角色 / 中继 Agent / 手动桥接）→ 构建提示 → 流式 → 思考块 + 多气泡按打字节奏送达 → 执行动作 → 可能追问、提取记忆。

## 2. 技术栈
| 层 | 选型 |
|---|---|
| UI | React 19、TypeScript 5.9、Framer Motion 12、纯 CSS（CSS 变量主题） |
| 状态 | Zustand 5（`src/store/*`） |
| 存储 | Dexie 4（IndexedDB，`src/db.ts`） |
| 打包 | Vite 7 → `dist/` |
| 原生壳 | Capacitor 8（Android），插件：App / Keyboard / LocalNotifications / Filesystem / Haptics / Share / Device / TTS / SystemBars（内置）/ `@capgo/capacitor-media-session`（v1.3，系统媒体通知） |
| 测试 | Vitest + jsdom + fake-indexeddb（`tests/`） |
| CI | GitHub Actions `.github/workflows/android.yml`：类型检查 → 单测 → 构建 → cap sync → Gradle assembleRelease → 推 tag 时发布 Release |

## 3. 目录地图
```
muse-chat/
├─ src/
│  ├─ main.tsx            启动：加载设置 → 应用主题 → 种子数据 → 渲染；原生返回键 / 键盘 / 通知点击
│  ├─ App.tsx             外壳：背景层、单栏/双栏布局、页面栈（StackLayer）、标签栏、横幅、Toast、对话框
│  ├─ index.css           基础样式与布局
│  ├─ v13.css             v1.3 新组件样式与 TG 风格动效、html.kb-open 规则
│  ├─ glass.css           磨砂玻璃材质系统（v1.1 起；v1.3 加入可调参数、自适应边光、折射）
│  ├─ glass/              v1.3 玻璃工坊：tune.ts（参数/夹取/推导变量）、luma.ts（亮度图/边光算法）、
│  │                       backgrounds.ts（全局背景库）、engine.ts（DOM 引擎：亮度采样、边光、折射滤镜）
│  ├─ themes/themes.ts    12 套主题（CSS 变量 + 玻璃变量 + 照片场景），applyTheme / switchTheme
│  ├─ store/              settings.ts（持久化设置 + 迁移）、chat.ts（会话/消息/角色）、ui.ts（导航栈/弹层/返回）
│  ├─ db.ts               Dexie 表：characters conversations messages memories diaries tracks kv reminders stickers
│  ├─ types.ts            所有数据模型
│  ├─ providers/          模型服务层：openai / anthropic / gemini 流式、SSE 解析、<think> 解析、预设、错误中文化
│  ├─ engine/             拟人引擎：queue（去抖/打断）、bubbleSplitter（切气泡）、chatEngine（一轮回复）、
│  │                       prompt（人设提示词）、actions（<remind>/<sticker>/... 动作标签）、memory（记忆/日记）
│  ├─ transport/          Transport 抽象：local（本机 AI）、websocket（联机桩）、relay（v1.3 Agent 中继，ntfy 兼容）
│  ├─ music/              播放器（HTMLAudioElement）、LRC、ID3；v1.3 media session 同步到系统通知
│  ├─ lib/                工具：util、format、notify（本地通知/横幅）、sense（设备感知）、backup、kaomoji、avatars；
│  │                       v1.3：keyboard（键盘/kb-open）、media（导入/压缩/缩略图）、recorder（语音）、
│  │                       stickerPacks（内置表情）、status（状态）、scheduler（定时发送）、imageWorker
│  ├─ components/         Composer、MessageItem、ThoughtBlock、ToolStatus、Music、ui（Sheet/Dialog/Slider…）；
│  │                       v1.3：Media（相册/文件/语音气泡）、StickerPanel、MsgMenu（长按菜单）、AvatarCrop、StatusPicker
│  └─ pages/              ChatList、ChatView、Contacts、Moments、Me、Settings、MusicPage、Island（像素小岛）、
│                          CallPage、MemoryPage、CharacterEdit、GroupNew、GlassStudio / InviteAgent（v1.3）
├─ public/                图标、bg/*.webp 背景照片、示例音乐
├─ tests/                 单元测试
├─ android/               Capacitor 安卓工程（MainActivity、styles.xml、AndroidManifest、keystore/）
├─ docs/                  PROTOCOL（联机/Agent 协议）、ARCHITECTURE、CHANGELOG、PRD、REFERENCE_ANALYSIS、本文档
└─ capacitor.config.ts    appId com.yunchi.musechat；SystemBars insetsHandling=css；Keyboard resize=none
```

## 4. 构建与运行
### 本地网页调试
```bash
npm ci
npm run dev            # http://localhost:5173 ，演示数据：/?demo=1&theme=lavender
npm test               # 单元测试
npm run typecheck      # tsc -b
npm run build          # 产物在 dist/
```
演示参数：`?demo=1&theme=<id>&open=chat&tab=me&glass=full|lite|off`。演示模式下 `window.__museUI / __museSettings / __museChat / __musePlayer` 可被脚本驱动（截图/冒烟测试用）。

### Android Studio
```bash
npm run build && npx cap sync android
npx cap open android   # 用 Android Studio 打开 android/，Run 到真机
```
需要 JDK 21、Android SDK 36。调试 WebView：电脑 Chrome 打开 `chrome://inspect`。

### GitHub Actions 发版
1. 改 `package.json` 版本号 → 提交推送到 main（CI 会构建一个测试 APK 作为 artifact）。
2. `git tag vX.Y.Z && git push origin vX.Y.Z` → CI 构建并创建 Release，附件 `MuseChat-vX.Y.Z.apk`。
3. 验证：`curl -sI -L -X GET https://github.com/YunChi001/muse-chat/releases/download/vX.Y.Z/MuseChat-vX.Y.Z.apk` 返回 200。

### 截图 / 冒烟 / 性能脚本（Playwright，放在项目 `work/` 与 `muse-chat/work/`）
- `shots2.mjs`：按场景出截图；`smoke.mjs`：`PART=routes` 走遍所有路由、`PART=themes` 切遍主题，断言无 console error；`perf.mjs`：降速滚动测帧率。
- 先 `npm run build && npx vite preview --port 4173`，再 `node work/smoke.mjs`。

### 真机注意（ColorOS / 国产 ROM）
- 键盘：**不要**把 Keyboard 插件改回 `resize: native`，否则与 SystemBars 注入的底部 inset 叠加，输入栏会被顶飞。键盘状态统一从 `src/lib/keyboard.ts` 订阅。
- 不要在启动主题里用 `android:background`（会作用到所有 View）；只用 `windowBackground`。
- 玻璃：Android 默认轻量档；全玻璃档在低端机上长聊天会掉帧。

### 签名
仓库带一把**公开演示密钥** `android/keystore/release.p12`（别名 `musechat`，密码 `musechat-public`），保证版本间可覆盖安装，但不能证明来源。正式发布请在仓库 Secrets 设置 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`，CI 自动改用。

## 5. 怎么扩展
### 加一个模型服务商
- OpenAI 兼容的：在 `src/providers/presets.ts` 的 `PRESETS` 加一项（id、name、kind:'openai'、baseUrl、models、keyUrl）。完事。
- 新协议：在 `src/providers/` 新建适配器实现 `Provider.stream()`（产出 `{ content?, reasoning? }` 增量），在 `providers/index.ts` 的 `createProvider` 里按 `kind` 分发，并在 `types.ts` 的 `ProviderKind` 加枚举。加单测到 `tests/providers.test.ts`。

### 加一个主题
在 `src/themes/themes.ts` 的 `THEMES` 加一项：`vars`（基础颜色变量，参考现有主题的完整键）、可选 `photo`（放 `public/bg/xxx.webp`，720×1607，<150KB）+ `veil`（洗白面纱）、`glass`（覆盖 `--g-*` 玻璃变量）、`decor`（SVG 装饰）。浅/深色主题分别继承 `GLASS_LIGHT` / `GLASS_DARK`。玻璃工坊的用户参数会在主题值之上等比调整（见 `glass/tune.ts` 的 `deriveGlassVars`）。

### 加一种消息类型
1. `src/types.ts`：`MsgType` 加类型，`Message` 加需要的字段。
2. `src/components/MessageItem.tsx`：渲染分支。
3. `src/engine/prompt.ts` 的 `buildContext`：给模型看的文本/多模态内容。
4. `src/transport/types.ts` 的 Envelope 和 `docs/PROTOCOL.md`：联机/中继时怎么序列化。
5. 列表预览与 Agent 文本描述：`src/engine/mediaText.ts`（`describeForAgent`）与 `src/store/chat.ts`（`previewOf`）。
6. 如果带二进制：用 `src/lib/media.ts` 的 `ingestFile` 存进 `db.media`，消息里只放 `Attachment`（`mediaId` + 缩略图）。

### 加一个 AI 动作标签
`src/engine/actions.ts`：在正则与 `Action` 联合类型里加一项，写 `ACTIONS_PROMPT` 说明，在 `chatEngine.ts` 的 `runActionInner` 执行。

## 6. Agent 接入 / 邀请码（v1.3）
让**不能配置 API Key 的个人 Agent**（如用户自己的 Muse）加入聊天。详见 `docs/PROTOCOL.md` 第 “Agent 中继” 节。
- **中继**：默认 `https://ntfy.sh`（免费、免注册，可在设置里换成自建 ntfy）。房间码 = 随机 16 位密钥；两个主题：`muse-<code>-in`（用户 → Agent）、`muse-<code>-out`（Agent → 用户）。
- App 用 SSE（`GET <base>/<topic>/sse`）订阅 `-out`，用 `POST <base>/<topic>` 往 `-in` 发。
- Agent 只要会发 HTTP：轮询 `GET <base>/muse-<code>-in/json?poll=1&since=<上次id或时间>`，回复 `POST <base>/muse-<code>-out`（正文就是回复文本，可带 `<think>…</think>`，多行会被切成多条气泡）。
- **手动桥接**：Agent 完全不能上网时，一键复制“上下文 + 角色设定 + 最新消息”提示词，粘贴回 Agent 的回复，App 自动切成多气泡并识别 `<think>`。
- 加入的 Agent 是一个普通角色（`Character.agent` 字段标记），有自己的头像/名字，可拉进群聊。
- **流程**：联系人 / 我 → 邀请 AI → 选“中继”或“手动桥接” → 创建（自动复制邀请提示词）→ 把提示词发给 Agent → Agent 轮询 `-in`、回复 `-out` → App 收到后按行拆成气泡、`<think>` 进思考块。
- **断点续传**：`agent.since` 记最后收到的中继消息 id，`agent.sentUpTo` 记已发给 Agent 的最后消息时间。
- **媒体**：用户发的图片/文件以 ntfy 附件（≤15MB）上传，Agent 收到 `attachment.url`；语音/贴纸降级为文字描述。Agent 也可以 PUT 附件回来。
- **群聊**：每行带 `名字：` 前缀；轮到 Agent 时只发它没看过的消息。
- 代码：`relay.ts`（URL、房间码、解析、切分、RelayClient）、`agents.ts`（创建/连接/agentTurn/deliverAgentReply/手动桥接提示词）。单测在 `tests/v13.test.ts`。

## 7. 已知问题
- 折射（SVG feDisplacementMap 用于 backdrop-filter）只在 Chromium/Android WebView 生效，其它浏览器自动关闭；轻量档强制关闭。
- 自适应边光按“背景照片”的亮度计算，不考虑玻璃下面叠着的其它内容（如气泡叠在卡片上）。
- ntfy.sh 公共服务的消息保留约 12 小时、单条约 4KB（App 自动切分）、附件约 15MB 且只保留数小时；中继消息为明文，房间码即密钥，泄露即可被读写。
- Agent 回复依赖它自己轮询；Agent 90 秒没回，“正在输入”会自动收起，但不会提示失败。
- 撤回 / 编辑 / 表情回应 / 置顶只在本机生效，联机协议尚未定义同步 op。
- 定时发送要求 App 在运行；后台被系统杀掉后，回到前台时才补发。主动消息同样受省电策略限制。
- 大文件只在本机 IndexedDB，备份导出不含媒体二进制；清除 App 数据会丢失。
- 语音消息没有本地转写（`transcript` 字段只在服务商支持时填充）；语音通话仍只有 TTS。
- Android 16 “实时更新（Live Update）”推广通知未实现（见路线图）。
- 真机只在 OPPO / ColorOS 上验证过键盘与启动页修复，其它 ROM（MIUI、HarmonyOS 兼容层）未实测。
- 长按消息弹出菜单时，被抬起的气泡背后有一块浅灰底（视觉小瑕疵，不影响操作）。
- 语音气泡里时长文字（如 3″）会轻微压住最后一根波形柱。
- 浅色主题 + 深色全局背景 + 很低的“透光”时，玻璃工坊页已自动换成浅色文字，但聊天等其它页面仍沿用主题文字色，对比度可能不足；这种组合建议用深色主题。
- 审查只在 Chromium 模拟（1080×2400 手机 / 平板）里做：键盘用“视口收缩”模拟 adjustResize，真机输入法行为仍以 OPPO 实测为准。

## 8. 路线图
1. **Android 16 Live Update（实时更新通知）**：回复生成中 / 调用工具中 / 一起听歌时，用 `Notification.ProgressStyle` + `setRequestPromotedOngoing` 推到状态栏胶囊与锁屏（Android 16+；低版本回退普通进行中通知）。需要一个自定义 Capacitor 插件。
2. **Agent 端到端加密**：房间码经 HKDF 派生 AES-GCM 密钥，中继只见密文；邀请提示词附带一段最小加解密说明/脚本，兼容不能跑代码的 Agent 时保留明文开关。
3. **全局搜索**：跨会话搜索消息、收藏、记忆、文件名（Dexie 建倒排/前缀索引），结果可直接跳到消息位置。
4. **AI 表情回应**：AI 读到用户消息后可用 `<react emoji="…"/>` 动作给消息贴表情，复用现有 reactions 渲染与动效。
5. 真人好友联机服务端（PROTOCOL 中的 WebSocket / Supabase 方案），并为撤回/编辑/回应定义同步 op。
6. 媒体消息的云端外链存储（目前大文件只在本机），备份包含媒体。
7. 语音消息本地转写（Whisper 类模型或服务商 ASR）。
