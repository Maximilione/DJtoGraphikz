precision highp float;

uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeatClock;
uniform float uBassHit;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;

varying vec2 vUv;

uniform float choreo;
uniform float canon;
uniform float sparks;
uniform float smoke;

// Saldatori: a welding line that dances. Three stations of two mirrored
// robot arms around a steel cage on a conveyor. An 8 beat phrase of four
// poses, two beats each: the arms snap there in the first third of a beat and
// hold, each station `canon` beats after the one in front of it. On every beat
// the tip dives and strikes an arc; the kick makes that arc the only hard
// light in the room. The joints are solved once per station in main (two-bone
// IK in the arm's own plane, then a yaw around the base). Every arm is flat, so
// the ray is moved into its plane, tested against its skeleton in 2D, and most
// pixels stop there. Nothing is marched: arms are prisms and cones, cages are
// square tube, hit exactly by two rays per pixel, four where those two disagree.
// That is the antialiasing.
// While the arms are gathered the cages move on by one station, which is
// exactly the period they repeat with.
// Clocks: uBeatClock only, wrapped wherever the motion has a period. Audio scales amplitudes, never time.

const float TAU = 6.2831853;
const float S = 2.8;                       // distance between stations
const float BX = 1.5;                      // arm base, from the centre line
const vec2 SH = vec2(0.0, 0.78);           // shoulder, in the arm's plane
const float L1 = 1.12;
const float L2 = 1.02;
const float TOOL = 0.40;
const float SPLIT = 0.17;                  // left and right arm pass each other
const float CEIL = 4.3;
const float WALL = 14.0;
const float SIDE = 7.5;

vec2 gEl[3];                               // elbow
vec2 gWr[3];                               // wrist
vec2 gTd[3];                               // tool direction
vec2 gYaw[3];                              // cos, sin
vec3 gTip[3];                              // tip, right-hand arm, world
vec3 gSrc[3];                              // tip before this beat's swing
vec3 gDst[3];                              // and after it: sparks are born here
vec2 gJet[3];                              // which way this beat's shower is thrown
float gArc[3];                             // how hard each arc burns
float gPh[3];
float gBeat[3];
float gSlide;                              // how far the cages have moved on
float gIncoming;                           // z of the cage entering from behind the camera
float gPx;
float gLamp;
float gTall;                               // 1 in a portrait frame: the V goes up instead of out
vec3 gWall;                                // where hall() last landed
// the arm being looked at
vec2 cEl;
vec2 cWr;
vec2 cTd;

float hash11(float p) { return fract(sin(p * 127.1) * 43758.5453); }
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x), f.y);
}

float box3(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}
// ---- choreography ----

// tip x (from the centre line), tip y, tool angle, yaw of the base
vec4 pose(float i) {
  return i < 0.5 ? vec4(1.02, 1.62, -2.05, 0.0)      // gathered: neck curled, torch down
       : i < 1.5 ? vec4(mix(2.40, 1.50, gTall), mix(2.80, 3.02, gTall), mix(1.05, 1.45, gTall), 0.0)      // up in a V
       : i < 2.5 ? vec4(-0.42, 2.32, 2.75, 0.0)      // crossed over the cage
                 : vec4(0.58, 1.06, -2.15, 0.0);     // down on the frame
}

float poseAt(float stp, float st) {
  float c = floor(clamp(choreo, 0.0, 3.0) + 0.5);
  float s = mod(stp, 4.0);
  if (s < 0.5) return 0.0;                              // the cages move under this one
  if (c < 0.5) return s;                                // V, cross, attack
  if (c < 1.5) return s > 1.5 && s < 2.5 ? 1.0 : 3.0;   // attack, V, attack
  if (c < 2.5) return s > 1.5 && s < 2.5 ? 3.0 : 2.0;   // cross, attack, cross
  return mod(st, 2.0) < 0.5 ? s : 4.0 - s;              // neighbours run it backwards
}

// the torch turns the short way round
float shortWay(float a, float b) { return b + TAU * floor((a - b) / TAU + 0.5); }

// also hands back the two ends of this beat's swing (the same pose on a held beat)
vec4 dance(float b, float st, out vec4 from, out vec4 to) {
  float stp = floor(b / 2.0);
  float x = (b - 2.0 * stp) * 3.0;                      // 1 = a third of a beat
  float a = x < 1.0 ? 1.0 - pow(1.0 - x, 3.0) : 1.0;
  a += 0.07 * sin(max(x - 0.6, 0.0) * 5.0) * exp(-1.6 * max(x - 0.6, 0.0)) ;   // the servo rings
  from = pose(poseAt(stp - 1.0, st));
  to = pose(poseAt(stp, st));
  to.z = shortWay(from.z, to.z);
  from.w = 0.5 * hash11(mod(stp - 1.0, 32.0) + st * 7.0) - 0.25;
  to.w = 0.5 * hash11(mod(stp, 32.0) + st * 7.0) - 0.25;
  vec4 q = mix(from, to, a);
  if (x >= 3.0) from = to;
  return q;
}

vec2 rotv(float a) { return vec2(cos(a), sin(a)); }

vec3 toWorld(vec2 p, vec2 yaw, float st) {
  return vec3(BX + p.x * yaw.x, p.y, st * S + p.x * yaw.y);
}

