precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uBassHit;
uniform float uBeatClock;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;

varying vec2 vUv;

uniform float scrap;
uniform float swing;
uniform float dust;
uniform float coil;

// Elettromagnete: the disc of a scrapyard crane over a heap of iron bales.
// One bar is one haul: the coil comes on and rips them up on beat 1, they hang
// in a beard on 2 and 3, the current goes on 4 and everything falls. All of it
// is closed form in uBeatClock, no state. Each bale is found by its bounding
// sphere and marched alone in its own space, so 21 of them cost what one or two
// do; disc and chains are a second short march behind a bounding test. A ray
// that only grazes an object keeps its coverage: that is the antialiasing.

const float TAU = 6.2831853;
const int N = 21;
const float DISC_Y = 2.72;   // underside of the disc above the floor
const float ROPE = 3.4;      // pivot of the swing above the disc
const float COIL_R = 0.86;
const float FOCAL = 1.5;
const float EDGE = 0.7;

bool gBales;     // can this pixel see a bale or its shadow
vec2 gHTh, gHYaw, gLag;  // swing and turn the beard follows, and how far each storey trails
vec3 gRattle, gHum;
vec3 gHalf;      // bale being marched
float gSeed;
vec4 gTube;      // a length of pipe or box section left in the bale: y, z, radius, box or round
float gBar, gB, gK, gT, gDiscY, gDeal, gNext;

vec2 gTh;
mat3 gRig;       // disc space to world, about the pivot
float gFlood;    // where the floodlight stands, as an azimuth
float gCoil;     // light the coil gives now
float gFill;     // the floodlight without the kick: it breathes with the mids
vec3 gCold;      // the floodlight: the kick at full level turns it into a white flash
vec3 gAir;       // the same light in haze and dust, where the flash is held back: the far ground stays black
float gPx;       // width of a pixel at distance 1

// a handful of evenly spread values per bale: no sine, it runs 21 times a pixel
float spread(float i, float k) { return fract(i * 0.6180340 + k * 0.7548777 + i * k * 0.2360680); }
// no sine here either: the noise runs a few dozen times a pixel
float hash21(vec2 p) {
  p = fract(p * vec2(0.7548777, 0.5698403));
  p += dot(p, p.yx + 23.7);
  return fract((p.x + p.y) * p.x * 7.31);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x), f.y);
}

// ---- the crane: a pendulum that also turns on its chains ----
vec2 swingAt(float c) {
  float a = clamp(swing, 0.0, 2.0) * 0.067;
  return a * vec2(sin(c * TAU / 8.0), 0.6 * sin(c * TAU / 16.0 + 1.0));
}
float yawAt(float c) { return clamp(swing, 0.0, 2.0) * 0.49 * sin(c * TAU / 16.0); }

mat3 rigAt(float c) {
  vec2 a = swingAt(c);
  float y = yawAt(c);
  vec2 cx = vec2(cos(a.x), sin(a.x)), cz = vec2(cos(a.y), sin(a.y)), cy = vec2(cos(y), sin(y));
  return mat3(1.0, 0.0, 0.0, 0.0, cz.x, -cz.y, 0.0, cz.y, cz.x)
       * mat3(cx.x, cx.y, 0.0, -cx.y, cx.x, 0.0, 0.0, 0.0, 1.0)
       * mat3(cy.x, 0.0, cy.y, 0.0, 1.0, 0.0, -cy.y, 0.0, cy.x);
}
vec3 toLocal(vec3 p) { return (p - vec3(0.0, gDiscY + ROPE, 0.0)) * gRig + vec3(0.0, ROPE, 0.0); }

// ---- the bales ----
// Half sizes, places on the heap and places in the beard (disc space, w = heading).
// The places were relaxed offline until no two boxes cut into each other, with
// room for the small offsets of pose(): thirteen on the floor, seven on top, one at
// the peak; nine against the disc, eight under them, four at the tip.
const vec3 HALF[N] = vec3[N](
  vec3(0.215, 0.185, 0.214), vec3(0.249, 0.173, 0.197), vec3(0.228, 0.211, 0.220),
  vec3(0.262, 0.198, 0.202), vec3(0.241, 0.186, 0.225), vec3(0.220, 0.174, 0.208),
  vec3(0.254, 0.212, 0.191), vec3(0.233, 0.199, 0.214), vec3(0.212, 0.187, 0.196),
  vec3(0.246, 0.175, 0.219), vec3(0.225, 0.212, 0.202), vec3(0.259, 0.200, 0.225),
  vec3(0.238, 0.188, 0.208), vec3(0.217, 0.176, 0.190), vec3(0.251, 0.214, 0.213),
  vec3(0.230, 0.201, 0.196), vec3(0.264, 0.189, 0.219), vec3(0.243, 0.177, 0.202),
  vec3(0.222, 0.215, 0.224), vec3(0.256, 0.202, 0.207), vec3(0.235, 0.190, 0.230));
const vec4 HEAP[N] = vec4[N](
  vec4(1.392, 0.185, 0.068, 0.19), vec4(-1.280, 0.173, -0.349, 1.98), vec4(0.578, 0.211, -0.900, -0.30),
  vec4(-0.795, 0.198, 0.197, -0.74), vec4(0.768, 0.186, 0.397, 0.45), vec4(-0.348, 0.174, -0.768, 1.28),
  vec4(-0.402, 0.212, 0.679, -0.37), vec4(0.718, 0.199, -0.386, 0.01), vec4(-0.580, 0.187, -0.258, 0.74),
  vec4(0.216, 0.175, 0.608, 0.18), vec4(0.016, 0.212, -0.455, 1.14), vec4(-0.212, 0.200, 0.136, 1.74),
  vec4(0.339, 0.188, 0.025, -0.70), vec4(-0.433, 0.591, 0.120, -0.05), vec4(0.748, 0.629, 0.274, 0.19),
  vec4(0.003, 0.616, -0.433, 1.57), vec4(-0.180, 0.604, 0.677, 0.84), vec4(0.522, 0.592, -0.246, 1.86),
  vec4(-0.518, 0.630, -0.374, 1.38), vec4(0.136, 0.617, 0.180, 2.07), vec4(-0.014, 1.000, 0.125, -0.35));
const vec4 BEARD[N] = vec4[N](
  vec4(0.283, -1.084, -0.231, 0.93), vec4(-0.203, -1.129, 0.254, 1.56), vec4(0.308, -1.052, 0.326, -0.09),
  vec4(-0.341, -1.045, -0.291, -0.19), vec4(0.476, -0.640, -0.266, 0.88), vec4(-0.416, -0.567, -0.417, 2.11),
  vec4(0.020, -0.242, 0.680, 0.35), vec4(0.098, -0.696, -0.589, 0.84), vec4(-0.545, -0.652, 0.069, -0.20),
  vec4(0.453, -0.580, 0.337, 0.06), vec4(-0.019, -0.656, 0.068, 1.11), vec4(-0.251, -0.679, 0.551, 0.87),
  vec4(0.729, -0.218, -0.068, -1.69), vec4(-0.299, -0.206, -0.320, 0.61), vec4(-0.512, -0.244, 0.508, 1.16),
  vec4(0.475, -0.231, -0.543, 2.14), vec4(-0.698, -0.219, -0.022, 0.47), vec4(0.404, -0.207, 0.325, 2.27),
  vec4(0.003, -0.245, -0.733, 0.97), vec4(-0.148, -0.232, 0.180, 2.55), vec4(0.196, -0.220, -0.162, -0.79));

// bales past the count stay on the floor
float keep(float i) { return clamp((scrap - 20.0 + i) * 2.5 - 0.75, 0.0, 1.0); }

// how far bale i is along its trip: 0 on the heap, 1 against the disc
float trip(float j, float h) {
  // up: pulled harder the closer it gets, one knock against the disc; down: a
  // free fall and one hop. t = 1 is contact, either way
  float t = gB < 3.0 ? (gB - j * 0.0105 - 0.11 * h) / 0.55 : (gB - 3.0 - 0.08 * h) / 0.5;
  float a = clamp(t, 0.0, 1.0), w = clamp((t - 1.0) / 0.45, 0.0, 1.0);
  w *= 0.2 * (1.0 - w);
  float k = gB < 3.0 ? a * a * (0.3 + 0.7 * a) - w : 1.0 - a * a + w;
  // the music decides how many go, the top of the heap first, never how high they stop;
  // in silence they all sit on the ground
  return k * smoothstep(0.045 * j, 0.045 * j + 0.10, gK);
}
float lift(float i) { return trip(20.0 - i, spread(i, gBar + 5.0)) * keep(i); }

