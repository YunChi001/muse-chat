/// 配色主题：从旧版 Web v1.3.0（main 分支 src/themes/themes.ts）移植的 12 套。
///
/// 旧版主题 = CSS 变量 + 玻璃变量 + 照片场景。新版玻璃材质（模糊 / 透光 / 边光）由
/// 玻璃工坊统一管理，这里只移植「颜色」：强调色、气泡色调、面板底色调、文字色，
/// 以及每套主题自带的场景背景（选主题时一并换上，之后可在「背景」里单独改）。
library;

import 'dart:ui' show Color;

import 'package:flutter/widgets.dart';

import 'glass_controller.dart';

@immutable
class MuseTheme {
  const MuseTheme({
    required this.id,
    required this.name,
    required this.en,
    required this.dark,
    required this.accent,
    required this.accent2,
    required this.text,
    required this.meTint,
    this.aiTint,
    this.panelTint,
    required this.background,
    required this.preview,
  });

  final String id;
  final String name;
  final String en;

  /// 主题本身是深色系（决定 [text] 何时生效）。
  final bool dark;

  /// 主强调色（选中态、光标、按钮着色）与副强调色（渐变另一端）。
  final Color accent;
  final Color accent2;

  /// 主题文字色：只在背景明暗与主题一致时使用，否则沿用玻璃默认的深 / 浅字，保证对比度。
  final Color text;

  /// 我方气泡、对方气泡（null = 普通玻璃）与所有玻璃面板的叠加色调（alpha 已含）。
  final Color meTint;
  final Color? aiTint;
  final Color? panelTint;

  /// 主题场景背景（kBuiltinBackgrounds 的 id）。
  final String background;

  /// 预览三色：底 / 对方气泡 / 我方气泡（主题选择卡用）。
  final (Color bg, Color ai, Color me) preview;
}

/// 默认：星瞳原配色（紫 → 粉，日落背景），不在旧版 12 套之内。
const MuseTheme kDefaultTheme = MuseTheme(
  id: 'muse', name: '星瞳', en: 'Muse', dark: false,
  accent: Color(0xFF8E7CFF), accent2: Color(0xFFFF8FB8), text: Color(0xFF1E1A2B),
  meTint: Color(0x388E7CFF), background: 'sunset',
  preview: (Color(0xFFFFE3C9), Color(0xFFFFFFFF), Color(0xFFD9D2FF)),
);

/// 主题选择页列出的全部主题：默认 + 旧版 12 套。
const List<MuseTheme> kAllThemes = [kDefaultTheme, ...kThemes];

