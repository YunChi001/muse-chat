/// 自更新界面：启动后自动检查（≤ 每 6 小时一次）、设置页手动检查、玻璃更新弹层（下载进度 / 安装 / 兜底浏览器下载）。
library;

import 'dart:async';
import 'dart:io';

import 'package:material_ui/material_ui.dart';

import '../core/updater.dart';
import '../data/settings.dart';
import '../glass/glass.dart';
import 'common.dart';

bool _checking = false;

/// 启动后自动检查：首帧后延迟几秒，不阻塞；6 小时内只查一次；忽略过的版本不再提示。
void scheduleAutoUpdateCheck(GlobalKey<NavigatorState> nav, Settings settings, {Duration delay = const Duration(seconds: 5)}) {
  if (!Platform.isAndroid) return;
  WidgetsBinding.instance.addPostFrameCallback((_) {
    Timer(delay, () async {
      if (_checking || !autoCheckDue(settings.updateLastCheck, DateTime.now())) return;
      _checking = true;
      try {
        final cur = await AppVersion.load();
        final info = await Updater.fetchInfo(currentBuild: int.tryParse(cur.build) ?? 0);
        settings.updateLastCheck = DateTime.now().millisecondsSinceEpoch;
        if (!isNewer(info, cur.build) || info.versionCode == settings.updateIgnoredCode) return;
        final ctx = nav.currentState?.overlay?.context;
        if (ctx == null || !ctx.mounted) return;
        await showUpdateSheet(ctx, info, cur, settings);
      } catch (_) {
        // 自动检查静默失败，下次启动再试
      } finally {
        _checking = false;
      }
    });
  });
}

/// 手动检查（设置 → 检查更新）。
Future<void> checkForUpdateManually(BuildContext context, Settings settings) async {
  if (_checking) {
    toast(context, '正在检查更新…');
    return;
  }
  _checking = true;
  toast(context, '正在检查更新…');
  try {
    final cur = await AppVersion.load();
    final info = await Updater.fetchInfo(currentBuild: int.tryParse(cur.build) ?? 0);
    settings.updateLastCheck = DateTime.now().millisecondsSinceEpoch;
    if (!context.mounted) return;
    if (!isNewer(info, cur.build)) {
      toast(context, '已是最新（${cur.label}）');
      return;
    }
    await showUpdateSheet(context, info, cur, settings);
  } catch (e) {
    if (context.mounted) toast(context, e is UpdateException ? e.message : '检查更新失败，请稍后重试');
  } finally {
    _checking = false;
  }
}

Future<void> showUpdateSheet(BuildContext context, UpdateInfo info, AppVersion current, Settings settings) =>
    showGlassSheet<void>(context, (ctx) => UpdateSheet(info: info, current: current, settings: settings));

enum _Phase { offer, downloading, needPermission, ready, error }

class UpdateSheet extends StatefulWidget {
  const UpdateSheet({super.key, required this.info, required this.current, required this.settings});
  final UpdateInfo info;
  final AppVersion current;
  final Settings settings;

  @override
  State<UpdateSheet> createState() => _UpdateSheetState();
}

class _UpdateSheetState extends State<UpdateSheet> with WidgetsBindingObserver {
  _Phase _phase = _Phase.offer;
  int _got = 0;
  int _total = 0;
  String _source = '';
  String _error = '';
  bool _cancelled = false;

  /// 这次下的是增量包还是全量包（prepare 的 onMode 会再确认一次；增量失败回退全量时跟着变）。
  bool _isPatch = false;
  File? _apk;

