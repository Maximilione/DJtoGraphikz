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

uniform float facets;
uniform float spots;
uniform float dots;
uniform float spin;
uniform float spinClock;

// Strobosfera: the mirror ball, and the room it paints. No raymarching: the
// ball is one ray-sphere test, the room is four planes. Three spotlights, one
// per palette colour, hit the ball; each mirror throws its own spot on the
// walls. A pixel on a wall finds its mirror backwards: the mirror that would
// send light k there has its normal halfway between "toward the light" and
// "toward this point", so that normal is snapped to the ball's grid of mirrors
// and the pixel is lit if it falls inside the tile. The dots therefore travel
// the walls exactly as the ball turns, stretch on the floor and crowd toward
// the ball. Light 1 follows the kick, 2 the mids, 3 the hats.

const float PI = 3.14159265;
const float TAU = 6.2831853;
const vec3 BALL = vec3(0.0, 0.20, 0.0);
const float RAD = 0.30;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// A direction on the turning ball -> its mirror. Returns the mirror's own
// normal; `cell` = (row, column, columns in the row), `f` = position in the tile
vec3 mirror(vec3 n, float N, float ang, out vec3 cell, out vec2 f) {
  float lat = acos(clamp(n.y, -1.0, 1.0)) / PI * N;
  float row = floor(lat);
  float latC = (row + 0.5) / N * PI;
  float M = max(floor(2.0 * N * sin(latC) + 0.5), 3.0);
  float lon = (atan(n.z, n.x) + ang) / TAU * M;
  float colm = floor(lon);
  f = vec2(lon - colm, lat - row);
  cell = vec3(row, mod(colm, M), M);
  float lonC = (colm + 0.5) / M * TAU - ang;
  return vec3(sin(latC) * cos(lonC), cos(latC), sin(latC) * sin(lonC));
}