/// 旧版 Web v1.3.0 的 12 套主题（顺序同旧版）。
const List<MuseTheme> kThemes = [
  MuseTheme(
    id: 'lavender', name: '薰衣草奶', en: 'Lavender', dark: false,
    accent: Color(0xFF9A91C6), accent2: Color(0xFFC9C1E8), text: Color(0xFF4B4858),
    meTint: Color(0x8CD6D2EC), background: 'lavender',
    preview: (Color(0xFFF3F1F8), Color(0xFFFFFFFF), Color(0xFFE3E1EF)),
  ),
  MuseTheme(
    id: 'clover', name: '鼠尾草', en: 'Clover', dark: false,
    accent: Color(0xFF97B087), accent2: Color(0xFFC9D8B8), text: Color(0xFF3F4239),
    meTint: Color(0x8CCEDEBA), background: 'clover',
    preview: (Color(0xFFFBFCF8), Color(0xFFFFFFFF), Color(0xFFDDE6CF)),
  ),
  MuseTheme(
    id: 'peach', name: '蜜桃粉', en: 'Peach', dark: false,
    accent: Color(0xFFE9A1B3), accent2: Color(0xFFF6C9D3), text: Color(0xFF5A4048),
    meTint: Color(0x8CF6CDD6), background: 'peach',
    preview: (Color(0xFFFDF6F7), Color(0xFFFFFFFF), Color(0xFFF6D9DF)),
  ),
  MuseTheme(
    id: 'night', name: '夜色', en: 'Night', dark: true,
    accent: Color(0xFFD9D9D9), accent2: Color(0xFF8F8F8F), text: Color(0xFFEDEDED),
    meTint: Color(0x664E4E52), aiTint: Color(0x403A3A3E), background: 'night',
    preview: (Color(0xFF121212), Color(0xFF262626), Color(0xFF2E2E2E)),
  ),
  MuseTheme(
    id: 'satin', name: '银缎', en: 'Satin', dark: false,
    accent: Color(0xFF6D6D75), accent2: Color(0xFFB9B9C0), text: Color(0xFF2F2F33),
    meTint: Color(0x7AFAFAFC), background: 'satin',
    preview: (Color(0xFFE8E8EB), Color(0xFFFFFFFF), Color(0xFFF4F4F6)),
  ),
  MuseTheme(
    id: 'scrapbook', name: '手账拼贴', en: 'Scrapbook', dark: false,
    accent: Color(0xFFEC8FAE), accent2: Color(0xFFBFE0B8), text: Color(0xFF5B4650),
    meTint: Color(0x94FFF6F9), aiTint: Color(0x8CD4ECCE), background: 'scrapbook',
    preview: (Color(0xFFFBE9EE), Color(0xFFE3F1E0), Color(0xFFFFF6F8)),
  ),
  MuseTheme(
    id: 'vampire', name: '血色报纸', en: 'Vampire', dark: true,
    accent: Color(0xFFE0606E), accent2: Color(0xFF8A2B35), text: Color(0xFFF4E4E4),
    meTint: Color(0x7A341A1E), aiTint: Color(0x6B781824), panelTint: Color(0x332C1014), background: 'vampire',
    preview: (Color(0xFF1A0D0F), Color(0xFF5A1D24), Color(0xFF2A1A1C)),
  ),
  MuseTheme(
    id: 'mint', name: '薄荷', en: 'Mint', dark: false,
    accent: Color(0xFF5FC3A1), accent2: Color(0xFFAEE5D2), text: Color(0xFF324A43),
    meTint: Color(0x8CBEE8D6), background: 'mint',
    preview: (Color(0xFFEEF8F4), Color(0xFFFFFFFF), Color(0xFFCFEEE2)),
  ),
  MuseTheme(
    id: 'ocean', name: '深海', en: 'Ocean', dark: true,
    accent: Color(0xFF4FD1E8), accent2: Color(0xFF7C9CFF), text: Color(0xFFE2F4FF),
    meTint: Color(0x6B288CB4), aiTint: Color(0x1FA0DCFF), panelTint: Color(0x2E144664), background: 'ocean',
    preview: (Color(0xFF0B2A40), Color(0xFF13405C), Color(0xFF1F6F8F)),
  ),
  MuseTheme(
    id: 'pixel', name: '像素复古', en: 'Pixel', dark: true,
    accent: Color(0xFFF4D35E), accent2: Color(0xFFEE964B), text: Color(0xFFFEF6E4),
    meTint: Color(0x73F4D35E), aiTint: Color(0x40FEF6E4), panelTint: Color(0x593A3058), background: 't-pixel',
    preview: (Color(0xFF2B2340), Color(0xFFFEF6E4), Color(0xFFF4D35E)),
  ),
  MuseTheme(
    id: 'paper', name: '纸笺', en: 'Paper', dark: false,
    accent: Color(0xFFC4733F), accent2: Color(0xFF8A9A5B), text: Color(0xFF4B3F30),
    meTint: Color(0x9EE9D8B8), aiTint: Color(0x94FFFAF0), panelTint: Color(0x26FFFCF5), background: 't-paper',
    preview: (Color(0xFFF4ECDC), Color(0xFFFFFAF0), Color(0xFFE9D8B8)),
  ),
  MuseTheme(
    id: 'classic', name: '经典绿', en: 'Classic', dark: false,
    accent: Color(0xFF07C160), accent2: Color(0xFF95EC69), text: Color(0xFF191919),
    meTint: Color(0xC795EC69), aiTint: Color(0xB8FFFFFF), background: 't-classic',
    preview: (Color(0xFFEDEDED), Color(0xFFFFFFFF), Color(0xFF95EC69)),
  ),
];

MuseTheme themeById(String? id) => kAllThemes.firstWhere((t) => t.id == id, orElse: () => kDefaultTheme);

/// 当前主题（随 [GlassScope] 通知重建）。
MuseTheme museTheme(BuildContext context) => GlassScope.of(context).theme;

/// 当前强调色 / 副强调色。
Color accentOf(BuildContext context) => GlassScope.of(context).theme.accent;
Color accent2Of(BuildContext context) => GlassScope.of(context).theme.accent2;
