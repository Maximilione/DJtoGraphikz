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

uniform float crew;
uniform float ranks;
uniform float rebels;
uniform float moves;

// Omini: a drill of safety-sign people. Up to three ranks on three steps, all
// doing the same eight-pose phrase, one pose a beat: snap in the first quarter,
// then hold. One of them, coloured and under a flat spotlight, runs the phrase
// four poses away, which is the mirrored move (or down while the others are
// up), and every two bars it is somebody else. The hips are not animated:
// they sit wherever the longer leg puts them, so feet never leave the floor
// and a kick only has to bend the knees. In the last bar of every four the
// order travels left to right; the delay stays shorter than the hold, and the
// clap strokes end inside it too, so entering and leaving that bar has no
// jump. Mids sway the ranks behind. In silence: at attention, a light inspects
// one rank after the other and the heads follow it.

const float TAU = 6.2831853;
const float UPPER = 0.18;   // arm
const float FORE = 0.18;
const float THIGH = 0.235;  // leg
const float SHIN = 0.225;
const float TALL = 1.02;    // standing height, figure units
const float CELL = 0.60;    // closest two people can stand, figure units
const float CONE = 0.46;    // half width of the spotlight on the floor, figure units
const float LATE = 0.60;    // longest delay of the travelling order, in beats

struct Pose {
  vec4 arm;   // left upper, left fore, right upper, right fore
  vec4 leg;   // left thigh, left shin, right thigh, right shin
  vec2 hip;   // sideways shift, lean
};
// angles from straight down, positive = away from the body on either side.
// A raised forearm is written as angle - TAU: that way every change of pose
// folds the elbow across the chest and never sweeps the neighbour's face.
// Fists and elbows stay within CELL / 2: the rebel mirrors the neighbour, so
// whatever sticks out further meets its double and is cut to a sliver

Pose attention() { return Pose(vec4(0.24, 0.06, 0.24, 0.06), vec4(0.03, 0.0, 0.03, 0.0), vec2(0.0)); }

Pose phrase(float i, float hit) {
  bool flip = i > 3.5 && i < 6.5;
  float j = flip ? i - 4.0 : i;
  Pose p;
  if (j < 0.5)      p = Pose(vec4(0.85, -0.90, 2.85, -3.14), vec4(0.34, 0.30, 0.34, 0.30), vec2(0.02, -0.05)); // fist up
  else if (j < 1.5) p = Pose(vec4(0.95, -0.95, 2.76, -3.14), vec4(1.50, -0.10, 0.02, 0.02), vec2(0.03, 0.09));   // high knee
  else if (j < 2.5) p = Pose(vec4(mix(vec2(0.50, 0.50), vec2(0.85, -0.90), hit), 2.85, -3.43), vec4(0.47, 0.47, 0.66, 0.0), vec2(0.04, -0.06));     // side step; the kick pulls the low hand up, off the neighbour's knee
  else if (j < 3.5) p = Pose(vec4(2.70, -2.80, 2.70, -2.80), vec4(0.42, 0.34, 0.42, 0.34), vec2(0.0));           // hands meet above the head, clear of it
  else              p = Pose(vec4(1.25, -0.55, 1.25, -0.55), vec4(1.22, -0.22, 1.22, -0.22), vec2(0.0));       // squat
  if (flip) { p.arm = p.arm.zwxy; p.leg = p.leg.zwxy; p.hip = -p.hip; }
  return p;
}

float cap(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - r;
}

// one person standing on y = 0. Returns the distance; `sh` = the shoulders
float person(vec2 p, Pose q, float nod, out vec2 sh) {
  vec4 c = cos(q.leg), s = sin(q.leg);
  float hy = max(THIGH * c.x + SHIN * c.y, THIGH * c.z + SHIN * c.w) + 0.048;
  vec2 hip = vec2(q.hip.x, hy);
  vec2 u = vec2(sin(q.hip.y), cos(q.hip.y));
  vec2 v = vec2(u.y, -u.x);
  sh = hip + u * 0.30;

  float d = cap(p, hip + u * 0.050, sh - u * 0.045, 0.098);
  // flat pelvis, flush with both thighs
  d = min(d, cap(p, hip - v * 0.052, hip + v * 0.052, 0.048));
  float a = q.hip.y + nod;
  d = min(d, length(p - sh - 0.165 * vec2(sin(a), cos(a))) - 0.088);

  vec2 k = hip - v * 0.052, e = k + THIGH * vec2(-s.x, -c.x);
  d = min(d, min(cap(p, k, e, 0.048), cap(p, e, e + SHIN * vec2(-s.y, -c.y), 0.048)));
  k = hip + v * 0.052; e = k + THIGH * vec2(s.z, -c.z);
  d = min(d, min(cap(p, k, e, 0.048), cap(p, e, e + SHIN * vec2(s.w, -c.w), 0.048)));

  c = cos(q.arm); s = sin(q.arm);
  k = sh - v * 0.112 - u * 0.008; e = k + UPPER * vec2(-s.x, -c.x);
  d = min(d, min(cap(p, k, e, 0.039), cap(p, e, e + FORE * vec2(-s.y, -c.y), 0.039)));
  k = sh + v * 0.112 - u * 0.008; e = k + UPPER * vec2(s.z, -c.z);
  return min(d, min(cap(p, k, e, 0.039), cap(p, e, e + FORE * vec2(s.w, -c.w), 0.039)));
}

