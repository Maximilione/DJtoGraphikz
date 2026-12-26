precision highp float;

uniform float uTime;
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

uniform float shape;   // 0 mixed, 1 triangle, 2 octagon, 3 diamond, 4 barred circle
uniform float border;  // border thickness
uniform float beats;   // beats per sign, 1 to 4
uniform float tilt;    // lean of each sign and swing on its pole
uniform float echo;    // contour lines around the sign

// Cartelli: one giant warning sign, and inside its pictogram the next one.
// On every beat the sign jumps a little closer; on the last beat the black of
// the pictogram opens until it is the black of the room, and the sign that was
// waiting inside lands at full size exactly on the one. The zoom is
// log-periodic: three nested signs at most, drawn from the largest down, each
// with shape, pictogram and livery dealt by its index. Even and odd signs pick
// from different sets, a pictogram comes back after six signs on another shape,
// and the whole deck takes 24 signs to repeat.
// Kick: strobe, border, wave in the contours. Mids: the sign swings on its pole,
// the contours buckle, the reflection opens. Highs: lamps chase around the
// border and the prisms of the film sparkle.
// The inside of every pictogram is black: that is what makes the loop seamless.

const float TAU = 6.2831853;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const float CYCLE = 1536.0;   // a multiple of 24: the deck survives the wrap
const float LAND = 3.2;       // full size of a sign against the picto scale it came from
const float WAIT = 0.68;      // a waiting sign is smaller than that, to fit the core of the pictogram

