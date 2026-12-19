// The roommates as real people: sculpted bodies skinned to a skeleton, with clothes, hair, faces and (for Angelo) armor.
// Geometry is built once per look and cached; every fighter gets its own skeleton and materials.
import * as THREE from 'three';
import { sculpt, Strands, clamp, mix, sstep, smin, smax, scut, sph, ell, cone, along, rbox, creases, noise } from './sdf.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------- material ----------
// One shader for everything on a person. uDet picks the surface: face, skin, cotton, denim, plaid, leopard, nylon, suit, metal, hair.
const DET = { none: 0, face: 1, skin: 2, cotton: 3, denim: 4, plaid: 5, leopard: 6, nylon: 7, suit: 8, metal: 9, hair: 10, shoe: 11, knit: 12 };
const GLSL = `
uniform float uRim, uFlash; uniform vec3 uRimCol; uniform int uDet; uniform vec3 uC2, uC3; uniform vec4 uFace; varying vec3 vBP;
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ return vn(p)*.5+vn(p*2.03)*.27+vn(p*4.1)*.15+vn(p*8.3)*.08; }
float ellm(vec2 p, vec2 c, vec2 r, float s){ return 1.-smoothstep(1.-s,1.+s,length((p-c)/r)); }
float detH(vec3 p){
  if(uDet==1||uDet==2) return vn(p*900.)*.00010+fbm(p*160.)*.00028;
  if(uDet==3) return vn(p*900.)*.00009;
  if(uDet==4) return sin((p.x+p.y+p.z)*2400.)*.00004;
  if(uDet==5) return vn(p*700.)*.00010;
  if(uDet==6) return vn(p*vec3(420.,160.,420.))*.0012+fbm(p*22.)*.005;
  if(uDet==7) return vn(p*vec3(160.,90.,160.))*.0005;
  if(uDet==8){ vec2 q=vec2(atan(p.x,p.z)*.16,p.y)*95.; q.x+=mod(floor(q.y),2.)*.5; vec2 g=abs(fract(q)-.5); return smoothstep(.5,.36,max(g.x,g.y))*.0012; }
  if(uDet==9) return vn(p*vec3(60.,900.,60.))*.00005+fbm(p*14.)*.0006;
  if(uDet==10) return vn(p*vec3(1100.,240.,1100.))*.0006;
  if(uDet==11) return fbm(p*50.)*.0015;
  if(uDet==12) return (sin(atan(p.x,p.z)*90.)*.5+.5)*.0016+sin(p.y*700.)*.0003;
  return 0.; }
vec3 bumpN(vec3 N, vec3 P, float h){ vec3 dx=dFdx(P), dy=dFdy(P); vec3 r1=cross(dy,N), r2=cross(N,dx); float d=dot(dx,r1);
  vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2); return normalize(abs(d)*N-g); }
`;
const COLOR = `
{ vec3 p=vBP; vec3 c=diffuseColor.rgb;
  if(uDet==1){ float ax=abs(p.x), front=smoothstep(.03,.07,p.z);
    // uFace: x stubble, y mustache and goatee, z lip fullness, w brow weight
    c*=.90+.20*fbm(p*55.);
    c=mix(c,c*vec3(1.12,.80,.76),front*(ellm(vec2(ax,p.y),vec2(.044,.104),vec2(.022,.020),.9)*.55+ellm(vec2(ax,p.y),vec2(0.,.104),vec2(.016,.012),.8)*.45));
    c*=1.-.22*ellm(vec2(ax,p.y),vec2(.031,.127),vec2(.018,.007),.8)*front;
    float st=smoothstep(.100,.070,p.y+max(0.,ax-.030)*-.6)*smoothstep(-.012,.02,p.z)*smoothstep(-.005,.02,p.y);
    float dots=smoothstep(.45,.75,vn(p*1500.));
    c=mix(c,uC2*.9,st*uFace.x*(.35+.65*dots));
    float mu=(1.-smoothstep(.0048,.0075,abs(p.y-(.0862-ax*.18))))*(1.-smoothstep(.022,.030,ax));
    float go=ellm(vec2(ax,p.y),vec2(0.,.045),vec2(.017,.013),.4)+(1.-smoothstep(.0025,.005,abs(ax-(.0275+(.062-p.y)*.1))))*smoothstep(.034,.045,p.y)*smoothstep(.086,.078,p.y);
    c=mix(c,uC2,clamp((mu+go)*uFace.y,0.,1.)*front*(.72+.28*vn(p*1300.)));
    float up=ellm(vec2(ax,p.y),vec2(.0,.0752+.0012*cos(ax*260.)),vec2(.0235,.0052*uFace.z),.28), lo=ellm(vec2(ax,p.y),vec2(0.,.0655),vec2(.0205,.0062*uFace.z),.3);
    c=mix(c,uC3,max(up,lo)*.8*front);
    c=mix(c,uC3*.22,(1.-smoothstep(.0006,.0017,abs(p.y-(.0706+ax*ax*2.6))))*(1.-smoothstep(.021,.0255,ax))*front);
    float by=ax<.040?.1555+(ax-.014)*.22:.1612-(ax-.040)*.30, bt=.0046*uFace.w*(1.-smoothstep(.030,.056,ax)*.7);
    float br=(1.-smoothstep(bt*.6,bt*1.25,abs(p.y-by)))*smoothstep(.010,.016,ax)*(1.-smoothstep(.050,.056,ax));
    c=mix(c,uC2,br*front*(.62+.38*vn(p*vec3(1500.,500.,900.))));
    float e=length(vec2(ax-.0315,p.y-.137)/vec2(.0150,.0075));
    c=mix(c,uC2*.35,(1.-smoothstep(.0,.30,abs(e-1.02)))*(p.y>.137?.9:.35)*front);
  } else if(uDet==2){ c*=.90+.20*fbm(p*40.); }
  else if(uDet==3){ c*=.93+.12*fbm(p*300.); }
  else if(uDet==4){ float w=fbm(p*12.); c*=.80+.35*w+.10*sin((p.x+p.y+p.z)*2400.); c=mix(c,c*1.35,smoothstep(.08,.0,abs(p.y-.62))*.5*smoothstep(.0,.08,p.z)); }
  else if(uDet==5){ vec2 q=p.xy*vec2(1.,1.)+vec2(p.z*.6,0.); vec2 b=smoothstep(.42,.46,abs(fract(q*11.)-.5)*2.); float a=(b.x+b.y)*.5; c=mix(c,uC2,a); vec2 l=1.-smoothstep(.02,.05,abs(fract(q*11.+.25)-.5)); c=mix(c,uC3,max(l.x,l.y)*.45); c*=.9+.2*fbm(p*200.); }
  else if(uDet==6){ vec3 q=p*24.; q+=fbm(p*30.)*.8; vec3 i=floor(q); float d=9.; for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){ vec3 o=vec3(x,y,z); vec3 r=o+vec3(h31(i+o),h31(i+o+7.1),h31(i+o+13.7))-fract(q); d=min(d,length(r)); } float ring=smoothstep(.16,.24,d)*smoothstep(.46,.36,d); c=mix(c,uC2,ring*.9); c=mix(c,uC3,smoothstep(.24,.12,d)*.5); c*=.85+.3*vn(p*vec3(400.,150.,400.)); }
  else if(uDet==8){ c*=.85+.3*fbm(p*60.); }
  else if(uDet==9){ float w=fbm(p*9.); c*=.90+.18*w; c=mix(c,vec3(.55),smoothstep(.74,.80,fbm(p*vec3(60.,130.,60.)))*.14); }
  else if(uDet==10){ c*=.7+.6*vn(p*vec3(900.,160.,900.)); }
  else if(uDet==11){ c=mix(c,uC2,1.-smoothstep(.026,.030,p.y)); c*=.92+.14*fbm(p*120.); }
  else if(uDet==12){ c*=.75+.4*(sin(atan(p.x,p.z)*90.)*.5+.5); }
  diffuseColor.rgb=c; }
`;
function mat(fx, color, det = 'none', o = {}) {
  const P = { color, roughness: o.rough ?? .8, metalness: o.metal ?? 0, vertexColors: true, envMapIntensity: o.env ?? .8, emissive: o.emissive ?? '#000', emissiveIntensity: o.ei ?? 1, transparent: !!o.transparent, opacity: o.opacity ?? 1 };
  const m = o.coat ? new THREE.MeshPhysicalMaterial({ ...P, clearcoat: o.coat, clearcoatRoughness: .12 }) : new THREE.MeshStandardMaterial(P);
  const u = { uDet: { value: DET[det] }, uC2: { value: new THREE.Color(o.c2 ?? '#222') }, uC3: { value: new THREE.Color(o.c3 ?? '#888') }, uFace: { value: new THREE.Vector4(...(o.face ?? [0, 0, 1, 1])) } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u, { uRim: fx.rim, uFlash: fx.flash, uRimCol: fx.rimCol });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP=position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + COLOR)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float far=smoothstep(14.,4.,length(vViewPosition)); if(uDet>0&&far>.01) normal=bumpN(normal,-vViewPosition,detH(vBP)*far); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float fr=pow(1.-clamp(dot(normalize(normal),normalize(vViewPosition)),0.,1.),3.);
          if(uDet==1||uDet==2) totalEmissiveRadiance+=diffuseColor.rgb*vec3(.20,.06,.035)*(.4+fr*1.6);
          if(uDet>=3&&uDet<=7) totalEmissiveRadiance+=diffuseColor.rgb*fr*.16;
          totalEmissiveRadiance+=uRimCol*fr*fr*uRim*(uDet==10?.06:uDet==1?.15:.7)*.7+vec3(uFlash)*vec3(1.,.32,.18)*(.07+fr*1.1); }`);
  };
  m.customProgramCacheKey = () => 'person' + (o.coat ? 'P' : 'S');
  m.userData.u = u; return m;
}

// ---------- skeleton layout (metres, hero faces +z, arms held out at BIND so armpits stay clean) ----------
const J = { hipY: .95, hipX: .098, thigh: .43, shin: .42, shY: 1.418, shX: .176, up: .285, fore: .255, headY: 1.532 };
const BIND = .50;
const bones = ['hips', 'torso', 'head', 'aL', 'fL', 'hL', 'aR', 'fR', 'hR', 'tL', 'sL', 'ftL', 'tR', 'sR', 'ftR'];
const layout = w => { // joint positions in bind pose for shoulder width factor w (right side; mirror x for left)
  const sx = J.shX * w, s = Math.sin(BIND), c = Math.cos(BIND);
  const S = [sx, J.shY, -.005], E = [sx + s * J.up, J.shY - c * J.up, -.005], Wr = [sx + s * (J.up + J.fore), J.shY - c * (J.up + J.fore), -.005];
  const H = [J.hipX, .93, 0], K = [J.hipX, .93 - J.thigh, 0], A = [J.hipX, .93 - J.thigh - J.shin, 0];
  return { S, E, W: Wr, H, K, A, s, c };
};

// ---------- anatomy fields (x mirrored with |x|) ----------
const torsoF = (b, L) => (x, y, z) => {
  const w = b.w, g = b.g; x = Math.abs(x);
  let d = ell(x, y, z, 0, 1.30, -.004, .151 * w, .185, .104 * g);
  d = smin(d, cone(x, y, z, 0, 1.432, -.014, L.S[0] - .040, 1.408, -.010, .066, .052), .06);
  d = smin(d, ell(x, y, z, 0, 1.10, 0, .132 * g * (w * .5 + .5), .17, .090 * g), .07);
  d = smin(d, ell(x, y, z, 0, .955, -.006, .150 * g, .105, .104 * g), .06);
  d = smin(d, ell(x, y, z, .070 * w, 1.345, .062 * g, .074 * w, .056, .042), .035); // chest
  d = smin(d, ell(x, y, z, .095 * w, 1.33, -.070, .070, .10, .035), .05); // shoulder blades
  d = smin(d, cone(x, y, z, .02, 1.515, -.025, .135 * w, 1.452, -.015, .036, .034), .04); // traps
  return d;
};
const armF = (b, L, fat = 0) => (x, y, z) => {
  x = Math.abs(x); const m = b.m, { S, E, W } = L;
  let d = cone(x, y, z, ...S, ...E, .047 * m + fat, .040 * m + fat);
  d = smin(d, ell(x, y, z, S[0] + .004, S[1] - .006, S[2], .053 * m + fat * .8, .058 * m + fat * .8, .054 * m + fat), .05);
  const bx = mix(S[0], E[0], .55), by = mix(S[1], E[1], .55);
  d = smin(d, sph(x, y, z, bx, by, .012, .033 * m + fat), .06); // biceps
  d = smin(d, cone(x, y, z, ...E, ...W, .041 * m + fat, .027 * m + fat), .02);
  d = smin(d, sph(x, y, z, mix(E[0], W[0], .25), mix(E[1], W[1], .25), .002, .039 * m + fat), .06); // forearm
  return d;
};
const legF = (b, L, fat = 0) => (x, y, z) => {
  x = Math.abs(x); const m = b.m, { H, K, A } = L;
  let d = cone(x, y, z, H[0] - .006, H[1] - .02, H[2], ...K, .083 * m + fat, .054 * m + fat);
  d = smin(d, cone(x, y, z, ...K, ...A, .052 * m + fat, .036 * m + fat), .03);
  d = smin(d, ell(x, y, z, K[0], K[1] - .13, -.020, .050 * m + fat, .11, .050 * m + fat), .03); // calf
  d = smin(d, ell(x, y, z, .074, .925, -.058, .080, .085, .064), .05); // seat
  return d;
};
// soft folds that gather where cloth does
const folds = (x, y, z, f = 1) => .5 - creases(x * f, y * f, z * f + (x > 0 ? 3 : 0));

// ---------- head (local to the head bone; chin about .03, crown about .27) ----------
const headF = h => (x, y, z) => {
  const sx = x; x = Math.abs(x); const j = h.jaw, n = h.nose;
  let d = ell(x, y, z, 0, .176, -.016, .0765, .090, .097);
  d = smin(d, ell(x, y, z, 0, .118, .026, .0600, .080, .064), .03);
  d = smin(d, ell(x, y, z, 0, .070, .030, .050 * j, .040, .052), .028);
  d = smin(d, sph(x, y, z, .043 * j, .078, .006, .021), .03);
  d = smin(d, ell(x, y, z, 0, .0405, .068, .021 * j, .017, .018), .022);
  d = smin(d, sph(x, y, z, .043, .1125, .055, .021), .022);
  d = smin(d, cone(x, y, z, 0, .156, .0805, .038, .158, .0700, .0125, .0095), .016);
  d = scut(d, sph(x, y, z, .0325, .136, .1000, .0195), .016);
  d = smin(d, cone(x, y, z, 0, .146, .0855, 0, .108, .1040, .0068, .0095 * n), .012);
  d = smin(d, ell(x, y, z, 0, .1035, .1035, .0120 * n, .0098, .0115), .008);
  d = smin(d, ell(x, y, z, .0120 * n, .1005, .0945, .0080, .0072, .0100), .006);
  d = scut(d, sph(x, y, z, .0075 * n, .0950, .0990, .0032), .003);
  // eyelids: a shell over the eyeball with an almond opening
  let lid = sph(x, y, z, .0315, .137, .0700, .0160);
  const ox = (x - .0315) / .0148, open = .0036 * (1 - ox * ox);
  lid = scut(lid, Math.max(Math.abs(y - .1364) - Math.max(open, -.004), .070 - z), .0022);
  d = smin(d, lid, .005);
  d = scut(d, Math.max(sph(x, y, z, .0315, .137, .0700, .0190), Math.abs(y - .1364) - Math.max(open, -.004), .066 - z), .0015);
  // mouth
  d = smin(d, ell(x, y, z, 0, .0690, .0770, .030, .019, .014), .014);
  d = smin(d, ell(x, y, z, 0, .0755, .0865, .0215, .0046 * h.lip, .0075), .005);
  d = smin(d, ell(x, y, z, 0, .0655, .0860, .0185, .0056 * h.lip, .0078), .005);
  d = scut(d, cone(x, y, z, 0, .0705, .0960, .023, .0712, .0880, .0017, .0010), .003);
  // ears
  let ear = ell(x, y, z, .0785, .126, -.010, .0100, .0300, .0185); ear = scut(ear, ell(x, y, z, .0880, .128, -.006, .0085, .0200, .0115), .005);
  d = smin(d, ear, .007);
  d = smin(d, cone(x, y, z, 0, .085, -.022, 0, -.07, -.034, .050 * h.neck, .056 * h.neck), .025);
  return d;
};
const hairline = (x, y, z) => { // >0 where hair grows
  const ax = Math.abs(x), low = mix(.082, .152, sstep(-.075, -.025, z)) - (ax > .05 && z > .002 && z < .026 ? .030 : 0);
  const brow = .2135 - (ax / .075) ** 4 * .012, edge = .036 - sstep(.17, .13, y) * .012;
  return Math.min(y - low, Math.max(y - brow, edge - z));
};
const scalpPoint = (rng, minUp = -.2) => { // random point on the skull where hair grows
  for (;;) {
    const u = rng() * Math.PI * 2, v = mix(minUp, 1, rng()), r = Math.sqrt(1 - v * v), n = V(Math.sin(u) * r, v, Math.cos(u) * r);
    const p = V(n.x * .0775, .176 + n.y * .091, -.016 + n.z * .098); if (hairline(p.x, p.y, p.z) > 0) return { p, n: V(n.x / .0775, n.y / .091, n.z / .098).normalize() };
  }
};
const rngOf = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ---------- hands and feet (local to their bone, pointing down) ----------
const handF = (side, m, fist) => (x, y, z) => { // palm faces the thigh; side = +1 for x>0
  x *= side; const cu = fist ? 1 : .42;
  let d = rbox(x, y, z, .002, -.048, .002, .0135 * m, .042, .037 * m, .013);
  d = smin(d, cone(x, y, z, 0, .030, 0, 0, -.020, 0, .0260 * m, .0240 * m), .02);
  for (let i = 0; i < 4; i++) {
    const fz = (.029 - i * .0188) * m, L = [.072, .082, .077, .060][i] * .52, r = .0088 * m, a = cu * .9 + i * .05, b = a + cu * 1.35;
    const kx = -Math.sin(a) * L, ky = -.086 - Math.cos(a) * L;
    let f = cone(x, y, z, .002, -.084, fz, kx, ky, fz, r * 1.04, r * .95);
    f = smin(f, cone(x, y, z, kx, ky, fz, kx - Math.sin(b) * L * .95, ky - Math.cos(b) * L * .95, fz, r * .95, r * .8), .004);
    d = smin(d, f, .006);
  }
  let t = cone(x, y, z, 0, -.022, .030 * m, -.012, -.056, .052 * m, .0125, .0108); t = smin(t, cone(x, y, z, -.012, -.056, .052 * m, -.020, -.086, .050 * m, .0105, .0085), .005);
  return smin(d, t, .012);
};
const shoeF = boot => (x, y, z) => { // bone at the ankle (y .08 above ground)
  y += .08; let d = ell(x, y, z, 0, .040, .128, .043, .030, .074);
  d = smin(d, rbox(x, y, z, 0, .044, .045, .038, .034, .098, .026), .03);
  d = smin(d, ell(x, y, z, 0, .060, -.035, .039, .052, .048), .03);
  d = smin(d, cone(x, y, z, 0, .085, -.008, 0, boot ? .145 : .115, -.006, .044, boot ? .042 : .044), .03);
  let sole = rbox(x, y, z, 0, .014, .058, .046, .016, .142, .013); sole = Math.max(sole, Math.hypot(x / .052, (z - .058) / .150) > 1 ? (Math.hypot(x / .052, (z - .058) / .150) - 1) * .05 : -1);
  return Math.max(smin(d, sole, .006), -y + .001);
};

// ---------- looks ----------
// b: body build (w shoulders, g girth, m muscle). h: head shape. tone etc: colors.
export const LOOKS = {
  tre: { b: { w: 1.09, g: 1.08, m: 1.13 }, h: { jaw: 1.10, nose: 1.28, lip: 1.45, neck: 1.14 }, skin: '#7a4a2e', hair: '#17110f', lip: '#6b3430', iris: '#3a2212', face: [.25, .95, 1.35, 1.15], hairStyle: 'dreads', scale: 1.06 },
  ryan: { b: { w: 1.0, g: .97, m: .98 }, h: { jaw: .98, nose: 1.0, lip: 1.0, neck: .97 }, skin: '#d9a07e', hair: '#2c1c14', lip: '#b0645a', iris: '#5a3a1e', face: [.22, 0, 1, 1.05], hairStyle: 'curls', scale: 1.0 },
  ethan: { b: { w: 1.02, g: .99, m: 1.0 }, h: { jaw: 1.02, nose: 1.0, lip: .95, neck: 1.0 }, skin: '#dda684', hair: '#5a3a22', lip: '#b56a5e', iris: '#4b6a7a', face: [.30, 0, .95, 1], hairStyle: 'spikes', scale: 1.0 },
  angelo: { b: { w: 1.07, g: 1.02, m: 1.06 }, h: { jaw: 1.06, nose: 1.05, lip: 1.0, neck: 1.06 }, skin: '#d39b78', hair: '#24170f', lip: '#a85c50', iris: '#3d2614', face: [.55, 0, 1, 1.2], hairStyle: 'messy', scale: 1.04 },
  nineteen: { b: { w: .90, g: .88, m: .84 }, h: { jaw: .88, nose: .88, lip: 1.2, neck: .84 }, skin: '#b87f5a', hair: '#1c1210', lip: '#a84e4e', iris: '#3d2614', face: [0, 0, 1.15, .8], hairStyle: 'pony', scale: .98 },
};
// clothes: Gold then Black. Each outfit lists colors; `cut` picks the pattern pieces.
const OUTFITS = {
  tre: [{ cut: 'polo', top: ['#2f74c9', 'cotton'], trim: '#f2efe8', pants: ['#39496b', 'denim'], shoe: ['#e9e6df', '#f7f5ef'], belt: '#2a1b12' },
    { cut: 'hoodie', top: ['#3b2358', 'cotton'], trim: '#2a1840', pants: ['#1d1d22', 'denim'], shoe: ['#1b1b1f', '#e8e4dc'], belt: '#111' }],
  ryan: [{ cut: 'tee', top: ['#e2d6ba', 'cotton'], trim: '#cdbf9d', pants: ['#6d7077', 'cotton'], shoe: ['#d8d2c4', '#ffffff'], belt: null },
    { cut: 'shirt', top: ['#8e1f22', 'plaid', { c2: '#17171a', c3: '#d9c9a0' }], trim: '#5a1417', pants: ['#22262e', 'denim'], shoe: ['#5a3820', '#2a1a10'], boot: true, belt: '#20140c', beanie: '#d9641c' }],
  ethan: [{ cut: 'vest', top: ['#8fa9b4', 'cotton'], vest: '#23242a', trim: '#33353d', pants: ['#4a628c', 'denim'], shoe: ['#3a2f28', '#1b1613'], boot: true, belt: '#2a1b12' },
    { cut: 'vest', top: ['#1b1c20', 'cotton'], vestPrint: ['#cfd6da', 'leopard', { c2: '#23252b', c3: '#8c8174' }], trim: '#17181c', pants: ['#1e2026', 'denim'], shoe: ['#202126', '#0e0e10'], boot: true, belt: '#111', beanie: '#27508f' }],
  angelo: [{ cut: 'armor', top: ['#151d2e', 'suit'], pants: ['#151d2e', 'suit'], plate: '#1450c8', plate2: '#dfe6f0', glow: '#5fd8ff' },
    { cut: 'armor', top: ['#0c0d12', 'suit'], pants: ['#0c0d12', 'suit'], plate: '#15161c', plate2: '#7d1420', glow: '#ff3524' }],
  nineteen: [{ cut: 'jersey', top: ['#16161c', 'cotton'], trim: '#f1b82d', pants: ['#16161c', 'cotton'], shorts: true, shoe: ['#f0f0f0', '#2447a8'], belt: null }],
};
export const SKINNAME = { tre: 'Night Shift', ryan: 'Lumberjack', ethan: 'Leopard', angelo: 'Mk.II' };

// ---------- geometry per look ----------
const cache = new Map();
function skin(g, parts, L, w, rigid = false) { // weight every vertex to the nearest bones
  const seg = {
    hips: [0, .88, 0, 0, .99, 0, .13], torso: [0, 1.11, 0, 0, 1.42, 0, .13], head: [0, 1.60, -.02, 0, 1.75, 0, .06],
  };
  for (const [sd, sg] of [['R', 1], ['L', -1]]) {
    const m = p => [p[0] * sg, p[1], p[2]];
    const s2 = [mix(L.S[0], L.E[0], .12), mix(L.S[1], L.E[1], .12), L.S[2]];
    seg['a' + sd] = [...m(s2), ...m(L.E), .048]; seg['f' + sd] = [...m(L.E), ...m(L.W), .036];
    const h = [L.W[0] + L.s * .1, L.W[1] - L.c * .1, L.W[2]]; seg['h' + sd] = [...m(L.W), ...m(h), .03];
    seg['t' + sd] = [sg * L.H[0], L.H[1] - .05, 0, sg * L.K[0], L.K[1], 0, .065]; seg['s' + sd] = [sg * L.K[0], L.K[1], 0, sg * L.A[0], L.A[1], 0, .046]; seg['ft' + sd] = [sg * L.A[0], L.A[1], 0, sg * L.A[0], .03, .1, .04];
  }
  const P = g.attributes.position, n = P.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), tau = rigid ? .0015 : .017;
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), ds = [];
    for (const b of parts) {
      if (/[LR]$/.test(b) && (b.endsWith('R') ? x < -.02 : x > .02)) continue;
      const s = seg[b]; ds.push([cone(x, y, z, s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[6]), bones.indexOf(b)]);
    }
    ds.sort((a, b) => a[0] - b[0]); let sum = 0; const k = Math.min(4, ds.length), e = [];
    for (let q = 0; q < k; q++) { e[q] = Math.exp(-(ds[q][0] - ds[0][0]) / tau); sum += e[q]; }
    for (let q = 0; q < k; q++) { si[i * 4 + q] = ds[q][1]; sw[i * 4 + q] = e[q] / sum; }
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return g;
}
function cut(F, lo, hi, axis) { return F; }

function makeGeo(kind, team) {
  const key = kind + team; if (cache.has(key)) return cache.get(key);
  const K = LOOKS[kind], O = OUTFITS[kind][team] || OUTFITS[kind][0], b = K.b, L = layout(b.w), G = { L };
  const tor = torsoF(b, L), arm = armF(b, L), H = .0100;
  const tArm = (x, y, z, A, B) => along(Math.abs(x), y, z, ...A, ...B);
  const neck = (x, y, z, r) => cone(x, y, z, 0, 1.46, -.022, 0, 1.66, -.018, r, r);
  const long = O.cut !== 'polo' && O.cut !== 'tee' && O.cut !== 'jersey', armor = O.cut === 'armor';

  // skin: neck and (bare) arms
  const nk = .054 * K.h.neck;
  const skinF = (x, y, z) => { const n = cone(x, y, z, 0, 1.43, -.026, 0, 1.62, -.016, nk * 1.08, nk * .96); const a = long ? 1 : Math.max(arm(x, y, z), .12 - tArm(x, y, z, L.S, L.E)); return Math.min(n, a); };
  const ax = L.W[0] + .04;
  G.skin = skin(sculpt(skinF, long ? [-.1, 1.36, -.12] : [-ax, L.W[1] - .04, -.12], long ? [.1, 1.66, .08] : [ax, 1.66, .09], long ? .009 : .0105), long ? ['torso', 'head'] : ['torso', 'head', 'aL', 'fL', 'hL', 'aR', 'fR', 'hR'], L);

  // top
  const thick = { polo: .012, tee: .013, hoodie: .024, shirt: .016, vest: .012, armor: .003, jersey: .009 }[O.cut];
  const slFat = { polo: .011, tee: .012, hoodie: .020, shirt: .015, vest: .011, armor: .002, jersey: .012 }[O.cut], slv = armF(b, L, slFat);
  const end = { polo: .74, tee: .80, jersey: .30 }[O.cut], hem = armor ? .90 : O.cut === 'hoodie' ? .865 : .855;
  const fw = armor ? 0 : 1;
  const pf = armor ? .003 : .012, leg = legF(b, L, pf);
  const topF = (x, y, z) => {
    let t = tor(x, y, z) - thick; const lowr = sstep(1.22, 1.0, y);
    t -= lowr * .010 * fw; if (fw && y < 1.06) t = smin(t, leg(x, y, z) - .010, .04); t += folds(x, y, z) * .0105 * fw * (.55 + lowr * .6);
    let a = slv(x, y, z); const u = tArm(x, y, z, L.S, L.E), v = tArm(x, y, z, L.E, L.W), el = Math.exp(-((u - 1) ** 2) * 14);
    if (long) { a += folds(x, y, z, 1.1) * .0110 * fw * (.6 + el); a = smax(a, (v - .97) * J.fore, .012); if (O.cut === 'hoodie') a -= sstep(.80, .84, v) * -.006; }
    else { a = smax(a, (u - end) * J.up, .014); a += folds(x, y, z) * .0065; }
    let d = smin(t, a, .028);
    d = smax(d, hem - y, .014);
    return scut(d, neck(x, y, z, nk * (armor ? 1.02 : O.cut === 'tee' ? 1.34 : 1.16)), .016);
  };
  const sx = long ? ax + .02 : mix(L.S[0], L.E[0], end) + .09;
  G.top = skin(sculpt(topF, [-sx, long ? Math.min(hem - .03, L.W[1] - .05) : hem - .03, -.20], [sx, 1.56, .20], H), ['hips', 'torso', 'aL', 'fL', 'aR', 'fR'], L);

  // pants or shorts
  const cuff = O.shorts ? .70 : armor ? .07 : .085;
  const pantF = (x, y, z) => {
    let d = smin(leg(x, y, z) - (O.shorts ? .014 : 0), smax(tor(x, y, z) - pf * .8, y - 1.02, .01), .035);
    if (!armor) { const kn = Math.exp(-(((y - L.K[1]) / .09) ** 2)), an = sstep(.26, .09, y), hp = Math.exp(-(((y - .84) / .07) ** 2)); d += folds(x, y, z) * .0100 * (.35 + kn * .8 + an + hp * .6); d -= an * .006 * (O.boot ? 1.6 : 1); }
    d = smax(d, cuff - y, .005); return smax(d, y - (armor ? .97 : .955), .006);
  };
  G.pants = skin(sculpt(pantF, [-.26, cuff - .03, -.19], [.26, .99, .17], H), ['hips', 'tL', 'sL', 'tR', 'sR'], L);
  if (O.shorts) G.legs = skin(sculpt(legF(b, L), [-.22, .05, -.14], [.22, .735, .12], H), ['tL', 'sL', 'tR', 'sR'], L);

  // small pieces: belt, collar, placket, hood, vest
  if (0) G.belt = skin(sculpt((x, y, z) => Math.max(tor(x, y, z) - .017, Math.abs(y - .935) - .019), [-.24, .89, -.18], [.24, .98, .18], .010), ['hips', 'torso'], L);
  if (O.cut === 'polo' || O.cut === 'shirt') G.trim = skin(sculpt((x, y, z) => { // fold-over collar, open at the throat
    const ny = y - 1.500 - z * .30, r = Math.hypot(x, (z + .022)), R0 = nk * 1.16 + Math.max(0, .020 - ny) * .62;
    let c = smax(Math.abs(r - R0) - .0050, Math.abs(ny + .004) - .030, .008); if (z > 0) c = smax(c, .010 + Math.max(0, .030 - ny) * .42 - Math.abs(x), .008); return c;
  }, [-.15, 1.40, -.15], [.15, 1.57, .14], .0052), ['torso'], L);
  if (O.cut === 'tee' || O.cut === 'jersey') G.trim = skin(sculpt((x, y, z) => { const r = Math.hypot(x, (z + .020)), ny = y - 1.478 - Math.abs(x) * .10 + z * .42; return Math.hypot(r - nk * 1.36, ny * .8) - .0095; }, [-.12, 1.40, -.14], [.12, 1.55, .11], .0065), ['torso'], L);
  if (O.cut === 'hoodie') G.trim = skin(sculpt((x, y, z) => { // hood lying on the back, and a collar roll
    let d = ell(x, y, z, 0, 1.475, -.108, .120, .070, .060); d = scut(d, ell(x, y, z, 0, 1.530, -.090, .078, .055, .040), .02);
    const r = Math.hypot(x, z + .030); d = smin(d, Math.hypot(r - nk * 1.48, y - 1.492 + z * .34) - .020, .03); return scut(d + folds(x, y, z) * .006, neck(x, y, z, nk * 1.10), .008);
  }, [-.17, 1.36, -.20], [.17, 1.60, .11], .009), ['torso'], L);
  if (O.cut === 'vest') {
    const puff = (x, y, z) => { const q = Math.abs(Math.sin((y - .03) * 46)); let d = tor(x, y, z) - .031 - sstep(1.22, 1.0, y) * .016 - .010 * Math.sqrt(q); d = smin(d, sph(Math.abs(x), y, z, L.S[0] - .01, L.S[1] - .02, -.005, .060), .03);
      d = smax(d, Math.abs(x) - L.S[0] - .012, .012); d = scut(d, sph(Math.abs(x), y, z, L.S[0] + .080, L.S[1] - .085, 0, .086), .012);
      d = smax(d, .895 - y, .014); d = scut(d, neck(x, y, z, nk * 1.30), .008); return z > 0 ? scut(d, Math.abs(x) - (.034 + Math.max(0, y - 1.20) * .12), .006) : d; };
    const col = (x, y, z) => { const r = Math.hypot(x, z + .022), c = Math.max(Math.abs(r - nk * 1.48) - .014, Math.abs(y - 1.508 - z * .1) - .032); return z > .02 ? Math.max(c, .030 - Math.abs(x)) : c; };
    G.vest = skin(sculpt((x, y, z) => smin(puff(x, y, z), col(x, y, z) - .003, .015), [-.29, .86, -.22], [.29, 1.57, .22], .0085), ['hips', 'torso'], L);
  }
  if (O.beanie) G.beanie = sculpt((x, y, z) => {
    let d = headF(K.h)(x, y, z) - .019; d = Math.max(d, .168 - (z + .02) * -.10 - y); d = smin(d, ell(x, y, z, 0, .235, -.030, .070, .055, .078), .03);
    return smin(d, Math.max(headF(K.h)(x, y, z) - .025, Math.abs(y - .182 - z * .10) - .021), .006);
  }, [-.13, .12, -.16], [.13, .33, .13], .0075);

  // head, hair
  const same = cache.get(kind + (1 - team));
  G.head = same?.head || sculpt(headF(K.h), [-.102, -.075, -.128], [.102, .278, .126], .0043);
  Object.assign(G, !O.beanie && same && !OUTFITS[kind][1 - team]?.beanie ? { cap: same.cap, hair: same.hair, locs: same.locs } : hairGeo(K, !!O.beanie));
  // hands, shoes
  const g1 = team === 1 && kind === 'angelo';
  G.handR = same?.handR || sculpt(handF(1, b.m, kind === 'tre'), [-.085, -.20, -.07], [.05, .045, .085], .0062); G.handL = same?.handL || sculpt(handF(-1, b.m, kind === 'tre'), [-.05, -.20, -.07], [.085, .045, .085], .0062);
  G.shoe = sculpt(shoeF(O.boot), [-.07, -.09, -.11], [.07, O.boot ? .20 : .09, .225], .0085); G.shoe.translate(0, 0, 0);

  if (armor) { if (same) for (const k of ['plate', 'plate2', 'boot', 'chestZ']) G[k] = same[k]; else armorGeo(G, b, L, tor); }
  for (const k in G) if (G[k]?.isBufferGeometry) { G[k].userData.keep = true; G[k].computeBoundingSphere(); }
  cache.set(key, G); return G;
}

function hairGeo(K, hat) {
  const r = rngOf(K.hairStyle.length * 97 + 13), G = {}, F = headF(K.h), st = K.hairStyle;
  const cap = (th, lift = 0) => sculpt((x, y, z) => smax(F(x, y, z) - .003 - (th - .003) * sstep(0, .034, hairline(x, y, z)) - .003 * Math.sin(x * 190) * Math.sin(z * 170 + y * 90), -hairline(x, y, z) - .004 + .010 * noise(x * 110, y * 110, z * 110), .006), [-.115, .05, -.145], [.115, .30, .12], .0068);
  const S = new Strands(), bend = V();
  if (st === 'dreads') { // long locs in six groups that swing on their own
    G.cap = cap(.008); G.locs = [];
    const groups = Array.from({ length: 6 }, () => new Strands());
    const off = (P, q) => { const a = P.x / (.084 + q), b = (P.y - .170) / (.098 + q), c = (P.z + .016) / (.104 + q), l = Math.hypot(a, b, c); if (l < 1 && l > .01) { P.x /= l; P.y = .170 + (P.y - .170) / l; P.z = -.016 + (P.z + .016) / l; } if (P.y < .10) { const m = Math.hypot(P.x, P.z + .02), w = .070; if (m < w) { P.x *= w / m; P.z = -.02 + (P.z + .02) * w / m; } } };
    for (let i = 0; i < 130; i++) {
      const { p, n } = scalpPoint(r, -.05); if (hat && n.y > .3) continue;
      const a = Math.atan2(n.x, n.z), back = Math.abs(a) > 1.05, hz = Math.hypot(n.x, n.z) || 1, d = V(n.x / hz * .42, .12 * n.y, n.z / hz * .42);
      const len = (back ? .23 : .15) * (.85 + r() * .4), g = groups[Math.min(5, Math.floor((a + Math.PI) / (Math.PI * 2) * 6))];
      if (!back) { d.x = Math.sign(n.x || 1) * .52; d.z = -.02; }
      bend.set(n.x * -.12, -1.0 - r() * .15, n.z * -.10 - (back ? 0 : .20)); g.add(p.clone().addScaledVector(n, -.004), d, len, .0085 + r() * .002, .0050, bend, .75 + r() * .5, 10, 6, 0, off);
    }
    G.locs = groups.map(g => { const q = g.build(); q.userData.keep = true; return q; }); return G;
  }
  G.cap = cap(st === 'curls' ? .015 : .0085);
  if (st === 'curls') for (let i = 0; i < 900; i++) { const { p, n } = scalpPoint(r, -.25); if (hat && n.y > .05) continue; const d = n.clone().add(V(r() - .5, r() - .5, r() - .5).multiplyScalar(1.3)).normalize(); bend.set((r() - .5) * .8, (r() - .6) * .8, (r() - .5) * .8); S.add(p.clone().addScaledVector(n, .008), d, .020 + r() * .014, .0046, .0030, bend, .65 + r() * .7, 7, 4, 7 + r() * 4); }
  if (st === 'spikes') for (let i = 0; i < 560; i++) { const { p, n } = scalpPoint(r, -.15); if (hat && n.y > .05) continue; const top = sstep(.35, .85, n.y); const d = n.clone().add(V((r() - .5) * .5, top * .9, top * .35 + (r() - .5) * .4)).normalize(); bend.set((r() - .5) * .3, .1, .15); S.add(p, d, mix(.014, .050, top) * (.7 + r() * .5), .0050, .0007, bend, .75 + r() * .75, 3, 4); }
  if (st === 'messy') for (let i = 0; i < 620; i++) { const { p, n } = scalpPoint(r, -.15); const top = sstep(.25, .8, n.y); const sw = Math.sin(n.x * 5 + n.z * 4); const d = n.clone().add(V(.45 * sw + (r() - .5) * .6, .2 * top, .55 * top + (r() - .5) * .5)).normalize(); bend.set(sw * .4, -.45 * top, .35 * top); S.add(p, d, mix(.016, .052, top) * (.75 + r() * .5), .0052, .0008, bend, .7 + r() * .6, 4, 4); }
  if (st === 'pony') {
    for (let i = 0; i < 300; i++) { const { p, n } = scalpPoint(r, -.2); const t = V(0, .20, -.125).sub(p); S.add(p.clone().addScaledVector(n, .006), t.normalize(), .05, .0038, .0024, n.clone().multiplyScalar(-.1), .8 + r() * .4, 3, 4); }
    for (let i = 0; i < 70; i++) S.add(V((r() - .5) * .022, .20 + (r() - .5) * .022, -.115), V((r() - .5) * .3, .25, -1).normalize(), .20 + r() * .07, .0055, .0010, V((r() - .5) * .2, -1.05, .35), .7 + r() * .6, 8, 4);
  }
  if (S.p.length) G.hair = S.build();
  return G;
}

// Angelo's suit: plates are the body pushed outwards, trimmed to panels and split by seams.
function armorGeo(G, b, L, tor) {
  const arm = armF(b, L, .020), leg = legF(b, L, .018);
  const band = (v, a, c) => Math.max(a - v, v - c);
  const seam = (v, p, w = .0032) => Math.abs(v - p) - w;
  const blue = (x, y, z) => {
    const ax = Math.abs(x), t = tor(x, y, z), u = along(ax, y, z, ...L.H, ...L.K);
    // chest plate, split down the middle and under the pecs
    let c = smax(t - .026, band(y, 1.225 + ax * .22, 1.475 - ax * .10), .010); c = scut(c, sph(ax, y, z, L.S[0] + .035, L.S[1] - .035, 0, .088), .010);
    c = scut(c, cone(x, y, z, 0, 1.46, -.022, 0, 1.66, -.018, .072, .072), .008); c = scut(c, smax(seam(ax, .0), .05 - z, .004), .007); c = scut(c, smax(Math.abs(y - (1.315 - ax * .25)) - .003, .03 - z, .004), .007);
    // abdomen bands
    let a = smax(t - .016, band(y, .985, 1.215 + ax * .22), .006); a = smax(a, ax - .118, .010); for (const s of [1.052, 1.118, 1.178]) a = scut(a, Math.abs(y - s - ax * .16) - .0045, .007);
    // thighs
    let g = smax(leg(x, y, z) - .004, band(u, .20, .90) * J.thigh, .010); g = scut(g, smax(Math.abs(ax - .098) - .0035, -z, .004), .007); g = scut(g, Math.abs(u - .62 + z * .6) * J.thigh - .0032, .007);
    // upper arm
    const q = along(ax, y, z, ...L.S, ...L.E); let r = smax(arm(x, y, z) - .001, band(q, .42, .86) * J.up, .008);
    return Math.min(c, a, g, r);
  };
  G.plate = skin(sculpt(blue, [-.46, .50, -.22], [.46, 1.50, .22], .0078), ['hips', 'torso', 'aL', 'aR', 'tL', 'tR'], L, true);
  const white = (x, y, z) => {
    const ax = Math.abs(x), v = along(ax, y, z, ...L.E, ...L.W), k = along(ax, y, z, ...L.K, ...L.A);
    let g = smax(arm(x, y, z) - .010, band(v, .16, .95) * J.fore, .008); g = scut(g, Math.abs(v - .40) * J.fore - .003, .007); g = scut(g, Math.abs(v - .80) * J.fore - .003, .007);
    let s = smax(leg(x, y, z) - .006, band(k, .14, .93) * J.shin, .010); s = scut(s, Math.abs(k - .72 - z * .8) * J.shin - .0035, .007);
    const kn = smax(ell(ax, y, z, L.K[0], L.K[1] + .004, .034, .050, .066, .030), .02 - z, .01);
    // pauldrons: layered shells over the shoulder
    let p = ell(ax, y, z, L.S[0] + .022, L.S[1] + .004, -.004, .088, .070, .090); p = Math.max(p, -(p + .020)); p = smax(p, L.S[1] - .028 - (ax - L.S[0]) * .55 - y, .008); p = scut(p, Math.abs(ax - L.S[0] - .048) - .0035, .007);
    const belt = smax(tor(x, y, z) - .024, Math.abs(y - .955 + ax * .10) - .022, .006);
    return Math.min(g, s, kn, p, belt);
  };
  G.plate2 = skin(sculpt(white, [-.56, .08, -.20], [.56, 1.56, .20], .0078), ['hips', 'torso', 'fL', 'fR', 'tL', 'sL', 'tR', 'sR'], L, true);
  G.boot = sculpt((x, y, z) => { const d = shoeF(false)(x, y, z) - .006; return Math.max(scut(scut(d, Math.abs(z - .10) - .003, .007), Math.abs(z + .005) - .003, .007), -y - .08); }, [-.075, -.095, -.12], [.075, .09, .235], .0085);
  G.gaunt = (s) => s; // marker
  // surface depth on the chest, for mounting lights
  G.chestZ = (x, y) => { let z = .3; for (let i = 0; i < 40; i++) z -= Math.max(.001, blue(x, y, z) * .8); return z; };
}

// ---------- eyes ----------
const eyeTex = new Map();
function eyeMap(col) {
  if (eyeTex.has(col)) return eyeTex.get(col);
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d'), x = 128, y = 128;
  g.fillStyle = '#cfc6bd'; g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(190,70,60,${Math.random() * .12})`; const a = Math.random() * 6.28; g.beginPath(); g.moveTo(x + Math.cos(a) * 90, y + Math.sin(a) * 90); g.lineTo(x + Math.cos(a + .2) * 52, y + Math.sin(a + .2) * 52); g.stroke(); }
  const gr = g.createRadialGradient(x, y, 8, x, y, 45); gr.addColorStop(0, col); gr.addColorStop(.75, col); gr.addColorStop(1, '#0d0a08'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, 45, 0, 7); g.fill();
  for (let i = 0; i < 90; i++) { const a = i / 90 * 6.28; g.strokeStyle = `rgba(255,225,180,${Math.random() * .28})`; g.beginPath(); g.moveTo(x + Math.cos(a) * 17, y + Math.sin(a) * 17); g.lineTo(x + Math.cos(a) * 39, y + Math.sin(a) * 39); g.stroke(); }
  g.fillStyle = '#050404'; g.beginPath(); g.arc(x, y, 16, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.userData.keep = true; eyeTex.set(col, t); return t;
}
const eyeGeo = new THREE.SphereGeometry(.0142, 20, 14); eyeGeo.userData.keep = true;
const lidGeo = new THREE.SphereGeometry(.0158, 16, 12, 0, Math.PI, .9, 1.35); lidGeo.userData.keep = true;