void solve(int i, float k) {
  float st = float(i);
  float b = mod(uBeatClock, 64.0) - st * clamp(canon, 0.0, 1.0) + 64.0;
  float ph = fract(b);
  gPh[i] = ph;
  gBeat[i] = mod(floor(b), 64.0);
  // the dive: wound up just before the beat, let go right after
  float dive = ph > 0.8 ? smoothstep(0.8, 1.0, ph) : exp(-7.0 * ph);
  float slow = mod(uBeatClock, 32.0) * TAU / 32.0;
  vec4 rest = pose(0.0) + vec4(0.05 * sin(slow * 2.0 + st), 0.05 * sin(slow * 3.0 + st * 2.0), 0.12 * sin(slow * 2.0 + st * 1.7), 0.0);
  vec4 q0, q1;
  vec4 q = dance(b, st, q0, q1);
  q.z = shortWay(rest.z, q.z);
  q = mix(rest, q, k);
  float th = q.z + uMid * k * 0.55 * sin(fract(b * 0.5) * TAU);
  vec2 td = rotv(th);
  vec2 tip = vec2(q.x - BX, q.y) + td * (dive - 0.35) * 0.13 * k;
  vec2 wr = tip - td * TOOL;
  // the elbow breathes with the mids: the wrist is pulled toward the shoulder
  vec2 d = wr - SH;
  float len = clamp(length(d) * (1.0 - 0.07 * uMid * k * (0.5 + 0.5 * sin(fract(b * 0.25) * TAU))), 0.5, L1 + L2 - 0.02);
  vec2 dir = normalize(d);
  wr = SH + dir * len;
  float ca = (L1 * L1 + len * len - L2 * L2) / (2.0 * L1 * len);
  float sa = sqrt(max(1.0 - ca * ca, 0.0));
  gEl[i] = SH + L1 * (dir * ca + vec2(-dir.y, dir.x) * sa * -1.0);
  gWr[i] = wr;
  gTd[i] = td;
  gYaw[i] = rotv(q.w);
  gTip[i] = toWorld(wr + td * TOOL, gYaw[i], st);
  q0 = mix(rest, q0, k);
  q1 = mix(rest, q1, k);
  gSrc[i] = toWorld(vec2(q0.x - BX, q0.y), rotv(q0.w), st);
  gDst[i] = toWorld(vec2(q1.x - BX, q1.y) - 0.035 * k * rotv(q1.z), rotv(q1.w), st);
  // the shower splashes back off the work, away from the torch
  gJet[i] = normalize(-rotv(q1.z) * vec2(0.8, 0.5) + vec2(0.0, 0.45));
  float strike = exp(-5.0 * ph) * (0.75 + 0.25 * hash11(floor(ph * 24.0) + st * 9.0));
  // at rest a pilot flame stays on: the star is what names these machines
  float pilot = 0.085 + 0.02 * sin(slow * 5.0 + st * 2.1);
  gArc[i] = mix(pilot, 0.10 + 0.75 * strike, k) + 1.5 * uBassHit * mix(0.35, 1.0, strike);
}

// ---- geometry ----

// p in the arm's plane: x away from the base axis, y up, z across the arm
float bone(vec3 p, vec2 a, vec2 b, float L, float h0, float h1, float w) {
  vec2 d = (b - a) / L;
  vec2 r = p.xy - a;
  vec2 q = vec2(dot(r, d) - 0.5 * L, d.x * r.y - d.y * r.x);
  float h = mix(h0, h1, clamp(q.x / L + 0.5, 0.0, 1.0));
  return box3(vec3(q, p.z), vec3(0.5 * L - 0.06, h, w) - 0.025) - 0.025;
}

float knuckle(vec3 p, vec2 c, float r, float w) {
  vec2 q = vec2(length(p.xy - c) - r, abs(p.z) - w) + 0.02;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.02;
}

// q in the arm's plane. The turntable is round, so it can turn with the arm
float arm(vec3 q) {
  float d = 1e3;
  if (q.y < 0.80) {                           // past the reach of the ao, leave it out
    float rr = length(q.xz);
    float ped = max(rr - (0.30 - 0.15 * clamp(q.y, 0.0, 0.6)), q.y - 0.60) * 0.9;
    d = min(ped, max(rr - 0.40, q.y - 0.07));
  }
  d = min(d, knuckle(q, SH, 0.25, 0.23));
  d = min(d, bone(q, SH, cEl, L1, 0.165, 0.115, 0.115));
  d = min(d, knuckle(q, cEl, 0.165, 0.18));
  d = min(d, bone(q, cEl, cWr, L2, 0.125, 0.07, 0.08));
  d = min(d, knuckle(q, cWr, 0.095, 0.115));
  vec2 r = q.xy - cWr;
  if (dot(r, r) > 0.36) return d;
  vec3 g = vec3(dot(r, cTd), cTd.x * r.y - cTd.y * r.x, q.z);
  d = min(d, box3(g - vec3(0.13, 0.0, 0.0), vec3(0.08, 0.065, 0.09)) - 0.01);
  // the nozzle narrows to the wire
  float x = clamp((g.x - 0.2) / (TOOL - 0.2), 0.0, 1.0);
  return min(d, max(length(g.yz) - mix(0.052, 0.018, x), abs(g.x - 0.3) - 0.1) * 0.95);
}

// kind: a member of the cage, or 10 + the id of an arm
struct Hit { float t; float kind; vec3 n; };

// ---- the cages, exactly ----
// Everything runs along z or stands across it, so a ray is first clipped in xy,
// then asked for the first z where that member exists.
// kind: 0 long tube, 1 hoop, 2 sill, 3 skid, 4 rail, 5 roller

// first local z >= l inside a member, 1e3 when this cage is over
float inCage(float l, float kind) {
  if (kind == 1.0) {
    float n = max(ceil((l - 0.033 + 1.08) / 0.72), 0.0);
    return n > 3.0 ? 1e3 : max(l, n * 0.72 - 1.113);
  }
  float H = kind == 0.0 ? 1.136 : kind == 2.0 ? 1.08 : 1.22;
  if (l > H) return 1e3;
  l = max(l, -H);
  return kind == 2.0 && abs(l) < 0.36 ? 0.36 : l;
}
float nextZ(float z, float kind) {
  if (kind == 4.0) return z;
  if (kind == 5.0) {
    float n = ceil((z - 0.05) / 0.7);
    return max(z, n * 0.7 - 0.05);
  }
  float c = max(floor((z - gSlide) / S + 0.5), 0.0);
  float o = gSlide + c * S;
  float a = inCage(z - o, kind);
  a = a > 100.0 ? o + S + inCage(-0.5 * S, kind) : o + a;
  return min(a, gIncoming + inCage(z - gIncoming, kind));
}


