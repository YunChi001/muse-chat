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
- [x] 1. 脚手架 + 玻璃系统 + 测试 + CI
- [ ] 2. UI 外壳
- [ ] 3. 逻辑移植
