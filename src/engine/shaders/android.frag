precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uBassHit;
uniform float uBassTime;
uniform float uBeatClock;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;

varying vec2 vUv;

uniform float dissolve;
uniform float panels;
uniform float glow;

// Android: a chrome humanoid bust (head, jaw, neck, shoulders, tapered torso,
// all procedural SDF, no assets) that the kick eats away. A noise threshold
// carves the body; each kick raises it and the figure reforms between hits.
// The metal reflects a studio built from the palette, a pattern of staggered
// panels with glowing seams covers the body, a visor slit burns across the
// eyes. Where the body is eaten, the cut edge glows and sparks drift upward
// (a screen-space particle layer, always present at low density). Raymarched
// once, 60 steps, inside a bounding sphere so the empty frame is free.

const float TAU = 6.2831853;

float gKick;
float gLvl;
float gEro;   // erosion noise at the last map() point: the hit reuses it for the rim
vec3 gRotC;   // rotation (cos, sin) of the figure, shared by ray and reflections

float h31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = h31(i), b = h31(i + vec3(1, 0, 0)), c = h31(i + vec3(0, 1, 0)), d = h31(i + vec3(1, 1, 0));
  float e = h31(i + vec3(0, 0, 1)), g = h31(i + vec3(1, 0, 1)), h = h31(i + vec3(0, 1, 1)), k = h31(i + vec3(1, 1, 1));
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z);
}

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float sdEllipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-4);
}

float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

// smooth max (carve): subtracts b from a with a rounded rim
float smax(float a, float b, float k) { return -smin(-a, -b, k); }

// the intact figure, +z is the face. y runs from the crown (0.95) to the cut (-1).
// Only ellipsoids, blended with wide smooth-mins; x is mirrored so every pair
// of parts costs one evaluation. Head and body groups are skipped when far.
float body(vec3 p) {
  vec3 m = vec3(abs(p.x), p.y, p.z);
  float neck = sdEllipsoid(p - vec3(0.0, 0.17, -0.025), vec3(0.105, 0.24, 0.105));
  float d = neck;
  if (p.y > -0.02) {
    float head = sdEllipsoid(p - vec3(0.0, 0.64, -0.01), vec3(0.235, 0.31, 0.27));
    float jaw = sdEllipsoid(p - vec3(0.0, 0.44, 0.06), vec3(0.165, 0.18, 0.2));
    float h = smin(head, jaw, 0.14);
    if (h > 0.2) {
      // far from the head: the details cannot protrude more than 0.08, keep the bound conservative
      d = smin(d, h - 0.08, 0.12);
    } else {
      h = smin(h, sdEllipsoid(p - vec3(0.0, 0.33, 0.15), vec3(0.075, 0.07, 0.08)), 0.07);   // chin
      h = smin(h, sdEllipsoid(m - vec3(0.105, 0.55, 0.15), vec3(0.09, 0.065, 0.085)), 0.08); // cheekbones
      h = smin(h, sdEllipsoid(p - vec3(0.0, 0.54, 0.255), vec3(0.03, 0.065, 0.05)), 0.05);   // nose
      h = smax(h, -sdEllipsoid(m - vec3(0.095, 0.62, 0.245), vec3(0.075, 0.04, 0.06)), 0.035); // eye sockets
      h = smax(h, -sdEllipsoid(m - vec3(0.1, 0.5, 0.2), vec3(0.06, 0.03, 0.05)), 0.04);        // under-eye hollows
      d = smin(d, h, 0.12);
    }
  }
  if (p.y < 0.3) {
    // trapezius slopes from the neck to the rounded shoulders
    float lo = sdEllipsoid(m - vec3(0.24, -0.02, -0.045), vec3(0.2, 0.09, 0.11));
    lo = smin(lo, sdEllipsoid(m - vec3(0.46, -0.15, -0.02), vec3(0.17, 0.15, 0.15)), 0.14);
    // torso tapering to the waist
    vec3 q = p - vec3(0.0, -0.52, 0.0);
    q.x *= 1.0 + 0.5 * (q.y + 0.4);
    float torso = sdEllipsoid(q, vec3(0.34, 0.5, 0.2)) * 0.85;
    lo = smin(lo, torso, 0.18);
    if (lo < 0.2) {
      // clavicles and soft pectorals only near the skin
      lo = smin(lo, sdCapsule(m, vec3(0.04, -0.09, 0.1), vec3(0.34, -0.08, 0.06), 0.03), 0.05);
      lo = smin(lo, sdEllipsoid(m - vec3(0.14, -0.29, 0.1), vec3(0.16, 0.12, 0.1)), 0.1);
    } else {
      lo -= 0.05;
    }
    d = smin(d, lo, 0.16);
  }
  return d;
}

float erosion(vec3 p) { return vnoise(p * 4.0); }

float map(vec3 p) {
  float d = body(p);
  // far from the skin the carve cannot matter: skip the noise
  if (d > 0.12) return d;
  float e = erosion(p);
  gEro = e;
  return max(d, (gLvl - e) * 0.3);
}

