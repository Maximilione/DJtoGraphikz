precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uBassTime;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;

varying vec2 vUv;

uniform float cells;
uniform float shell;
uniform float travel;
uniform float travelClock;

// Raymarched gyroid: the minimal surface sin(x)cos(y)+sin(y)cos(z)+sin(z)cos(x).
// Shelled to a thin wall it becomes an endless woven lattice the camera flies
// through — different from the box lattice in `raymarch`, which is straight lines.

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

const float TAU = 6.2831853;

// The camera marches in local z (it starts at 0) and its advance lives in these
// phases: added to p.z it eats the float bits the normals need after hours.
float gPh;   // of the gyroid, along z
vec2 gPa;    // of the two sines of the path

vec2 path(float z) { return vec2(sin(z * 0.21 + gPa.x) * 0.7, cos(z * 0.17 + gPa.y) * 0.7); }

float map(vec3 p, float k, float th) {
  vec3 q = p * k;
  q.z += gPh;
  float g = dot(sin(q), cos(q.yzx));
  // the bare function is not a distance; scaling by 1/k keeps the march stable
  float shell = (abs(g) - th) / (k * 1.7);
  // Carve a tube along the camera path. The gyroid fills all of space, so a
  // free-flying camera spends most of its time INSIDE the wall and the frame
  // washes out to one flat colour — the same trap the lattice effect had.
  float tube = 0.5 - length(p.xy - path(p.z));
  return max(shell, tube);
}

void main() {
  vec2 uvp = gl_FragCoord.xy / uResolution;
  vec2 uv = (uvp - 0.5) * vec2(uResolution.x / uResolution.y, 1.0) * 2.0;

  float k = 1.0 + cells * 1.6;
  // The gyroid function spans about ±1.5. The carved tube keeps the camera
  // out of the solid, so the wall can get properly thick: with the old 0.30
  // the slider did nothing visible (walls 0.01–0.13 in cells of 1.4).
  float th = 0.04 + shell * 0.55 + uBass * 0.12;

  float z = uTime * 0.35 + travelClock * 0.9 + uBassTime * 0.6;
  // 4.52 = k at the default cells: with the live k, moving the slider ran the
  // lattice through the whole uptime
  gPh = mod(z * 4.52, TAU);
  gPa = mod(z * vec2(0.21, 0.17), TAU);
  vec3 ro = vec3(path(0.0), 0.0);
  vec3 rd = normalize(vec3(uv, 1.5));
  rd.xy *= rot(sin(uTime * 0.13) * 0.5);

  float t = 0.0, d = 0.0, glow = 0.0;
  for (int i = 0; i < 72; i++) {
    vec3 p = ro + rd * t;
    d = map(p, k, th);
    glow += 0.006 / (0.12 + abs(d));
    // pixel-cone eps: far/grazing rays stop earlier (fog hides far precision)
    if (d < 0.002 + 0.0012 * t || t > 14.0) break;
    t += max(d * 0.85, 0.003);
  }

  vec3 c = vec3(0.0);
  if (t <= 14.0) {
    vec3 p = ro + rd * t;
    // tetrahedron normal: 4 map taps instead of 6
    const vec2 kk = vec2(1.0, -1.0);
    const float h = 0.004;
    vec3 nrm = normalize(kk.xyy * map(p + kk.xyy * h, k, th) + kk.yyx * map(p + kk.yyx * h, k, th) +
                         kk.yxy * map(p + kk.yxy * h, k, th) + kk.xxx * map(p + kk.xxx * h, k, th));
    vec3 l = normalize(vec3(0.5, 0.8, -0.4));
    float dif = max(0.0, dot(nrm, l));
    float fres = pow(1.0 - max(0.0, dot(nrm, -rd)), 3.0);
    float fog = exp(-t * 0.22);
    // one-tap AO: crevices of the weave darken, the lattice gets depth
    float ao = clamp(map(p + nrm * 0.18, k, th) / 0.18, 0.0, 1.0);
    c = mix(uColor1, uColor2, dif) * (0.07 + 0.9 * dif) * (0.35 + 0.65 * ao) * fog;
    c += uColor3 * fres * (0.5 + 1.2 * uHigh) * fog;
    // wet metallic glints on the highs
    float sp = pow(max(dot(reflect(rd, nrm), l), 0.0), 24.0);
    c += mix(uColor3, vec3(1.0), 0.5) * sp * (0.4 + 1.0 * uHigh) * fog;
    // light bands travelling down the tunnel, locked to depth, fired by the beat
    float band = exp(-abs(fract(p.z * 0.12 + fract(z * 0.12) - uBassTime * 0.35) - 0.5) * 14.0);
    c += uColor3 * band * (0.10 + 0.9 * uBeat) * fog;
  }
  c += mix(uColor2, uColor3, 0.5) * glow * (0.04 + 0.08 * uEnergy + 0.10 * uBeat);
  // soft rolloff: glow stacked on fresnel keeps its hue instead of clipping white
  c = 1.0 - exp(-c * 1.25);

  gl_FragColor = vec4(c, 1.0);
}
