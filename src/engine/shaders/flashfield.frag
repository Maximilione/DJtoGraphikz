precision highp float;

// Flash limiter, two passes in one shader (see flashLimit.ts):
// uReduce: the 256x144 measure to 32x18 cells, sqrt of the light of each
// else: the field, r = light allowed in the cell, g = light it has
uniform sampler2D tDiffuse;
uniform sampler2D tPrev;
uniform bool uReduce;
uniform bool uClosed;
uniform bool uHolding;
uniform float uDt;      // seconds
varying vec2 vUv;

void main() {
  if (uReduce) {
    vec2 cell = floor(gl_FragCoord.xy) * 8.0;
    float sum = 0.0;
    for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) {
      vec3 c = pow(texture2D(tDiffuse, (cell + vec2(float(x), float(y)) + 0.5) / vec2(256.0, 144.0)).rgb, vec3(2.2));
      // saturated red weighs more than its luminance
      float red = c.r >= 0.8 * (c.r + c.g + c.b) ? 0.6 * c.r : 0.0;
      sum += max(dot(c, vec3(0.2126, 0.7152, 0.0722)), red);
    }
    gl_FragColor = vec4(sqrt(sum / 64.0), 0.0, 0.0, 1.0);
    return;
  }
  float s = texture2D(tDiffuse, vUv).r;
  s *= s;
  float r = s;
  // same rule as FlashGate.allow() in flashLimit.ts
  vec2 prev = texture2D(tPrev, vUv).rg;
  if (uClosed || (uHolding && prev.r < prev.g)) r = min(s, max(0.05, prev.r + 0.15 * uDt));
  gl_FragColor = vec4(r, s, 0.0, 1.0);
}
