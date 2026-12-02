# 性能说明（卡顿原因、修复、诊断与增量更新）

适用：flutter 分支，Flutter 3.50.1 / Impeller。目标机型：OPPO Find X9 Pro（PLG110）。

> 本文件里的「原因排名」来自代码审查 + 本地 / CI 测试（`test/perf_test.dart`、`glass_*_test.dart`），
> 不是真机 profile 数据。真机上需要确认的项目集中列在最后一节。

---

## 一、卡顿原因排名与修复

按「每帧额外 GPU / CPU 开销 × 出现频率」从高到低。

### 1. 边光用 `MaskFilter.blur` 画内晕（头号原因，已修）

- **现象**：列表滚动、首页切标签时光栅线程（raster）掉帧；卡片越多越卡。
- **原因**：`glass_panel.dart` 的 `paintRim` 旧实现给每张卡的边光描边挂 `MaskFilter.blur(σ=3)`。
  Impeller 没有 Skia 那种光栅缓存，每条带 MaskFilter 的描边**每帧**都要开一个离屏 pass、做两遍高斯。
  一屏十几张卡 × 每卡 8 段描边 ≈ 每帧上百个离屏 pass。
- **修复**：把同一条高斯剖面直接算成解析渐变（`innerGlowProfile(d) = Φ((2−d)/3) − Φ((−2−d)/3)`，
  `_erf` 用 Abramowitz–Stegun 近似）：直边 = 垂直于边的线性渐变矩形，圆角 = 沿法线的几圈 sweep 渐变细环。
  全部是普通填充 / 描边，**零离屏、零裁剪**；视觉口径与旧实现一致（4px 描边、σ3、深度 ≤ 9px）。
- 位置：`lib/glass/glass_panel.dart` → `paintRim` / `_paintInnerGlow` / `innerGlowProfile`。

### 2. 每个悬浮玻璃件两层 `BackdropFilter`（已修）

- **原因**：顶栏按钮、标签栏、输入栏这类 overlay 玻璃旧写法是「模糊饱和层 + 折射 shader 层」两个
  `BackdropFilter`。Impeller 上每个独立 BackdropFilter 都要结束当前渲染目标、resolve、整屏拷贝一次；
  一页 6–8 个悬浮件 × 2 = 每帧 12–16 次整屏拷贝。
- **修复**：
  1. 模糊饱和与折射合成一个滤镜：`ImageFilter.compose(outer: 折射, inner: 模糊饱和)`（先模糊再弯折，语义不变）；
  2. 改用 `BackdropFilter.grouped`，页面根部 `GlassBackdrop` 包一层 `BackdropGroup`，
     同页所有悬浮件共用**一次** backdrop 快照。
- 位置：`lib/glass/glass_panel.dart`（overlay 模式 build）、`lib/glass/glass_backdrop.dart`（`BackdropGroup`）。
- 注意：少数控件（`glass_controls.dart` 里滑块 / 开关的小玻璃）仍是 `grouped: false`，它们不在页面级 group 下或需要独立采样，数量少，暂不处理。

### 3. 键盘弹出时整页重建（已修）

- **原因**：`HomeShell` 顶层读 `MediaQuery.viewInsetsOf`，于是聊天页里键盘动画的**每一帧**，
  压在下面的首页三个标签页都要整页重建；`ChatPage` 也在页面级读 inset，整页（含消息列表）跟着键盘逐帧重建。
- **修复**：只让真正依赖键盘高度的那一小块订阅 inset——
  - `HomeShell`：底部标签栏外包一个 `Builder`，只有它读 `viewInsetsOf`（键盘出现时标签栏滑出 / 淡出）；
  - `ChatPage`：消息列表的底部留白在 `ValueListenableBuilder(_composerH)` 内部读 inset，输入栏 `_composer` 单独读；页面其余部分不依赖。
- 位置：`lib/ui/home_shell.dart`、`lib/ui/chat_page.dart`。

### 4. 边光随滚动重画整张卡（已修）

- **原因**：边光亮度按卡片在屏幕上的位置查光源场（规范 §4.3 逐帧跟随），旧实现滚动时整张卡（内容 + 阴影）一起重录。
- **修复**：边光自成一层小 `RepaintBoundary`（`_RimHost`，`isRepaintBoundary => true`），订阅本页 `GlassMotion`（滚动信号）；
  帧末持久回调里只有「屏幕矩形真的变了」的卡才 `markNeedsPaint`，并且只重录边光这几笔，卡片内容与阴影不重画。
  卡片本体没有逐卡 RepaintBoundary，磨砂是页面级共享纹理（`GlassController` 里 blur＋饱和整屏算一遍缓存成 `frostImage`）。
- 位置：`lib/glass/glass_panel.dart`（`_RimHost`、`RimPainter`）、`lib/glass/glass_controller.dart`（共享磨砂）。

### 5. 系统把应用锁在 60Hz（已修，需真机确认）

- **原因**：ColorOS 等系统对没有声明刷新率偏好的第三方应用常按 60Hz 跑，120Hz 屏上体感就是「不跟手」。
- **修复**：`MainActivity.requestMaxRefreshRate()` 在 `onCreate` 和**每次** `onResume` 选「与当前分辨率相同、刷新率最高」的 `Display.Mode`，
  写入 `window.attributes.preferredDisplayModeId` 与 `preferredRefreshRate`（等同 flutter_displaymode 的 setHighRefreshRate）。
