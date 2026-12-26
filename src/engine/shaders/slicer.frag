precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeatClock;
uniform float uBassTime;
uniform float uBassHit;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;

varying vec2 vUv;

uniform float slices;
uniform float slip;
uniform float figure;
uniform float angle;

// Affettatrice: one giant plate of white steel (disc, cross, triangle, ring)
// cut in slices that slide on each other and close again exactly on the beat.
// The pixel is turned into the frame of the cut, its slice index gives a
// shift, the shift is taken away and one SDF is read. Beats 1-3 slide the
// slices; on beat 4 the plate is also split in two halves and, while it is
// open, its slices turn one after the other into the next plate, so it is
// whole and new on the one.
// The plate is thick: a pixel off the front walks a few steps up the depth
// direction and finds either the rim (dark steel) or a fresh cut (palette).
// Kick = blades of light, thickness; mids = the axis leans, the light turns;
// hats = one coloured slice darts. Silence = a single cut breathes, then one
// blade crosses the plate and leaves another behind it.

const float PI = 3.14159265;
const float R = 0.355;

float gN;      // slices
float gW;      // height of a slice
float gPlay;   // 1 = the beat drives, 0 = the breath does
float gBeat;   // 0..3 in the bar
float gBar;
float gPh;
float gAmp;
float gHalf;   // travel of the two halves on beat 4
float gBreath;
float gFigA;
float gFigB;
float gWipe;   // silence: above this line the plate is already the next one
float gHand;   // 0 silence .. 1 the beat has the plate: how far the blade has handed over
float gFigR;   // the plate of the silence, still under the blade during the handover
float gTied;   // 1 = the outer slices go with their neighbours
vec2 gRot;     // cos, sin of the cut
vec2 gSink;    // where the thickness goes on screen: across the cuts, so they show

float hash11(float p) { return fract(sin(p * 127.1) * 43758.5453); }
float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// the four plates, all about as heavy to the eye
float plate(vec2 p, float k) {
  if (k < 0.5) return length(p) - R;
  if (k < 1.5) return min(sdBox(p, vec2(R * 1.04, R * 0.36)), sdBox(p, vec2(R * 0.36, R * 1.04)));
  if (k < 2.5) {
    p.y += R * 0.33;
    // every side folded on the bottom one, round past the corners: a true
    // distance, the light on the wall would show the folds of a cheaper one
    p.x = abs(p.x);
    p -= 2.0 * max(dot(p, vec2(0.5, 0.8660254)), 0.0) * vec2(0.5, 0.8660254);
    float e = -p.y - R * 0.66;
    return length(vec2(max(abs(p.x) - R * 0.66 * 1.7320508, 0.0), max(e, 0.0))) + min(e, 0.0);
  }
  return abs(length(p) - R * 0.74) - R * 0.27;
}

// a corner alone in the outer slice would fly off as a splinter
float tied(float r) { return gTied > 0.5 ? clamp(r, 1.0, gN - 2.0) : r; }

// which plate slice r belongs to; y is only read in silence and in the handover
float figOf(float r, float y) {
  if (gHand <= 0.0) return y > gWipe ? gFigB : gFigA;
  if (gHand < 1.0 && y <= gWipe) return gFigR;
  return gBeat > 2.5 && gPh > 0.18 + 0.15 * (tied(r) + 0.5) / gN ? gFigB : gFigA;
}

// out with a snap, hold, back on a spring: exactly 0 at both ends
float slide(float p) {
  float o = 1.0 - clamp(p / 0.2, 0.0, 1.0);
  float x = clamp((p - 0.46) / 0.46, 0.0, 1.0);
  return (1.0 - o * o * o) * (1.0 - x) * exp(-3.6 * x) * cos(9.0 * x);
}

// how far slice r has slid
float rowShift(float r) {
  r = tied(r);
  float c = (r + 0.5) / gN * 2.0 - 1.0;
  if (gPlay < 0.5) return (r < floor(gN * 0.5) ? -1.0 : 1.0) * gBreath;
  float s = mod(r + gBeat + gBar, 2.0) * 2.0 - 1.0;
  float h = hash11(r + 1.0 + 17.0 * gBeat + 71.0 * mod(gBar, 32.0));
  float prof = gBeat < 0.5 ? 0.70 + 0.30 * h
             : gBeat < 1.5 ? 1.0 - 0.65 * abs(c)
             : gBeat < 2.5 ? 0.30 + 0.70 * abs(c)
             : 0.45;
  return s * prof * gAmp * slide(gPh - 0.08 * abs(c));
}

