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

uniform float tilt;
uniform float flow;
uniform float sparks;
uniform float heat;

// Crogiolo: a foundry ladle the size of a house, hung on two hooks, pours a
// column of metal into a pit. Only the hanging steel is raymarched, inside a
// bounding box; the stream has a short march of its own around the plane z = 0,
// pit, floor and hall are ray-plane tests, all composed by depth. The whole scene is lit by the spot where the metal lands.
// 16-beat phrase: 4 to tip, 8 of pour, 4 to right itself and swing on the
// hooks. A lump leaves the lip on every beat and lands on the next one, where
// it opens a crown of sparks. The stream never stops: upright, or in silence,
// it is a thread.

const float FLOOR_Y = -1.55;
const vec3 PIVOT = vec3(0.0, 0.55, 0.0);
const vec2 LIP = vec2(0.97, 0.38);   // tip of the pouring notch, ladle space
const float ARC = 0.20;              // how far the metal is thrown
const vec2 PIT = vec2(1.27, 0.0);
const float PIT_R = 0.84;
const float FL = 1.55;

float gCt, gSt, gCs, gSs;            // tilt and sway, cos/sin
float gMelt;                         // height of the metal inside, world

float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// value noise on a lattice that repeats every 256: scrolls wrap without a seam
float vnoise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, 256.0), b = mod(i + 1.0, 256.0);
  return mix(mix(hash21(a), hash21(vec2(b.x, a.y)), f.x),
             mix(hash21(vec2(a.x, b.y)), hash21(b), f.x), f.y);
}
float scroll(float rate) { return mod(uTime * rate, 256.0); }

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

// world -> hanging frame (sway about the crane, high above) -> tilted ladle
vec3 toHang(vec3 p) {
  vec2 a = p.xy - vec2(0.0, 4.2);
  a = vec2(gCs * a.x + gSs * a.y, -gSs * a.x + gCs * a.y);
  return vec3(a + vec2(0.0, 4.2) - PIVOT.xy, p.z);
}
vec3 toLadle(vec3 h) { return vec3(gCt * h.x - gSt * h.y, gSt * h.x + gCt * h.y, h.z); }

float radiusAt(vec3 q, float l) {
  float side = smoothstep(0.80, 1.0, q.x / max(l, 1e-3));
  return 0.68 + 0.14 * q.y + 0.24 * side * smoothstep(0.02, 0.46, q.y);
}

// distance to the stream. The section is flat where it leaves the lip and round
// further down: c.x, c.y = half thickness and half width, c.z = shift in x.
// o = where the free fall starts; behind it the sheet is level with the bath.
// it is rounded into the bath with a smooth minimum, over a height f.
float stream(vec3 p, vec2 o, vec3 c, float f) {
  float x = p.x - o.x - c.z, h = o.y - p.y;
  float X = max(x, 0.0), g = 2.0 * X / (ARC * ARC);
  float d = abs(h - 0.5 * g * X) / sqrt(1.0 + g * g);
  d = h > 0.0 ? min(d, abs(x - ARC * sqrt(h))) : max(d, -h);
  // it starts inside the bath, just behind the rim
  d = length(vec3(d, max(abs(p.z) - c.y + c.x, 0.0), max(-x - 0.07 * gCt, 0.0))) - c.x;
  float y = p.y - FLOOR_Y, m = max(f - abs(d - y), 0.0);
  return min(d, y) - 0.25 * m * m / f;
}