// the stretch a..b of the ray is inside the member's section
void member(float a, float b, vec3 n, float kind, float oz, float dz, inout Hit h) {
  a = max(a, 0.3);
  if (a >= min(b, h.t)) return;
  float z = oz + dz * a;
  float zn = nextZ(z, kind);
  float t = (zn - oz) / dz;
  if (t < min(b, h.t)) h = Hit(t, kind, zn > z + 1e-4 ? vec3(0.0, 0.0, -1.0) : n);
}
void tube(vec3 ro, vec2 ird, float dz, vec2 c, vec2 w, float kind, inout Hit h) {
  vec2 m = (c - ro.xy) * ird, k = w * abs(ird);
  vec2 lo = m - k, hi = m + k;
  member(max(lo.x, lo.y), min(hi.x, hi.y),
         lo.x > lo.y ? vec3(-sign(ird.x), 0.0, 0.0) : vec3(0.0, -sign(ird.y), 0.0), kind, ro.z, dz, h);
}
void cages(vec3 ro, vec3 rd, inout Hit h) {
  vec2 ird = 1.0 / (rd.xy + vec2(1e-6));
  for (int j = 0; j < 2; j++) {
    float s = j == 0 ? 1.0 : -1.0;
    tube(ro, ird, rd.z, vec2(s * 0.56, 1.03), vec2(0.036), 0.0, h);
    tube(ro, ird, rd.z, vec2(s * 0.56, 0.45), vec2(0.036), 0.0, h);
    tube(ro, ird, rd.z, vec2(s * 0.56, 0.74), vec2(0.018, 0.10), 2.0, h);
    tube(ro, ird, rd.z, vec2(s * 0.34, 0.30), vec2(0.06, 0.07), 3.0, h);
    tube(ro, ird, rd.z, vec2(s * 0.34, 0.12), vec2(0.10, 0.045), 4.0, h);
  }
  tube(ro, ird, rd.z, vec2(0.0, 0.10), vec2(0.24, 0.035), 5.0, h);
  // a hoop is its outline minus its hole: in through one side, out through the other
  vec2 m = (vec2(0.0, 0.74) - ro.xy) * ird;
  vec2 ko = vec2(0.593, 0.323) * abs(ird), ki = vec2(0.527, 0.257) * abs(ird);
  vec2 lo = m - ko, hi = m + ko, li = m - ki, hj = m + ki;
  float a = max(lo.x, lo.y), b = min(hi.x, hi.y), c = max(li.x, li.y), d = min(hj.x, hj.y);
  vec3 no = lo.x > lo.y ? vec3(-sign(ird.x), 0.0, 0.0) : vec3(0.0, -sign(ird.y), 0.0);
  vec3 ni = hj.x < hj.y ? vec3(-sign(ird.x), 0.0, 0.0) : vec3(0.0, -sign(ird.y), 0.0);
  if (a < b) {
    if (c < d) {
      member(a, c, no, 1.0, ro.z, rd.z, h);
      member(d, b, ni, 1.0, ro.z, rd.z, h);
    } else member(a, b, no, 1.0, ro.z, rd.z, h);
  }
}

void pick(int i) { cEl = gEl[i]; cWr = gWr[i]; cTd = gTd[i]; }

// world -> the plane of arm (station i, side s)
vec3 inPlane(vec3 a, vec2 yw) { return vec3(a.x * yw.x + a.z * yw.y, a.y, a.z * yw.x - a.x * yw.y); }

float seg2(vec2 p, vec2 a, vec2 b) {
  vec2 e = b - a, w = p - a;
  return length(w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0));
}

// ---- the arms, exactly: the same solids as arm(), corners left sharp ----
// (the normal still comes from arm(), so the light sees them rounded)

void closer(float a, float b, inout float t) { if (a < b && a > 0.0) t = min(t, a); }

// round about its axis (x), radius R0 - k * x, cut at lo and hi
void drum(vec3 o, vec3 d, float R0, float k, float lo, float hi, inout float t) {
  float R = R0 - k * o.x;
  float A = max(dot(d.yz, d.yz) - k * k * d.x * d.x, 1e-5);
  float B = dot(o.yz, d.yz) + k * R * d.x;
  float D = B * B - A * (dot(o.yz, o.yz) - R * R);
  if (D < 0.0) return;
  D = sqrt(D);
  float ix = 1.0 / (abs(d.x) < 1e-6 ? 1e-6 : d.x);
  float a = (lo - o.x) * ix, b = (hi - o.x) * ix;
  closer(max(min(a, b), (-B - D) / A), min(max(a, b), (D - B) / A), t);
}
// a bar tapering from h0 to h1, or a plain box; o and d already along it
void prism(vec3 o, vec3 d, float hx, float hm, float k, float w, inout float t) {
  vec2 ix = 1.0 / (d.xz + vec2(1e-6));
  vec2 m = -o.xz * ix, e = vec2(hx, w) * abs(ix);
  float a = max(m.x - e.x, m.y - e.y), b = min(m.x + e.x, m.y + e.y);
  vec2 nd = vec2(d.y, -d.y) + k * d.x;
  nd += (step(0.0, nd) * 2.0 - 1.0) * 1e-6;
  vec2 h = (hm - vec2(o.y, -o.y) - k * o.x) / nd;
  for (int i = 0; i < 2; i++) {
    if (nd[i] < 0.0) a = max(a, h[i]); else b = min(b, h[i]);
  }
  closer(a, b, t);
}
vec3 along(vec3 v, vec2 d) { return vec3(dot(v.xy, d), d.x * v.y - d.y * v.x, v.z); }
vec3 off(vec3 o, vec2 c) { return vec3(o.xy - c, o.z); }

