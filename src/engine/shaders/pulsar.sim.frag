precision highp float;

uniform float uTime;
uniform float uEnergy;
uniform float uMid;
uniform float uBass;
uniform float uBassHit;
uniform float uBeat;
uniform float uBeatClock;
uniform sampler2D uSpectrum;
uniform vec2 uResolution;   // this buffer: one texel per screen column x slice
uniform vec2 uFrameSize;    // the frame pulsar.frag draws

uniform float lines;
uniform float peaks;
uniform float flow;

// Pulsar's terrain, one ridge line per texel: x is the screen column, y the
// slice. A ridge's height under a pixel depends on the column and the slice
// only, never on the pixel's row, so the noise is paid once per column and
// slice here instead of once per pixel down the whole column (2160 times at
// 4K). pulsar.frag reads back where each line lands on screen.
// Every constant and formula below must match pulsar.frag.

#define FOCAL 2.144          // 50° vertical fov
#define EYE_Y 0.28
#define HORIZON 0.55

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

const mat2 ROT = mat2(0.80, 0.60, -0.60, 0.80);

float noise(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y) - 0.5;
}

void main() {
  float fi = floor(gl_FragCoord.y);
  float slices = clamp(floor(lines), 12.0, 96.0);
  if (fi >= slices) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  float aspect = uFrameSize.x / uFrameSize.y;
  float px = (gl_FragCoord.x / uFrameSize.x - 0.5) * 2.0 * aspect;

  float amp = peaks * (0.085 + 0.135 * uEnergy + 0.06 * uMid);
  // the field runs toward the camera at a fixed 0.35 world units per beat,
  // one kick band per beat
  float off = uBeatClock * 0.35 + uTime * 0.02;
  float invBand = 1.0 / 0.35;

  // the live spectrum under this column, five taps: the raw 512 bins
  // are noisier than the sleeve's pen
  float su = clamp(px / (aspect * 1.15) + 0.5, 0.0, 1.0);
  float spec = texture2D(uSpectrum, vec2(su - 0.024, 0.5)).r * 0.12
             + texture2D(uSpectrum, vec2(su - 0.011, 0.5)).r * 0.23
             + texture2D(uSpectrum, vec2(su, 0.5)).r * 0.30
             + texture2D(uSpectrum, vec2(su + 0.011, 0.5)).r * 0.23
             + texture2D(uSpectrum, vec2(su + 0.024, 0.5)).r * 0.12;
  float specRidge = spec * 1.15;

  float eye = EYE_Y + 0.05 * uBeat + 0.04 * sin(uTime * 0.23);
  // step in 1/z, not z: a flat plane then projects to evenly spaced screen lines
  float q0 = 1.0 / 0.40, qN = 1.0 / 7.0;
  float q = q0 - fi * (q0 - qN) / slices;     // inverse depth of this slice
  float z = 1.0 / q;
  float xw = px / (FOCAL * q);               // world X under this column
  float zw = z + off;

  // sleeve window: dead-flat plane at the sides, activity in the middle
  float wx = px / (aspect * 0.52);
  float ampWin = amp * exp(-wx * wx);
  float bandK = 0.30 + 1.10 * uBass + 0.70 * uBassHit;

  // kick band: ridges born on a beat, riding in with the field
  float ph = fract(zw * invBand);
  float bt = min(ph, 1.0 - ph) * 5.0;
  float band = exp(-bt * bt) * min(1.0, flow * 2.857);   // flow 0.35 = full bands

  // the front slices are "now": the live spectrum rides on them and melts
  // into the procedural landscape further back
  float nt = (fi - 7.0) * (1.0 / 6.5);
  float now = exp(-nt * nt) * smoothstep(0.02, 0.22, uEnergy);
  float gain = ampWin * (0.70 + band * bandK);

  // one noise walk, two readings: the low octaves are the rolling body, the
  // high ones sharpened into the sleeve's spikes
  vec2 pn = vec2(xw * 2.6, zw * 1.5);
  float o1 = noise(pn);
  pn = ROT * pn * 2.03;
  float o2 = noise(pn);
  pn = ROT * pn * 2.01;
  float o3 = noise(pn);
  float body = 0.56 * o1 + 0.28 * o2 + 0.14 * o3;
  float sharp = max(0.0, 0.55 * o2 + 0.45 * o3 + 0.12) * 3.2;
  float h = (body * 1.15 + sharp * sharp * 0.42 + specRidge * now) * gain;
  // soft ceiling: a loud kick band used to throw the near ridges out of the top of the frame
  h /= 1.0 + max(h, 0.0) * 2.4;

  // screen y of this line, split in two so a half-float buffer keeps it to
  // ~1e-6: a coarse part on a 1/512 grid (exact in half float) and the rest
  float py = (h - eye) * FOCAL * q + HORIZON;
  float hi = floor(py * 512.0 + 0.5) / 512.0;
  gl_FragColor = vec4(hi, py - hi, 0.0, 1.0);
}