// between the heap and the beard
vec3 place(int i, float l) {
  // the swing is small enough to lean the beard instead of rotating it
  vec3 b = BEARD[i].xyz;
  vec2 hz = vec2(gHYaw.x * b.x - gHYaw.y * b.z, gHYaw.y * b.x + gHYaw.x * b.z);
  vec3 hq = vec3(hz + gHTh * (ROPE - b.y) + gLag * b.y * b.y, gDiscY + b.y + dot(hz, gHTh)).xzy;
  return mix(HEAP[i].xyz, hq, l);
}

// this bale's own offset, dealt anew while it hangs; what never leaves the floor
// never moves, and with no music nothing does
vec2 dealt(float i) {
  return (mix(vec2(spread(i, gBar), spread(i + 9.0, gBar)), vec2(spread(i, gNext), spread(i + 9.0, gNext)), gDeal) - 0.5)
       * keep(i) * gK;
}

// Centre and lift of a bale. Worked out again wherever it is needed: keeping the
// 21 in an array sends every global of the shader to memory and costs more.
vec4 pose(int i, float l, vec2 jt) {
  // the kick rattles what hangs; with no music the heap itself hums
  vec3 sg = vec3(jt.x, -jt.y, jt.y - jt.x) * 2.0;
  return vec4(place(i, l) + vec3(jt.x, 0.0, jt.y) * 0.05 * (1.0 - l) + sg * gRattle * min(l * 1.5, 1.0) + vec3(gHum.x, 0.0, gHum.z), l);
}

mat3 baleRot(int i, float l, vec2 j) {
  vec2 g = vec2(j.y, j.x - j.y) * 0.8;
  float ht = i < 13 ? 0.0 : 0.14, bt = i < 4 ? 0.9 : i < 12 ? 0.8 : 0.2;
  vec3 a = vec3(mix(HEAP[i].w, BEARD[i].w, l) + 0.35 * j.x, g * mix(ht, bt, l));
  a += vec3(j.y, g) * 9.0 * l * (1.0 - l);       // tumbling on the way
  vec3 c = cos(a), s = sin(a);
  return mat3(c.x, 0.0, -s.x, 0.0, 1.0, 0.0, s.x, 0.0, c.x)
       * mat3(1.0, 0.0, 0.0, 0.0, c.y, s.y, 0.0, -s.y, c.y)
       * mat3(c.z, s.z, 0.0, -s.z, c.z, 0.0, 0.0, 0.0, 1.0);
}

void setBale(int i) {
  float f = float(i), a = spread(f, 3.0), b = spread(f, 7.0);
  gHalf = HALF[i];
  gSeed = f * 1.37;
  gTube = vec4((a - 0.5) * 1.1 * gHalf.y, (b - 0.5) * 1.1 * gHalf.z, 0.030 + 0.022 * b, step(0.55, a));
  if (fract(f * 0.7548777) > 0.62) gTube.x = 9.0;      // not in every one
}
float tubeAt(vec3 p) {
  vec2 v = p.yz - gTube.xy;
  return mix(length(v), max(abs(v.x), abs(v.y)), gTube.w);
}
// a pressed block: every wave is a fold with flat sides and a sharp crease
float mapBale(vec3 p) {
  vec3 q = abs(p) - gHalf + 0.018;
  float d = length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - 0.018;
  vec3 w = abs(fract(vec3(dot(p, vec3(2.3, 1.1, -1.7)), dot(p, vec3(-1.2, 2.9, 1.4)), dot(p, vec3(1.9, -1.5, 2.6))) + gSeed * vec3(1.0, 1.7, 2.3)) - 0.5);
  d += 0.024 * (w.x + w.y + w.z);
  // the pipe sticks out at both ends; its bore is painted on: a real wall is thinner than a pixel
  return min(d, max(tubeAt(p) - gTube.z, abs(p.x) - gHalf.x - 0.055));
}

// a lattice of triangles, each one flat: slope in xy, height in z, and how far
// inside its triangle the point is in w (0 on a crease)
vec4 facets(vec2 p) {
  vec2 s = p + (p.x + p.y) * 0.3660254, i = floor(s);
  s -= i;
  vec2 f = p - i + (i.x + i.y) * 0.2113249;
  vec2 o = s.x > s.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec2 a = o - 0.2113249;
  const float b = 0.5773503;
  float h = hash21(i), ha = hash21(i + o) - h, hb = (hash21(i + 1.0) - h) / b;
  // the slope that meets both far corners
  vec2 g = vec2(ha - a.y * hb, a.x * hb - ha) / (a.x - a.y);
  return vec4(g, h + dot(g, f), min(min(s.x, s.y), min(1.0 - max(s.x, s.y), abs(s.x - s.y))));
}

// ---- disc and chains, disc space (y up, underside at 0) ----
float sdCyl(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}

float mapDisc(vec3 p) {
  float r = length(p.xz);
  float d = sdCyl(vec2(r, p.y - 0.15), vec2(0.97, 0.12)) - 0.025;
  // a chamfered crown, then the hub
  d = min(d, max(sdCyl(vec2(r, p.y - 0.34), vec2(0.80, 0.09)), (r - 0.80 + (p.y - 0.28) * 1.6) * 0.53));
  d = min(d, sdCyl(vec2(r, p.y - 0.46), vec2(0.24, 0.14)) - 0.02);
  // ribs around the shell
  vec3 q = abs(vec3(r - 0.99, p.y - 0.15, 0.0)) - vec3(0.055, 0.115, 0.024);
  if (max(q.x, q.y) < 0.15) q.z = abs((fract(atan(p.z, p.x) / TAU * 24.0) - 0.5) * TAU / 24.0 * r) - 0.024;
  d = min(d, length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - 0.006);
  // the slot the coil sits in
  d = max(d, -sdCyl(vec2(r - COIL_R, p.y), vec2(0.085, 0.05)));
  return min(d, length(vec2(r - COIL_R, p.y - 0.03)) - 0.052);
}

const vec2 CH0 = vec2(0.70, 0.40);   // (radius, height) of the lug
const vec2 CH1 = vec2(0.03, 2.60);   // where the three meet
float mapChain(vec3 p) {
  float a = atan(p.z, p.x);
  a -= floor(a / (TAU / 3.0) + 0.5) * TAU / 3.0;
  float r = length(p.xz);
  vec2 ax = normalize(CH1 - CH0);
  vec2 v = vec2(r * cos(a), p.y) - CH0;
  float u = dot(v, ax);
  float len = distance(CH0, CH1);
  vec2 o = vec2(dot(v, vec2(-ax.y, ax.x)), r * sin(a));
  const float L = 0.105;                      // one link, half of it inside the next
  float id = clamp(floor(u / L + 0.5), 0.0, floor(len / L));
  float d = 1e3;
  for (int k = 0; k < 2; k++) {
    float n = id + (k == 0 ? 0.0 : sign(u / L - id));
    vec2 w = mod(n, 2.0) < 0.5 ? o : o.yx;
    vec3 q = vec3(w.x, max(abs(u - n * L) - 0.050, 0.0), w.y);
    d = min(d, length(vec2(length(q.xy) - 0.034, q.z)) - 0.0145);
  }
  // the lug
  return min(d, length(vec3(v + vec2(0.0, 0.03), o.y)) - 0.075);
}

float mapRig(vec3 p) { return p.y < 0.36 ? mapDisc(p) : min(mapDisc(p), mapChain(p)); }

float raySeg(vec3 ro, vec3 rd, vec3 a, vec3 b) {
  vec3 u = b - a, w = ro - a;
  float B = dot(rd, u), C = dot(u, u), D = dot(rd, w), E = dot(u, w);
  float s = clamp((E - B * D) / max(C - B * B, 1e-4), 0.0, 1.0);
  vec3 q = w - u * s;
  return length(q - rd * dot(q, rd));
}

