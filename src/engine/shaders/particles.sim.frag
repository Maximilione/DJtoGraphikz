// particles, the table: everything a particle is on this frame, two texels each.
// Column = particle (0..39), rows 0-1 = layer 0, rows 2-3 = layer 1; the even row
// holds the position, the odd one colour and weight. All zeros = not drawn.
// One texel per screen column (cols: -1), of which the first 40 are used.
precision highp float;

uniform float uTime;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uBassTime;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uFrameSize;
uniform float count;
uniform float spread;

#define PI 3.14159265359

// sin-free (same form as reaction.sim.frag)
float hash1(float n) {
  n = fract(n * 0.1031);
  n *= n + 33.33;
  n *= n + n;
  return fract(n);
}

void main() {
  int row = int(gl_FragCoord.y), i = int(gl_FragCoord.x), layer = row / 2;
  gl_FragColor = vec4(0.0);
  if (i >= 40 || float(i) >= count) return;
  float t = uTime;
  float fl = float(layer);
  float speed = 1.0 + fl * 0.5;
  float fi = float(i) + fl * 40.0;
  float seed = fi * 0.1 + fl * 100.0;

  // Particle position — spiral outward from center
  // bass through the gated clock, never as a multiplier of t: at minute
  // thirty, t * uBass makes every particle teleport on each bass change
  float life = fract(hash1(seed + 2.0) * 0.8 + t * hash1(seed + 3.0) * 0.3);
  float radius = life * (spread + uEnergy * 0.4);
  // Add explosion on beat
  radius += uBeat * hash1(seed + 4.0) * 0.5;

  // Fade with distance from center
  float fade = 1.0 - smoothstep(0.3, 0.9, radius);
  // fade in at birth and out before fract() wraps: no popping
  fade *= smoothstep(0.0, 0.06, life) * (1.0 - smoothstep(0.8, 1.0, life));
  if (fade <= 0.0) return;

  if (row - layer * 2 == 0) {
    // a LED strip is six times wider than tall: stretch the particle field
    // sideways. uFrameSize is the picture, uResolution here is this table's size
    float stretch = max(1.0, uFrameSize.x / uFrameSize.y * 0.56);
    float angle = hash1(seed) * PI * 2.0 + (t * speed + uBassTime * 2.0) * (0.5 + hash1(seed + 1.0));
    vec2 pos = vec2(cos(angle) * stretch, sin(angle)) * radius;
    // the buffer is half-float: a coarse 1/512 grid plus the rest, or the sparks jitter
    vec2 hi = floor(pos * 512.0 + 0.5) / 512.0;
    gl_FragColor = vec4(hi, pos - hi);
    return;
  }

  // Color based on layer and position
  float h7 = hash1(seed + 7.0);
  vec3 pColor;
  if (layer == 0) pColor = mix(uColor1, uColor3, step(0.6, h7));
  else pColor = mix(uColor2, uColor3, step(0.7, h7));

  // Twinkle
  float twinkle = sin(t * 3.0 + fi * 2.0 + uHigh * 5.0) * 0.5 + 0.5;
  float layerMul = 0.3 * (1.0 + uBeat * 0.8) * (layer == 0 ? 1.0 : 0.6);
  gl_FragColor = vec4(pColor, (0.5 + twinkle * 0.5) * (0.35 + 0.65 * fade) * fade * layerMul);
}
