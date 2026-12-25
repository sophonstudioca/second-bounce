import * as T from 'three';

/*
 * Look of the broadcast: one tone curve shared by the plain renderer and the post chain,
 * a small post stack (contact AO, highlight bloom, crowd softening, vignette) and the
 * surface shaders. Everything is procedural.
 */

// ---------------------------------------------------------------- tone curve
/** Colours stay as authored below about 0.7, then roll off softly. A little contrast around mid grey. */
const TONE = /* glsl */`
vec3 sbTone( vec3 c, float exposure ) {
  c = max( c * exposure, 0.0 );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c *= clamp( pow( max( l, 1e-4 ) / 0.2, 0.09 ), 0.6, 1.1 );
  float p = max( c.r, max( c.g, c.b ) );
  const float s = 0.7, d = 1.0 - s;
  if ( p > s ) {
    float q = 1.0 - d * d / ( p + d - s );
    c *= q / p;
    c = mix( vec3( q ), c, 1.0 / ( 0.18 * ( p - q ) + 1.0 ) );
  }
  return c;
}`;
// The plain renderer reaches the same curve through CustomToneMapping, so low quality matches high.
T.ShaderChunk.tonemapping_pars_fragment = T.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `${TONE}\nvec3 CustomToneMapping( vec3 color ) { return sbTone( color, toneMappingExposure ); }`,
);

// ---------------------------------------------------------------- shared GLSL
const NOISE = /* glsl */`
float sbHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float sbHash3( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
float sbNoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( sbHash( i ), sbHash( i + vec2( 1, 0 ) ), f.x ), mix( sbHash( i + vec2( 0, 1 ) ), sbHash( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float sbNoise3( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); vec2 e = vec2( 0, 1 );
  return mix( mix( mix( sbHash3( i ), sbHash3( i + e.yxx ), f.x ), mix( sbHash3( i + e.xyx ), sbHash3( i + e.yyx ), f.x ), f.y ),
              mix( mix( sbHash3( i + e.xxy ), sbHash3( i + e.yxy ), f.x ), mix( sbHash3( i + e.xyy ), sbHash3( i + e.yyy ), f.x ), f.y ), f.z ); }
/** Share of a pixel of width w at x that lies in the band a..b. */
float sbBand( float x, float w, float a, float b ) { return clamp( ( min( x + 0.5 * w, b ) - max( x - 0.5 * w, a ) ) / w, 0.0, 1.0 ); }
/** Share of a pixel covered by threads of width t repeating every c, box filtered so it fades to a flat tone. */
float sbThreads( float x, float w, float c, float t ) { float a = x - 0.5 * w, b = x + 0.5 * w;
  return clamp( ( ( floor( b / c ) * t + min( mod( b, c ), t ) ) - ( floor( a / c ) * t + min( mod( a, c ), t ) ) ) / w, 0.0, 1.0 ); }
/** Bump from a height in metres and the view position, without tangents. */
vec3 sbBump( vec3 n, vec3 vp, float h ) { vec3 sx = dFdx( vp ), sy = dFdy( vp ), r1 = cross( sy, n ), r2 = cross( n, sx ); float d = dot( sx, r1 );
  vec3 g = sign( d ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 ); return normalize( abs( d ) * n - g + n * 1e-12 ); }
`;

interface Patch { color?: string; rough?: string; normal?: string; light?: string; out?: string; pars?: string; uniforms?: Record<string, T.IUniform> }
/**
 * Splices code into a standard material. vWP is the world position after skinning and instancing, vLP the object
 * position before them, so patterns stay glued to a moving body. Both in metres. Keeps vertex colours, maps,
 * opacity and any onBeforeCompile already on the material. Applying the same patch twice does nothing.
 */
