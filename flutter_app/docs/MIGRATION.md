# 迁移说明：React + Capacitor → Flutter 原生（分支 `flutter`）

> 目标：用户在 OPPO PLG110 / ColorOS 上嫌网页壳卡顿 → 用 Flutter 重写为原生渲染。
> 代码只在 `flutter_app/`；`main` 分支的 Capacitor 版保持不动，直到 Flutter 版验收通过。

## 1. 为什么能覆盖安装
| 项 | Capacitor 版（main） | Flutter 版（flutter） |
|---|---|---|
| applicationId | com.yunchi.musechat | com.yunchi.musechat |
| 签名 | `android/keystore/release.p12`（别名 musechat）或 Secrets | 同一把（CI 同样优先用 Secrets `ANDROID_KEYSTORE_BASE64/PASSWORD`） |
| versionCode | 10300（v1.3.0） | 20000（v2.0.0，`pubspec.yaml` 的 `+20000`） |

签名 + 包名一致、版本号更大 → 直接装在旧版上面即可升级。

**数据不会自动迁移**：旧版数据在 WebView 的 IndexedDB 里，原生侧读不到。请在旧版「我 → 设置 → 备份」导出 JSON，新版「设置 → 导入旧版备份」导入（见第 4 节进度）。

## 2. 模块对照
| 旧（src/） | 新（flutter_app/lib/） | 说明 |
|---|---|---|
| glass/tune.ts, luma.ts, engine.ts, glass.css | glass/glass_params.dart, light_field.dart, glass_controller.dart, glass_panel.dart, shaders/refract.frag | 按 docs/GLASS_SPEC.md 定版重做，不是逐行移植 |
| GlassStudio.tsx | ui/settings/glass_studio_page.dart | 藏在设置里，全部自定义玻璃控件 |
| glass/backgrounds.ts + public/bg | glass/background.dart + assets/bg | 同一组壁纸 + 渐变 + 相册 |
| App.tsx（StackLayer、TabBar、双栏） | ui/shell/*.dart | Navigator + 自定义转场（只动 transform/opacity） |
| pages/ChatList, ChatView, Settings | ui/chat/*, ui/settings/* | 反向 ListView.builder |
| providers/* | core/llm/* | OpenAI 兼容流式（DeepSeek / 硅基流动预设） |
| engine/* | core/engine/* | 去抖队列、切气泡、<think>、动作标签 |
| db.ts（Dexie） | data/db.dart（drift / SQLite） | |
| transport/relay.ts, engine/agents.ts | core/agent/* | ntfy 中继协议不变（docs/PROTOCOL.md §6） |
| music/*（HTMLAudio + capgo media session） | music/*（just_audio + audio_service） | MainActivity 继承 AudioServiceActivity → 流体云 / 通知栏 |

## 3. 玻璃实现要点（对应 GLASS_SPEC）
- 三层：`RenderGlass`（ClipRRect + 分组 BackdropFilterLayer：blur → 饱和矩阵 → 可选折射着色器，底色画在 backdrop 层里）→ `RenderRim`（独立 RepaintBoundary）→ 内容（不经任何滤镜）。
- 边光：直边按外法线取纯色，圆角段用以圆角圆心为中心的 SweepGradient，精确跟随法线；衰减 `0.04 + 0.96·exp(-(d/40.6)²)`（峰值 0.95、±34°≈52%、±78°≈6%、背光≈4%）。宽度只由「边线」参数决定，亮度只靠透明度。
- 内晕：裁在轮廓内、4px 描边 + σ3 模糊，深度 < 9px。
- 光源：壁纸 cover/center 画进 160px 宽画布 → 8/92 分位 → (lum−p8)² 加权质心 → 每卡角度 atan2(dx,−dy)；局部系数用积分图 O(1) 求卡片身后均值，t^1.3 → 0.30–1.85；失败回落固定顶部光。
- 更新：换背景立即重采样；视口变化防抖 220ms；滚动经 `GlassScrollSignal` → 每帧最多一次 `motion` 信号 → 只有边光层（和开了折射的玻璃层）markNeedsPaint，不 build、不 layout。
- 折射：`ImageFilter.shader`（仅 Impeller；不支持时自动关闭），RRect / 圆形 SDF，只弯折贴边 6–22px，位移 0–30px（默认 40% = 12px），uniform 用元素真实物理像素矩形，像素对齐。
- 阴影：只画在轮廓外，极淡。

## 4. 进度与未完成
已完成：见 `flutter_app/README.md`「进度」。§9 自检见 `docs/ACCEPTANCE.md`。

还没移植（旧版有、Flutter 版暂缺）：
- 动态 / 朋友圈（Moments）、像素小岛（Island）、语音通话页（CallPage，TTS）、记忆管理页（只读展示在角色资料里）、日记 / 信件。
- 群聊的新建入口（数据层与回复引擎已支持 group，界面上还没有「新建群聊」）。
- 提醒的系统通知（`<remind>` 目前只落一条系统消息，没有接 local notifications）、定时发送、转发、收藏。
- 头像裁剪（目前直接取 512px 缩放图）、用户自定义图片表情包（数据表已建，界面未接）。
- 歌词（LRC）显示、网络歌曲。
- 12 套主题色（Flutter 版改为「背景决定明暗」：浅色壁纸深色字、深色壁纸浅色字）。
- 备份导出（目前只支持导入旧版备份）。

需要真机确认：折射着色器在 Impeller（Vulkan / GLES）上的坐标对齐；ColorOS 流体云是否接管 audio_service 的媒体通知；输入法弹出时输入栏的跟随。
