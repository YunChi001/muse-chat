/// 自定义玻璃控件（§6 末条：藏起来的参数页也不许用默认控件裸奔；§8：每个按钮都是同一材质）。
/// 动画只走 transform / opacity，从不对 blur 做动画（§7）。
library;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:material_ui/material_ui.dart' show Icons;

import 'glass_controller.dart';
import 'glass_panel.dart';
import 'muse_theme.dart';

const Color kAccent = Color(0xFF8E7CFF);
const Color kAccentPink = Color(0xFFFF8FB8);

/// 当前背景下的前景（文字 / 图标）颜色。
/// 背景明暗与主题一致时用主题文字色；不一致（如浅色主题配深色壁纸）时退回默认深 / 浅字，保证对比度。
Color glassFg(BuildContext context, {double opacity = 1}) {
  final g = GlassScope.of(context);
  final dark = g.isDark;
  final base = g.theme.dark == dark ? g.theme.text : (dark ? const Color(0xFFF7F4FF) : const Color(0xFF1E1A2B));
  return base.withValues(alpha: opacity);
}

/// 按下缩放反馈（transform）。
class Pressable extends StatefulWidget {
  const Pressable(
      {super.key, required this.child, this.onTap, this.onLongPress, this.scale = 0.94, this.dimWhenDisabled = true});
  final Widget child;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final double scale;

  /// 不可点时是否把整棵子树压暗到 0.45。默认 true（真正的禁用钮类控件靠它表达禁用态）；
  /// 只是「整行不可点、行内另有控件」的容器行（如带开关的设置行）应传 false——
  /// 压暗会连行内文字与开关一起压没（第三轮根因报告问题 2）。
  final bool dimWhenDisabled;

  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable> {
  bool _down = false;

  void _set(bool v) {
    if (_down != v) setState(() => _down = v);
  }

  @override
  Widget build(BuildContext context) {
    final enabled = widget.onTap != null || widget.onLongPress != null;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: enabled ? (_) => _set(true) : null,
      onTapUp: enabled ? (_) => _set(false) : null,
      onTapCancel: enabled ? () => _set(false) : null,
      onTap: widget.onTap == null
          ? null
          : () {
              HapticFeedback.selectionClick();
              widget.onTap!();
            },
      onLongPress: widget.onLongPress,
      child: AnimatedScale(
        scale: _down ? widget.scale : 1,
        duration: const Duration(milliseconds: 120),
        curve: Curves.easeOut,
        child: AnimatedOpacity(
          opacity: enabled || !widget.dimWhenDisabled ? 1 : 0.45,
          duration: const Duration(milliseconds: 150),
          child: widget.child,
        ),
      ),
    );
  }
}

/// 独立的圆形玻璃按钮（返回、「···」等，§8.2）。
/// 播放三角的视觉修正系数（哈克规则唯一允许的视觉修正）：三角形字形的视觉
/// 重心天然偏左，向右移按钮宽度的约 4% 才与几何中心对齐。写成具名常量，
/// 只许用在播放三角上；其它图标一律靠结构居中，禁止任何偏移微调。
const double kPlayTriangleShiftFactor = 0.04;

class GlassRoundButton extends StatelessWidget {
  const GlassRoundButton({super.key, required this.icon, this.onTap, this.size = 42, this.tooltip, this.iconSize});
  final IconData icon;
  final VoidCallback? onTap;
  final double size;
  final String? tooltip;
  final double? iconSize;

  @override
  Widget build(BuildContext context) {
    final glyph = Icon(icon, size: iconSize ?? size * 0.48, color: glassFg(context));
    return Semantics(
      button: true,
      label: tooltip,
      child: Pressable(
        onTap: onTap,
        child: GlassPanel(
          shape: const GlassShape.circle(),
          width: size,
          height: size,
          // 固定方盒 + Center 布局居中（哈克规则二）；播放三角走具名常量例外。
          child: Center(
            child: icon == Icons.play_arrow_rounded
                ? Transform.translate(offset: Offset(size * kPlayTriangleShiftFactor, 0), child: glyph)
                : glyph,
          ),
        ),
      ),
    );
  }
}

/// 胶囊玻璃按钮。
class GlassPillButton extends StatelessWidget {
  const GlassPillButton({
    super.key,
    required this.label,
    this.icon,
    this.onTap,
    this.accent = false,
    this.height = 40,
    this.expand = false,
  });
  final String label;
  final IconData? icon;
  final VoidCallback? onTap;
  final bool accent;
  final double height;
  final bool expand;

  @override
  Widget build(BuildContext context) {
    final fg = accent ? const Color(0xFFFFFFFF) : glassFg(context);
    final row = Row(
      mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        if (icon != null) ...[Icon(icon, size: 18, color: fg), const SizedBox(width: 6)],
        Flexible(
          child: Text(label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: fg, fontSize: 15, fontWeight: FontWeight.w600)),
        ),
      ],
    );
    return Semantics(
      button: true,
      label: label,
      child: Pressable(
        onTap: onTap,
        child: GlassPanel(
          shape: GlassShape.rrect(height / 2),
          height: height,
          tint: accent ? accentOf(context).withValues(alpha: 0.72) : null,
          padding: const EdgeInsets.symmetric(horizontal: 18),
          child: Center(widthFactor: 1, child: row),
        ),
      ),
    );
  }
}

/// 玻璃滑杆：轨道是玻璃胶囊，已选段为淡色光带，拇指是小玻璃圆。
class GlassSlider extends StatefulWidget {
  const GlassSlider({
    super.key,
    required this.value,
    required this.min,
    required this.max,
    required this.onChanged,
    this.step,
    this.onChangeEnd,
  });
  final double value;
  final double min;
  final double max;
  final double? step;
  final ValueChanged<double> onChanged;
  final ValueChanged<double>? onChangeEnd;