function patch<M extends T.Material>(mat: M, key: string, p: Patch): M {
  const done: string[] = (mat.userData.sb ??= []); if (done.includes(key)) return mat;
  const first = !done.length, prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey(); done.push(key);
  mat.onBeforeCompile = (s, r) => {
    prev.call(mat, s, r); Object.assign(s.uniforms, p.uniforms);
    if (first) {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vLP;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vLP = position; vec4 sbW = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
          sbW = instanceMatrix * sbW;
          #endif
          vWP = ( modelMatrix * sbW ).xyz;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; varying vec3 vLP;\n${NOISE}`);
    }
    if (p.pars) s.fragmentShader = s.fragmentShader.replace('void main()', `${p.pars}\nvoid main()`);
    const after = (chunk: string, code?: string) => { if (code) s.fragmentShader = s.fragmentShader.replace(`#include <${chunk}>`, `#include <${chunk}>\n{\n${code}\n}`); };
    after('color_fragment', p.color); after('roughnessmap_fragment', p.rough); after('normal_fragment_maps', p.normal); after('lights_fragment_end', p.light);
    if (p.out) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `{\n${p.out}\n}\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `${prevKey}|sb-${key}`;
  mat.needsUpdate = true;
  return mat;
}

// ---------------------------------------------------------------- arena surfaces
export interface CourtOptions { color?: T.ColorRepresentation; barrierX: number; barrierZ: number; barrierH: number; tableHalfW: number; tableHalfL: number; tableY: number }
/** Sprung vinyl: fine grain, welded roll seams, soft sheen that the barriers and the table block. */
export function createCourtMaterial(o: CourtOptions) {
  return patch(new T.MeshStandardMaterial({ color: o.color ?? '#74201a', roughness: 0.5 }), 'court', {
    uniforms: { uBar: { value: new T.Vector3(o.barrierX, o.barrierZ, o.barrierH) }, uTab: { value: new T.Vector3(o.tableHalfW, o.tableHalfL, o.tableY) } },
    pars: 'uniform vec3 uBar; uniform vec3 uTab;',
    color: /* glsl */`
      vec2 p = vWP.xz; float px = max( length( dFdx( p ) ), length( dFdy( p ) ) );
      float g = ( sbNoise( p * 260.0 ) - 0.5 ) * ( 1.0 - smoothstep( 0.0012, 0.0045, px ) );
      float m = ( sbNoise( p * 38.0 ) - 0.5 ) * ( 1.0 - smoothstep( 0.008, 0.03, px ) );
      float b = sbNoise( p * 1.1 ) * 0.6 + sbNoise( p * 2.7 + 7.0 ) * 0.4 - 0.5;
      float scuff = smoothstep( 0.8, 0.96, sbNoise( mat2( 0.8, 0.6, -0.6, 0.8 ) * p * vec2( 2.4, 24.0 ) ) ) * smoothstep( 1.3, 2.0, abs( p.y ) ) * smoothstep( 4.2, 2.6, abs( p.y ) ) * smoothstep( 2.4, 1.0, abs( p.x ) );
      float seam = sbThreads( p.x + 0.7515, fwidth( p.x ), 1.5, 0.003 );
      diffuseColor.rgb *= 1.0 + g * 0.3 + m * 0.10 + b * 0.10;
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.22 + 0.006, scuff * 0.45 );
      diffuseColor.rgb *= 1.0 - 0.4 * seam;
      vec2 o = abs( p ) - uBar.xy; diffuseColor.rgb *= mix( 1.0, 0.4, smoothstep( 0.0, 0.05, max( o.x, o.y ) ) );`,
    rough: /* glsl */`
      roughnessFactor = clamp( roughnessFactor + ( sbNoise( vWP.xz * 1.7 + 3.0 ) - 0.5 ) * 0.14, 0.3, 0.8 );`,
    normal: /* glsl */`
      vec2 p = vWP.xz; float px = max( length( dFdx( p ) ), length( dFdy( p ) ) ), k = 0.10 * ( 1.0 - smoothstep( 0.0012, 0.0045, px ) );
      if ( k > 0.001 ) { vec2 q = p * 260.0; float a = sbNoise( q ); normal = normalize( normal + mat3( viewMatrix ) * vec3( a - sbNoise( q + vec2( 0.6, 0 ) ), 0.0, a - sbNoise( q + vec2( 0, 0.6 ) ) ) * k ); }`,
    light: /* glsl */`
      vec3 V = normalize( cameraPosition - vWP ), R = reflect( -V, vec3( 0, 1, 0 ) );
      // What the glossy reflection meets first: the barrier ring or the table.
      float tx = ( sign( R.x ) * uBar.x - vWP.x ) / ( abs( R.x ) < 1e-4 ? 1e-4 : R.x ), tz = ( sign( R.z ) * uBar.y - vWP.z ) / ( abs( R.z ) < 1e-4 ? 1e-4 : R.z );
      float t = min( tx, tz ), y = t * R.y, wall = 1.0 - smoothstep( uBar.z - 0.05 - 0.10 * t, uBar.z + 0.05 + 0.10 * t, y );
      vec2 h = abs( vWP.xz + R.xz * ( uTab.z / max( R.y, 0.02 ) ) ) - uTab.xy; float under = ( 1.0 - smoothstep( -0.16, 0.16, h.x ) ) * ( 1.0 - smoothstep( -0.16, 0.16, h.y ) );
      reflectedLight.indirectSpecular *= 0.28 * ( 1.0 - 0.8 * max( wall, under ) ); reflectedLight.directSpecular *= 0.28;
      // Bounce light does not reach far under the table.
      vec2 e = abs( vWP.xz ) - uTab.xy; float sh = ( 1.0 - smoothstep( -0.55, 0.4, e.x ) ) * ( 1.0 - smoothstep( -0.55, 0.4, e.y ) );
      reflectedLight.indirectDiffuse *= 1.0 - 0.7 * sh;`,
  });
}

export interface TableOptions { color?: T.ColorRepresentation; halfW: number; halfL: number; netHalf: number; netH: number }
/** Matte top. Lines are evaluated per pixel (2 cm edges, 3 mm centre) so they stay sharp near and stable far. */
export function createTableMaterial(o: TableOptions) {
  return patch(new T.MeshStandardMaterial({ color: o.color ?? '#042f62', roughness: 0.52 }), 'table', {
    uniforms: { uHalf: { value: new T.Vector2(o.halfW, o.halfL) }, uNet: { value: new T.Vector2(o.netHalf, o.netH) } },
    pars: 'uniform vec2 uHalf; uniform vec2 uNet; float sbLine;',
    color: /* glsl */`
      vec2 p = vWP.xz, w = max( fwidth( p ), 1e-5 ); float px = max( w.x, w.y );
      float g = ( sbNoise( p * 900.0 ) - 0.5 ) * ( 1.0 - smoothstep( 0.0005, 0.002, px ) ), m = ( sbNoise( p * 170.0 ) - 0.5 ) * ( 1.0 - smoothstep( 0.002, 0.008, px ) ), b = sbNoise( p * 2.3 ) - 0.5;
      diffuseColor.rgb *= 1.0 + g * 0.30 + m * 0.10 + b * 0.05;
      vec2 a = abs( p );
      float ln = max( sbBand( a.x, w.x, uHalf.x - 0.02, uHalf.x + 1.0 ), sbBand( a.y, w.y, uHalf.y - 0.02, uHalf.y + 1.0 ) );
      ln = max( ln, sbBand( p.x, w.x, -0.0015, 0.0015 ) );
      sbLine = ln; diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.80, 0.82, 0.82 ), ln ) * ( 1.0 - 0.85 * sbBand( p.y, w.y, -0.0016, 0.0016 ) ); // the two halves meet under the net`,
    rough: /* glsl */`
      float nv = saturate( normalize( cameraPosition - vWP ).y );
      roughnessFactor = mix( roughnessFactor, 0.26, pow( 1.0 - nv, 4.0 ) ) + ( sbNoise( vWP.xz * 5.0 ) - 0.5 ) * 0.06;`,
    normal: /* glsl */`
      vec2 p = vWP.xz; float px = max( length( dFdx( p ) ), length( dFdy( p ) ) ), k = 0.09 * ( 1.0 - smoothstep( 0.0005, 0.002, px ) );
      if ( k > 0.001 ) { vec2 q = p * 900.0; float a = sbNoise( q ); normal = normalize( normal + mat3( viewMatrix ) * vec3( a - sbNoise( q + vec2( 0.6, 0 ) ), 0.0, a - sbNoise( q + vec2( 0, 0.6 ) ) ) * k ); }`,
    light: /* glsl */`
      reflectedLight.indirectSpecular *= 0.3; reflectedLight.directSpecular *= 0.25;
      // Faint reflection of the net: dark mesh, light tape. Blurs with distance from the net foot.
      vec3 V = normalize( cameraPosition - vWP ), R = reflect( -V, vec3( 0, 1, 0 ) ); float t = -vWP.z / ( abs( R.z ) < 1e-4 ? 1e-4 : R.z );
      if ( t > 0.0 ) {
        float y = t * R.y, s = 0.004 + 0.10 * t, inX = 1.0 - smoothstep( uNet.x - s, uNet.x + s, abs( vWP.x + t * R.x ) );
        float body = ( 1.0 - smoothstep( uNet.y - s, uNet.y + s, y ) ) * inX, tape = inX * smoothstep( uNet.y - 0.014 - s, uNet.y - 0.007, y ) * ( 1.0 - smoothstep( uNet.y - 0.007, uNet.y + s, y ) ) * 0.014 / ( 0.014 + s );
        float F = 0.04 + 0.96 * pow( 1.0 - saturate( V.y ), 5.0 );
        reflectedLight.indirectSpecular *= 1.0 - 0.35 * body; reflectedLight.indirectSpecular += vec3( 0.3 ) * F * tape;
      }`,
  });
}