// ---- light ----
// A face seen edge on is thinner than a pixel: what it would mirror comes out as a
// row of dashes. Its normal leans to the viewer, so it fades into the face beside it.
vec3 lean(vec3 n, vec3 rd, float m) { return normalize(n - rd * max(m + dot(n, rd), 0.0)); }
vec3 metal(vec3 p, vec3 n, vec3 rd, vec3 alb, float rough, float ao, float sh, float rim) {
  vec3 lp = vec3(0.0, gDiscY - 0.03, 0.0) + vec3(gTh.x * ROPE, 0.0, gTh.y * ROPE);
  vec2 dir = (p.xz - lp.xz) / max(length(p.xz - lp.xz), 0.5);
  // far below the ring is a disc of light, close by it is the piece overhead
  float near = smoothstep(2.2, 0.4, gDiscY - p.y);
  lp.xz += dir * COIL_R * near;
  vec3 l = lp - p;
  float d2 = dot(l, l);
  l /= sqrt(d2);
  float e = 1.0 / (0.34 + d2);      // held back close by, or the top storey is one flat patch
  float dif = clamp((dot(n, l) + 0.25) / 1.25, 0.0, 1.0);
  float pw = mix(110.0, 12.0, rough);
  float sp = pow(max(dot(n, normalize(l - rd)), 0.0), pw) * (0.4 + 0.02 * pw);
  vec3 col = uColor1 * gCoil * e * sh * (alb * dif * 2.4 + sp * 0.7);
  // cold light from behind: only the edges take it
  vec3 bl = normalize(vec3(-0.55, 0.50, 0.75));
  float fr = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 3.0);
  float bd = max(dot(n, bl), 0.0);
  col += gCold * ao * (bd * 1.1 * (alb + 0.25) + fr * rim * smoothstep(-0.3, 0.6, dot(n, bl)));
  // rough steel mirrors the yard: floodlight low behind, a lamp over our shoulder
  vec3 rf = reflect(rd, n);
  float en = 0.9 * smoothstep(0.35, 0.95, dot(rf, normalize(vec3(0.10, 0.35, 1.0)))) + 0.55 * smoothstep(0.72, 0.97, dot(rf, normalize(vec3(-0.65, 0.55, -0.6))));
  // bare sheet also catches a strip light: that hard glint is what says iron
  en += 1.7 * (1.0 - rough) * (1.0 - rough) * smoothstep(0.28, 0.0, abs(rf.y - 0.30 + 0.35 * rf.x)) * smoothstep(0.2, -0.6, rf.z);
  col += mix(gCold, uColor3, 0.35) * en * ao * (0.10 + 0.9 * alb) * mix(1.0, 0.45, rough);
  // a breath of front fill so the faces have planes
  col += mix(uColor2, uColor3, 0.5) * alb * ao * (0.07 + 0.42 * max(dot(n, normalize(vec3(0.7, 0.5, -0.8))), 0.0));
  return col;
}

// bales between p and the coil, and bales crowding p
vec2 occlude(vec3 p, vec3 n, int self) {
  if (!gBales) return vec2(1.0);
  // the coil is a ring: what matters is the arc on this side of the beard
  vec2 o = p.xz - gTh * ROPE;
  float rad = length(o);
  if (rad > 2.4) return vec2(1.0);
  vec3 l = vec3(gTh * ROPE + o / max(rad, 0.6) * COIL_R * 0.9, gDiscY).xzy - p;
  float len = length(l);
  l /= len;
  float sh = 1.0, ao = 0.0, all = trip(10.0, 0.5);     // soft shadows do with one trip for all
  // The point goes into the frame of the beard once, instead of 20 bales out of it. On the
  // way up or down the two frames are blended, too soft and too short to tell.
  float by = p.y - gDiscY;
  vec2 bz = p.xz - gHTh * (ROPE - by) - gLag * by * by;
  mat2 yw = mat2(gHYaw.x, -gHYaw.y, gHYaw.y, gHYaw.x);
  vec3 pb = vec3(yw * bz, by).xzy;
  if (keep(float(self)) * all > 0.5) { n.xz = yw * n.xz; l.xz = yw * l.xz; }
  for (int k = 0; k < N; k++) {
    if (k == self) continue;
    vec3 v = mix(HEAP[k].xyz - p, BEARD[k].xyz - pb, all * keep(float(k)));
    float d2 = dot(v, v);
    const float R = 0.36;
    float tt = dot(v, l);
    float ds = sqrt(max(d2 - tt * tt, 0.0));
    float soft = 0.10 + 0.22 * tt;
    float s = smoothstep(R * 0.72 + soft, max(R * 0.72 - soft, 0.0), ds) * smoothstep(0.0, 0.25, tt) * step(tt, len);
    sh *= 1.0 - 0.8 * s;
    ao += clamp(dot(n, v) / sqrt(d2) + 0.2, 0.0, 1.0) * R * R / (d2 + 0.02);
  }
  return mix(vec2(max(sh, 0.12), 1.0 / (1.0 + 1.6 * ao)), vec2(1.0), smoothstep(1.7, 2.4, rad));
}

