# GLASS_SPEC §9 验收清单（Flutter 版自检）

> 「自动」= CI 里 `flutter test` 跑的断言；「真机」= 需要在 OPPO PLG110 上看一眼才能最终打勾。
> 截图：CI artifact `glass-test-output`（`test/output/*.png`）。测试环境没有 Impeller，折射在测试里自动关闭；中文在测试字体里显示为方块，属正常。

| # | 验收项 | 状态 | 依据 |
|---|---|---|---|
| 1 | 光源偏在一侧的壁纸下，同一张卡左右两侧边光差距一眼可见 | ✅ 自动 | `glass_render_test` §9-1：左侧来光壁纸，左边光 α≈0.40、右边 ≈0.03（>5×，绝对差 >0.3）；`rim_item1_side_light.png` |
| 2 | 卡片从壁纸亮处滑到暗处，边光强度连续变化、无跳变 | ✅ 自动 | §9-2：真实 ListView 逐帧滚动 60 步，强度 0.25→1.51（≈6×），单步最大变化 0.028；`light_field_test` 连续性 |
| 3 | 边光、边线滑杆拖动时，边缘实时有可见反应 | ✅ 自动 / 真机待看 | §9-3：改滑杆后同一帧边光系数立刻变化；边光层监听 `look` 信号直接 markNeedsPaint |
| 4 | 边线拉到 3px 也不显塑料感（亮度靠透明度与对比，不靠粗） | ⚠ 真机待看 | 实现上宽度只由「边线」决定、亮度只由透明度决定（方向衰减 + 局部系数），背光侧 ≈4%；`rim_item3_hairline3.png` |
| 5 | 折射拉满时，卡内文字依然清晰不扭曲 | ✅ 结构保证 / 真机待看 | 内容层在折射 BackdropFilter 之后绘制，永不经过滤镜；折射只作用于 backdrop。着色器的像素对齐需真机（Impeller）确认 |
| 6 | 全屏逐个检查所有按钮、按键，材质一致，无一个旧样式 | ✅ 自动（部分） | 所有按钮为 `GlassRoundButton` / `GlassPillButton` / 玻璃滑杆 / 开关 / 分段 / 列表行，均由 `GlassPanel` 构成；`app_smoke_test` 断言每个圆钮内含 GlassPanel。没有使用任何 Material 按钮 |
| 7 | 快速滚动页面无明显掉帧、无玻璃闪烁 | ⚠ 真机待看 | 设计：模糊在 BackdropGroup 内共享一次；折射是单独的只位移 pass；滚动只重绘边光层（逐帧最多一次信号），不 build/layout；背景在 RepaintBoundary；从不对 blur 做动画 |
