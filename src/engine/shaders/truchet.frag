precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uBeatClock;
uniform float uBassHit;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;

varying vec2 vUv;

uniform float tiles;
uniform float thickness;
uniform float flip;

// Truchet tiles: each cell holds one of two quarter-arc pairs, and the choice
// flips on the beat. Continuous curves fall out of a per-cell coin toss, which
// is the whole trick — nothing here draws a path, the paths emerge.
// Two layers (a big dim one far away, the main one near) drift at different
// speeds for parallax. Each stroke has a white-hot core inside a coloured
// halo and a light that runs along the arcs; every kick sends a ring of
// brightness out from the centre and swells the strokes.

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// One layer of tiles. n = tiles per unit, seed decorrelates the layers.
vec3 tlayer(vec2 p, float n, float gen, float seed, float wk) {
  vec2 g = p * n;
  vec2 cell = floor(g);
  vec2 f = fract(g) - 0.5;

  // the coin toss walks one generation per beat: the whole field re-routes
  float pick = hash(cell + gen * 7.31 + seed);
  if (pick < 0.5) f.x = -f.x;

  // two quarter arcs centred on opposite corners
  vec2 a = f - 0.5;
  vec2 b = f + 0.5;
  float da = abs(length(a) - 0.5);
  float db = abs(length(b) - 0.5);
  float d = min(da, db);
  vec2 v = da < db ? a : b;
  float ang = atan(v.y, v.x + 0.0001);

  float w = wk * thickness * (0.055 + 0.05 * uBass + 0.04 * uBassHit);
  float aa = 1.6 / (uResolution.y / n);
  float line = 1.0 - smoothstep(w, w + aa, d);
  float core = 1.0 - smoothstep(w * 0.30, w * 0.30 + aa, d);
  float glow = exp(-max(0.0, d - w) * 22.0 / wk);

  // a pulse of light running along the paths: one wave per quarter arc, so the
  // value matches at every tile border (arc ends sit on multiples of pi/2);
  // checkerboard parity alone orients every arc consistently (the mirror flips
  // handedness together with ang), so pulses run continuously along the paths
  float sgn = mod(cell.x + cell.y, 2.0) < 0.5 ? 1.0 : -1.0;
  float run = 0.5 + 0.5 * sin(sgn * ang * 4.0 - uTime * 2.5 - uBeatClock * 3.14159);

  // colour by a slow wave across the field, with a plateau on each palette
  // colour: a per-block blend of colour 1 and 2 averaged complementary pairs
  // to grey and cut the strokes along square block borders
  float hue = fract(p.x * 0.42 + sin(p.y * 1.6 + uTime * 0.11) * 0.22 + gen * 0.21 + seed * 0.03) * 3.0;
  float hf = smoothstep(0.3, 0.7, fract(hue));
  vec3 tint = hue < 1.0 ? mix(uColor1, uColor2, hf) : hue < 2.0 ? mix(uColor2, uColor3, hf) : mix(uColor3, uColor1, hf);

  // the stroke body stays under 1 so it keeps its hue through the shoulder in
  // main(): summed to ~3 on a kick, every stroke came out the same white
  vec3 c = tint * (line * (0.50 + 0.45 * run) * (0.85 + 0.25 * uBeat)
                   + glow * glow * (0.16 + 0.22 * uEnergy + 0.30 * uBassHit));   // squared: gaps stay dark
  c += mix(tint, vec3(1.0), 0.7) * core * (0.25 + 0.25 * uBeat + 0.35 * uBassHit) * (0.4 + 0.6 * run);
  return c;
}

void main() {
  vec2 uvp = gl_FragCoord.xy / uResolution;
  float aspect = uResolution.x / uResolution.y;
  vec2 p0 = vec2((uvp.x - 0.5) * aspect, uvp.y - 0.5);
  float r = length(p0);

  // the kick punches the whole field in
  vec2 pk = p0 * (1.0 - 0.05 * uBassHit);

  float n = max(2.0, floor(tiles));
  // wrapped like strobegrid's seed: after hours gen*7.31 reaches ~1e5 and the
  // hash loses its low bits; the wrap is just one more generation change
  float gen = mod(floor(uBeatClock * flip), 256.0);

  // far layer: half the density, thicker, slower, dim
  vec2 pf = pk + vec2(uTime * 0.012, uTime * 0.007) + 3.7;
  vec3 cFar = tlayer(pf, max(1.0, n * 0.5), gen, 17.0, 1.7) * 0.32;

  // near layer: slow drift so the pattern is never a still image
  vec2 pn = pk + vec2(uTime * 0.03, uTime * 0.017);
  vec3 cNear = tlayer(pn, n, gen, 0.0, 1.0);

  // ring of light leaving the centre on each kick
  float rd = (r - fract(uBeatClock)) / 0.09;
  float ring = exp(-rd * rd) * uBassHit;
  cNear *= 1.0 + ring * 1.4;

  // depth: the far weave sits under a dim colour haze that the kick lights
  vec3 haze = mix(uColor3, uColor1, 0.4) * (0.05 + 0.10 * uBassHit + 0.04 * uEnergy)
            * smoothstep(1.0, 0.0, r);
  // the near weave covers the far one instead of adding to it: two hues summed
  // where they cross is what bleached the strokes
  cFar *= 1.0 - clamp(max(cNear.r, max(cNear.g, cNear.b)) * 1.5, 0.0, 1.0);
  vec3 c = cFar + cNear + haze + uColor3 * 0.02;
  // on outputs wider than 16:9 the vignette stretches with the screen: the sides stay lit
  c *= smoothstep(1.25, 0.25, r / max(1.0, aspect / 1.7778));

  // soft shoulder: the strokes peak near 0.9, clean for the bloom
  c = 1.0 - exp(-max(c, 0.0) * 1.6);
  // IGN dither: the haze and vignette gradients band on an 8-bit target
  c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}
