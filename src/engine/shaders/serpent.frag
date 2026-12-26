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

uniform float scales;
uniform float loops;
uniform float roll;
uniform float glow;

// Serpente: the coils of something far too big for the room, black steel
// scales sliding over each other. No raymarching: each coil is a ring much
// larger than the frame, with closed coordinates (angle along the body, u
// across it), stacked in a fixed order, front first. The scales are a diamond
// lattice in (along, asin(u)); a whole number of them fits every ring, so the
// body can slide forever without a seam. On the beat the body advances by whole
// scales, neighbours in opposite directions; a wave of lifted scales runs down
// it every two beats and lets out the light from inside, as hard as the kick.
// The mids roll the body and show the pale belly, the hats glint on single
// scales. The head is never seen: only, for two beats in every sixteen, an eye
// in the dark between two coils.

const float TAU = 6.2831853;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// ring centre (landscape layout, eye pocket near the origin), radius, half width
vec4 coil(int i) {
  return i == 0 ? vec4(-0.30, -1.10, 0.86, 0.215)
       : i == 1 ? vec4(0.52, 1.04, 0.82, 0.205)
       : i == 2 ? vec4(-1.10, 0.42, 0.78, 0.225)
       : i == 3 ? vec4(1.20, -0.42, 0.78, 0.220)
       :          vec4(0.04, 0.06, 1.00, 0.370);
}

// The eye, looked at from `p` around its centre. o: how far the lids are open
vec3 eye(vec2 p, float o, float px, float k) {
  // the slot between the coils leans: so does the eye
  p = vec2(p.x * 0.966 - p.y * 0.259, p.x * 0.259 + p.y * 0.966);
  float al = p.x / 0.165;
  float lid = 0.066 * o * (1.0 - al * al);
  float edge = lid - abs(p.y);
  // the light of the iris on the wet skin around it
  vec3 c = uColor3 * 0.10 * o * exp(-dot(p, p) * 60.0) * (1.0 - smoothstep(-0.05, 0.0, edge)) * smoothstep(-0.10, 0.0, edge);
  float op = smoothstep(-px, px, edge);
  if (op <= 0.0) return c;
  // it looks left, then right, in two jerks
  float ph = mod(uBeatClock, 2.0);
  vec2 q = p - vec2(0.034 * (smoothstep(0.85, 0.95, ph) * 2.0 - 1.0), 0.0);
  float r = length(q);
  float a = atan(q.y, q.x);
  const float R = 0.080;
  // slit pupil: it narrows on the kick
  float slit = (0.015 - 0.007 * uBassHit * k) * (1.0 - q.y * q.y / 0.0050);
  float pupil = smoothstep(-px, px, slit - abs(q.x));
  float fib = 0.60 + 0.25 * sin(a * 37.0 + 2.5 * sin(a * 5.0)) + 0.15 * sin(a * 71.0 + r * 160.0);
  float iris = 1.0 - smoothstep(R - 0.016, R, r);
  vec3 i3 = uColor3 * fib * (0.35 + 1.9 * exp(-pow((abs(q.x) - 0.022) / 0.020, 2.0)));
  i3 += vec3(1.0, 0.92, 0.85) * 0.55 * fib * exp(-pow((abs(q.x) - slit - 0.004) / 0.007, 2.0));
  // around the iris the white is dark, almost flesh
  c = mix(vec3(0.030, 0.026, 0.024) + uColor3 * 0.035, i3, iris) * (1.0 - pupil);
  // shade under the upper lid, a wet line on the lower one, one lamp on the cornea
  c *= smoothstep(-0.004, 0.040, lid - p.y);
  c += vec3(0.30) * (1.0 - smoothstep(0.0, 0.006, lid + p.y)) * (1.0 - al * al);
  vec2 g = (q - vec2(-0.030, 0.020)) * vec2(1.0, 1.7);
  c += vec3(1.0) * (1.0 - smoothstep(0.004, 0.012, length(g)));
  return c * op * 1.3;
}

