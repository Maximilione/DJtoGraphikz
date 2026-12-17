// HAP deck blit (see hap.ts): what a plain passthrough can't show.
// uMode 0: the texture as is (Hap1, Hap5, Hap7, HapH)
//       1: scaled YCoCg in DXT5 (HapY) -> RGB
//       2: alpha only (HapA, BC4 repacked as DXT5 alpha) -> grey matte
//       3: YCoCg + separate alpha plane (HapM)
precision highp float;
uniform sampler2D tDiffuse;
uniform sampler2D tAlpha;
uniform int uMode;
varying vec2 vUv;

// HapVideoDRAFT.md / ScaledCoCgYToRGBA: Co in .r, Cg in .g (offset by
// 128/255), scale in .b, Y in .a.
vec3 scaledYCoCg(vec4 c) {
  float scale = c.b * (255.0 / 8.0) + 1.0;
  float co = (c.r - 0.50196078431373) / scale;
  float cg = (c.g - 0.50196078431373) / scale;
  float y = c.a;
  return vec3(y + co - cg, y + cg, y - co - cg);
}

void main() {
  vec4 t = texture2D(tDiffuse, vUv);
  if (uMode == 1) gl_FragColor = vec4(scaledYCoCg(t), 1.0);
  else if (uMode == 2) gl_FragColor = vec4(t.aaa, 1.0);
  else if (uMode == 3) gl_FragColor = vec4(scaledYCoCg(t), texture2D(tAlpha, vUv).a);
  else gl_FragColor = t;
}