// rim 0 is a layer only grazed: a pixel of it, so nothing on it may glint
vec3 shadeBale(vec3 ro, vec3 rd, float t, int id, float rim) {
  vec3 p = ro + rd * t;
  float fi = float(id);
  setBale(id);
  vec2 jt = dealt(fi);
  vec4 ps = pose(id, lift(fi), jt);
  mat3 m = baleRot(id, ps.w, jt);
  vec3 q = (p - ps.xyz) * m;
  vec2 k = vec2(1.0, -1.0);
  float e = max(0.004, t * gPx * 3.0);     // three pixels: an edge between faces is a gradient
  // Read a little past the surface: the turn of an edge then falls on the face that looks
  // at us, where it has pixels to happen in, and not on the one seen edge on.
  vec3 qi = q + rd * m * e * EDGE;
  vec3 n = k.xyy * mapBale(qi + k.xyy * e) + k.yyx * mapBale(qi + k.yyx * e) +
           k.yxy * mapBale(qi + k.yxy * e) + k.xxx * mapBale(qi + k.xxx * e);
  float flat1 = smoothstep(0.70, 0.99, length(n) / (4.0 * e));   // the slopes disagree where two faces meet
  // where the normal turns inside a pixel it sweeps past every lamp: that pixel must not mirror
  float bend = smoothstep(0.995, 0.90, length(n) / (4.0 * e));
  n = normalize(n);
  // the face we are on and its two directions
  vec3 aq = abs(q) / gHalf, an = abs(n);
  vec3 U = vec3(1.0, 0.0, 0.0), V = vec3(0.0, 1.0, 0.0);
  float side = 0.0;
  if (an.x > max(an.y, an.z)) { U = vec3(0.0, 0.0, 1.0); side = 1.0; }
  else if (an.y > an.z) { V = vec3(0.0, 0.0, 1.0); side = 2.0; }
  vec2 u = vec2(dot(q, U), dot(q, V)) + vec2(fi * 3.1, side * 5.0);
  // seen edge on, everything on the face is thinner than a pixel: it goes before it can crawl
  float nv = max(-dot(m * n, rd), 0.04), foot = t * gPx / nv;
  float fine = (rim > 0.0 ? 1.0 : 0.3) / (1.0 + pow(foot / 0.011, 2.0));
  // and where two faces meet both fade to the same plain coat, so the change of face has no step
  fine *= flat1;
  // Crushed bodywork: a few big panels, each with its own coat and tilt, dented in flat
  // planes at two sizes.
  // Their slopes are read as differences over two pixels: a crease is then the average of
  // its two sides, with no line drawn along it and no staircase.
  const vec2 SA = vec2(4.6, 5.4), SB = vec2(8.0, 11.0);
  float h = max(foot * 1.6, 1e-3);
  vec4 A = facets(u * SA);
  // the small dents turn with the big one they sit in, or their lattice shows
  vec2 tw = normalize(vec2(1.0, A.x * 3.0)), bo = A.yx * 9.0 + 40.0;
  mat2 tm = mat2(tw.x, tw.y, -tw.y, tw.x);
  vec4 B = facets(tm * u * SB + bo);
  // Well inside a triangle both readings give its own slope: only its border pays for them,
  // and a layer only grazed shows too little of it.
  vec2 sA = rim <= 0.0 || A.w > h * 7.5 ? A.xy : (vec2(facets((u + vec2(h, 0.0)) * SA).z, facets((u + vec2(0.0, h)) * SA).z) - A.z) / (h * SA);
  vec2 sB = rim <= 0.0 || B.w > h * 19.0 ? B.xy : (vec2(facets(tm * (u + vec2(h, 0.0)) * SB + bo).z, facets(tm * (u + vec2(0.0, h)) * SB + bo).z) - B.z) / (h * SB);
  bend = clamp(bend + fine * (length(sA - A.xy) + 0.5 * length(sB - B.xy)), 0.0, 1.0);
  // the small ones are dealt anew in each big one: they die out before its border
  sB *= smoothstep(0.0, 0.03 + foot * 9.0, A.w);
  // only some of the big creases gather dirt: outlined all round, the sheet reads as cracked glass
  float fold = 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.03 + foot * 7.0, A.w)) * smoothstep(0.55, 0.75, A.z);
  float lean1 = spread(fi + side * 5.0, 2.0) - 0.5;
  float row = u.y * 4.2 + u.x * lean1 * 3.0 + A.z * 0.8, ir = floor(row);
  row -= ir;
  // the seams bend with the dents: this many rows to a unit, so that a seam is as wide everywhere
  float rs = max(length(vec2(lean1 * 3.0, 4.2) + 0.8 * A.xy * SA), 2.5);
  float cl = u.x * 2.3 - u.y * lean1 * 2.5 + A.z * 0.5 + hash21(vec2(ir, fi + side * 7.0)) * 5.0, ic = floor(cl);
  cl -= ic;
  float sd = min(min(row, 1.0 - row) / rs, min(cl, 1.0 - cl) / 2.3);       // to the nearest seam
  float in1 = smoothstep(0.0, 0.004 + foot * 1.5, sd);
  vec2 pc = vec2(hash21(vec2(ir * 5.0 + ic, fi * 3.0 + side)), 0.0);
  pc.y = fract(pc.x * 57.0);
  float seam = smoothstep(0.012 + foot, 0.002, sd) * fine;
  float gap = smoothstep(0.075, 0.0, (1.0 - row) / rs) * step(0.45, pc.x) * fine;     // in the shade of the panel above
  float lip = smoothstep(0.026, 0.012, row / rs) * smoothstep(0.0, 0.010, row / rs) * step(0.40, pc.y) * fine;   // a cut edge, bare
  // two steel straps on most of them, tight over the folds
  float sx = abs(abs(q.x) - gHalf.x * 0.52), sw = 0.003 + foot;
  float has = side == 1.0 ? 0.0 : step(0.25, fract(fi * 0.618)) * mix(0.35, 1.0, fine);
  float st = has * smoothstep(0.019 + sw, 0.019 - sw, sx), sg = has * smoothstep(0.040, 0.020, sx) * (1.0 - st) * fine;
  float tube = smoothstep(0.004, 0.0, tubeAt(q) - gTube.z) * smoothstep(0.985, 1.0, aq.x);
  vec2 gr = ((pc - 0.5) * vec2(0.45, 0.60) * in1 + sA * 0.42 + sB * 0.18 + vec2(0.0, 0.35 * gap - 0.45 * lip)) * (1.0 - 0.88 * st) * (1.0 - tube) * fine;
  n = lean(m * normalize(n - U * gr.x - V * gr.y), rd, mix(0.50, 0.10, fine));
  // one car, one colour: how much of it is left changes from bale to bale
  float coat = 0.15 + 0.55 * spread(fi, 5.0);
  vec3 paint = fract(fi * 0.37) < 0.62 ? uColor1 * 0.36 : uColor2 * 0.26;
  vec3 rust = mix(vec3(0.16, 0.08, 0.05), uColor1 * 0.12, 0.4);
  vec3 steel = vec3(0.20 + 0.26 * pc.x);
  float isp = step(pc.y, coat) * smoothstep(0.80, 0.72, A.z), isr = step(0.86, pc.y) * smoothstep(0.30, 0.45, B.z);
  vec3 mean = mix(vec3(0.30), paint, coat * 0.8);
  vec3 alb = mix(mean, mix(mix(steel, rust, isr), paint, isp), in1 * min(fine * 1.3, 1.0));
  float bare = max(lip * 0.6, max(st, tube * 0.7));
  float dark = (1.0 - 0.55 * gap) * (1.0 - 0.55 * seam * (1.0 - st)) * (1.0 - 0.45 * sg);
  alb = mix(alb * dark, vec3(0.55), bare);
  float rough = mix(mix(0.45, mix(0.16 + 0.30 * pc.x, 0.75, isr) + 0.18 * isp, fine), 0.18, max(st, tube * 0.7));
  rough = min(mix(0.7, rough, in1) + 0.35 * tube + bend, 1.0);
  vec2 oc = rim > 0.0 ? occlude(p + n * 0.02, n, id) : vec2(0.45, 0.5);     // a grazed pixel does with the average
  float bore = smoothstep(t * gPx, -t * gPx, tubeAt(q) - gTube.z + 0.010);     // the pipe is a black hole, not a lamp
  return (1.0 - 0.97 * bore) * metal(p, n, rd, alb, rough, oc.y * (1.0 - 0.4 * gap) * mix(1.0, fold, fine), oc.x, rim * (1.0 - bend));
}

vec3 shadeRig(vec3 lo, vec3 ld, vec3 ro, vec3 rd, float t, float rim) {
  vec3 q = lo + ld * t;
  vec2 k = vec2(1.0, -1.0);
  float e = max(0.003, t * gPx * 2.0);
  vec3 n = normalize(k.xyy * mapRig(q + k.xyy * e) + k.yyx * mapRig(q + k.yyx * e) +
                     k.yxy * mapRig(q + k.yxy * e) + k.xxx * mapRig(q + k.xxx * e));
  float r = length(q.xz);
  float cd = length(vec2(r - COIL_R, q.y - 0.03)) - 0.052;
  float a = atan(q.z, q.x);
  if (cd < max(0.004, t * gPx * 1.5)) {
    // windings, hot in the middle
    float w = 0.75 + 0.25 * sin(a * 150.0);
    float hot = max(-n.y, 0.0);
    return (uColor1 * (0.5 + 1.1 * hot) + vec3(1.0) * 0.35 * hot * hot * gCoil) * w * gCoil * 1.5
         * smoothstep(-0.05, 0.45, dot(gRig * n, -rd));     // it rolls off before its own edge, which nothing smooths
  }
  vec3 wn = gRig * n;
  if (r > 0.998 && q.y < 0.30) wn = lean(wn, rd, 0.30);        // the flanks of the ribs
  else if (q.y < 0.43) wn = lean(wn, rd, 0.14);
  float ao = q.y > 0.27 ? 1.0 : r < 0.965 && q.y < 0.10 ? 0.30 : 0.75;   // no sky reaches the slot
  vec3 c = metal(ro + rd * t, wn, rd, vec3(0.09 + 0.05 * noise(vec2(a * 9.0, q.y * 20.0 + r * 14.0))), 0.35, ao,
                 0.25 * smoothstep(0.24, 0.02, q.y) * smoothstep(0.93, 0.98, r),
                 q.y > 0.45 ? rim * 0.3 : rim);   // a link is a few pixels wide: its rim would sparkle
  // the slot walls and the underside glow with the coil
  c += uColor1 * gCoil * 0.10 * smoothstep(0.12, -0.01, q.y) * (exp(-abs(r - COIL_R) * 9.0) + 0.35 * exp(-abs(r - COIL_R) * 2.5) * (0.7 + 0.6 * noise(q.xz * 9.0)));
  return c;
}

