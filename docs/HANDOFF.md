# 星瞳 Muse · 交接文档（HANDOFF）

> 本文档随每次改动更新。最后更新：v1.3.0 开发中（2026-11-30）。
> 仓库：https://github.com/YunChi001/muse-chat  ·  许可：MIT

## 1. 一句话
拟人 AI 聊天 App（仿“星瞳”）：多气泡、思考块、工具调用、记忆、一起听歌、磨砂玻璃 UI；React + TypeScript + Vite 网页打包进 Capacitor 8 安卓壳。所有数据存本机（IndexedDB），模型 Key 只在本机。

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
│  ├─ lib/                工具：util、format、notify（本地通知/横幅）、sense（设备感知）、backup、kaomoji、avatars
│  ├─ components/         Composer、MessageItem、ThoughtBlock、ToolStatus、Music、ui（Sheet/Dialog/Slider…）
│  └─ pages/              ChatList、ChatView、Contacts、Moments、Me、Settings、MusicPage、Island（像素小岛）、
│                          CallPage、MemoryPage、CharacterEdit、GroupNew、GlassStudio（v1.3）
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
5. 列表预览：`store/chat.ts` 的 `previewOf`（如有）。

### 加一个 AI 动作标签
`src/engine/actions.ts`：在正则与 `Action` 联合类型里加一项，写 `ACTIONS_PROMPT` 说明，在 `chatEngine.ts` 的 `runActionInner` 执行。

## 6. Agent 接入 / 邀请码（v1.3）
让**不能配置 API Key 的个人 Agent**（如用户自己的 Muse）加入聊天。详见 `docs/PROTOCOL.md` 第 “Agent 中继” 节。
- **中继**：默认 `https://ntfy.sh`（免费、免注册，可在设置里换成自建 ntfy）。房间码 = 随机 16 位密钥；两个主题：`muse-<code>-in`（用户 → Agent）、`muse-<code>-out`（Agent → 用户）。
- App 用 SSE（`GET <base>/<topic>/sse`）订阅 `-out`，用 `POST <base>/<topic>` 往 `-in` 发。
- Agent 只要会发 HTTP：轮询 `GET <base>/muse-<code>-in/json?poll=1&since=<上次id或时间>`，回复 `POST <base>/muse-<code>-out`（正文就是回复文本，可带 `<think>…</think>`，多行会被切成多条气泡）。
- **手动桥接**：Agent 完全不能上网时，一键复制“上下文 + 角色设定 + 最新消息”提示词，粘贴回 Agent 的回复，App 自动切成多气泡并识别 `<think>`。
- 加入的 Agent 是一个普通角色（`Character.agent` 字段标记），有自己的头像/名字，可拉进群聊。

## 7. 已知问题
- 折射（SVG feDisplacementMap 用于 backdrop-filter）只在 Chromium/Android WebView 生效，其它浏览器自动关闭；轻量档强制关闭。
- 自适应边光按“背景照片”的亮度计算，不考虑玻璃下面叠着的其它内容（如气泡叠在卡片上）。
- ntfy.sh 公共服务的消息保留约 12 小时、单条约 4KB（更大的附件会被当作外链/占位，见 PROTOCOL）；房间码即密钥，泄露即可被读写。
- Android 16 “实时更新（Live Update）”推广通知未实现（见路线图）。

## 8. 路线图
- 真人好友联机服务端（PROTOCOL 中的 WebSocket / Supabase 方案）。
- Live Update：回复生成中在状态栏胶囊显示“TA 正在输入/调用工具中”。
- 端到端加密的中继消息（房间码派生密钥）。
- 媒体消息的云端外链存储（目前大文件只在本机）。