// x = distance, y = material: 0 steel, 1 metal inside
vec2 map(vec3 p) {
  vec3 h = toHang(p);
  vec3 q = toLadle(h);
  float l = length(q.xz);
  float wall = (l - radiusAt(q, l)) * 0.93;
  float shell = max(wall, abs(q.y + 0.20) - 0.68);
  float cavity = max(wall + 0.085, -0.76 - q.y);
  float d = max(shell, -cavity);
  // the notch the metal runs through, cut in the spout
  float notch = length(vec2(max(abs(q.z) - 0.10, 0.0), max(0.52 - q.y, 0.0))) - 0.14;
  d = max(d, -max(notch, 0.6 - q.x));
  // stiffening bands and the foot
  float by = min(min(abs(q.y - 0.27), abs(q.y + 0.27)), abs(q.y + 0.80));
  d = min(d, max(max(max(wall - 0.045, by - 0.05), -cavity), -max(notch, 0.6 - q.x)));
  // trunnions, their plates, the hooks: mirrored on z
  float z = abs(h.z);
  d = min(d, max(max(max(length(q.xy) - 0.27, abs(z - 0.71) - 0.06), (length(q.xy) + z - 0.98) * 0.7071), -cavity));
  float rr = length(h.xy);
  d = min(d, max(rr - 0.115, abs(z - 0.90) - 0.19));
  float arc = abs(rr - 0.20) - 0.072;
  arc = max(arc, min(h.x, h.y));                 // open on the pouring side
  float shank = abs(h.x) - 0.085 - 0.05 * smoothstep(0.7, 0.2, h.y);
  shank = max(shank, abs(h.y - 0.66) - 0.50);
  d = min(d, max(min(arc, shank), abs(z - 0.93) - 0.055));
  // crossbeam and hoist block
  d = min(d, sdBox(vec3(h.x, h.y - 1.10, z), vec3(0.15, 0.13, 1.06)) - 0.012);
  d = min(d, sdBox(vec3(h.x, h.y - 1.34, z), vec3(0.11, 0.16, 0.27)) - 0.02);
  // ropes
  d = min(d, max(length(vec2(abs(h.x) - 0.075, z - 0.19)) - 0.017, 1.40 - h.y));
  float melt = max(max(cavity - 0.02, q.y - 0.475), p.y - gMelt);
  return melt < d ? vec2(melt, 1.0) : vec2(d, 0.0);
}

// not normalized: it gets shorter where the samples straddle a corner
vec3 normalAt(vec3 p, float e) {
  vec2 k = vec2(1.0, -1.0);
  return (k.xyy * map(p + k.xyy * e).x + k.yyx * map(p + k.yyx * e).x +
                   k.yxy * map(p + k.yxy * e).x + k.xxx * map(p + k.xxx * e).x) / (4.0 * e);
}

float shadow(vec3 p, vec3 dir, float far) {
  float s = 1.0, t = 0.05;
  for (int i = 0; i < 8; i++) {
    float d = map(p + dir * t).x;
    s = min(s, 9.0 * d / t + 0.15);
    t += clamp(d, 0.05, 0.4);
    if (t > far || s < 0.02) break;
  }
  return clamp(s, 0.0, 1.0);
}

// temperature to light: black, the palette colour, white
vec3 ramp(float x) {
  x = max(x, 0.0);
  return uColor1 * (smoothstep(0.0, 0.75, x) * 1.25) + vec3(1.0) * smoothstep(0.62, 1.35, x) * 1.15;
}

float bathT(float hot, float hit) { return 0.80 + 0.25 * hot + 0.15 * hit; }