/** Net mesh. Thread coverage is integrated over the pixel, so far away it settles to an even veil. Local XY in metres. */
export function createNetMaterial(o: { color?: T.ColorRepresentation; cell?: number; thread?: number } = {}) {
  const m = new T.MeshStandardMaterial({ color: o.color ?? '#0c1622', roughness: 0.9, transparent: true, side: T.DoubleSide, depthWrite: false });
  m.forceSinglePass = true;
  return patch(m, 'net', {
    uniforms: { uCell: { value: new T.Vector2(o.cell ?? 0.0125, o.thread ?? 0.0017) } }, pars: 'uniform vec2 uCell;',
    color: /* glsl */`
      vec2 p = vLP.xy + 10.0, w = max( fwidth( vLP.xy ), 1e-5 );
      diffuseColor.a = 1.0 - ( 1.0 - sbThreads( p.x, w.x, uCell.x, uCell.y ) ) * ( 1.0 - sbThreads( p.y, w.y, uCell.x, uCell.y ) );`,
  });
}

/** Stretched fabric on the barrier boards: faint weave, stitched hem, soft tension folds, a darker foot. Works with a map. */
export function enhanceBarrier<M extends T.MeshStandardMaterial>(mat: M): M {
  return patch(mat, 'barrier', {
    color: /* glsl */`
      vec2 q = vec2( vWP.x + vWP.z, vWP.y ); float px = max( length( dFdx( q ) ), length( dFdy( q ) ) );
      diffuseColor.rgb *= 1.0 + ( sbNoise( q * vec2( 500.0, 700.0 ) ) - 0.5 ) * 0.25 * ( 1.0 - smoothstep( 0.0008, 0.003, px ) ) + ( sbNoise( q * vec2( 9.0, 1.6 ) ) - 0.5 ) * 0.12;
      diffuseColor.rgb *= mix( 0.55, 1.0, smoothstep( 0.0, 0.16, vWP.y ) );
      float hy = abs( vWP.y - 0.374 ) - 0.325, wy = fwidth( vWP.y ); diffuseColor.rgb *= 1.0 - 0.35 * sbBand( hy, wy, 0.0, 0.004 );`,
    normal: 'normal = sbBump( normal, -vViewPosition, sbNoise3( vWP * vec3( 2.6, 1.1, 2.6 ) ) * 0.03 );',
  });
}