void main() {
  float mn = min(uResolution.x, uResolution.y);
  vec2 asp = uResolution / mn;
  // past 2.7:1 the picture comes closer, so the rings still reach the sides
  float zoom = min(1.0, 2.7 / max(asp.x, asp.y));
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / mn * zoom;
  float px = zoom / mn;
  bool tall = uResolution.y > uResolution.x;

  float k = smoothstep(0.03, 0.3, uEnergy);
  float hit = clamp(uBassHit, 0.0, 1.0) * k;
  float nC = floor(clamp(loops, 3.0, 5.0) + 0.5);
  float sz = 0.085 * clamp(scales, 0.5, 2.0);
  float fr = fract(uBeatClock);
  float ez = 1.0 - pow(1.0 - fr, 4.0);
  float beat = floor(uBeatClock);

  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 L = normalize(vec3(-0.45, 0.75, 0.62));
  vec3 H = normalize(L + V);
  vec3 L2 = normalize(vec3(0.75, -0.55, 0.25));

  vec3 col = vec3(0.0);
  float left = 1.0;         // what the coils in front have not covered yet
  float above = 1e3;        // distance to the nearest coil in front

  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    if (fi >= nC || left < 0.003) break;
    // the last one is always the big ring behind: fewer coils, no holes
    vec4 C = coil(fi > nC - 1.5 ? 4 : i);
    vec2 c = tall ? vec2(-C.y, C.x) : C.xy;
    // slow breath of the radius; the kick tightens the knot
    float Rr = C.z + 0.010 * sin(uTime * 0.45 + fi * 1.9);
    float w = C.w * (1.0 + 0.04 * (5.0 - nC)) * (1.0 + 0.045 * hit);
    c *= 1.0 - 0.016 * hit;
    vec2 q = p - c;
    float r = length(q);
    float sd = abs(r - Rr) - w;
    float cov = clamp(0.5 - sd / px, 0.0, 1.0);
    if (cov > 0.0) {
      vec2 er = q / r;
      vec2 et = vec2(-er.y, er.x);
      float dir = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
      float u = clamp((r - Rr) / w, -0.999, 0.999);
      float cz = sqrt(1.0 - u * u);
      float th = asin(u);
      vec3 N = vec3(er * u, cz);
      vec3 T = vec3(et, 0.0) * dir;
      vec3 B = vec3(er * cz, -u);

      // ---- the skin: X counts scales along the body, Y across it ----
      // counted on the resting ring: breath and kick must not add a scale
      float n = floor(TAU * C.z / (sz * 1.55) + 0.5);
      float ang = atan(q.y, q.x) / TAU * dir;
      float adv = mod(beat, n) + mix(fr, ez, k);
      float X = ang * n - adv;
      float ph = th + clamp(roll, 0.0, 2.0) * (0.10 * sin(uTime * 0.31 + fi * 2.1) - 0.55 * clamp(uMid, 0.0, 1.0) * k);
      float my = C.w / sz;                 // scales per radian across
      float Y = ph * my;
      float fx = px * n / (TAU * Rr);
      float fy = px / (w * cz) * my;
      float ft = fx + fy;                // footprint of a pixel in the lattice
      float detail = 1.0 - smoothstep(0.08, 0.24, ft);

      float P = X + Y, Q = X - Y;
      vec2 cell = floor(vec2(P, Q));
      vec2 f = vec2(P, Q) - cell - 0.5;
      vec2 id = vec2(mod(cell.x + cell.y, 2.0 * n), cell.x - cell.y);
      float h = hash21(id + fi * 37.0);
      float lx = 0.5 * (f.x + f.y), ly = 0.5 * (f.x - f.y);

      // where the wave of lifted scales is, whole waves per ring
      float wv = 0.5 + 0.5 * cos(TAU * (ang * 3.0 - 0.5 * uBeatClock) + 0.5 * th + fi * 1.7);
      float lift = pow(wv, 5.0) * k;

      // a diamond with blown sides (4-norm), so its slope has no creases
      vec2 f2 = f * f;
      float r4 = sqrt(sqrt(dot(f2 * f2, vec2(1.0)) + 1e-6));
      float dS = r4 - 0.485;
      vec2 gS = f * f2 / (r4 * r4 * r4);
      float plate = 1.0 - smoothstep(-0.5 * ft - 0.015, 0.5 * ft + 0.01, dS);
      float bevel = smoothstep(-0.13, 0.0, dS);

      // the belly: wide plates across the body, where the roll brings them up
      float bl = -0.88 - ph;             // > 0 on the belly
      float belly = smoothstep(-0.03 - ft / my, 0.03, bl);
      float bv = max(bl, 0.0);
      float bX = X + 0.8 * bv * bv;      // the seams bow toward the tail
      float bx = fract(bX) - 0.5;
      if (bl > 0.0) {                    // a plate is one piece of steel, not many scales
        id = vec2(mod(floor(bX), n), 91.0);
        h = hash21(id + fi * 37.0);
      }
      float dB = abs(bx) - 0.46;
      float plateB = 1.0 - smoothstep(-0.5 * fx, 0.5 * fx + 0.02, dB);

      // slopes: dome, raised border, keel down the middle, tail end lifted
      float sT = lx * 0.55 + bevel * 0.45 * (gS.x + gS.y) - 0.14 - 0.45 * lift;
      float keel = ly / (abs(ly) + 0.012) * exp(-abs(ly) * 11.0) * 0.30 * (1.0 - bevel);
      float sB = ly * 0.80 + bevel * 0.45 * (gS.x - gS.y) + keel;
      sT = mix(sT, bx * 0.7 + 0.8 * sign(bx) * smoothstep(-0.12, -0.01, dB), belly);
      sB = mix(sB, 0.5 * (1.0 - smoothstep(0.0, 0.17, bl)), belly);
      vec3 nn = normalize(N + detail * (T * sT + B * sB + (h - 0.5) * 0.16 * T));

      // ---- burnished steel ----
      float occ = smoothstep(-0.02, 0.15, above);
      occ = 0.05 + 0.95 * occ;
      float body = max(dot(N, H), 0.0);
      float ndh = max(dot(nn, H), 0.0);
      float dif = max(dot(nn, L), 0.0);
      vec3 steel = mix(vec3(0.80, 0.86, 0.95), vec3(1.0, 0.95, 0.90), h);
      float tone = 0.45 + 0.75 * h;
      vec3 s = steel * tone * (0.022 + 0.13 * dif * dif);
      // the line of light along the body, broken by every scale
      float line = pow(body, 26.0);
      s += steel * tone * (0.60 * pow(ndh, 14.0) + 1.8 * pow(ndh, 110.0)) * (0.45 + 1.0 * line);
      // hats: single scales catch the lamp
      float gl = step(0.90, hash21(id + mod(floor(uBeatClock * 4.0), 64.0) * 1.7 + fi));
      s += mix(steel, uColor3, 0.35) * gl * (1.0 - 0.7 * belly) * clamp(uHigh, 0.0, 1.0) * k * (0.10 + 0.5 * dif + 2.2 * pow(ndh, 12.0)) * smoothstep(0.1, 0.6, cz);
      // oil on the steel: the third colour where the scale turns away
      float gz = 1.0 - max(nn.z, 0.0);
      s += uColor3 * 0.17 * smoothstep(0.12, 0.45, gz) * (1.0 - smoothstep(0.45, 0.85, gz)) * (0.35 + 0.65 * h) * (0.3 + dif);
      vec3 ivory = vec3(0.95, 0.93, 0.88) * (0.012 + 0.30 * dif * dif + 0.50 * pow(ndh, 18.0)) * (0.45 + 0.55 * smoothstep(-0.5, 0.45, bx));
      s = mix(s, ivory, belly);
      // every scale lies under the tail of the one before: its head is in shade
      float lead = min(f.x, f.y) + 0.5;
      float under = mix(smoothstep(-0.05, 0.42, lead), smoothstep(-0.25, 0.35, bx + 0.5), belly);
      s *= mix(1.0, 0.12 + 0.88 * under, detail);
      s *= 1.0 - 0.85 * exp(-abs(bl) * 26.0);
      s *= mix(1.0, mix(plate, plateB, belly) * 0.97 + 0.03, detail);
      // back light on the far side of the coil
      s += uColor2 * pow(1.0 - cz, 2.2) * max(dot(nn, L2) + 0.10, 0.0) * (0.80 + 0.35 * uBass * k) * mix(1.0, mix(0.45 + 0.55 * plate, plateB * (0.35 + 0.65 * smoothstep(-0.5, 0.5, bx)), belly), detail);
      s *= occ * mix(1.55, 1.18, k);    // at rest the lamp is all there is

      // light from under the lifted scales: it falls on the head end of the
      // scale behind, and stands in the gaps
      float leak = exp(-lead * mix(16.0, 7.0, lift));
      // the cut under a tail is a step: average it over the pixel by hand
      float hw = 0.7 * sqrt(fx * fx + fy * fy);
      float trail = 0.5 - max(f.x, f.y);
      leak = leak * (0.5 + 0.5 * clamp(lead / hw, 0.0, 1.0)) + 0.5 * (1.0 - clamp(trail / hw, 0.0, 1.0));
      leak *= mix(0.35, 1.0, plate);
      leak = mix(leak, 0.6 * exp(-(bx + 0.5) * 12.0) * smoothstep(-0.5, -0.5 + 1.5 * fx, bx), belly);
      leak = mix(0.25, leak, detail);
      float pow_ = lift * (0.30 + 1.9 * hit) * clamp(glow, 0.0, 2.0);
      vec3 li = uColor1 * leak * pow_ * 1.7;
      li += vec3(1.0) * leak * leak * leak * pow_ * 0.60;
      s += li * cz * (0.25 + 0.75 * occ);

      col += s * cov * left * (1.0 - 0.10 * fi);
      left *= 1.0 - cov;
    }
    above = min(above, sd);
  }

  // the dark between the coils, and what lives there
  if (left > 0.003) {
    float ep = mod(uBeatClock, 16.0) - 14.0;
    float o = smoothstep(0.0, 0.22, ep) * (1.0 - smoothstep(1.80, 1.98, ep));
    if (o > 0.0) {
      vec2 E = vec2(0.070, 0.018);
      col += left * eye(p - (tall ? vec2(-0.038, 0.075) : E), o, px, k);
    }
  }

  // the lamp is on the knot, the ends of the body go into the dark
  vec2 v = p / (asp * zoom * 0.5);
  col *= 1.0 - 0.55 * smoothstep(0.35, 1.35, length(v));
  // filmic shoulder: the kick stays a colour, never a white sheet
  col = col / (1.0 + 0.22 * max(col.r, max(col.g, col.b)));
  gl_FragColor = vec4(col, 1.0);
}
