/// 共用界面件：页面骨架（背景 + 玻璃组）、顶栏（圆形返回 / ··· 玻璃钮）、头像、玻璃输入框、列表行、弹层、菜单、Toast。
library;

import 'dart:io';

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../glass/glass.dart';

/// 页面骨架：每页自带背景层（整屏共享磨砂，RepaintBoundary 缓存，滚动不重画）。
/// 键盘不顶布局（resizeToAvoidBottomInset: false），各页自己用 viewInsets 摆放输入栏。
class GlassPage extends StatelessWidget {
  const GlassPage({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final dark = GlassScope.of(context).isDark;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: (dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark)
          .copyWith(
            statusBarColor: const Color(0x00000000),
            systemNavigationBarColor: const Color(0x00000000),
            systemNavigationBarContrastEnforced: false,
          ),
      child: Scaffold(
        backgroundColor: const Color(0x00000000),
        resizeToAvoidBottomInset: false,
        body: GlassBackdrop(child: child),
      ),
    );
  }
}

/// 自定义转场：全幅空间置换——新页整页推入覆盖旧页，只动 transform。
/// 不许再加整页 Fade：两页都是半透明玻璃场景，淡入必然让两套文字在转场全程
/// 同时可读（第三轮根因报告问题 3）；路由本身不透明（opaque），推入过程中
/// 旧页只在未被覆盖的窄条里出现，读作纵深不读作重影。
Route<T> glassRoute<T>(Widget page) => PageRouteBuilder<T>(
  opaque: true,
  transitionDuration: const Duration(milliseconds: 280),
  reverseTransitionDuration: const Duration(milliseconds: 220),
  // 内容外包一层 RepaintBoundary（进入链审计改法 A）：页面内容光栅成一张
  // 可复用图层，推入转场期间只剩图层位移、不触发内容子树逐帧重绘；
  // 边光按布局位置绘制、转场 280ms 内冻结，与静止态一致，视觉无感。
  pageBuilder: (context, a, sa) => RepaintBoundary(child: page),
  transitionsBuilder: (context, a, sa, child) {
    final curve = CurvedAnimation(
      parent: a,
      curve: Curves.easeOutCubic,
      reverseCurve: Curves.easeInCubic,
    );
    return SlideTransition(
      position: Tween(
        begin: const Offset(1, 0),
        end: Offset.zero,
      ).animate(curve),
      child: child,
    );
  },
);

Future<T?> push<T>(BuildContext context, Widget page) =>
    Navigator.of(context).push<T>(glassRoute(page));

TextStyle glassText(
  BuildContext context, {
  double size = 15,
  FontWeight weight = FontWeight.w400,
  double opacity = 1,
}) => TextStyle(
  color: glassFg(context, opacity: opacity),
  fontSize: size,
  fontWeight: weight,
  height: 1.35,
);

/// 顶栏：左圆形返回钮、标题、右侧圆形「···」等钮。悬浮在内容上方，不占布局。
class GlassTopBar extends StatelessWidget {
  const GlassTopBar({
    super.key,
    this.title,
    this.titleWidget,
    this.onBack,
    this.actions = const [],
    this.showBack = true,
  });
  final String? title;
  final Widget? titleWidget;
  final VoidCallback? onBack;
  final List<Widget> actions;
  final bool showBack;

  static double heightOf(BuildContext context) =>
      MediaQuery.paddingOf(context).top + 62;

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    return GlassModeScope(
      mode: GlassMode.overlay,
      child: Padding(
        padding: EdgeInsets.fromLTRB(12, top + 8, 12, 8),
        child: SizedBox(
          height: 46,
          child: Row(
            children: [
              if (showBack)
                GlassRoundButton(
                  icon: Icons.arrow_back_ios_new_rounded,
                  tooltip: '返回',
                  size: 44,
                  iconSize: 19,
                  onTap: onBack ?? () => Navigator.of(context).maybePop(),
                ),
              const SizedBox(width: 10),
              Expanded(
                child:
                    titleWidget ??
                    Text(
                      title ?? '',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: glassText(
                        context,
                        size: 19,
                        weight: FontWeight.w700,
                      ),
                    ),
              ),
              for (final a in actions)
                Padding(padding: const EdgeInsets.only(left: 8), child: a),
            ],
          ),
        ),
      ),
    );
  }
}