// ---------------------------------------------------------------- stands
/** Shared by everything outside the barriers: glow from the court, ambient floor, and the half size of the lit area. */
export const STANDS = { uSpill: { value: new T.Color(0.52, 0.47, 0.42) }, uAmb: { value: new T.Color(0.12, 0.118, 0.12) }, uHaze: { value: new T.Color(0.020, 0.024, 0.028) }, uInner: { value: new T.Vector2(4.4, 7.2) } };
/**
 * Lighting for steps, walls and spectators: replaces the light rig with a glow from the court that dies with
 * distance. The colour (map, vertex or instance colour) and normal of the material are kept. The rig is optimised
 * away by the shader compiler, so this is cheap. people: true also mutes clothes and caps bright ones, so nobody in
 * the stands competes with the ball. A thin haze lifts the far rows and gives the hall depth.
 */
export function enhanceStands<M extends T.MeshStandardMaterial | T.MeshLambertMaterial>(mat: M, people = false): M {
  patch<T.Material>(mat, people ? 'people' : 'stands', {
    uniforms: STANDS as unknown as Record<string, T.IUniform>, pars: 'uniform vec3 uSpill, uAmb, uHaze; uniform vec2 uInner;',
    color: people ? /* glsl */`
      float l = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ); diffuseColor.rgb = mix( vec3( l ) * vec3( 1.03, 1.0, 0.96 ), diffuseColor.rgb, 0.62 ) / ( 1.0 + 1.6 * l );` : /* glsl */`
      diffuseColor.rgb *= 0.86 + 0.28 * sbNoise3( vWP * vec3( 1.7, 3.0, 1.7 ) );`,
    out: /* glsl */`
      vec3 N = inverseTransformDirection( normal, viewMatrix ), L = normalize( vec3( vWP.x * 0.25, 4.6, clamp( vWP.z, -3.0, 3.0 ) ) - vWP );
      float d = length( max( abs( vWP.xz ) - uInner, 0.0 ) ), fall = exp( -0.42 * d ), wrap = pow( saturate( dot( N, L ) * 0.7 + 0.3 ), 1.4 );
      outgoingLight = diffuseColor.rgb * ( uSpill * wrap * fall + uAmb * ( 0.6 + 0.4 * N.y ) * ( 0.35 + 0.65 * fall ) );
      outgoingLight = mix( outgoingLight, uHaze, 1.0 - exp( -0.03 * max( length( vViewPosition ) - 6.0, 0.0 ) ) );`,
  });
  return mat;
}