float hash11(float n) { return fract(sin(n * 91.345 + 17.13) * 43758.5453); }
float aa(float d, float px) { return clamp(0.5 - d / px, 0.0, 1.0); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

float seg(vec2 p, vec2 a, vec2 b) {
  vec2 e = b - a;
  return length(p - a - e * clamp(dot(p - a, e) / dot(e, e), 0.0, 1.0));
}
float box(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}
// distance to the line a->b, positive on its right
float side(vec2 p, vec2 a, vec2 b) { vec2 e = normalize(b - a); return dot(p - a, vec2(e.y, -e.x)); }

// what a shape needs: picto scale, height of the picto centre
vec2 fit(float sh) {
  return sh < 1.5 ? vec2(0.55, -0.25) : sh < 2.5 ? vec2(0.76, 0.0) : sh < 3.5 ? vec2(0.60, 0.0) : vec2(0.70, 0.0);
}

// how far a pictogram reaches towards the edges of a shape, in picto units
float reach(float sh, float id) {
  vec3 a = sh < 1.5 ? vec3(1.04, 0.88, 0.87) : sh < 2.5 ? vec3(1.04, 0.97, 0.87) : sh < 3.5 ? vec3(1.01, 0.85, 0.83) : vec3(1.10, 0.98, 0.91);
  vec3 b = sh < 1.5 ? vec3(0.84, 0.98, 0.93) : sh < 2.5 ? vec3(0.92, 0.98, 0.93) : sh < 3.5 ? vec3(0.92, 0.97, 0.90) : vec3(0.95, 0.98, 0.93);
  vec3 v = id < 2.5 ? a : b;
  float j = mod(id, 3.0);
  return j < 0.5 ? v.x : j < 1.5 ? v.y : v.z;
}
// centre to straight edge
float apothem(float sh) { return sh < 1.5 ? 0.72 : sh < 2.5 ? 0.97 : sh < 3.5 ? 0.76 : 1.0; }

// Outline of a sign, about 1 in half height.
// m = how deep the row of border lamps runs
// x = distance, y = distance from the centre of the nearest lamp along the edge,
// z = pitch of the lamps, w = which lamp, 0..1 around the sign
// nrm = the way the nearest edge faces
vec4 outline(vec2 u, float sh, float m, out vec2 nrm) {
  nrm = u / max(length(u), 1e-4);
  if (sh > 3.5) {
    float k = (atan(u.x, u.y) / TAU + 0.5) * 28.0;
    float pitch = TAU * (1.0 - m) / 28.0;
    return vec4(length(u) - 1.0, (fract(k) - 0.5) * pitch, pitch, floor(k) / 28.0);
  }
  float n = 3.0, ap = apothem(sh), rr = 0.17, cnt = 9.0;
  if (sh < 1.5) u.y += 0.275;
  else if (sh < 2.5) { n = 8.0; rr = 0.08; cnt = 3.0; }
  else { n = 4.0; rr = 0.13; cnt = 6.0; }
  float w = TAU / n;
  float turn = sh > 1.5 && sh < 2.5 ? 0.5 * w : 0.0;
  float a = atan(u.x, u.y) + TAU + turn;
  float sec = floor(a / w);
  nrm = vec2(sin((sec + 0.5) * w - turn), cos((sec + 0.5) * w - turn));
  float th = a - (sec + 0.5) * w;
  float tw = tan(0.5 * w);
  vec2 q = length(u) * vec2(cos(th), sin(th));
  float x = q.x - (ap - rr);
  float y = abs(q.y) - (ap - rr) * tw;
  float d = (y > 0.0 ? length(vec2(x, y)) : x) - rr;
  // whole lamps on the straight of each side, square to it; the corners stay clear
  float pitch = 2.0 * (ap - max(m, rr) - 0.04) * tw / cnt;
  float k = clamp(floor(q.y / pitch + 0.5 * cnt), 0.0, cnt - 1.0);
  return vec4(d, q.y - (k + 0.5 - 0.5 * cnt) * pitch, pitch, (mod(sec, n) + (k + 0.5) / cnt) / n);
}

// Six pictograms in a -1..1 box. Each keeps a solid core at the origin, where
// the next sign waits. solid = the same silhouette with its inner cuts filled.
float picto(vec2 p, float id, float hit, out float solid) {
  solid = 1e3;
  if (id < 0.5) {              // lightning bolt: a blade and its point reflection
    vec2 a = vec2(0.30, 0.86), b = vec2(-0.60, -0.24), c = vec2(-0.08, -0.24);
    float d1 = max(side(p, a, b), max(side(p, b, c), side(p, c, a)));
    float d2 = max(side(-p, a, b), max(side(-p, b, c), side(-p, c, a)));
    // blunt the two points, or the drawn contour would stretch them into the border
    return max(min(d1, d2) - 0.045, abs(dot(p, vec2(0.487, 0.873))) - 1.09);
  }
  if (id < 1.5) {              // open hand
    float d = box(p + vec2(0.0, 0.10), vec2(0.27, 0.27)) - 0.14;
    float f = seg(p, vec2(-0.315, 0.1), vec2(-0.42, 0.66));
    f = min(f, seg(p, vec2(-0.105, 0.1), vec2(-0.14, 0.88)));
    f = min(f, seg(p, vec2(0.105, 0.1), vec2(0.14, 0.84)));
    f = min(f, seg(p, vec2(0.315, 0.1), vec2(0.41, 0.58)));
    d = min(d, f - 0.088);
    d = min(d, seg(p, vec2(0.28, -0.28), vec2(0.72, 0.08)) - 0.10);
    return min(d, box(p + vec2(0.0, 0.62), vec2(0.21, 0.20)) - 0.06);
  }
  if (id < 2.5) {              // skull: the next sign sits on the forehead
    float d = length(p * vec2(1.0, 1.05) - vec2(0.0, 0.14)) - 0.66;
    d = min(d, box(p + vec2(0.0, 0.34), vec2(0.40, 0.12)) - 0.14);
    d = min(d, box(p + vec2(0.0, 0.66), vec2(0.27, 0.14)) - 0.07);
    vec2 q = vec2(abs(p.x), p.y);
    solid = d;
    float cut = length((q - vec2(0.27, -0.33)) * vec2(1.0, 1.1)) - 0.145;
    cut = min(cut, seg(p, vec2(0.0, -0.46), vec2(0.0, -0.53)) - 0.045);
    cut = min(cut, box(vec2(abs(q.x - 0.12), p.y + 0.82), vec2(0.030, 0.13)));
    return max(d, 0.02 * hit - cut);   // the caller swells the black on the kick: the cuts keep their width
  }
  if (id < 3.5) {              // loudspeaker: the next sign is the cone
    float d = box(p - vec2(0.0, 0.09), vec2(0.46, 0.66)) - 0.07;
    float cut = abs(length(p) - 0.41) - 0.032;
    cut = min(cut, abs(length(p - vec2(0.0, 0.62)) - 0.10) - 0.032);
    return max(d, 0.02 * hit - cut);   // the caller swells the black on the kick: the cuts keep their width
  }
  if (id < 4.5) {              // shock wave: a core and broken rings, pushed by the kick
    float r = length(p);
    float d = r - 0.37;
    float rg = min(abs(r - 0.57 - 0.03 * hit) - 0.055, abs(r - 0.84 - 0.07 * hit) - 0.07);
    vec2 q = abs(p);
    return min(d, max(rg, 0.13 - abs(q.x - q.y) * 0.7071));
  }
  // eye: the next sign is the iris
  vec2 q = abs(p);
  float d = length(vec2(q.x, q.y + 0.56)) - 1.05;
  d = min(d, seg(q, vec2(0.0, 0.70), vec2(0.0, 0.88)) - 0.055);
  return min(d, seg(q, vec2(0.37, 0.61), vec2(0.45, 0.74)) - 0.055);
}

float shapeOf(float i) {
  float s = floor(clamp(shape, 0.0, 4.0) + 0.5);
  if (s > 0.5) return s;
  float h = mod(floor(i * 0.5), 2.0);
  return mod(i, 2.0) < 0.5 ? 1.0 + 3.0 * h : 3.0 - h;   // triangle, diamond, circle, octagon
}

// A leaning triangle is wider than the other shapes: on a narrow frame it lands
// smaller, or the wall would cut its corners.
float narrow(float sh, float halfW) { return sh < 1.5 ? min(1.0, halfW / 1.55) : 1.0; }

void main() {
  float unit = min(0.42 * uResolution.y, 0.40 * uResolution.x);
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / unit;
  float k = smoothstep(0.03, 0.3, uEnergy);
  float hit = clamp(uBassHit, 0.0, 1.0) * k;
  float n = floor(clamp(beats, 1.0, 4.0) + 0.5);
  float mid = clamp(uMid, 0.0, 1.0) * k;

  float card = mod(floor(uBeatClock / n), CYCLE);
  float pb = mod(uBeatClock, n);
  float beat = floor(pb);
  float f = pb - beat;

  // progress g, 0..1 from this sign to the next one, in log scale
  float sh0 = shapeOf(card);
  float lr = log(LAND / fit(sh0).x);
  float stp = 0.048 / lr;
  float spring = 1.0 - exp(-7.0 * f) * cos(15.0 * f);
  float g1 = beat < n - 1.5 ? stp * (beat + spring)
           : mix(stp * (n - 1.0), 1.0, mix(f * f, f * f * (3.0 - 2.0 * f), 0.80));
  // at rest the zoom never stops, but lingers on the full sign and hurries through the dark
  float g0 = pb / n;
  float g = mix(g0 - 0.125 * sin(TAU * g0), g1, k);

  float swing = clamp(tilt, 0.0, 1.0) * (0.035 * sin(uTime * 0.7) + 0.17 * mid * sin(uTime * 2.3));
  float flash = smoothstep(0.55, 0.95, hit);   // only a real kick fires the strobe
  float bw = min(0.15 * clamp(border, 0.4, 2.0) * mix(0.75, 1.25, uLineBoost) * mix(0.8, 1.0, k) * (1.0 + 0.32 * hit), 0.30);
  float hi = clamp(uHigh, 0.0, 1.0) * k;
  float lamp = mix(0.55, 0.74, k) + 0.14 * hit + 0.75 * flash;
  // retroreflective film: brightest where the headlight points
  vec2 hl = p - 0.35 * vec2(sin(uTime * 0.31), 0.6 + 0.4 * cos(uTime * 0.23));
  lamp *= 0.66 + 0.42 * exp(-0.55 * dot(hl, hl));
  // a wide reflection that crosses the film, pushed by the mids
  float sw = p.x * 0.80 + p.y * 0.60 - 2.1 * sin(uTime * 0.37) - 0.35 * mid;
  float sheen = (0.7 + 1.5 * mid) * (exp(-sw * sw * mix(9.0, 2.5, mid)) + 0.55 * exp(-(sw - 0.62) * (sw - 0.62) * 60.0));

  vec3 col = vec3(0.0);
  // the pictogram first grows as it is, and only melts into the room once it is past the walls
  float grow = 1.0 + 0.9 * smoothstep(0.06, 0.7, g);
  float melt = 1.7 * smoothstep(0.5, 1.0, g) * smoothstep(0.5, 1.0, g);
  float room = 1.0;          // where the black behind the current sign shows
  float halfW = 0.5 * uResolution.x / unit;
  float z0 = narrow(sh0, halfW);
  float s = z0 * exp(lr * g);
  float aspect = uResolution.x / uResolution.y;
  float fall = 1.1 * min(1.0, 4.84 / (aspect * aspect));   // on a very wide wall the contours reach the sides
  vec2 pos = vec2(0.0);

  for (int l = 0; l < 3; l++) {
    float i = mod(card + float(l), CYCLE);
    float sh = shapeOf(i);
    vec2 ft = fit(sh);
    float deal = floor(i * 0.5);
    float pic = mod(deal, 3.0) + 3.0 * mod(i, 2.0);
    mat2 R = rot(swing + clamp(tilt, 0.0, 1.0) * 0.34 * (hash11(i + 23.0) - 0.5));
    vec2 q = R * vec2(0.0, ft.y);
    // the camera slides from the centre of the sign to the centre of its pictogram
    if (l == 0) pos = q * (z0 * (1.0 - g) - s);
    vec2 u = (p - pos) / s * R;
    u *= vec2(1.0 - 0.022 * hit, 1.0 + 0.035 * hit);
    float px = 1.0 / (unit * s);
    vec2 next = pos + s * q;

    vec2 nrm;
    // a triangle has the least room: its border stops growing earlier
    float bd = sh < 1.5 ? min(bw, 0.21) : bw;
    float row = 0.035 + 0.5 * bd;
    vec4 o = outline(u, sh, row, nrm);
    float d = o.x;
    float cov = aa(d, px);
    vec3 hue = mod(i, 2.0) < 0.5 ? uColor1 : mod(i, 4.0) < 1.5 ? uColor2 : uColor3;
    // several palettes keep a near black colour: lift it, or its sign would be lost in the room
    hue = max(hue, 0.004);
    hue *= max(1.0, 0.45 / max(hue.r, max(hue.g, hue.b)));
    // ink for the plate: a white palette colour would vanish against the white film
    vec3 ink = hue * mix(1.0, 0.30, smoothstep(0.78, 0.95, dot(hue, LUMA)));
    float even = 1.0 - mod(i, 2.0);
    // livery: 0 white face, 1 coloured face, 2 black face with a drawn pictogram
    float liv = even < 0.5 ? 1.0 : mod(floor((deal + 1.0) * 0.5), 2.0) < 0.5 ? 0.0 : 2.0;

    // contours in the black around the sign, and the ring the kick throws
    float ec = clamp(echo, 0.0, 1.0) * room * (1.0 - cov);
    if (l == 0) ec *= 1.0 - smoothstep(0.7, 1.0, g);   // on a very wide wall they are still in view when the sign goes
    if (ec > 0.0) {
      float cell = 0.17;
      // the mids buckle the contours like a struck membrane; the edge of the sign stays put
      float dw = d + 0.055 * mid * smoothstep(0.0, 0.35, d) * sin(atan(u.x, u.y) * 12.0 + 3.0 * sin(uTime * 0.9)) * cos(d * 7.0 - uTime * 4.0);
      float e = abs(mod(dw, cell) - 0.5 * cell);
      // around a sign still far away they are bolder: they fill the dark until it lands
      float far = l == 1 ? smoothstep(0.10, 0.45, g) * (1.0 - g) : 0.0;
      float line = aa(e - 0.011 - 0.030 * far, px) * exp(-fall * max(d, 0.0)) * smoothstep(0.02, 0.012, px);
      float w = d - 0.05 - 1.7 * f;
      float wave = exp(-w * w * 34.0) * (1.0 - f) * k;
      // dark palette colours need more, or their contours sink into the room
      float base = (0.13 + 0.10 * k) * mix(2.4, 1.0, smoothstep(0.1, 1.0, dot(hue, LUMA)));
      col += hue * line * ec * (base + 1.1 * wave + 0.9 * flash + (n < 1.5 ? 6.0 : 2.2) * far);
      // backlight spilling from behind the plate, never inside a closed pictogram
      float lit = l == 0 ? 1.0 : l == 1 ? smoothstep(0.55, 1.0, g) : 0.0;
      col += hue * ec * lit * exp(-7.0 * max(d, 0.0)) * (0.05 * k + 0.12 * hit + 0.55 * flash);
    }

    if (d < px) {
      float line = liv > 1.5 ? 0.05 : 0.0;   // the drawn contour needs room too
      float ps = min(ft.x, (apothem(sh) - 0.035 - 0.055 - bd - line) / (reach(sh, pic) + 0.02));
      if (l == 0) ps *= grow;
      float open = l == 0 ? melt : 0.0;
      float inner = d + 0.035 + bd;
      float solid;
      vec2 v = (u - vec2(0.0, ft.y)) / ps;
      float back;
      // the plate is thick: the far side of the cut, smaller by perspective
      float db = (picto(v * 1.085, pic, hit, back) - 0.02 * hit) * ps - open;
      float dp = (picto(v, pic, hit, solid) - 0.02 * hit) * ps - open;

      // the pictogram: black inside but for the wall of the cut, lit from above
      float hole = aa(dp, px);
      float deep = hole * aa(db, px);
      vec3 c = vec3(0.0);
      vec3 wall = ink * (0.16 + 0.34 * smoothstep(0.5, -0.7, v.y)) * (lamp + 0.6 * sheen) * mix(1.0, 0.0, smoothstep(1.6, 4.0, s));
      if (hole < 1.0) {
        vec3 white = vec3(1.0);
        bool inkFace = liv > 0.5 && liv < 1.5;
        vec3 face = liv < 0.5 ? white : inkFace ? ink : vec3(0.0);
        vec3 band = inkFace ? white : ink;
        vec3 rim = inkFace ? ink : white;

        c = face;
        if (sh > 3.5 && pic < 2.5) {   // rings, cone and lashes leave no clean room for a bar
          // the bar runs behind the pictogram, with a gap around it
          float bar = max(abs(dot(u, vec2(0.7071))) - 0.55 * bd, 0.05 - dp);
          if (pic == 2.0) bar = max(bar, 0.42 - length(u));   // and not through the eyes of the skull
          c = mix(c, band, aa(bar, px));
        }
        if (liv > 1.5) c = mix(c, white, aa(min(dp, solid * ps) - line, px));
        // strobe: the film throws the flash back, the coloured and black plates turn white
        c = mix(c, white, flash * 0.85);

        // the border is a pressed ridge: light from above on one flank, shadow on the other
        float facing = dot(R * nrm, vec2(-0.45, 0.89));
        c *= 1.0 - 0.75 * exp(min(inner, 0.0) * 15.0) * (0.55 + 0.45 * facing);
        float across = clamp((d + 0.035 + 0.5 * bd) / (0.5 * bd), -1.0, 1.0);
        vec3 b = mix(band, white, flash * 0.5);
        bool lightBand = dot(b, LUMA) > 0.42;   // before the lighting, or a reflection would flip single lamps
        b *= 1.0 + 0.62 * facing * across * abs(across);
        // a row of lamps along the border: black on a light band and white on a
        // dark one, so they read with any palette; the hats send a light running
        // round them, faster and longer than the one that idles
        float lampD = box(vec2(o.y, d + row), vec2(0.27 * o.z, 0.15 * bd));
        float run = fract(o.w * (sh < 1.5 ? 3.0 : 4.0) - uTime * 0.55);
        run = smoothstep(0.75 - 0.45 * hi, 1.0, run) * (0.25 + 0.75 * smoothstep(0.0, 0.4, hi));
        // on a light band the lamp lights up inside a black socket: whatever its
        // colour on the way, it never melts into the band
        vec3 mark = lightBand ? (inkFace ? ink : white) * 1.5 * run * (1.0 - flash) * aa(lampD + 0.05 * bd, px)
                              : white * (0.42 + 1.5 * run);
        b = mix(b, mark, aa(lampD, px));
        c = mix(c, b, aa(-inner, px));

        // prism cells of the film, only when a cell is many pixels wide
        vec2 hx = u * 26.0;
        vec3 cell3 = vec3(hx.x, dot(hx, vec2(0.5, 0.866)), dot(hx, vec2(-0.5, 0.866)));
        vec3 tri = abs(fract(cell3) - 0.5);
        float cellD = 0.5 - max(tri.x, max(tri.y, tri.z));
        float fine = smoothstep(0.006, 0.0025, px);
        c *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.09, cellD)) * fine;
        // each cell catches the reflection at its own angle; ink and black paint reflect less
        float glint = mix(1.0, 0.55 + 0.9 * hash11(dot(floor(cell3), vec3(1.0, 7.0, 31.0))), fine);
        c += sheen * glint * (0.55 * c + 0.05 * k * step(0.001, dot(face, LUMA)));
        // and the hats set single prisms off
        float seed = hash11(dot(floor(cell3), vec3(3.0, 11.0, 47.0)) + 5.0);
        float spark = pow(0.5 + 0.5 * sin(uTime * (3.0 + 4.0 * seed) + seed * 91.0), 14.0) * smoothstep(0.02, 0.10, cellD);
        c += spark * hi * fine * aa(inner + 0.014, px) * (0.30 + 1.1 * c);

        // dark joint between border and face, rim outside
        c *= 1.0 - 0.85 * aa(abs(inner) - 0.010, px);
        c = mix(c, rim, aa(-(d + 0.035), px));

        // a sign that fills the wall dims as it passes the lens
        c *= (1.0 - hole) * lamp * mix(1.0, 0.4, smoothstep(1.3, 3.0, s));
      }
      c += wall * (hole - deep);
      float a = cov * (l == 2 ? smoothstep(0.0, 0.2, g) : 1.0);
      col = mix(col, c, a);
      room = deep;
    } else break;   // the next signs live inside this one
    pos = next;
    s *= ft.x / LAND * (l == 0 ? mix(WAIT, 1.0 / z0, smoothstep(0.0, 0.55, g)) : WAIT)
       * narrow(shapeOf(mod(i + 1.0, CYCLE)), halfW);
  }

  // one step of dither: the headlight falloff is slow enough to band
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0 * step(0.004, col);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
