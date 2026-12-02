/// 设置（模型 / 聊天 / 外观）、玻璃工坊（藏在 设置 → 外观 里）、背景选择。
library;

import 'dart:io';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';

import '../core/llm.dart';
import '../core/perf.dart';
import '../core/updater.dart';
import '../data/backup.dart';
import '../data/chat_store.dart';
import '../glass/glass.dart';
import '../services.dart';
import 'common.dart';
import 'update_dialog.dart';

export 'profile_pages.dart'
    show CharacterEditPage, InviteAgentPage, MusicPage, MyProfilePage;

class _Scaffold extends StatelessWidget {
  const _Scaffold({
    required this.title,
    required this.children,
    this.actions = const [],
  });
  final String title;
  final List<Widget> children;
  final List<Widget> actions;
  @override
  Widget build(BuildContext context) => GlassPage(
    child: Stack(
      children: [
        Positioned.fill(
          child: ListView.builder(
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            padding: EdgeInsets.fromLTRB(
              14,
              GlassTopBar.heightOf(context) + 4,
              14,
              MediaQuery.paddingOf(context).bottom +
                  24 +
                  MediaQuery.viewInsetsOf(context).bottom,
            ),
            itemCount: children.length,
            itemBuilder: (context, i) => children[i],
          ),
        ),
        Positioned(
          left: 0,
          right: 0,
          top: 0,
          child: GlassTopBar(title: title, actions: actions),
        ),
      ],
    ),
  );
}

class SettingsPage extends StatefulWidget {
  const SettingsPage({super.key});
  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

Future<void> _exportBackup(BuildContext context) async {
  toast(context, '正在打包…');
  try {
    final json = await buildBackupJson(context.svc.store);
    final dir = await getTemporaryDirectory();
    final name = backupFileName(DateTime.now());
    final f = File('${dir.path}/$name');
    await f.writeAsString(json);
    const ch = MethodChannel('musechat/files');
    final ok = await ch.invokeMethod<bool>('saveAs', {'path': f.path, 'name': name, 'mime': 'application/json'});
    if (context.mounted) toast(context, ok == true ? '已保存 $name' : '已取消');
  } catch (e) {
    if (context.mounted) toast(context, '导出失败：$e');
  }
}

class _SettingsPageState extends State<SettingsPage> {
  late final s = context.svc.settings;
  late final _base = TextEditingController(text: s.baseUrl);
  late final _key = TextEditingController(text: s.apiKey);
  late final _model = TextEditingController(text: s.model);
  bool _showKey = false;
  int _taps = 0;
  int _lastTap = 0;
  String? _testResult;
  AppVersion? _version;

  @override
  void initState() {
    super.initState();
    AppVersion.load().then((v) {
      if (mounted) setState(() => _version = v);
    });
  }

  void _commit() {
    s.baseUrl = _base.text;
    s.apiKey = _key.text;
    s.model = _model.text;
  }

  void _switch(String id) {
    _commit();
    s.providerId = id;
    _base.text = s.baseUrl;
    _key.text = s.apiKey;
    _model.text = s.model;
    setState(() {});
  }

  Future<void> _test() async {
    _commit();
    setState(() => _testResult = '测试中…');
    try {
      final out = await s
          .client()
          .complete([const ChatMsg('user', '只回复两个字：在的')])
          .timeout(const Duration(seconds: 30));
      setState(() => _testResult = '✓ 连接成功：${out.trim().split('\n').first}');
    } catch (e) {
      setState(() => _testResult = '✗ $e');
    }
  }