// ---- the yard ----
float bar(vec2 p, vec2 a, vec2 b, float w) {
  vec2 u = b - a, v = p - a;
  float d = length(v - u * clamp(dot(v, u) / dot(u, u), 0.0, 1.0));
  float aa = 1.0 / uResolution.y;
  return smoothstep(w + aa, w - aa, d);
}
// a lattice crane far off: mast of height h, jib reaching r to the right
float crane(vec2 p, float h, float r) {
  if (abs(p.x) > r + 0.1 || p.y > h + r) return 0.0;
  const float W = 0.011;
  float aa = 1.0 / uResolution.y;
  // mast: two legs and the zigzag between them
  float c = 0.0;
  if (p.y < h) {
    float z = abs(fract(p.y / (4.0 * W)) - 0.5) * 4.0 - 1.0;
    c = max(smoothstep(0.0022 + aa, 0.0022 - aa, abs(abs(p.x) - W)), smoothstep(0.0024 + aa, 0.0024 - aa, abs(p.x - z * W) * 0.7));
  }
  vec2 e = normalize(vec2(1.0, 0.45));
  vec2 o = p - vec2(0.0, h);
  vec2 q = vec2(dot(o, e), dot(o, vec2(-e.y, e.x)));
  float len = r / e.x;
  if (q.x > -0.06 && q.x < len) {
    float w = W * 0.8 * (1.0 - 0.6 * max(q.x, 0.0) / len);
    float z = abs(fract(q.x / (4.0 * W)) - 0.5) * 4.0 - 1.0;
    c = max(c, max(smoothstep(0.0018 + aa, 0.0018 - aa, abs(abs(q.y) - w)), smoothstep(0.0018 + aa, 0.0018 - aa, abs(q.y - z * w) * 0.8)));
  }
  c = max(c, bar(q, vec2(-0.06, -0.006), vec2(-0.035, -0.006), 0.010));              // counterweight
  c = max(c, bar(p, vec2(0.0, h + 0.045), vec2(r * 0.85, h + r * 0.85 * 0.45), 0.0011));   // stay
  c = max(c, bar(p, vec2(0.0, h), vec2(0.0, h + 0.045), 0.0030));
  c = max(c, bar(p, vec2(r, h + r * 0.45), vec2(r, h * 0.55), 0.0010));             // hook line
  // block and hook
  c = max(c, bar(p, vec2(r, h * 0.55), vec2(r, h * 0.55 - 0.014), 0.0055));
  vec2 k = p - vec2(r, h * 0.55 - 0.032);
  return max(c, smoothstep(0.0022 + aa, 0.0022 - aa, abs(length(k) - 0.0085)) * step(k.y, 0.35 * max(k.x, 0.0) * 9.0 - k.x * 0.2));
}

// the air at the foot of the heaps: the ground fades into the same colour
vec3 hazeAt(float x) { return gAir * (0.008 + 0.11 * exp(-x * x * 6.0)); }
float around(float az) { return (az - gFlood) * min(1.0, 1.78 * uResolution.y / uResolution.x); }   // wider on wide screens

// a skyline of wrecks: flat or leaning tops with a steep step between them
float slabs(float x) {
  float i = floor(x), f = x - i;
  float a = hash21(vec2(i, 1.0)) + (f - 0.5) * (hash21(vec2(i, 7.0)) - 0.5);
  float b = hash21(vec2(i + 1.0, 1.0)) + (f - 1.5) * (hash21(vec2(i + 1.0, 7.0)) - 0.5);
  return mix(a, b, smoothstep(0.72, 1.0, f));
}

vec3 backdrop(vec3 rd) {
  float az = atan(rd.x, rd.z);
  float y = rd.y;
  // a floodlight behind the drop, in dirty air: the disc is cut out of it
  vec2 q = vec2(around(az), y - 0.12);
  float smoke = noise(vec2(az * 4.0 + uTime * 0.10, y * 7.0 - uTime * 0.05)) * 0.6 + noise(vec2(az * 9.0 - uTime * 0.10, y * 17.0)) * 0.4;
  float g = exp(-dot(q, q) * 7.0) * 0.42 + exp(-dot(q, q) * 60.0) * 0.30;
  q.y -= 0.06;
  vec3 c = (uColor2 * gFill * g + (gCold - uColor2 * gFill) * 0.80 * exp(-dot(q, q) * 32.0)) * (0.35 + 1.1 * smoke) + gCold * 0.02 * exp(-abs(y) * 5.0);
  // two more cranes at rest: lattice masts, a jib, a lamp at the tip
  vec2 cr = vec2(crane(vec2(az + 0.50, y), 0.30, 0.17), crane(vec2(-(az - 0.54), y), 0.20, 0.13));
  c = mix(c, uColor2 * 0.012, max(cr.x, cr.y));
  float bk = 0.35 + 0.65 * smoothstep(0.6, 1.0, sin(gT * 2.0));
  vec2 b0 = vec2(az + 0.50, y) - vec2(0.17, 0.30 + 0.17 * 0.45), b1 = vec2(az - 0.54, y) - vec2(-0.13, 0.20 + 0.13 * 0.45);
  c += uColor1 * bk * (3e-5 / (dot(b0, b0) + 2e-5) + 1.5e-5 / (dot(b1, b1) + 1.2e-5));
  if (y > 0.17) return c;                    // nothing of the skyline reaches this high
  // mountains of scrap in the distance, their feet in the haze
  float s = az * 9.0;
  float base = 0.02 + 0.085 * noise(vec2(s * 0.55, 3.0));
  float h = base + 0.020 * slabs(s * 2.3) + 0.010 * slabs(s * 6.1 + 40.0);
  float aa = 1.5 / uResolution.y;
  float heap = smoothstep(h + aa, h - aa, y);
  // here and there a girder left standing in it
  float ib = floor(s * 1.3);
  vec2 hb = vec2(hash21(vec2(ib, 11.0)), hash21(vec2(ib, 23.0))), ft = vec2((ib + 0.35 + 0.3 * hb.x) / 11.7, base);
  if (hb.y > 0.45) heap = max(heap, bar(vec2(az, y), ft, ft + vec2((hb.x - 0.5) * 0.05, 0.022 + 0.020 * hb.y), 0.0016));
  return mix(c, hazeAt(q.x) * (0.12 + 0.88 * exp(-max(y, 0.0) * 45.0)), heap);
}

// Two rows of wrecks standing on the ground between here and the mountains, each a wall
// around the hook: the farther one is paler, both have the floodlight on their backs.
vec3 rows(vec3 ro, vec3 rd, vec3 c) {
  float hl = length(rd.xz), b = dot(ro.xz, rd.xz) / hl;
  for (int k = 0; k < 2; k++) {
    float R = k == 0 ? 19.0 : 9.5;
    float t = -b + sqrt(b * b - dot(ro.xz, ro.xz) + R * R);
    float y = ro.y + rd.y / hl * t;
    if (y < -0.1 || y > 1.7) continue;
    vec2 p = ro.xz + rd.xz / hl * t;
    float az = atan(p.x, p.y), s = az * R, x = around(atan(rd.x, rd.z)), f = float(k);
    // clear in the middle, where the load hangs
    float hump = smoothstep(0.38, 0.72, noise(vec2(s * 0.30 + 3.0, 5.0 + f * 9.0))) * mix(1.0, smoothstep(0.10, 0.34, abs(x)), f);
    float h = hump * (0.25 + 0.90 * slabs(s * (0.8 + 0.5 * f) + f * 17.0)) + 0.20 * min(hump * 4.0, 1.0) * slabs(s * 3.1), aa = t * gPx * 1.2;
    float in1 = smoothstep(h + aa, h - aa, y) * smoothstep(-aa, aa, y) * smoothstep(0.0, 0.10, hump);
    vec3 body = hazeAt(x) * mix(0.42, 0.10, f) + uColor1 * gCoil * 0.010 * exp(-x * x * 5.0) * slabs(s * 2.6 + 9.0);
    body += gAir * mix(0.05, 0.09, f) * smoothstep(0.10 + aa, 0.0, h - y) * exp(-x * x * 5.0);
    c = mix(c, body, in1);
  }
  return c;
}