// use: foot, upper bone, fore bone and tool, as the 2D test left them
float hitArm(vec3 o, vec3 d, bvec3 use) {
  float t = 1e4;
  if (use.x) {
    drum(o.yxz, d.yxz, 0.30, 0.15, 0.0, 0.60, t);
    drum(o.yxz, d.yxz, 0.40, 0.0, 0.0, 0.07, t);
  }
  if (use.y) {
    vec2 b = (cEl - SH) / L1;
    drum(off(o, SH).zxy, d.zxy, 0.25, 0.0, -0.23, 0.23, t);
    prism(along(off(o, SH + 0.5 * L1 * b), b), along(d, b), 0.5 * L1 - 0.06, 0.14, 0.05 / L1, 0.115, t);
  }
  if (use.y || use.z) drum(off(o, cEl).zxy, d.zxy, 0.165, 0.0, -0.18, 0.18, t);
  if (use.z) {
    vec2 b = (cWr - cEl) / L2;
    drum(off(o, cWr).zxy, d.zxy, 0.095, 0.0, -0.115, 0.115, t);
    prism(along(off(o, cEl + 0.5 * L2 * b), b), along(d, b), 0.5 * L2 - 0.06, 0.0975, 0.055 / L2, 0.08, t);
    vec3 g = along(off(o, cWr), cTd), gd = along(d, cTd);
    prism(g - vec3(0.13, 0.0, 0.0), gd, 0.09, 0.075, 0.0, 0.10, t);
    drum(g, gd, 0.086, 0.17, 0.2, 0.4, t);
  }
  return t;
}

// ---- the hall ----

float bar(float x, float w, float px) {
  // keeps its energy when it gets thinner than a pixel
  float g = max(px, 0.0005);
  return smoothstep(w + g, w - g, abs(x)) * min(1.0, 2.0 * w / g);
}

// cold tubes: upright on the walls, two rows running along the ceiling
vec3 hall(vec3 ro, vec3 rd, float blur) {
  float tw = rd.z > 0.0 ? (WALL - ro.z) / rd.z : 1e5;
  float tc = rd.y > 0.0 ? (CEIL - ro.y) / rd.y : 1e5;
  float ts = (SIDE * sign(rd.x) - ro.x) / (abs(rd.x) < 1e-4 ? 1e-4 * sign(rd.x + 1e-9) : rd.x);
  float t = min(tw, min(tc, ts));
  vec3 p = ro + rd * t;
  gWall = p;
  float px = t * (gPx + blur);
  float l = 0.0;
  if (t == tw) {
    float id = floor(p.x / 1.25 + 0.5);
    float x = p.x - id * 1.25;
    float on = 0.55 + 0.45 * hash11(id + 40.0);
    l = bar(x, 0.035, px) * bar(p.y - 2.05, 1.35, px) * on;
    l += (0.05 + 0.10 * exp(-4.0 * abs(x))) * on * exp(-0.9 * abs(p.y - 1.9));
  } else if (t == tc) {
    float x = abs(abs(p.x) - 2.6) - 0.0;
    float z = p.z - S * floor(p.z / S + 0.5);
    float pz = px / max(rd.y, 0.05);
    l = bar(x, 0.05, px) * mix(bar(z, 1.05, pz), 0.75, clamp(pz - 0.3, 0.0, 1.0));
    l += 0.05 * exp(-3.0 * x);
  } else {
    float z = p.z - S * floor(p.z / S + 0.5);
    float pz = px / max(abs(rd.x), 0.05);
    l = 0.6 * bar(p.y - 2.9, 0.03, px) + 0.8 * bar(z, 0.05, pz) * bar(p.y - 1.6, 0.9, px) + 0.04 * exp(-2.0 * abs(p.y - 2.9));
  }
  return uColor2 * l * exp(-0.035 * t) * gLamp;
}

vec3 arcTint() { return mix(vec3(1.0), uColor2, 0.12); }

// light of the arcs scattered in the air along a ray of length t
vec3 haze(vec3 ro, vec3 rd, float t, bool rich) {
  float sum = 0.0;
  float drift = uBeatClock * 0.125;           // smoke has no period to wrap on
  for (int i = 0; i < 3; i++) {
    float n = 1.0;
    for (int j = 0; j < 2; j++) {
      vec3 L = gTip[i] * vec3(j == 0 ? 1.0 : -1.0, 1.0, 1.0);
      L.z += j == 0 ? SPLIT : -SPLIT;
      vec3 d = L - ro;
      float b = dot(d, rd);
      float h = sqrt(max(dot(d, d) - b * b, 0.0) + 0.012);
      if (rich && j == 0) {
        vec3 c = ro + rd * min(b, t);
        float y = c.y - drift;
        n = 0.2 + 1.3 * noise(vec2(c.x * 1.7 + L.z, y * 1.7));
        n *= 0.45 + 0.75 * exp(-0.55 * max(c.y, 0.0));
      }
      // atan(u) + atan(v), in one
      float u = (t - b) / h, v = b / h;
      sum += gArc[i] * n * atan(u + v, 1.0 - u * v) / h;
    }
  }
  return mix(arcTint(), uColor1, 0.45) * sum * 0.014 * clamp(smoke, 0.0, 2.0);
}

// ---- materials ----

vec3 light(vec3 p, vec3 rd, vec3 n, vec3 alb, float gloss, float ao) {
  // the tubes: overhead wash, a cold rim from the end wall, reflections
  vec3 r = reflect(rd, n);
  float fre = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
  vec3 col = alb * uColor2 * gLamp * (0.16 + 1.0 * max(n.y, 0.0) + 0.22 * max(-n.z, 0.0)) * ao;
  col += uColor2 * gLamp * fre * (0.22 + 0.25 * max(n.y, 0.0)) * ao;
  col += hall(p, r, 0.05) * (gloss * 0.8 + 1.1 * fre) * ao;

  vec3 lit = vec3(0.0);
  float spec = 0.0;
  for (int m = 0; m < 3; m++) {
    for (int j = 0; j < 2; j++) {
      vec3 d = gTip[m] * vec3(j == 0 ? 1.0 : -1.0, 1.0, 1.0) - p;
      d.z += j == 0 ? SPLIT : -SPLIT;
      float d2 = dot(d, d);
      d /= sqrt(d2);
      float at = gArc[m] / (0.10 + d2);
      lit += at * max(dot(n, d) * 0.85 + 0.15, 0.0);
      float h = max(dot(r, d), 0.0);
      h *= h; h *= h; h *= h;
      spec += at * h * h * h;
    }
  }
  col += arcTint() * (alb * lit * 1.5 + gloss * spec * 0.9) * (0.35 + 0.65 * ao);
  return col;
}

