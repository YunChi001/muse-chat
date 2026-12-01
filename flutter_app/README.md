# 星瞳 Muse · Flutter 原生版

Capacitor 网页壳的原生重写（分支 `flutter`）。设计规范：`docs/GLASS_SPEC.md`（定版，强制）；迁移说明：`docs/MIGRATION.md`。

## 构建
```bash
flutter pub get
NO_PROXY=127.0.0.1,localhost flutter test     # 单测 + §9 准 golden（截图写到 test/output/）
flutter build apk --release
```
CI：`.github/workflows/flutter.yml`（push 到 `flutter` 分支触发）→ 分析 → 测试 → release APK（与 main 同签名，可覆盖安装）→ 以 artifact 上传。

## 进度
- [x] 1. 脚手架 + 玻璃系统 + 测试 + CI（§9 自检见 `docs/ACCEPTANCE.md`）
- [x] 2. UI 外壳：每页自带背景 + 玻璃组、edge-to-edge、键盘（标签栏随键盘隐藏、输入栏贴键盘）、首页三标签 + 平板双栏、聊天列表、聊天页、设置、玻璃工坊、背景选择
- [x] 3. 逻辑：OpenAI 兼容流式（DeepSeek / 硅基流动 / 自定义）、星瞳默认角色、回复引擎（去抖 + 打断 + 多气泡 + 思考 + 动作标签 + 记忆提取）、drift 数据库、表情、媒体（图 / 视频 / 语音 / 文件）、头像 / 状态、Agent 中继 + 手动桥接、一起听歌（audio_service → 通知栏 / 流体云）、导入旧版备份

## 目录
```
lib/
  glass/      玻璃系统：参数、光源场、控制器、三层 GlassPanel、自定义控件、背景
  core/       llm（流式）、splitter（切气泡 / <think>）、actions、prompt、reply_engine、relay、agent_hub、stickers
  data/       models、db（drift）、chat_store（细粒度通知）、settings、backup（旧版导入）
  music/      just_audio + audio_service
  ui/         home_shell、chat_page、message_item、media_views、profile_pages、settings_pages、common
shaders/refract.frag   边缘折射（RRect / 圆形 SDF）
```
