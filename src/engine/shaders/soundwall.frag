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

uniform float stacks;
uniform float punch;
uniform float chase;

// Muro di casse: the sound system seen from the dancefloor. A wall of
// cabinets stacked the way a free party stacks them: subs at the bottom, one
// big cone per box, pairs of mids above them, horns on top. Every driver plays
// its own band: the subs travel on the kick (the cone swells, its surround
// lights, a pressure ring leaves the box), the mids on the mids, the horns
// flicker on the hats. `chase` moves the kick along the wall instead of
// hitting every box at once: columns answer each other bar by bar.
// The cabinets stay black: only what moves air gives light.

const float TAU = 6.2831853;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float ring(float r, float r0, float w, float px) {
  return 1.0 - smoothstep(w - px, w + px, abs(r - r0));
}

// one cone, centred, radius R, excursion z in 0..1. rgb = light it gives
vec3 cone(vec2 q, float R, float z, vec3 c, float px) {
  float r = length(q) / (R * (1.0 + 0.09 * z));
  float a = atan(q.y, q.x);
  float inside = 1.0 - smoothstep(1.0 - px / R, 1.0 + px / R, r);
  // the paper: darker toward the throat, fine ribs, lit by its own travel
  float ribs = 0.8 + 0.2 * sin(r * 46.0 - z * 5.0);
  float paper = mix(0.25, 1.0, smoothstep(0.25, 0.8, r)) * ribs * step(r, 0.8);
  // dust cap: a dome with a highlight
  float cap = 1.0 - smoothstep(0.27 - px / R, 0.27 + px / R, r);
  float dome = cap * (0.5 + 0.9 * exp(-18.0 * dot(q / R - vec2(-0.08, 0.09), q / R - vec2(-0.08, 0.09))));
  // rubber surround: a thin bright line when the cone is out
  float sur = ring(r, 0.9, 0.035, px / R);
  vec3 col = c * inside * (paper * (0.07 + 1.0 * z) + dome * (0.10 + 0.8 * z) + sur * (0.16 + 1.5 * z));
  col += vec3(0.4) * inside * dome * z * z;
  // eight bolts on the frame
  float bolt = 1.0 - smoothstep(0.035, 0.035 + px / R, length(vec2(fract(a / TAU * 8.0) - 0.5, (r - 1.1) * 2.6)));
  col += vec3(0.07) * bolt * step(abs(r - 1.1), 0.1);
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float px = 1.0 / uResolution.y;
  float asp = uResolution.x / uResolution.y;
  float pw = clamp(punch, 0.0, 2.0);
  float ch = clamp(chase, 0.0, 1.0);

  // the whole wall takes the kick: a small jump and a push toward the room
  uv.y += 0.008 * uBassHit * pw;
  uv *= 1.0 + 0.02 * uBassHit * pw;

  float rows = floor(clamp(stacks, 2.0, 6.0) + 0.5);
  float s = 1.0 / rows;
  vec2 g = vec2(uv.x / s, (uv.y + 0.5) / s);
  vec2 id = floor(g + vec2(0.5, 0.0));
  vec2 q = g - id - vec2(0.0, 0.5);      // -0.5..0.5 inside the cabinet
  float pc = px / s;

  // kick envelope, per column when it chases: the beat picks the columns
  float beat = floor(uBeatClock);
  float ph = fract(uBeatClock);
  float bar = floor(beat / 4.0);
  float pat = mod(bar, 4.0);
  float cols = ceil(asp * rows * 0.5);
  float sel = pat < 0.5 ? step(0.5, mod(id.x + beat, 2.0))                               // odd / even
            : pat < 1.5 ? 1.0 - smoothstep(0.6, 1.4, abs(abs(id.x) - mod(beat, 4.0) * cols / 3.0))   // from the centre out
            : pat < 2.5 ? step(0.5, mod(id.x + id.y + beat, 2.0))                          // checker
            : 1.0 - smoothstep(0.6, 1.4, abs(id.x + cols - mod(beat * 2.0, cols * 2.0 + 1.0)));       // a run left to right
  float gate = mix(1.0, sel, ch);
  float kick = max(uBassHit, 0.35 * uBass) * gate;
  float z = clamp(kick * (0.45 + 0.55 * pw), 0.0, 1.6);

  // which driver lives in this box: subs low, mids in the middle, horns on top
  float lvl = id.y / max(rows - 1.0, 1.0);
  float kind = lvl < 0.34 ? 0.0 : lvl < 0.8 ? 1.0 : 2.0;
  if (rows < 2.5) kind = id.y < 0.5 ? 0.0 : 1.0;
  float h = hash21(id);

  vec3 col = vec3(0.0);

  // cabinet: black box, a seam between boxes, metal corners
  vec2 aq = abs(q);
  float box = max(aq.x, aq.y);
  float seam = smoothstep(0.47, 0.5, box);
  vec3 tintc = kind < 0.5 ? uColor1 : kind < 1.5 ? uColor2 : uColor3;
  col += tintc * 0.035 * (1.0 - seam) * (0.6 + 0.4 * h);
  float edge = ring(box, 0.455, 0.006, pc);
  col += tintc * edge * (0.10 + 0.5 * z * step(kind, 0.5) + 0.25 * uEnergy);
  // metal corner plates: small triangles
  float corner = (1.0 - smoothstep(0.0, 2.0 * pc, 0.86 - aq.x - aq.y)) * (1.0 - seam);
  col += vec3(0.06 + 0.16 * uBassHit * gate) * corner;

  if (kind < 0.5) {
    col += cone(q, 0.37, z, uColor1, pc);
    // the air the cone pushes: a ring that leaves the box
    float rr = length(q);
    float wave = ring(rr, 0.37 + 0.5 * ph, 0.012, pc) * (1.0 - ph) * (1.0 - ph) * gate * step(0.37, rr);
    col += mix(uColor1, vec3(1.0), 0.3) * wave * (0.25 + 0.6 * uBassHit) * pw;
  } else if (kind < 1.5) {
    // two mids side by side, or four small ones in some boxes
    float mz = clamp(uMid * (0.5 + 0.5 * pw) * (0.7 + 0.6 * h) + 0.25 * z, 0.0, 1.4);
    if (h < 0.3) {
      vec2 m = abs(q) - 0.2;
      col += cone(m, 0.165, mz, uColor2, pc);
    } else {
      vec2 m = vec2(abs(q.x) - 0.215, q.y);
      col += cone(m, 0.19, mz, uColor2, pc);
    }
  } else {
    // horn: a rectangular mouth that narrows to a slot; the hats light the throat
    vec2 m = vec2(q.x, q.y - 0.02);
    vec2 am = abs(m) / vec2(0.40, 0.26);
    float mouth = max(am.x, am.y);
    float in_ = 1.0 - smoothstep(1.0 - 3.0 * pc, 1.0 + 3.0 * pc, mouth);
    float fl = 0.55 + 0.45 * step(0.35, hash21(id + mod(floor(uTime * 16.0), 997.0)));
    float hz = clamp(uHigh * (0.5 + 0.5 * pw) * fl + 0.15 * z, 0.0, 1.4);
    float throat = exp(-7.0 * am.x * am.x) * exp(-26.0 * am.y * am.y);
    float flare = pow(1.0 - min(mouth, 1.0), 0.7);
    // the four walls of the flare read as four planes
    float wall = am.x > am.y ? 0.75 : 1.0;
    col += uColor3 * in_ * (flare * wall * (0.08 + 0.7 * hz) + throat * (0.2 + 2.2 * hz));
    col += vec3(0.5) * in_ * throat * hz * hz;
    col += uColor3 * ring(mouth, 1.0, 0.03, 3.0 * pc) * (0.14 + 0.6 * hz);
  }

  // nothing lights the gaps between boxes
  col *= 1.0 - seam;
  // top and bottom of the stack fall into the dark of the room
  col *= 1.0 - 0.45 * smoothstep(0.25, 0.5, abs(uv.y));

  gl_FragColor = vec4(col, 1.0);
}
