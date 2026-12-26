precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeatClock;
uniform float uBassHit;
uniform float uLineBoost;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;

varying vec2 vUv;

uniform float strokes;   // not "lines": the intensity macro would drag that one and every line would jump
uniform float angle;
uniform float hatch;
uniform float jaw;

// Teschio inciso: a frontal skull as tall as the wall, cut the way a burin
// cuts copper: nothing but parallel lines, swelling where the light falls and
// thinning out in the shade. The skull is a height field (field() below, drawn
// from the landmarks of a real one); a side light turns it into tone, tone
// into line width, and the same relief bends the lines around the bone.
// The kick drops the jaw, the beat sends a ring of swollen lines from the face
// to the edges and nods the head, the bass pumps the relief, the mids swing and
// thicken the second hatch, the hats run sparks of light along the lines of
// the ground. Every 8 bars the plate turns from positive to negative behind a wipe two beats long.
// No clock is ever multiplied by a level or by a param.

const float PI = 3.14159265;

float gPx;
float gTooth;   // 1 on a tooth
float gCov;     // antialiased cover of the layer in front, 0 on its own outline
float gEdge;    // distance to that same outline
float gLay;     // layer to sample, or -1 to pick the front one

float hash11(float x) { return fract(sin(x * 127.1) * 43758.5453); }

// 0 below zero, close to v above, no kink where the two meet
float lift(float v) { v = max(v, 0.0); return v * v / (v + 0.15); }

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

// signed distance to an ellipse, good near the edge
float ell(vec2 p, vec2 c, vec2 r) {
  vec2 q = (p - c) / r;
  float l = length(q);
  return l * (l - 1.0) / max(length(q / r), 1e-3);
}

// the spine is rounded off: a crease there would show as a step in the lines
float cap(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a, ba = b - a;
  pa -= ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return sqrt(dot(pa, pa) + 2e-4) - sqrt(r * r + 2e-4);
}

float rbox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// 1 below lo, 0 above hi: smoothstep with swapped edges is undefined in GLSL
float fall(float lo, float hi, float x) { return 1.0 - smoothstep(lo, hi, x); }
float bump(float d, float w) { float x = d / w; return exp(-x * x); }
float spot(vec2 p, vec2 c, vec2 r) { vec2 q = (p - c) / r; return exp(-dot(q, q)); }

// rounded edge: 0 on the outline, 1 a distance w inside
float dome(float d, float w) { float t = clamp(-d / w, 0.0, 1.0); return sqrt(t * (2.0 - t) + 1e-4); }

float orbit(vec2 a) {
  vec2 q = a - vec2(0.127, -0.002);
  q = vec2(q.x * 0.974 - q.y * 0.225, q.x * 0.225 + q.y * 0.974);
  return rbox(q, vec2(0.090, 0.078), 0.058);
}

float nose(vec2 a) {
  float d = smin(ell(a, vec2(0.0, -0.105), vec2(0.021, 0.055)), ell(a, vec2(0.025, -0.153), vec2(0.026, 0.031)), 0.03);
  return d;
}

// a row of `n` teeth a side, y from `lo` to `hi`: x = distance, y = arch depth
const float ARCH = 0.148;
vec2 teeth(vec2 a, float lo, float hi, float cell, float n) {
  float th = asin(min(a.x / ARCH, 0.999));
  float id = min(floor(th / cell), n - 1.0);
  float x0 = ARCH * sin(id * cell), x1 = ARCH * sin((id + 1.0) * cell);
  float w = 0.5 * (x1 - x0) - 0.0018;
  float len = 0.5 * (hi - lo) * (id == 1.0 ? 0.92 : id == 2.0 ? 1.06 : 1.0 - 0.05 * max(id - 2.0, 0.0));
  float y = a.y - 0.5 * (lo + hi) - 0.45 * a.x * a.x;
  return vec2(rbox(vec2(a.x - 0.5 * (x0 + x1), y), vec2(w, len), min(0.010, w * 0.7)), cos(min(th, n * cell)));
}

