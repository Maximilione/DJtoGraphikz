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

uniform float teeth;
uniform float depth;
uniform float backlight;
uniform float recoil;

// Ingranaggi: inside the movement of a tower clock, looking out through its
// glass dial. Three thick wheels mesh on the front plane, two more turn behind
// them on the same shafts, and the only real light comes from outside: teeth
// are read as silhouettes, their flanks as what the light grazes.
// The meshing is exact, not animated by eye: one module for every wheel, pitch
// radius = module * N / 2, centres one sum of radii apart, and each driven
// phase solved from its driver. Any tooth count therefore still meshes.
// The driver takes one tooth per beat in the first quarter of it, kicks back
// and stands still; every 16 beats the train reverses, so 32 beats close.

const float PI = 3.14159265;
const float TAU = 6.2831853;
const float DIALZ = -2.1;

float gM;        // module
vec3 gL;         // the lamp outside the dial
vec2 gInv;       // 1 / the ray's speed across the wheels, and through them
vec3 gRd;        // the ray
float gPx;       // size of a pixel at distance 1
float gK, gHit, gLamp;
float gSpk;      // distance from the bare spoke, without fillets
float gMin;      // shortest step of the march
float gTop;      // height over the lower end of the bevel, on the nearest part
vec3 gWarm;
vec3 gB1, gB2;   // the two bites

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float vnoise1(float x, float s) {
  float i = floor(x), f = x - i;
  return mix(hash21(vec2(i, s)), hash21(vec2(i + 1.0, s)), f * f * (3.0 - 2.0 * f));
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

// 2D distances of one wheel: x = toothed rim, y = spokes, z = hub
// w = centre xy, pitch radius, phase; g = teeth, spokes, z of the mid plane,
// half thickness
vec3 parts(vec2 p, vec4 w, vec4 g) {
  vec2 q = p - w.xy;
  float r = length(q);
  float tip = w.z + gM * 0.90;
  if (r > tip + 0.055) return vec3(r - tip, 9.0, r - 0.23 * w.z);   // bounding cylinder
  float root = w.z - gM * 1.08;
  float inner = root - 0.10 * w.z - 0.03;
  float ang = atan(q.y, q.x) - w.w;
  float rim = inner - r;
  if (r > root - 0.05) {
    // one trapezoidal tooth, the one of this cell: 15 degree flanks
    float c = TAU / g.x;
    float a = ang - c * floor(ang / c + 0.5);
    float x = r * cos(a) - w.z;
    float fl = (abs(r * sin(a)) - gM * 0.66 + x * 0.27) * 0.965;
    rim = max(min(r - root, max(fl, r - tip)), rim);
  }
  float hub = r - 0.23 * w.z;
  float spk = 9.0;
  gSpk = 9.0;
  if (r < inner + 0.06) {
    float c = TAU / g.y;
    float a = ang - c * floor(ang / c + 0.5);
    float wd = w.z * mix(0.115, 0.07, r / inner);
    float s = max(abs(r * sin(a)) - wd, r - inner - 0.03);
    gSpk = s;
    // cast fillets, in the outline: every part stays a prism, so rays can leap
    // to it exactly. The second term keeps the spoke from becoming the rim.
    spk = max(smin(s, min(rim, hub), 0.075), s - 0.09);
  }
  return vec3(rim, spk, hub);
}

float extrude(float d, float z, float h, float b) {
  vec2 w = vec2(d, abs(z) - h) + b;
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - b;
}

// How far a ray may go before it can touch a prism: it has to close the 2D
// distance sideways AND reach the face. A ray that cannot make it before the
// lower edge ignores the part; one that passes within a few pixels of that edge
// stops level with it, so that the closest miss is sampled and not leapt over;
// gMin keeps a ray that skims a wall moving, but not past that edge.
float leap(float d, float z, float h, float b) {
  float s = (z + h - b * (1.0 - 1.0 / gInv.x)) * gInv.y, a = (d - 0.0004) * gInv.x;
  if (s <= 0.0 || a > s + 0.007 * gInv.x) return 9.0;
  return max(min(max(a, gMin), s + 1e-4), (z - h) * gInv.y);
}

// the four prisms: rim, spokes, hub, collar
vec4 halves(float h) { return h * vec4(1.0, 0.5, 1.25, 1.7); }
vec4 bevels(float h) { return min(vec4(0.014, 0.020, 0.018, 0.012), h * 0.4); }

vec4 prisms(vec3 d, float z, vec4 w, vec4 hs, vec4 bs) {
  return vec4(extrude(d.x, z, hs.x, bs.x), extrude(d.y, z, hs.y, bs.y),
              extrude(d.z, z, hs.z, bs.z), extrude(d.z + 0.13 * w.z, z, hs.w, bs.w));
}

float wheel(vec3 p, vec4 w, vec4 g, out float go) {
  float z = p.z - g.z;
  vec3 d = parts(p.xy, w, g);
  vec4 hs = halves(g.w), bs = bevels(g.w);
  go = min(min(leap(d.x, z, hs.x, bs.x), leap(d.y, z, hs.y, bs.y)),
           min(leap(d.z, z, hs.z, bs.z), leap(d.z + 0.13 * w.z, z, hs.w, bs.w)));
  vec4 e = prisms(d, z, w, hs, bs), lv = z - hs + bs;
  float m = min(min(e.x, e.y), min(e.z, e.w));
  gTop = m == e.x ? lv.x : m == e.y ? lv.y : m == e.z ? lv.z : lv.w;
  return m;
}

// the outline alone, for the shadows in the dust
float flat2(vec2 p, vec4 w, vec4 g) { vec3 d = parts(p, w, g); return min(d.x, min(d.y, d.z)); }

// can the segment a + b*[0,1] touch this disc?
bool near(vec2 a, vec2 b, vec2 c, float r) {
  vec2 g = c - a;
  g -= b * clamp(dot(g, b) / max(dot(b, b), 1e-6), 0.0, 1.0);
  return dot(g, g) < r * r;
}

// a driven wheel's phase: tooth into gap along the line of centres
float meshed(float a, float n1, float ph1, float n2) {
  return a + PI + PI / n2 - (n1 / n2) * (ph1 - a);
}

float train(float b) { return b < 16.0 ? min(b, 14.0) : 14.0 - min(b - 16.0, 14.0); }

// the steel, at a point on one wheel
vec3 shade(vec3 p, float tb, vec4 w, vec4 g, bool front) {
  float z = p.z - g.z;
  vec4 hs = halves(g.w), bs = bevels(g.w);
  vec3 d = parts(p.xy, w, g);
  vec4 e = prisms(d, z, w, hs, bs);
  e.y += 0.00015;   // where a fillet runs into the wall, the wall wins
  float m = min(min(e.x, e.y), min(e.z, e.w));
  // which prism, and how far the nearest of the others is: the seam between
  // them is dark on both sides, which grounds the parts and leaves no hard step
  vec3 pick = vec3(1.0, 0.0, 0.0);
  float dd = d.x, hh = hs.x, bb = bs.x, seam = e.y, on = smoothstep(-0.02, 0.0, z - hs.y) * (1.0 - smoothstep(-0.01, 0.045, gSpk));
  if (m == e.y) { pick = vec3(0.0, 1.0, 0.0); dd = d.y; hh = hs.y; bb = bs.y; seam = min(e.x, e.z); on = 2.0; }
  else if (m == e.z) { pick = vec3(0.0, 0.0, 1.0); dd = d.z; hh = hs.z; bb = bs.z; seam = min(e.y, e.w); }
  else if (m == e.w) { pick = vec3(0.0, 0.0, 1.0); dd = d.z + 0.13 * w.z; hh = hs.w; bb = bs.w; seam = e.z; on = 1.0; }
  // the normal of a rounded prism is known: only the outline needs a gradient,
  // taken over one pixel so that the corners of the teeth stay clean
  // The lower bevel counts as flank: it is a pixel wide and catches the lamp.
  vec2 v = vec2(dd, z - hh) + bb;
  vec2 s = v.x > 0.0 || v.y > 0.0 ? normalize(max(v, 0.0)) : vec2(step(v.y, v.x), step(v.x, v.y));
  vec3 n = vec3(0.0, 0.0, 1.0);
  if (s.x > 0.0) {
    float o = gPx * tb * 0.7;
    vec2 gr2 = vec2(0.0, 1.0) * dot(pick, parts(p.xy + o * vec2(0.0, 1.0), w, g))
             + vec2(-0.8660254, -0.5) * dot(pick, parts(p.xy + o * vec2(-0.8660254, -0.5), w, g))
             + vec2(0.8660254, -0.5) * dot(pick, parts(p.xy + o * vec2(0.8660254, -0.5), w, g));
    n = vec3(gr2 / max(length(gr2), 1e-7) * s.x, s.y);
  }
  if (on > 1.5) on = smoothstep(0.0, 0.35, n.z);
  float ao = 1.0 - 0.8 * on * (1.0 - smoothstep(0.0, 0.028, seam));
  vec2 q = p.xy - w.xy;
  float r = length(q);
  vec2 er = q / max(r, 1e-4);
  float face = smoothstep(0.90, 0.99, n.z);

  // turned steel: grooves run around the shaft, the highlight fans out of it
  float fine = 1.0 - smoothstep(0.25, 0.9, gPx * tb * 160.0);
  float br = 0.62 + 0.38 * mix(0.5, vnoise1(r * 160.0, g.x), fine) + 0.25 * (vnoise1(r * 37.0, g.x + 9.0) - 0.5);
  vec3 tg = vec3(-er.y, er.x, 0.0);
  vec3 key = normalize(vec3(-0.55, 0.75, 0.60));
  vec3 hv = normalize(key - gRd);
  float th1 = dot(tg, hv);
  float fan = pow(max(1.0 - th1 * th1, 0.0), 26.0) * face;
  vec3 steel = vec3(0.80, 0.86, 0.92);
  vec3 c = steel * (0.006 + 0.020 * max(dot(n, key), 0.0) + 0.16 * fan * br);

  // the gLamp behind: grazes flanks, spoke sides and bores
  vec3 lv = gL - p;
  float ld2 = dot(lv, lv);
  vec3 ln = lv / sqrt(ld2);
  float gr = max(dot(n, ln) * 0.8 + 0.2, 0.0) * (1.0 - face);
  vec3 rf = reflect(gRd, n);
  c += gWarm * steel * gLamp * (gr * gr * 1.6 + 1.8 * pow(max(dot(rf, ln), 0.0), 14.0)) / (0.6 + 0.35 * ld2);

  // bevels: the cut of light that draws the wheel even in silence
  float bev = smoothstep(0.12, 0.5, n.z) * (1.0 - smoothstep(0.80, 0.97, n.z));
  vec2 bn = normalize(n.xy + 1e-4);
  float side = 0.10 + 0.55 * pow(max(dot(bn, normalize(vec2(-0.5, 0.86))), 0.0), 2.0)
             + 0.9 * pow(max(dot(bn, normalize(lv.xy + 1e-4)), 0.0), 2.0) / (0.5 + dot(lv.xy, lv.xy) * 1.6);
  c += mix(uColor1, vec3(1.0), 0.15) * bev * side * (0.55 + 0.30 * gK + 0.45 * gHit);

  // hats: glints running over the tips
  float tipz = smoothstep(w.z - gM * 0.2, w.z + gM * 0.8, r);
  float run = pow(0.5 + 0.5 * cos(3.0 * atan(q.y, q.x) - TAU * fract(uBeatClock * 0.5) + g.x * 2.1), 14.0);
  c += vec3(1.0) * tipz * run * uHigh * gK * (0.45 + 2.4 * bev + 0.9 * (1.0 - face));

  // the bite lights the steel around it
  if (front) {
    vec3 q1 = gB1 - p, q2 = gB2 - p;
    c += uColor3 * steel * gHit * (0.030 / (0.012 + dot(q1, q1)) + 0.030 / (0.012 + dot(q2, q2))) * (0.14 + 0.86 * (1.0 - face));
  } else c *= 0.6;
  return c * ao;
}

void main() {
  float asp = uResolution.x / uResolution.y;
  float tall = 1.0 - smoothstep(0.7, 1.3, asp);
  float unit = min(uResolution.y, uResolution.x * 1.25);
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / unit;
  uv.x += 0.38 * smoothstep(1.8, 3.4, asp);   // ultrawide: centre the train
  float k = smoothstep(0.03, 0.3, uEnergy);
  float hit = uBassHit * k;
  float dep = clamp(depth, 0.3, 2.0);

  // ---- the going train ----
  float bc = mod(uBeatClock, 32.0);
  float b0 = floor(bc), f = bc - b0;
  float x = min(f * 4.0, 1.0);
  float after = max(f - 0.25, 0.0);
  float snap = x * x * (3.0 - 2.0 * x) + 0.17 * recoil * sin(after * 24.0) * exp(-after * 9.0) * (1.0 - smoothstep(0.7, 1.0, f));
  float pos = mix(train(b0), train(b0 + 1.0), mix(f, snap, k));

  float n0 = floor(clamp(teeth, 12.0, 36.0) + 0.5);
  float n1 = floor(n0 * 0.62 + 0.5);
  float n2 = floor(n0 * 1.35 + 0.5);
  float n3 = floor(n0 * 1.75 + 0.5);
  float n4 = floor(n0 * 1.62 + 0.5);
  gM = 1.6 / n0;
  float hm = gM * 0.5;
  float a01 = mix(0.42, 1.15, tall);
  float a12 = mix(-0.62, 2.35, tall);
  vec2 c0 = mix(vec2(-0.80, -0.30), vec2(-0.30, -0.62), tall);
  vec2 c1 = c0 + (n0 + n1) * hm * vec2(cos(a01), sin(a01));
  vec2 c2 = c1 + (n1 + n2) * hm * vec2(cos(a12), sin(a12));
  float p0 = pos * TAU / n0;
  float p1 = meshed(a01, n0, p0, n1);
  float p2 = meshed(a12, n1, p1, n2);
  float th = 0.15 * dep;
  float zb = -0.55 - 0.25 * dep;
  vec4 w0 = vec4(c0, n0 * hm, p0);  vec4 g0 = vec4(n0, 6.0, 0.0, th);
  vec4 w1 = vec4(c1, n1 * hm, p1);  vec4 g1 = vec4(n1, 5.0, 0.0, th);
  vec4 w2 = vec4(c2, n2 * hm, p2);  vec4 g2 = vec4(n2, 6.0, 0.0, th);
  vec4 w3 = vec4(c0, n3 * hm, p0);  vec4 g3 = vec4(n3, 6.0, zb - th, th * 0.7);
  vec4 w4 = vec4(c2, n4 * hm, p2);  vec4 g4 = vec4(n4, 6.0, zb + th, th * 0.7);

  vec2 k01 = c0 + n0 * hm * vec2(cos(a01), sin(a01));
  vec2 k12 = c1 + n1 * hm * vec2(cos(a12), sin(a12));

  // ---- light and camera ----
  float sway = uTime * 0.11;
  vec3 ro = vec3(0.55 + 0.10 * sin(sway * 0.7), -0.62 + 0.05 * cos(sway * 0.9), 2.75);
  vec3 ta = vec3(0.02, 0.02, -0.15);
  // the lamp stands exactly behind the first bite as seen from here, whatever
  // the parallax: that is where the teeth are cut out
  vec3 bite = vec3(k01, 0.0);
  gL = ro + (bite - ro) * ((DIALZ - 0.35 - ro.z) / (bite.z - ro.z));
  gL.xy += vec2(0.10 + 0.12 * sin(sway) + 0.45 * uMid * k, 0.10 + 0.06 * cos(sway * 1.3));
  float lamp = backlight * (0.50 + 0.25 * k + 0.75 * hit);
  vec3 warm = mix(uColor2, vec3(1.0), 0.10);

  vec3 fw = normalize(ta - ro);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  vec3 rd = normalize(fw * 1.55 + uv.x * rt + uv.y * up);
  float px = 1.0 / (1.55 * unit);
  gInv = 1.0 / vec2(max(length(rd.xy), 1e-3), -rd.z);

  float td = (DIALZ - ro.z) / rd.z;

  gRd = rd; gPx = px; gK = k; gHit = hit; gLamp = lamp; gWarm = warm;
  gB1 = vec3(k01, th); gB2 = vec3(k12, th);

  // ---- the wheels: two bounded slabs, front to back ----
  vec3 col = vec3(0.0);
  bool sky = true;
  float tEnd = td;
  vec2 cov = vec2(0.0);
  vec3 rim[2];
  rim[0] = rim[1] = vec3(0.0);
  for (int l = 0; l < 2; l++) {
    float top = l == 0 ? th * 1.72 : zb + th * 2.25;
    float bot = l == 0 ? -th * 1.72 : zb - th * 2.25;
    float t = (top - ro.z) / rd.z, t1 = (bot - ro.z) / rd.z;
    // the ray can only cross the circles of two wheels in one slab (the outer
    // two of the front train never overlap): pick them, forget the others
    vec2 pa = ro.xy + rd.xy * t, pd = rd.xy * (t1 - t);
    vec4 wa = l == 0 ? w0 : w3, ga = l == 0 ? g0 : g3;
    vec4 wb = l == 0 ? w1 : w4, gb = l == 0 ? g1 : g4;
    bool na = near(pa, pd, wa.xy, wa.z + gM * 0.95 + 0.055), nb = near(pa, pd, wb.xy, wb.z + gM * 0.95 + 0.055);
    if (l == 0 && !na) { wa = w2; ga = g2; na = near(pa, pd, wa.xy, wa.z + gM * 0.95 + 0.055); }
    if (!na && !nb) continue;
    if (!na) { wa = wb; ga = gb; nb = false; }
    // only hubs and shafts stand out of the rims: away from them the march
    // starts on the face of the wheel itself
    if (!near(pa, pd, wa.xy, wa.z * 0.24) && !(nb && near(pa, pd, wb.xy, wb.z * 0.24))) {
      float zc = l == 0 ? 0.0 : zb, he = l == 0 ? th : th * 1.7;
      t = (zc + he + 0.0005 - ro.z) / rd.z;
      t1 = (zc - he - ro.z) / rd.z;
    }
    // A ray keeps the first edge it grazes and the first surface it hits: the
    // edge covers what is behind it in proportion, no stair steps, inside the
    // wheels as well as around them. A graze lasts several samples: e0 is
    // the most of the bevel, coloured where it begins (t0): further down it has
    // already turned dark. te, edge is the closest on the flank under it. Both count
    // by coverage, or a flank thinner than a pixel comes and goes along the edge.
    float last = 1e3, tl = t, te = 0.0, edge = 0.0, t0 = 0.0, e0 = 0.0, sliver = 0.0, lat = 1.0 / gInv.x;
    bool sl = false, se = false, s0 = false, solid = false;
    for (int s = 0; s < 24; s++) {
      vec3 p = ro + rd * t;
      float go, go2;
      gMin = 2.0 * px * t;
      float d = wheel(p, wa, ga, go), top = gTop;
      bool sb = false;
      if (nb) { float d2 = wheel(p, wb, gb, go2); sb = d2 < d; if (sb) top = gTop; d = min(d, d2); go = min(go, go2); }
      float cone = d / (px * t);
      // moving away from it, or gone too far to have been coming at it
      if (edge <= 0.0 && last < 1.4 && (cone > last || (t - tl) * lat > 3.0 * px * t)) {
        edge = 1.45 - last; te = tl; se = sl;
      }
      if (edge <= 0.0 && top > -1e-4 && cone >= 0.4 && 1.45 - cone > max(e0, 0.05)) {
        if (e0 <= 0.0) { t0 = t; s0 = sb; }
        e0 = min(1.45 - cone, 1.0);
      }
      // a wall facing the ray is wide and covers its own edge, one seen almost
      // from the side is a sliver and lets the bevel through
      sliver = 1.0 - smoothstep(0.06, 0.20, (last - cone) * px * t / max(t - tl, 1e-5) - (top > 0.0 ? 0.12 : 0.0));
      last = cone; tl = t; sl = sb;
      if (t > t1) break;
      if (cone < 0.4) { solid = true; break; }
      // beside a bevel the closest point is on its curve: no leaps there, and
      // always a sample level with its lower end
      t += top > 0.0 && cone < 2.5 ? min(max(d, min(go, gMin)), top * gInv.y + 2e-5) : max(d, go);
    }
    // out of steps while skimming along a wall: that is a hit
    if (!solid && t <= t1 && last < 2.5) solid = true;
    if (edge <= 0.0 && solid && e0 * sliver > 0.0) { edge = e0 = e0 * sliver; te = t0; se = s0; }
    if (edge > 0.0) {
      vec3 c = se ? shade(ro + rd * te, te, wb, gb, l == 0) : shade(ro + rd * te, te, wa, ga, l == 0);
      edge = min(edge, 1.0);
      if (e0 > 0.0 && t0 < te) {
        vec3 c0 = s0 ? shade(ro + rd * t0, t0, wb, gb, l == 0) : shade(ro + rd * t0, t0, wa, ga, l == 0);
        c = mix(c, c0, min(e0 / edge, 1.0));
      }
      cov[l] = edge;
      rim[l] = c;
      if (edge > 0.5) tEnd = min(tEnd, te);
    }
    if (solid) {
      vec3 c = sl ? shade(ro + rd * tl, tl, wb, gb, l == 0) : shade(ro + rd * tl, tl, wa, ga, l == 0);
      col = c;
      sky = false;
      tEnd = min(tEnd, tl);
      break;
    }
  }
  // ---- the dial: opal glass, iron glazing bars, hour marks ----
  if (sky) {
    vec2 dq = ro.xy + rd.xy * td - (k01 + vec2(0.05, 0.1));
    float dr = length(dq), pw = px * td;
    float hot = length(ro.xy + rd.xy * td - gL.xy);
    float da = atan(dq.y, dq.x);
    float h12 = abs(da - TAU / 12.0 * floor(da * 12.0 / TAU + 0.5)) * dr;
    float h60 = abs(da - TAU / 60.0 * floor(da * 60.0 / TAU + 0.5)) * dr;
    float bars = min(max(h12 - 0.035, abs(dr - 1.36) - 0.13), max(h60 - 0.010, abs(dr - 1.60) - 0.035));
    bars = min(bars, min(min(abs(dr - 1.13), abs(dr - 1.53)), abs(dr - 1.67)) - 0.009);
    bars = min(bars, max(h12 - 0.007, dr - 1.13));
    bars = min(bars, abs(dr - 0.55) - 0.007);
    float glass = smoothstep(-pw, pw, bars) * (1.0 - smoothstep(-pw, pw, dr - 1.74));
    col = (warm * (1.0 * exp(-hot * hot * 2.2) + 0.34 * exp(-hot * 1.1)) + vec3(1.6) * exp(-hot * hot * 12.0)) * glass * lamp;
    // mids: the hour ring lights up by itself, away from the lamp
    col += mix(warm, vec3(1.0), 0.12) * 0.42 * uMid * k * backlight * glass * smoothstep(1.13, 1.45, dr);
  }

  // the edges go over what is behind them back to front, blended as the eye will
  // see them after tone mapping: against the lamp a linear mix is all lamp
  for (int l = 1; l >= 0; l--) {
    vec3 a = mix(col / (1.0 + col), rim[l] / (1.0 + rim[l]), cov[l]);
    col = a / (1.0 - a);
  }

  // ---- shafts of light in the dust: is the lamp visible from here? ----
  // In front of the train its own shadow decides, between the planes the rear
  // wheels do, and what they let through dims the front stretch as a whole.
  float ph = max(dot(rd, normalize(gL - ro)), 0.0);
  float phase = 0.08 + 0.9 * pow(ph, 9.0) + 1.8 * pow(ph, 60.0);
  float jit = 0.32 + 0.36 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float tz = -ro.z / rd.z, tq = (zb - ro.z) / rd.z;
  float haze = 0.0, open = 0.35;
  if (tEnd > tz) {
    float dt = (min(tEnd, tq) - tz) / 5.0;
    open = 0.0;
    // where the shadows of this stretch fall on the plane: a segment again
    vec2 a = ro.xy + rd.xy * tq, b = ro.xy + rd.xy * tz;
    b += (gL.xy - b) * (zb / gL.z) - a;
    bool n3b = near(a, b, w3.xy, w3.z + gM * 0.95 + 0.055), n4b = near(a, b, w4.xy, w4.z + gM * 0.95 + 0.055);
    for (int i = 0; i < 5; i++) {
      vec3 s = ro + rd * (tz + (float(i) + jit) * dt);
      vec3 tl = gL - s;
      vec2 c = s.xy + tl.xy * ((zb - s.z) / tl.z);
      float d = 1.0;
      if (n3b) d = flat2(c, w3, g3);
      if (n4b) d = min(d, flat2(c, w4, g4));
      float v = smoothstep(-0.09, 0.055, d);
      open += v * 0.2;
      haze += v * dt / (0.35 + dot(tl, tl) * 1.1);
    }
    // from nothing at the plane itself: a step here cuts the flanks in two
    open = mix(0.35, open, smoothstep(0.0, 0.35, min(tEnd, tq) - tz));
  }
  {
    float t0 = (1.15 - ro.z) / rd.z, dt = (min(tEnd, tz) - t0) / 6.0;
    vec2 a = ro.xy + rd.xy * tz, b = ro.xy + rd.xy * t0;
    b += (gL.xy - b) * (1.15 / (1.15 - gL.z)) - a;
    bool na = near(a, b, w0.xy, w0.z + gM * 0.95 + 0.055), nb = near(a, b, w1.xy, w1.z + gM * 0.95 + 0.055), nc = near(a, b, w2.xy, w2.z + gM * 0.95 + 0.055);
    for (int i = 0; i < 6; i++) {
      vec3 s = ro + rd * (t0 + (float(i) + jit) * dt);
      vec3 tl = gL - s;
      vec2 c = s.xy - tl.xy * (s.z / tl.z);
      // the penumbra opens with the distance from the wheel that casts it
      float d = 1.0, pen = -0.05 - 0.05 * s.z;
      if (na) d = flat2(c, w0, g0);
      if (nb && d > pen) d = min(d, flat2(c, w1, g1));
      if (nc && d > pen) d = min(d, flat2(c, w2, g2));
      haze += smoothstep(pen, 0.045, d) * (0.3 + 0.7 * open) * dt / (0.35 + dot(tl, tl) * 1.1);
    }
  }
  col += mix(warm, vec3(1.0), 0.35 * pow(ph, 60.0)) * haze * lamp * phase * (0.55 + 0.25 * hit);

  // ---- the bite: where two teeth meet, the kick strikes sparks ----
  // seconds since the kick, from its decay (0.85 a frame at 60)
  float age = -0.1026 * log(clamp(uBassHit, 0.01, 1.0));
  // one pattern per kick, also off the clock: go back to when it struck, from
  // the decay of the hit (0.85 a frame) at around 150 BPM
  float struck = floor(uBeatClock + 0.256 * log(max(uBassHit, 0.02)) + 0.25);
  float bseed = struck - 512.0 * floor(struck / 512.0);
  for (int i = 0; i < 2; i++) {
    vec3 kp = vec3(i == 0 ? k01 : k12, th) - ro;
    float z = dot(kp, fw);
    vec2 s = uv - vec2(dot(kp, rt), dot(kp, up)) * 1.55 / z;
    float d2 = dot(s, s);
    if (d2 > 0.16 || hit < 0.002) continue;
    float fl = 1.0 - smoothstep(0.02, 0.16, d2);
    vec3 sp = uColor3 * (0.0005 / (d2 + 0.0009)) + vec3(1.0) * (0.00010 / (d2 + 0.00010));
    // they leave along the tangent, both ways, like off a grinder
    vec3 st = vec3(0.0);
    // thrown from the contact itself, slowed by the air, pulled down
    float tt = age + 0.012, dr = exp(-5.0 * tt), reach = 0.62 * (1.0 - dr) + 1.1 * tt * tt + 0.002;
    vec2 tn = i == 0 ? vec2(-sin(a01), cos(a01)) : vec2(-sin(a12), cos(a12));
    if (d2 < reach * reach) for (int j = 0; j < 12; j++) {
      float h = hash21(vec2(float(j) + 17.0 * float(i), bseed));
      float g = fract(h * 57.31), e = fract(h * 913.7);
      vec2 di = normalize(tn * (j % 2 == 0 ? 1.0 : -1.0) + vec2(-tn.y, tn.x) * (h - 0.5) * 1.8);
      vec2 v = di * (0.5 + 2.6 * g * g);
      vec2 hd = v * (1.0 - dr) * 0.2 - vec2(0.0, 1.1) * tt * tt;
      vec2 vel = v * dr - vec2(0.0, 2.2) * tt;
      vec2 tail = vel * min(tt, 0.018 + 0.045 * e);
      vec2 w = s - hd;
      float u = clamp(-dot(w, tail) / max(dot(tail, tail), 1e-7), 0.0, 1.0);
      float l = length(w + tail * u);
      float wd = mix(0.0008, 0.0002, u * u) * (0.6 + 0.7 * e);
      float ln = clamp((wd - l) * unit + 0.5, 0.0, 1.0) * min(1.0, 2.0 * wd * unit);
      float life = 1.0 - smoothstep(0.4, 1.0, age / (0.14 + 0.26 * e));
      st += mix(vec3(1.0), uColor3, 0.25 + 0.75 * u) * ln * (1.0 - u) * (0.8 + 6.0 * h * h) * life;
    }
    col += st * k * fl;
    col += sp * hit * fl;
  }

  gl_FragColor = vec4(col, 1.0);
}