vec3 lightPos(int k) {
  return k == 0 ? vec3(-1.5, 0.75, 1.3) : k == 1 ? vec3(1.5, 0.75, 1.3) : vec3(0.1, -0.5, 1.9);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float N = floor(clamp(facets, 8.0, 40.0) + 0.5);
  float nl = floor(clamp(spots, 1.0, 3.0) + 0.5);
  float dk = clamp(dots, 0.0, 2.0);
  float ang = spinClock * TAU / 16.0;

  // how hard each lamp burns: its own band, never quite off
  vec3 lamp = vec3(0.45 + 1.1 * max(uBassHit, 0.5 * uBass), 0.45 + 1.1 * uMid, 0.45 + 1.1 * uHigh);
  vec3 lc[3];
  lc[0] = uColor1; lc[1] = uColor2; lc[2] = uColor3;

  vec3 ro = vec3(0.0, 0.0, 2.3);
  vec3 rd = normalize(vec3(uv, -1.55));

  // ---- the room: back wall, floor, ceiling, side walls ----
  float tw = (-1.3 - ro.z) / rd.z;
  float tf = rd.y < 0.0 ? (-0.62 - ro.y) / rd.y : 1e9;
  float tc = rd.y > 0.0 ? (0.95 - ro.y) / rd.y : 1e9;
  float ts = abs(rd.x) > 1e-5 ? (2.1 * sign(rd.x) - ro.x) / rd.x : 1e9;
  float t = min(min(tw, tf), min(tc, ts));
  vec3 W = ro + rd * t;
  vec3 wn = t == tw ? vec3(0.0, 0.0, 1.0) : t == tf ? vec3(0.0, 1.0, 0.0) : t == tc ? vec3(0.0, -1.0, 0.0) : vec3(-sign(rd.x), 0.0, 0.0);

  vec3 toW = W - BALL;
  float dist = length(toW);
  vec3 r = toW / dist;
  vec3 col = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    if (float(k) >= nl) break;
    vec3 din = normalize(BALL - lightPos(k));      // light travelling to the ball
    vec3 m = r - din;
    float ml = length(m);
    if (ml < 1e-3) continue;
    m /= ml;
    vec3 cell; vec2 f;
    mirror(m, N, ang, cell, f);
    float h = hash21(cell.xy + float(k) * 17.0);
    // the tile's footprint, with the grout as the gap between dots
    vec2 e = abs(f - 0.5);
    float foot = (1.0 - smoothstep(0.15, 0.21, e.x)) * (1.0 - smoothstep(0.15, 0.21, e.y));
    // not every mirror is true: some are dim, a few twinkle on the hats
    float tw_ = 0.45 + 0.55 * h + 1.5 * uHigh * step(0.86, fract(h * 7.0 + floor(uBeatClock * 4.0) * 0.37));
    float fall = 1.6 / (0.6 + dist * dist) * max(dot(wn, -r), 0.0);
    // ml * 0.5 = cosine of incidence: grazing mirrors throw little
    col += lc[k] * foot * tw_ * fall * (ml * 0.5) * (k == 0 ? lamp.x : k == 1 ? lamp.y : lamp.z);
  }
  col *= 1.5 * dk;
  // the room itself: barely there, so the walls have a shape between the dots
  float amb = 0.5 + 0.5 * dot(wn, normalize(vec3(0.2, 0.6, 0.7)));
  col += mix(uColor3, uColor1, 0.5 + 0.5 * r.x) * 0.014 * amb / (0.5 + dist);
  // edges of the room
  float cornerD = min(abs(W.y + 0.62), abs(W.y - 0.95)) + step(-1.29, W.z) * 10.0;
  col += vec3(0.02) * (1.0 - smoothstep(0.0, 0.012, cornerD));

  // ---- the ball ----
  vec3 oc = ro - BALL;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - RAD * RAD;
  float disc = b * b - c;
  // the rod it hangs from
  float rod = smoothstep(0.006, 0.003, abs(uv.x - BALL.x * 0.68)) * step(BALL.y * 0.68 + 0.19, uv.y);
  col = mix(col, vec3(0.05), rod);
  if (disc > 0.0) {
    float tb = -b - sqrt(disc);
    vec3 pos = ro + rd * tb;
    vec3 n = (pos - BALL) / RAD;
    vec3 cell; vec2 f;
    vec3 mn = mirror(n, N, ang, cell, f);
    float h = hash21(cell.xy);
    // every mirror is glued a little crooked
    mn = normalize(mn + 0.05 * (vec3(h, fract(h * 13.0), fract(h * 71.0)) - 0.5));
    vec3 rf = reflect(rd, mn);
    vec2 e = abs(f - 0.5);
    float grout = (1.0 - smoothstep(0.40, 0.47, e.x)) * (1.0 - smoothstep(0.40, 0.47, e.y));
    // what a mirror sees: a dark room with the palette in it
    vec3 env = 0.12 * mix(uColor3, uColor1, 0.5 + 0.5 * rf.x) + 0.16 * uColor2 * max(rf.y, 0.0)
             + 0.03 * vec3(max(-rf.y, 0.0));
    env *= 0.6 + 0.8 * h;
    vec3 sp = vec3(0.0);
    for (int k = 0; k < 3; k++) {
      if (float(k) >= nl) break;
      vec3 tl = normalize(lightPos(k) - BALL);
      float a = max(dot(rf, tl), 0.0);
      float lk = k == 0 ? lamp.x : k == 1 ? lamp.y : lamp.z;
      // the mirror that sends the lamp straight into the lens, and its neighbours
      sp += lc[k] * lk * (3.0 * pow(a, 90.0) + 0.5 * pow(a, 10.0));
      sp += vec3(1.0) * lk * 1.2 * pow(a, 400.0);
    }
    float rim = 1.0 - smoothstep(0.0, 0.5, dot(n, -rd));
    vec3 ballc = (env + sp) * grout * (1.0 - 0.6 * rim) + 0.006;
    float aa = smoothstep(0.0, 0.004, disc);
    col = mix(col, ballc, aa);
  } else {
    // halo: the haze around the ball takes a little of every lamp
    float d2 = max(-disc, 0.0);
    col += (uColor1 * lamp.x + uColor2 * lamp.y * step(1.5, nl) + uColor3 * lamp.z * step(2.5, nl)) * 0.0011 / (d2 + 0.012);
  }

  gl_FragColor = vec4(col, 1.0);
}
