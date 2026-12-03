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

uniform float folds;
uniform float glow;
uniform float drift;
uniform float driftClock;

// Space Ghost: a glowing nebula made of a folded fractal (the "kali" fold,
// p -> |p| / p.p - c, then a complex square on two axes), accumulated along
// a short ray with a soft exponential glow so it reads as gas, not as a
// surface. Written from the maths, not from the CC BY-NC-SA versions around
// (this app is neither non-commercial nor share-alike). The palette is ours:
// colour 1 on the dense filaments, colour 2 on the haze, colour 3 on the far
// glow. Bass thickens the gas, the kick lights it.

mat3 orbit(float a, float b) {
  float ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
  return mat3(ca, 0.0, -sa, 0.0, 1.0, 0.0, sa, 0.0, ca) * mat3(1.0, 0.0, 0.0, 0.0, cb, -sb, 0.0, sb, cb);
}

float field(vec3 p, int n, float k) {
  vec3 c = p;
  float res = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= n) break;
    p = abs(p) / max(dot(p, p), 1e-8) - 0.68;   // a point on the origin gave inf/NaN
    p.yz = vec2(p.y * p.y - p.z * p.z, 2.0 * p.y * p.z);
    res += exp(-k * abs(dot(p, c)));
  }
  return res * 0.5;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec2 p = vec2((uv.x - 0.5) * uResolution.x / uResolution.y, uv.y - 0.5);

  // slow orbit; angles are periodic, so half an hour in is as good as minute one.
  // driftClock = beats * drift, integrated. 0.0340625 = 0.02 + 0.03 * 60 / 128:
  // the part that ran on uTime now runs on the beat, same speed at 128 BPM
  float a = mod(driftClock * 0.0340625, 6.2831853);
  float b = 0.35 + 0.25 * sin(mod(driftClock * 0.013, 6.2831853));
  // the kick pushes the camera into the gas
  vec3 ro = orbit(a, b) * vec3(0.0, 0.0, 3.2 * (1.0 - 0.1 * uBassHit));
  vec3 fw = normalize(-ro);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  vec3 rd = normalize(p.x * rt + p.y * up + fw * 1.3);

  int n = int(clamp(floor(folds), 2.0, 6.0));
  // tighter glow with the parameter, looser on the bass: the gas thickens
  float k = (80.0 - glow) * (1.0 - 0.25 * uBass);
  // jittered start: the 14 shells dissolve into fine grain instead of contour layers
  float t = 1.6 + 0.14 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float c = 0.0;
  // the layer is linear in the three palette colours: accumulate their three
  // scalar weights (layer*0.3 folded in) and apply the colours once
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 14; i++) {
    t += exp(-c * 2.0) * (0.14 + 0.06 * uBass);
    c = field(ro + rd * t, n, k);
    float cc = c * c;
    acc = vec3(cc * 0.78, cc * c * 0.48, c * 0.135) + acc * 0.95;
  }
  vec3 col = uColor1 * acc.x + uColor2 * acc.y + uColor3 * acc.z;
  // log compresses the hot cores into glow instead of white; the floor keeps
  // a dim nebula in a silent room
  // 1/(1+k r^2): the linear falloff went negative on wide frames (LED strip, ultrawide)
  float vig = 1.0 / (1.0 + 0.9 * dot(p, p));
  col = log(col * (1.0 + 1.4 * uBassHit + 0.5 * uBeat) + 1.0) * 0.75 * vig;
  col += mix(uColor3, uColor2, 0.4) * (0.018 + 0.05 * exp(-dot(p, p) * 3.0)) * (0.7 + 0.6 * uEnergy);
  gl_FragColor = vec4(col, 1.0);
}