float sideOf(float x) { return x < 0.0 ? -1.0 : 1.0; }
float rowOf(float y) { return clamp(floor(y / gW + gN * 0.5), 0.0, gN - 1.0); }

vec2 turned(vec2 p) { return vec2(gRot.x * p.x + gRot.y * p.y, -gRot.y * p.x + gRot.x * p.y); }
vec2 unturn(vec2 q) { return vec2(gRot.x * q.x - gRot.y * q.y, gRot.y * q.x + gRot.x * q.y); }

// a palette colour as pale as the steel would vanish on it
float pale(vec3 c) { return smoothstep(0.45, 0.8, min(c.r, min(c.g, c.b))); }

void main() {
  float asp = uResolution.x / uResolution.y;
  float fit = uResolution.y * min(1.0, asp * 1.04);      // tall screens: fill the width
  float px = 1.0 / fit;
  gSink = asp < 1.0 ? vec2(0.86, -0.51) : vec2(0.6, -0.8);
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) * px;

  float k = smoothstep(0.03, 0.3, uEnergy);
  // breath and beat never overlap: half way between them the plate is whole,
  // so the cut may change frame there without a jump
  float beatK = smoothstep(0.5, 1.0, k);
  float restK = 1.0 - smoothstep(0.0, 0.25, k);
  gPlay = step(0.5, k);

  float beat = floor(uBeatClock);
  gPh = uBeatClock - beat;
  gBeat = mod(beat, 4.0);
  gBar = mod(floor(beat / 4.0), 64.0);
  gN = floor(clamp(slices, 3.0, 16.0) + 0.5);
  gW = 2.0 * R * 1.06 / gN;

  float kick = uBassHit * k;
  float zoom = 1.0 + 0.05 * kick;
  uv /= zoom;
  px /= zoom;
  float u1 = max(px, fit * px / 1080.0);                 // a pixel of a 1080 screen
  float depth = 0.040 + 0.022 * kick;
  uv += gSink * depth * 0.5;

  // the breath: one cut, a new direction each time it has closed
  float br = uTime / 9.0;
  float bf = fract(br);
  float cyc = mod(floor(br), 64.0);
  float bs = smoothstep(0.0, 0.28, bf) * (1.0 - smoothstep(0.5, 0.86, bf));

  // which plate. Playing: a new one each bar, slice by slice inside beat 4.
  // Silence: a blade crosses the closed plate and changes it; the same blade,
  // moved by the level, hands over to the plate the beat is on
  float fig = floor(clamp(figure, 0.0, 4.0) + 0.5);
  gHand = clamp((k - 0.25) / 0.25, 0.0, 1.0);       // wide: a trembling level moves the blade in shorter steps
  float wipe = gHand > 0.0 ? gHand : clamp((bf - 0.9) / 0.1, 0.0, 1.0);
  gWipe = R * 1.5 * (1.0 - 2.0 * wipe);
  gFigR = mod(cyc + step(0.95, bf), 4.0);
  gFigA = mod(gHand > 0.0 ? gBar : cyc, 4.0);
  gFigB = mod(gFigA + 1.0, 4.0);
  if (fig > 0.5) { gFigA = fig - 1.0; gFigB = gFigA; gFigR = gFigA; }
  // the cross counts from the beat it is born on; this only changes on a closed plate
  bool cross4 = gFigA == 1.0 || (gBeat > 2.5 && gFigB == 1.0);
  gTied = gN > 8.5 || (cross4 && gN > 3.5) ? 1.0 : 0.0;

  // the cut leans by a golden step a bar, always within 19 degrees of `angle`
  float turn = gHand > 0.0 ? gBar : cyc;                 // both whole there, the breath has closed
  // a tall screen has its room above and below: there the slices run upright
  // the widest walls keep the cuts flatter: more way to the sides
  float lean = 0.65 - 0.33 * smoothstep(2.4, 3.5, asp);
  float base = (angle + (asp < 1.0 ? 90.0 : 0.0)) * PI / 180.0 + lean * (fract(turn * 0.381966 + 0.5) - 0.5);
  float ang = base + 0.12 * uMid * k * (mod(turn, 2.0) * 2.0 - 1.0);
  gRot = vec2(cos(ang), sin(ang));
  // a cut that just misses the inner corner of the cross leaves a chip there: move it
  // past the corner. Steady for the whole bar, and it moves on a closed plate only
  if (cross4 && gPlay > 0.5) {
    float mean = base + 0.06 * (mod(turn, 2.0) * 2.0 - 1.0);   // the lean of an average mid
    float corner = R * 0.36 * abs(abs(cos(mean)) - abs(sin(mean)));
    float cut = gW * (mod(gN, 2.0) > 0.5 ? 0.5 : 1.0);
    if (cut < corner + 0.006 && cut > corner - 0.03) gW *= (corner + 0.006) / cut;
  }

  // the open plate stays inside the frame up to slip 1; past it, it may leave
  float wide = clamp(slip, 0.0, 2.0);
  vec2 room = max(uResolution * 0.5 * px - R * vec2(1.15, 1.05) - depth * 0.5, 0.04) * max(wide, 1.0);
  float amp = R * 0.38 * wide * beatK * (0.62 + 0.3 * uEnergy + 0.2 * uBass);
  // a wide screen has room at the sides, but the arms of the cross are narrow:
  // further out it stops being a cross, and thin cuts leave splinters
  // (the round plates go further still on the widest walls)
  bool round4 = gBeat < 2.5 && (gFigA == 0.0 || gFigA == 3.0);
  amp *= cross4 ? (gBeat < 2.5 ? 0.80 : 0.62) * min(1.0, 8.0 / gN)
       : 1.0 + 0.55 * smoothstep(1.2, 2.4, asp) + (round4 ? 0.45 * smoothstep(2.4, 3.5, asp) : 0.0);
  vec2 ax = max(abs(gRot), 1e-3);
  gAmp = min(amp, min(room.x / ax.x, room.y / ax.y));
  gHalf = gPlay > 0.5 && gBeat > 2.5
        ? min(0.40 * amp, min(room.x / ax.y, room.y / ax.x)) * slide(gPh - 0.03) * (mod(gBar, 2.0) * 2.0 - 1.0) : 0.0;
  gBreath = min(R * 0.30 * min(wide, 1.0), min(room.x / ax.x, room.y / ax.y)) * bs * restK;

  vec2 q = turned(uv);

  // ---- which piece is this pixel in ----
  float side = sideOf(q.x);
  float cs = side * gHalf;
  vec2 q1 = q - vec2(0.0, cs);
  float ri = rowOf(q1.y);
  float own = rowShift(ri);
  // the outer pieces have no far side: a plate wider than the cuts is not clipped
  float lo = ri > 0.5 ? (ri - gN * 0.5) * gW : -10.0;
  float hi = ri < gN - 1.5 ? (ri + 1.0 - gN * 0.5) * gW : 10.0;
  float below = ri > 0.5 ? rowShift(ri - 1.0) : own;
  float above = ri < gN - 1.5 ? rowShift(ri + 1.0) : own;
  float lineD = min(q1.y - lo, hi - q1.y);
  bool up = hi - q1.y < q1.y - lo;                       // the slice past the nearest cut, for the blades
  float beyond = up ? above : below;
  float rn = clamp(ri + (up ? 1.0 : -1.0), 0.0, gN - 1.0);

  // the hats: past a level, one slice in colour, a new one every half beat
  // (whole or absent: it only exists once it has moved a few pixels)
  float hats = smoothstep(0.36, 0.46, uHigh) * (0.6 + 0.4 * smoothstep(0.46, 0.8, uHigh)) * beatK * (1.0 - step(2.5, gBeat));
  float hot = 0.0;
  if (hats > 0.0) {
    float hb = uBeatClock * 2.0;
    float hx = fract(hb);
    float pick = floor(hash11(mod(floor(hb), 128.0) + 3.0) * (gN - 2.0)) + 1.0;
    float go = hats * smoothstep(0.0, 0.16, hx) * (1.0 - smoothstep(0.5, 0.82, hx));
    float dart = go * min(R * 0.42, 0.9 * min(room.x / ax.x, room.y / ax.y)) * (mod(floor(hb), 2.0) * 2.0 - 1.0);
    if (ri == pick && abs(dart) > 5.0 * u1) {
      float mid = 0.5 * (lo + hi);
      float th = min(gW * 0.30, 0.022);
      if (abs(q1.y - mid) < th) {
        below = own; above = own; own += dart;
        lo = mid - th; hi = mid + th;
        hot = 1.0;
      } else if (q1.y > mid) { below = own + dart; lo = mid + th; }
      else { above = own + dart; hi = mid - th; }
    }
  }

  // ---- front of the plate ----
  vec2 obj = unturn(q1 - vec2(own, 0.0));
  float fg = figOf(ri, q1.y);
  float d = plate(obj, fg);
  // black slit, constant in pixels, there only while the two sides disagree
  float slit = 1.4 * u1;
  float openLo = smoothstep(0.0, 6.0 * u1, abs(below - own));
  float openHi = smoothstep(0.0, 6.0 * u1, abs(above - own));
  float openMid = smoothstep(4.0 * u1, 14.0 * u1, abs(gHalf));   // gone before the others: alone it reads as a scratch
  // (it closes by fading: thinner than a pixel it would break into dashes)
  float gap = mix(1.0, smoothstep(-0.7 * px, 0.7 * px, q1.y - lo - slit), openLo)
            * mix(1.0, smoothstep(-0.7 * px, 0.7 * px, hi - q1.y - slit), openHi)
            * mix(1.0, smoothstep(-0.7 * px, 0.7 * px, abs(q.x) - slit), openMid);
  float bare = smoothstep(-0.8 * px, 0.8 * px, d);
  float front = (1.0 - bare) * gap;

  // the ink of the cuts is the first colour that is not pale, else dark steel
  vec3 ink2 = uColor2 * (1.0 - 0.84 * pale(uColor2));
  vec3 ink1 = mix(uColor1, ink2, pale(uColor1));
  // the second ink of a palette with one live colour is that colour, deeper
  float live = max(uColor2.r, max(uColor2.g, uColor2.b)) - min(uColor2.r, min(uColor2.g, uColor2.b));
  ink2 = mix(ink1 * 0.55, ink2, smoothstep(0.12, 0.35, live) * (1.0 - pale(uColor1)));
  // a full kick on a full mix: the room fires, a groove never gets here
  float blast = kick * smoothstep(0.6, 0.95, uEnergy) * exp(-5.0 * gPh) * beatK;
  float swing = 0.9 * sin(uTime * 0.23) + 0.5 * sin(uBassTime * 0.37 + 1.0) + 0.5 * uMid * k;
  vec3 col = vec3(0.0);

  if (front < 0.999) {
    // ---- the wall behind: black, and a soft trace of the plate still whole ----
    vec2 w = uv - gSink * (depth + 0.055);
    float sd = plate(w, gFigA);
    if (gFigB != gFigA) sd = mix(sd, plate(w, gFigB), gHand > 0.0 ? smoothstep(3.18, 3.33, gBeat + gPh) : wipe);
    if (gHand > 0.0 && gHand < 1.0) sd = mix(plate(w, gFigR), sd, gHand);
    float soft = 1.0 - smoothstep(-0.07, 0.10, sd);
    col = uColor3 * 0.20 * soft * soft * (0.9 + 0.2 * hash21(gl_FragCoord.xy));
    col += ink1 * 0.55 * blast * exp(-9.0 * max(sd, 0.0));

    // ---- the thickness: walk back up the depth until something solid ----
    float t = 0.0;
    float near = 1.0;       // closest miss, for the soft edge
    float hit = 0.0;
    float fresh = 0.0;      // 0 rim, 1 fresh cut
    if (length(uv) < R * 1.55 + 0.4) {
      vec2 dir = -turned(gSink);
      vec2 at = q;
      float sx = side;
      float cy = cs;
      float r = ri;
      float sh = rowShift(ri);
      float crossed = 0.0;
      float under = 0.0;    // 1 = the pixel starts well inside: the bottom of a slit
      for (int i = 0; i < 14; i++) {
        at = q + dir * t;
        float y = at.y - cy;
        float e = plate(unturn(vec2(at.x - sh, y)), figOf(r, y));
        near = min(near, e);
        if (i == 0) under = smoothstep(px, 2.5 * px, -e);
        if (e < 0.3 * px) { hit = 1.0; fresh = crossed * smoothstep(0.0, 1.6 * px, -e); break; }
        crossed = 0.0;
        // to the next slice, or to the split between the halves
        float ty = dir.y > 0.0 ? (r < gN - 1.5 ? ((r + 1.0 - gN * 0.5) * gW - y) / dir.y : 9.0)
                               : (r > 0.5 ? ((r - gN * 0.5) * gW - y) / min(dir.y, -1e-4) : 9.0);
        float tx = gHalf != 0.0 && at.x * dir.x < 0.0 ? -at.x / dir.x : 9.0;
        float edge = max(min(tx, ty), 0.0);
        // in silence the plate also changes at the blade: stop there, the SDF jumps
        float tw = gPlay < 0.5 && (gWipe - y) * dir.y > 0.0 ? (gWipe - y) / dir.y : 9.0;
        if (e < min(edge, tw)) t += e;
        else if (tw < edge) { t += tw + 1e-5; crossed = 1.0; }
        else {
          t += edge + 1e-5;
          crossed = 1.0;
          if (tx < ty) { sx = -sx; cy = sx * gHalf; r = rowOf(q.y + dir.y * t - cy); }
          else r += dir.y > 0.0 ? 1.0 : -1.0;
          sh = rowShift(r);
        }
        if (t > depth) break;
      }
      float a = smoothstep(0.0, 1.5 * px, depth - t);
      if (hit < 0.5) a *= 1.0 - smoothstep(0.3 * px, 1.4 * px, near);
      float z = clamp(t / depth, 0.0, 1.0);
      vec3 rim = mix(vec3(0.20, 0.22, 0.25), uColor3 * 0.45, 0.45) * (1.0 - 0.75 * z);
      vec3 cut = (gPlay > 0.5 && gBeat == 1.0 ? ink2 : ink1) * (1.35 - 0.95 * z) * (1.0 + 1.2 * blast);
      rim *= 1.0 - 0.9 * under;
      if (hot * under > 0.0) {
        // the slot the coloured slice left: its upper wall, then a floor that wall shades
        float in1 = (dir.y > 0.0 ? hi - q1.y : q1.y - lo) / max(abs(dir.y), 0.2);
        float wall = 1.0 - smoothstep(-px, px, in1 - 0.4 * depth);
        vec3 bed = vec3(0.20, 0.22, 0.25) * (0.25 + 1.1 * smoothstep(0.4 * depth, depth, in1));
        rim = mix(rim, mix(bed, ink1 * (0.55 - 10.0 * in1), wall),
                  under * smoothstep(slit - 0.7 * px, slit + 0.7 * px, min(q1.y - lo, hi - q1.y)));
      }
      col = mix(col, mix(rim, cut, fresh), a);
    }
  }

  // ---- white steel ----
  // broad light from the upper left with a hot core; a slice that has slid
  // catches it elsewhere, so a whole plate is one metal and a broken one many
  float l = dot(obj, vec2(-0.55, 0.835)) / R + 2.1 * own / R + 0.35 * swing;
  float steel = 0.24 + 0.78 * smoothstep(-1.2, 0.35, l) - 0.40 * smoothstep(0.5, 1.4, l);
  float core = l - 0.28;
  steel += 0.85 * exp(-22.0 * core * core) + 0.35 * exp(-90.0 * (core + 0.62) * (core + 0.62));
  // brushed finish, long streaks along the plate, then a fine grain
  float bl = obj.y * 70.0 + 0.6 * obj.x;
  float bi = floor(bl);
  steel *= 0.90 + 0.17 * mix(hash11(bi + 200.0), hash11(bi + 201.0), smoothstep(0.0, 1.0, bl - bi));
  steel *= 0.975 + 0.05 * hash21(floor((obj + 1.0) * 540.0));
  // bevelled rim, then a groove cut inside it: both read the slope of the SDF
  if (d > -0.075 && front > 0.0) {
    vec2 n = vec2(plate(obj + vec2(0.002, 0.0), fg) - d, plate(obj + vec2(0.0, 0.002), fg) - d);
    float facing = dot(n / max(length(n), 1e-5), vec2(-0.55, 0.835));
    float aa = 0.8 * px;
    float bevel = smoothstep(-0.016 - aa, -0.016 + aa, d);
    steel = mix(steel, 0.84 + 0.66 * facing, bevel);
    float gr = (d + 0.050) / 0.011;                      // -1 inner lip .. 1 outer lip
    float inG = smoothstep(0.0, aa / 0.011 * 2.0, 1.0 - abs(gr));
    steel = mix(steel, steel * (0.42 - 0.38 * facing * gr), inG);
  }
  // each cut has a lit lip and a neighbour that shades it
  float hiLip = exp(-(hi - q1.y) / (2.0 * u1)) * openHi;
  steel += 0.9 * hiLip * (0.4 + kick);
  steel *= 1.0 - 0.60 * openLo * exp(-(q1.y - lo) / 0.014) * step(0.5, mod(ri + turn, 2.0));
  steel = max(steel, 0.05);
  vec3 white = mix(vec3(0.80, 0.90, 1.0), vec3(1.0), clamp(steel - 0.2, 0.0, 1.0));
  vec3 face = white * steel * (1.0 + 0.18 * kick);
  face = mix(face, ink1 * (0.55 + 0.55 * steel), hot);
  col = mix(col, face, front);

  // ---- the blades: on the beat they cross the whole room, then the plate slips ----
  // they thin out down to a pixel, then fade: thinner they would break into dashes
  float life = beatK * (1.0 - smoothstep(0.05, 0.28, gPh));
  // and off the plate they leave an ember, so the sides are not empty between kicks
  float ember = 0.45 * beatK * (1.0 - smoothstep(0.35, 0.95, gPh));
  // a cut that parts nothing gets no blade
  if (max(life, ember) > 0.0 && (tied(ri) != tied(rn) || ri == rn)) {
    // white in the air, ink on the metal. The metal is the one on either side of
    // the cut: both sides of the blade must agree where one slice has slid out
    float dn = plate(unturn(q1 - vec2(beyond, 0.0)), figOf(rn, q1.y));
    float air = min(bare, smoothstep(-0.8 * px, 0.8 * px, dn));
    float thick = ((0.8 + 1.6 * kick) * life + 6.0 * blast) * u1;
    float ld = max(lineD, 0.0);
    float far = exp(-1.6 * min(1.0, 1.78 / asp) * max(abs(q.x) - R, 0.0));   // a wide wall is crossed to its ends
    // the glow first, white on both sides of the line: it only stops at the metal
    float halo = (0.35 * kick + 0.4 * blast) * exp(-ld / 0.007) * bare * sqrt(life);
    vec3 light = mix(uColor1, vec3(1.0), 0.85 * min(blast * 1.6, 1.0)) * 1.5;
    col = mix(col, light, min(halo, 1.0) * far * 0.95);
    float wire = max(thick, 0.6 * px);
    float ray = (1.0 - smoothstep(wire - 0.7 * px, wire + 0.7 * px, ld)) * thick / wire * min(4.0 * life, 1.0)
              * mix(1.0, smoothstep(-0.7 * px, 0.7 * px, abs(q.x) - slit), openMid);
    ray = max(ray, ember * smoothstep(depth, depth + 0.10, min(d, dn)) * (1.0 - smoothstep(2.0 * u1 - 0.7 * px, 2.0 * u1 + 0.7 * px, ld)));
    col = mix(col, mix(ink1 * 1.5, light, air), min(ray, 1.0) * mix(1.0, far * 0.95, air));
  }
  // in silence: the one blade that changes the plate
  if (gPlay < 0.5 && wipe > 0.0 && wipe < 1.0) {
    float wd = abs(q1.y - gWipe);
    float wr = 1.0 - smoothstep(1.2 * u1, 1.2 * u1 + 1.4 * px, wd) + 0.35 * exp(-wd / 0.008);
    float dn = plate(obj, figOf(ri, gWipe + (q1.y > gWipe ? -1e-4 : 1e-4)));   // the plate across the blade, as above
    float air = min(bare, smoothstep(-0.8 * px, 0.8 * px, dn));
    col = mix(col, mix(ink1, uColor1, air) * 1.4, min(wr, 1.0) * min(4.0 * sin(PI * wipe), 1.0) * exp(-1.6 * max(abs(q.x) - R, 0.0)));
  }

  gl_FragColor = vec4(col, 1.0);
}