// the big volumes only: turning the head by a map with no steep walls in it,
// or the sockets would fold over themselves
float mass(vec2 p) {
  vec2 q = p / vec2(0.36, 0.56);
  // a bell, not an ellipse: it must die far out, or the ground shows a seam
  return 0.64 * exp(-0.9 * dot(q, q)) + 0.12 * exp(-dot(p, p) * 60.0);
}

// a crack wandering from a to b, width w at the start and nothing at the end
float crack(vec2 p, vec2 a, vec2 b, float w) {
  vec2 ba = b - a, pa = p - a;
  float l = length(ba);
  vec2 u = ba / l;
  float t = dot(pa, u) / l;
  float y = dot(pa, vec2(-u.y, u.x));
  y += 0.012 * (abs(fract(t * 3.3 + 0.2) - 0.5) - 0.25) + 0.006 * (abs(fract(t * 8.7) - 0.5) - 0.25);
  float ww = max(w * (1.0 - t), 0.0018);   // thinner than this it breaks into dashes
  return fall(ww - gPx, ww + gPx, abs(y)) * step(0.0, t) * step(t, 1.0);
}

// x relief for the light, y smooth form that bends the lines,
// z signed distance to the bone, w how hollow it is here
vec4 field(vec2 p, float open) {
  vec2 a = vec2(sqrt(p.x * p.x + 2e-5), p.y);

  // ---- cranium, face, cheekbones ----
  vec2 qc = vec2(a.x / 0.312, (a.y - 0.190) / 0.300);
  float vc = 1.0 - dot(qc, qc);
  vec2 qm = vec2(a.x / 0.232, (a.y + 0.030) / 0.245);
  float vm = 1.0 - dot(qm, qm);
  float dZ = smin(cap(a, vec2(0.232, 0.050), vec2(0.256, -0.050), 0.022),
                  cap(a, vec2(0.252, -0.050), vec2(0.150, -0.135), 0.034), 0.04);
  float dU = smin(ell(a, vec2(0.0, 0.190), vec2(0.312, 0.300)), ell(a, vec2(0.0, -0.030), vec2(0.232, 0.245)), 0.05);
  dU = smin(dU, dZ, 0.035);

  float hU = -smin(-0.27 * sqrt(lift(vc) + 1e-3), -0.255 * (sqrt(lift(vm) + 0.03) - 0.14), 0.07);
  hU += 0.045 * fall(-0.046, 0.012, dZ);   // no dome(): its steep rim would break the lines

  float dO = orbit(a);
  float dN = nose(a);
  // brow ridge, lower rim, glabella, the bridge of the nose
  hU += 0.034 * bump(dO - 0.020, 0.022) * smoothstep(-0.03, 0.06, a.y);
  hU += 0.016 * bump(dO - 0.010, 0.024);
  hU += 0.020 * spot(a, vec2(0.0, 0.070), vec2(0.045, 0.030));
  hU += 0.050 * bump(a.x, 0.022) * smoothstep(-0.085, -0.045, a.y) * fall(0.02, 0.075, a.y);
  hU += 0.006 * spot(a, vec2(0.0, -0.206), vec2(0.020, 0.016));
  // frontal bosses, temples, the hollow under the cheekbone
  hU += 0.022 * spot(a, vec2(0.130, 0.250), vec2(0.075, 0.065));
  hU -= 0.060 * spot(a, vec2(0.285, 0.085), vec2(0.045, 0.080));
  hU -= 0.026 * spot(a, vec2(0.165, -0.185), vec2(0.055, 0.042));
  // temporal line: the crest that climbs from the brow around the temple
  float dT = abs(length((a - vec2(0.330, 0.150)) / vec2(0.115, 0.150)) - 1.0) * 0.12;
  hU += 0.012 * bump(dT, 0.024) * smoothstep(0.08, 0.13, a.y) * fall(0.22, 0.30, a.y);
  // roots of the teeth
  float th = asin(min(a.x / ARCH, 0.999));
  hU += 0.005 * cos(th / 0.225 * 2.0 * PI + PI) * fall(0.10, 0.125, a.x) * bump(a.y + 0.218, 0.022);
  // sockets
  float cO = fall(-0.020, 0.003, dO);
  float cN = fall(-0.011, 0.003, dN);
  hU -= 0.17 * cO + 0.08 * cN;
  float cavU = max(cO, cN);

  // the blow it took, on one side only
  cavU = max(cavU, crack(p, vec2(0.085, 0.470), vec2(0.150, 0.215), 0.0050));

  vec2 tu = teeth(vec2(abs(p.x), a.y), -0.300, -0.238, 0.225, 4.0);

  // ---- mandible, hinged below the ear: it drops and lengthens a little ----
  vec2 j = vec2(a.x, a.y + open * (1.0 - 0.35 * smoothstep(0.10, 0.26, a.x)));
  float dJ = smin(cap(j, vec2(0.0, -0.432), vec2(0.066, -0.428), 0.060),
                  cap(j, vec2(0.080, -0.420), vec2(0.176, -0.328), 0.046), 0.06);
  dJ = smin(dJ, cap(j, vec2(0.190, -0.310), vec2(0.232, -0.080), 0.028), 0.05);
  vec2 tl = teeth(vec2(abs(p.x), j.y), -0.368, -0.309, 0.190, 5.0);
  float hJ = 0.19 * sqrt(max(1.0 - j.x * j.x / 0.075, 0.0) + 1e-3) + 0.045 * dome(dJ, 0.045)
           + 0.022 * spot(j, vec2(0.0, -0.455), vec2(0.040, 0.024))
           + 0.012 * spot(j, vec2(0.045, -0.462), vec2(0.028, 0.020))
           - 0.010 * spot(j, vec2(0.0, -0.408), vec2(0.060, 0.014));

  // ---- layers, front to back: 1 upper teeth, 2 lower teeth, 3 skull, 4 jaw ----
  // The caller picks the layer once, at the centre, and takes its slope from
  // that same layer: a difference across two of them is a wall, not a normal.
  float gum = a.y + 0.246 - 0.45 * a.x * a.x;
  if (gLay < 0.0) gLay = tu.x < gPx ? 1.0 : tl.x < gPx ? 2.0 : max(dU, -gum) < gPx ? 3.0 : dJ < gPx ? 4.0 : 0.0;
  float h = 0.0, cav = 1.0, e = 1.0;
  if (gLay == 1.0) { h = 0.12 + 0.12 * tu.y + 0.007 * dome(tu.x, 0.009); cav = 0.0; e = tu.x; }
  else if (gLay == 2.0) { h = 0.105 + 0.12 * tl.y + 0.007 * dome(tl.x, 0.009); cav = 0.0; e = tl.x; }
  else if (gLay == 3.0) { h = hU; cav = cavU; e = max(dU, -gum); }
  else if (gLay == 4.0) { h = hJ; cav = fall(0.004, 0.045, dU); e = max(dJ, 0.004 - dU); }
  gTooth = gLay == 1.0 || gLay == 2.0 ? 1.0 : 0.0;
  float dT2 = min(tu.x, tl.x);
  // a thin black line around every tooth keeps the gum's hatch off it
  gCov = fall(-gPx, gPx, e) * max(gTooth, smoothstep(0.0036, 0.0056, dT2));
  // a strip of gum under one line tall, between tooth and outline, is only splinters
  if (gLay == 3.0) gCov *= smoothstep(0.008, 0.014, dT2 - e);
  gEdge = gTooth > 0.5 ? e : max(e, 0.0046 - dT2);
  float d = min(min(dU, dJ), dT2);

  // ---- the form the lines follow: no hard edge anywhere ----
  vec2 qj = vec2(j.x / 0.25, (j.y + 0.29) / 0.215);
  float vj = max(1.0 - dot(qj, qj), 0.0);
  vj = lift(vj); vc = lift(vc); vm = lift(vm);
  float form = -smin(smin(-vc / (vc + 1.0), -0.95 * vm / (vm + 1.0), 0.20), -0.72 * vj / (vj + 1.0), 0.12) * 1.75 - 0.105365; // smin(0,0) is not 0
  // under a hole the form climbs against the lines and would stretch one of them
  // into a blot: the holes push less on their lower side
  float upO = mix(0.18, 1.0, smoothstep(-0.075, 0.045, a.y));
  float upN = smoothstep(-0.185, -0.110, a.y);
  form += (0.10 * bump(dO - 0.02, 0.03) - 0.17 * fall(-0.060, 0.020, dO)) * upO
        - 0.22 * fall(-0.028, 0.012, dN) * upN + 0.14 * bump(a.x, 0.03) * smoothstep(-0.09, -0.04, a.y) * fall(0.02, 0.09, a.y);
  form += 0.13 * fall(-0.040, 0.045, dZ);
  return vec4(h, form, d, cav);
}

