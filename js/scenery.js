// Scenery that needs more than boxes: textures with depth, trees with real leaf cards, grass blades,
// sculpted statues and furniture, fluted columns, and the shader that weathers every wall.
import * as THREE from 'three';
import { sculpt, Strands, clamp, mix, sstep, smin, smax, scut, sph, ell, cone, rbox, noise } from './sdf.js';

// Everyone in an online match must get the same map, so the map never uses Math.random.
let seed = 20231;
export const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const rnd = (a, b) => a + rand() * (b - a);

// Draw a colour canvas and a matching height canvas; returns { map, bumpMap }.
function pair(size, draw) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c.getContext('2d'); };
  const c = mk(), h = mk(); h.fillStyle = '#808080'; h.fillRect(0, 0, size, size); draw(c, h, size);
  const t = (g, srgb) => { const x = new THREE.CanvasTexture(g.canvas); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = 8; if (srgb) x.colorSpace = THREE.SRGBColorSpace; return x; };
  return { map: t(c, true), bumpMap: t(h, false) };
}
const speckle = (g, n, s, f) => { for (let i = 0; i < n; i++) { g.fillStyle = f(); const r = rnd(.6, 2.2); g.fillRect(rnd(0, s), rnd(0, s), r, r); } };
const blotch = (g, n, s, f, r0 = 20, r1 = 90) => { for (let i = 0; i < n; i++) { const x = rnd(0, s), y = rnd(0, s), r = rnd(r0, r1); for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) { if (x + ox + r < 0 || x + ox - r > s || y + oy + r < 0 || y + oy - r > s) continue; const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); const c = f(); gr.addColorStop(0, c); gr.addColorStop(1, c.replace(/[\d.]+\)$/, '0)')); g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2); } } };