  UpdateInfo get info => widget.info;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    _cancelled = true; // 弹层被关掉 → 中断下载
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  // 从「安装未知应用」设置页回来后自动继续安装
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _phase == _Phase.needPermission) _install();
  }

  Future<void> _start() async {
    _cancelled = false;
    final currentBuild = int.tryParse(widget.current.build) ?? 0;
    setState(() {
      _phase = _Phase.downloading;
      _got = 0;
      _isPatch = patchApplies(info.patch, currentBuild);
      _total = _isPatch ? info.patch!.size : info.size;
      _error = '';
    });
    try {
      final prepared = await Updater.prepare(
        info,
        currentBuild: currentBuild,
        isCancelled: () => _cancelled,
        onMode: (isPatch, size) {
          if (!mounted) return;
          setState(() {
            _isPatch = isPatch;
            if (size > 0) _total = size;
          });
        },
        onSource: (s) {
          if (mounted) setState(() => _source = s);
        },
        onProgress: (g, t) {
          if (!mounted) return;
          setState(() {
            _got = g;
            _total = t;
          });
        },
      );
      if (!mounted) return;
      _apk = prepared.file;
      setState(() => _phase = _Phase.ready);
      await _install();
    } on DownloadCancelled {
      if (mounted) setState(() => _phase = _Phase.offer);
    } catch (e) {
      if (mounted) {
        setState(() {
          _phase = _Phase.error;
          _error = e is UpdateException ? e.message : '下载失败：$e';
        });
      }
    }
  }

  Future<void> _install() async {
    final f = _apk;
    if (f == null) return;
    if (!await Updater.canInstall()) {
      if (mounted) setState(() => _phase = _Phase.needPermission);
      return;
    }
    try {
      await Updater.install(f);
      if (mounted) setState(() => _phase = _Phase.ready);
    } catch (e) {
      if (mounted) {
        setState(() {
          _phase = _Phase.error;
          _error = e is UpdateException ? e.message : '无法打开安装器';
        });
      }
    }
  }

  Future<void> _browser() async {
    final ok = await Updater.openInBrowser(info.apk);
    if (!mounted) return;
    if (ok) {
      Navigator.of(context).pop();
    } else {
      toast(context, '无法打开浏览器，请手动访问 GitHub Releases 下载');
    }
  }

  Widget _row(List<Widget> buttons) => Row(children: [
        for (var i = 0; i < buttons.length; i++) ...[
          if (i > 0) const SizedBox(width: 10),
          Expanded(child: buttons[i]),
        ],
      ]);

  @override
  Widget build(BuildContext context) {
    final pct = _total > 0 ? (_got / _total).clamp(0.0, 1.0) : null;
    final children = <Widget>[
      Row(children: [
        Icon(Icons.system_update_rounded, color: glassFg(context), size: 22),
        const SizedBox(width: 8),
        Expanded(child: Text('发现新版本', style: glassText(context, size: 17, weight: FontWeight.w700))),
      ]),
      const SizedBox(height: 8),
      Text(
          '${info.label}\n当前 ${widget.current.label} · ${patchApplies(info.patch, int.tryParse(widget.current.build) ?? 0) ? '增量包 ${formatBytes(info.patch!.size)}（全量包 ${formatBytes(info.size)}）' : '全量包 ${formatBytes(info.size)}'}',
          style: glassText(context, size: 13, opacity: 0.7)),
      if (info.notes.isNotEmpty) ...[
        const SizedBox(height: 10),
        ConstrainedBox(
          constraints: const BoxConstraints(maxHeight: 180),
          child: GlassPanel(
            shape: const GlassShape.rrect(16),
            shadow: false,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            child: SingleChildScrollView(child: Text(info.notes, style: glassText(context, size: 14, opacity: 0.85))),
          ),
        ),
      ],
      const SizedBox(height: 14),
    ];

    switch (_phase) {
      case _Phase.offer:
        children.addAll([
          GlassPillButton(label: '立即更新', icon: Icons.download_rounded, accent: true, expand: true, onTap: _start),
          const SizedBox(height: 10),
          _row([
            GlassPillButton(label: '稍后', expand: true, onTap: () => Navigator.of(context).pop()),
            GlassPillButton(
              label: '忽略此版本',
              expand: true,
              onTap: () {
                widget.settings.updateIgnoredCode = info.versionCode;
                Navigator.of(context).pop();
                toast(context, '已忽略 build ${info.versionCode}，可在设置里手动检查');
              },
            ),
          ]),
        ]);
      case _Phase.downloading:
        children.addAll([
          GlassProgressBar(value: pct),
          const SizedBox(height: 8),
          Text(
            pct == null
                ? '下载${_isPatch ? '增量包' : '全量包'}中… ${formatBytes(_got)}'
                : '下载${_isPatch ? '增量包' : '全量包'}中… ${(pct * 100).toStringAsFixed(0)}%（${formatBytes(_got)} / ${formatBytes(_total)}）${_source.isEmpty ? '' : ' · $_source'}',
            style: glassText(context, size: 13, opacity: 0.7),
          ),
          const SizedBox(height: 12),
          GlassPillButton(label: '取消', expand: true, onTap: () => setState(() => _cancelled = true)),
        ]);
      case _Phase.needPermission:
        children.addAll([
          Text('需要允许「安装未知应用」才能安装更新。开启后返回这里会自动继续。', style: glassText(context, size: 14, opacity: 0.8)),
          const SizedBox(height: 12),
          _row([
            GlassPillButton(label: '去开启', accent: true, expand: true, onTap: () async {
              if (!await Updater.openInstallSettings() && mounted) toast(this.context, '无法打开设置，请在系统设置里允许本应用安装未知应用');
            }),
            GlassPillButton(label: '浏览器下载', expand: true, onTap: _browser),
          ]),
        ]);
      case _Phase.ready:
        children.addAll([
          Text('安装包已下载，按系统提示完成安装。', style: glassText(context, size: 14, opacity: 0.8)),
          const SizedBox(height: 12),
          _row([
            GlassPillButton(label: '安装', accent: true, expand: true, onTap: _install),
            GlassPillButton(label: '关闭', expand: true, onTap: () => Navigator.of(context).pop()),
          ]),
        ]);
      case _Phase.error:
        children.addAll([
          Text(_error, style: glassText(context, size: 14).copyWith(color: const Color(0xFFE5546F))),
          const SizedBox(height: 12),
          _row([
            GlassPillButton(label: '重试', accent: true, expand: true, onTap: _start),
            GlassPillButton(label: '浏览器下载', expand: true, onTap: _browser),
          ]),
          const SizedBox(height: 10),
          GlassPillButton(label: '关闭', expand: true, onTap: () => Navigator.of(context).pop()),
        ]);
    }
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: children);
  }
}

/// 玻璃进度条：玻璃胶囊轨道 + 主题色光带（宽度变化走 FractionallySizedBox，不动 blur）。value 为 null 时显示满格淡色。
class GlassProgressBar extends StatelessWidget {
  const GlassProgressBar({super.key, required this.value, this.height = 14});
  final double? value;
  final double height;

  @override
  Widget build(BuildContext context) => GlassPanel(
        shape: GlassShape.rrect(height / 2),
        shadow: false,
        height: height,
        padding: const EdgeInsets.all(2),
        child: Align(
          alignment: Alignment.centerLeft,
          child: FractionallySizedBox(
            widthFactor: value ?? 1,
            heightFactor: 1,
            child: DecoratedBox(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(height / 2),
                gradient: LinearGradient(colors: [
                  accentOf(context).withValues(alpha: value == null ? 0.25 : 0.85),
                  accent2Of(context).withValues(alpha: value == null ? 0.25 : 0.85),
                ]),
              ),
            ),
          ),
        ),
      );
}