/// 头像：preset:xxx → 渐变圆 + 字；其它 → 本机图片。
class Avatar extends StatelessWidget {
  const Avatar({
    super.key,
    required this.avatar,
    required this.name,
    this.size = 40,
    this.ring = true,
  });
  final String avatar;
  final String name;
  final double size;
  final bool ring;

  static const Map<String, List<Color>> _presets = {
    'muse': [Color(0xFFC9B8FF), Color(0xFFFFB3CF)],
    'me': [Color(0xFF9FD4FF), Color(0xFFB8A6FF)],
    'agent': [Color(0xFF8EE6C9), Color(0xFF8FB8FF)],
  };

  @override
  Widget build(BuildContext context) {
    Widget inner;
    if (avatar.startsWith('preset:')) {
      final colors = _presets[avatar.substring(7)] ?? _presets['muse']!;
      inner = DecoratedBox(
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: LinearGradient(
            colors: colors,
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
        ),
        child: Center(
          child: Text(
            name.isEmpty ? '?' : String.fromCharCodes(name.runes.take(1)),
            style: TextStyle(
              color: const Color(0xFFFFFFFF),
              fontSize: size * 0.42,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      );
    } else {
      inner = ClipOval(
        child: Image.file(
          File(avatar),
          width: size,
          height: size,
          fit: BoxFit.cover,
          cacheWidth: (size * 3).round(),
          errorBuilder: (_, __, ___) => const SizedBox(),
        ),
      );
    }
    return SizedBox(
      width: size,
      height: size,
      child: ring
          ? DecoratedBox(
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(color: const Color(0xCCFFFFFF), width: 1.2),
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x1A1E1430),
                    blurRadius: 6,
                    offset: Offset(0, 2),
                  ),
                ],
              ),
              child: inner,
            )
          : inner,
    );
  }
}

/// 玻璃输入框（无 Material 默认装饰）。
class GlassField extends StatelessWidget {
  const GlassField({
    super.key,
    required this.controller,
    this.hint,
    this.maxLines = 1,
    this.minLines,
    this.obscure = false,
    this.keyboardType,
    this.onSubmitted,
    this.focusNode,
    this.label,
  });
  final TextEditingController controller;
  final String? hint;
  final String? label;
  final int? maxLines;
  final int? minLines;
  final bool obscure;
  final TextInputType? keyboardType;
  final ValueChanged<String>? onSubmitted;
  final FocusNode? focusNode;

  @override
  Widget build(BuildContext context) {
    final field = GlassPanel(
      shape: const GlassShape.rrect(16),
      shadow: false,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
      child: TextField(
        controller: controller,
        focusNode: focusNode,
        maxLines: obscure ? 1 : maxLines,
        minLines: minLines,
        obscureText: obscure,
        keyboardType: keyboardType,
        onSubmitted: onSubmitted,
        cursorColor: accentOf(context),
        style: glassText(context, size: 15),
        decoration: InputDecoration(
          border: InputBorder.none,
          isDense: true,
          contentPadding: const EdgeInsets.symmetric(vertical: 12),
          hintText: hint,
          hintStyle: glassText(context, size: 15, opacity: 0.45),
        ),
      ),
    );
    if (label == null) return field;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(left: 6, bottom: 6),
          child: Text(
            label!,
            style: glassText(context, size: 13, opacity: 0.7),
          ),
        ),
        field,
      ],
    );
  }
}

/// 设置 / 列表行（整行可点；本身是一块玻璃）。
class GlassTile extends StatelessWidget {
  const GlassTile({
    super.key,
    required this.title,
    this.subtitle,
    this.leading,
    this.trailing,
    this.onTap,
    this.onLongPress,
  });
  final String title;
  final String? subtitle;
  final Widget? leading;
  final Widget? trailing;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    return Pressable(
      scale: 0.98,
      onTap: onTap,
      onLongPress: onLongPress,
      // 行本身不可点不等于禁用：行内可能有开关等独立控件，不许整行压暗（根因报告问题 2）。
      dimWhenDisabled: false,
      child: GlassPanel(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Row(
          children: [
            if (leading != null) ...[leading!, const SizedBox(width: 12)],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: glassText(
                      context,
                      size: 16,
                      weight: FontWeight.w600,
                    ),
                  ),
                  if (subtitle != null && subtitle!.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 3),
                      child: Text(
                        subtitle!,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: glassText(context, size: 13, opacity: 0.62),
                      ),
                    ),
                ],
              ),
            ),
            if (trailing != null) ...[const SizedBox(width: 10), trailing!],
            if (trailing == null && onTap != null)
              Icon(
                Icons.chevron_right_rounded,
                color: glassFg(context, opacity: 0.4),
              ),
          ],
        ),
      ),
    );
  }
}