// ---------- build one fighter ----------
export function buildHero(kind, team) {
  const fx = { rim: { value: .9 }, flash: { value: 0 }, rimCol: { value: new THREE.Color(team === 0 ? '#ffc22e' : '#ff4a5e') } };
  const K = LOOKS[kind], O = OUTFITS[kind][team] || OUTFITS[kind][0], G = makeGeo(kind, team), L = G.L;
  const R = { root: new THREE.Group(), fx, kind, team, parts: {}, scale: K.scale, skins: [] };
  const grp = (p, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };
  R.body = grp(R.root); R.hips = grp(R.body, 0, J.hipY, 0); R.torso = grp(R.hips); R.head = grp(R.torso, 0, J.headY - J.hipY, -.004);
  const arm = s => { const j = grp(R.torso, s * L.S[0], J.shY - J.hipY, L.S[2]), k = grp(j, 0, -J.up, 0), h = grp(k, 0, -J.fore, 0); j.rotation.z = s * BIND; return { j, k, h }; };
  const legs = s => { const j = grp(R.hips, s * J.hipX, .93 - J.hipY, 0), k = grp(j, 0, -J.thigh, 0), h = grp(k, 0, -J.shin, 0); return { j, k, h }; };
  R.armL = arm(-1); R.armR = arm(1); R.legL = legs(-1); R.legR = legs(1);
  R.root.updateMatrixWorld(true);
  const order = [R.hips, R.torso, R.head, R.armL.j, R.armL.k, R.armL.h, R.armR.j, R.armR.k, R.armR.h, R.legL.j, R.legL.k, R.legL.h, R.legR.j, R.legR.k, R.legR.h];
  const skel = new THREE.Skeleton(order); R.skel = skel; const I = new THREE.Matrix4();
  const sk = (g, m) => { const s = new THREE.SkinnedMesh(g, m); s.bind(skel, I); s.frustumCulled = false; s.castShadow = s.receiveShadow = true; R.root.add(s); R.skins.push(s); return s; };
  const me = (p, g, m, sh = true) => { const s = new THREE.Mesh(g, m); s.castShadow = sh; s.receiveShadow = true; p.add(s); return s; };

  const skinM = mat(fx, K.skin, 'skin', { rough: .52 }), faceM = mat(fx, K.skin, 'face', { rough: .50, c2: K.hair, c3: K.lip, face: K.face });
  const hairM = mat(fx, K.hair, 'hair', { rough: .55, env: .5 });
  const topM = mat(fx, O.top[0], O.top[1], { rough: O.cut === 'armor' ? .55 : .9, ...(O.top[2] || {}) }), pantM = mat(fx, O.pants[0], O.pants[1], { rough: O.cut === 'armor' ? .55 : .88 });
  sk(G.skin, skinM); const top = sk(G.top, topM); sk(G.pants, pantM); if (G.legs) sk(G.legs, skinM);
  if (G.belt) sk(G.belt, mat(fx, O.belt, 'metal', { rough: .5, env: .4 }));
  const trimM = O.trim ? mat(fx, O.trim, 'cotton', { rough: .9 }) : null;
  if (G.trim) sk(G.trim, O.cut === 'shirt' ? topM : trimM);
  if (G.vest) sk(G.vest, O.vestPrint ? mat(fx, O.vestPrint[0], O.vestPrint[1], { rough: .95, ...O.vestPrint[2] }) : mat(fx, O.vest, 'nylon', { rough: .48, env: .9 }));
  // head
  R.ghostBits = [me(R.head, G.head, faceM), me(R.head, G.cap, hairM)];
  if (G.hair) R.fine = [me(R.head, G.hair, hairM, false)];
  if (G.locs) G.locs.forEach((g, i) => { const p = grp(R.head, 0, .19, -.02); const m = me(p, g, hairM); m.position.set(0, -.19, .02); R.parts['loc' + i] = p; });
  if (G.beanie) me(R.head, G.beanie, mat(fx, O.beanie, 'knit', { rough: 1 }));
  const eyeM = new THREE.MeshStandardMaterial({ map: eyeMap(K.iris), roughness: .12, envMapIntensity: 1.2 });
  const lidM = mat(fx, new THREE.Color(K.skin).multiplyScalar(.86), 'none', { rough: .6 }); lidM.vertexColors = false;
  R.eyes = []; R.lids = [];
  for (const s of [-1, 1]) { const e = me(R.head, eyeGeo, eyeM, false); e.position.set(s * .0315, .137, .0700); R.eyes.push(e); const l = me(R.head, lidGeo, lidM, false); l.position.copy(e.position); l.visible = false; R.lids.push(l); }
  const mouth = me(R.head, new THREE.SphereGeometry(1, 14, 10), new THREE.MeshStandardMaterial({ color: '#2a0c0a', roughness: .5 }), false); mouth.position.set(0, .0690, .0870); mouth.visible = false; R.parts.mouth = mouth;
  // hands and feet
  const suit = O.cut === 'armor', handM = suit ? mat(fx, '#1b2230', 'suit', { rough: .45, metal: .3 }) : skinM;
  R.ghostBits.push(me(R.armL.h, G.handL, handM), me(R.armR.h, G.handR, handM));
  const shoeM = suit ? mat(fx, O.plate, 'metal', { rough: .30, metal: .75, coat: 1 }) : mat(fx, O.shoe[0], 'shoe', { rough: .6, c2: O.shoe[1] });
  if (!suit) shoeM.userData.u.uDet.value = DET.shoe;
  for (const l of [R.legL, R.legR]) { const m = me(l.h, suit ? G.boot : G.shoe, shoeM); m.rotation.y = l === R.legL ? -.12 : .12; }

  // ---------- Angelo's suit ----------
  if (suit) {
    const plate = mat(fx, O.plate, 'metal', { rough: .28, metal: .72, coat: 1, env: 1.3 }), plate2 = mat(fx, O.plate2, 'metal', { rough: .32, metal: .55, coat: .8, env: 1.2 });
    sk(G.plate, plate).castShadow = false; sk(G.plate2, plate2);
    const glow = new THREE.MeshStandardMaterial({ color: '#000', emissive: O.glow, emissiveIntensity: 3.2 }); R.glow = glow;
    const strip = (p, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = me(p, new THREE.BoxGeometry(w, h, d), glow, false); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); return m; };
    const z0 = G.chestZ(.034, 1.372); for (const s of [-1, 1]) strip(R.torso, .076, .013, .010, s * .034, 1.375 - J.hipY, z0 + .001, 0, s * .12, s * .50);
    const z1 = G.chestZ(0, 1.327), core = me(R.torso, new THREE.CylinderGeometry(.016, .016, .012, 20), glow, false); core.rotation.x = Math.PI / 2; core.position.set(0, 1.335 - J.hipY, z1 + .002);
    // number plate
    const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d'); g.font = '900 92px Rubik, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText('23', 64, 68); const nt = new THREE.CanvasTexture(c); nt.colorSpace = THREE.SRGBColorSpace;
    const num = me(R.torso, new THREE.PlaneGeometry(.13, .13), new THREE.MeshStandardMaterial({ map: nt, transparent: true, roughness: .4, color: O.plate2, polygonOffset: true, polygonOffsetFactor: -2 }), false); num.position.set(0, 1.35 - J.hipY, -.150); num.rotation.y = Math.PI;
    R.thrust = [];
    const flame = (p, y, r, len) => { const f = me(p, new THREE.ConeGeometry(r, len, 14, 1, true), new THREE.MeshBasicMaterial({ color: O.glow, transparent: true, opacity: .75, blending: THREE.AdditiveBlending, depthWrite: false }), false); f.rotation.x = Math.PI; f.position.set(0, y - len / 2, .02); f.visible = false; R.thrust.push(f); };
    for (const a of [R.armL, R.armR]) { const s = a === R.armL ? 1 : -1; const p = me(a.h, new THREE.CylinderGeometry(.019, .019, .008, 18), glow, false); p.rotation.z = Math.PI / 2; p.position.set(s * .016, -.052, 0); strip(a.k, .006, .085, .012, -s * .062, -.13, 0); flame(a.h, -.10, .030, .26); }
    for (const l of [R.legL, R.legR]) { strip(l.k, .012, .13, .006, 0, -.17, .066); flame(l.h, -.085, .045, .42); }
    // face visor, down during the ultimate (the Mk.II keeps it down)
    const vis = new THREE.Group(); R.head.add(vis); R.parts.visor = vis; vis.visible = team === 1;
    G.visor ||= sculpt((x, y, z) => { // a smooth faceplate that follows the jaw
      const ax = Math.abs(x); let d = ell(x, y, z, 0, .128, .014, .085, .112, .113); d = smin(d, ell(x, y, z, 0, .055, .040, .050, .045, .060), .03); d = Math.max(d, -(d + .009));
      d = smax(d, .012 + Math.abs(y - .12) * .10 - z, .006); d = smax(d, y - .212, .006); d = scut(d, Math.max(Math.abs(y - .139 - ax * .16) - .0060, Math.abs(ax - .034) - .023), .004); d = scut(d, Math.max(Math.abs(ax - .026 - (y - .04) * .28) - .0016, y - .118), .003); return scut(d, Math.max(ax - .0016, .165 - y), .003);
    }, [-.1, -.01, -.02], [.1, .23, .135], .0048); G.visor.userData.keep = true; me(vis, G.visor, plate);
    for (const s of [-1, 1]) strip(vis, .044, .010, .004, s * .034, .1445, .1105, 0, s * .36, s * .16);
    // BRICK-AI drone
    const dr = new THREE.Group(); R.drone = dr; const dg = sculpt((x, y, z) => { let d = rbox(x, y, z, 0, 0, 0, .11, .075, .11, .028); d = scut(d, Math.abs(y) - .004, .004); d = smin(d, cone(x, y, z, -.15, 0, 0, .15, 0, 0, .022, .022), .01); return scut(d, sph(x, y, z, 0, .01, .125, .038), .006); }, [-.2, -.1, -.14], [.2, .1, .14], .012);
    me(dr, dg, plate); const eye = me(dr, new THREE.SphereGeometry(.028, 14, 10), glow, false); eye.position.set(0, .01, .095); R.parts.droneEye = eye;
    for (const s of [-1, 1]) { const ro = me(dr, new THREE.TorusGeometry(.055, .010, 8, 20), plate2); ro.rotation.x = Math.PI / 2; ro.position.set(s * .17, 0, 0); ro.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(ro.geometry.attributes.position.count * 3).fill(1), 3)); }
  }
  // ---------- ultimate props ----------
  const plain = (p, g, color, o = {}) => me(p, g, new THREE.MeshStandardMaterial({ color, roughness: .4, ...o }));
  if (kind === 'tre') { // boxing gloves
    const gl = sculpt((x, y, z) => { let d = ell(x, y, z, 0, -.095, .008, .072, .085, .080); d = smin(d, cone(x, y, z, 0, .03, 0, 0, -.05, 0, .046, .050), .03); d = smin(d, ell(x, y, z, -.02, -.07, .072, .030, .050, .030), .012); return d; }, [-.1, -.2, -.1], [.1, .09, .13], .009);
    const gm = new THREE.MeshStandardMaterial({ color: '#b5121b', roughness: .28, emissive: '#ff2a10', emissiveIntensity: .35 }), both = [me(R.armL.h, gl, gm), me(R.armR.h, gl, gm)];
    both.forEach(g => g.visible = false); R.parts.glove = { get visible() { return both[0].visible; }, set visible(v) { both.forEach(g => g.visible = v); } };
  }
  if (kind === 'ethan') {
    const cr = grp(R.head, 0, O.beanie ? .262 : .248, -.014); R.parts.crown = cr; cr.visible = false; const gold = { metalness: 1, roughness: .22, envMapIntensity: 1.6 };
    plain(cr, new THREE.CylinderGeometry(.086, .080, .030, 28, 1, true), '#e8b23a', { ...gold, side: THREE.DoubleSide });
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, p = plain(cr, new THREE.ConeGeometry(.015, .050, 4), '#e8b23a', gold); p.position.set(Math.sin(a) * .085, .038, Math.cos(a) * .085); const j = plain(cr, new THREE.OctahedronGeometry(.009), i % 2 ? '#b3122a' : '#1d4fd0', { roughness: .05, emissive: i % 2 ? '#50000c' : '#001a60' }); j.position.set(Math.sin(a) * .087, 0, Math.cos(a) * .087); }
  }
  if (kind === 'ryan') { // the shirt turns into the red jersey, plus a headband
    const c0 = topM.color.clone(), d0 = topM.userData.u.uDet.value; let on = false;
    R.parts.jersey = { get visible() { return on; }, set visible(v) { on = v; topM.color.set(v ? '#b5101f' : c0); topM.userData.u.uDet.value = v ? DET.cotton : d0; topM.emissive.set(v ? '#3a0206' : '#000'); } };
    const bd = plain(R.head, new THREE.TorusGeometry(1, .16, 8, 32), '#f2efe9', { roughness: .95 }); bd.rotation.x = Math.PI / 2 - .10; bd.scale.set(.089, .111, .085); bd.position.set(0, .196, -.012); bd.visible = false; R.parts.band = bd;
  }
  if (kind === 'nineteen') { // her number, front and back
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.font = '900 96px Rubik, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 8; g.strokeStyle = '#f1b82d'; g.strokeText('19', 64, 68); g.fillStyle = '#fff'; g.fillText('19', 64, 68);
    const nt = new THREE.CanvasTexture(c); nt.colorSpace = THREE.SRGBColorSpace; const nm = new THREE.MeshStandardMaterial({ map: nt, transparent: true, roughness: .9 });
    for (const s of [1, -1]) { const q = me(R.torso, new THREE.PlaneGeometry(.17, .17), nm, false); q.position.set(0, 1.27 - J.hipY, s > 0 ? .128 : -.128); q.rotation.y = s > 0 ? 0 : Math.PI; }
  }
  R.top = top;
  R.anim = { phase: 0, pose: null, poseT: 0, poseDur: 0, aimPitch: 0, lean: 0, land: 0, jumpT: 0, blink: 1, twist: 0, roll: 0, bend: 0, side: 0 };
  return R;
}

