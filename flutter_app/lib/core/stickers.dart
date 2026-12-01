/// 内置表情：团子（emoji 组合）+ 颜文字。用户导入的图片表情存数据库（stickers 表）。
library;

class StickerDef {
  const StickerDef(this.name, this.glyph, this.tags);
  final String name;
  final String glyph;
  final List<String> tags;
}

const List<StickerDef> kBuiltinStickers = [
  StickerDef('开心', '😆', ['开心', '高兴', '哈哈']),
  StickerDef('害羞', '☺️', ['害羞', '脸红']),
  StickerDef('哭哭', '😭', ['哭', '难过', '委屈']),
  StickerDef('生气', '😤', ['生气', '哼']),
  StickerDef('爱你', '🥰', ['爱你', '喜欢', '亲亲']),
  StickerDef('晚安', '😴', ['晚安', '困', '睡觉']),
  StickerDef('疑惑', '🤔', ['疑惑', '问号']),
  StickerDef('震惊', '😳', ['震惊', '吓']),
  StickerDef('摸摸', '🫶', ['摸摸', '安慰', '抱抱']),
  StickerDef('贴贴', '🤗', ['贴贴', '蹭蹭']),
  StickerDef('冲鸭', '💪', ['冲', '加油']),
  StickerDef('吃瓜', '🍉', ['吃瓜', '围观']),
  StickerDef('眨眼', '😉', ['眨眼', '嘿嘿']),
  StickerDef('哼唧', '😒', ['傲娇', '不理你']),
];

const List<String> kKaomoji = [
  '(｡･ω･｡)', '(｡•̀ᴗ-)✧', '(´；ω；`)', '٩(ˊᗜˋ*)و', '(๑•̀ㅂ•́)و✧', '(´・ω・`)', '(ﾉ´ヮ`)ﾉ*: ･ﾟ', '(＞﹏＜)',
  '(￣▽￣)~*', 'ヾ(≧▽≦*)o', '(⁄ ⁄•⁄ω⁄•⁄ ⁄)', '(｡ŏ_ŏ)', '(≖ᴗ≖๑)', '( ˘ω˘ )', '(っ´Ι`)っ', '(*/ω＼*)',
];

StickerDef? stickerByName(String name) {
  final n = name.trim();
  for (final s in kBuiltinStickers) {
    if (s.name == n || s.tags.contains(n)) return s;
  }
  for (final s in kBuiltinStickers) {
    if (s.tags.any((t) => n.contains(t))) return s;
  }
  return null;
}
