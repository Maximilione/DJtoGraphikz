precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uBeatClock;
uniform float uBassHit;
uniform float uHighHit;
uniform sampler2D uSpectrum;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;

varying vec2 vUv;

uniform float lines;
uniform float peaks;
uniform float flow;

// Unknown Pleasures as a linescape: slices of one continuous terrain drawn
// near-to-far with running-max hidden-line removal, in perspective, so the
// ridges converge on a horizon instead of stacking flat. A gaussian window on
// world X keeps the sides dead flat — that is the sleeve's signature. The
// field scrolls toward the camera locked to the beat clock, and each kick
// raises a ridge band that then travels in with the terrain.

#define FOCAL 2.144          // 50° vertical fov
#define EYE_Y 0.28
#define HORIZON 0.55

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

const mat2 ROT = mat2(0.80, 0.60, -0.60, 0.80);

// Value noise split in two, so the slice loop can keep the four corner hashes
// of a lattice cell: under one pixel, neighbouring slices mostly fall in the
// same cell, and the hashes were most of what a slice cost.
vec4 corners(vec2 i) {
  return vec4(hash21(i), hash21(i + vec2(1.0, 0.0)), hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)));
}

float cellNoise(vec4 c, vec2 f) {
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y) - 0.5;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  float aspect = uResolution.x / uResolution.y;
  vec2 p = vec2((uv.x - 0.5) * 2.0 * aspect, (uv.y - 0.5) * 2.0);

  float slices = max(12.0, floor(lines));
  float amp = peaks * (0.085 + 0.135 * uEnergy + 0.06 * uMid);

  // the field runs toward the camera at a fixed 0.35 world units per beat. It was
  // uBeatClock * flow: with flow mapped to energy the whole field jumped, more
  // the longer the set ran. `flow` now only sets how strong the kick bands are.
  float off = uBeatClock * 0.35 + uTime * 0.02;
  // one band per beat: the field travels exactly bandLen in that time
  float bandLen = 0.35;

  // The live spectrum, sampled once per pixel: its column depends only on
  // screen x, which the slice loop never changes. Three taps because the raw
  // 512 bins are noisier than the sleeve's pen.
  float su = clamp(p.x / (aspect * 1.15) + 0.5, 0.0, 1.0);
  float spec = texture2D(uSpectrum, vec2(su - 0.024, 0.5)).r * 0.12
             + texture2D(uSpectrum, vec2(su - 0.011, 0.5)).r * 0.23
             + texture2D(uSpectrum, vec2(su, 0.5)).r * 0.30
             + texture2D(uSpectrum, vec2(su + 0.011, 0.5)).r * 0.23
             + texture2D(uSpectrum, vec2(su + 0.024, 0.5)).r * 0.12;
  float specRidge = spec * 1.15;

  float eye = EYE_Y + 0.05 * uBeat + 0.04 * sin(uTime * 0.23);
  // step in 1/z, not z: a flat plane then projects to evenly spaced screen
  // lines, so the far slices never pile into a solid bar at the horizon
  float q0 = 1.0 / 0.40, qN = 1.0 / 7.0;
  float dq = (q0 - qN) / slices;

  float lh = -1e5;
  vec3 acc = vec3(0.0);

  // slice-invariant terms, hoisted out of the (up to 72-iteration) loop.
  // The gaussians are written as x*x: pow(x, 2.0) with a negative x is
  // undefined in GLSL ES and only worked where the driver expanded it.
  // sleeve window: dead-flat plane at the sides, activity in the middle
  float wx = p.x / (aspect * 0.52);
  float ampWin = amp * exp(-wx * wx);
  float bandK = 0.30 + 1.10 * uBass + 0.70 * uBassHit;
  float nowK = smoothstep(0.02, 0.22, uEnergy);
  float invBand = 1.0 / bandLen;
  float lw = 0.0024 + 0.0012 * uHigh + 0.0016 * uHighHit + 0.0012 * uBassHit;
  float glowInv = 1.0 / (0.008 + 0.024 * uBeat);
  float glowAmp = 0.09 + 0.18 * uEnergy;
  float invSl = 1.0 / slices;
  // ceiling on any ridge under this pixel (body <= 0.57, spikes <= 1.66, the
  // spectrum, times the band boost): a slice whose highest possible line is
  // already hidden by a nearer one, or far below the pixel, is skipped before
  // its terrain is read. Exact for hidden lines. This is most of the frame: sky
  // and the flat sides.
  float hMax = (0.57 + 1.66 + specRidge) * ampWin * (0.70 + bandK);
  hMax /= 1.0 + hMax * 2.4;                    // the soft ceiling below is monotone
  // past `reach` from a line nothing is left of it: ink and core end at 2.8 lw
  // (under 0.02), the glow is down to e^-10 (measured: 1/255 at most)
  float reach = 10.0 / glowInv;
  // (not capped: at 0.25 it cut the glow under a line while the beat was over 0.71, reach wider than the cap)
  float lowCut = reach;
  float kMax = (hMax - eye) * FOCAL;
  float dC = HORIZON - p.y;
  // dMax is linear in the slice index: on the flat sides (kMax < 0) the near
  // slices are all too far below the pixel, so the walk starts past them
  float fStart = 0.0;
  if (kMax < 0.0) fStart = max(0.0, floor((q0 + (lowCut + dC) / kMax) / dq) - 1.0);
  vec2 cellA = vec2(1e9), cellB = vec2(1e9), cellC = vec2(1e9);
  vec4 hashA = vec4(0.0), hashB = vec4(0.0), hashC = vec4(0.0);

  for (int i = 0; i < 96; i++) {
    float fi = fStart + float(i);
    if (fi >= slices) break;

    float q = q0 - fi * dq;                    // inverse depth of this slice
    float dMax = kMax * q + dC;
    if (dMax < -lowCut) {
      if (kMax >= 0.0) break;                  // and every farther slice is lower still
      continue;
    }
    if (dMax <= lh) continue;
    float z = 1.0 / q;
    float xw = p.x / (FOCAL * q);              // world X under this pixel
    float zw = z + off;

    // kick band: ridges born on a beat, riding in with the field
    float ph = fract(zw * invBand);
    float bt = min(ph, 1.0 - ph) * 5.0;
    float band = exp(-bt * bt) * min(1.0, flow * 2.857);   // flow 0.35 = full bands

    // the front slices are "now": the live spectrum rides on them and melts
    // into the procedural landscape further back. Centred a few slices in,
    // because slice 0 projects to the very bottom edge of the frame.
    float nt = (fi - 7.0) * (1.0 / 6.5);
    float now = exp(-nt * nt) * nowK;
    float gain = ampWin * (0.70 + band * bandK);

    // one noise walk, two readings: the low octaves are the rolling body, the
    // high ones sharpened into the sleeve's spikes
    vec2 pn = vec2(xw * 2.6, zw * 1.5);
    vec2 ci = floor(pn);
    if (ci != cellA) { cellA = ci; hashA = corners(ci); }
    float o1 = cellNoise(hashA, fract(pn));
    pn = ROT * pn * 2.03;
    ci = floor(pn);
    if (ci != cellB) { cellB = ci; hashB = corners(ci); }
    float o2 = cellNoise(hashB, fract(pn));
    // the third octave is the one that changes cell most often. Before paying
    // for it: with o3 at its ceiling (0.5), can this line reach the pixel or
    // rise above the nearer ones? Same test as dMax, two octaves tighter.
    float sU = max(0.0, 0.55 * o2 + 0.345) * 3.2;
    float hU = ((0.56 * o1 + 0.28 * o2 + 0.07) * 1.15 + sU * sU * 0.42 + specRidge * now) * gain;
    hU /= 1.0 + max(hU, 0.0) * 2.4;
    float dU = (hU - eye) * FOCAL * q + dC;
    if (dU < -lowCut || dU <= lh) continue;
    pn = ROT * pn * 2.01;
    ci = floor(pn);
    if (ci != cellC) { cellC = ci; hashC = corners(ci); }
    float o3 = cellNoise(hashC, fract(pn));
    float body = 0.56 * o1 + 0.28 * o2 + 0.14 * o3;
    float sharp = max(0.0, 0.55 * o2 + 0.45 * o3 + 0.12) * 3.2;
    float h = (body * 1.15 + sharp * sharp * 0.42 + specRidge * now) * gain;

    // soft ceiling: a loud kick band used to throw the near ridges out of the
    // top of the frame. Monotone, so hMax and hU above take the same ceiling.
    h /= 1.0 + max(h, 0.0) * 2.4;

    float py = (h - eye) * FOCAL * q + HORIZON;
    float d = py - p.y;

    if (d > lh) {
      lh = d;
      float ad = abs(d);
      if (ad >= reach) {
        // a line this far above the pixel hides every farther one that could
        // still reach it, and the ones it does not hide are farther up still
        if (d > 0.0) break;
        continue;
      }
      float depth = fi * invSl;
      float ink = 1.0 - smoothstep(lw, lw * 2.8, ad);
      float glow = exp(-ad * glowInv) * glowAmp * (1.0 - depth);

      vec3 tint = mix(uColor1, uColor2, depth * depth);
      // the crest of each line burns hotter than its flanks: white-ish core
      float hot = (1.0 - smoothstep(0.0, lw * 1.1, ad)) * (0.25 + 0.7 * uBassHit);
      acc += (tint * (ink + glow) + mix(tint, vec3(1.0), 0.6) * hot) * exp(-2.4 * depth);
    }
  }

  // atmosphere: a haze band on the horizon that swells with the kick, and
  // a faint fog that lifts the far side of the field off the black
  float hz = (uv.y - HORIZON) / 0.12;
  float hwin = exp(-(p.x * p.x) / (aspect * aspect * 0.81));
  vec3 bg = uColor3 * 0.030 * smoothstep(1.35, 0.2, length((uv - 0.5) * vec2(1.5, 1.0)));
  bg += mix(uColor1, uColor2, 0.5) * exp(-hz * hz) * hwin * (0.035 + 0.10 * uBass + 0.35 * uBassHit);
  bg += uColor3 * 0.05 * smoothstep(0.0, HORIZON, uv.y) * smoothstep(1.0, HORIZON, uv.y + 0.4);
  // 0.65 instead of sqrt: lines as bright, the dim glow between ridges stays black
  vec3 col = bg + pow(clamp(acc, 0.0, 1.0), vec3(0.65)) * (0.85 + 0.4 * uBeat + 0.35 * uBassHit);
  col += (hash21(uv * 971.0 + uTime) - 0.5) * 0.012;

  gl_FragColor = vec4(clamp(max(col, 0.0), 0.0, 0.95), 1.0);
}