// Dogs, sculpted once each. Legs and tail are separate so they can move.
const dogs = new Map();
export function buildDog(kind) {
  if (!dogs.has(kind)) {
    const tan = new THREE.Color('#b07a45'), blk = new THREE.Color('#1c1a1b'), wh = new THREE.Color('#e9e3d8'), sp = kind === 'antler' ? tan : blk;
    const n = (x, y, z) => Math.sin(x * 14 + 1.3) * Math.sin(z * 9 + y * 6 + .6) + Math.sin(y * 17 + z * 5) * .4;
    const body = (x, y, z) => { const a = Math.abs(x); let d = cone(x, y, z, 0, .47, .22, 0, .48, -.20, .125, .100); d = smin(d, ell(x, y, z, 0, .44, .20, .105, .145, .12), .05); d = smin(d, cone(x, y, z, 0, .52, .26, 0, .66, .38, .080, .066), .06);
      d = smin(d, ell(x, y, z, 0, .700, .425, .070, .068, .082), .03); d = smin(d, cone(x, y, z, 0, .682, .47, 0, .668, .57, .040, .027), .03); d = smin(d, ell(a, y, z, .062, .715, .385, .016, .060, .034), .012);
      d = smin(d, ell(a, y, z, .070, .42, .20, .050, .10, .065), .04); d = smin(d, ell(a, y, z, .066, .43, -.20, .056, .115, .085), .04); d = smin(d, sph(x, y, z, 0, .682, .598, .016), .006); return d + .004 * Math.sin(x * 90 + z * 60) * Math.sin(y * 80 - z * 70); };
    const colr = (x, y, z) => { if (z > .585 && y > .668) return [.03, .03, .03]; if (Math.abs(Math.abs(x) - .036) < .012 && Math.abs(y - .722) < .010 && z > .47) return [.03, .02, .02]; const m = (Math.abs(x) > .045 && y > .66 && z < .46) || n(x, y, z) > .52; const c = m ? sp : wh; return [c.r, c.g, c.b]; };
    const g = { body: sculpt(body, [-.16, .25, -.36], [.16, .82, .64], .0125, colr), leg: sculpt((x, y, z) => { let d = cone(x, y, z, 0, 0, 0, 0, -.18, .012, .050, .030); d = smin(d, cone(x, y, z, 0, -.18, .012, 0, -.335, -.005, .029, .023), .02); return smin(d, ell(x, y, z, 0, -.345, .020, .032, .022, .044), .015); }, [-.07, -.38, -.07], [.07, .06, .08], .0115, () => [wh.r, wh.g, wh.b]),
      tail: sculpt((x, y, z) => cone(x, y, z, 0, 0, 0, 0, .16, -.17, .026, .012), [-.05, -.04, -.21], [.05, .20, .05], .0115, () => [sp.r, sp.g, sp.b]),
      ant: sculpt((x, y, z) => { const a = Math.abs(x); let d = cone(a, y, z, .03, .755, .40, .085, .90, .36, .011, .009); d = smin(d, cone(a, y, z, .085, .90, .36, .075, 1.0, .38, .009, .005), .006); d = smin(d, cone(a, y, z, .065, .85, .375, .13, .93, .40, .009, .005), .006); return Math.min(d, Math.max(Math.abs(Math.hypot(x, z - .40) - .066) - .006, Math.abs(y - .755) - .008)); }, [-.16, .73, .30], [.16, 1.03, .48], .0075, () => [.50, .27, .12]) };
    for (const k in g) g[k].userData.keep = true; dogs.set(kind, g);
  }
  const fx = { rim: { value: .2 }, flash: { value: 0 }, rimCol: { value: new THREE.Color('#fff') } }, g = dogs.get(kind), m = mat(fx, '#ffffff', 'leopard', { rough: 1 }); m.userData.u.uDet.value = DET.hair;
  const r = new THREE.Group(), add = (p, q) => { const s = new THREE.Mesh(q, m); s.castShadow = s.receiveShadow = true; p.add(s); return s; };
  add(r, g.body); if (kind === 'antler') add(r, g.ant);
  const legs = [[-.07, .19], [.07, .19], [-.07, -.21], [.07, -.21]].map(([x, z]) => { const l = add(r, g.leg); l.position.set(x, .37, z); return l; }); const tail = add(r, g.tail); tail.position.set(0, .52, -.27);
  r.userData = { legs, tail }; return r;
}
// Build every look up front (called from the title screen with progress).
export function warmup() { return [['tre', 0], ['ryan', 0], ['ethan', 0], ['angelo', 0], ['tre', 1], ['ryan', 1], ['ethan', 1], ['angelo', 1], ['nineteen', 0]].map(([k, t]) => () => makeGeo(k, t)).concat([() => buildDog('bw'), () => buildDog('antler')]); }