vec3 shadeCage(vec3 ro, vec3 rd, Hit h) {
  vec3 p = ro + rd * h.t, n = h.n;
  float px = gPx * h.t;
  // where we are across the section, -1..1, to round the corners off
  vec2 q = vec2(abs(p.x), p.y);
  vec2 c = h.kind < 0.5 ? vec2(q.x - 0.56, abs(p.y - 0.74) - 0.29) / 0.036
         : h.kind < 1.5 ? (q.x - 0.56 > abs(p.y - 0.74) - 0.29 ? vec2((q.x - 0.56) / 0.033, 0.0) : vec2(0.0, (abs(p.y - 0.74) - 0.29) / 0.033))
         : h.kind < 2.5 ? vec2((q.x - 0.56) / 0.018, (p.y - 0.74) / 0.10)
         : h.kind < 3.5 ? vec2((q.x - 0.34) / 0.06, (p.y - 0.30) / 0.07)
         : h.kind < 4.5 ? vec2((q.x - 0.34) / 0.10, (p.y - 0.12) / 0.045) : vec2(0.0);
  c.x *= sign(p.x);
  if (h.kind < 1.5) c.y *= sign(p.y - 0.74);
  c *= vec2(1.0) - abs(n.xy);
  float bev = 1.0 - smoothstep(0.004, 0.012, px);
  n = normalize(n + vec3(sign(c) * smoothstep(0.72, 1.0, abs(c)) * 0.8 * bev, 0.0));

  float grain = noise(p.xy * 23.0 + p.z * 9.0);
  vec3 alb = vec3(0.30, 0.31, 0.33) * (0.75 + 0.25 * grain);     // mill scale
  float gloss = 0.45, ao = 1.0;
  if ((h.kind < 0.5 || h.kind == 2.0) && h.n.z == 0.0) {
    // darker where a hoop is welded on, with the bead's burn around it
    float z = min(abs(p.z - gIncoming), abs(p.z - gSlide - S * max(floor((p.z - gSlide) / S + 0.5), 0.0)));
    float w = abs(abs(z - 0.72) - 0.36) - 0.033;
    ao = 0.55 + 0.45 * smoothstep(0.0, 0.10, w);
    alb *= mix(vec3(1.0), vec3(0.55, 0.45, 0.42), smoothstep(0.14, 0.03, w) * 0.8);
  }
  if (h.kind > 2.5) {
    alb = vec3(0.10);
    ao = 0.75;
    if (h.kind == 4.0) {
      // the skids polish two tracks on the rail; joints and bolts pass under them
      float tr = bar(abs(q.x - 0.34) - 0.045, 0.018, px) * max(n.y, 0.0);
      float jt = abs(p.z - 1.4 * floor(p.z / 1.4 + 0.5));
      float cut = bar(jt, 0.008, px / max(abs(rd.y), 0.1));
      float bolt = bar(length(vec2(q.x - 0.34, jt - 0.09)), 0.020, px) * max(n.y, 0.0);
      alb = mix(vec3(0.075) * (0.7 + 0.6 * noise(vec2(p.x * 90.0, p.z * 1.7))), vec3(0.24), tr);
      alb = mix(alb, vec3(0.32), bolt) * (1.0 - 0.9 * cut);
      gloss = mix(0.22, 0.7, tr) * (1.0 - cut);
      ao = 0.9;
    } else if (h.kind == 5.0) {
      // a roller: round, whatever its box says
      float z = (p.z - 0.7 * floor(p.z / 0.7 + 0.5)) / 0.05;
      n = normalize(vec3(0.0, sqrt(max(1.0 - z * z, 0.05)), z));
      alb = vec3(0.16);
      gloss = 0.6;
      ao = 0.35 + 0.5 * smoothstep(0.24, 0.12, q.x);
    }
  }
  return light(p, rd, n, alb, gloss, ao);
}

// distance to a ring open at one end, both ends round; p.y points at its middle
float arcRing(vec2 p, float R) {
  const vec2 sc = vec2(0.954, 0.300);
  p.x = abs(p.x);
  return sc.y * p.x > sc.x * p.y ? length(p - sc * R) : abs(length(p) - R);
}

// the cap of a joint, d the bone it turns with: machined ring, six bolts, a light
vec3 cap(vec2 r, vec2 d, float R, float px, inout vec3 alb, inout float gloss) {
  vec2 u = vec2(d.x * r.y - d.y * r.x, -dot(r, d));
  float l = length(u);
  float a = (fract(atan(u.y, u.x) / TAU * 6.0) - 0.5) * TAU / 6.0;
  float bolt = length(l * vec2(cos(a), sin(a)) - vec2(R * 0.85, 0.0));
  alb = mix(alb, vec3(0.03), bar(bolt, R * 0.085, px) * 0.8 + 0.8 * bar(l - R * 0.36, R * 0.022, px));
  alb = mix(alb, vec3(0.42), bar(bolt, R * 0.055, px));
  alb *= 1.0 + 0.7 * smoothstep(R * 0.36, R * 0.30, l) + 0.25 * sin(l * 900.0 / (1.0 + px * 900.0)) * smoothstep(0.004, 0.001, px);
  gloss = mix(gloss, 0.7, bar(bolt, R * 0.055, px));
  return vec3(bar(arcRing(u, R * 0.66), R * 0.055, px));
}

