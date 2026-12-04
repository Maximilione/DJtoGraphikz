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

uniform float moves;
uniform float movesClock;
uniform float tumble;
uniform float tumbleClock;
uniform float burst;
uniform float stickers;

// Cubo magico: a 3x3x3 twisty cube that solves nothing. Every move (one a beat
// at moves = 1) a slice chosen by the beat turns a quarter and locks; the bass
// pushes the 27 pieces apart and the faces that were hidden inside show hot.
// Raymarched inside a bounding sphere, 56 steps at most, two rounded boxes per
// step: the still pieces as a clamped lattice that skips the turning slice,
// and the turning slice as its own lattice in a rotated frame. Both are exact
// distances, so the march never overshoots the turning corners.
// The stickers take their colour from where the face points in the cube's own
// frame (colour 1, 2, 3 on the three axes), not from the piece: a quarter turn
// lands every sticker on the colour it would have had anyway, so the move can
// reset at the end of the beat without a pop.

const float PI = 3.14159265;
const float HALF = 0.30;       // half side of a piece
const float ROUND = 0.045;

float hash11(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
float hash31(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }

mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

float sdBox(vec3 p) {
  vec3 q = abs(p) - (HALF - ROUND);
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - ROUND;
}

// the move in play
float gAxis, gLayer, gAng, gSp;
// set by map(): the piece under the point, in its own frame
vec3 gLocal, gId;
float gMoving;

// cube frame -> a frame where the turning axis is z, and back (cyclic, so no mirror)
vec3 toZ(vec3 p) { return gAxis < 0.5 ? p.yzx : gAxis < 1.5 ? p.zxy : p; }
vec3 fromZ(vec3 p) { return gAxis < 0.5 ? p.zxy : gAxis < 1.5 ? p.yzx : p; }

float map(vec3 p) {
  vec3 q = toZ(p);
  // still pieces: the nearest slice that is not the turning one
  vec3 id = clamp(floor(q / gSp + 0.5), -1.0, 1.0);
  if (abs(id.z - gLayer) < 0.5) {
    float alt = gLayer + (q.z > gLayer * gSp ? 1.0 : -1.0);
    id.z = abs(alt) > 1.5 ? 2.0 * gLayer - alt : alt;
  }
  vec3 l1 = q - id * gSp;
  float d1 = sdBox(l1);
  // turning slice
  vec3 qr = vec3(rot2(gAng) * q.xy, q.z);
  vec3 id2 = vec3(clamp(floor(qr.xy / gSp + 0.5), -1.0, 1.0), gLayer);
  vec3 l2 = qr - id2 * gSp;
  float d2 = sdBox(l2);
  if (d2 < d1) { gLocal = l2; gId = id2; gMoving = 1.0; return d2; }
  gLocal = l1; gId = id; gMoving = 0.0;
  return d1;
}

vec3 normalAt(vec3 p) {
  const vec2 e = vec2(0.0015, -0.0015);
  return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;

  // ---- the move: axis, slice and direction from the move number ----
  float mv = floor(movesClock);
  float f = fract(movesClock);
  float hm = mod(mv, 4096.0);
  gAxis = floor(hash11(hm) * 3.0);
  // never the same slice twice running: a different hash, and the axis usually changes
  gLayer = floor(hash11(hm + 31.7) * 3.0) - 1.0;
  float dir = hash11(hm + 77.1) < 0.5 ? -1.0 : 1.0;
  // a snap with a little overshoot, done by the middle of the beat
  float e = clamp(f / 0.55, 0.0, 1.0);
  float ease = 1.0 - pow(1.0 - e, 3.0) * (1.0 - 2.2 * e);
  gAng = dir * 0.5 * PI * ease;

  // ---- the pieces fly apart with the bass ----
  float push = clamp(burst, 0.0, 1.5) * (0.55 * uBass + 0.45 * uBassHit);
  gSp = 0.64 * (1.0 + 0.30 * push);

  // ---- camera fixed, the cube tumbles ----
  vec3 ro = vec3(0.0, 0.0, 5.9);
  vec3 rd = normalize(vec3(uv, -1.55));
  float ya = tumbleClock * 0.2;
  float xa = 0.62 + 0.25 * sin(tumbleClock * 0.13);
  mat2 ry = rot2(ya), rx = rot2(xa);
  // world -> cube
  ro.yz = rx * ro.yz; rd.yz = rx * rd.yz;
  ro.xz = ry * ro.xz; rd.xz = ry * rd.xz;

  vec3 glowC = mix(mix(uColor1, uColor2, 0.5 + 0.5 * sin(uBeatClock * 0.39)), uColor3, 0.5 + 0.5 * sin(uBeatClock * 0.17 + 2.0));
  // the room: black, with a breath of colour behind the cube
  vec3 col = glowC * 0.05 * (0.4 + uBass) * exp(-5.0 * dot(uv, uv));

  // bounding sphere
  float R = (gSp + HALF) * 1.7321 + 0.02;
  float b = dot(ro, rd);
  float c = dot(ro, ro) - R * R;
  float disc = b * b - c;
  if (disc > 0.0) {
    float sq = sqrt(disc);
    float t = -b - sq, t1 = -b + sq;
    float minD = 1e9;
    float hit = 0.0;
    for (int i = 0; i < 56; i++) {
      float d = map(ro + rd * t);
      minD = min(minD, d);
      if (d < 0.0015) { hit = 1.0; break; }
      t += d;
      if (t > t1) break;
    }
    if (hit > 0.5) {
      vec3 p = ro + rd * t;
      vec3 n = normalAt(p);
      map(p);
      vec3 l = gLocal / HALF, id = gId;
      float moving = gMoving;
      // which face of the piece, and where on it
      vec3 al = abs(l);
      vec3 fa = step(al.yzx, al.xyz) * step(al.zxy, al.xyz);
      vec2 fuv = fa.x > 0.5 ? l.yz : fa.y > 0.5 ? l.zx : l.xy;
      float fside = dot(fa, sign(l));
      // outside face of the cube, or a face that looks at a neighbour
      float outer = step(0.5, dot(fa, id) * fside);
      float m = max(abs(fuv.x), abs(fuv.y));
      float flat_ = step(0.93, dot(fa, al));

      // colour from where the face points in the cube frame
      vec3 w = pow(abs(n), vec3(6.0));
      w /= w.x + w.y + w.z;
      vec3 sc = uColor1 * w.x + uColor2 * w.y + uColor3 * w.z;
      // the back of each axis is the same colour, paler
      float back = step(dot(n, w), 0.0);
      sc = mix(sc, mix(sc, vec3(1.0), 0.18) * 0.7, back);

      // light in world space: a key from the upper left, the cube frame turns under it
      vec3 nw = n, vw = -rd;
      nw.xz = nw.xz * ry; vw.xz = vw.xz * ry;
      nw.yz = nw.yz * rx; vw.yz = vw.yz * rx;
      vec3 key = normalize(vec3(-0.5, 0.7, 0.6));
      float dif = max(dot(nw, key), 0.0);
      float spec = pow(max(dot(nw, normalize(key + vw)), 0.0), 48.0);
      float fres = pow(1.0 - max(dot(nw, vw), 0.0), 3.0);

      // black plastic
      vec3 surf = vec3(0.012) + vec3(0.30) * spec + glowC * 0.10 * fres;

      // sticker: its own light, some flash on the beat, the turning slice burns
      float st = (1.0 - smoothstep(0.74, 0.80, m)) * flat_;
      float beatF = exp(-4.0 * fract(uBeatClock));
      float pick = step(0.62, hash31(fromZ(id) * 1.7 + fa * 3.1 + fside + mod(floor(uBeatClock), 64.0)));
      float glow = clamp(stickers, 0.0, 2.0) * (0.42 + 0.25 * dif + 0.9 * pick * beatF * (0.4 + uEnergy)
                 + 0.55 * moving * (1.0 - ease) + 0.25 * uHigh * pick);
      vec3 stc = sc * glow + vec3(0.25) * spec;
      // faces that look inward: the hot core, seen only when the pieces part
      vec3 inner = glowC * (0.06 + 1.1 * push) * (1.0 - 0.75 * m * m);
      surf = mix(surf, mix(inner, stc, outer), mix(flat_ * (1.0 - smoothstep(0.86, 0.92, m)), st, outer));
      col = surf;
    } else {
      // a near miss: the light that leaks out of the seams on the kick
      col += glowC * (0.06 + 0.5 * push) * exp(-9.0 * minD) * smoothstep(0.0, 0.5 * R * R, disc);
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