// one hatch: ph counts lines, w = half width and px = pixel, both in lines
float cut(float ph, float w, float px) {
  float d = abs(fract(ph) - 0.5);
  float c = clamp((w - d) / px + 0.5, 0.0, 1.0);
  // lines packed under three pixels become their own mean, not moire
  return mix(c, clamp(2.0 * w, 0.0, 1.0), smoothstep(0.30, 0.48, px));
}

// roll around the base of the nose
vec2 turn(vec2 v, float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c) * (v + vec2(0.0, 0.10)) - vec2(0.0, 0.10);
}

void main() {
  // as tall as the wall; on a narrow one as wide as the wall
  float S = min(uResolution.y * 0.905, uResolution.x * 1.36);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / S;
  float px = 1.0 / S;
  gPx = 0.75 * px;

  float k = smoothstep(0.03, 0.3, uEnergy);
  float hit = clamp(uBassHit, 0.0, 1.0);
  float beat = mod(uBeatClock, 64.0);
  float bf = fract(beat);
  float relief = 0.5 + k * (0.5 + 0.35 * uBass);

  // ---- the head: nods on the beat, sways slowly ----
  float N = min(strokes, S / 7.0);          // never a pitch under 7 pixels
  // finer lines may travel less: past a third of a pitch a frame they seem to run backwards
  float slow = min(1.0, 88.0 / N);
  float open = (0.004 + 0.075 * hit * k) * jaw;
  float sway = 0.022 * sin(uTime * 0.31);
  float roll = sway + 0.018 * k * sin(beat * PI * 0.5);
  vec2 p = turn(uv, roll);
  p *= 1.0 + 0.8 * max(open - 0.06, 0.0);           // a wide jaw still fits the wall
  p.y -= 0.55 * open - 0.012;                       // the skull rises as the jaw falls
  vec2 tilt = vec2(0.050 * sin(uTime * 0.23), 0.044 * slow * k * (0.5 + 0.5 * cos(bf * 2.0 * PI)) - 0.02);
  // parallax by the relief itself: near bone moves more, so it turns
  vec2 q = p + tilt * (mass(p) - 0.45);

  // ---- light ----
  // one pair of samples serves both the light and the pitch of the bent lines;
  // off the bone both are flat and the pair is skipped
  float E = max(0.45 / N, 2.0 * px);        // half a line: finer relief than that is a blot on one line
  // the skull never reaches |x| = 0.42: more than half of a 16:9 frame skips it
  gTooth = 0.0; gCov = 0.0; gEdge = 1.0; gLay = -1.0;
  vec4 F = abs(q.x) < 0.42 ? field(q, open) : vec4(0.0, 0.0, 0.11, 1.0);
  float tooth = gTooth, bone = gCov, rimD = gEdge;
  vec4 dF = vec4(0.0);
  if (F.z < 0.05) {
    vec4 fx = field(q + vec2(E, 0.0), open), fy = field(q + vec2(0.0, E), open);
    dF = (vec4(fx.xy, fy.xy) - F.xyxy) / E;
  }
  vec2 g = dF.xz;
  g = clamp(g, -4.0, 4.0) * (0.45 + 0.55 * relief);
  vec3 n = normalize(vec3(-g, 1.0));
  float la = 2.45 + 0.25 * sin(uTime * 0.11);
  vec3 L = normalize(vec3(cos(la), sin(la) * 0.95, 0.75));
  float dif = max(dot(n, L), 0.0);
  float rim = max(dot(n, normalize(vec3(0.9, -0.15, 0.25))), 0.0);
  float cav = F.w;
  float tone = clamp(0.07 + 0.95 * pow(dif, 1.5) + 0.30 * rim * rim, 0.0, 1.0);
  // the lit cheek never goes out: its small hollows would read as stains
  tone = max(tone, 0.24 * fall(-0.02, 0.02, q.x) * fall(0.0, 0.05, q.y));
  tone = mix(tone, (0.62 + 0.38 * tone) * fall(-0.0025, 0.001, rimD), tooth) * (1.0 - cav) * bone;   // enamel catches more light
  // the second hatch stops short of every outline and leaves the teeth alone
  float inner = (1.0 - cav) * fall(-0.007, -0.002, rimD) * (1.0 - tooth);
  float shade = (1.0 - smoothstep(0.05, 0.45, dif)) * inner;
  // on the lit side only the lid keeps it: elsewhere the shade is two lines wide and leaves crumbs
  shade *= max(smoothstep(-0.030, 0.012, q.x), smoothstep(0.030, 0.070, q.y) * fall(-0.080, -0.050, q.x));
  float lit = smoothstep(0.62, 0.86, dif) * inner * smoothstep(0.08, 0.30, q.y) * fall(-0.16, 0.05, q.x);   // lit half of the forehead, elsewhere it breaks into crumbs

  // ---- ember in the sockets ----
  vec2 ap = vec2(abs(q.x), q.y);
  float dO = orbit(ap);
  vec2 ec = ap - vec2(0.122, -0.008);
  float ember = fall(-0.03, 0.0, dO) * exp(-dot(ec, ec) * mix(700.0, 330.0, hit * k)) * (0.62 + 0.5 * hit * k);

  // ---- positive / negative, the wipe lands on the downbeat of the phrase ----
  float ang = radians(angle);
  vec2 nd = vec2(-sin(ang), cos(ang));
  float t8 = mod(beat + 2.0, 32.0);
  float side = mod(floor((beat + 2.0) / 32.0), 2.0);
  float far = 0.5 * (uResolution.x + uResolution.y) / S;
  float edge = mix(-far, far, clamp(t8 * 0.5, 0.0, 1.0));
  float wd = dot(uv, normalize(vec2(1.0, -0.45))) - edge;
  float done = fall(-1.0, 1.0, wd / px);
  float neg = mix(1.0 - side, side, t8 < 2.0 ? done : 1.0);
  float wipe = t8 < 2.0 ? bump(wd, 0.012) : 0.0;

  // ---- wave of the beat ----
  float r = length(uv - vec2(0.0, -0.03));
  float R = 0.05 + (length(uResolution) * 0.5 / S + 0.12) * bf;
  float wave = bump(r - R, 0.045 + 0.05 * bf) * k * (0.6 + 0.4 * max(uBass, hit)) * (1.0 - 0.45 * bf);

  // ---- the lines ----
  float bend = 0.078 * relief;
  // the ground is its own plate, still while the head jumps in front of it; the
  // two sets of lines meet in the black of the halo, where the seam cannot show
  bool back = F.z > gPx;
  vec2 gf = back ? vec2(0.0) : dF.yw;
  // on the bone the lines follow only a third of the kick, the relief slides under them
  vec2 lq = back ? turn(uv, sway) : q + vec2(0.0, (0.55 - 0.16 * slow) * open);
  float scroll = mod(beat * 0.25, 64.0);
  float ph = (dot(lq, nd) + (back ? 0.0 : bend * F.y)) * N - scroll;
  // hats: every half beat they pick other lines of the ground, and sparks of
  // light run along them, cut to a point as a burin leaves them
  float id = mod(floor(ph), 64.0);
  float along = dot(lq, vec2(nd.y, -nd.x));
  float h1 = hash11(id * 1.7 + 3.1), h2 = hash11(id * 3.3 + 0.7);
  float pick = smoothstep(0.0, 0.10, 0.40 * uHigh * k - hash11(id + 71.0 * floor(beat * 2.0)));
  float run = abs(fract(along * mix(1.6, 3.0, h1) + h2 - 0.5 * beat * (h2 < 0.5 ? 1.0 : -1.0)) - 0.5);
  float spark = pick * smoothstep(0.30, 0.48, run);

  // ---- tone to line ----
  float halo = smoothstep(0.0, 0.10, F.z);
  // inside the open mouth there is no paper: true black, in both plates
  float mouth = smoothstep(0.0, 0.01, rbox(ap - vec2(0.0, -0.235 - 0.5 * open), vec2(0.195, 0.135 + 0.5 * open), 0.05));
  float bg = smoothstep(-1.0, 1.0, F.z / px) * mouth;
  // the ground is never flat: slow rings of thicker lines leave the head, and
  // the kick swells them all
  float ring = 0.5 + 0.5 * sin(r * 8.0 - uTime * 0.4);
  float swell = hit * k;
  float bgPos = (0.13 + 0.17 * ring * ring + 0.22 * swell) * halo;
  float bgNeg = (0.16 + 0.12 * ring + 0.14 * swell) * halo;
  float tPos = tone + bgPos * bg;
  // negative: shade carries the ink, light keeps a hairline, the outline a thread
  float inv = 0.09 + 0.95 * pow(1.0 - clamp(tone, 0.0, 1.0), 2.0) + 0.40 * bump(rimD + 0.008, 0.009);
  float tNeg = mix(inv * (1.0 - cav), tone, tooth) * bone + bgNeg * bg;
  float T = mix(tPos, tNeg, neg);
  T += 0.40 * swell * swell * bone * (1.0 - cav) * smoothstep(0.03, 0.25, T);
  spark *= bg * halo;
  T += 0.55 * spark;
  float T0 = min(T, 1.0);
  T = clamp(T + 0.42 * wave * (0.35 * bg * halo + bone) * (1.0 - cav * bone), 0.0, 1.0);

  // ---- the plate ----
  float pl = length(nd + bend * gf) * N * px;
  float lb = 0.80 + 0.40 * uLineBoost;
  float wmin = 0.75 * pl;                   // half of a pixel and a half
  float w = max(0.37 * pow(T, 1.25) * lb, wmin);
  // and never much wider on screen than on flat paper, however the relief stretches it
  w = min(w, max((0.42 + 0.03 * swell) * min(1.0, 1.7 * pl / (N * px)), wmin));
  // on the bone the wave is a second ink: a white core, colour only on its flanks
  float tint = smoothstep(0.12, 0.55, wave);
  float core = cut(ph, min(w, max(0.37 * pow(T0, 1.25) * lb, wmin)) * (1.0 - 0.35 * tint), pl);
  float ink = cut(ph, w, pl) * max(bone * (1.0 - smoothstep(0.65, 0.95, cav)), bg);
  // where there is no light the line stops
  float live = smoothstep(0.012, 0.05, T);

  // second hatch, in the shade
  float ac = ang + 1.15 + 0.10 * (uMid - 0.3) * k;
  vec2 nc = vec2(-sin(ac), cos(ac));
  float pc = (dot(lq, nc) + bend * F.y) * N * 0.9;
  float plc = length(nc + bend * gf) * N * 0.9 * px;
  float ink2 = cut(pc, max((0.15 + 0.09 * uMid * k) * lb * min(1.0, 1.2 * plc / (0.9 * N * px)), 0.75 * plc), plc) * hatch;
  // in the negative the light is the empty side: the mids fill it instead
  ink2 *= mix(shade, lit * (0.15 + 0.9 * uMid * k), neg);

  // ---- colour ----
  vec3 white = vec3(1.0);
  vec3 c = mix(uColor2 * 0.9 + 0.04, white, smoothstep(0.02, 0.42, T));
  c = mix(c, uColor2 * 0.55 + 0.08, bg);          // steel ground, white subject
  c = mix(c, white, spark);
  c *= 1.0 + 1.4 * swell * swell * bone;                // the kick lights the bone, not its colour
  c = mix(c, uColor3, tint * (1.0 - bone * core));
  vec3 col = c * ink * live * (0.35 + 0.65 * smoothstep(0.0, 0.35, T));
  col += uColor2 * ink2 * (0.75 + 0.9 * swell);
  col += uColor2 * rim * rim * bone * (1.0 - cav) * ink * 0.5 * (1.0 - neg);
  // ember: drawn by the lines too, over a dim glow
  float ei = cut(ph, clamp(0.46 * ember, wmin, 0.46), pl);
  col += (uColor1 * 1.5 + 0.10 * ember) * ember * (0.18 + ei * 1.1);
  col += uColor3 * wipe * (0.25 + 0.75 * ink) * 0.9;

  gl_FragColor = vec4(col, 1.0);
}