float fill(float d, float px) { return clamp(0.5 - d / px, 0.0, 1.0); }

// who dances against, in the two-bar turn `n`: a column of the first rank,
// the only one nobody covers
float chosen(float n, float i, float span) {
  // golden steps: two turns in a row never pick the same place
  float x = fract(mod(n, 4096.0) * 0.618034 + i * 0.381966 + 0.5);
  return floor(x * (2.0 * span + 1.0)) - span;
}

bool isRebel(vec2 id, float n, float count, float span) {
  if (id.y > 0.5) return false;
  for (int i = 0; i < 5; i++) {
    if (float(i) >= count) break;
    if (chosen(n, float(i), span) == id.x) return true;
  }
  return false;
}

void main() {
  float asp = uResolution.x / uResolution.y;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  float px = 1.0 / uResolution.y;

  float R = floor(clamp(ranks, 1.0, 3.0) + 0.5);
  float count = floor(clamp(rebels, 1.0, 5.0) + 0.5);
  // people across a 16:9 frame; narrow frames shrink them only a little
  float w0 = 1.7778 / floor(clamp(crew, 3.0, 11.0) + 0.5) * clamp(pow(asp / 1.7778, 0.35), 0.5, 1.2);
  w0 = min(w0, (asp < 1.0 ? 0.28 : 0.31) * asp);   // three whole people always fit, upright with their spotlight too
  float H = min(w0 / CELL * TALL, R < 1.5 ? 0.72 : 0.62);
  // few people: the height is at its limit, so they stand further apart
  float cell = max(w0 / H * TALL, CELL);
  w0 = H / TALL * cell;
  float span = max(floor(0.5 * asp / w0 - CONE / cell), 1.0);   // the whole spotlight stays in frame

  float k = smoothstep(0.03, 0.3, uEnergy);
  float hit = clamp(uBassHit, 0.0, 1.0);
  float amp = k * clamp(moves, 0.0, 1.0);   // past 1 the limbs would leave the two cells we test
  float beat = floor(uBeatClock);

  // the last three poses of the phrase, and the same four poses away
  Pose P[6];
  for (int i = 0; i < 3; i++) {
    float b = beat - float(i);
    P[i] = phrase(mod(b, 8.0), hit);
    P[i + 3] = phrase(mod(b + 4.0, 8.0), hit);
  }
  Pose rest = attention();

  // steps: sizes shrink like distance, the last heads reach the top
  // upright frames: people are small there, so the ranks behind shrink less and close up
  float tall = 1.0 - smoothstep(0.8, 1.3, asp);
  float s1 = mix(0.74, 0.885, tall), s2 = mix(0.56, 0.78, tall);
  float edge = R < 2.5 ? mix(0.43, 0.30, tall) : 0.43;
  float y0 = R < 1.5 ? -0.5 * H : -edge;
  float sL = R < 2.5 ? s1 : s2;
  float yh = (edge - 0.01 - sL * (y0 + H)) / (1.0 - sL);

  // a colourless uColor1 cannot stand out by hue: then the crowd steps back
  float mx = max(uColor1.r, max(uColor1.g, uColor1.b));
  float sat = (mx - min(uColor1.r, min(uColor1.g, uColor1.b))) / max(mx, 1e-3);
  float crowd = mix(0.36, 1.0, smoothstep(0.1, 0.45, sat));
  vec3 hot = uColor1 / max(mx, 0.35);

  // the shadow stays near black even when uColor3 is white
  vec3 shadow = uColor3 * 0.18 / (1.0 + 2.5 * dot(uColor3, vec3(0.3, 0.6, 0.1)));

  vec3 col = vec3(0.0);
  float tr = 1.0;     // what the nearer ranks still let through

  for (int ri = 0; ri < 3; ri++) {
    float r = float(ri);
    if (r >= R || tr < 0.004) break;
    float sc = r < 0.5 ? 1.0 : r < 1.5 ? s1 : s2;
    float base = R < 1.5 ? y0 : yh - (yh - y0) * sc;
    float unit = H / TALL * sc;                    // one figure unit on screen
    // the kick lights everybody, the last rank most: a full one fills the frame
    // to the top. That rank never sinks into the black
    float shade = r < 0.5 ? 0.64 + 1.30 * hit : r < 1.5 ? 0.25 + 0.33 * hit : 0.13 + 0.40 * hit * hit;
    shade = max(shade * mix(crowd, 1.0, 0.2 * r), 0.12);
    float ppx = px / unit;
    vec2 g = vec2(uv.x, uv.y - base) / unit;
    // the kick lands on everybody: the rank gets shorter
    g.y /= 1.0 - 0.05 * hit * k;
    float off = r == 1.0 ? 0.5 : 0.0;
    float floor_ = step(g.y, 0.0);
    // below its floor line the first rank shows its flat shadow: same figure, laid down
    vec2 q = floor_ > 0.5 ? vec2(g.x + g.y * 0.9, -g.y * 1.9) : g;
    float qpx = floor_ > 0.5 ? ppx * 1.9 : ppx;

    float cx = q.x / cell + off;
    float id0 = floor(cx + 0.5);
    // the two people this pixel can belong to: the left one stands in front,
    // unless the right one is the rebel, who covers both neighbours
    float left = cx < id0 ? id0 - 1.0 : id0;
    float first = isRebel(vec2(left + 1.0, r), floor(beat / 8.0), count, span)
               && !isRebel(vec2(left, r), floor(beat / 8.0), count, span) ? 1.0 : 0.0;

    // the pool of light on the floor: the crowd's shadows stay out of it, the
    // rebel's is a black cut inside it
    float pool = 0.0;
    for (int i = 0; i < 5; i++) {
      if (r > 0.5 || floor_ < 0.5 || float(i) >= count) break;
      float x = g.x - chosen(floor(beat / 8.0), float(i), span) * cell;
      pool = max(pool, fill((length(vec2(x, g.y * 4.2)) - CONE) * 0.5, ppx));
    }

    if (q.y < 1.32 && (floor_ < 0.5 || r < 0.5)) {
      for (int j = 0; j < 2; j++) {
        if (tr < 0.004) break;
        vec2 id = vec2(left + abs(first - float(j)), r);
        vec2 p = vec2((cx - id.x) * cell, q.y);

        // the order travels along the rank in the last bar of every four
        float bar = mod(floor(beat / 4.0), 4.0);
        float sx = (id.x - off) * w0 * sc / asp;   // -0.5..0.5 across the frame
        float late = bar > 2.5 ? LATE * clamp(sx + 0.5, 0.0, 1.0) : 0.0;
        float clk = fract(uBeatClock) - late;
        int back = clk < 0.0 ? 1 : 0;
        float ph = clk + float(back);
        float b = beat - float(back);

        float turn = floor(b / 8.0);
        bool reb = isRebel(id, turn, count, span);
        bool was = mod(b, 8.0) < 0.5 ? isRebel(id, turn - 1.0, count, span) : reb;
        // no ?: on structs, WebGL refuses it: pick the index instead
        Pose A = P[back + 1 + (was ? 3 : 0)];
        Pose B = P[back + (reb ? 3 : 0)];

        float t = clamp(ph * 4.0, 0.0, 1.0);
        float e = 1.0 - (1.0 - t) * (1.0 - t) * (1.0 - t) + 0.10 * sin(0.5 * TAU * t) * t;
        Pose z;
        // small moves must not leave the arms halfway: the elbow opens late, the hand is up early
        float low = (1.0 - amp) * (1.0 - amp);
        z.arm = mix(rest.arm, mix(A.arm, B.arm, e), 1.0 - vec4(low, low * low, low, low * low));
        z.leg = mix(rest.leg, mix(A.leg, B.leg, e), amp);
        z.hip = mix(A.hip, B.hip, e) * amp;
        // mids: the ranks behind sway, against each other
        z.hip += vec2(0.05, 0.20) * clamp(uMid, 0.0, 1.0) * k * sin(0.5 * TAU * mod(uBeatClock, 2.0)) * (r == 1.0 ? 1.0 : r > 1.5 ? -1.0 : 0.0);
        // the kick bends every knee, the straighter leg more: both feet stay down
        z.leg += (0.42 + 0.46 * z.leg.yyww) * vec4(1.0, -0.8, 1.0, -0.8) * hit * k;
        // hats: the hands shake
        float jit = TAU * fract(uTime * 7.0);
        z.arm.yw += 0.16 * uHigh * k * vec2(sin(jit + id.x * 2.4), sin(jit * 2.0 + id.x * 1.7 + 1.0));
        // silence: the inspection light, one rank at a time, front to back
        float go = fract(uTime * 0.08 - r / R) * R;
        float away = 1.5 * go - 0.75 - sx;
        float lit = (1.0 - k) * smoothstep(0.17, 0.05, abs(away));
        float look = clamp(away * 4.0, -1.0, 1.0) * smoothstep(0.0, 0.16, go) * smoothstep(1.0, 0.84, go);
        float nod = (1.0 - 0.75 * k) * (0.12 * sin(TAU * fract(uTime * 0.11)) + 0.24 * look) * (reb ? -1.0 : 1.0);

        vec2 sh;
        float d = person(p, z, nod, sh);
        if (floor_ > 0.5) {
          float m = fill(d, qpx) * fill(g.y + 0.019, ppx) * (reb ? pool : 1.0 - pool);   // below the line, which stays whole
          if (!reb) col += tr * m * shadow * 2.0 * (1.0 - 0.75 * clamp(q.y / 1.1, 0.0, 1.0));
          tr *= 1.0 - m;
          continue;
        }

        float body = fill(d, ppx);
        vec3 white = vec3(1.0, 0.985, 0.96) * (shade + 0.5 * lit) * (0.82 + 0.18 * smoothstep(0.0, 0.9, p.y));
        vec3 ink = reb ? hot * 1.05 * (0.85 + 0.45 * uHigh + 0.2 * hit) : white;
        col += tr * body * ink;
        tr *= 1.0 - fill(d - 0.024, ppx);          // black key line

        // clap: three short strokes fly off the hands. They are over before
        // 1 - LATE: past that a new bar can move ph back and show them twice
        float pose = mod(b + (reb ? 4.0 : 0.0), 8.0);
        float o = (ph - 0.12) / (0.98 - LATE - 0.12);
        if (pose == 3.0 && o > 0.0 && o < 1.0) {
          vec2 h = p - sh - vec2(0.0, 0.30);
          float sector = clamp(floor(atan(h.x, h.y) / 0.62 + 0.5), -1.0, 1.0) * 0.62;
          vec2 ax = vec2(sin(sector), cos(sector));
          // they shorten and thin out, key line included: fading it would leave grey rings on the ranks behind
          float thin = 1.0 - smoothstep(0.5, 0.95, o);
          float ds = cap(h, ax * (0.09 + 0.095 * o), ax * (0.15 + 0.04 * o), max(0.014, 0.75 * ppx) * thin);
          float on = k * min(thin * 4.0, 1.0);   // the last sliver is under a pixel: fill() alone would keep half of it
          col += tr * fill(ds, ppx) * on * uColor2 * (r < 0.5 ? 1.0 : r < 1.5 ? 0.5 : 0.25);
          tr *= 1.0 - fill(ds - 0.018 * thin, ppx) * on;
        }
      }
    }

    // spotlight: a flat cone behind the one who dances against
    for (int i = 0; i < 5; i++) {
      if (r > 0.5 || float(i) >= count) break;
      float x = g.x - chosen(floor(beat / 8.0), float(i), span) * cell;
      float top = (0.5 - base) / unit;
      float half_ = mix(CONE, 0.16, clamp(g.y / max(top, 0.1), 0.0, 1.1));
      col += tr * (1.0 - floor_) * fill(abs(x) - half_, ppx) * hot * 0.085 * (0.7 + 0.5 * uHigh + 0.6 * hit);
    }
    col += tr * pool * hot * 0.20 * (0.7 + 0.5 * uHigh + 0.6 * hit);

    // the floor: one flat line, the edge of the step. A full kick turns the
    // edges behind into solid bars
    float bar_ = 0.007 + (r > 0.5 ? 0.030 * hit * hit * k : 0.0);
    float line = fill(abs(g.y + 0.005 + bar_) - bar_, ppx);
    col += tr * line * vec3(1.0, 0.985, 0.96) * shade * (0.45 + 0.4 * hit);
    // the step hides whatever stands behind and below it
    tr *= 1.0 - fill(g.y, ppx);
  }

  gl_FragColor = vec4(col, 1.0);
}
