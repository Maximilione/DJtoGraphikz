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

uniform float teeth;     // tooth and slider size, 1 = 13 teeth per side on screen
uniform float opening;   // width of the V at the end of the run
uniform float tilt;      // how far the zip leans, a new lean every 16 beats
uniform float fill;      // 0 = flat colour bands in the V, 1 = solid light

// Cerniera: a colossal zip across the wall. 16-beat cycle: the slider drops one
// notch per beat and the V above it widens, then in the last two beats it runs
// back up and shuts everything on the downbeat, where the zip takes a new lean.
// All 2D. Each lip is the curve x = w(y); a pixel is projected on it and read
// in lip coordinates (n = distance from the lip toward the cloth, l = length
// along the tape), so teeth, stitching and tape bend with the lip for free and
// a tooth stays on its own spot of tape while the slider passes over it.

const float CURVE = 0.27;   // how slowly the V leaves the slider

float gS;      // slider position on the zip axis
float gA;      // slope of the lips far above the slider
float gWave;   // mids: ripple of the lips

float hash11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

float sdBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

// half opening at height y, and its slope
float lip(float y) {
  float d = max(y - gS, 0.0);
  return gA * d * d / (d + CURVE) + gWave * sin(y * 13.0 - uTime * 2.6) * smoothstep(0.05, 0.4, d);
}
float lipSlope(float y) {
  float q = CURVE / (max(y - gS, 0.0) + CURVE);
  return gA * (1.0 - q * q);
}
// length along the tape, closed form: exact shut and on the straight part
float tape(float y) {
  float d = max(y - gS, 0.0), e = d + CURVE, c = CURVE;
  float i = d - 2.0 * c * d / e + (c - c * c * c * c / (e * e * e)) / 3.0;
  return y + (sqrt(1.0 + gA * gA) - 1.0) * i;
}

// a tooth in units of the pitch: shank on the tape, mushroom head past the lip
float tooth(vec2 q) {
  float shank = sdBox(q - vec2(0.26, 0.0), vec2(0.64, 0.205), 0.06);
  float head = sdBox(q - vec2(-0.37, 0.0), vec2(0.21, 0.27), 0.10);
  return smin(shank, head, 0.10);
}

// slider plate: wide where the two lips enter, narrow where they leave locked
float plate(vec2 p) {
  float hw = mix(0.72, 1.0, smoothstep(-0.8, 0.5, p.y));
  float d = sdBox(p, vec2(hw, 1.12), 0.26);
  return -smin(-d, length(p - vec2(0.0, 1.46)) - 0.42, 0.16);   // the notch between the lips
}
float bridge(vec2 p) { return sdBox(p - vec2(0.0, 0.02), vec2(0.17, 0.72), 0.15); }
// pull tab, pivot at the origin, hanging down
float pull(vec2 p) {
  float y = clamp((-p.y - 0.1) / 2.1, 0.0, 1.0);
  float d = sdBox(p - vec2(0.0, -0.98), vec2(mix(0.31, 0.45, y), 1.30), 0.28);
  float eye = sdBox(p - vec2(0.0, -0.02), vec2(0.20, 0.17), 0.15);
  float slot = sdBox(p - vec2(0.0, -1.62), vec2(0.21, 0.40), 0.20);
  return max(d, -min(eye, slot));
}