// id: station * 2 + 1 (right arm) or + 2 (left arm)
vec3 shade(vec3 ro, vec3 rd, float t, int id) {
  vec3 p = ro + rd * t;
  float px = gPx * t;
  float e = 0.0012 + 0.7 * px;                // a normal as wide as the pixel does not shimmer
  vec2 k = vec2(1.0, -1.0);
  int i = (id - 1) / 2;
  float s = id - 1 - i * 2 == 0 ? 1.0 : -1.0;
  vec2 yw = gYaw[i];
  pick(i);
  vec3 q = inPlane(vec3(s * p.x - BX, p.y, p.z - float(i) * S - s * SPLIT), yw);
  vec3 n = normalize(k.xyy * arm(q + k.xyy * e) + k.yyx * arm(q + k.yyx * e) +
                     k.yxy * arm(q + k.yxy * e) + k.xxx * arm(q + k.xxx * e));
  float ao = 0.4 + 0.6 * clamp(arm(q + n * 0.12) / 0.12, 0.0, 1.0);
  vec3 alb = vec3(0.055);                     // black paint
  float gloss = 0.34;
  vec3 emi = vec3(0.0);
  vec2 rs = q.xy - SH, re = q.xy - cEl, rw = q.xy - cWr;
  float k0 = length(rs), k1 = length(re), k2 = length(rw);
  vec2 b1 = (cEl - SH) / L1, b2 = (cWr - cEl) / L2;
  if (min(k0 - 0.25, min(k1 - 0.165, k2 - 0.095)) > 0.004) {
    // a coloured sleeve on each bone, a band round the pedestal
    float sl = 0.0, x = 0.0, v = 1.0, h = 1.0, L = 1.0;
    if (bone(q, SH, cEl, L1, 0.165, 0.115, 0.115) < 0.02) {
      x = dot(rs, b1); v = b1.x * rs.y - b1.y * rs.x; L = L1;
      h = mix(0.165, 0.115, x / L1);
      sl = bar(x / L1 - 0.66, 0.12, px);
    } else if (bone(q, cEl, cWr, L2, 0.125, 0.07, 0.08) < 0.02) {
      x = dot(re, b2); v = b2.x * re.y - b2.y * re.x; L = L2;
      h = mix(0.125, 0.07, x / L2);
      sl = bar(x / L2 - 0.38, 0.10, px);
    } else if (q.y < 0.62) sl = bar(q.y - 0.44, 0.05, px);
    else { alb = vec3(0.26); gloss = 0.5; }                         // tool: bare metal
    alb = mix(alb, uColor1 * 0.55, sl);
    if (L != 1.0) {
      // the lightening slot milled in the flank: dark floor, a lit lower lip
      vec2 g = abs(vec2(x - 0.5 * L, v)) - vec2(0.5 * L - 0.30, 0.0);
      float d = length(vec2(max(g.x, 0.0), g.y)) - h * 0.36;
      float flank = smoothstep(0.7, 0.95, abs(n.z));
      alb *= 1.0 - 0.75 * flank * smoothstep(px, -px, d);
      ao *= 1.0 - 0.6 * flank * smoothstep(px, -px, d);
      alb += 0.16 * flank * bar(d, 0.005, px) * step(v * sign(n.z), 0.0);
    }
  } else {
    alb = vec3(0.10);
    gloss = 0.42;
    float face = smoothstep(0.75, 0.95, abs(n.z));
    if (face > 0.0) {
      // status lights: an arc on the cap of every joint, turning with the bone
      vec3 led = k0 < 0.254 ? cap(rs, b1, 0.25, px, alb, gloss)
               : k1 < 0.169 ? cap(re, b2, 0.165, px, alb, gloss) : vec3(bar(k2, 0.030, px));
      emi = mix(uColor3, vec3(1.0), 0.35 * uBassHit) * led * face * (0.9 + 0.8 * uMid + 0.5 * uBassHit);
    }
  }
  n = vec3(s * (n.x * yw.x - n.z * yw.y), n.y, n.z * yw.x + n.x * yw.y);
  return light(p, rd, n, alb, gloss, ao) + emi;
}

vec3 surface(vec3 ro, vec3 rd, Hit h) {
  vec3 c = h.kind > 9.0 ? shade(ro, rd, h.t, int(h.kind) - 10) : shadeCage(ro, rd, h);
  return c * exp(-0.055 * max(h.t - 4.0, 0.0));
}

// A shower thrown at once from q = 0, in polar cells: one spark each, so a
// thick jet costs the same as a thin one. q is in metres on the screen plane.
vec2 spray(vec2 q, float T, float seed, vec2 jet, float px, float dens) {
  const float V = 2.6, N = 60.0;
  // undo the fall: a point of the trail at distance r was passed at about r / V
  float back = T * (1.0 - exp(-length(q) / (V * T)));
  q.y += 4.0 * back * back;
  float r = length(q);
  if (r > 1.2 * V * T || r < 0.02) return vec2(0.0);
  float a = atan(q.y, q.x) / TAU * N;
  float id = floor(a);
  vec3 h = fract(sin((id + seed) * vec3(12.9898, 78.233, 37.719)) * 43758.5453);
  float v = V * (0.30 + 0.90 * h.x * h.x);
  float thrown = smoothstep(-0.35, 0.95, dot(q / r, jet));
  if (h.y > dens * (0.10 + 0.90 * thrown)) return vec2(0.0);
  float head = v * T, tail = v * max(T - 0.13, 0.0);
  float ds = abs(fract(a) - 0.5 - 0.5 * (h.z - 0.5)) * TAU / N * r;
  float u = clamp((r - tail) / max(head - tail, 1e-3), 0.0, 1.0);
  float w = max(0.0035, 0.55 * px);
  float line = smoothstep(w + px, w - px, ds) + 0.09 * exp(-ds / w * 0.3);
  line *= u * u * smoothstep(head + 1.5 * px, head - 1.5 * px, r) * smoothstep(0.02, 0.08, r);
  return vec2(line * (1.0 - smoothstep(0.45, 1.0, T / (0.22 + 0.42 * h.z))), T / 0.5);
}

// two hits on one face
bool same(Hit a, Hit b, vec3 rd) {
  if (a.kind != b.kind) return false;
  if (a.kind < 0.0) return true;
  float dt = abs(a.t - b.t);
  return a.kind > 9.0 ? dt < 0.04 : dot(a.n, b.n) > 0.5 && dt * abs(dot(rd, a.n)) < 0.02;
}

