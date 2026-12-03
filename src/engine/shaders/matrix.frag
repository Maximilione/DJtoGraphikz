precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uBassHit;
uniform float uBassTime;
uniform float uHighTime;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;
uniform float cols;
uniform float fallspeed;
uniform float fallspeedClock;
uniform float trailfade;

varying vec2 vUv;

float hash(float n) { return fract(sin(n) * 43758.5453); }

// Blocky 4x6 glyph: dense enough to read as a character, cheap enough to be free
float glyph(vec2 p, float seed) {
  vec2 g = floor(p * vec2(4.0, 6.0));
  float on = step(0.42, hash(g.x * 7.0 + g.y * 13.0 + seed * 31.0));
  // keep a margin so glyphs don't fuse into a solid block
  vec2 m = step(vec2(0.06), fract(p * vec2(4.0, 6.0))) * step(fract(p * vec2(4.0, 6.0)), vec2(0.94));
  return on * m.x * m.y;
}

void main() {
  vec2 pixel = gl_FragCoord.xy;
  float t = uTime;

  float aspect = uResolution.x / uResolution.y;
  // wide strips get more columns so the rain still has rows to fall through
  float columns = max(cols, 4.0) * max(1.0, aspect / 1.78);
  float cellW = uResolution.x / columns;
  float cellH = cellW * 1.4;
  float rows = max(uResolution.y / cellH, 2.0);

  vec2 cell = floor(pixel / vec2(cellW, cellH));
  vec2 cellUv = fract(pixel / vec2(cellW, cellH));

  // measure downward: the rain falls from the top of the screen
  float rowFromTop = rows - 1.0 - cell.y;

  float seed = hash(cell.x * 7.77);
  float tail = 6.0 + hash(cell.x * 3.31) * 16.0;      // per-column trail length
  float colSpeed = hash(cell.x * 0.123) * 3.0;        // per-column extra speed
  // depth from the hashed speed: fast columns are near and bright
  float near = 0.45 + 0.55 * hash(cell.x * 0.123);

  // head travels down; the cycle is longer than the screen so columns restart
  // staggered instead of all together. The bass speeds the fall through
  // uBassTime (the integral of the bass), never t * uBass: that product
  // jumped the head by t*dBass rows on every bass change, so after ten
  // minutes the rain teleported on each kick
  // fallspeed comes integrated (fallspeedClock): t * fallspeed moved every head
  // by t * delta when the slider or Intensity moved. The bass push has no
  // integrated clock, so it no longer scales with fallspeed: 2.0 is its default
  float cycle = rows + tail;
  float head = mod((fallspeedClock + t * colSpeed + 1.6 * uBassTime * (2.0 + colSpeed)) * 3.0 + seed * cycle, cycle);

  // distance ABOVE the head: this is the trail (the old code used
  // fract(integer + phase), identical for every cell of a column — the whole
  // effect was flat noise instead of falling code)
  float d = head - rowFromTop;
  float inTrail = step(0.0, d) * step(d, tail);
  // kick: a few columns light up whole — more of them the harder the kick
  float flashCol = step(0.96 - uBassHit * 0.12, hash(cell.x * 3.33 + floor(uTime * 2.0)));
  // every term below is scaled by inTrail or by flashCol*uBassHit: outside
  // both the cell is exactly black, so skip the flicker and glyph hashes
  if (inTrail + flashCol * uBassHit <= 0.0) {
    gl_FragColor = vec4(vec3(0.0), 1.0);
    return;
  }
  float fade = exp(-d / (tail * (0.25 + trailfade * 0.35)));
  float f2 = fade * fade;

  // glyphs flicker on their own clock, faster near the head
  float flick = floor(t * (2.0 + hash(cell.x + cell.y * 3.7) * 6.0) + uHighTime);
  float g = glyph(cellUv, floor(cell.x * 31.0 + cell.y * 17.0) + flick);

  float headMask = smoothstep(1.6, 0.0, d) * inTrail;

  vec3 color = vec3(0.0);
  color += uColor1 * g * fade * inTrail * 0.9;                 // body of the trail
  color += mix(uColor2, vec3(1.0), 0.6) * g * headMask * (1.7 + uBeat * 1.2);  // bright head, pulses
  color += uColor3 * g * inTrail * (f2 * f2) * 0.35;           // accent near the head
  color += uColor1 * fade * inTrail * 0.07;                    // column back-glow: trails read from the back of the room
  color *= near;
  color += mix(uColor1, vec3(1.0), 0.3) * flashCol * uBassHit * g * 1.6;   // the kick's whole-lit columns

  // scanlines at a real pitch (sin(y*3) beat into moire against the pixel grid)
  float sl = max(2.0, floor(uResolution.y / 540.0));
  color *= 0.92 + 0.08 * step(0.5, fract(pixel.y / sl));
  color *= 0.75 + uEnergy * 0.45;
  gl_FragColor = vec4(min(color, vec3(2.0)), 1.0);
}
