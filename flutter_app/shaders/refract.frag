// 边缘折射（GLASS_SPEC §5）：只弯折贴边 6–22px 的窄带，位移 0–30px。
// 位移按元素真实尺寸与圆角（RRect SDF）或圆形 SDF 计算，像素对齐，不会出现「融化带」。
// 只作用于玻璃层的 backdrop；边线 / 边光 / 内容都不经过这个滤镜。
#version 460 core
#include <flutter/runtime_effect.glsl>

uniform vec2 u_size;      // 引擎填：输入纹理尺寸
uniform vec4 u_rect;      // 元素在纹理里的矩形（物理像素）x, y, w, h
uniform float u_radius;   // 圆角（物理像素）
uniform float u_circle;   // 1 = 圆形 SDF
uniform float u_band;     // 折射带宽（物理像素）
uniform float u_amount;   // 最大位移（物理像素）
uniform vec2 u_screen;    // 屏幕尺寸（物理像素）
uniform sampler2D u_tex;

out vec4 frag_color;

float sdRoundRect(vec2 p, vec2 halfSize, float r) {
  vec2 q = abs(p) - halfSize + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float sdf(vec2 p, vec2 halfSize) {
  if (u_circle > 0.5) {
    return length(p) - min(halfSize.x, halfSize.y);
  }
  return sdRoundRect(p, halfSize, min(u_radius, min(halfSize.x, halfSize.y)));
}

void main() {
  vec2 frag = FlutterFragCoord().xy;
  // 输入纹理可能是整屏，也可能只是元素附近（裁剪到元素、或再外扩一圈）：
  //   整屏 → 用元素的屏幕坐标；否则认为纹理以元素为中心。
  bool fullscreen = abs(u_size.x - u_screen.x) < 4.0 && abs(u_size.y - u_screen.y) < 4.0;
  vec2 origin = fullscreen ? u_rect.xy : (u_size - u_rect.zw) * 0.5;
  vec2 halfSize = u_rect.zw * 0.5;
  vec2 p = frag - origin - halfSize;

  float d = -sdf(p, halfSize); // 内部为正：离边多远
  vec2 uv = frag;
  if (d > 0.0 && d < u_band && u_amount > 0.0) {
    // 数值梯度 → 外法线
    float e = 0.75;
    vec2 g = vec2(sdf(p + vec2(e, 0.0), halfSize) - sdf(p - vec2(e, 0.0), halfSize),
                  sdf(p + vec2(0.0, e), halfSize) - sdf(p - vec2(0.0, e), halfSize));
    float gl = length(g);
    if (gl > 1e-4) {
      vec2 n = g / gl;
      float k = 1.0 - d / u_band;
      // 越贴边位移越大（平滑二次），从内侧取样 → 边缘像透镜一样把背景「拉弯」
      uv = frag - n * u_amount * k * k;
    }
  }
  vec2 st = uv / u_size;
#ifdef IMPELLER_TARGET_OPENGLES
  st.y = 1.0 - st.y;
#endif
  frag_color = texture(u_tex, clamp(st, vec2(0.0), vec2(1.0)));
}