vec2 project(vec3 p, vec3 ro, mat3 cam, float f, out float z) {
  vec3 q = (p - ro) * cam;
  z = q.z;
  return q.xy * f / max(q.z, 0.05);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float asp = uResolution.x / uResolution.y;
  // a narrow frame steps back until both arms are in
  gTall = smoothstep(1.2, 0.65, asp);
  float fit = max(1.0, mix(1.36, 1.55, gTall) / asp);
  uv *= fit;
  float F = 1.36;
  gPx = fit / (uResolution.y * F);

  float k = smoothstep(0.03, 0.3, uEnergy);
  gLamp = 0.80 + 0.07 * k + 0.25 * uBassHit;
  for (int i = 0; i < 3; i++) solve(i, k);
  float b8 = mod(uBeatClock, 8.0);
  float adv = smoothstep(1.0, 2.0, b8);
  gSlide = S * adv;
  gIncoming = mix(-7.5, 0.0, adv);

  // the camera breathes round the line, low enough to look up at the V
  float cs = mod(uBeatClock, 64.0) * TAU / 64.0;
  vec3 ro = vec3(0.85 * sin(cs), 1.42 + 0.2 * sin(cs * 2.0 + 1.0), -4.9 + 0.35 * cos(cs));
  vec3 ta = vec3(0.10 * sin(cs), 1.50, 1.5);
  // a tall frame looks from the gantry: the line climbs the picture
  ro.y += 1.55 * gTall;
  ta.y -= 0.65 * gTall;
  vec3 cw = normalize(ta - ro);
  vec3 cu = normalize(cross(vec3(0.0, 1.0, 0.0), cw));
  mat3 cam = mat3(cu, cross(cw, cu), cw);
  uv.y += 0.006 * uBassHit;
  vec3 rd = cam * normalize(vec3(uv, F));

  float tf = rd.y < -0.0005 ? -ro.y / rd.y : 1e5;
  float tmax = min(tf, 19.0);
  // two rays first, and the other two only where those disagree: an edge
  vec3 rs[4];
  Hit hs[4];
  for (int m = 0; m < 4; m++) {
    vec2 o = m == 0 ? vec2(-0.125, -0.375) : m == 1 ? vec2(0.125, 0.375) : m == 2 ? vec2(0.375, -0.125) : vec2(-0.375, 0.125);
    rs[m] = rd + (cam[0] * o.x + cam[1] * o.y) * gPx;
    hs[m] = Hit(tmax, -1.0, vec3(0.0));
  }
  bool steel;
  {
    vec2 ird = 1.0 / (rd.xy + vec2(1e-6));
    vec2 a = (vec2(-0.62, 0.05) - ro.xy) * ird, b = (vec2(0.62, 1.09) - ro.xy) * ird;
    vec2 lo = min(a, b), hi = max(a, b);
    steel = max(max(lo.x, lo.y), 0.3) < min(min(hi.x, hi.y), tmax);
  }
  vec3 os[6];                                          // the eye in each arm's plane
  bvec3 on[6];
  for (int i = 0; i < 3; i++) {
    vec2 yw = gYaw[i];
    pick(i);
    vec2 tl = cWr + cTd * TOOL;
    for (int j = 0; j < 2; j++) {
      float s = j == 0 ? 1.0 : -1.0;
      vec3 o = inPlane(vec3(s * ro.x - BX, ro.y, ro.z - float(i) * S - s * SPLIT), yw);
      vec3 d = inPlane(vec3(s * rd.x, rd.yz), yw);
      float iz = 1.0 / max(d.z, 0.05);                 // every arm faces the camera
      float t0 = (-0.41 - o.z) * iz, t1 = (0.41 - o.z) * iz;
      vec2 m = o.xy + d.xy * (0.5 * (t0 + t1));
      float sweep = length(d.xy) * 0.5 * (t1 - t0);
      // the arm itself is thinner than the turntable
      float thin = sweep * 0.6;
      on[i * 2 + j] = bvec3(seg2(m, vec2(0.0), SH) < 0.42 + sweep,
                            seg2(m, SH, cEl) < 0.27 + thin,
                            min(seg2(m, cEl, cWr) - 0.19, seg2(m, cWr, tl) - 0.12) < thin);
      os[i * 2 + j] = o;
    }
  }
  bool plain = false;
  for (int pass = 0; pass < 2; pass++) {
    for (int n = pass * 2; n < pass * 2 + 2; n++) {
      if (steel) cages(ro, rs[n], hs[n]);
      for (int a = 0; a < 6; a++) {
        if (!any(on[a])) continue;
        int i = a / 2;
        pick(i);
        float s = a == i * 2 ? 1.0 : -1.0;
        float t = hitArm(os[a], inPlane(vec3(s * rs[n].x, rs[n].yz), gYaw[i]), on[a]);
        if (t < hs[n].t) hs[n] = Hit(t, float(11 + a), vec3(0.0));
      }
    }
    plain = same(hs[0], hs[1], rd);
    if (plain) break;
  }
  // whatever they found, sorted into two surfaces and the room
  Hit ha = Hit(tmax, -1.0, vec3(0.0)), hb = ha;
  vec3 ra = rd, rb = rd;
  float wa = 0.0, wb = 0.0;
  if (plain && hs[0].kind >= 0.0) { ha = hs[0]; ra = rs[0]; wa = 1.0; }
  for (int m = 0; m < 4 && !plain; m++) {
    Hit h = hs[m];
    if (h.kind < 0.0) continue;
    if (wa == 0.0) { ha = h; ra = rs[m]; wa = 0.25; }
    else if (same(h, ha, rd)) wa += 0.25;
    else if (wb == 0.0) { hb = h; rb = rs[m]; wb = 0.25; }
    else if (h.kind == hb.kind) wb += 0.25;
    else wa += 0.25;
  }

  vec3 col;
  float end = tmax;
  if (wa + wb > 0.99) {
    col = vec3(0.0);
  } else if (tf < 19.0) {
    // painted concrete, a little wet: the tubes and the arcs smear on it
    vec3 p = ro + rd * tf;
    vec3 r = vec3(rd.x, -rd.y, rd.z);
    float g = noise(p.xz * 2.3) * 0.6 + noise(p.xz * 7.0) * 0.4;
    r = normalize(r + vec3((noise(p.xz * 9.0 + 3.0) - 0.5) * 0.02, 0.0, 0.0));
    float fre = 0.10 + 0.6 * pow(1.0 - abs(rd.y), 5.0);
    // contact shade: the turntables and the skid
    float zs = p.z - S * clamp(floor(p.z / S + 0.5), 0.0, 2.0);
    float ab = length(vec2(abs(p.x) - BX, zs - sign(p.x) * SPLIT)) - 0.36;
    float sh = smoothstep(-0.05, 0.45, ab) * (0.35 + 0.65 * smoothstep(0.4, 0.95, abs(p.x)));
    col = hall(p, r, 0.02) * fre * (0.5 + 0.7 * g);
    vec3 lit = vec3(0.0);
    for (int m = 0; m < 3; m++) for (int j = 0; j < 2; j++) {
      vec3 L = gTip[m] * vec3(j == 0 ? 1.0 : -1.0, 1.0, 1.0) - p;
      float d2 = dot(L, L);
      lit += gArc[m] * L.y / (sqrt(d2) * (0.3 + d2));
    }
    col += arcTint() * lit * 0.10 * (0.45 + 0.7 * g) * (0.25 + 0.75 * sh);
    col += haze(p, r, 12.0, false) * fre * 1.6;
    // safety line along both sides of the cell
    float ln = bar(abs(p.x) - 2.35, 0.05, gPx * tf * 1.5);
    col += uColor1 * ln * (0.03 * gLamp + 0.22 * lit) * (0.5 + g);
    col += uColor2 * 0.012 * gLamp * sh;
  } else {
    col = hall(ro, rd, 0.0);
    // sheet steel cladding: the arcs flash it, ribs and all
    vec3 w = gWall;
    float u = w.y > CEIL - 0.01 ? w.z : w.z > WALL - 0.01 ? w.x : w.z;
    float pu = gPx * length(w - ro) * 6.0;
    float rib = mix(0.35 + 0.65 * smoothstep(0.10, 0.10 + pu, abs(fract(u * 1.6) - 0.5)), 0.87, clamp(pu, 0.0, 1.0));
    vec3 c = w - vec3(0.0, 1.8, 0.5 * S);
    col += arcTint() * rib * (gArc[0] + gArc[1] + gArc[2]) * 0.75 / (6.0 + dot(c, c));
  }
  col *= exp(-0.055 * max(end - 4.0, 0.0));
  if (wa > 0.0) {
    col *= 1.0 - wa - wb;
    col += wa * surface(ro, ra, ha);
    if (wb > 0.0) col += wb * surface(ro, rb, hb);
    end = mix(end, wb > 0.0 ? (ha.t * wa + hb.t * wb) / (wa + wb) : ha.t, wa + wb);
  }

  col += haze(ro, rd, end, true);
  col += uColor2 * 0.006 * gLamp * smoothstep(3.0, 18.0, end) * smoke;

  // ---- the arcs themselves: a white core, a four pointed star, the shower ----
  float dens = clamp(sparks, 0.0, 2.0) * (0.5 + 0.9 * uHigh);
  float ppx = fit / uResolution.y;
  for (int i = 0; i < 3; i++) {
    for (int j = 0; j < 2; j++) {
      float sd = j == 0 ? 1.0 : -1.0;
      vec3 L = gTip[i] * vec3(sd, 1.0, 1.0);
      L.z += sd * SPLIT;
      float z;
      vec2 q = uv - project(L, ro, cam, F, z);
      float seen = smoothstep(-0.25, -0.1, end - z);
      float sz = 4.6 / z;
      float I = gArc[i];
      vec2 aq = abs(q) / sz;
      float r = length(aq);
      if (r < 0.45 || (r < 0.8 && min(aq.x, aq.y) < 0.03)) {
        float star = exp(-aq.y * 190.0 - aq.x * 9.0) + exp(-aq.x * 190.0 - aq.y * 9.0);
        float core = exp(-r * r * 2600.0);
        col += arcTint() * (star * 0.9 * I + core * 2.6 * min(I * 1.5, 1.6)) * mix(0.06, 1.0, seen);
        col += uColor1 * exp(-r * 13.0) * 0.16 * I * smoothstep(0.45, 0.2, r) * mix(0.4, 1.0, seen);
      }

      float pw = k * (0.6 + 0.8 * uBassHit + 0.4 * uHigh);
      float age = gPh[i];
      if (pw < 0.01 || age > 0.92 || dens <= 0.0) continue;
      vec3 o2 = gDst[i] * vec3(sd, 1.0, 1.0);
      o2.z += sd * SPLIT;
      float reach = age * 0.75;
      vec3 e1 = (o2 - ro) * cam;
      if (length(uv - e1.xy * F / e1.z) > 3.15 * reach * (1.0 + 1.3 * reach) * F / e1.z) continue;
      vec2 jet = gJet[i] * vec2(sd, 1.0);
      // two throws once the tip has arrived (it leaves with the beat), and the first one again off the steel below
      float gone = length(gSrc[i] - gDst[i]) > 0.1 ? 0.20 : 0.0;
      for (int m = 0; m < 3; m++) {
        float late = gone + (m == 1 ? 0.12 : 0.0);
        float T = (age - late) * 0.75;
        if (T <= 0.0) continue;
        vec2 g = uv * e1.z / F - e1.xy;
        if (dot(g, g) > 9.8 * T * T * (1.0 + 2.6 * T)) continue;
        if (m == 2) {
          // mirror of the fall, flattened: what lost half its bounce
          float drop = o2.y - (abs(o2.x) < 0.7 ? 1.07 : 0.0) + 0.02;
          if (g.y < -drop) continue;
          g.y = -drop - (g.y + drop) * 2.2;
        }
        vec2 sp = spray(g, T, gBeat[i] * 47.0 + float(i) * 131.0 + sd * 17.0 + float(m) * 77.0, jet, ppx * e1.z / F, dens * (1.0 - 0.8 * (late - gone)));
        col += mix(vec3(1.0), uColor1, clamp(sp.y * 1.1 - 0.15, 0.0, 0.8)) * sp.x * pw * 3.0 * smoothstep(-0.4, 0.0, end - e1.z);
      }
    }
  }

  col *= 1.0 - 0.30 * smoothstep(0.35, 1.1, length(uv / fit * vec2(min(1.0, 1.4 / asp), 1.0)));
  col = col / (1.0 + 0.22 * max(col.r, max(col.g, col.b)));
  col += (hash21(gl_FragCoord.xy + fract(uBeatClock) * 61.0) - 0.5) / 300.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
