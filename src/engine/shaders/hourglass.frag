precision highp float;

uniform float uTime;
uniform float uBass;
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

uniform float tiers;
uniform float twist;
uniform float gap;
uniform float dust;

// Clessidra: two concrete ziggurats, one standing on the floor and one hanging
// from the ceiling, point against point, with a disc of light pinched between
// the tips. The tiers are at most 18 turned boxes, so the ray meets them in
// closed form: exact edges and room for four samples a pixel, where a march
// would graze the steps. A quarter turn maps a square onto itself, so every
// move ends where it began and the cycle closes with no state.
// Beat: one tier at a time, tip to base, turns 90 degrees and locks; its twin
// turns the other way. Silence: the same turns, slow and soft. Last 4 beats of every 32: all of them, in canon, a
// helix. Kick: the tips clash and the blade of light shoots out sideways.
// Mids: the seams between the tiers. Hats: the motes in the backlight.
// Every light but the disc is horizontal: no tier can shadow another one.

const float PI = 3.14159265;
const int MAXN = 9;
const float HGT = 1.04;    // height of one ziggurat
const float CAM = 4.3;

float gN, gW0, gDW, gH, gG, gR, gSeam, gBand, gKick, gLamp;
vec2 gCS[MAXN];            // cos, sin of each tier of the upper half