class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(8, 18, 8, 8),
    child: Text(
      text,
      style: glassText(
        context,
        size: 13,
        weight: FontWeight.w600,
        opacity: 0.6,
      ),
    ),
  );
}

/// 底部玻璃弹层（动画只走 transform / opacity）。
Future<T?> showGlassSheet<T>(BuildContext context, WidgetBuilder builder) {
  final glass = GlassScope.read(context);
  return Navigator.of(context).push<T>(
    PageRouteBuilder<T>(
      opaque: false,
      barrierDismissible: true,
      barrierColor: const Color(0x33100A1E),
      transitionDuration: const Duration(milliseconds: 260),
      reverseTransitionDuration: const Duration(milliseconds: 200),
      pageBuilder: (ctx, a, sa) => GlassScope(
        controller: glass,
        child: GlassModeScope(
          mode: GlassMode.overlay,
          child: Align(
            alignment: Alignment.bottomCenter,
            child: Padding(
              padding: EdgeInsets.fromLTRB(
                10,
                0,
                10,
                MediaQuery.paddingOf(ctx).bottom +
                    10 +
                    MediaQuery.viewInsetsOf(ctx).bottom,
              ),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 560),
                child: GlassPanel(
                  emphasis: 0.55,
                  shape: const GlassShape.rrect(28),
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
                  child: Material(
                    type: MaterialType.transparency,
                    child: builder(ctx),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
      transitionsBuilder: (_, a, __, child) => FadeTransition(
        opacity: a,
        child: SlideTransition(
          position: Tween(
            begin: const Offset(0, 0.12),
            end: Offset.zero,
          ).animate(CurvedAnimation(parent: a, curve: Curves.easeOutCubic)),
          child: child,
        ),
      ),
    ),
  );
}

class SheetAction {
  const SheetAction(this.label, this.icon, this.onTap, {this.danger = false});
  final String label;
  final IconData icon;
  final VoidCallback onTap;
  final bool danger;
}

/// 一组动作的玻璃弹层。
Future<void> showActionSheet(
  BuildContext context, {
  String? title,
  required List<SheetAction> actions,
}) => showGlassSheet(
  context,
  (ctx) => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      if (title != null)
        Padding(
          padding: const EdgeInsets.only(bottom: 10, left: 4),
          child: Text(
            title,
            style: glassText(ctx, size: 15, weight: FontWeight.w700),
          ),
        ),
      // 动作多（如转发时列出全部会话）时可滚动，最多占屏高 60%
      Flexible(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(ctx).height * 0.6),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
      for (final a in actions)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Pressable(
            scale: 0.98,
            onTap: () {
              Navigator.of(ctx).pop();
              a.onTap();
            },
            child: GlassPanel(
              shape: const GlassShape.rrect(18),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              child: Row(
                children: [
                  Icon(
                    a.icon,
                    size: 20,
                    color: a.danger ? const Color(0xFFE5546F) : glassFg(ctx),
                  ),
                  const SizedBox(width: 12),
                  Text(
                    a.label,
                    style: glassText(ctx, size: 16).copyWith(
                      color: a.danger ? const Color(0xFFE5546F) : null,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
              ],
            ),
          ),
        ),
      ),
    ],
  ),
);

/// 确认对话框（玻璃）。
Future<bool> confirm(
  BuildContext context,
  String title, {
  String? message,
  String ok = '确定',
  bool danger = false,
}) async {
  final r = await showGlassSheet<bool>(
    context,
    (ctx) => Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(title, style: glassText(ctx, size: 17, weight: FontWeight.w700)),
        if (message != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(message, style: glassText(ctx, size: 14, opacity: 0.7)),
          ),
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: GlassPillButton(
                label: '取消',
                expand: true,
                onTap: () => Navigator.of(ctx).pop(false),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: GlassPillButton(
                label: ok,
                accent: !danger,
                expand: true,
                onTap: () => Navigator.of(ctx).pop(true),
              ),
            ),
          ],
        ),
      ],
    ),
  );
  return r ?? false;
}