  @override
  void dispose() {
    _commit();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final preset = presetById(s.providerId);
    return _Scaffold(
      title: '设置',
      children: [
        const SectionLabel('模型服务'),
        GlassSegmented<String>(
          values: [for (final p in kPresets) p.id],
          labels: [for (final p in kPresets) p.name],
          selected: s.providerId,
          onChanged: _switch,
        ),
        const SizedBox(height: 12),
        GlassField(controller: _base, label: 'Base URL', hint: 'https://…/v1'),
        const SizedBox(height: 12),
        Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Expanded(
              child: GlassField(
                controller: _key,
                label: 'API Key（只存在本机）',
                obscure: !_showKey,
                hint: 'sk-…',
              ),
            ),
            const SizedBox(width: 8),
            GlassRoundButton(
              icon: _showKey
                  ? Icons.visibility_off_outlined
                  : Icons.visibility_outlined,
              tooltip: '显示',
              onTap: () => setState(() => _showKey = !_showKey),
            ),
          ],
        ),
        const SizedBox(height: 12),
        GlassField(controller: _model, label: '模型'),
        if (preset.models.isNotEmpty) ...[
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final m in preset.models)
                GlassPillButton(
                  label: m,
                  height: 32,
                  onTap: () => setState(() => _model.text = m),
                ),
            ],
          ),
        ],
        const SizedBox(height: 12),
        Row(
          children: [
            GlassPillButton(
              label: '测试连接',
              icon: Icons.bolt_rounded,
              onTap: _test,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                _testResult ??
                    (preset.keyUrl.isNotEmpty
                        ? '去 ${Uri.parse(preset.keyUrl).host} 申请 Key'
                        : ''),
                maxLines: 2,
                style: glassText(context, size: 13, opacity: 0.7),
              ),
            ),
          ],
        ),
        const SectionLabel('聊天'),
        GlassTile(
          title: '内心独白',
          subtitle: '非推理模型也写一段可折叠的「深度思考」',
          trailing: GlassSwitch(
            value: s.innerThoughts,
            onChanged: (v) => setState(() => s.innerThoughts = v),
          ),
        ),
        const SizedBox(height: 10),
        GlassTile(
          title: '回车发送',
          subtitle: '关闭时回车换行，点发送钮发送',
          trailing: GlassSwitch(
            value: s.enterToSend,
            onChanged: (v) => setState(() => s.enterToSend = v),
          ),
        ),
        const SectionLabel('外观'),
        GlassTile(
          title: '主题',
          subtitle: '${GlassScope.of(context).theme.name} · 配色与场景（旧版 12 套）',
          onTap: () => push(context, const ThemePickerPage()),
        ),
        const SizedBox(height: 10),
        GlassTile(
          title: '背景',
          subtitle: '照片 / 渐变 / 相册',
          onTap: () => push(context, const BackgroundPickerPage()),
        ),
        const SizedBox(height: 10),
        GlassTile(
          title: '玻璃工坊',
          subtitle: '模糊、饱和、透光、边光、边线、折射、圆角',
          onTap: () => push(context, const GlassStudioPage()),
        ),
        const SectionLabel('数据'),
        GlassTile(
          title: '导入备份',
          subtitle: '旧版或本版导出的 .json：角色、聊天、记忆（本版另含收藏、日记、朋友圈）',
          onTap: () async {
            final f = await openFile(
              acceptedTypeGroups: const [
                XTypeGroup(
                  label: 'JSON',
                  extensions: ['json'],
                  mimeTypes: ['application/json', 'text/plain'],
                ),
              ],
            );
            if (f == null || !context.mounted) return;
            try {
              final r = await importLegacyBackup(
                context.svc.store,
                await f.readAsString(),
              );
              if (context.mounted) toast(context, '$r');
            } catch (e) {
              if (context.mounted) toast(context, '导入失败：$e');
            }
          },
        ),
        const SizedBox(height: 10),
        GlassTile(
          title: '导出备份',
          subtitle: '角色、聊天、记忆、收藏、日记、朋友圈 → .json（图片等媒体不含）',
          onTap: () => _exportBackup(context),
        ),
        const SectionLabel('关于'),
        GlassTile(
          title: '检查更新',
          subtitle: '当前 ${_version?.label ?? '…'}',
          trailing: Icon(
            Icons.system_update_rounded,
            color: glassFg(context, opacity: 0.6),
          ),
          onTap: () => checkForUpdateManually(context, s),
        ),
        const SizedBox(height: 10),
        GestureDetector(
          behavior: HitTestBehavior.opaque,
          // 连点 5 下：打开 / 关闭开发者区（性能浮层等）
          onTap: () {
            final now = DateTime.now().millisecondsSinceEpoch;
            _taps = now - _lastTap < 600 ? _taps + 1 : 1;
            _lastTap = now;
            if (_taps >= 5) {
              _taps = 0;
              setState(() => s.devMode = !s.devMode);
              toast(context, s.devMode ? '已显示开发者选项' : '已隐藏开发者选项');
            }
          },
          child: GlassPanel(
            padding: const EdgeInsets.all(16),
            child: Text(
              '星瞳 Muse 2.0（Flutter 原生版）\n所有聊天数据只存在本机。',
              style: glassText(context, size: 13, opacity: 0.65),
            ),
          ),
        ),
        if (s.devMode) ...[
          const SectionLabel('开发者'),
          GlassTile(
            title: '帧率浮层',
            subtitle: '左上角显示 fps、UI / 光栅耗时与刷新率',
            trailing: GlassSwitch(
              value: PerfFlags.hud.value,
              onChanged: (v) => setState(() {
                PerfFlags.hud.value = v;
                s.perfHud = v;
              }),
            ),
          ),
          const SizedBox(height: 10),
          GlassTile(
            title: '性能曲线',
            subtitle: 'Flutter PerformanceOverlay（上：光栅线程，下：UI 线程）',
            trailing: GlassSwitch(
              value: PerfFlags.overlay.value,
              onChanged: (v) => setState(() {
                PerfFlags.overlay.value = v;
                s.perfOverlay = v;
              }),
            ),
          ),
          const SizedBox(height: 10),
          GlassTile(
            title: '屏幕刷新率',
            subtitle: '查看当前刷新模式（应为屏幕最高档，如 120Hz）',
            onTap: () async {
              await DisplayInfo.requestMax();
              final d = await DisplayInfo.load();
              if (!context.mounted) return;
              toast(
                context,
                d == null
                    ? '读取失败（非 Android？）'
                    : '当前 ${d.refreshRate.toStringAsFixed(0)}Hz · 渲染 $rendererLabel\n'
                        '模式 ${d.modeId}（请求 ${d.preferredModeId}）\n${d.modes.join('，')}',
              );
            },
          ),
        ],
      ],
    );
  }
}