// light leaving the hanging steel, or the metal in its mouth, at p.
// pix = pixel footprint there, power = light from the impact, lamp = the glow
// of the stream, hot / hit / low = heat, kick, bass
vec3 shade(vec3 p, vec3 rd, float pix, vec3 imp, vec2 lip, vec3 key, float power, float lamp, float hot, float hit, float low) {
  vec3 n = normalAt(p, max(0.0035, 1.5 * pix));
  float even = length(n);
  n /= max(even, 1e-4);
  vec3 h = toHang(p);
  vec3 q = toLadle(h);
  float lq = length(q.xz);
  float in_ = (1.0 - smoothstep(-pix, pix, lq - radiusAt(q, lq) + 0.05)) * step(-0.74, q.y);
  vec3 sc;
  if (map(p).y > 0.5) {
    // the metal in the mouth slides toward the lip
    vec2 w = vec2(p.x * 3.0 - scroll(0.6), p.z * 6.0);
    float n1 = vnoise(w) * 0.6 + vnoise(w * 2.0 + 31.0) * 0.4;
    float slag = smoothstep(0.50, 0.72, n1) * (1.0 - smoothstep(0.35, 0.95, q.x));
    sc = ramp(bathT(hot, hit) - 0.62 * slag);
  } else {
    vec3 L = imp + vec3(0.0, 0.22, 0.0) - p;
    float l2 = dot(L, L);
    vec3 ld = L / sqrt(l2);
    float sh = dot(n, ld) > 0.0 ? shadow(p + n * 0.02, ld, sqrt(l2) - 0.2) : 0.0;
    // plate steel: seams, streaks, heat stains toward the mouth
    float ang = atan(q.z, q.x);
    float round_ = step(lq, 0.95) * step(abs(h.z), 0.86) * step(h.y, 0.9);
    float body = round_ * step(abs(lq - radiusAt(q, lq)), 0.02) * step(0.06, min(abs(abs(q.y) - 0.27), abs(q.y + 0.80))) * (1.0 - in_);
    // a seam seen edge-on is thinner than a pixel: widen it and pale it
    float nv = max(dot(n, -rd), 0.0);
    float sw = pix / max(nv, 0.05);
    float seam = body * (1.0 - smoothstep(0.004, 0.012 + 1.5 * sw, abs(fract(ang * 1.2732395 + 0.5) - 0.5) * 0.55)) * min(0.012 / sw, 1.0);
    float streak = vnoise(mix(vec2(h.z * 2.0 + 30.0, h.y * 5.0 + h.x * 3.0 + 30.0), vec2(ang * 9.0 + q.y * 1.5 + 60.0, q.y * 2.6 + ang * 0.8 + 20.0), round_));
    float grain = vnoise(mix(vec2(h.z * 14.0 + 60.0, (h.y + h.x) * 14.0 + 60.0), vec2(ang * 17.0 + q.y * 9.0 + 80.0, q.y * 23.0 - ang * 11.0 + 120.0), round_));
    float alb = 0.55 + 0.55 * streak * grain + 0.2 * streak;
    alb *= 1.0 - 0.6 * seam;
    float dif = max(dot(n, ld), 0.0);
    vec3 hv = normalize(ld - rd);
    float spec = pow(max(dot(n, hv), 0.0), 26.0) * (0.4 + 0.9 * grain);
    sc = key * power * sh * (dif * 0.62 * alb + spec * 0.9) * 2.0 / (0.4 + l2);
    // the stream is a long lamp beside the steel
    vec3 S = vec3(imp.x, clamp(p.y, FLOOR_Y, lip.y), 0.0) - p;
    float s2 = dot(S, S);
    sc += key * lamp * max(dot(n, S) / sqrt(s2), 0.0) * alb / (0.12 + s2);
    // back light: a hard rim in the second colour
    vec3 bl = normalize(vec3(-0.75, 0.55, -0.45));
    float fr = pow(max(1.0 - nv, 0.0), 3.0) * smoothstep(0.0, 0.22, nv) * smoothstep(0.80, 0.97, even);   // the last pixel of a rim only flickers
    sc += uColor2 * (0.55 * fr * max(dot(n, bl) + 0.25, 0.0) + 0.10 * max(dot(n, bl), 0.0)) * (0.8 + 0.3 * low) * (0.6 + 0.4 * alb);
    sc += uColor3 * 0.012 * (0.5 + 0.5 * n.y) * alb;
    // steel that touches the metal glows
    float dl = length(vec3(q.xy - LIP, q.z) * vec3(1.0, 1.0, 1.3));
    sc += ramp(0.62) * exp(-9.0 * dl) * (0.5 + 0.6 * hot) * (0.6 + 0.4 * alb);
    // refractory lining, lit by the bath under it
    sc += in_ * ramp(0.46 + 0.18 * hot) * exp(-3.2 * max(p.y - gMelt, 0.0)) * (0.72 + 0.2 * grain);
    // meniscus: the lining meets the bath at the bath's own colour, over two pixels or more
    float me = max(p.y - gMelt, 0.0) / max(0.012, 2.2 * pix);
    sc = mix(sc, ramp(bathT(hot, hit)), in_ * exp(-me * me));
  }
  return sc;
}

float phraseTilt(float b) {
  float up = smoothstep(0.0, 4.0, b), down = smoothstep(11.8, 14.2, b);
  return (0.78 * up + 0.22 * smoothstep(3.0, 12.0, b)) * (1.0 - down);
}
float phraseFlow(float b) {
  b = mod(b, 16.0);
  return smoothstep(1.6, 4.4, b) * (1.0 - smoothstep(11.9, 13.4, b));
}

