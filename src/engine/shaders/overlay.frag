precision highp float;
uniform sampler2D tDiffuse;
uniform sampler2D tOverlay;  // premultiplied: a filtered edge must not mix in the black of the transparent texels
uniform float uOpacity;
uniform vec2 uOverlayScale;
uniform vec2 uOverlayOffset;
uniform int uBlend;        // 0 mix, 1 add, 2 screen: in the last two the black of the media is nothing
uniform float uDisplace;   // >0: use overlay luminance as a displacement map
varying vec2 vUv;

// The overlay's own colour. Sampled for every pixel, never inside a branch:
// with mipmaps the derivatives there are undefined and the border shows a line
vec4 straight(vec2 uv) {
  vec4 c = texture2D(tOverlay, uv);
  return vec4(c.rgb / max(c.a, 0.001), c.a);
}

void main() {
  // Map UV to overlay space with scale and offset
  // (VideoTexture/CanvasTexture both upload with flipY=true — no extra flip here)
  vec2 overlayUv = (vUv - 0.5 - uOverlayOffset) / uOverlayScale + 0.5;

  bool inside = overlayUv.x >= 0.0 && overlayUv.x <= 1.0 && overlayUv.y >= 0.0 && overlayUv.y <= 1.0;

  if (uDisplace > 0.0) {
    // Displacement mode: the overlay warps the image underneath instead of covering it
    vec4 ov = straight(overlayUv);
    float luma = dot(ov.rgb, vec3(0.2126, 0.7152, 0.0722)) - 0.5;
    // Local gradient gives a direction, luminance gives the magnitude
    float dx = dot(straight(overlayUv + vec2(0.004, 0.0)).rgb, vec3(0.333)) -
               dot(straight(overlayUv - vec2(0.004, 0.0)).rgb, vec3(0.333));
    float dy = dot(straight(overlayUv + vec2(0.0, 0.004)).rgb, vec3(0.333)) -
               dot(straight(overlayUv - vec2(0.0, 0.004)).rgb, vec3(0.333));
    vec2 offset = inside ? (vec2(dx, dy) + luma * 0.2) * uDisplace * ov.a * uOpacity : vec2(0.0);
    gl_FragColor = texture2D(tDiffuse, clamp(vUv + offset, 0.0, 1.0));
    return;
  }

  vec4 base = texture2D(tDiffuse, vUv);
  vec4 overlay = texture2D(tOverlay, overlayUv);
  if (inside) {
    if (uBlend == 1) base.rgb += overlay.rgb * uOpacity;
    else if (uBlend == 2) base.rgb = 1.0 - (1.0 - base.rgb) * (1.0 - overlay.rgb * uOpacity);
    else base.rgb = base.rgb * (1.0 - overlay.a * uOpacity) + overlay.rgb * uOpacity;
  }
  gl_FragColor = base;
}