/// 文本输入对话框（玻璃）。
Future<String?> promptText(
  BuildContext context,
  String title, {
  String initial = '',
  String? hint,
  int maxLines = 1,
}) {
  final c = TextEditingController(text: initial);
  return showGlassSheet<String>(
    context,
    (ctx) => Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(title, style: glassText(ctx, size: 17, weight: FontWeight.w700)),
        const SizedBox(height: 12),
        GlassField(controller: c, hint: hint, maxLines: maxLines),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: GlassPillButton(
                label: '取消',
                expand: true,
                onTap: () => Navigator.of(ctx).pop(),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: GlassPillButton(
                label: '确定',
                accent: true,
                expand: true,
                onTap: () => Navigator.of(ctx).pop(c.text),
              ),
            ),
          ],
        ),
      ],
    ),
  );
}

/// 轻提示（玻璃胶囊，Overlay，淡入淡出）。
void toast(BuildContext context, String text) {
  final overlay = Overlay.maybeOf(context, rootOverlay: true);
  if (overlay == null) return;
  final glass = GlassScope.read(context);
  late OverlayEntry e;
  e = OverlayEntry(
    builder: (ctx) => Positioned(
      left: 0,
      right: 0,
      top: MediaQuery.paddingOf(ctx).top + 70,
      child: IgnorePointer(
        child: GlassScope(
          controller: glass,
          child: Center(
            child: TweenAnimationBuilder<double>(
              tween: Tween(begin: 0, end: 1),
              duration: const Duration(milliseconds: 220),
              builder: (c, v, child) => Opacity(
                opacity: v,
                child: Transform.translate(
                  offset: Offset(0, (1 - v) * -8),
                  child: child,
                ),
              ),
              child: GlassPanel(
                mode: GlassMode.overlay,
                emphasis: 0.6,
                shape: const GlassShape.rrect(20),
                padding: const EdgeInsets.symmetric(
                  horizontal: 18,
                  vertical: 10,
                ),
                child: Text(
                  text,
                  style: TextStyle(
                    color: glassFg(ctx),
                    fontSize: 14,
                    decoration: TextDecoration.none,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  overlay.insert(e);
  Future<void>.delayed(const Duration(milliseconds: 1800), () => e.remove());
}

/// 测量子组件尺寸（输入栏高度变化 → 列表底部留白）。
class MeasureSize extends SingleChildRenderObjectWidget {
  const MeasureSize({super.key, required this.onChange, super.child});
  final ValueChanged<Size> onChange;
  @override
  RenderObject createRenderObject(BuildContext context) =>
      _RenderMeasure(onChange);
  @override
  void updateRenderObject(BuildContext context, _RenderMeasure r) =>
      r.onChange = onChange;
}

class _RenderMeasure extends RenderProxyBox {
  _RenderMeasure(this.onChange);
  ValueChanged<Size> onChange;
  Size? _old;
  @override
  void performLayout() {
    super.performLayout();
    if (size != _old) {
      _old = size;
      final s = size;
      WidgetsBinding.instance.addPostFrameCallback((_) => onChange(s));
    }
  }
}

String clockOf(int ms) {
  final d = DateTime.fromMillisecondsSinceEpoch(ms);
  return '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
}

String dayLabel(int ms) {
  final d = DateTime.fromMillisecondsSinceEpoch(ms);
  final n = DateTime.now();
  final today = DateTime(n.year, n.month, n.day);
  final day = DateTime(d.year, d.month, d.day);
  final diff = today.difference(day).inDays;
  if (diff == 0) return clockOf(ms);
  if (diff == 1) return '昨天 ${clockOf(ms)}';
  if (diff < 7) return '星期${'一二三四五六日'[d.weekday - 1]} ${clockOf(ms)}';
  return '${d.month}月${d.day}日 ${clockOf(ms)}';
}