void main() {
  vec2 res = uResolution;
  float asp = res.x / res.y;
  float zoom = max(1.06, 0.82 / asp);    // tall screens step back
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / res.y * zoom;
  float px = zoom / res.y / FL;          // pixel cone

  float k = smoothstep(0.03, 0.3, uEnergy);
  float hot = clamp(heat, 0.0, 2.0);
  float hit = clamp(uBassHit, 0.0, 1.0) * k;
  float mid = clamp(uMid, 0.0, 1.0) * k;
  float high = clamp(uHigh, 0.0, 1.0) * k;

  // ---- the phrase ----
  float b = mod(uBeatClock, 16.0);
  float beat = floor(mod(uBeatClock, 4096.0));
  float ph = fract(uBeatClock);
  float th = 0.24 + 0.74 * clamp(tilt, 0.0, 1.4) * phraseTilt(b) * mix(0.35, 1.0, k);
  float rest = max(b - 12.0, 0.0);
  float sway = 0.075 * k * sin(rest * 3.14159265) * exp(-0.75 * rest);
  sway += 0.006 * sin(uTime * 0.7);
  th += sway * 1.6;
  gCt = cos(th); gSt = sin(th);
  gCs = cos(sway); gSs = sin(sway);

  // the lip in the world: undo the tilt, then the sway
  vec2 lip = vec2(gCt * LIP.x + gSt * LIP.y, -gSt * LIP.x + gCt * LIP.y) + PIVOT.xy - vec2(0.0, 4.2);
  lip = vec2(gCs * lip.x - gSs * lip.y, gSs * lip.x + gCs * lip.y) + vec2(0.0, 4.2);
  gMelt = lip.y + 0.014 + 0.08 * gSt + 0.085 * k * phraseFlow(uBeatClock) * min(flow, 1.5);
  // the sheet over the lip: its top is the bath, its middle starts the fall
  float a0 = 0.5 * (gMelt - lip.y) - 0.03 * gSt + 0.008;
  vec2 org = vec2(lip.x - 0.07 * gSt, gMelt - a0);
  float drop = org.y - FLOOR_Y;

  // how much metal lands right now; a thick stream falls further out, clear of the lip
  float landed = mix(0.0, phraseFlow(uBeatClock - 0.9), k);
  float push = 0.09 * landed * clamp(flow, 0.0, 2.0);
  vec3 imp = vec3(org.x + push + ARC * sqrt(drop), FLOOR_Y, 0.0);
  float breath = 0.5 + 0.5 * sin(uTime * 0.8);
  float splash = exp(-4.0 * ph) * k * (0.35 + 0.65 * landed);
  float power = (0.42 + 0.05 * breath + 0.80 * landed + 0.40 * splash + 1.5 * hit * (0.4 + 0.6 * landed)) * (0.55 + 0.45 * hot);

  // ---- camera: on the pouring side, so the mouth opens toward the room ----
  const float AZ = 0.66;
  vec3 fw = normalize(vec3(-sin(AZ), -0.20, -cos(AZ)));
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  vec3 ro = vec3(0.62, -0.07, 0.0) - fw * 6.3;
  ro += rt * (0.12 * sin(uTime * 0.11) - 0.05 * (zoom - 1.0));
  vec3 rd = normalize(fw * FL + rt * uv.x + up * uv.y);

  vec3 vi = imp - ro;
  float impZ = dot(vi, fw);
  // screen offset from the impact, in world units at its depth
  vec2 qi = uv * impZ / FL - vec2(dot(vi, rt), dot(vi, up));

  vec3 key = mix(uColor1, vec3(1.0), 0.22);
  vec3 col = vec3(0.0);

  // ---- hall: black columns against a haze lit from behind ----
  vec2 wall = rd.xy;
  wall = vec2(dot(rd, rt), dot(rd, up)) / dot(rd, fw) * 14.0;
  {
    vec2 g = wall - vec2(-1.6, 2.2);
    float haze = exp(-dot(g * vec2(0.16, 0.24), g * vec2(0.16, 0.24))) + 0.14 * exp(-0.06 * g.y * g.y);
    float sm = vnoise(wall * 0.35 + vec2(scroll(0.05), -scroll(0.03))) * 0.6
             + vnoise(wall * 0.9 + vec2(-scroll(0.07), -scroll(0.09))) * 0.4;
    float cx = abs(fract(wall.x / 3.6 + 0.12) - 0.5) * 3.6;
    float a = 14.0 * px;
    float post = smoothstep(0.30 - a, 0.30 + a, cx);
    // girder with its lattice
    float gy = abs(wall.y - 3.1);
    float gird = 1.0 - smoothstep(0.42 - a, 0.42 + a, gy);
    float lat = abs(abs(fract(wall.x / 1.2) - 0.5) * 1.2 - 0.3 - (wall.y - 3.1) * 0.75);
    float open = smoothstep(0.05 - a, 0.05 + a, lat) * (1.0 - smoothstep(0.33 - a, 0.33 + a, gy));
    float block = post * (1.0 - gird * (1.0 - open));
    col += uColor2 * haze * (0.35 + 0.9 * sm) * (0.17 + 0.07 * uBass * k) * mix(0.05, 1.0, block);
    // the pit washes the feet of the columns
    float low = exp(-0.055 * dot(wall - vec2(1.0, -4.0), wall - vec2(1.0, -4.0)));
    col += key * power * low * mix(0.09, 0.03, block);
  }

  // ---- floor and pit ----
  float tf = rd.y < -1e-4 ? (FLOOR_Y - ro.y) / rd.y : 1e5;
  if (tf < 22.0) {
    vec3 f = ro + rd * tf;
    vec2 c = f.xz - PIT;
    float r = length(c);
    float pw = tf * px / max(-rd.y, 0.05);
    vec2 di = f.xz - imp.xz;
    float ri = length(di);
    // slabs
    vec2 sl = abs(fract(f.xz * 0.55 + 0.25) - 0.5) / 0.55;
    float joint = smoothstep(0.012, 0.012 + 2.0 * pw + 0.012, 0.909 - max(sl.x, sl.y));
    float grit = vnoise(f.xz * 21.0 + 128.0) * 0.4 + vnoise(f.xz * 5.0 + 90.0) * 0.6;
    float fallo = 1.0 / (0.35 + ri * ri);
    vec3 fc = key * power * fallo * (0.05 + 0.14 * grit) * joint;
    fc += uColor2 * 0.014 * exp(-0.12 * r * r) * (0.4 + grit);
    // rim of the pit, a raised kerb catching the light on its inner edge
    float kerb = 1.0 - smoothstep(0.075, 0.075 + pw, abs(r - PIT_R - 0.075));
    float bricks = smoothstep(0.02, 0.05, abs(fract(atan(c.y, c.x) * 5.0929582) - 0.5));
    fc = mix(fc, key * power * (0.05 + 0.5 * exp(-18.0 * max(r - PIT_R, 0.0))) * bricks * (0.4 + 0.5 * grit), kerb);
    // the bath: crust plates drift away from the impact, cracks stay hot
    float inside = 1.0 - smoothstep(PIT_R - pw, PIT_R + pw, r);
    if (inside > 0.0) {
      // plates: nearest and second nearest of a drifting set of points
      vec2 w = f.xz * 4.2 + 0.7 * vec2(vnoise(f.xz * 3.0 + scroll(0.13)), vnoise(f.xz * 3.0 + 77.0 - scroll(0.11)));
      w += vec2(scroll(0.11), scroll(0.15));
      vec2 wi = floor(w), wf = w - wi;
      float d1 = 9.0, d2 = 9.0, n = 0.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y));
        float hh = hash21(mod(wi + g, 256.0) + 0.5);
        vec2 o = g + 0.5 + 0.38 * vec2(cos(hh * 40.0 + uTime * 0.3), sin(hh * 71.0 + uTime * 0.23)) - wf;
        float dd = dot(o, o);
        if (dd < d1) { d2 = d1; d1 = dd; n = hh; } else d2 = min(d2, dd);
      }
      float edge = sqrt(d2) - sqrt(d1);
      float crack = 1.0 - smoothstep(0.02, 0.11 + 0.10 * hot + pw * 4.0, edge);
      // some cracks have closed: the skin is never evenly broken
      float skin = smoothstep(0.28, 0.72, vnoise(f.xz * 2.3 + 50.0 + vec2(scroll(0.06), scroll(0.08))) + 0.22 * landed);
      crack = crack * (0.15 + 0.95 * skin) + 0.30 * skin * (1.0 - smoothstep(0.0, 0.6, edge));
      float near = exp(-4.0 * ri * ri / (0.16 + 0.35 * landed + 0.1 * splash + 0.08 * hit));
      float wv = (ri - 0.15 - 0.85 * ph) * 11.0;
      float wave = exp(-wv * wv) * (1.0 - ph) * k * (0.3 + 0.7 * landed);
      float temp = 0.06 + 0.10 * hot + 0.13 * n + (0.42 + 0.14 * breath + 0.2 * landed) * crack * (0.55 + 0.45 * hot)
                 + near * (0.50 + 0.35 * landed + 0.20 * hit) + 0.4 * wave;
      // the edge crackles on the hats
      vec2 ce = floor(f.xz * 17.0);
      float spit = step(0.90, hash21(ce + 13.0 * floor(mod(uTime * 13.0, 512.0))));
      vec2 cf = fract(f.xz * 17.0) - 0.5;
      temp += spit * smoothstep(0.45, 0.1, length(cf)) * smoothstep(0.55, 0.95, r) * high * 1.6;
      temp *= mix(1.0, 0.55, smoothstep(0.80, 1.0, r / PIT_R));
      fc = mix(fc, ramp(temp), inside);
    }
    col = mix(fc, col, smoothstep(9.0, 20.0, tf));
  }

  // ---- the hanging steel ----
  vec3 bmin = vec3(-1.35, -0.75, -1.16), bmax = vec3(1.35, 3.4, 1.16);
  vec3 t0 = (bmin - ro) / rd, t1 = (bmax - ro) / rd;
  vec3 tn = min(t0, t1), tx = max(t0, t1);
  float ta = max(max(tn.x, tn.y), tn.z), tb = min(min(tx.x, tx.y), tx.z);
  float tl = 1e5;
  if (ta < tb) {
    float t = ta, prev = 1e5, tp = ta, tg = -1.0, sg = 1e5;
    bool hitS = false;
    for (int i = 0; i < 48; i++) {
      float d = map(ro + rd * t).x;
      float s = d / (t * px);
      if (s < 0.35) { hitS = true; break; }
      // nearest approach under a pixel, then away: the ray grazed an edge
      if (s > prev && prev < sg && prev < 1.3) { sg = prev; tg = tp; }
      prev = s; tp = t;
      t += max(d * 0.92, 0.6 * t * px);
      if (t > tb) break;
    }
    // out of steps on a slanted plane: it is there, one pixel off at most
    if (!hitS && t < tb && prev < 6.0) hitS = true;
    float lamp = 0.03 + 0.13 * landed + 0.05 * hit;
    if (hitS) {
      tl = t;
      col = shade(ro + rd * t, rd, t * px, imp, lip, key, power, lamp, hot, hit, uBass * k);
    }
    // the edge in front covers part of the pixel
    if (tg > 0.0) {
      vec3 ec = shade(ro + rd * tg, rd, tg * px, imp, lip, key, power, lamp, hot, hit, uBass * k);
      float cov = 1.0 - smoothstep(0.35, 1.3, sg);
      col = mix(col, ec, cov);
      if (cov > 0.5) tl = tg;
    }
  }

  // ---- the stream ----
  float veil = 0.0;                      // how much of the pixel it covers
  float ts = -ro.z / rd.z;
  vec2 s = ro.xy + rd.xy * ts;
  if (ts > 0.0 && abs(s.x - imp.x) < 0.95 && s.y > FLOOR_Y - 0.2 && s.y < gMelt + 0.7) {
    // section and wander are read once per ray, where it crosses z = 0
    float hgt = max(org.y - s.y, 0.0);
    float tau = sqrt(hgt);                         // time fallen: patterns stretch as they drop
    float fall = min(tau / sqrt(drop), 1.0);
    float q = mix(0.0, phraseFlow(uBeatClock - fall * 0.9), k) * clamp(flow, 0.0, 2.0);
    // the mids make it snake; it lands where the light and the sparks are
    float snake = vnoise(vec2(scroll(2.0) - tau * 2.6, 3.0)) + 0.5 * vnoise(vec2(scroll(4.0) - tau * 5.0, 9.0)) - 0.75;
    float off = snake * (0.03 + 0.30 * mid) * (0.35 + 0.65 * min(q, 1.0)) * fall * fall * (1.0 - fall * fall) * 2.0;
    // it narrows as it falls, the kick fattens it, the lump rides it
    float lu = (fall - ph) * 5.5;
    float lump = exp(-lu * lu) * smoothstep(0.0, 0.18, ph) * smoothstep(1.0, 0.75, ph) * k;
    float e1 = vnoise(vec2(scroll(5.0) - tau * 6.0, 20.0)) - 0.5;
    float w = (0.017 + 0.007 * flow + 0.115 * q * (1.0 + 0.35 * hit)) / sqrt(1.0 + 0.9 * hgt);
    w *= 1.0 + (0.38 * lump + 0.22 * e1) * smoothstep(0.0, 0.4, hgt);
    float fil = 0.08 + 0.12 * min(q, 1.5) + 0.08 * splash;
    float neck = smoothstep(0.0, 0.55, hgt);
    float wide = 0.05 + 0.15 * min(q, 1.0);
    vec3 sec = vec3(mix(a0, w, neck), mix(max(wide, a0), w, neck), off + push * neck);

    float xc = s.x - org.x - off - push * neck - ARC * tau;
    float glowd = max(length(vec2(xc, max(s.y - org.y, 0.0))) - w, 0.0);
    float m = 0.0;
    if (glowd < (hgt > drop - 0.4 ? 0.62 : 0.40) && s.y < gMelt + 0.12) {
      float t = ts - 0.62, best = 1e5, tb2 = t;
      for (int i = 0; i < 26; i++) {
        float d = stream(ro + rd * t, org, sec, fil);
        float e = d / (t * px);
        if (e < best) { best = e; tb2 = t; }
        if (e < 0.1 || t > ts + 0.62) break;
        t += max(d * 0.9, 0.5 * t * px);
      }
      vec3 p = ro + rd * tb2;
      m = 1.0 - smoothstep(0.1, 1.4, best);
      float foot = max(p.y - FLOOR_Y, 0.0);
      m *= smoothstep(-0.015, 0.0, tl - tb2) * smoothstep(0.0, 0.05, foot);
      if (m > 0.0) {
        vec2 kk = vec2(1.0, -1.0);
        float ee = 0.004;
        vec3 n = normalize(kk.xyy * stream(p + kk.xyy * ee, org, sec, fil) + kk.yyx * stream(p + kk.yyx * ee, org, sec, fil) +
                           kk.yxy * stream(p + kk.yxy * ee, org, sec, fil) + kk.xxx * stream(p + kk.xxx * ee, org, sec, fil));
        float h = max(org.y - p.y, 0.0), tf2 = sqrt(h);
        float side = clamp(p.z / sec.y, -1.0, 1.0), nv = clamp(dot(n, -rd), 0.0, 1.0);
        // cooler skin at the edges, slag threads running down it; at the lip it
        // still has the colour of the bath
        float along = tf2 + 1.2 * min(p.x - org.x, 0.0);
        float away = smoothstep(0.02, 0.35, h);
        float sl1 = vnoise(vec2(scroll(6.0) - along * 5.0, side * 2.6 + 60.0));
        float sl2 = vnoise(vec2(scroll(9.0) - along * 9.0, side * 6.0 + 90.0));
        float thread = smoothstep(0.46, 0.76, sl1 * 0.5 + sl2 * 0.5);
        float body = 1.07 + 0.03 * hit + 0.09 * (hot - 1.0) + 0.06 * lump
                   - 0.80 * (1.0 - nv) - 0.70 * thread * (0.55 + 0.45 * abs(side));
        body = mix(max(body, 0.36), 0.98 + 0.06 * hit, exp(-foot * 5.0));   // the foot takes the heat of the bath
        col = mix(col, ramp(mix(bathT(hot, hit), body, away)), m);
        veil = m;
      }
    }
    // its heat in the air
    float gl = exp(-glowd * 7.0) * 0.13 + exp(-glowd * 26.0) * 0.22;
    col += uColor1 * gl * (1.0 - m) * smoothstep(-0.1, 0.05, s.y - FLOOR_Y) * smoothstep(0.0, 0.25, hgt)
         * smoothstep(0.95, 0.55, abs(s.x - imp.x)) * (0.12 + 0.9 * min(q, 1.2) + 0.3 * hit) * (0.5 + 0.5 * hot);
  }

  // ---- impact: glare and smoke lit from inside ----
  {
    float d2 = dot(qi * vec2(0.8, 1.0), qi * vec2(0.8, 1.0));
    float smoke = vnoise(qi * vec2(2.2, 1.4) + vec2(20.0, 60.0 - scroll(0.5))) * 0.6
                + vnoise(qi * vec2(5.0, 3.0) + vec2(90.0, 60.0 - scroll(1.1))) * 0.4;
    float upw = smoothstep(-0.35, 0.25, qi.y);
    col += key * min(power, 1.7) * (0.011 / (d2 + 0.03) * (0.45 + 0.55 * landed) + 0.13 * exp(-0.9 * d2) * smoke * upw);
  }

  // ---- crown: 24 sparks thrown on the beat, 24 finer ones that never stop ----
  // they leave a ring as wide as the foot, one per slice of it, and fall back on
  // the floor; those on the far side pass behind the stream
  float amt = clamp(sparks, 0.0, 2.0);
  float reach = 1.0 + 0.25 * hit;
  float ring = 0.10 + 0.08 * landed;
  // no spark leaves these outlines: launch speed times age, and the highest arc
  float ax = max(abs(qi.x) - ring - 0.1, 0.0);
  bool inBig = ax < 2.3 * reach * ph && qi.y < min(5.2 * reach * ph, 1.7 * reach * reach) + 0.2;
  float tq = max(ax / 1.7, 0.66);
  bool inFine = qi.y < (3.3 - 2.5 * tq) * tq + 0.2;
  if (amt * k > 0.0 && qi.y > -0.7 && (inBig || inFine)) {
    float sum = 0.0, wht = 0.0;
    float ap = impZ * px;
    int last = inFine ? 48 : 24;
    for (int i = inBig ? 0 : 24; i < last; i++) {
      bool big = i < 24;
      float fi = float(i);
      float cy = big ? ph : fract(uBeatClock + fi / 24.0);
      float sd = big ? beat : floor(mod(uBeatClock + fi / 24.0, 4096.0));
      float r1 = hash21(vec2(sd + 0.5, fi * 7.0 + 1.0));
      float r2 = fract(r1 * 37.0), r3 = fract(r1 * 411.0), r4 = fract(r1 * 1733.0);
      if (big) cy = max(cy - 0.10 * r4, 0.0);     // not all in the same instant
      // slices in an order that spreads neighbours in time around the ring
      float az = 6.2831853 * (big ? (fi + r1) / 24.0 : (mod(fi * 7.0, 24.0) + r1) / 24.0);
      float ca = cos(az), sa = sin(az);           // sa > 0: toward the camera
      float g = big ? 8.0 : 5.0;
      float vh = big ? (0.6 + 1.7 * r3) * reach : 0.4 + 1.3 * r3;
      float vu = big ? (1.9 + 3.3 * r2 * r2) * reach : 1.3 + 2.0 * r2;
      float near = 1.0 + 0.45 * sa;
      float a0 = max(cy - (big ? 0.05 + 0.08 * r4 : 0.05 + 0.05 * r4), 0.0);
      float hb = (vu - 0.5 * g * cy) * cy;
      if (hb < 0.0 || cy <= 0.0) continue;        // it has met the floor
      vec2 A = vec2(ca, -0.2 * sa) * (ring + vh * a0) + vec2(0.0, (vu - 0.5 * g * a0) * a0);
      vec2 B = vec2(ca, -0.2 * sa) * (ring + vh * cy) + vec2(0.0, hb);
      vec2 pa = qi - A, ba = B - A;
      float u = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
      float d = length(pa - ba * u);
      if (d > 0.1) continue;
      float w = (big ? 0.0040 + 0.0055 * r4 : 0.0035) * near * (0.15 + 0.85 * u) * (1.0 - 0.6 * smoothstep(0.8, 1.0, u)) * smoothstep(0.0, 0.08, cy);
      float age = cy * g / (2.0 * vu);            // 0 at the launch, 1 on the floor
      float fade = 1.0 - smoothstep(0.65, 1.0, age);
      float br = big ? (0.35 + 0.65 * landed) * (0.60 + 0.6 * hit) * k : (0.22 * landed + 1.3 * high * (0.35 + 0.65 * landed)) * k;
      br *= fade * (1.0 - veil * step(sa, 0.0));
      float cr = (1.0 - smoothstep(max(w - ap, 0.0), w + ap, d)) * min(w / ap, 1.0);
      sum += (cr + 0.16 * pow(1.0 - d * 10.0, 3.0)) * br;
      wht += cr * br * u;
    }
    col += (uColor1 * sum * 1.5 + vec3(1.0) * wht * 1.3) * amt;
  }

  // shoulder: the peak keeps its shapes
  col = col / (1.0 + 0.16 * col);
  vec2 vg = (gl_FragCoord.xy / res - 0.5);
  col *= 1.0 - 0.55 * smoothstep(0.15, 0.55, dot(vg, vg));
  // a grain of noise breaks the bands in the dark haze
  col += (hash21(gl_FragCoord.xy + 0.5) - 0.5) * 0.006;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