  @override
  State<GlassSlider> createState() => _GlassSliderState();
}

class _GlassSliderState extends State<GlassSlider> {
  static const double _h = 30, _thumb = 26;
  double? _lastValue;

  double _valueAt(double dx, double width) {
    final t = ((dx - _thumb / 2) / (width - _thumb)).clamp(0.0, 1.0);
    var v = widget.min + t * (widget.max - widget.min);
    final st = widget.step;
    if (st != null && st > 0) v = (v / st).round() * st;
    return v.clamp(widget.min, widget.max).toDouble();
  }

  void _update(double dx, double width) {
    final v = _valueAt(dx, width);
    if (v != _lastValue) {
      _lastValue = v;
      if (widget.step != null) HapticFeedback.selectionClick();
      widget.onChanged(v);
    }
  }

  @override
  Widget build(BuildContext context) {
    final span = (widget.max - widget.min);
    final t = span <= 0 ? 0.0 : ((widget.value - widget.min) / span).clamp(0.0, 1.0);
    return LayoutBuilder(builder: (context, cons) {
      final w = cons.maxWidth;
      return Semantics(
        slider: true,
        value: widget.value.toStringAsFixed(2),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onHorizontalDragStart: (d) => _update(d.localPosition.dx, w),
          onHorizontalDragUpdate: (d) => _update(d.localPosition.dx, w),
          onHorizontalDragEnd: (_) => widget.onChangeEnd?.call(widget.value),
          onTapDown: (d) => _update(d.localPosition.dx, w),
          onTapUp: (_) => widget.onChangeEnd?.call(widget.value),
          child: SizedBox(
            height: _h + 6,
            child: Stack(alignment: Alignment.centerLeft, children: [
              GlassPanel(
                shape: const GlassShape.rrect(_h / 2),
                height: _h,
                shadow: false,
                child: Padding(
                  padding: const EdgeInsets.all(3),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: FractionallySizedBox(
                      widthFactor: (_thumb / 2 + t * (w - _thumb)) / (w - 6).clamp(1, double.infinity),
                      child: Container(
                        height: _h - 6,
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(_h),
                          gradient: LinearGradient(colors: [
                            accentOf(context).withValues(alpha: 0.35),
                            accent2Of(context).withValues(alpha: 0.55),
                          ]),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              Transform.translate(
                offset: Offset(t * (w - _thumb), 0),
                child: GlassPanel(
                  shape: const GlassShape.circle(),
                  width: _thumb,
                  height: _thumb,
                  emphasis: 0.55,
                  grouped: false,
                  refract: false,
                ),
              ),
            ]),
          ),
        ),
      );
    });
  }
}

/// 玻璃开关。
class GlassSwitch extends StatelessWidget {
  const GlassSwitch({super.key, required this.value, required this.onChanged});
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    const w = 54.0, h = 32.0, k = 26.0;
    return Semantics(
      toggled: value,
      child: Pressable(
        scale: 0.97,
        onTap: () => onChanged(!value),
        child: SizedBox(
          width: w,
          height: h,
          child: Stack(alignment: Alignment.centerLeft, children: [
            GlassPanel(
              shape: const GlassShape.rrect(h / 2),
              width: w,
              height: h,
              shadow: false,
              child: AnimatedOpacity(
                opacity: value ? 1 : 0,
                duration: const Duration(milliseconds: 180),
                child: Container(
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(h),
                    gradient: LinearGradient(colors: [accentOf(context).withValues(alpha: .75), accent2Of(context).withValues(alpha: .75)]),
                  ),
                ),
              ),
            ),
            AnimatedSlide(
              offset: Offset(value ? (w - k - 3) / k : 3 / k, 0),
              duration: const Duration(milliseconds: 200),
              curve: Curves.easeOutBack,
              child: const GlassPanel(
                shape: GlassShape.circle(),
                width: k,
                height: k,
                emphasis: 0.7,
                grouped: false,
                refract: false,
              ),
            ),
          ]),
        ),
      ),
    );
  }
}

/// 玻璃分段控件：外层玻璃胶囊 + 滑动的内层玻璃指示块（transform 动画）。
class GlassSegmented<T> extends StatelessWidget {
  const GlassSegmented({super.key, required this.values, required this.labels, required this.selected, required this.onChanged});
  final List<T> values;
  final List<String> labels;
  final T selected;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) {
    const h = 36.0;
    final idx = values.indexOf(selected).clamp(0, values.length - 1);
    return LayoutBuilder(builder: (context, cons) {
      final segW = (cons.maxWidth - 6) / values.length;
      return GlassPanel(
        shape: const GlassShape.rrect(h / 2),
        height: h,
        padding: const EdgeInsets.all(3),
        child: Stack(children: [
          AnimatedSlide(
            offset: Offset(idx.toDouble(), 0),
            duration: const Duration(milliseconds: 260),
            curve: Curves.easeOutCubic,
            child: GlassPanel(
              shape: const GlassShape.rrect((h - 6) / 2),
              width: segW,
              height: h - 6,
              emphasis: 0.5,
              grouped: false,
              refract: false,
              shadow: false,
            ),
          ),
          Row(children: [
            for (var i = 0; i < values.length; i++)
              Expanded(
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () {
                    HapticFeedback.selectionClick();
                    onChanged(values[i]);
                  },
                  child: Center(
                    child: Text(labels[i],
                        maxLines: 1,
                        softWrap: false,
                        overflow: TextOverflow.fade,
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: i == idx ? FontWeight.w700 : FontWeight.w500,
                          color: glassFg(context, opacity: i == idx ? 1 : 0.7),
                        )),
                  ),
                ),
              ),
          ]),
        ]),
      );
    });
  }
}