// steel lit by one hard lamp up on the left, a dark room, and the V itself
vec3 steel(vec2 g, float bevel, float face, vec3 glow) {
  vec3 n = normalize(vec3(g * bevel * 1.5, 1.0));
  float key = max(dot(n, vec3(-0.45, 0.62, 0.643)), 0.0);
  float edge = pow(key, 14.0) * bevel;
  float rim = max(dot(n.xy, vec2(0.55, -0.83)), 0.0);
  vec3 c = vec3(0.90, 0.95, 1.0) * (face * (0.35 + 0.75 * key) * (1.0 - 0.75 * rim) + 1.15 * edge);
  return c + glow * (max(n.y, 0.0) * 0.9 + 0.03);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float px = 1.0 / uResolution.y;
  float asp = uResolution.x / uResolution.y;
  float k = smoothstep(0.03, 0.3, uEnergy);
  float hit = clamp(uBassHit, 0.0, 1.0) * k;

  // ---- the 16-beat score ----
  float cyc = mod(floor(uBeatClock / 16.0), 4096.0);
  float b = mod(uBeatClock, 16.0);
  float ph = fract(uBeatClock);
  float run = clamp((b - 14.0) * 0.5, 0.0, 1.0);
  float notch = 1.0 - pow(1.0 - min(ph / 0.32, 1.0), 3.0);          // the drop is a jerk, then it holds
  float open = b < 14.0 ? (floor(b) + notch) / 14.0 : 1.0 - run * run;
  float slam = b < 2.0 ? exp(-b * 3.2) : 0.0;                        // it shuts at full speed on the one
  float spring = b < 14.0 ? exp(-4.5 * ph) * sin(ph * 25.13274) : 0.0;

  // a new lean each cycle, alternately left and right, whipped in by the slam
  float fit = clamp(asp / 1.78, 0.55, 1.35);
  float side1 = mod(cyc, 2.0) * 2.0 - 1.0;
  float a0 = -side1 * (0.35 + 0.65 * hash11(mod(cyc + 4095.0, 4096.0)));
  float a1 = side1 * (0.35 + 0.65 * hash11(cyc));
  float lean = mix(a0, a1, 1.0 - pow(1.0 - min(b / 0.6, 1.0), 3.0)) * clamp(tilt, 0.0, 1.0) * 0.75 * fit;

  uv *= 1.0 - 0.025 * hit;
  uv.y -= 0.012 * slam * k * cos(b * 22.0);
  vec2 p = rot(lean) * uv;

  float P = 0.075 * clamp(teeth, 0.5, 2.0) * clamp(asp * 1.15, 0.62, 1.0);
  gS = mix(min(0.30, 0.47 - 2.34 * P), -0.29, open);                 // shut, the whole plate stays on screen
  gA = clamp(opening, 0.0, 2.0) * 1.40 * clamp(asp / 1.78, 0.36, 1.5);
  gA *= mix(0.07, 0.72 + 0.10 * uBass + 0.34 * hit, k) * smoothstep(0.0, 0.10, open);
  gWave = 0.034 * uMid * k * smoothstep(0.0, 0.3, open);

  // light of the V: the colour each beat pushes to the edge is what the cloth gets
  float power = mix(0.80, 0.85 + 0.55 * hit, k);
  float flow = mod(floor(uBeatClock), 3.0) + notch;
  vec3 spill = mix(uColor1, (uColor2 + uColor3) * 0.5, 0.25) * power;

  float ax = abs(p.x);
  float w = lip(p.y);
  float above = smoothstep(-0.02, 0.10, p.y - gS);
  float lit = smoothstep(0.0, 0.05, w) * above;                      // how much light escapes here

  // ---- inside the V ----
  // shafts of light fanning out of the slider: round, hot in the middle, with
  // the dark between them. Past the lip (v > 1) the last one just goes on.
  float v = min(ax / max(w, 1e-4), 1.0);
  float f3 = mod(v * 3.0 - flow + 0.5, 3.0);
  float cx = fract(f3) * 2.0 - 1.0;
  float id = floor(f3);
  vec3 bc = id < 0.5 ? uColor1 : id < 1.5 ? uColor2 : uColor3;
  float body = 1.0 - cx * cx;
  float core = exp(-34.0 * cx * cx);
  float rise = max(p.y - gS, 0.0);
  // smoke drifting up through them
  float smoke = noise(vec2(p.x * 5.0 / (0.25 + rise), rise * 4.0 - mod(uTime * 0.7, 4096.0)));
  smoke = 0.62 + 0.55 * smoke * smoke + 0.25 * noise(vec2(p.x * 26.0 / (0.25 + rise), 3.0));
  vec3 bands = bc * (0.03 + 1.05 * exp(-3.2 * cx * cx) * body) + (bc * 0.7 + 0.35) * core;
  vec3 sheet = mix(uColor1, vec3(1.0), 0.06 + 0.80 * exp(-5.0 * v * v)) * (1.0 - 0.45 * v * v);
  // a crack too thin for shafts is one plain light
  float solid = mix(1.0, clamp(fill, 0.0, 1.0), smoothstep(0.9, 2.2, w / P));
  float shape = mix(0.12 * body + 0.88 * exp(-5.0 * cx * cx), 1.0, solid);
  vec3 col = mix(bands, sheet, solid) * power * smoke;
  // the source sits behind the slider: white hot at the vertex, and every kick
  // whites out the whole blade, brightest low down
  col += shape * mix(spill, vec3(power), 0.55) * 0.95 * exp(-rise * 5.0);
  col += shape * vec3(1.0) * hit * hit * (1.0 + 4.5 * exp(-rise * 4.0));
  // the lips stand in front of the light and shade it
  col *= 1.0 - 0.72 * exp(-max(w - ax, 0.0) / P * 1.1) * smoothstep(0.9, 2.2, w / P);
  col = mix(uColor1 * 0.8 * power, col, above);

  // ---- cloth, tape and teeth, one lip at a time ----
  // first-order distance from the lip: smooth far from it too, where the exact
  // one has a crease behind the slider
  float s0 = lipSlope(p.y), k0 = 1.0 / sqrt(1.0 + s0 * s0);
  for (int i = 0; i < 2; i++) {
    float sg = i == 0 ? 1.0 : -1.0;
    float x = p.x * sg;
    float n = (x - w) * k0;
    float u = n / P;
    if (u < -1.0) continue;
    float l = tape(p.y + (x - w) * s0 * k0 * k0) + (sg < 0.0 ? 0.5 * P : 0.0);

    // the white hem: light burning over the edge of the tape
    float wide = smoothstep(0.4, 1.4, w / P) * above;
    col = mix(col, vec3(1.0) * power * (1.0 + 1.5 * hit), wide * exp(-max(0.18 - u, 0.0) * 9.0));

    // cloth: carried sideways by the lip, so the weave never swims
    float cloth = smoothstep(-px, px, n - 0.18 * P);
    if (cloth <= 0.0) continue;
    vec2 c = vec2(x - w, p.y);
    float isTape = 1.0 - smoothstep(2.15 - px / P, 2.15 + px / P, u);
    // tape: herringbone; body: a wide diagonal twill
    float tw = sin((c.x + c.y) * 440.0);
    float hb = sin((abs(fract(u * 1.6) - 0.5) * P * 1.25 + l) * 560.0);
    float fade = 1.0 - smoothstep(0.0012, 0.0045, px);
    float weave = 1.0 + mix(0.10 + 0.20 * exp(-6.0 * abs(x - w)), 0.32, isTape) * mix(tw, hb, isTape) * fade;
    // long folds pulled out of the slider, raked by the lamp
    vec2 fd = vec2(x + 0.30, p.y - gS);
    float r = length(fd);
    float fan = atan(fd.y, fd.x);
    float wob = noise(vec2(fan * 2.0, r * 1.7) + sg * 7.0);
    // mids: the cloth itself shakes, ripples running out of the slider
    float shake = uMid * k * smoothstep(0.05, 0.35, r);
    float fa = fan * 8.0 + 2.6 * wob + sg + 0.8 * shake * sin(r * 9.0 - uTime * 7.0 + 2.0 * wob);
    float fold = 0.5 + 0.5 * sin(fa + 0.75 * sin(fa));                // asymmetric: a crest with a steep side
    float crest = pow(fold, 5.0);
    float pull_ = smoothstep(0.03, 0.40, x - w);
    vec2 pq = (p - vec2(-0.25, 0.10)) * vec2(1.78 / max(asp, 1.78), 1.0);
    float pool = exp(-1.1 * dot(pq, pq));                             // the lamp's pool on the wall
    float rake = 0.016 + pull_ * pool * (0.070 * fold + 0.085 * crest) * (1.0 + 0.5 * hit + 0.9 * shake);
    vec3 cc = vec3(0.86, 0.93, 1.0) * mix(rake * mix(1.5, 1.0, k), 0.030 + 0.014 * pool, isTape) * weave;
    // light of the V grazing the cloth
    float reach = exp(-max(n, 0.0) * mix(8.0, 5.0, hit)) * lit;
    cc += spill * weave * reach * mix(0.06 + 0.24 * fold, 0.20, isTape);
    // the folded edge of the body cloth stands on the tape: shadow, then a lit rim
    float e = u - 2.15;
    cc *= 1.0 - 0.75 * exp(-max(-e, 0.0) * 4.0) * isTape;
    cc += (vec3(0.075) + spill * 0.30 * lit) * exp(-abs(e - 0.07) * 14.0) * (1.0 - isTape);
    // stitching: dashes sunk in the cloth, two rows
    for (int j = 0; j < 2 && u < 4.2; j++) {
      float su = j == 0 ? 2.65 : 3.15;
      vec2 sq = vec2(u - su, (fract(l / P * 1.7) - 0.5) / 1.7);
      float sd = sdBox(sq, vec2(0.06, 0.20), 0.06);
      cc *= 1.0 - 0.6 * exp(-max(sd, 0.0) * 14.0);
      float th = 1.0 - smoothstep(-px / P, px / P, sd);
      cc = mix(cc, vec3(0.20, 0.21, 0.22) * (0.6 + 0.6 * pool) + spill * 0.35 * lit, th);
    }
    col = mix(col, cc, cloth);
  }

  for (int i = 0; i < 2; i++) {
    float sg = i == 0 ? 1.0 : -1.0;
    float x = p.x * sg;
    if (abs((x - w) * k0) > 2.2 * P) continue;
    // nearest point of this lip
    float yc = p.y;
    for (int j = 0; j < 2; j++) {
      float s = lipSlope(yc);
      yc -= ((yc - p.y) + (lip(yc) - x) * s) / (1.0 + s * s);
    }
    float sl = lipSlope(yc);
    float u = ((x - lip(yc)) - (p.y - yc) * sl) / sqrt(1.0 + sl * sl) / P;
    float l = tape(yc) + (sg < 0.0 ? 0.5 * P : 0.0);

    // teeth
    if (abs(u) < 1.4) {
      float ti = floor(l / P + 0.5);
      float h = hash11(ti + sg * 31.0 + 200.0);
      // just freed: they kick sideways and ring
      float freed = smoothstep(0.02, 0.10, yc - gS) * (1.0 - smoothstep(0.16, 0.42, yc - gS));
      float jump = 0.38 * spring * freed * k * (0.5 + h);
      vec2 q = vec2(u + jump, l / P - ti);
      float d = tooth(q);
      vec2 qs = q + vec2(-0.10 * sg, 0.16);
      float shd = min(tooth(qs), tooth(qs - vec2(0.0, 1.0)));       // the shadow of the next one reaches in here
      col *= 1.0 - 0.80 * (1.0 - smoothstep(-0.12, 0.16, shd)) * mix(0.5, 1.0, smoothstep(0.0, 0.3, u));
      float m = 1.0 - smoothstep(-px / P, px / P, d);
      if (m > 0.0) {
        const vec2 o = vec2(0.02, 0.0);
        vec2 g = vec2(tooth(q + o) - d, tooth(q + o.yx) - d) / 0.02;
        // back from lip to screen axes
        vec2 nn = vec2(1.0, -sl) / sqrt(1.0 + sl * sl);
        g = g.x * nn + g.y * vec2(-nn.y, nn.x);
        g.x *= sg;
        float bev = 1.0 - clamp(-d / 0.085, 0.0, 1.0);
        // the hats run a glint down the row, tooth by tooth
        float front = fract(uBeatClock * 0.5 - ti * P * 0.9 + (sg < 0.0 ? 0.03 : 0.0));
        float glint = exp(-front * 7.0) * uHigh * k;
        float face = 0.17 + 0.07 * h + 0.10 * smoothstep(0.4, -0.5, u) + 0.75 * glint + 0.55 * slam * k;
        // punched dimple in the head
        float dim = length(q - vec2(-0.34, 0.0)) - 0.085;
        face *= mix(0.35, 1.0, smoothstep(-0.02, 0.03, dim));
        // a ridge along the tooth: one flank to the lamp, the other in the dark
        face *= 1.0 + 0.55 * smoothstep(-0.10, 0.10, q.y * sg + 0.02) - 0.30;
        vec3 tc = steel(g, bev, face, spill * (0.12 + 0.55 * lit * smoothstep(0.9, -0.5, u)));
        tc += vec3(1.0) * glint * bev * 0.7;
        tc *= 1.0 - 0.60 * smoothstep(0.30, 0.95, u);                 // clamped into the tape
        col = mix(col, tc, m);
      }
    }
  }

  // ---- the slider ----
  float Z = P * 2.05;
  vec2 q = (p - vec2(0.0, gS)) / Z;
  q.y += 0.05 * hit;
  float pz = px / Z;
  if (dot(q, q) < 11.0) {
    float sp = plate(q);
    float shp = plate(q + vec2(-0.10, 0.20));
    col *= 1.0 - 0.80 * (1.0 - smoothstep(-0.2, 0.32, shp));
    float swing = 0.30 * sin(ph * 6.2831853) * exp(-1.6 * ph) * (mod(floor(b), 2.0) * 2.0 - 1.0) * k
                + mix(0.10, 0.03, k) * sin(uTime * 1.35);
    vec2 tq = rot(-lean * 0.85 - swing) * (q - vec2(0.0, -0.42));
    float tb = pull(tq);
    float brush = 0.90 + 0.20 * noise(vec2(q.x * 3.0, q.y * 70.0));
    float hot = 0.35 * hit + 0.5 * slam * k;

    float m = 1.0 - smoothstep(-pz, pz, sp);
    if (m > 0.0) {
      const vec2 o = vec2(0.02, 0.0);
      vec2 g = vec2(plate(q + o) - sp, plate(q + o.yx) - sp) / 0.02;
      float bev = 1.0 - clamp(-sp / 0.13, 0.0, 1.0);
      // a second, lower step: raised rim round a sunken field
      float inner = smoothstep(0.20, 0.23, -sp) ;
      float lipIn = exp(-pow((-sp - 0.215) / 0.022, 2.0));
      float face = (0.15 + 0.16 * smoothstep(-1.0, 1.1, q.y - q.x * 0.5)) * brush;
      face *= mix(1.0, 0.45, inner);
      face += 0.35 * lipIn * smoothstep(-0.2, 0.8, dot(g, vec2(0.45, -0.7)));
      vec3 sc = steel(g, bev, face * (1.0 + hot), spill * 0.65 * lit * smoothstep(-0.4, 1.0, q.y));
      col = mix(col, sc, m);
    }
    // shadow of the pull, then the pull
    vec2 tqs = rot(-lean * 0.85 - swing) * (q + vec2(-0.13, 0.22) - vec2(0.0, -0.42));
    col *= 1.0 - 0.72 * (1.0 - smoothstep(-0.10, 0.20, pull(tqs)));
    float mt = 1.0 - smoothstep(-pz, pz, tb);
    if (mt > 0.0) {
      const vec2 o = vec2(0.02, 0.0);
      vec2 g = vec2(pull(tq + o) - tb, pull(tq + o.yx) - tb) / 0.02;
      g = g * rot(-lean * 0.85 - swing);
      float bev = 1.0 - clamp(-tb / 0.085, 0.0, 1.0);
      float band = exp(-pow((tq.y + 1.0 + tq.x * 0.6 - swing * 5.0) / 0.42, 2.0));   // the lamp slides on it as it swings
      float face = (0.20 + 0.42 * band) * brush;
      col = mix(col, steel(g, bev, face * (1.0 + hot), spill * 0.10), mt);
    }
    // bridge over the eye of the pull
    float bs = bridge(q + vec2(-0.07, 0.10));
    col *= 1.0 - 0.6 * (1.0 - smoothstep(-0.05, 0.12, bs));
    float bd = bridge(q);
    float mb = 1.0 - smoothstep(-pz, pz, bd);
    if (mb > 0.0) {
      const vec2 o = vec2(0.02, 0.0);
      vec2 g = vec2(bridge(q + o) - bd, bridge(q + o.yx) - bd) / 0.02;
      float bev = 1.0 - clamp(-bd / 0.15, 0.0, 1.0);
      float face = 0.34 + 0.30 * smoothstep(-0.6, 0.7, q.y);
      col = mix(col, steel(g, bev, face * (1.0 + hot), spill * 0.30 * lit), mb);
    }
  }

  // air in front of the opening
  col += spill * 0.05 * lit * exp(-max(ax - w, 0.0) * 6.0) * (0.3 + 0.7 * hit);
  // dither: the cloth is a very dark gradient, 8 bit would show steps
  col += (hash21(gl_FragCoord.xy) - 0.5) / 255.0;

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