/// 玻璃工坊：上方预览卡（实时反映参数），下方自定义玻璃滑杆。
class GlassStudioPage extends StatelessWidget {
  const GlassStudioPage({super.key});

  @override
  Widget build(BuildContext context) {
    final g = GlassScope.of(context);
    final p = g.params;
    return _Scaffold(
      title: '玻璃工坊',
      actions: [
        GlassRoundButton(
          icon: Icons.more_horiz_rounded,
          tooltip: '更多',
          onTap: () => showActionSheet(
            context,
            actions: [
              SheetAction(
                '恢复默认',
                Icons.restart_alt_rounded,
                () => g.params = GlassParams.defaults,
              ),
              SheetAction(
                '换背景',
                Icons.wallpaper_rounded,
                () => push(context, const BackgroundPickerPage()),
              ),
            ],
          ),
        ),
      ],
      children: [
        GlassPanel(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '今天 · 预览',
                style: glassText(
                  context,
                  size: 13,
                  weight: FontWeight.w600,
                  opacity: 0.7,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                '18° 晴间多云',
                style: glassText(context, size: 30, weight: FontWeight.w800),
              ),
              const SizedBox(height: 6),
              Text(
                '拖动下面的滑杆，边光、边线、折射都会实时变化。卡片里的文字永远不受折射影响。',
                style: glassText(context, size: 14, opacity: 0.75),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: GlassPanel(
                height: 84,
                child: Center(
                  child: Text(
                    'Aa',
                    style: glassText(
                      context,
                      size: 28,
                      weight: FontWeight.w800,
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 12),
            GlassRoundButton(
              icon: Icons.favorite_border_rounded,
              size: 64,
              tooltip: '预览',
              onTap: () {},
            ),
          ],
        ),
        const SizedBox(height: 14),
        GlassPanel(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          child: Column(
            children: [
              for (final k in GlassKey.values)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 44,
                        child: Text(
                          kGlassRanges[k]!.label,
                          style: glassText(
                            context,
                            size: 15,
                            weight: FontWeight.w600,
                          ),
                        ),
                      ),
                      Expanded(
                        child: GlassSlider(
                          value: p[k],
                          min: kGlassRanges[k]!.min,
                          max: kGlassRanges[k]!.max,
                          step: kGlassRanges[k]!.step,
                          onChanged: (v) => g.setValue(k, v),
                        ),
                      ),
                      SizedBox(
                        width: 58,
                        child: Text(
                          kGlassRanges[k]!.format(p[k]),
                          textAlign: TextAlign.right,
                          style: glassText(context, size: 13, opacity: 0.75),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Text(
          '边光 = 滑杆 × 1.2 × 卡片身后壁纸的局部明暗（0.30–1.85）；光源方向取自壁纸的亮度质心。',
          style: glassText(context, size: 12, opacity: 0.6),
        ),
      ],
    );
  }
}

class BackgroundPickerPage extends StatelessWidget {
  const BackgroundPickerPage({super.key});

  Future<void> _pickPhoto(BuildContext context) async {
    final x = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: 1600,
      imageQuality: 88,
    );
    if (x == null) return;
    final dir = await getApplicationDocumentsDirectory();
    final dst = '${dir.path}/bg_${newId()}.jpg';
    await x.saveTo(dst);
    if (context.mounted)
      await GlassScope.read(context).setBackground(FileBackground(dst));
  }

  @override
  Widget build(BuildContext context) {
    final g = GlassScope.of(context);
    final w = MediaQuery.sizeOf(context).width;
    final cols = w > 700 ? 5 : 3;
    return _Scaffold(
      title: '背景',
      children: [
        GlassPillButton(
          label: '从相册选择',
          icon: Icons.photo_library_outlined,
          expand: true,
          onTap: () => _pickPhoto(context),
        ),
        const SizedBox(height: 14),
        GridView.count(
          crossAxisCount: cols,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 0.62,
          children: [
            for (final b in kBuiltinBackgrounds)
              Pressable(
                onTap: () => g.setBackground(b),
                child: GlassPanel(
                  padding: const EdgeInsets.all(4),
                  tint: g.background.id == b.id
                      ? accentOf(context).withValues(alpha: 0.35)
                      : null,
                  child: Column(
                    children: [
                      Expanded(
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(16),
                          child: switch (b) {
                            AssetBackground(:final asset) => Image.asset(
                              asset,
                              fit: BoxFit.cover,
                              width: double.infinity,
                              cacheWidth: 300,
                            ),
                            GradientBackground() => DecoratedBox(
                              decoration: BoxDecoration(gradient: b.gradient),
                              child: const SizedBox.expand(),
                            ),
                            FileBackground() => const SizedBox.expand(),
                          },
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 5),
                        child: Text(
                          b.name,
                          style: glassText(
                            context,
                            size: 12,
                            weight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

/// 主题选择：默认 + 旧版 Web v1.3.0 的 12 套配色。点选即生效并持久化，
/// 同时换上主题自带的场景背景（之后可在「背景」里单独换）。
class ThemePickerPage extends StatelessWidget {
  const ThemePickerPage({super.key});

  @override
  Widget build(BuildContext context) {
    final g = GlassScope.of(context);
    final w = MediaQuery.sizeOf(context).width;
    final cols = w > 700 ? 4 : 2;
    return _Scaffold(
      title: '主题',
      children: [
        Text('选主题会一并换上它的场景背景；之后仍可在「背景」里单独更换。',
            style: glassText(context, size: 12, opacity: 0.6)),
        const SizedBox(height: 12),
        GridView.count(
          crossAxisCount: cols,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 1.25,
          children: [
            for (final t in kAllThemes)
              Pressable(
                key: ValueKey('theme_${t.id}'),
                onTap: () => g.setTheme(t),
                child: GlassPanel(
                  padding: const EdgeInsets.all(10),
                  tint: g.theme.id == t.id ? t.accent.withValues(alpha: 0.35) : null,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(child: _ThemeSwatch(theme: t)),
                      const SizedBox(height: 6),
                      Row(children: [
                        Expanded(
                          child: Text(t.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: glassText(context, size: 13, weight: FontWeight.w700)),
                        ),
                        if (g.theme.id == t.id) Icon(Icons.check_rounded, size: 16, color: glassFg(context)),
                      ]),
                      Text(t.en, style: glassText(context, size: 11, opacity: 0.55)),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

/// 主题预览：底色上两只小气泡（对方 / 我方）+ 强调色圆点。
class _ThemeSwatch extends StatelessWidget {
  const _ThemeSwatch({required this.theme});
  final MuseTheme theme;

  @override
  Widget build(BuildContext context) {
    final (bg, ai, me) = theme.preview;
    Widget bubble(Color c, {required bool right}) => Align(
          alignment: right ? Alignment.centerRight : Alignment.centerLeft,
          child: Container(
            width: 54,
            height: 14,
            decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(7)),
          ),
        );
    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: DecoratedBox(
        decoration: BoxDecoration(color: bg),
        child: Padding(
          padding: const EdgeInsets.all(8),
          child: Stack(children: [
            Column(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
              bubble(ai, right: false),
              bubble(me, right: true),
            ]),
            Positioned(
              right: 0,
              top: 0,
              child: Container(
                width: 12,
                height: 12,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: LinearGradient(colors: [theme.accent2, theme.accent]),
                ),
              ),
            ),
          ]),
        ),
      ),
    );
  }
}