// ---------------------------------------------------------------- players and racket
/** Skin: slight mottling, sweat sheen and a warm edge where light falls away. */
export function enhanceSkin<M extends T.MeshStandardMaterial>(mat: M, hair?: T.Color): M {
  const m = patch(mat, 'skin', {
    uniforms: { uHair: { value: hair ?? new T.Color(0.02, 0.015, 0.01) } }, pars: 'uniform vec3 uHair; varying float vScalp;',
    color: /* glsl */`
      float m = sbNoise3( vLP * 55.0 ) - 0.5, f = sbNoise3( vLP * 260.0 ) - 0.5;
      diffuseColor.rgb *= 1.0 + vec3( 0.05, 0.09, 0.10 ) * m + 0.05 * f;
      // Fine short hairs thinning out past the hairline.
      float strand = sbNoise3( vec3( vLP.x * 900.0, vLP.y * 170.0, vLP.z * 420.0 ) ), root = smoothstep( 0.12, 0.95, vScalp * 1.15 + ( strand - 0.5 ) * 0.7 * step( 0.001, vScalp ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, uHair, root * 0.8 );
      diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.6, 0.48, 0.45 ), saturate( -vScalp ) );`,
    rough: /* glsl */`
      roughnessFactor = clamp( roughnessFactor + ( sbNoise3( vLP * 28.0 + 4.0 ) - 0.62 ) * 0.22, 0.34, 0.8 );`,
    light: /* glsl */`
      float nv = saturate( dot( normal, normalize( vViewPosition ) ) );
      float lit = saturate( dot( reflectedLight.directDiffuse, vec3( 0.3333 ) ) / max( dot( diffuseColor.rgb, vec3( 0.3333 ) ), 0.02 ) );
      // Light that enters the skin and comes back out next to a shadow edge: warm, but only there.
      reflectedLight.directDiffuse += diffuseColor.rgb * vec3( 0.16, 0.075, 0.05 ) * ( 1.0 - lit ) * ( 0.25 + lit * 2.4 );
      reflectedLight.indirectDiffuse *= vec3( 1.06, 1.0, 0.97 ) * ( 1.0 + 0.3 * pow( 1.0 - nv, 3.0 ) );`,
  });
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => { prev.call(m, s, r); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aScalp; varying float vScalp;').replace('#include <project_vertex>', '#include <project_vertex>\nvScalp = aScalp;'); };
  m.customProgramCacheKey = () => key + '|scalp'; return m;
}

/** Wet eye: slightly shaded under the upper lid, with the soft window of light every photographed eye has. */
export function enhanceEye<M extends T.MeshStandardMaterial>(mat: M): M {
  return patch(mat, 'eye', { color: 'diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) ), diffuseColor.rgb, 0.45 ) * mix( 0.66, 1.0, smoothstep( 0.5, 0.75, diffuseColor.r ) );', light: /* glsl */`
      vec3 sbV = normalize( vViewPosition ), sbR = reflect( -sbV, normal ), up = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
      float shade = 1.0 - 0.45 * smoothstep( 0.05, 0.75, dot( normal, up ) );
      reflectedLight.directDiffuse *= 0.62 * shade; reflectedLight.indirectDiffuse *= 1.25 * shade;
      reflectedLight.directSpecular *= 0.35;
      float glint = smoothstep( 0.965, 0.988, dot( sbR, normalize( up * 0.62 + vec3( 0.28, 0.0, 0.85 ) ) ) );
      reflectedLight.directSpecular += vec3( 0.85, 0.9, 0.95 ) * glint * 0.6;` });
}

/** Sports polyester: soft folds, fine knit up close, fuzz at the silhouette, almost no hard highlight. */
export function enhanceFabric<M extends T.MeshStandardMaterial>(mat: M): M {
  return patch(mat, 'fabric', {
    color: /* glsl */`
      float px = max( length( dFdx( vLP ) ), length( dFdy( vLP ) ) );
      float knit = ( sin( vLP.y * 3600.0 ) * sin( ( vLP.x + vLP.z ) * 2600.0 ) ) * ( 1.0 - smoothstep( 0.0003, 0.0009, px ) );
      diffuseColor.rgb *= 1.0 + 0.10 * knit + 0.07 * ( sbNoise3( vLP * vec3( 16.0, 7.0, 16.0 ) ) - 0.5 );`,
    normal: /* glsl */`
      vec3 q = vLP; float bend = sbNoise3( q * 6.0 ) * 1.6;
      float h = sbNoise3( vec3( q.x * 15.0 + bend, q.y * 8.0 + q.x * 7.0, q.z * 15.0 ) ) * 0.0075 + sbNoise3( q * vec3( 34.0, 20.0, 34.0 ) + bend ) * 0.0022;
      normal = sbBump( normal, -vViewPosition, h );`,
    light: /* glsl */`
      float nv = saturate( dot( normal, normalize( vViewPosition ) ) ), rim = pow( 1.0 - nv, 3.0 );
      reflectedLight.directDiffuse *= 1.0 + 0.45 * rim; reflectedLight.indirectDiffuse *= 1.0 + 0.7 * rim;
      reflectedLight.directSpecular *= 0.55; reflectedLight.indirectSpecular *= 0.6;`,
  });
}

/** Rubber sheet. Smooth sheets get an even gloss with ball marks, pips a dotted relief that fades with distance. */
export function enhanceRubber<M extends T.MeshStandardMaterial>(mat: M, o: { pips?: boolean } = {}): M {
  return patch(mat, o.pips ? 'pips' : 'rubber', {
    color: o.pips ? /* glsl */`
      vec2 q = vLP.xy / 0.0021; q.x += 0.5 * mod( floor( q.y ), 2.0 ); float px = max( length( dFdx( vLP.xy ) ), length( dFdy( vLP.xy ) ) );
      float dotp = 1.0 - smoothstep( 0.26, 0.40, length( fract( q ) - 0.5 ) );
      diffuseColor.rgb *= mix( 0.8, mix( 0.55, 1.12, dotp ), 1.0 - smoothstep( 0.0005, 0.0014, px ) );` : /* glsl */`
      diffuseColor.rgb *= 0.95 + 0.10 * sbNoise( vLP.xy * 60.0 );`,
    rough: o.pips ? 'roughnessFactor = 0.62;' : /* glsl */`
      float marks = smoothstep( 0.4, 0.95, sbNoise( vLP.xy * 34.0 ) ) * ( 1.0 - smoothstep( 0.02, 0.065, length( vLP.xy ) ) );
      roughnessFactor = 0.42 + 0.04 * sbNoise( vLP.xy * 140.0 ) + 0.08 * marks;`,
    light: 'reflectedLight.directSpecular *= 0.5; reflectedLight.indirectSpecular *= 0.55;',
  });
}

/** Ball: never darker than a set share of its own colour, so it reads in shadow and against the stands. */
export function enhanceBall<M extends T.MeshStandardMaterial>(mat: M, floor = 0.72): M {
  return patch(mat, 'ball', { uniforms: { uFloor: { value: floor } }, pars: 'uniform float uFloor;', out: 'outgoingLight = max( outgoingLight, diffuseColor.rgb * uFloor );' });
}

// ---------------------------------------------------------------- ball trail
/**
 * For the ribbon in main.ts: position plus RGBA colour, two vertices per point (even index one side, odd the other).
 * The side comes from gl_VertexID, so no extra attribute is needed. Normal blending: pale core, darker thin edge.
 */
export function createTrailMaterial() {
  return new T.ShaderMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
    vertexShader: /* glsl */`
      varying vec4 vCol; varying float vSide;
      void main() { vCol = color; vSide = float( gl_VertexID & 1 ) * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: /* glsl */`
      varying vec4 vCol; varying float vSide;
      void main() {
        float s = abs( vSide ), core = 1.0 - smoothstep( 0.0, 0.55, s ), edge = 1.0 - smoothstep( 0.45, 1.0, s );
        vec3 c = mix( vCol.rgb * 0.5, mix( vCol.rgb, vec3( 1.0, 0.97, 0.9 ), 0.35 ), core );
        gl_FragColor = vec4( c, min( 1.0, vCol.a * 1.5 ) * edge * ( 0.45 + 0.55 * core ) );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- post
export type Quality = 'high' | 'low';
export interface Post { render(dt?: number): void; resize(w: number, h: number, pixelRatio?: number): void; setQuality(q: Quality): void; dispose(): void; readonly quality: Quality; readonly settings: { ao: number; bloom: number; vignette: number; soften: number } }
/** Largest internal image, in pixels. Beyond it (4K, high DPI) the scene renders smaller and is scaled up. */
const MAX_PIXELS = 2560 * 1440 * 1.25;

const FS_VERT = 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const DEPTH = /* glsl */`
uniform sampler2D tDepth; uniform vec4 uCam; // near, far, tan half fov x, y
float viewZ( float d ) { return uCam.x * uCam.y / ( uCam.y - ( uCam.y - uCam.x ) * d ); }`;

/** Lights flagged with userData.highOnly = true only cast shadows in high quality. */
export function createPost(gl: T.WebGLRenderer, scene: T.Scene, cam: T.PerspectiveCamera): Post {
  gl.toneMapping = T.CustomToneMapping; gl.toneMappingExposure = 1; gl.outputColorSpace = T.SRGBColorSpace;
  const settings = { ao: 1, bloom: 0.10, vignette: 0.24, soften: 1 };
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const tri = new T.Mesh(geo); tri.frustumCulled = false;
  const fsScene = new T.Scene(), fsCam = new T.Camera(); fsScene.add(tri); fsScene.matrixWorldAutoUpdate = false;
  const mat = (fragmentShader: string, uniforms: Record<string, T.IUniform>, blending: T.Blending = T.NoBlending) => new T.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending });
  const U = <V>(value: V): T.IUniform<V> => ({ value });
  const uCam = U(new T.Vector4()), uCamW = U(new T.Matrix4()), tDepth = U<T.Texture | null>(null);

  // Horizon based ambient occlusion at half size. 3 slices of 2 x 4 steps, 4x4 rotation tile.
  const aoM = mat(/* glsl */`${DEPTH}
    uniform float uRadius;
    vec3 at( ivec2 c, vec2 size ) { c = clamp( c, ivec2( 0 ), ivec2( size ) - 1 ); float z = viewZ( texelFetch( tDepth, c, 0 ).r ); return vec3( ( ( vec2( c ) + 0.5 ) / size * 2.0 - 1.0 ) * uCam.zw * z, -z ); }
    void main() {
      vec2 size = vec2( textureSize( tDepth, 0 ) ); ivec2 h = ivec2( gl_FragCoord.xy ), c = h * 2; vec3 P = at( c, size );
      gl_FragColor = vec4( 1.0, -P.z, 0.0, 1.0 ); if ( -P.z > 13.0 ) return;
      vec3 l = P - at( c - ivec2( 1, 0 ), size ), r = at( c + ivec2( 1, 0 ), size ) - P, d = P - at( c - ivec2( 0, 1 ), size ), u = at( c + ivec2( 0, 1 ), size ) - P;
      vec3 N = normalize( cross( abs( l.z ) < abs( r.z ) ? l : r, abs( d.z ) < abs( u.z ) ? d : u ) ), V = normalize( -P );
      P += N * 0.0015 * -P.z;
      float rp = min( uRadius * size.y / ( 2.0 * uCam.w * -P.z ), size.y * 0.16 ), vis = 0.0;
      int hx = h.x & 3, hy = h.y & 3; float j = float( ( ( hx + hy ) & 3 ) * 4 + hx ) / 16.0, k = float( ( hy - hx ) & 3 ) * 0.25 + 0.125;
      for ( int i = 0; i < 3; i ++ ) {
        float a = ( float( i ) + j ) * PI / 3.0; vec2 w = vec2( cos( a ), sin( a ) );
        vec3 D = vec3( w, 0.0 ), O = D - dot( D, V ) * V, A = normalize( cross( O, V ) ), pN = N - A * dot( N, A );
        float ln = max( length( pN ), 1e-4 ), cn = clamp( dot( pN, V ) / ln, 0.0, 1.0 ), n = sign( dot( O, pN ) ) * acos( cn );
        float c0 = cos( n - PI * 0.5 ), c1 = cos( n + PI * 0.5 ), l0 = c0, l1 = c1;
        for ( int s = 0; s < 4; s ++ ) {
          float q = ( float( s ) + k ) / 4.0; vec2 o = w * max( q * q * rp, 2.0 + float( s ) * 2.0 );
          vec3 a0 = at( c - ivec2( round( o ) ), size ) - P, a1 = at( c + ivec2( round( o ) ), size ) - P; float d0 = length( a0 ), d1 = length( a1 );
          c0 = max( c0, mix( l0, dot( a0, V ) / d0, 1.0 - smoothstep( 0.4, 1.0, d0 / uRadius ) ) ); c1 = max( c1, mix( l1, dot( a1, V ) / d1, 1.0 - smoothstep( 0.4, 1.0, d1 / uRadius ) ) );
        }
        float h0 = n + max( -acos( clamp( c0, -1.0, 1.0 ) ) - n, -PI * 0.5 ), h1 = n + min( acos( clamp( c1, -1.0, 1.0 ) ) - n, PI * 0.5 );
        vis += ln * 0.25 * ( cn + 2.0 * h0 * sin( n ) - cos( 2.0 * h0 - n ) + cn + 2.0 * h1 * sin( n ) - cos( 2.0 * h1 - n ) );
      }
      gl_FragColor.r = mix( clamp( vis / 3.0, 0.0, 1.0 ), 1.0, smoothstep( 10.0, 13.0, -P.z ) );
    }`.replace('uniform sampler2D tDepth', '#include <common>\nuniform sampler2D tDepth'), { tDepth, uCam, uRadius: U(0.34) });
  // One 4x4 depth aware box: exactly removes the rotation tile.
  const blurM = mat(/* glsl */`uniform sampler2D tAO;
    void main() { ivec2 c = ivec2( gl_FragCoord.xy ), m = textureSize( tAO, 0 ) - 1; float z = texelFetch( tAO, c, 0 ).g, s = 0.0, w = 0.0;
      for ( int y = -2; y < 2; y ++ ) for ( int x = -2; x < 2; x ++ ) { vec2 t = texelFetch( tAO, clamp( c + ivec2( x, y ), ivec2( 0 ), m ), 0 ).rg; float k = max( 0.0, 1.0 - abs( t.g - z ) / ( 0.02 * z ) ) + 1e-4; s += t.r * k; w += k; }
      gl_FragColor = vec4( s / w, z, 0.0, 1.0 ); }`, { tAO: U<T.Texture | null>(null) });
  // Bloom: only what is brighter than white paint, gathered over whole 4x4 blocks so a small ball never flickers.
  const pickM = mat(/* glsl */`uniform sampler2D tSrc; uniform vec2 uPx;
    vec3 g( vec2 o ) { vec3 c = min( texture( tSrc, gl_FragCoord.xy * uPx * 4.0 + o * uPx ).rgb, vec3( 8.0 ) ); float p = max( c.r, max( c.g, c.b ) ); return c * max( p - 1.25, 0.0 ) / max( p, 1e-4 ); }
    void main() { gl_FragColor = vec4( ( g( vec2( -1, -1 ) ) + g( vec2( 1, -1 ) ) + g( vec2( -1, 1 ) ) + g( vec2( 1, 1 ) ) ) * 0.25, 1.0 ); }`, { tSrc: U<T.Texture | null>(null), uPx: U(new T.Vector2()) });
  const downM = mat(/* glsl */`uniform sampler2D tSrc; void main() { vec2 p = 1.0 / vec2( textureSize( tSrc, 0 ) ), u = gl_FragCoord.xy * p * 2.0;
      gl_FragColor = vec4( ( texture( tSrc, u + p * vec2( -1, -1 ) ) + texture( tSrc, u + p * vec2( 1, -1 ) ) + texture( tSrc, u + p * vec2( -1, 1 ) ) + texture( tSrc, u + p * vec2( 1, 1 ) ) ).rgb * 0.25, 1.0 ); }`, { tSrc: U<T.Texture | null>(null) });
  const upM = mat(/* glsl */`uniform sampler2D tSrc; uniform vec2 uOut; void main() { vec2 p = 1.0 / vec2( textureSize( tSrc, 0 ) ), u = gl_FragCoord.xy / uOut; vec3 s = texture( tSrc, u ).rgb * 4.0;
      for ( int i = 0; i < 4; i ++ ) { vec2 d = i == 0 ? vec2( 1, 0 ) : i == 1 ? vec2( -1, 0 ) : i == 2 ? vec2( 0, 1 ) : vec2( 0, -1 ); s += texture( tSrc, u + d * p ).rgb * 2.0; }
      s += texture( tSrc, u + p ).rgb + texture( tSrc, u - p ).rgb + texture( tSrc, u + p * vec2( 1, -1 ) ).rgb + texture( tSrc, u + p * vec2( -1, 1 ) ).rgb; gl_FragColor = vec4( s / 16.0, 1.0 ); }`, { tSrc: U<T.Texture | null>(null), uOut: U(new T.Vector2()) }, T.AdditiveBlending);
  const outM = mat(/* glsl */`${DEPTH}${TONE}
    uniform sampler2D tSrc, tAO, tBloom; uniform vec2 uOut; uniform mat4 uCamW; uniform vec4 uAmt; uniform vec2 uGrade; // uAmt: ao, bloom, vignette, soften. uGrade: exposure, dither seed
    float hash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
    void main() {
      vec2 uv = gl_FragCoord.xy / uOut; float z = viewZ( texture( tDepth, uv ).r ); vec3 c = texture( tSrc, uv ).rgb;
      // Upsample AO against depth so it never leaks over an outline.
      vec2 as = vec2( textureSize( tAO, 0 ) ), q = uv * as - 0.25, f = fract( q ); ivec2 b = ivec2( floor( q ) ); float ao = 0.0, w = 0.0;
      for ( int i = 0; i < 4; i ++ ) { ivec2 o = ivec2( i & 1, i >> 1 ); vec2 t = texelFetch( tAO, clamp( b + o, ivec2( 0 ), ivec2( as ) - 1 ), 0 ).rg; float k = ( o.x == 1 ? f.x : 1.0 - f.x ) * ( o.y == 1 ? f.y : 1.0 - f.y ) * max( 0.0, 1.0 - abs( t.g - z ) / ( 0.03 * z ) ) + 1e-4; ao += t.r * k; w += k; }
      ao = mix( 1.0, ao / w, uAmt.x );
      vec3 P = ( uCamW * vec4( ( uv * 2.0 - 1.0 ) * uCam.zw * z, -z, 1.0 ) ).xyz;
      float outside = max( abs( P.x ) - 4.6, abs( P.z ) - 7.6 );
      if ( outside > 0.0 && uAmt.w > 0.0 ) { // the stands sit just out of focus; play is never sampled into them
        float r = uAmt.w * min( 1.0 + outside * 0.45, 2.6 ) * uOut.y / 1440.0, n = 1.0; vec2 px = r / uOut;
        for ( int i = 0; i < 10; i ++ ) { float a = float( i ) * 2.39996, l = sqrt( ( float( i ) + 1.0 ) / 10.0 ) * 1.6; vec2 u = uv + vec2( cos( a ), sin( a ) ) * l * px; float k = step( z * 0.8, viewZ( texture( tDepth, u ).r ) ); c += texture( tSrc, u ).rgb * k; n += k; }
        c /= n; }
      float lum = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
      ao = mix( ao, 1.0, smoothstep( 0.8, 1.4, lum ) );
      c *= mix( vec3( ao ), vec3( 1.0 ), ( 1.0 - ao ) * 0.35 * c / ( c + 0.25 ) ); // coloured bounce in the creases
      c += texture( tBloom, uv ).rgb * uAmt.y;
      vec2 v = ( uv - 0.5 ) * vec2( min( uOut.x / uOut.y, 1.9 ), 1.0 ); c *= 1.0 - uAmt.z * smoothstep( 0.25, 1.1, dot( v, v ) * 1.35 );
      c = sbTone( c, uGrade.x );
      c = mix( c * 12.92, 1.055 * pow( max( c, 0.0 ), vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) );
      c += ( hash( gl_FragCoord.xy + uGrade.y ) + hash( gl_FragCoord.xy + uGrade.y + 57.3 ) - 1.0 ) / 255.0; // hides banding in the dark hall
      gl_FragColor = vec4( c, 1.0 );
    }`, { tDepth, uCam, uCamW, tSrc: U<T.Texture | null>(null), tAO: U<T.Texture | null>(null), tBloom: U<T.Texture | null>(null), uOut: U(new T.Vector2()), uAmt: U(new T.Vector4()), uGrade: U(new T.Vector2(1, 0)) });

  let quality: Quality = 'high', w = 0, h = 0, seed = 0;
  let main: T.WebGLRenderTarget | null = null, ao: T.WebGLRenderTarget[] = [], bl: T.WebGLRenderTarget[] = [];
  const free = () => { main?.depthTexture?.dispose(); main?.dispose(); ao.concat(bl).forEach((t) => t.dispose()); main = null; ao = []; bl = []; };
  const alloc = () => {
    free(); if (quality === 'low' || !w || !h) return;
    const rt = (x: number, y: number, format: T.PixelFormat, filter: T.MagnificationTextureFilter) => new T.WebGLRenderTarget(Math.max(1, Math.ceil(x)), Math.max(1, Math.ceil(y)), { type: T.HalfFloatType, format, minFilter: filter, magFilter: filter, depthBuffer: false });
    main = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples: 4, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
    main.depthTexture = new T.DepthTexture(w, h); main.depthTexture.minFilter = main.depthTexture.magFilter = T.NearestFilter;
    ao = [0, 1].map(() => rt(w / 2, h / 2, T.RGFormat, T.NearestFilter));
    bl = [4, 8, 16, 32].map((d) => rt(w / d, h / d, T.RGBAFormat, T.LinearFilter));
  };
  const pass = (m: T.ShaderMaterial, target: T.WebGLRenderTarget | null) => { tri.material = m; gl.setRenderTarget(target); gl.render(fsScene, fsCam); };

  return {
    get quality() { return quality; }, settings,
    resize(cw, ch, pr = 1) {
      const k = Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(1, cw * ch * pr * pr))), nw = Math.max(2, Math.floor(cw * pr * k)), nh = Math.max(2, Math.floor(ch * pr * k));
      if (nw === w && nh === h) return; w = nw; h = nh; alloc();
    },
    setQuality(q) {
      if (q !== quality) { quality = q; alloc(); }
      scene.traverse((o) => { const l = o as T.SpotLight; if (l.isLight && l.userData.highOnly) l.castShadow = q === 'high'; });
    },
    render() {
      if (quality === 'low') { gl.setRenderTarget(null); gl.render(scene, cam); return; }
      if (!main) { const s = gl.getDrawingBufferSize(new T.Vector2()); this.resize(s.x, s.y, 1); if (!main) alloc(); }
      const m = main!, auto = gl.autoClear;
      gl.setRenderTarget(m); gl.render(scene, cam);
      const ty = Math.tan(T.MathUtils.degToRad(cam.fov) / 2) / cam.zoom; uCam.value.set(cam.near, cam.far, ty * cam.aspect, ty); uCamW.value.copy(cam.matrixWorld); tDepth.value = m.depthTexture;
      gl.autoClear = false;
      pass(aoM, ao[0]); blurM.uniforms.tAO.value = ao[0].texture; pass(blurM, ao[1]);
      pickM.uniforms.tSrc.value = m.texture; pickM.uniforms.uPx.value.set(1 / w, 1 / h); pass(pickM, bl[0]);
      for (let i = 1; i < bl.length; i++) { downM.uniforms.tSrc.value = bl[i - 1].texture; pass(downM, bl[i]); }
      for (let i = bl.length - 1; i > 0; i--) { upM.uniforms.tSrc.value = bl[i].texture; upM.uniforms.uOut.value.set(bl[i - 1].width, bl[i - 1].height); pass(upM, bl[i - 1]); }
      const u = outM.uniforms; u.tSrc.value = m.texture; u.tAO.value = ao[1].texture; u.tBloom.value = bl[0].texture; gl.getDrawingBufferSize(u.uOut.value); u.uAmt.value.set(settings.ao, settings.bloom, settings.vignette, settings.soften); u.uGrade.value.set(gl.toneMappingExposure, seed = (seed + 17.7) % 511);
      pass(outM, null); gl.autoClear = auto;
    },
    dispose() { free(); w = h = 0; geo.dispose(); [aoM, blurM, pickM, downM, upM, outM].forEach((m) => m.dispose()); },
  };
}
