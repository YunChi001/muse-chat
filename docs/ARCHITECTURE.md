# 架构设计 · Muse Chat v1.0

```
React 19 + TypeScript + Vite 7  ──  Capacitor 8 (Android WebView)
│
├─ providers/        模型服务层（与 UI 无关，可单测）
│   ├─ sse.ts            增量 SSE 解析（跨 chunk / CRLF / 多行 data）
│   ├─ http.ts           fetch 流式 → 失败时 CapacitorHttp 原生回退（绕过 CORS）
│   ├─ openai.ts         OpenAI 兼容（reasoning_content / reasoning / JSON 回退）
│   ├─ anthropic.ts      Claude Messages API 原生流（text_delta / thinking_delta）
│   ├─ gemini.ts         Gemini streamGenerateContent?alt=sse（thought parts）
│   ├─ thinkParser.ts    流式 <think> 标签分离
│   ├─ presets.ts        11 个服务商预设
│   └─ index.ts          createProvider / validateConfig / testConnection
│
├─ engine/           拟人引擎
│   ├─ queue.ts          ReplyQueue：去抖合并、打断/等待、状态机
│   ├─ bubbleSplitter.ts StreamingSplitter：边收边切气泡、代码块保护、长句切分
│   ├─ delays.ts         打字/反应延迟
│   ├─ prompt.ts         人设系统提示、上下文构建（群聊前缀）、记忆/日记/信 prompt
│   ├─ actions.ts        动作标签 <remind>/<remember>/<sticker>/<nudge/>
│   ├─ chatEngine.ts     generateTurn（生产者-消费者并行）、群聊、追问、主动消息、一起听
│   └─ memory.ts         自动记忆、日记、信
│
├─ transport/        Transport 抽象：LocalTransport（本机）/ WebSocketTransport（桩）
├─ store/            Zustand：settings（持久化到 kv）、chat、ui（导航栈/弹层/返回键）
├─ music/            播放器 store（HTMLAudioElement）、LRC、ID3、示例曲合成
├─ themes/           12 主题 CSS 变量 + View Transitions 交叉淡化
├─ db.ts             Dexie（IndexedDB）：characters / conversations / messages / memories / diaries / tracks / reminders / stickers / kv
└─ pages/ components/  UI
```

## 关键流程：一次回复
1. 用户发送 → `sendUserMessage` 立即落库上屏 → `ReplyQueue.userMessage()`（去抖 1.4s，输入中顺延）。
2. 队列触发 `respond()`：反应延迟 → 标记已读 → 选择发言者（群聊 @/随机）。
3. `generateTurn()`：构建系统提示（人设 + 记忆 + 一起听 + 感知 + 动作说明）与上下文 → `provider.stream()`。
4. 流式增量：`reasoning` 与 `<think>` 内容进入实时思考块（节流 60ms）；正文进入 `StreamingSplitter`，每完成一行就推入 `AsyncQueue`。
5. 消费者按打字时长依次送达气泡（第一条立刻送达；思考块与耗时附在第一条上），解析动作标签并执行（提醒/记忆/表情包/拍一拍），步骤写入思考块。
6. 用户中途插话 → interrupt 模式下 `AbortController.abort()`，已送达的保留，未送达的丢弃，去抖后基于新上下文重答。
7. 结束后：可能安排“连发追问”；累计 16 条新消息触发后台记忆提取。

## 平台适配
- 安全区：SystemBars `insetsHandling: css` 注入 `--safe-area-inset-*`，`MainActivity` 启用 EdgeToEdge。
- 键盘：Keyboard `resize: native` + `adjustResize`；消息列表贴底。
- 返回键：`@capacitor/app` backButton → `useUI.back()`（对话框 → 弹层 → 页面栈 → 回到消息页 → 最小化）。
- 网络：fetch 流式（DeepSeek/OpenAI/Kimi/通义/硅基/OpenRouter 均支持 CORS）；不支持时原生回退；`allowMixedContent` + `usesCleartextTraffic` 支持局域网 Ollama。
- 布局：≥820px 宽为双栏（左：标签页；右：页面栈），否则单栏 + iOS 式推入与边缘右滑返回。

## 数据与隐私
全部本地。备份为 JSON（不含本地音频二进制）。