// ---------- animation ----------
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);
// a strike: wind up, snap out, hold, recover. Returns -1 (wound up) .. 1 (full reach) .. 0
const strike = (t, a = .18, b = .42, c = .62) => t < a ? -ease(t / a) : t < b ? lerp(-1, 1, 1 - (1 - (t - a) / (b - a)) ** 3) : t < c ? 1 : 1 - ease((t - c) / (1 - c));
export function poseHero(R, st, dt) {
  const A = R.anim; A.poseT += dt; if (A.pose && A.poseT > A.poseDur) A.pose = null;
  const spd = st.hspeed || 0, ground = st.onGround, run = Math.min(1, spd / 6.5), fwd = clamp(st.localZ ?? 1, -1, 1), side = clamp(st.localX ?? 0, -1, 1);
  A.phase += dt * (ground ? Math.min(spd, 13) * 1.42 : 0);
  const back = fwd < -.3 ? -1 : 1, ph = A.phase * back, s1 = Math.sin(ph), c1 = Math.cos(ph), br = Math.sin((st.idleBreath || 0) * 1.9);
  // legs: thigh swing, knee folds on the way forward, heel lifts behind
  const amp = .86 * run, gait = (leg, s, c, sg) => {
    const stand = (1 - run);
    leg.j.rotation.x = s * amp - .16 * run - .10 * stand; leg.k.rotation.x = .10 + run * (.22 + Math.max(0, -c) * 1.45) + .06 * stand; leg.h.rotation.x = run * (s > 0 ? s * .55 : s * .25) - .06;
    leg.j.rotation.z = sg * .055 + side * Math.abs(s) * .30 * run; leg.j.rotation.y = sg * .10 * stand;
  };
  gait(R.legL, s1, c1, -1); gait(R.legR, -s1, -c1, 1);
  if (!ground) { const up = clamp(st.vy / 8, -1, 1), tk = .5 + up * .5; R.legL.j.rotation.x = lerp(-.35, -1.05, tk); R.legL.k.rotation.x = lerp(.5, 1.55, tk); R.legR.j.rotation.x = lerp(-.05, .25, tk); R.legR.k.rotation.x = lerp(.35, .85, tk); R.legL.h.rotation.x = R.legR.h.rotation.x = .45; }
  const crouch = A.land * .16 + (st.holdPose === 'guard' ? .05 : 0);
  if (crouch > .001 && ground) for (const l of [R.legL, R.legR]) { l.j.rotation.x -= crouch * 3.2; l.k.rotation.x += crouch * 6.2; l.h.rotation.x -= crouch * 3; }
  let hipY = J.hipY + (ground ? Math.abs(c1) * .045 * run - .030 * run : 0) - crouch;
  // torso
  let lean = fwd * run * .20, twist = s1 * .16 * run, roll = -side * .10 * run, bend = 0, hipTwist = -s1 * .12 * run, crunch = 0;
  // arms: x is raise (negative forward), z is out from the body, kx is elbow bend
  const sw = .72 * run; let aL = { x: -s1 * sw * back + .04, z: .10 + br * .012, kx: -.28 - run * .95 }, aR = { x: s1 * sw * back + .04, z: -.10 - br * .012, kx: -.28 - run * .95 };
  if (!ground) { aL = { x: -.55, z: .75, kx: -.8 }; aR = { x: -.35, z: -.75, kx: -.8 }; }
  const t = A.pose ? A.poseT / A.poseDur : 0, aimX = -Math.PI / 2 - A.aimPitch, k1 = strike(t), w = Math.max(0, -k1), o = Math.max(0, k1);
  const fists = () => { aL = { x: -.78, z: -.16, kx: -2.0 }; aR = { x: -.78, z: .16, kx: -2.0 }; };
  switch (A.pose) {
    case 'jabL': fists(); aL = { x: lerp(-1.0 + w * .35, aimX, o), z: lerp(-.05, -.12, o), kx: lerp(-2.2, -.04, o) }; twist = w * -.35 + o * .55; lean += o * .12; break;
    case 'jabR': fists(); aR = { x: lerp(-1.0 + w * .45, aimX, o), z: lerp(.05, .14, o), kx: lerp(-2.2, -.04, o) }; twist = w * .40 - o * .70; lean += o * .16; break;
    case 'hook': fists(); { const q = ease(clamp((t - .22) / .30, 0, 1)), r = ease(clamp((t - .62) / .38, 0, 1)); aR = { x: lerp(lerp(-.5, aimX + .12, q), -1.05, r), z: lerp(lerp(-1.35, .62, q), .1, r), kx: lerp(lerp(-1.5, -1.05, q), -2.05, r) }; twist = lerp(lerp(.85, -1.05, q), 0, r); roll = lerp(lerp(.12, -.16, q), 0, r); lean += .10; } break;
    case 'guard': aL = { x: -1.45, z: -.26, kx: -2.25 }; aR = { x: -1.45, z: .26, kx: -2.25 }; crunch = .16; break;
    case 'throw': { const q = ease(clamp((t - .12) / .34, 0, 1)), r = ease(clamp((t - .6) / .4, 0, 1)); aR = { x: lerp(lerp(-3.0, aimX + .35, q), -.2, r), z: lerp(-.45, .15, q), kx: lerp(-1.7, -.12, q) }; aL = { x: lerp(-1.4, .25, q), z: .3, kx: -.6 }; twist = lerp(lerp(.75, -.65, q), 0, r); lean += lerp(-.12, .22, q) * (1 - r); } break;
    case 'shootR': aR = { x: lerp(aimX + .5, aimX - .12, o), z: .06, kx: lerp(-1.5, -.06, o) }; aL = { x: -.8, z: .15, kx: -1.5 }; twist = -.28 * o + .18 * w; break;
    case 'shootL': aL = { x: lerp(aimX + .5, aimX - .12, o), z: -.06, kx: lerp(-1.5, -.06, o) }; aR = { x: -.8, z: -.15, kx: -1.5 }; twist = .28 * o - .18 * w; break;
    case 'shoot2': aL = { x: aimX, z: -.10, kx: -.18 - (1 - t) * .22 }; aR = { x: aimX, z: .10, kx: -.18 - (1 - t) * .22 }; lean += .05; break;
    case 'lob': { const q = ease(clamp(t / .5, 0, 1)); aR = { x: lerp(-2.2, -2.75, q), z: .08, kx: lerp(-1.7, -.15, q) }; aL = { x: lerp(-2.2, -2.55, q), z: -.08, kx: lerp(-1.7, -.5, q) }; lean -= .16; } break;
    case 'slam': { const q = ease(clamp((t - .18) / .26, 0, 1)), r = ease(clamp((t - .68) / .32, 0, 1)); aL = { x: lerp(lerp(-3.05, -.75, q), -.2, r), z: lerp(.12, -.05, q), kx: lerp(-.7, -.15, q) }; aR = { x: lerp(lerp(-3.05, -.75, q), -.2, r), z: lerp(-.12, .05, q), kx: lerp(-.7, -.15, q) }; lean += lerp(-.22, .55, q) * (1 - r); } break;
    case 'cast': aR = { x: lerp(-.8, aimX - .15, o), z: -.05, kx: lerp(-1.9, -.18, o) }; aL = { x: -.35, z: .28, kx: -.9 }; twist = -.30 * o; break;
    case 'flex': { const q = Math.sin(clamp(t * 1.2, 0, 1) * Math.PI); aL = { x: lerp(-.4, -.25, q), z: lerp(.2, 1.35, q), kx: lerp(-.8, -2.15, q) }; aR = { x: lerp(-.4, -.25, q), z: lerp(-.2, -1.35, q), kx: lerp(-.8, -2.15, q) }; lean -= .14 * q; } break;
    case 'whistle': aR = { x: -1.75, z: .30, kx: -2.15 }; aL = { x: aimX, z: 0, kx: -.06 }; twist = .25; break;
    case 'dash': aL = { x: .55, z: .25, kx: -.9 }; aR = { x: -.9, z: -.05, kx: -1.9 }; lean = .50; twist = -.45; break;
    case 'dunk': aL = { x: -2.95, z: -.05, kx: -.20 }; aR = { x: -2.95, z: .05, kx: -.20 }; lean -= .12; break;
  }
  const hp = st.holdPose, flying = (hp === 'fly') || A.pose === 'fly';
  if (hp === 'guard') { aL = { x: -1.45, z: -.26, kx: -2.25 }; aR = { x: -1.45, z: .26, kx: -2.25 }; crunch = .16; }
  if (flying) { if (!A.pose || A.pose === 'fly') { aL = { x: .30, z: .34, kx: -.18 }; aR = { x: .30, z: -.34, kx: -.18 }; } lean = .10 + fwd * Math.min(1, spd / 9) * .75; R.legL.j.rotation.x = .10; R.legR.j.rotation.x = -.12; R.legL.k.rotation.x = .22; R.legR.k.rotation.x = .55; R.legL.h.rotation.x = R.legR.h.rotation.x = .75; }
  // blend
  const k = Math.min(1, dt * (A.pose ? 30 : 15)), ks = Math.min(1, dt * 12);
  A.lean = lerp(A.lean, lean, Math.min(1, dt * 10)); A.twist = lerp(A.twist, twist, k); A.roll = lerp(A.roll, roll, ks); A.hipY = lerp(A.hipY ?? hipY, hipY, Math.min(1, dt * 24));
  R.hips.position.y = A.hipY; R.hips.rotation.set(A.lean * .35, hipTwist + A.twist * .25, A.roll * .5);
  R.torso.rotation.set(A.lean * .65 + crunch + br * .008, A.twist * .75 - hipTwist, A.roll * .6);
  for (const l of [R.legL, R.legR]) { l.j.rotation.x -= A.lean * .35; l.j.rotation.y -= A.twist * .2; }
  R.head.rotation.set(-A.lean * .75 - crunch * .8 - A.aimPitch * .55, -A.twist * .85, -A.roll * .7);
  const arm = (a, q) => { a.j.rotation.x = lerp(a.j.rotation.x, q.x - (A.pose || hp ? A.lean * .9 : 0), k); a.j.rotation.z = lerp(a.j.rotation.z, -q.z, k); a.k.rotation.x = lerp(a.k.rotation.x, q.kx, k); };
  arm(R.armL, aL); arm(R.armR, aR);
  // a little weight on jump and landing, nothing rubbery
  A.land = Math.max(0, A.land - dt * 4.2); A.jumpT = Math.max(0, A.jumpT - dt * 6); R.body.scale.setScalar(R.scale);
  // face
  A.blink -= dt; const shut = A.blink < .10; if (A.blink < 0) A.blink = 1.8 + Math.random() * 3.5; R.lids.forEach(l => l.visible = shut);
  const gz = Math.sin((st.idleBreath || 0) * .7 + R.scale * 9) * .12; R.eyes.forEach(e => e.rotation.set(0, gz, 0));
  const m = R.parts.mouth; if (m) { A.mouth = lerp(A.mouth || 0, st.yell ? .65 + .35 * Math.sin((st.idleBreath || 0) * 26) : 0, Math.min(1, dt * 18)); m.visible = A.mouth > .06; m.scale.set(.0155, .0030 + A.mouth * .0105, .0060); }
  for (let i = 0; i < 6; i++) { const d = R.parts['loc' + i]; if (d) { d.rotation.x = lerp(d.rotation.x, -A.lean * .5 - (ground ? 0 : clamp(st.vy * .03, -.4, .3)) + Math.sin(A.phase * 2 + i) * .05 * run, ks); d.rotation.z = lerp(d.rotation.z, A.roll * -.8 + Math.sin(A.phase + i * 1.7) * .05 * run - A.twist * .1, ks); } }
  if (R.thrust) R.thrust.forEach(f => { if (f.visible) f.scale.set(1, .75 + Math.random() * .5, 1); });
}
// Knocked out: go limp and fall the way you were hit.
export function poseDown(R, t) {
  const q = ease(t / .55), L = (o, x) => o.rotation.x = lerp(o.rotation.x, x, .14);
  L(R.legL.j, -.35 * q); L(R.legL.k, .7 * q); L(R.legR.j, -.12); L(R.legR.k, .28); L(R.torso, -.10); L(R.head, .30); L(R.hips, 0);
  for (const [a, s] of [[R.armL, 1], [R.armR, -1]]) { a.j.rotation.x = lerp(a.j.rotation.x, -.25, .14); a.j.rotation.z = lerp(a.j.rotation.z, -s * 1.05 * q, .14); L(a.k, -.45); }
  R.lids.forEach(l => l.visible = true);
}