// Under the open sky only two things shade the ground: the load overhead, taken as one
// ball, and the bales standing on it. x coil light, y sky.
vec2 ground(vec3 p) {
  float all = trip(10.0, 0.5), rad = length(p.xz);
  vec3 l = vec3(gTh * ROPE, gDiscY).xzy - p, v = vec3(gTh * ROPE, gDiscY - 0.55 * all).xzy - p;
  float far = length(l);
  l /= far;
  float ds = length(v - l * dot(v, l));
  vec2 r = vec2(1.0 - 0.72 * all * smoothstep(1.15, 0.25, ds), 1.0 - 0.45 * smoothstep(1.7, 0.4, rad) * (1.0 - 0.6 * all));
  r = mix(r, vec2(1.0), smoothstep(1.6, 2.4, rad));
  if (rad > 3.4) return r;
  for (int i = 0; i < 13; i++) {
    vec2 o = p.xz - HEAP[i].xz;
    if (dot(o, o) > 3.0) continue;
    float on = 1.0 - smoothstep(0.0, 0.25, lift(float(i)));
    if (on <= 0.0) continue;                    // in the air: the load above counts for it
    float w = HEAP[i].w + 0.35 * dealt(float(i)).x;
    vec2 cs = vec2(cos(w), sin(w)), h = HALF[i].xz - 0.02;
    o = vec2(cs.x * o.x + cs.y * o.y, cs.x * o.y - cs.y * o.x);
    float d = length(max(abs(o) - h, 0.0));
    // black where it touches, then a soft skirt
    r *= 1.0 - on * vec2(0.55, 0.45) * exp(-d * 5.0);
    r *= 1.0 - on * 0.88 * smoothstep(0.11, 0.0, d);
  }
  return r;
}

vec3 floorCol(vec3 ro, vec3 rd, float t) {
  vec3 p = ro + rd * t;
  float fade = exp(-t * 0.07);
  float n1 = noise(p.xz * 1.3 + 4.0), n2 = noise(p.xz * 7.0), n3 = noise(mat2(0.80, 0.60, -0.60, 0.80) * p.xz * 27.0) * 0.6 + noise(mat2(0.34, -0.94, 0.94, 0.34) * p.xz * 71.0) * 0.4;
  float fine = exp(-t * 0.13);
  // damp first, then standing water: the shore is a gradient, not an outline
  float wet = smoothstep(0.52, 0.80, n1 * 0.80 + n2 * 0.14 + n3 * 0.06 * fine) * smoothstep(17.0, 6.0, t);
  vec3 n = normalize(vec3((n2 - 0.5) * 0.10 + (n3 - 0.5) * 0.6 * fine, 1.0, (n3 - 0.5) * 0.4 * fine));
  n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.96 * smoothstep(0.0, 0.5, wet)));
  vec3 rr = reflect(rd, n);
  vec2 oc = gBales ? ground(p) : vec2(1.0);
  vec3 lp = vec3(gTh.x * ROPE, gDiscY, gTh.y * ROPE) - p;
  float d2 = dot(lp, lp);
  float ca = lp.y / sqrt(d2);
  float alb = (0.10 + 0.16 * n2 + 0.12 * n3 * fine) * (1.0 - 0.70 * wet);
  vec3 c = uColor1 * gCoil * alb * max(dot(n, lp) / sqrt(d2), 0.0) * ca * 24.0 / (0.6 + d2) * oc.x * oc.y;
  float fr = 0.06 + 0.94 * pow(1.0 - clamp(dot(-rd, n), 0.0, 1.0), 4.0);
  // wet ground draws what stands over it out into a streak toward the viewer: the
  // disc is a dark column in the mirrored sky, with the ring running down inside it
  float hz = max(length(rr.xz), 1e-3), lat = abs(lp.x * rr.z - lp.z * rr.x) / hz + (n2 - 0.5) * 0.50 + (n3 - 0.5) * 0.35;
  float drop = smoothstep(1.12, 0.82, lat);
  // brightest where a flat mirror would show the ring, weaker the farther from there
  float miss = abs(lp.y / max(length(lp.xz), 0.3) - rr.y / hz);
  c += uColor1 * gCoil * fr * mix(0.10, 1.5 * exp(-miss * 1.4), wet) * (exp(-abs(lat - COIL_R) * mix(1.6, 3.2, wet)) + 0.35 * drop) * oc.y;
  // and the floodlight raking the ground toward us
  vec2 fl = vec2(atan(rr.x, rr.z) - gFlood, rr.y - 0.12);
  float gl = exp(-fl.x * fl.x * 10.0 - fl.y * fl.y * 12.0);
  c += mix(uColor2 * gFill, gCold, 0.35) * gl * (0.02 + 0.34 * wet * (0.3 + fr) * (1.0 - 0.85 * drop)) * oc.y;
  // slab joints: something straight, so the ground reads as concrete
  vec2 jo = abs(fract(p.xz / 2.6 + vec2(0.5, 0.31)) - 0.5) * 2.6;
  float fw = 0.012 + t * 0.0012;
  float joint = max(smoothstep(fw * 2.0, fw * 0.5, jo.x), smoothstep(fw * 2.0, fw * 0.5, jo.y));
  c += gCold * 0.018 * (0.4 + n2) * oc.y;
  c *= 1.0 - 0.75 * joint * (1.0 - wet) * fine;
  return mix(hazeAt(around(atan(rd.x, rd.z))), c, fade);
}