float hash21(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

float width(float i) { return gW0 + gDW * i; }
vec2 turn(vec2 p, vec2 cs) { return vec2(cs.x * p.x + cs.y * p.y, cs.x * p.y - cs.y * p.x); }

// 0..1, heavy start and a small overshoot: the block passes its seat and locks back
float lock(float x) { x = x * x * (2.0 - x) - 1.0; return 1.0 + x * x * (2.3 * x + 1.3); }

void setup() {
  float k = smoothstep(0.03, 0.3, uEnergy);
  float asp = uResolution.x / uResolution.y;
  gKick = clamp(uBassHit, 0.0, 1.0) * k;
  gN = floor(clamp(tiers, 5.0, 9.0) + 0.5);
  // the hourglass follows the frame: slender on a tall screen, broad on a wide one
  float fit = clamp(asp / 1.78, 0.46, 1.6);
  gW0 = 0.15 * mix(1.0, fit, 0.6);
  gDW = (1.26 * fit - gW0) / (gN - 1.0);
  gH = HGT / gN;
  gG = mix(0.03, 0.085, clamp(gap, 0.0, 2.0) * 0.5) * (1.0 + 0.10 * sin(uTime * 0.9) * (1.0 - k)) * (1.0 - 0.72 * gKick);
  gR = 0.30 * mix(1.0, fit, 0.5) + 0.16 * gKick;
  gLamp = 0.62 + 0.10 * sin(uTime * 0.9) * (1.0 - k) + 0.35 * k * uBass + 1.15 * gKick;
  gSeam = 0.035 + 0.17 * uMid * k;

  float b = mod(uBeatClock, 32.0);
  float bi = floor(b), bp = b - bi;
  gBand = bp * (gN + 4.0) - 2.5;   // off the tower at both ends of the beat
  // the turns are always whole, only their pace follows the music: a turn cut
  // short by a low level would have to snap back on the next beat
  float span = mix(2.0, 0.8, k), hx = mix(20.0, 28.0, k);
  for (int i = 0; i < MAXN; i++) {
    float f = float(i);
    float b0 = f + floor((b - f) / gN) * gN;       // the beat of its last turn
    float x = b0 < 0.0 || b0 > 27.5 ? 0.0 : min((b - b0) / span, 1.0);
    float a = 0.5 * PI * mix(x * x * (3.0 - 2.0 * x), lock(x), k);
    x = clamp((b - hx - f * 1.6 / gN) / (30.4 - hx), 0.0, 1.0);
    a += PI * x * x * (3.0 - 2.0 * x);
    // the standing twist: slow, wrings the two towers one against the other
    a += twist * k * 0.055 * f * sin(uTime * 0.11);
    gCS[i] = vec2(cos(a), sin(a));
  }
}

// nearest tier. id = tier, sd = +1 upper / -1 lower, n = normal in the tier's own frame
// edge = 1 when some box outline runs within `aa` (world size of a pixel per unit t)
float trace(vec3 ro, vec3 rd, float aa, out float id, out float sd, out vec3 n, out float edge) {
  float best = 1e5;
  id = -1.0; sd = 1.0; n = vec3(0.0);
  float iy = 1.0 / rd.y, lo = sign(rd.y);
  edge = 0.0;
  // Along the ray |y| only grows once past y = 0: the tiers come in order, the
  // first one hit is the nearest. s = 0: the bit of the other half before that
  for (int s = 0; s < 2; s++) {
    float sg = s == 0 ? -lo : lo;
    if (s == 0 && ro.y * lo >= -gG) continue;
    for (int i = 0; i < MAXN; i++) {
      float f = float(i);
      if (f >= gN || id >= 0.0) break;
      if (s == 0 && gG + f * gH > abs(ro.y)) break;
      vec2 cs = vec2(gCS[i].x, gCS[i].y * sg);
      vec2 o = turn(ro.xz, cs), d = turn(rd.xz, cs);
      d += vec2(lessThan(abs(d), vec2(1e-6))) * 2e-6;
      vec3 inv = vec3(1.0 / d.x, iy, 1.0 / d.y);
      vec3 a = vec3(-o.x, sg * (gG + (f + 0.5) * gH) - ro.y, -o.y) * inv;
      inv = abs(inv);
      vec3 e = inv * vec3(width(f), gH * 0.5, width(f));
      vec3 t0 = a - e, t1 = a + e, m = aa * CAM * inv;
      float tn = max(t0.x, max(t0.y, t0.z)), tf = min(t1.x, min(t1.y, t1.z));
      vec3 g0 = t0 - m, g1 = t1 + m, s0 = t0 + m, s1 = t1 - m;
      if (max(g0.x, max(g0.y, g0.z)) < min(g1.x, min(g1.y, g1.z)) &&
          max(s0.x, max(s0.y, s0.z)) >= min(s1.x, min(s1.y, s1.z))) edge = 1.0;
      if (tn < tf && tn > 0.0) {
        best = tn; id = f; sd = sg;
        n = tn == t0.x ? vec3(-sign(d.x), 0.0, 0.0) : tn == t0.y ? vec3(0.0, -lo, 0.0) : vec3(0.0, 0.0, -sign(d.y));
      }
    }
  }
  return best;
}

// how much of the disc is seen past tier j from p: the line from the rim of
// the disc to p, compared in square radius with the step at its own height
float past(vec3 p, int j, float soft) {
  float f = float(j);
  float d = gG + f * gH, y = abs(p.y);
  if (f >= gN || y <= d) return 1.0;
  vec2 q = abs(turn(p.xz, vec2(gCS[j].x, gCS[j].y * sign(p.y))));
  float m = max(q.x, q.y);
  float r = 0.75 * gR;
  return smoothstep(-soft, soft, r + (m - r) * d / y - width(f));
}

// concrete in face coordinates: boards, formwork joints, tie holes, streaks
float concrete(vec2 uv, float seed, float aa) {
  float board = uv.y / gH * 4.0;
  float c = 0.80 + 0.22 * (hash21(vec2(floor(board), seed)) - 0.5) * (1.0 - smoothstep(0.01, 0.03, aa));
  c *= 0.74 + 0.52 * noise(uv * vec2(6.0, 5.0) + seed * 7.1);
  c *= 0.86 + 0.28 * noise(uv * vec2(46.0, 60.0) + seed) ;
  // water runs down from the edge, narrow and long
  float run = noise(vec2(uv.x * 30.0 + seed * 3.0, uv.y * 2.2));
  c *= 1.0 - 0.42 * smoothstep(0.55, 0.9, run);
  float px = uv.x + 0.13 * (hash21(vec2(seed, 4.0)) - 0.5);
  float u = abs(fract(px / 0.34) - 0.5) * 0.34;
  c *= 1.0 - 0.65 * (1.0 - smoothstep(0.0028, 0.0028 + aa + 0.001, u)) * min(1.0, 0.006 / aa);
  vec2 hole = vec2(abs(abs(fract(px / 0.34) - 0.5) * 0.34 - 0.085), uv.y - gH * 0.5);
  c *= 1.0 - 0.8 * (1.0 - smoothstep(0.0075 - aa, 0.0075 + aa, length(hole)));
  return c;
}

void main() {
  setup();
  vec2 res = uResolution;
  float az = 0.62 + 0.30 * sin(uTime * 0.043);
  float cy = 0.10 * sin(uTime * 0.061 + 0.8);
  vec3 ro = vec3(sin(az) * CAM, cy, cos(az) * CAM);
  vec3 fw = -normalize(ro);
  vec3 rt = normalize(vec3(-fw.z, 0.0, fw.x));
  vec3 up = cross(rt, fw);
  vec3 hf = normalize(vec3(fw.x, 0.0, fw.z));

  // lights, all horizontal but the disc
  vec3 keyL = normalize(-rt * 0.86 - hf * 0.42);
  vec3 rimL = normalize(rt * 0.92 + hf * 0.30);
  float k = smoothstep(0.03, 0.3, uEnergy);
  vec3 lampC = mix(uColor1, vec3(1.0), 0.45);
  vec3 keyC = mix(uColor1, vec3(1.0), 0.75) * (0.20 + 0.10 * k);
  vec3 rimC = uColor2 * (0.75 + 0.45 * k * uBass + 0.5 * gKick);
  float floorY = gG + HGT;

  vec3 col = vec3(0.0);
  float tAvg = 0.0, cnt = 0.0;
  // one sample, and three more only where an outline crosses the pixel
  for (int s = 0; s < 4; s++) {
    vec2 o = s == 0 ? vec2(0.125, 0.375) : s == 1 ? vec2(-0.375, 0.125) : s == 2 ? vec2(0.375, -0.125) : vec2(-0.125, -0.375);
    vec2 uv = (gl_FragCoord.xy + o - 0.5 * res) / res.y;
    vec3 rd = normalize(fw * 2.15 + rt * uv.x + up * uv.y);
    if (abs(rd.y) < 1e-5) rd.y = 1e-5;
    float id, sd, edge; vec3 n;
    float t = trace(ro, rd, 0.9 / (2.15 * res.y), id, sd, n, edge);
    float tp = ((rd.y > 0.0 ? floorY : -floorY) - ro.y) / rd.y;
    vec3 c = vec3(0.0);
    if (t < tp) {
      vec3 p = ro + rd * t;
      vec2 cs = gCS[int(id)]; cs.y *= sd;
      vec2 q = turn(p.xz, cs);
      float w = width(id);
      float v = abs(p.y) - gG - id * gH;              // 0 at the side of the tips
      float aa = t / (2.15 * res.y);
      float band = exp(-(id - gBand) * (id - gBand) * 0.9) * k;
      vec3 toL = -p;
      float r2 = dot(toL, toL);
      vec3 disc = lampC * gLamp / (0.05 + r2);
      if (n.y == 0.0) {
        // riser
        float uu = abs(n.x) > 0.5 ? q.y * n.x : -q.x * n.z;
        // same casting on the four faces: after a quarter turn the angle starts
        // again from zero, and a face of its own would swap texture there
        float seed = id * 3.0 + sd * 40.0 + 60.0;
        float alb = concrete(vec2(uu, v), seed, aa);
        vec3 wn = vec3(cs.x * n.x - cs.y * n.z, 0.0, cs.x * n.z + cs.y * n.x);
        float ed = min(w - abs(uu), min(v, gH - v));  // chamfer: worn, catches light
        if (min(w - abs(uu), v) < aa) edge = 1.0;
        float cham = 1.0 - smoothstep(0.004, 0.008 + aa, ed);
        float kd = max(dot(wn, keyL), 0.0), rl = max(dot(wn, rimL), 0.0);
        float ao = 0.35 + 0.65 * smoothstep(0.0, 0.5, (gH - v) / gH);
        // both lamps stand close to the outer corners: the light dies along the
        // face toward the viewer and tier by tier toward the slabs
        float sx = dot(p, rt) / w;
        float fall = mix(1.0, 0.42, id / (gN - 1.0));
        vec3 l = keyC * kd * ao * fall * (0.28 + 1.25 * smoothstep(0.1, -1.25, sx));
        l += rimC * rl * ao * fall * (0.10 + 1.0 * smoothstep(-0.1, 1.25, sx) * smoothstep(-0.1, 1.25, sx));
        // tips stand inside the disc: it wraps their sides
        float wrap = smoothstep(gR * 1.25, gR * 0.35, w);
        l += disc * (0.36 - 0.26 * gKick) * wrap * exp(-v / gH * 1.6 - abs(p.y) * 3.4);
        l += lampC * band * 0.85 * exp(-v / gH * 2.2);
        c = alb * l * (1.0 + 1.1 * cham);
        // the seam it stands on, open toward the next tier
        float so = gSeam * gH * 0.5;
        float sv = gH - v;
        float core = 1.0 - smoothstep(so - aa, so + aa, sv);
        float open = (0.22 + 1.5 * uMid * k + 1.2 * band) * (0.35 + 1.1 * noise(vec2(uu * 5.0 + seed, uTime * 0.25)));
        c = mix(c, uColor3 * open * (0.55 + 0.45 * smoothstep(0.0, so, sv)), core * min(1.0, 2.0 * so / aa));
        c += alb * uColor3 * open * 0.30 * exp(-max(sv - so, 0.0) / (0.14 * gH + so)) * (1.0 - core);
      } else {
        // tread, seen toward the light; its own back is never visible
        float alb = concrete(abs(q.x) > abs(q.y) ? vec2(q.y * sign(q.x), abs(q.x)) : vec2(-q.x * sign(q.y), abs(q.y)), id + sd * 11.0 + 20.0, aa * 3.0);
        // the four sides are cast apart: a mitre joint where the boards turn
        float mw = 0.004 + aa / max(abs(rd.y), 0.08);
        alb *= 1.0 - 0.6 * min(1.0, 0.006 / mw) * (1.0 - smoothstep(0.3 * mw, mw, abs(abs(q.x) - abs(q.y)) * 0.707));
        float vis = 1.0, ao = 1.0;
        if (w - max(abs(q.x), abs(q.y)) < aa / abs(rd.y)) edge = 1.0;
        int ii = int(id);
        vec3 spill = vec3(0.0);
        if (ii > 0) {
          vis = past(p, ii - 1, 0.05);
          if (ii > 2) vis *= past(p, ii / 2, 0.08);
          vec2 cp = gCS[ii - 1]; cp.y *= sd;
          vec2 q1 = abs(turn(p.xz, cp)) - width(id - 1.0);
          float dd = length(max(q1, 0.0));
          ao = 0.3 + 0.7 * smoothstep(0.0, 0.10, dd);
          float b1 = exp(-(id - 1.0 - gBand) * (id - 1.0 - gBand) * 0.9) * k;
          spill = uColor3 * (0.22 + 1.5 * uMid * k + 1.2 * b1) * 0.5 * exp(-dd * 22.0);
        }
        float nl = abs(p.y) / sqrt(r2);
        c = alb * (disc * (0.25 + nl) * (0.12 + 0.88 * vis) * 0.5 * ao + spill + keyC * 0.12 * ao);
      }
    } else {
      // slabs: floor and ceiling run to the horizon
      t = tp;
      vec3 p = ro + rd * t;
      float r2 = dot(p, p);
      float aa = t / (2.15 * res.y) / max(abs(rd.y), 0.02);
      vec2 g = abs(fract(p.xz / 1.1) - 0.5) * 1.1;
      float line = 1.0 - smoothstep(0.006, 0.006 + aa, min(g.x, g.y));
      float rough = 0.6 + 0.8 * noise(p.xz * 2.3);
      float alb = rough * (1.0 - 0.6 * line * min(1.0, 0.02 / aa));
      vec3 rr = vec3(rd.x, -rd.y, rd.z);
      // wet concrete: the mirrored ray against the disc and the backlight
      float tc = max(-dot(p, rr), 0.0);
      vec3 cl = p + rr * tc;
      float spec = exp(-dot(cl.xz, cl.xz) * 1.8 - cl.y * cl.y * 7.0);
      c = alb * lampC * gLamp * 0.16 / (0.6 + r2 * r2 * 0.4) + lampC * gLamp * spec * 0.20 * rough;
      c += uColor2 * 0.05 * rough * pow(max(dot(rd, normalize(hf + rt * 0.15)), 0.0), 30.0);
      c *= exp(-t * 0.10);
    }
    col += c;
    tAvg += min(t, 14.0);
    cnt += 1.0;
    if (s == 0 && edge < 0.5) break;
  }
  col /= cnt; tAvg /= cnt;

  // ---- the air: disc light caught in the haze, cut by the steps ----
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / res.y;
  vec3 rd = normalize(fw * 2.15 + rt * uv.x + up * uv.y);
  float dk = clamp(dust, 0.0, 2.0);
  float tc = -dot(ro, rd);
  vec3 cl = ro + rd * tc;
  float h = sqrt(dot(cl, cl) + 0.004);
  float a0 = atan(-3.0, h), a1 = atan(min(tAvg - tc, 3.0), h);
  float jit = ign(gl_FragCoord.xy), sum = 0.0;
  // the haze in front of the near faces is thin: fade it out and skip the walk
  float open = smoothstep(CAM - 0.05, CAM + 0.3, tAvg);
  for (int i = 0; i < 12; i++) {
    if (open <= 0.0) break;
    float th = mix(a0, a1, (float(i) + jit) / 12.0);
    vec3 p = ro + rd * (tc + h * tan(th));
    sum += past(p, 1, 0.06) * past(p, 3, 0.10) * exp(-1.1 * length(p));
  }
  // equiangular samples: the 1/r^2 is already in the spacing
  float vol = sum / 12.0 * (a1 - a0) / h * open;
  // uneven haze: the glow breaks into shafts that turn very slowly
  vec2 sd2 = (uv + 1e-4) / length(uv + 1e-4);
  float shaft = noise(sd2 * 7.0 + 20.0 + 3.0 * sin(uTime * 0.05)) * noise(sd2 * 17.0 + 60.0 - 5.0 * sin(uTime * 0.037));
  col += lampC * gLamp * dk * 0.05 * vol * mix(1.0, 0.25 + 2.6 * shaft, smoothstep(0.03, 0.2, length(uv)));

  // backlight: a low sun of haze behind the waist
  float far = smoothstep(CAM, CAM + 2.5, tAvg);
  float asp2 = res.x / res.y / 1.78;
  vec2 bq = uv - vec2(0.06, 0.0);
  float back = exp(-dot(bq, bq) * 5.0) * 0.10 + 0.16 * exp(-abs(uv.y) * 14.0) * exp(-bq.x * bq.x * 2.2 / max(1.0, asp2 * asp2));
  col += uColor2 * back * far * dk * (0.75 + 0.5 * uBass * k + 0.7 * gKick);

  // ---- the disc itself, a thin slab seen edge on, and its blade ----
  float txz = dot(ro.xz, ro.xz) / -dot(ro.xz, rd.xz);   // the upright plane through the axis: a straight blade
  vec3 m = ro + rd * txz;
  float bb = dot(m.xz, m.xz);
  float slope = rd.y / length(rd.xz);
  for (int i = 0; i < 2; i++) {
    float R = i == 0 ? gR * 0.8 : gR * 1.2 + (0.25 + 1.0 * gKick) * k * min(res.x / res.y / 1.78, 1.6);
    float th = i == 0 ? 0.012 + 0.008 * gKick : 0.003 + 0.002 * gKick;
    float sg = sqrt(th * th + slope * slope * min(R * R, 0.2) * 0.35);
    float I = exp(-bb / (R * R)) * (th / sg) * exp(-m.y * m.y / (sg * sg));
    float seen = clamp((tAvg - txz + R * 0.5) / R, 0.0, 1.0);
    col += (i == 0 ? mix(lampC, vec3(1.0), 0.6) * 2.6 : lampC * 1.1) * I * seen * gLamp;
  }

  // ---- motes: three sheets of dust, lit by the backlight ----
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float z = 3.0 + f * 1.3;
    vec2 g = uv * z * (6.5 - f * 0.7) + vec2(uTime * (0.05 + 0.02 * f), -uTime * 0.07 + f * 17.0);
    vec2 ce = mod(floor(g), 512.0);
    float hh = hash21(ce + f * 31.0);
    vec2 o = fract(g) - 0.5 - 0.3 * vec2(sin(hh * 40.0 + uTime * 0.6), cos(hh * 71.0 + uTime * 0.5));
    float rad = 0.02 + 0.045 * fract(hh * 13.0) * fract(hh * 29.0);
    float on = step(0.60, hh) * step(z, tAvg);
    float tw = 0.5 + 0.5 * sin(uTime * 3.0 + hh * 90.0);
    col += mix(uColor2, vec3(1.0), 0.45) * on * dk * exp(-dot(o, o) / (rad * rad))
         * (0.08 + 2.0 * uHigh * k * tw) * exp(-dot(uv, uv) * 3.0);
  }

  col *= 1.0 - 0.35 * smoothstep(0.35, 1.0, length(uv * vec2(min(1.0, res.y / res.x * 1.2), 1.0)));
  col = col / (1.0 + 0.22 * col);
  gl_FragColor = vec4(max(col + (jit - 0.5) / 400.0 * step(0.002, col.g + col.r + col.b), 0.0), 1.0);
}