vec3 normalAt(vec3 p) {
  vec2 k = vec2(1.0, -1.0);
  const float e = 0.0015;
  return normalize(k.xyy * map(p + k.xyy * e) + k.yyx * map(p + k.yyx * e) +
                   k.yxy * map(p + k.yxy * e) + k.xxx * map(p + k.xxx * e));
}

vec3 rotY(vec3 v, float c, float s) { return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z); }

// cathedral-cold studio from the palette: dark room, soft boxes, a key and a rim
vec3 studio(vec3 r) {
  float h = r.y * 0.5 + 0.5;
  vec3 c = mix(uColor2 * 0.22, uColor1 * 0.5, h);
  float bands = smoothstep(0.78, 0.95, sin(r.y * 6.0 + uTime * 0.3 + r.x * 2.0));
  float ribs = smoothstep(0.84, 0.97, sin(atan(r.z, r.x) * 4.0 - uTime * 0.25));
  c += uColor3 * (bands + 0.7 * ribs) * 1.4;
  c += mix(uColor3, vec3(1.0), 0.5) * pow(max(dot(r, normalize(vec3(0.5, 0.8, 0.5))), 0.0), 14.0) * (2.2 + 1.5 * gKick);
  c += uColor1 * pow(max(dot(r, normalize(vec3(-0.8, 0.2, -0.5))), 0.0), 6.0) * 1.4;
  return c * (0.3 + 0.7 * smoothstep(-0.8, 0.3, r.y));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  gKick = clamp(uBassHit, 0.0, 1.0);
  float lvlKick = clamp(max(uBeat, uBassHit), 0.0, 1.0);
  gLvl = min(dissolve * 0.7 + 0.4 * lvlKick, 0.85);

  float ang = 0.55 * sin(uTime * 0.23 + uBassTime * 0.15);
  gRotC = vec3(cos(ang), sin(ang), 0.0);

  vec3 ro = vec3(0.0, 0.0, 3.4);
  vec3 rd = normalize(vec3(uv, -1.5));

  vec3 col;

  // bounding sphere: radius 1.25 around (0,-0.02,0)
  vec3 oc = ro - vec3(0.0, -0.02, 0.0);
  float bq = dot(oc, rd);
  float disc = bq * bq - (dot(oc, oc) - 1.56);
  bool hit = false;
  float t = 0.0;
  vec3 pO = vec3(0.0);
  if (disc > 0.0) {
    float sq = sqrt(disc);
    float ts = -bq - sq;
    float tEnd = -bq + sq;   // where the ray leaves the sphere: grazing rays stop early
    t = max(ts, 0.0);
    // the figure is turned instead of the camera: ray in object space
    vec3 roO = rotY(ro, gRotC.x, -gRotC.y);
    vec3 rdO = rotY(rd, gRotC.x, -gRotC.y);
    t += hash21(gl_FragCoord.xy) * 0.01;
    for (int i = 0; i < 60; i++) {
      float d = map(roO + rdO * t);
      if (d < 0.002 + 0.0008 * (t - ts)) { hit = true; break; }
      t += d;
      if (t > tEnd) break;
    }
    if (hit) {
      pO = roO + rdO * t;
      // the last map() of the march ran at pO inside the carve band (d < 0.002
      // implies body < 0.12), so its erosion is the hit's: keep it before the
      // normal taps overwrite it
      float eroHit = gEro;
      vec3 nO = normalAt(pO);
      // 1-tap occlusion: sockets, under-jaw and neck go dark, the bust reads as volume
      float ao = clamp(0.4 + 0.6 * map(pO + nO * 0.12) / 0.12, 0.0, 1.0);
      vec3 n = rotY(nO, gRotC.x, gRotC.y);      // back to world, for the reflections
      vec3 r = reflect(rd, n);
      float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);

      // panels: thin curved plates that wrap the surface (angle round the
      // vertical axis, rows that bend with the form), fine seams, sparse on the face
      vec2 g = vec2(atan(pO.x, pO.z) * 0.5, pO.y + 0.05 * sin(pO.x * 7.0 + pO.y * 3.0)) * panels * 3.2;
      float row = floor(g.y);
      g.x += 0.5 * mod(row, 2.0);
      vec2 cell = fract(g);
      vec2 cid = vec2(floor(g.x), row);
      float edgeD = min(min(cell.x, 1.0 - cell.x) * 0.6, min(cell.y, 1.0 - cell.y));
      float seam = (1.0 - smoothstep(0.008, 0.035, edgeD)) * mix(1.0, 0.3, smoothstep(0.25, 0.4, pO.y));
      float ph = hash21(cid);
      // each plate is a slightly different mirror: the studio is blurred on some
      vec3 metal = studio(r);
      if (ph >= 0.6) {   // the blurred plates only (coherent per plate)
        vec3 rough = studio(normalize(r + (vec3(ph, hash21(cid + 3.0), hash21(cid + 7.0)) - 0.5) * 0.9));
        metal = mix(metal, rough, 0.2);
      }
      vec3 surf = metal * (0.32 + 1.15 * fres) * mix(1.0, 0.45, seam) * ao;
      surf += uColor2 * 0.06;   // ambient: never a black body

      // fine luminous veins running under the skin; the slow pulse noise only
      // where the vein mask is not already zero (most of the skin)
      float vein = 1.0 - smoothstep(0.0, 0.02, abs(vnoise(pO * 6.0 + vec3(0.0, uTime * 0.1, 0.0)) - 0.5));
      if (vein > 0.0) vein *= 0.3 + 0.7 * smoothstep(0.55, 0.8, vnoise(pO * 2.0 - uBassTime * 0.3));
      surf += uColor3 * vein * (0.3 + 0.6 * gKick + 0.4 * uMid) * glow;

      // seams carry light, a wave climbs the body with the bass
      float wave = pow(0.5 + 0.5 * sin(pO.y * 4.0 - uBassTime * 2.5 + ph * 2.0), 6.0);
      surf += uColor1 * seam * (0.2 + 1.2 * wave + 0.6 * gKick + 0.4 * uMid) * glow;

      // visor: a dark glass band across the eyes with a slit of light
      float front = smoothstep(0.05, 0.4, pO.z);
      float band = (1.0 - smoothstep(0.06, 0.09, abs(pO.y - 0.62 - 0.03 * pO.x * pO.x * 6.0))) * front
                 * (1.0 - smoothstep(0.2, 0.25, abs(pO.x)));
      float slit = (1.0 - smoothstep(0.008, 0.02, abs(pO.y - 0.62 - 0.03 * pO.x * pO.x * 6.0))) * front
                 * (1.0 - smoothstep(0.14, 0.22, abs(pO.x)));
      surf = mix(surf, surf * 0.12 + uColor2 * 0.05, band);
      surf += mix(uColor3, vec3(1.0), 0.5) * slit * (0.9 + 1.2 * uHigh + 1.0 * gKick) * (0.6 + glow);

      // the eroded edge burns
      // the whole carved cavity sits on the erosion isosurface (eroHit == gLvl):
      // fade with the depth under the intact skin so only the lip of the cut
      // burns and the hollow stays dark, instead of a flat white patch
      float rim = (1.0 - smoothstep(0.0, 0.08, eroHit - gLvl)) * exp(min(body(pO), 0.0) * 70.0);
      surf += mix(uColor3, vec3(1.0), 0.3) * rim * (1.4 + 1.5 * uBass) * (1.0 + 0.8 * gKick) * (0.4 + 0.6 * glow);

      col = surf;
    }
  }

  if (!hit) {
    // night behind the figure: dark cold gradient, a halo that breathes with the bass
    vec2 bd = uv - vec2(0.0, 0.1);
    col = uColor2 * (0.015 + 0.035 * (1.0 - uv.y))
        + uColor1 * exp(-dot(bd, bd) * 7.0) * (0.12 + 0.2 * uBass + 0.25 * gKick)
        + uColor3 * exp(-abs(uv.x) * 14.0) * 0.05 * (0.5 + uMid);
  }

  // sparks: three layers of grains rising from the eroded body. A few are
  // always alive; the level of the erosion and the kick bring the rest
  float dens = 0.07 + 0.55 * gLvl + 0.5 * lvlKick;
  float halo = exp(-dot(uv * vec2(1.0, 0.8) - vec2(0.0, 0.05), uv * vec2(1.0, 0.8) - vec2(0.0, 0.05)) * 1.6);
  vec3 sp = vec3(0.0);
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float sc = 22.0 + 16.0 * fl;
    vec2 q = uv * sc;
    // uBassTime is the bass already integrated: a level times uTime would jump
    q.y -= (uTime + 0.6 * uBassTime) * (0.9 + 0.7 * fl);
    q.x += sin(uTime * 0.5 + fl * 2.0 + q.y * 0.3) * 0.6;
    vec2 id = floor(q);
    id.y = mod(id.y, 4096.0);   // sin() hash: 0 for huge arguments, every grain lit in a grid
    float h = hash21(id + fl * 17.0);
    // only the live grains (step(h, dens*halo)) pay for their offset, size and twinkle
    if (h <= dens * halo) {
      vec2 f = fract(q) - 0.5;
      vec2 off = (vec2(hash21(id + 1.7), hash21(id + 4.1)) - 0.5) * 0.6;
      float dd = length(f - off);
      float size = 0.07 + 0.08 * hash21(id + 9.3);
      if (dd < size) {
        float tw = 0.6 + 0.4 * sin(uTime * 6.0 + h * 40.0);
        sp += mix(uColor1, uColor3, hash21(id + 2.2)) * (1.0 - smoothstep(0.0, size, dd)) * tw;
      }
    }
  }
  col += sp * (1.0 + 0.8 * uHigh) * (0.6 + 0.5 * glow);

  col = col / (1.0 + 0.5 * col);
  col *= clamp(1.25 - dot(uv, uv) * 0.9, 0.4, 1.0);
  gl_FragColor = vec4(col, 1.0);
}