export const brick = () => pair(512, (g, h, s) => {
  g.fillStyle = '#a89a88'; g.fillRect(0, 0, s, s); speckle(g, 5000, s, () => `rgba(60,50,40,${rnd(.05, .25)})`); h.fillStyle = '#3a3a3a'; h.fillRect(0, 0, s, s);
  const bh = 25.6, bw = 73.14;
  for (let r = 0; r < 20; r++) for (let i = -1; i < 8; i++) {
    const x = i * bw + (r % 2 ? bw / 2 : 0), y = r * bh, w = bw - 4, v = rand();
    g.fillStyle = v < .12 ? `hsl(${rnd(8, 18)},${rnd(22, 34)}%,${rnd(20, 27)}%)` : `hsl(${rnd(8, 17)},${rnd(38, 52)}%,${rnd(29, 39)}%)`; g.beginPath(); g.roundRect(x + 2, y + 2, w, bh - 4, 2.5); g.fill();
    const l = rnd(165, 215) | 0; h.fillStyle = `rgb(${l},${l},${l})`; h.beginPath(); h.roundRect(x + 2, y + 2, w, bh - 4, 3); h.fill();
  }
  speckle(g, 9000, s, () => rand() < .5 ? `rgba(20,8,4,${rnd(.05, .25)})` : `rgba(240,190,160,${rnd(.04, .16)})`); speckle(h, 9000, s, () => `rgba(${rand() < .5 ? 0 : 255},0,0,.10)`);
  blotch(g, 10, s, () => `rgba(30,14,8,${rnd(.05, .16)})`);
});
export const stone = (base = '#b9ad98', bw = 128, bh = 64) => pair(512, (g, h, s) => {
  g.fillStyle = base; g.fillRect(0, 0, s, s); blotch(g, 26, s, () => rand() < .5 ? `rgba(80,66,48,${rnd(.05, .15)})` : `rgba(255,250,235,${rnd(.04, .14)})`);
  for (let y = 0, r = 0; y < s; y += bh, r++) for (let x = (r % 2 ? -bw / 2 : 0); x < s; x += bw) { const l = rnd(-.08, .08); g.fillStyle = l > 0 ? `rgba(255,248,230,${l})` : `rgba(50,40,30,${-l})`; g.fillRect(x, y, bw, bh); const v = 150 + rnd(-14, 14) | 0; h.fillStyle = `rgb(${v},${v},${v})`; h.fillRect(x, y, bw, bh); }
  speckle(g, 12000, s, () => rand() < .6 ? `rgba(50,40,28,${rnd(.05, .22)})` : `rgba(255,252,240,${rnd(.05, .2)})`); speckle(h, 14000, s, () => { const v = rand() < .5 ? 60 : 220; return `rgba(${v},${v},${v},.25)`; });
  for (const [q, c, w] of [[g, 'rgba(60,50,38,.55)', 2.2], [h, '#303030', 4]]) { q.strokeStyle = c; q.lineWidth = w; for (let y = 0, r = 0; y < s; y += bh, r++) { q.beginPath(); q.moveTo(0, y); q.lineTo(s, y); q.stroke(); for (let x = (r % 2 ? bw / 2 : 0); x < s + 1; x += bw) { q.beginPath(); q.moveTo(x, y); q.lineTo(x, y + bh); q.stroke(); } } }
});
export const grass = () => pair(1024, (g, h, s) => {
  g.fillStyle = '#3f5c26'; g.fillRect(0, 0, s, s); blotch(g, 40, s, () => rand() < .5 ? `rgba(110,120,50,${rnd(.06, .2)})` : `rgba(25,50,16,${rnd(.08, .22)})`, 40, 160);
  for (let i = 0; i < 42000; i++) { const x = rnd(0, s), y = rnd(0, s), a = rnd(0, 6.3), l = rnd(4, 11); const L = rnd(17, 40); g.strokeStyle = `hsla(${rnd(72, 104)},${rnd(32, 52)}%,${L}%,.7)`; g.lineWidth = rnd(.8, 1.8); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); const v = L * 5 | 0; h.strokeStyle = `rgba(${v},${v},${v},.6)`; h.lineWidth = 1.4; h.beginPath(); h.moveTo(x, y); h.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); h.stroke(); }
});
export const asphalt = () => pair(512, (g, h, s) => {
  g.fillStyle = '#3d3e42'; g.fillRect(0, 0, s, s); blotch(g, 22, s, () => rand() < .5 ? `rgba(15,15,18,${rnd(.08, .25)})` : `rgba(120,118,112,${rnd(.04, .12)})`, 30, 130);
  speckle(g, 26000, s, () => { const v = rnd(40, 150) | 0; return `rgba(${v},${v},${v},${rnd(.15, .5)})`; }); speckle(h, 26000, s, () => { const v = rnd(0, 255) | 0; return `rgba(${v},${v},${v},.5)`; });
  for (let i = 0; i < 5; i++) { let x = rnd(0, s), y = rnd(0, s), a = rnd(0, 6.3); for (const [q, c, w] of [[g, 'rgba(12,12,14,.8)', 1.6], [h, '#000', 3]]) { q.strokeStyle = c; q.lineWidth = w; } g.beginPath(); h.beginPath(); g.moveTo(x, y); h.moveTo(x, y); for (let k = 0; k < 26; k++) { a += rnd(-.5, .5); x += Math.cos(a) * 9; y += Math.sin(a) * 9; g.lineTo(x, y); h.lineTo(x, y); } g.stroke(); h.stroke(); }
});
export const planks = () => pair(512, (g, h, s) => {
  for (let i = 0; i < 8; i++) { const x = i * 64, L = rnd(22, 32); g.fillStyle = `hsl(${rnd(22, 30)},${rnd(34, 46)}%,${L}%)`; g.fillRect(x, 0, 64, s); h.fillStyle = '#a0a0a0'; h.fillRect(x, 0, 64, s);
    for (let k = 0; k < 46; k++) { const px = x + rnd(2, 62); g.strokeStyle = `rgba(${rand() < .6 ? '25,12,5' : '200,150,100'},${rnd(.06, .3)})`; h.strokeStyle = `rgba(0,0,0,${rnd(.1, .4)})`; for (const q of [g, h]) { q.lineWidth = rnd(.6, 2); q.beginPath(); q.moveTo(px, 0); q.bezierCurveTo(px + rnd(-5, 5), 170, px + rnd(-5, 5), 340, px, s); q.stroke(); } }
    for (const q of [g, h]) { q.fillStyle = 'rgba(0,0,0,.85)'; q.fillRect(x, 0, 2.5, s); } }
});
export const slate = () => pair(512, (g, h, s) => { for (let r = 0; r < 16; r++) for (let i = -1; i < 13; i++) { const x = i * 42.67 + (r % 2 ? 21 : 0), y = r * 32; g.fillStyle = `hsl(${rnd(205, 225)},${rnd(5, 12)}%,${rnd(20, 31)}%)`; g.fillRect(x, y, 42, 32); const gr = h.createLinearGradient(0, y, 0, y + 32); gr.addColorStop(0, '#404040'); gr.addColorStop(1, '#d0d0d0'); h.fillStyle = gr; h.fillRect(x, y, 41, 32); h.fillStyle = '#202020'; h.fillRect(x + 41, y, 2, 32); g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(x, y, 42, 2); g.fillRect(x + 41, y, 1.5, 32); } speckle(g, 8000, s, () => `rgba(255,255,255,${rnd(.02, .09)})`); });

