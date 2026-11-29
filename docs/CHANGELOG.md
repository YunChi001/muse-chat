# Changelog

## [1.0.0] - 2026-11-29
### Added
- 多服务商模型层：DeepSeek（reasoning_content 思考块）、OpenAI、Claude 原生、Gemini、通义、Kimi、智谱、硅基流动、OpenRouter、Ollama、自定义；测试连接、获取模型列表、CORS 原生回退、中文错误提示。
- 拟人消息引擎：多气泡、打字节奏、非阻塞队列（去抖合并、可打断改口）、连发追问、主动消息、已读回执、可展开思考块（Thinking / Conducted，长按看全文）。
- 角色系统与默认角色「星瞳 (Muse)」、拟人人设模板；自动记忆 + 记忆星河。
- 动作标签：提醒（系统通知）、记住、发表情包、拍一拍。
- 12 套主题、自定义背景、气泡样式；整屏交叉淡化切换。
- 音乐：本地/网络导入、ID3、LRC、Music Deck、黑胶与拍立得、迷你播放器、一起听、内置合成示例曲、留声（歌词收藏）。
- 群聊、联系人、Transport 抽象 + WebSocket 桩 + 协议文档。
- 像素小岛、日记、信、日程（Journey）、语音通话（TTS）、拍一拍、备份导入导出。
- 平板双栏、Android 返回键、安全区、键盘适配。
- GitHub Actions：测试 + 构建 + 签名 APK + Release。
### Fixed
- 联系人 / 新建群聊崩溃（React #185）；动作步骤未写入思考块；Canvas 页面退场 NaN 崩溃；像素主题颜文字表情不可见。
### Changed
- Music Deck 与 Disc 页按参考 93174/93200 重排；像素小岛视觉与 HUD 按参考 93186 重做；AI 头像与气泡底部对齐；平板小岛占右栏。
### Docs
- 中文 README、REFERENCE_ANALYSIS（逐张参考分析 + 动效 + 差距表）、应用截图。