- 位置：`android/app/src/main/kotlin/com/yunchi/musechat/MainActivity.kt`。

---

## 二、开发者诊断区

**打开方式**：设置 → 「关于」区里的版本说明卡片（「星瞳 Muse 2.0（Flutter 原生版）」）**600ms 内连点 5 下**，
提示「已显示开发者选项」；再连点 5 下隐藏。开关状态持久化（`dev.mode`）。

| 项目 | 内容 |
|---|---|
| 帧率浮层（PerfHud） | 左上角：每秒真实帧数、UI(build) 与光栅(raster) 耗时的平均值与 P90、超预算帧数、系统报告的刷新率 |
| 性能曲线 | Flutter 自带 `PerformanceOverlay`（上：光栅线程，下：UI 线程） |
| 屏幕刷新率 | 走 `musechat/perf` 通道：当前刷新率、支持的显示模式、本应用请求的模式（确认没被锁 60Hz） |

代码：`lib/core/perf.dart`（`PerfFlags`、`FrameStats`、`PerfHud`、`DisplayInfo`）、`lib/ui/settings_pages.dart`。
浮层开关是独立的 `ValueNotifier`，切换时不会重建整个 MaterialApp。

**读数怎么看**：120Hz 下每帧预算 8.3ms。raster P90 高 → GPU 侧（模糊、backdrop、离屏）；UI P90 高 → build/layout 过多（看是否又有大范围依赖 MediaQuery / GlassScope）。

---

## 三、GPU 说明

- PLG110 = OPPO Find X9 Pro，SoC 为 **天玑 9500（Dimensity 9500）**，GPU **Mali-G1 Ultra**。
- **保留 Impeller**（AndroidManifest 未设置 `io.flutter.embedding.android.EnableImpeller=false`）。
  Mali 新架构上 Impeller(Vulkan) 是官方默认路径；上面几项修复正是针对 Impeller「无光栅缓存、backdrop 需整屏 resolve」的特性做的，
  不靠退回 Skia 来掩盖问题。若真机上出现 Vulkan 驱动相关的花屏 / 闪烁，再考虑按机型加开关，而不是全局关 Impeller。

---

## 四、增量更新流程

1. **CI 构建**（`.github/workflows/flutter.yml`）：versionCode = 20000 + run_number，签名后得到新 APK。
2. **出差分**（`ops/ci_make_deltas.sh <新APK> <新versionCode>`）：
   - 基线来源：① GitHub 预发布 `flutter-history` 里的 `MuseChat-<code>.apk`（保留最近 6 个，workflow 里的 `KEEP`）；
     ② 基线为空时取当前 `flutter-preview` 的 APK（按其 version.json 的 versionCode 命名）；
     ③ 自家服务器 version.json 指向、GitHub 已没有的那版（验 sha256 后加入）。
   - 对最近 `MAX_BASES`（默认 4）个比新版旧的基线并行 `bsdiff`；每个差分都用系统 `bspatch` **回放并逐字节比对**新包，不一致就丢弃；
     超过全量 `MAX_RATIO`（默认 70%）的不发。
   - 产物：`patch-<旧>-<新>.bsdiff`、`patches.github.json` / `patches.server.json`（`{fromVersionCode,url,sha256,size}`，新→旧）。
3. **发布**：`flutter-preview` 预发布更新为 `MuseChat-flutter-preview.apk` + `version.json` + 全部差分包。
   version.json 含 `versionCode`、`apkSize`、`apkSha256`、`patches[]`，以及兼容旧客户端的单个 `patch`（= 最近一版的差分）。
   新 APK 上传到 `flutter-history` 作为下次的基线；配置了服务器密钥时同步到自家服务器（version.json 最后传）。
4. **客户端**（`lib/core/updater.dart`）：
   - 读 version.json，若有 `fromVersionCode == 本机 build` 的差分且在 Android 上，走增量：
     下载差分 → 验差分 sha256 → 读本机已装包（`applicationInfo.sourceDir`）→ **在后台 Isolate 里 bspatch** 合成 → 验大小与 SHA-256；
     只往 Isolate 传路径，几十 MB 的字节不经过 UI 线程。
   - 增量**任何一步失败自动回退全量**下载；全量下完同样验 SHA-256，不一致直接报错不给安装。用户主动取消不回退。

---

## 五、必须在真机上确认的事

1. 实际刷新率：开「屏幕刷新率」与帧率浮层，确认 PLG110 上是 120Hz（而不是 60Hz）；回前台后仍保持。
2. 帧时间：首页列表快速滚动、聊天页长列表滚动、键盘弹起 / 收起、打开玻璃工坊拖滑块时，raster / UI 的 P90 是否 < 8.3ms，超预算帧数。
3. 视觉：解析渐变版内晕与旧 MaskFilter 版在真机上的观感（尤其大圆角和小圆按钮）；`BackdropGroup` 下悬浮件折射是否正确。
4. Impeller / Mali-G1 Ultra：有无花屏、闪烁、BackdropFilter 黑边。
5. 增量更新：从上一版 build 实际走一次增量（sourceDir 能否读到、Isolate 合成耗时、安装成功），以及差分缺失时的全量回退。
6. 通话页 TTS：ColorOS 是否自带中文 TTS 引擎（Android 11+ 已在 Manifest 声明 `TTS_SERVICE` 查询）。
7. 主题：12 套主题在真机壁纸上的文字对比度（浅色主题配深色壁纸时文字会退回默认浅色字）。
