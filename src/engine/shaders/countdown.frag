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

uniform float start;
uniform float beats;
uniform float weight;
uniform float dial;

// Conto alla rovescia: a steel stencil as big as the wall. The digit is a hole
// in the plate with a lamp behind it; a hand sweeps the whole frame and swaps
// figure and ground behind itself (plate lit, hole black). One digit lasts
// `beats` beats and one turn of the hand, a quarter turn at a time, landing on
// the beat. In the last half beat the plate, cut in five crowns, spins half a
// turn and brings the next digit, which is still when the beat falls. Zero is
// not a digit: the lamp fills the whole disc and bursts into rings until the
// wall is dark, then the count starts over: a loop is (start + 1) digits.
// The digits are ours: arcs and bars of one thickness, ends cut square.

const float PI = 3.14159265;
const float TAU = 6.2831853;
const float CROWN = 0.1;      // width of one crown; five of them cover a digit
const float R = 0.1675;       // centre line radius of every bowl
const float B = 0.335;        // centre line half height
const float DISC = 0.43;      // the zero

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// horizontal / vertical bar between two corners
float bar(vec2 p, vec2 lo, vec2 hi) {
  vec2 q = abs(p - 0.5 * (lo + hi)) - 0.5 * (hi - lo);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

// distance from the line through a and b, as a stroke without ends
float slant(vec2 p, vec2 a, vec2 b, float th) {
  vec2 d = normalize(b - a);
  return abs(d.x * (p.y - a.y) - d.y * (p.x - a.x)) - th;
}

float bowl(vec2 p, float cy, float th) { return abs(length(p - vec2(0.0, cy)) - R) - th; }

// a bowl whose left half stops square where cut > 0. Strokes hand over to each
// other with equal distances: a plain union would leave a hairline at the joint
float open(vec2 p, float cy, float cut, float th) {
  float b = bowl(p, cy, th);
  return p.x >= 0.0 ? b : max(b, min(-p.x, cut));
}

// n = 1..9, 0 = the disc, below 0 = nothing
float digit(vec2 p, float n, float th) {
  if (n < -0.5) return 1.0;
  if (n < 0.5) return length(p) - DISC;
  if (n > 8.5) { p = -p; n = 6.0; }                      // a 9 is a 6 upside down
  float W = R + th, H = B + th;
  float frame = max(abs(p.x) - W, abs(p.y) - H);
  float d;
  if (n < 1.5) {
    d = bar(p, vec2(0.045 - th, -H), vec2(0.045 + th, H));
    float flag = max(slant(p, vec2(0.045, B), vec2(-0.17, B - 0.15), th), max(p.x - 0.045, -0.175 - p.x));
    d = min(d, max(flag, p.y - H));
    d = min(d, bar(p, vec2(-W, -H), vec2(W, -H + 2.0 * th)));
  } else if (n < 2.5) {
    // bowl, its tangent down to the corner, foot
    vec2 T = vec2(0.1339, 0.0669), P = vec2(-R, -B);
    float past = dot(p - T, normalize(P - T)), leg = slant(p, P, T, th);
    if (p.x > 0.0 && p.y < R) d = past > 0.0 ? leg : bowl(p, R, th);
    else d = min(max(bowl(p, R, th), min(R - p.y, past)), max(leg, -past));
    d = min(max(d, frame), bar(p, vec2(-W, -H), vec2(W, -H + 2.0 * th)));
  } else if (n < 3.5) {
    d = min(open(p, R, R - p.y, th), open(p, -R, p.y + R, th));
    if (p.x < 0.0) d = min(d, bar(p, vec2(-0.075, -th), vec2(0.2, th)));
  } else if (n < 4.5) {
    d = bar(p, vec2(0.085 - th, -H), vec2(0.085 + th, H));
    d = min(d, bar(p, vec2(-W, -0.135 - th), vec2(W, -0.135 + th)));
    float leg = max(slant(p, vec2(0.085, B), vec2(-R, -0.135), th), max(p.x - 0.085, -0.135 - p.y));
    d = min(d, max(leg, frame));
  } else if (n < 5.5) {
    d = bar(p, vec2(-W, B - th), vec2(W, H));
    d = min(d, bar(p, vec2(-W, -th), vec2(-R + th, H)));
    if (p.x < 0.0) d = min(d, bar(p, vec2(-W, -th), vec2(0.2, th)));
    d = min(d, open(p, -R, p.y + R, th));
  } else if (n < 6.5) {
    d = p.x >= 0.0 ? max(bowl(p, R, th), R - p.y)
      : max(p.y > R ? bowl(p, R, th) : abs(p.x + R) - th, -R - p.y);
    d = min(d, bowl(p, -R, th));
  } else if (n < 7.5) {
    d = bar(p, vec2(-W, B - th), vec2(W, H));
    float leg = max(slant(p, vec2(R, B), vec2(-0.075, -B), th), p.y - B);
    d = min(d, max(leg, frame));
  } else {
    d = min(bowl(p, R, th), bowl(p, -R, th));
  }
  return d;
}

float cover(float d, float px) { return clamp(0.5 - d / px, 0.0, 1.0); }

void main() {
  float asp = uResolution.x / uResolution.y;
  float fit = min(1.0, asp / 0.64);                      // upright: keep the ticks clear of the digit
  vec2 p = (gl_FragCoord.xy - uResolution * 0.5) / (uResolution.y * fit);
  vec2 hs = vec2(asp, 1.0) * 0.5 / fit;                  // half screen
  float px = 1.0 / (uResolution.y * fit);
  float r = length(p);
  float k = smoothstep(0.03, 0.3, uEnergy);
  float hit = clamp(uBassHit, 0.0, 1.0);
  float dl = clamp(dial, 0.0, 2.0);

  // the count
  float N = floor(clamp(start, 3.0, 9.0) + 0.5);
  float nb = beats < 1.5 ? 1.0 : beats < 3.0 ? 2.0 : 4.0;
  float clk = mod(uBeatClock, nb * (N + 1.0));
  float slot = floor(clk / nb);
  float tb = clk - slot * nb;                            // beats since this digit landed
  float n = N - slot;                                    // N..1, then 0
  bool zero = n < 0.5;

  // the hand: quarter turns that land on the beat and shiver; smooth in silence
  float qx = tb / nb * 4.0, qf = fract(qx);
  float snap = floor(qx) + smoothstep(0.74, 1.0, qf);
  float ang = mix(qx, snap, k) * PI * 0.5;
  float shiver = k * 0.045 * exp(-9.0 * qf) * sin(qf * 34.0);
  float hang = ang + shiver;
  vec2 h = vec2(sin(hang), cos(hang));
  // what it swept: distances from the two rays, not an angle, so the edge is
  // one pixel wide at the hub and in the corners alike
  float behind = h.x * p.y - h.y * p.x;
  float S = cover(-(hang < PI ? min(p.x, behind) : max(p.x, behind)), px);
  S *= smoothstep(0.0, 0.02, hang);
  S = zero ? 0.0 : S;

  // squash on the kick, a small stretch on the way back
  float sq = k * (hit * hit - 0.9 * hit * (1.0 - hit) * (1.0 - hit));
  vec2 g = p / vec2(1.0 + 0.055 * sq, 1.0 - 0.075 * sq);
  float th = 0.066 * clamp(weight, 0.5, 1.4) + 0.009 * hit * k;

  // the digit; in the last half beat the five crowns bring the next one
  float q = clamp((tb - nb + 0.5) * 2.0, 0.0, 1.0);
  float ci = floor(r / CROWN);
  float turn = 0.0, d;
  vec2 gd = g;
  float shown = zero ? -1.0 : n;
  float gap = 0.0;
  if (q > 0.0 && ci < 5.0) {
    float e = smoothstep(0.0, 1.0, clamp((q - 0.09 * (4.0 - ci)) / 0.62, 0.0, 1.0));
    turn = e * PI * (mod(ci, 2.0) < 0.5 ? 1.0 : -1.0);
    // the seam between old and new runs around the crown at twice its speed
    float a = atan(p.x, p.y) * sign(turn + 1e-6);
    a = a < 0.0 ? a + TAU : a;
    if (a < 2.0 * e * PI) { shown = zero ? N : n - 1.0; gd = rot(turn - sign(turn) * PI) * g; }
    else gd = rot(turn) * g;
    gap = sin(PI * e);
  }
  d = digit(gd, shown, th);
  // the light falls from the upper left: slope of the cut edge, only near it
  float lit = 0.0;
  if (abs(d) < 0.03) {
    vec2 e2 = vec2(0.002, 0.0);
    vec2 nrm = vec2(digit(gd + e2.xy, shown, th) - d, digit(gd + e2.yx, shown, th) - d) / 0.002;
    // back to the screen: the crown may be turned
    if (gap > 0.0) nrm = nrm * rot(turn);
    lit = dot(nrm, vec2(-0.5, 0.866));
  }
  // silence: only the outline is cut; it fills inward with the music
  float ink = mix(0.011, 0.2, k * k);
  float dd = shown < 0.5 && shown > -0.5 ? d : max(d, -(d + ink));
  float D = cover(dd, px);

  // the plate: turned steel. Crowns counter-rotate a little on the mids
  float dir = mod(ci, 2.0) < 0.5 ? 1.0 : -1.0;
  float th0 = atan(p.x, p.y);
  float cr = th0 + turn + dir * (mod(uTime * 0.05, TAU) + 0.7 * uMid * k) + ci * 1.9;
  float sheen = 0.5 + 0.5 * cos(2.0 * cr);
  sheen = sheen * sheen * sheen;
  // lathe grooves, faded where they get thinner than a pixel or two
  float gr = 1.0 + 0.10 * sin(r * 900.0) * smoothstep(0.0028, 0.0010, px);
  float inCrown = fract(r / CROWN);
  float edge = min(inCrown, 1.0 - inCrown) * CROWN;
  float seam = cover(edge - 0.0016 - 0.004 * gap, 1.5 * px);
  float lip = exp(-max(inCrown * CROWN - 0.002, 0.0) * 190.0);
  // three slots per crown, so the rotation shows
  float sl = abs(fract(cr / TAU * 3.0) - 0.5) / 3.0 * TAU * r;
  float sloth = cover(max(sl - 0.0035, abs(inCrown - 0.5) * CROWN - 0.026), px);
  vec3 steel = mix(vec3(0.52, 0.55, 0.60), uColor2 * 0.75 + 0.12, 0.30);
  float fall = 1.0 / (1.0 + 1.6 * r * r);
  float metal = (0.46 + 0.70 * sheen + 0.35 * lip) * gr * fall;

  // hand light: strongest right behind it, dying over a quarter turn
  float lag = mod(hang - th0 + TAU * 2.0, TAU);
  float trail = zero ? 0.0 : exp(-lag * 2.2) * S;

  // dark plate, the lamp leaking around the cut
  vec3 dark = steel * metal * 0.055 * (1.0 + 0.8 * uMid) * (zero ? 2.2 : 1.0);
  dark += uColor2 * (0.05 * lip * fall + 0.10 * sloth * (0.5 + uMid)) * dl;
  float leak = exp(-max(d, 0.0) * 26.0) * (shown > -0.5 ? 1.0 : 0.0);
  dark += mix(vec3(1.0), uColor1, 0.35) * leak * 0.055 * (0.4 + 0.6 * k + hit * k);
  // and raking the grooves further out
  dark += steel * metal * exp(-max(d, 0.0) * 5.5) * step(-0.5, shown) * (0.03 + 0.10 * k + 0.10 * hit * k);
  // lit plate
  vec3 plate = steel * metal * (0.24 + 0.16 * k + 0.08 * hit * k);
  plate += (uColor1 * 0.55 + 0.08) * metal * trail * (0.30 + 0.45 * k);
  plate *= 1.0 - 0.75 * sloth;
  float rim = exp(-max(d, 0.0) * 260.0) * smoothstep(-px, px, d);
  plate += steel * rim * (0.10 + 0.55 * max(-lit, 0.0));
  vec3 col = mix(dark, plate, S);
  col *= 1.0 - 0.85 * seam;

  // the hole: lamp on, or the thickness of the plate in the dark
  float core = smoothstep(0.0, 0.05, -d);
  vec3 lamp = vec3(1.0, 0.99, 0.97) * mix(0.80, 1.0 + 0.35 * hit, k) * (0.86 + 0.14 * core);
  float wall = (1.0 - smoothstep(0.0, 0.013, -d)) * (0.05 + 0.75 * max(lit, 0.0));
  vec3 hole = steel * wall * 0.5 + uColor1 * wall * trail * 1.2;
  vec3 inside = mix(lamp, hole, S);
  inside *= 1.0 - seam * gap;
  col = mix(col, inside, D);

  // sight: cross and circle, thin, on the plate only
  float line = min(min(abs(p.x), abs(p.y)), abs(r - 0.47));
  float sight = cover(line - 0.0008, 1.2 * px) * (1.0 - D);
  col = mix(col, mix(uColor3 * 0.5 + 0.06, vec3(0.0), S), sight * min(0.55 * dl, 1.0));

  // 48 ticks on the frame itself: the wall is the dial
  float tid = floor(th0 / TAU * 48.0 + 0.5);
  float ta = tid / 48.0 * TAU;
  float across = abs(sin(ta) * p.y - cos(ta) * p.x);
  tid = mod(tid, 48.0);
  float major = step(mod(tid, 12.0), 0.5), mid = step(mod(tid, 4.0), 0.5);
  vec2 ed = hs - abs(p);
  float eb = min(ed.x, ed.y);
  float len = 0.018 + 0.012 * mid + 0.008 * major;
  float tick = cover(max(across - (0.0022 + 0.0016 * mid + 0.003 * major), max(0.014 - eb, eb - 0.014 - len)), px);
  // hats: four sparks run round the frame, against the hand
  float run = fract(tid / 12.0 + mod(uTime * 0.9, 1.0));
  float spark = exp(-run * 5.0) * clamp(uHigh * 1.5, 0.0, 1.2) * k;
  float done = zero ? 0.0 : step(tid / 48.0 * TAU, hang + 0.01);
  float zf = zero ? exp(-tb * 1.4) * k : 0.0;
  vec3 tc = uColor3 * (0.40 + 0.35 * done + 0.25 * major) + 0.05 + (uColor3 + 0.5) * (1.3 * spark + zf);
  col = mix(col, tc, tick * min(dl, 1.0) * (1.0 - D));

  if (zero) {
    // the disc holds for an instant, then opens: five rings leave the frame
    float T = max(nb - 0.75, 0.3);
    float u = clamp((tb - 0.10) / T, 0.0, 1.0);
    float far = length(hs) + 0.1;
    float X = far * u * (1.45 - 0.45 * u);
    float w0 = DISC / 5.0;
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      float w = w0 * 0.5 * (1.0 - 0.78 * smoothstep(0.0, 0.8, u) * (1.0 - 0.12 * fi));
      float c = w0 * (fi + 0.5) + X * (1.0 + 0.42 * fi);
      float rd = abs(r - c) - w - 0.3 * px;
      if (i == 0 && u <= 0.0) rd = r - w0;
      float m = cover(rd, px);
      vec3 rc = mix(vec3(1.0, 0.99, 0.97), uColor1, smoothstep(0.05, 0.6, u) * (1.0 - 0.22 * fi));
      rc *= mix(0.30, 1.1, k) * (1.0 - 0.55 * u) * mix(1.0, 0.75 + 0.25 * smoothstep(0.0, 0.03, -rd), min(u * 6.0, 1.0));
      col = mix(col, rc, m);
      col += rc * (exp(-max(rd, 0.0) * 22.0) * 0.05 + steel * metal * exp(-max(rd, 0.0) * 7.0) * 0.22) * (1.0 - m);
    }
  }

  // the hand: a blade with a dark edge, so it reads on lamp and steel alike.
  // After the zero it grows back from the hub, ready at twelve
  float reach = zero ? 2.0 * smoothstep(nb * 0.55, nb, tb) : 4.0;
  vec2 hd = zero ? vec2(0.0, 1.0) : h;
  float al = dot(p, hd), ac = abs(hd.x * p.y - hd.y * p.x);
  float bw = 0.0052 + 0.0025 * hit * k;
  float bd = max(ac - bw, max(-al - 0.055, al - reach));
  float hub = r - 0.017;
  bd = min(bd, hub);
  if (reach > 0.0) {
    col *= 1.0 - 0.9 * cover(bd - 0.0045, px);
    col = mix(col, uColor1 * 1.05 + 0.10, cover(bd, px));
    col = mix(col, vec3(0.01), cover(r - 0.007, px));
  }

  // the frame falls off a little; a dither under one level against banding
  col *= 1.0 - 0.28 * smoothstep(0.45, 1.25, r);
  col += (hash21(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