void main() {
  float asp = uResolution.x / uResolution.y;
  float fit = max(1.0, 0.88 / asp);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y * fit;
  float px = fit / (uResolution.y * FOCAL);
  gPx = px;

  float hit = clamp(uBassHit, 0.0, 1.0);
  float beats = mod(uBeatClock, 4096.0);
  gBar = floor(beats / 4.0);
  gB = beats - gBar * 4.0;
  gNext = mod(gBar + 1.0, 1024.0);
  gT = mod(uTime, 62.8318531);                // every frequency below is a whole tenth
  gK = smoothstep(0.02, 0.13, uEnergy);        // all of them are up well below the level of any groove
  gTh = swingAt(beats);
  gRig = rigAt(beats);
  gDeal = smoothstep(1.2, 2.9, gB);
  gHum = sin(gT * vec3(61.0, 53.0, 47.0)) * 0.0035 * (1.0 - gK);
  gRattle = sin(gT * vec3(59.0, 67.0, 71.0)) * 0.024 * hit;
  // the crane stoops for the grab
  gDiscY = DISC_Y - 0.28 * gK * (1.0 - smoothstep(0.0, 1.0, gB) + smoothstep(3.3, 4.0, gB));
  // the current: on for three beats, off on the fourth, never fully dead
  float on = smoothstep(0.0, 0.06, gB) * (1.0 - smoothstep(2.97, 3.05, gB));
  float amp = mix(0.62, mix(0.30, 1.0, on), gK);
  gCoil = clamp(coil, 0.0, 2.0) * (amp * (0.95 + 0.05 * sin(gT * 31.0)) + 0.85 * hit * mix(0.35, 1.0, on));

  float kick = hit * hit * hit * (0.3 + 0.7 * uBeat) * gK;
  gFill = 0.86 + 0.35 * clamp(uMid, 0.0, 1.0);
  gCold = mix(uColor2, vec3(1.0), 0.45 * kick) * (gFill + 1.5 * kick);
  gAir = mix(uColor2 * gFill, gCold, 0.3);

  float land = max(gB - 3.5, 0.0);
  float thud = gK * exp(-land * 9.0) * step(1e-4, land);
  float cs = 0.17 * sin(beats * TAU / 64.0);
  gFlood = 0.10 - cs;
  vec3 ro = vec3(6.3 * sin(cs), 1.22 + 0.035 * thud * sin(land * 60.0), -6.3 * cos(cs));
  vec3 fw = normalize(vec3(0.0, 1.74, 0.0) - ro);
  vec3 rt = normalize(vec3(fw.z, 0.0, -fw.x));
  vec3 rd = normalize(rt * uv.x + cross(fw, rt) * uv.y + fw * FOCAL * (1.0 + 0.012 * hit));

  // nearest solid, and the nearest thing merely grazed in front of it
  float tA = 1e4, tB = 1e4, cB = 0.0, tC = 1e4, cC = 0.0;       // and the one grazed behind that
  int iA = -2, iB = -2, iC = -2;

  // the bales live in a column around the hook: rays that stay clear of it, and
  // floor far from it, never pose one
  float tF = rd.y < -1e-3 ? -ro.y / rd.y : 1e4;
  vec2 fx = rd.xz / max(length(rd.xz), 1e-4);
  float off = abs(ro.x * fx.y - ro.z * fx.x);
  float yIn = ro.y + rd.y * 4.3 / max(length(rd.xz), 1e-3);
  float reach = max(1.78, 1.2 + 4.3 * length(gTh));   // heap, or beard at the end of its swing
  float hl = dot(rd.xz, rd.xz);
  float yc = ro.y - rd.y * dot(ro.xz, rd.xz) / hl;          // height of the ray at the hook line
  float ys = 0.56 + 0.2 * length(gTh) + abs(rd.y) * reach / sqrt(hl);
  bool column = off < reach && yIn > 0.0 && yIn < 3.0;
  gBales = column || (tF < 60.0 && length(ro.xz + rd.xz * tF) < 2.4 + length(gTh) * ROPE);
  if (gBales) {
    // what hangs follows the disc late, the deeper the later, and stops
    // following once let go
    float held = gBar * 4.0 + min(gB, 3.0);
    gHTh = swingAt(held);
    gLag = (swingAt(held - 0.6) - gHTh) * ROPE;
    float yw = yawAt(held - 0.1);
    gHYaw = vec2(cos(yw), sin(yw));
  }
  // across the ray: where a bale starts from and where it goes, before anything else
  vec2 pn = vec2(fx.y, -fx.x), pb = vec2(dot(gHYaw, pn), gHYaw.x * pn.y - gHYaw.y * pn.x);
  float po = dot(ro.xz, pn), ph = dot(gHTh, pn), pl = dot(gLag, pn);
  for (int i = 0; i < N; i++) {
    if (!column) break;
    vec3 bd = BEARD[i].xyz;
    float a0 = dot(HEAP[i].xz, pn) - po, a1 = dot(bd.xz, pb) + ph * (ROPE - bd.y) + pl * bd.y * bd.y - po;
    if (a0 * a1 > 0.0 && min(abs(a0), abs(a1)) > 0.42) continue;
    float l = lift(float(i));
    if (abs(mix(a0, a1, l)) > 0.42 || abs(mix(HEAP[i].y, gDiscY + bd.y, l) - yc) > ys) continue;
    vec2 jt = dealt(float(i));
    vec3 c = pose(i, l, jt).xyz;
    const float R = 0.40;                      // the largest bale's half diagonal
    vec3 oc = ro - c;
    float b = dot(oc, rd);
    float Rb = R + 0.02;
    float h = b * b - dot(oc, oc) + Rb * Rb;
    if (h < 0.0 || -b - Rb > tA) continue;
    setBale(i);
    vec3 hf = gHalf + vec3(gTube.x < 5.0 ? 0.055 : 0.0, 0.0, 0.0);
    mat3 m = baleRot(i, l, jt);
    vec3 o = oc * m, d = rd * m;
    vec3 inv = 1.0 / (d + vec3(1e-6));
    vec3 k0 = -o * inv, k1 = abs(inv) * (hf + 0.007);
    float t = max(max(k0.x - k1.x, k0.y - k1.y), k0.z - k1.z);
    float tf = min(min(k0.x + k1.x, k0.y + k1.y), k0.z + k1.z);
    if (t > tf) continue;
    float mr = 1e3, tm = t, st = 0.0, dp = 1.0;
    for (int s = 0; s < 32; s++) {
      float dd = mapBale(o + d * t);
      float r = dd / (px * t);
      // a stride may land inside: the surface is where the two readings cross
      if (r < mr) { mr = r; tm = dd < 0.0 ? t + st * dd / (dp - dd) : t; }
      if (r < 0.3 || t > tf) break;
      // a ray skimming a face creeps: past the first steps it walks at least this
      st = max(dd * 0.92, s < 5 ? 0.0 : r < 3.0 ? 0.008 : 0.026);
      dp = dd;
      t += st;
    }
    // a near miss was read a stride apart: close in on the real distance
    if (mr >= 0.3 && mr < 5.0) {
      float w = 0.013;
      for (int s = 0; s < 4; s++) {
        float ra = mapBale(o + d * (tm - w)) / (px * tm), rb = mapBale(o + d * (tm + w)) / (px * tm);
        if (min(ra, rb) < mr) { tm += ra < rb ? -w : w; mr = min(ra, rb); }
        w *= 0.5;
      }
    }
    if (mr < 0.3) { if (tm < tA) { tA = tm; iA = i; } }
    else if (mr < 1.4) {
      float cv = (1.4 - mr) / 1.1;
      if (tm < tB) { tC = tB; iC = iB; cC = cB; tB = tm; iB = i; cB = cv; }
      else if (tm < tC) { tC = tm; iC = i; cC = cv; }
    }
  }

  // disc and chains
  vec3 lo = toLocal(ro), ld = rd * gRig;
  vec3 es = vec3(1.0, 2.6, 1.0);
  vec3 eo = (lo - vec3(0.0, 0.26, 0.0)) * es, ed = ld * es;
  float ea = dot(ed, ed), eb = dot(eo, ed), eh = eb * eb - ea * (dot(eo, eo) - 1.42);
  bool nearRig = eh > 0.0;
  if (!nearRig && rd.y > 0.12) {               // the chains are all above this
    for (int k = 0; k < 3; k++) {
      float a = float(k) * TAU / 3.0;
      vec2 dr = vec2(cos(a), sin(a));
      if (raySeg(lo, ld, vec3(dr * CH0.x, CH0.y).xzy, vec3(dr * CH1.x, CH1.y).xzy) < 0.09) nearRig = true;
    }
  }
  if (nearRig) {
    float t = eh > 0.0 ? (-eb - sqrt(eh)) / ea : 5.0;
    t = min(t, 5.0);
    float mr = 1e3, tm = t;
    for (int s = 0; s < 48; s++) {
      float dd = mapRig(lo + ld * t);
      float r = dd / (px * t);
      if (r < mr) { mr = r; tm = t; }
      if (r < 0.3 || t > 8.5) break;
      // past an edge with more of the rig behind it: keep the graze, go on
      if (mr < 1.4 && r > 1.6) {
        if (tm < tB) { tC = tB; iC = iB; cC = cB; tB = tm; iB = 100; cB = (1.4 - mr) / 1.1; }
        mr = 1e3;
      }
      t += dd * 0.9;
    }
    if (mr < 0.3) { if (tm < tA) { tA = tm; iA = 100; } }
    else if (mr < 1.4 && tm < tB) { tC = tB; iC = iB; cC = cB; tB = tm; iB = 100; cB = (1.4 - mr) / 1.1; }
  }

  if (tF < tA && tF < 60.0) { tA = tF; iA = -1; }

  // two grazes of the same thing are one edge: counted twice they fill the pixel and it steps
  if (iC == iB) { cB = max(cB, cC); iC = -2; }
  vec3 col = iA == -2 ? backdrop(rd) : iA == -1 ? floorCol(ro, rd, tA) : vec3(0.0);
  if (iA < 0 && rd.y < 0.05 && rd.y > -0.09) col = rows(ro, rd, col);
  // back to front: the solid one, then what is grazed before it
  for (int k = 0; k < 3; k++) {
    int id = k == 0 ? iA : k == 1 ? iC : iB;
    float t = k == 0 ? tA : k == 1 ? tC : tB, cv = k == 0 ? 1.0 : k == 1 ? cC : cB;
    if (id < 0 || (k > 0 && t >= tA)) continue;
    col = mix(col, id == 100 ? shadeRig(lo, ld, ro, rd, t, k == 0 ? 0.8 : 0.1) : shadeBale(ro, rd, t, id, k == 0 ? 0.25 : 0.0), cv);
  }

  // the air lit by the coil: closed integral of 1/d^2 along the ray
  vec3 lc = vec3(gTh.x * ROPE, gDiscY - 0.25, gTh.y * ROPE) - ro;
  float tc = dot(lc, rd), dc = sqrt(max(dot(lc, lc) - tc * tc, 0.0) + 0.10);
  float air = (atan((min(tA, 30.0) - tc) / dc) + atan(tc / dc)) / dc;
  col += uColor1 * gCoil * air * 0.016;

  // dust: the heap lands, a ring of it rolls out over the floor and hangs on
  float age = mod(gB - 3.5, 4.0);
  float fall = mod(floor((beats - 3.5) / 4.0), 1024.0);          // the cloud outlives its bar: it is dealt by the fall
  float puff = clamp(dust, 0.0, 2.0) * gK * smoothstep(0.0, 0.10, age) * (exp(-age * 0.95) + 1.2 * exp(-age * 4.0)) * smoothstep(2.9, 1.9, age);     // gone by the last beat, and then it costs nothing
  float rr = 0.7 + 3.4 * (1.0 - exp(-age * 0.9));
  float still = clamp(dust, 0.0, 2.0) * 0.10;
  float top = 0.35 + 0.55 * (1.0 - exp(-age * 1.5));
  float t0 = 2.6, t1 = min(tA, 10.5);
  float sl = (max(1.6 * top, 1.1) - ro.y) / rd.y;       // where the ray crosses the top of the dust
  if (rd.y > 0.0) t1 = min(t1, sl); else t0 = max(t0, sl);
  float den = 0.0;
  vec3 dl = vec3(0.0);
  float dr = max(rr + 0.9 + 0.35 * min(age, 2.0), 3.2);          // nothing out past this
  float tm = -dot(ro.xz, rd.xz) / hl, dh = sqrt(max(dr * dr - off * off, 0.0) / hl);
  t0 = max(t0, tm - dh);
  t1 = min(t1, tm + dh);
  // The ring is crossed twice, on this side of the hook and beyond it. Each crossing is
  // summed smooth, then torn by the noise read once at its middle: no jitter, no grain
  float wd = 0.35 + 0.35 * age;
  vec2 sgA = vec2(t0, clamp(tm, t0, max(t0, t1))), sgB = vec2(sgA.y, t1);
  for (int k = 0; k < 2; k++) {
    vec2 sg = k == 0 ? sgA : sgB;
    float dt = (sg.y - sg.x) / 6.0;
    if (dt <= 0.0) continue;
    float a = 0.0, w = 0.0, tw = 0.0;
    for (int s = 0; s < 6; s++) {
      float t = sg.x + (float(s) + 0.5) * dt;
      vec3 p = ro + rd * t;
      float hy = p.y / top, r = length(p.xz), x = (r - rr) / wd;
      a += still * 0.5 * smoothstep(3.2, 0.8, r) * exp(-p.y * p.y * 3.0);
      hy *= hy * 1.6;
      float b = exp(-x * x - hy) + 0.35 * exp(-r * r * 0.35 - hy);
      w += b;
      tw += b * t;
    }
    vec3 p = ro + rd * (tw / max(w, 1e-5));
    if (puff > 0.0 && w > 1e-4) {
      vec2 u = p.xz * (1.0 - 0.35 * (1.0 - exp(-age * 0.9)));   // the cloud stretches as it runs
      float n = noise(u * 1.8 + vec2(p.y * 1.5, fall * 3.0)) * 0.65 + noise(u * 3.4 - vec2(p.y * 3.0, fall)) * 0.35;
      a += puff * w * smoothstep(0.10, 0.95, n + 0.25 * (1.0 - p.y / top));
    }
    a *= dt;
    vec3 q = vec3(0.0, gDiscY, 0.0) - p;
    dl += a * (uColor1 * gCoil * 2.2 / (0.8 + dot(q, q)) + gAir * (0.17 + 0.60 * exp(-age * 1.6)) * (0.5 + 0.5 * smoothstep(-2.0, 3.0, p.z)));
    den += a;
  }
  float cover = 1.0 - exp(-den * 0.9);
  col = mix(col, dl / max(den, 1e-4), cover);

  // splinters off the floor where the load hits it
  if (land > 0.0 && gK > 0.0 && gBales) {
    vec3 up = cross(fw, rt);
    float many = 0.45 + 0.65 * clamp(uBass, 0.0, 1.0);
    for (int k = 0; k < 24; k++) {
      float fk = float(k), show = smoothstep(0.0, 0.2, many - fk / 24.0);
      if (show <= 0.0) break;
      vec2 h = vec2(hash21(vec2(fk, gBar)), hash21(vec2(gBar, fk + 5.0)));
      float big = h.y * h.y;                     // a few long bright ones, many small
      // from under the bales on the floor, away from the hook
      vec3 s = HEAP[k % 13].xyz;
      vec2 dr = normalize(s.xz + (h - 0.5) * 1.2);
      float v = 0.9 + 3.2 * h.x * h.y;
      vec3 d = vec3(dr.x * v, 1.2 + 3.4 * h.x, dr.y * v);
      s = vec3(s.x + dr.x * 0.27, 0.05, s.z + dr.y * 0.27) - ro;
      float t1 = land * 1.1, t2 = max(t1 - 0.010 - 0.055 * big, 0.0);
      vec3 A = s + d * t1 - vec3(0.0, 9.0 * t1 * t1, 0.0), B = s + d * t2 - vec3(0.0, 9.0 * t2 * t2, 0.0);
      if (A.y < -ro.y) continue;
      vec2 pa = vec2(dot(A, rt), dot(A, up)) / dot(A, fw) * FOCAL, pb = vec2(dot(B, rt), dot(B, up)) / dot(B, fw) * FOCAL - pa;
      vec2 w = uv - pa;
      float x = clamp(dot(w, pb) / max(dot(pb, pb), 1e-7), 0.0, 1.0);
      float wd = mix(0.0009, 0.0020, big) + px;
      col += mix(uColor1, uColor3, exp(-land * mix(7.0, 2.0, big))) * gK * show * mix(1.5, 4.5, big) * (1.0 - x) * smoothstep(wd, wd * 0.25, length(w - pb * x)) * exp(-land * mix(5.0, 2.0, big));
    }
  }

  // arcs jump between neighbours in the beard, on the hats
  float ar = smoothstep(0.12, 0.7, uHigh) * gK * smoothstep(0.5, 0.8, gB) * (1.0 - smoothstep(2.98, 3.05, gB));
  if (ar > 0.0 && gBales) {
    float tick = floor(beats * 8.0);
    vec3 up = cross(fw, rt);
    for (int k = 0; k < 3; k++) {
      float h = hash21(vec2(tick, float(k) * 7.0));
      if (h > 0.45 + 0.5 * ar) continue;
      // only among those that hang, in threes, 0-3 1-4 2-5: no two arcs share a bale
      float pairs = floor(clamp(floor(scrap), 6.0, 21.0) / 6.0) * 3.0;
      if (float(k) >= pairs) break;
      float pr = mod(floor(hash21(vec2(tick, 3.0)) * pairs * 0.999) + float(k), pairs);
      int a = 20 - int(floor(pr / 3.0) * 6.0 + mod(pr, 3.0)) - 3;
      vec3 A = place(a, lift(float(a))) - ro, B = place(a + 3, lift(float(a + 3))) - ro;
      vec2 pa = vec2(dot(A, rt), dot(A, up)) / dot(A, fw) * FOCAL;
      vec2 pb = vec2(dot(B, rt), dot(B, up)) / dot(B, fw) * FOCAL;
      vec2 ab = pb - pa;
      float L = length(ab);
      if (L < 0.07) continue;                  // one behind the other: no gap to jump
      vec2 dr = ab / max(L, 1e-3);
      vec2 w = uv - pa;
      float x = dot(w, dr) / max(L, 1e-3), y = dot(w, vec2(-dr.y, dr.x));
      float env = smoothstep(0.0, 0.2, x) * smoothstep(1.0, 0.8, x);
      float zig = (noise(vec2(x * 7.0, tick + float(k) * 9.0)) - 0.5) * 0.07 + (noise(vec2(x * 23.0, tick * 1.3)) - 0.5) * 0.025;
      zig *= min(L * 4.0, 1.0);
      float d = abs(y - zig * env);
      // a point at either end, and a spot of heat where it bites
      float body = smoothstep(-0.02, 0.0, x) * smoothstep(1.02, 1.0, x), thin = sqrt(env);
      float dA = length(w), dB = length(uv - pb);
      col += body * ar * (mix(uColor3, vec3(1.0), 0.5) * smoothstep(0.0034 * thin + px, 0.0012 * thin, d) * 2.6 * smoothstep(0.0, 0.25, env) + uColor3 * 0.006 / (d + 0.010) * exp(-d * 28.0) * env);
      col += ar * uColor3 * 0.00004 * (exp(-dA * 50.0) / (dA * dA + 4e-5) + exp(-dB * 50.0) / (dB * dB + 4e-5));
    }
  }

  vec2 vg = uv * vec2(min(1.0, 1.78 / asp), 1.0);
  col *= clamp(1.12 - dot(vg, vg) * 0.55 / fit, 0.35, 1.0);
  col = col / (1.0 + 0.35 * col);
  // the backdrop is a dark gradient: dither it below one step
  col += (hash21(gl_FragCoord.xy + 17.0) - 0.5) / 255.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