// what you see through a lit shop window at dusk: shelves, bottles, hanging lamps, people-shaped shadows
export function shopTex() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#8a4a16'); gr.addColorStop(.5, '#c67a2c'); gr.addColorStop(1, '#4a260c'); g.fillStyle = gr; g.fillRect(0, 0, 1024, 256);
  blotch(g, 14, 1024, () => `rgba(255,220,150,${rnd(.1, .4)})`, 40, 120);
  for (const y of [70, 112]) { g.fillStyle = '#2c1608'; g.fillRect(0, y, 1024, 5); for (let x = 4; x < 1024; x += rnd(9, 26)) { g.fillStyle = `hsla(${rnd(10, 130)},${rnd(30, 70)}%,${rnd(14, 40)}%,.9)`; const h = rnd(14, 32), w = rnd(5, 10); g.fillRect(x, y - h, w, h); g.fillRect(x + w * .3, y - h - 7, w * .4, 8); } }
  g.fillStyle = '#1c0e06'; g.fillRect(0, 196, 1024, 60); for (let i = 0; i < 11; i++) { const x = rnd(20, 1000), h = rnd(84, 106); g.fillStyle = `rgba(20,10,6,${rnd(.65, .9)})`; g.beginPath(); g.ellipse(x, 256 - h, 9, 12, 0, 0, 7); g.fill(); g.beginPath(); g.roundRect(x - 17, 256 - h + 11, 34, h, 12); g.fill(); }
  for (let i = 0; i < 9; i++) { const x = 60 + i * 112; g.fillStyle = '#120a05'; g.fillRect(x - 1, 0, 2, 26); const l = g.createRadialGradient(x, 32, 0, x, 32, 46); l.addColorStop(0, 'rgba(255,240,200,1)'); l.addColorStop(.2, 'rgba(255,205,120,.7)'); l.addColorStop(1, 'rgba(255,180,80,0)'); g.fillStyle = l; g.fillRect(x - 46, 0, 92, 80); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// Weathering for every static surface: large soft tone changes, and dirt that gathers near the ground.
export function weather(m, dirt = .4) {
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*vec4(position,1.)).xyz; vWN=normalize(mat3(modelMatrix)*normal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWP; varying vec3 vWN;
      float wh(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
      float wn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(wh(i),wh(i+vec3(1,0,0)),f.x),mix(wh(i+vec3(0,1,0)),wh(i+vec3(1,1,0)),f.x),f.y),mix(mix(wh(i+vec3(0,0,1)),wh(i+vec3(1,0,1)),f.x),mix(wh(i+vec3(0,1,1)),wh(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { float n=wn(vWP*.16)*.6+wn(vWP*.55)*.4; diffuseColor.rgb*=.80+.40*n; float side=1.-abs(vWN.y);
        float g=side*smoothstep(1.5,.0,vWP.y+wn(vWP*1.7)*.7)*${dirt.toFixed(2)}; diffuseColor.rgb*=1.-g;
        float streak=side*smoothstep(.55,.85,wn(vec3(vWP.x*1.6,vWP.y*.10,vWP.z*1.6)))*.22; diffuseColor.rgb*=1.-streak*${dirt > 0 ? '1.' : '0.'}; }`);
  };
  m.customProgramCacheKey = () => 'weather' + dirt; return m;
}

// ---------- shapes ----------
// triangular prism, flat side down: spans width w (x), height h (y), depth d (z), centred on x and z, sitting at y = 0
export function prism(w, h, d) {
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); return g;
}
export function flutedColumn(r0, r1, H, flutes = 20) {
  const seg = flutes * 6, ring = 14, p = [], uv = [], idx = [];
  for (let j = 0; j <= ring; j++) { const t = j / ring, r = mix(r0, r1, t) * (1 + Math.sin(t * Math.PI) * .018), end = Math.min(t, 1 - t) < .02 ? 0 : 1; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, f = Math.abs(Math.sin(a * flutes / 2)); const q = r - end * .055 * Math.pow(f, .6) * (r / .78); p.push(Math.cos(a) * q, t * H, Math.sin(a) * q); uv.push(i / seg * 4, t * H * .35); } }
  for (let j = 0; j < ring; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
export const ionicCap = () => sculpt((x, y, z) => { // scrolls front and back under a square slab
  const ax = Math.abs(x), az = Math.abs(z); let d = smax(Math.hypot(x, z) - .74 - y * .12, Math.abs(y - .10) - .12, .03);
  const r = Math.hypot(ax - .74, y - .16), a = Math.atan2(y - .16, ax - .74); let sc = smax(r - .25, az - .72, .03); sc = scut(sc, Math.max(Math.abs(((r * 14 - a / 6.283) % 1 + 1) % 1 - .5) * .07 - .010, .69 - az), .01);
  d = smin(d, sc, .02); d = smin(d, rbox(x, y, z, 0, .30, 0, .84, .10, .70, .02), .02); return smin(d, rbox(x, y, z, 0, .44, 0, .98, .07, .98, .02), .01);
}, [-1.08, -.12, -1.05], [1.08, .56, 1.05], .034);

const addUV = (g, s = 1) => { const p = g.attributes.position, u = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { u[i * 2] = (p.getX(i) + p.getZ(i) * .7) * s; u[i * 2 + 1] = p.getY(i) * s; } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); return g; };

// a tiger in bronze, mid-prowl, about 3.4 m long, facing +x, feet at y = 0
export function tiger() {
  const leg = (x, y, z, hx, hz, kx, fx, s, front) => { const hy = front ? 1.35 : 1.40; let d = cone(x, y, z, hx, hy, hz, kx, .72, hz, front ? .24 : .30, .13); d = smin(d, cone(x, y, z, kx, .72, hz, fx, .14, hz, .125, .095), .08); return smin(d, ell(x, y, z, fx + .10, .10, hz, .20, .11, .14), .07); };
  return addUV(sculpt((x, y, z) => {
    let d = cone(x, y, z, -.95, 1.52, 0, .85, 1.50, 0, .37, .42); d = smin(d, ell(x, y, z, .0, 1.36, 0, .85, .33, .34), .2);
    d = smin(d, cone(x, y, z, .85, 1.62, 0, 1.45, 1.78, 0, .36, .27), .2); d = smin(d, ell(x, y, z, 1.68, 1.82, 0, .33, .30, .29), .12);
    d = smin(d, ell(x, y, z, 1.94, 1.73, 0, .19, .15, .165), .08); d = smin(d, ell(x, y, z, 1.90, 1.60, 0, .15, .065, .12), .05); d = scut(d, rbox(x, y, z, 2.05, 1.655, 0, .16, .016, .16, .01), .03);
    d = smin(d, ell(x, y, z, 2.11, 1.79, 0, .04, .04, .06), .03); d = smin(d, ell(x, y, Math.abs(z), 1.58, 2.10, .19, .05, .10, .085), .05); d = scut(d, sph(x, y, Math.abs(z), 1.93, 1.88, .145, .045), .03); d = smin(d, sph(x, y, Math.abs(z), 1.915, 1.875, .135, .036), .008);
    d = smin(d, ell(x, y, Math.abs(z), .85, 1.50, .22, .34, .36, .20), .12); d = smin(d, ell(x, y, Math.abs(z), -.92, 1.42, .20, .38, .38, .22), .12);
    d = smin(d, leg(x, y, z, .95, -.22, .88, 1.28, 1, true), .12); d = smin(d, leg(x, y, z, .85, .22, .95, .68, 1, true), .12); d = smin(d, leg(x, y, z, -.95, -.22, -.78, -1.20, 1, false), .12); d = smin(d, leg(x, y, z, -.95, .22, -.60, -.62, 1, false), .12);
    d = smin(d, cone(x, y, z, -1.25, 1.58, 0, -1.75, 1.20, .06, .10, .075), .1); d = smin(d, cone(x, y, z, -1.75, 1.20, .06, -2.20, 1.10, .16, .075, .07), .06); d = smin(d, cone(x, y, z, -2.20, 1.10, .16, -2.50, 1.38, .20, .07, .06), .06);
    const st = Math.sin(x * 15 + Math.sin(z * 7 + y * 5) * 1.6); return d + (Math.abs(y - 1.5) < .5 && x < 1.5 ? .012 * sstep(.55, .9, st) : 0) + (noise(x * 14, y * 14, z * 14) - .5) * .012;
  }, [-2.65, -.03, -.52], [2.22, 2.28, .52], .035), .6);
}
// a worn three-seat sofa facing +z, feet at y = 0
export const couch = () => addUV(sculpt((x, y, z) => {
  const ax = Math.abs(x); let d = rbox(x, y, z, 0, .30, 0, 1.50, .17, .56, .05); const puff = (noise(x * 4, y * 4, z * 4) - .5) * .05;
  const cx = x - Math.round(clamp(x / .84, -1, 1)) * .84;
  d = smin(d, rbox(cx, y, z, 0, .53 + .02 * Math.cos(cx * 4), .09, .405, .115, .48, .09) + puff, .015); // seat cushions
  d = smin(d, rbox(cx, y - (z + .33) * -.15, z + (y - .9) * .16, 0, .90, -.33, .405, .30, .13, .10) + puff, .015); // back cushions
  d = smin(d, rbox(x, y, z + (y - .8) * .12, 0, .72, -.50, 1.52, .42, .11, .07), .03); d = smin(d, rbox(ax, y, z, 1.46, .48, 0, .17, .34, .58, .09), .03); d = smin(d, smax(Math.hypot(ax - 1.47, y - .80) - .19, Math.abs(z) - .60, .05), .04);
  return Math.min(d, cone(ax, y, Math.abs(z), 1.38, .0, .46, 1.36, .16, .44, .03, .045));
}, [-1.74, -.02, -.74], [1.74, 1.26, .68], .032), .8);
// Harpo's penguin, as a painted resin mascot
export const penguin = () => sculpt((x, y, z) => {
  const ax = Math.abs(x); let d = ell(x, y, z, 0, .95, 0, .74, .95, .68); d = smin(d, ell(x, y, z, 0, 1.98, .05, .46, .46, .45), .18); d = smin(d, cone(x, y, z, 0, 1.94, .42, 0, 1.88, .80, .13, .03), .06);
  let w = ell(ax + (y - 1.1) * .25, y, z, .80, 1.10, .02, .10, .56, .27); d = smin(d, w, .06); d = smin(d, ell(ax, y, z, .30, .10, .30, .23, .10, .36), .05); return smin(d, cone(x, y, z, 0, .28, -.55, 0, .16, -.85, .20, .05), .1);
}, [-1.05, -.02, -.98], [1.05, 2.52, .9], .045, (x, y, z) => {
  const ax = Math.abs(x); if (y < .24 && z > -.05 && ax > .06) return [.85, .32, .03]; if (z > .48 && y > 1.78 && y < 2.10 && ax < .17) return [.9, .38, .04];
  const e = Math.hypot(ax - .18, y - 2.08); if (z > .3 && e < .045) return [.01, .01, .01]; if (z > .3 && e < .10) return [.85, .85, .82]; const belly = z > .12 && Math.hypot(x / .56, (y - .92) / .80) < 1 || z > .25 && Math.hypot((ax - .17) / .22, (y - 1.95) / .26) < 1; return belly ? [.82, .80, .74] : [.022, .024, .034];
});

// ---------- plants ----------
function leafTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  for (let i = 0; i < 64; i++) { const a = rnd(0, 6.3), r = Math.sqrt(rand()) * 98, x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r, l = rnd(16, 27); g.save(); g.translate(x, y); g.rotate(rnd(0, 6.3)); const L = rnd(20, 42); g.fillStyle = `hsl(${rnd(70, 104)},${rnd(34, 54)}%,${L}%)`; g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, -l * .62, l, 0); g.quadraticCurveTo(0, l * .62, -l, 0); g.fill(); g.strokeStyle = `hsla(80,40%,${L + 14}%,.7)`; g.lineWidth = 1; g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke(); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function trees(scene, spots, hedges, barkMat, wind) {
  const P = [], N = [], U = [], C = [], I = [], bark = new Strands(), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const card = (p, n, size, shade) => { const b = P.length / 3, u = V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).cross(n).normalize(), w = n.clone().cross(u).normalize(); u.lerp(n, rnd(-.5, .5)).normalize(); for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(p.x + (u.x * a + w.x * c) * size, p.y + (u.y * a + w.y * c) * size, p.z + (u.z * a + w.z * c) * size); N.push(n.x, n.y, n.z); U.push(a * .5 + .5, c * .5 + .5); C.push(...shade); } I.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  for (const [x, z, s] of spots) {
    const top = V(x + rnd(-.4, .4), 5.2 * s, z + rnd(-.4, .4)); bark.add(V(x, -.1, z), V((top.x - x) / 5.3, 1, (top.z - z) / 5.3).normalize(), 5.6 * s, .46 * s, .22 * s, V(0, 0, 0), .9, 6, 10);
    const warm = rnd(0, 1), blobs = [];
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283 + rnd(-.3, .3), up = rnd(.35, 1.1), L = rnd(2.6, 4.2) * s, d = V(Math.cos(a), up, Math.sin(a)).normalize(); const o = V(x, rnd(3.4, 5.2) * s, z); bark.add(o, d, L, .15 * s, .035, V(0, .12, 0), .85, 5, 6); blobs.push([o.clone().addScaledVector(d, L * .95), rnd(1.5, 2.2) * s]); }
    blobs.push([V(x, 8.6 * s, z), 2.3 * s]); const mid = V(x, 6.8 * s, z);
    for (const [c, r] of blobs) for (let i = 0; i < 62; i++) { const n = V(rnd(-1, 1), rnd(-.8, 1), rnd(-1, 1)).normalize(), p = c.clone().addScaledVector(n, r * Math.pow(rnd(.2, 1), .4)); const out = p.clone().sub(mid).normalize().lerp(n, .45).add(V(0, .25, 0)).normalize(), dep = clamp(p.distanceTo(mid) / (4.4 * s), .25, 1.1), k = mix(.42, 1.08, dep) * rnd(.82, 1.12); card(p, out, rnd(.50, .82) * s, [k * mix(.95, 1.35, warm), k * mix(1, 1.02, warm), k * mix(.9, .62, warm)]); }
  }
  for (const [x, z] of hedges) for (let i = 0; i < 420; i++) { // clipped hedges: cards hugging a box
    const n = rand() < .42 ? V(0, 1, 0) : rand() < .75 ? V(0, 0, rand() < .5 ? -1 : 1) : V(rand() < .5 ? -1 : 1, 0, 0), p = V(x + (n.x ? n.x * 2.3 : rnd(-2.3, 2.3)), n.y ? 1.98 : rnd(1.08, 1.98), z + (n.z ? n.z * .82 : rnd(-.82, .82))), k = rnd(.45, .85) * (n.y ? 1.1 : mix(.6, 1, p.y - 1)); card(p, n.add(V(rnd(-.4, .4), rnd(0, .5), rnd(-.4, .4))).normalize(), rnd(.16, .26), [k * .85, k, k * .75]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  const m = new THREE.MeshStandardMaterial({ map: leafTex(), alphaTest: .45, side: THREE.DoubleSide, vertexColors: true, roughness: .75, envMapIntensity: .6 });
  m.onBeforeCompile = sh => { sh.uniforms.uT = wind; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed+=vec3(sin(uT*1.3+position.x*.7+position.y),sin(uT*1.9+position.z)*.5,cos(uT*1.1+position.z*.8+position.y))*.045;');
    // both faces of a leaf card shade like the crown they sit on, and let some sun through
    sh.fragmentShader = sh.fragmentShader.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*vec3(.30,.34,.10)*.55;'); };
  const leaves = new THREE.Mesh(g, m); leaves.castShadow = leaves.receiveShadow = true; scene.add(leaves);
  const bg = addUV(bark.build(), .5); const tr = new THREE.Mesh(bg, barkMat); tr.castShadow = tr.receiveShadow = true; scene.add(tr);
}
// short lawn blades as instanced tufts
export function lawn(scene, ok, count, wind) {
  const p = [], n = [], c = [], idx = [];
  for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283 + rnd(-.3, .3), r = rnd(.02, .13), x = Math.cos(a) * r, z = Math.sin(a) * r, h = rnd(.07, .15), w = rnd(.008, .014), dx = Math.cos(a + 1.57) * w, dz = Math.sin(a + 1.57) * w, lx = Math.cos(a) * h * .55, lz = Math.sin(a) * h * .55, b = p.length / 3; p.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x + lx * .35 - dx * .7, h * .6, z + lz * .35 - dz * .7, x + lx * .35 + dx * .7, h * .6, z + lz * .35 + dz * .7, x + lx, h, z + lz); for (let k = 0; k < 5; k++) { n.push(0, 1, 0); const s = [.5, .5, .95, .95, 1.35][k]; c.push(s, s, s); } idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2, b + 2, b + 3, b + 4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(idx);
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .85, color: '#ffffff', envMapIntensity: .5 });
  m.onBeforeCompile = sh => { sh.uniforms.uT = wind; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', '#include <begin_vertex>\n{ vec4 ip=instanceMatrix*vec4(0.,0.,0.,1.); float far=smoothstep(34.,24.,distance(ip.xyz,cameraPosition)); transformed*=far; transformed.xz+=vec2(sin(uT*1.7+ip.x*.6+ip.z*.3),cos(uT*1.3+ip.z*.5))*position.y*.22; }'); sh.fragmentShader = sh.fragmentShader.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'); };
  // split into tiles so whatever is behind the camera is skipped
  const group = new THREE.Group(), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), T = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color(), tiles = new Map();
  for (let i = 0; i < count; i++) { const x = rnd(-26, 26), z = rnd(-40, 42); if (!ok(x, z)) continue; const k = Math.floor(x / 13) + ',' + Math.floor(z / 14); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push([x, z]); }
  for (const list of tiles.values()) { const im = new THREE.InstancedMesh(g, m, list.length); list.forEach(([x, z], i) => { const s = rnd(.75, 1.35); M4.compose(T.set(x, .045, z), Q.setFromAxisAngle(Y, rnd(0, 6.3)), S.set(s, s * rnd(.8, 1.2), s)); im.setMatrixAt(i, M4); im.setColorAt(i, col.setHSL(rnd(.205, .285), rnd(.38, .52), rnd(.15, .24))); }); im.receiveShadow = true; im.computeBoundingSphere(); group.add(im); }
  scene.add(group); return group;
}
