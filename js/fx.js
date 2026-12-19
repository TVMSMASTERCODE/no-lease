// Juice: particles, shockwave rings, trails, afterimages, decals, floating numbers, sound.
import * as THREE from 'three';

let scene, camera;
const tmp = new THREE.Vector3();

// ---------- particle pools (soft round points) ----------
class Pool {
  constructor(n, additive) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.life = new Float32Array(n); this.max = new Float32Array(n); this.grav = new Float32Array(n); this.drag = new Float32Array(n); this.grow = new Float32Array(n); this.s0 = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float uScale;
        void main(){ vC=color; vA=alpha; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=size*uScale/-mv.z; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 d=gl_PointCoord-.5; float r=length(d); if(r>.5) discard; float a=smoothstep(.5,${additive ? '.0' : '.3'},r)*vA; gl_FragColor=vec4(vC*${additive ? '1.6' : '1.0'},a); }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.pts = new THREE.Points(g, m); this.pts.frustumCulled = false; this.mat = m; this.geo = g;
  }
  spawn(x, y, z, vx, vy, vz, color, size, life, grav = 0, drag = 0, grow = 0) {
    const i = this.i; this.i = (this.i + 1) % this.n;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3);
    const c = color.isColor ? color : col(color); this.col.set([c.r, c.g, c.b], i * 3);
    this.size[i] = size; this.s0[i] = size; this.life[i] = life; this.max[i] = life; this.grav[i] = grav; this.drag[i] = drag; this.grow[i] = grow; this.alpha[i] = 1;
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt; const k = i * 3, f = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[k] *= f; this.vel[k + 1] = this.vel[k + 1] * f - this.grav[i] * dt; this.vel[k + 2] *= f;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < .03 && this.grav[i] > 0) { this.pos[k + 1] = .03; this.vel[k + 1] *= -.35; this.vel[k] *= .6; this.vel[k + 2] *= .6; }
      const t = this.life[i] / this.max[i];
      this.alpha[i] = Math.min(1, t * 2.5);
      this.size[i] = this.s0[i] * (1 + this.grow[i] * (1 - t));
    }
    for (const a of ['position', 'color', 'size', 'alpha']) this.geo.attributes[a].needsUpdate = true;
  }
}
const colCache = new Map();
function col(c) { if (!colCache.has(c)) colCache.set(c, new THREE.Color(c)); return colCache.get(c); }

export const FX = { glow: null, smoke: null, rings: [], trails: [], ghosts: [], decals: [], shake: 0, hitstop: 0, fovKick: 0, kick: 0, nums: [] };

export function initFX(s, cam) {
  scene = s; camera = cam;
  FX.glow = new Pool(2400, true); FX.smoke = new Pool(900, false);
  scene.add(FX.smoke.pts); scene.add(FX.glow.pts);
  // decal pool: flat soft discs on the ground
  const dg = new THREE.CircleGeometry(1, 24); dg.rotateX(-Math.PI / 2);
  for (let i = 0; i < 48; i++) {
    const m = new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.visible = false; m.renderOrder = 1; scene.add(m); FX.decals.push({ m, life: 0, max: 1, a: .5 });
  }
}
export function resizeFX(h) { FX.glow.mat.uniforms.uScale.value = h * .9; FX.smoke.mat.uniforms.uScale.value = h * .9; }

const R = (a = 1) => (Math.random() * 2 - 1) * a;

// ---------- emitters ----------
export function sparks(p, color, n = 14, speed = 9, size = .14, dir = null) {
  for (let i = 0; i < n; i++) {
    let vx = R(), vy = Math.random() * .8 + .2, vz = R();
    if (dir) { vx = dir.x + R(.6); vy = dir.y + Math.random() * .7; vz = dir.z + R(.6); }
    const s = speed * (.4 + Math.random() * .8), l = Math.hypot(vx, vy, vz) || 1;
    FX.glow.spawn(p.x, p.y, p.z, vx / l * s, vy / l * s, vz / l * s, color, size * (.6 + Math.random() * .8), .25 + Math.random() * .35, 18, 2);
  }
}
export function puff(p, color = '#e8e2d6', n = 10, speed = 2, size = .6, life = .7) {
  for (let i = 0; i < n; i++) FX.smoke.spawn(p.x + R(.3), p.y + R(.2), p.z + R(.3), R(speed), Math.random() * speed * .6, R(speed), color, size * (.6 + Math.random() * .6), life * (.6 + Math.random() * .6), -.5, 2.5, 1.6);
}
export function glowBurst(p, color, n = 20, speed = 5, size = .35, life = .4) {
  for (let i = 0; i < n; i++) FX.glow.spawn(p.x, p.y, p.z, R(speed), R(speed), R(speed), color, size * (.5 + Math.random()), life * (.5 + Math.random()), 0, 3, .5);
}
export function trailDot(p, color, size = .3, life = .25, drift = 0) {
  FX.glow.spawn(p.x, p.y, p.z, R(drift), R(drift), R(drift), color, size, life, 0, 0, -.6);
}
export function smokeDot(p, color, size = .5, life = .6) {
  FX.smoke.spawn(p.x, p.y, p.z, R(.3), .5 + Math.random() * .5, R(.3), color, size, life, -.3, 1, 1.2);
}
export function confetti(p, n = 40) {
  const C = ['#ffd23e', '#ff4b8a', '#3fc1ff', '#7ee08a', '#ffffff', '#ff8a2a'];
  for (let i = 0; i < n; i++) FX.smoke.spawn(p.x, p.y, p.z, R(5), 4 + Math.random() * 6, R(5), C[i % C.length], .16, 1.4 + Math.random(), 9, 1.2);
}

// shockwave ring (expanding torus-ish flat ring)
const ringGeo = new THREE.RingGeometry(.82, 1, 48); ringGeo.rotateX(-Math.PI / 2);
export function ring(p, color, radius = 4, life = .35, thick = 1, y = .08, vertical = null) {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  m.position.set(p.x, p.y + y, p.z);
  if (vertical) { m.lookAt(tmp.copy(m.position).add(vertical)); m.rotateX(Math.PI / 2); }
  scene.add(m); FX.rings.push({ m, life, max: life, radius, thick });
}
// melee arc: a crescent that sweeps across over its life, bright leading edge and a feathered tail
const arcGeo = new THREE.RingGeometry(.6, 1.2, 40, 3, -Math.PI * .5, Math.PI);
const arcVS = 'varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';
const arcFS = `varying vec2 vP; uniform vec3 c; uniform float prog, fade;
  void main(){ float a=(atan(vP.y,vP.x)+1.5708)/3.14159; float r=length(vP);
    float head=prog, d=head-a; if(d<0.) discard;
    float tail=exp(-d*5.5), edge=smoothstep(.6,.78,r)*smoothstep(1.2,1.0,r), core=smoothstep(.9,1.0,r)*smoothstep(1.12,1.0,r);
    float al=tail*edge*fade; gl_FragColor=vec4(mix(c,vec3(1.),core*.8+ (d<.04?1.:0.)*.6)*1.4, al); }`;
export function slash(origin, yaw, color, size = 2.2, tilt = 0, life = .18) {
  const m = new THREE.Mesh(arcGeo, new THREE.ShaderMaterial({ uniforms: { c: { value: new THREE.Color(color) }, prog: { value: 0 }, fade: { value: 1 } }, vertexShader: arcVS, fragmentShader: arcFS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  m.position.copy(origin); m.rotation.set(-Math.PI / 2 + tilt, 0, 0, 'YXZ'); m.rotation.y = yaw; m.rotateZ(Math.PI / 2);
  m.scale.setScalar(size * .85); scene.add(m); FX.rings.push({ m, life, max: life, radius: size, thick: 1, arc: true, size });
}
// beam (cylinder between two points)
export function beam(a, b, color, width = .12, life = .08) {
  const d = tmp.subVectors(b, a), len = d.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(width, width, len, 8, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.copy(a).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  scene.add(m); FX.rings.push({ m, life, max: life, beam: true, w: width });
}
// afterimage: copy a hero root into a flat tinted ghost
const ghostMats = new Map();
export function ghost(R, color, life = .3) {
  if (!ghostMats.has(color)) ghostMats.set(color, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .45, blending: THREE.AdditiveBlending, depthWrite: false }));
  const mat = ghostMats.get(color).clone(), g = new THREE.Group();
  R.root.updateMatrixWorld(true);
  // freeze the skeleton as it is now: bones that are in no scene keep the matrices they were given
  const bones = R.skel.bones.map(b => { const n = new THREE.Bone(); n.matrixAutoUpdate = n.matrixWorldAutoUpdate = false; n.matrixWorld.copy(b.matrixWorld); return n; });
  const skel = new THREE.Skeleton(bones, R.skel.boneInverses);
  for (const s of R.skins.slice(0, 5)) { const m = new THREE.SkinnedMesh(s.geometry, mat); m.bind(skel, s.bindMatrix); m.frustumCulled = false; g.add(m); }
  for (const h of R.ghostBits) { const m = new THREE.Mesh(h.geometry, mat); m.matrixAutoUpdate = false; m.matrix.copy(h.matrixWorld); g.add(m); }
  scene.add(g); FX.ghosts.push({ g, mat, skel, life, max: life });
}
export function decal(p, color, r = 1, life = 5, a = .55) {
  const d = FX.decals.find(d => d.life <= 0) || FX.decals.reduce((x, y) => x.life < y.life ? x : y);
  d.m.position.set(p.x, (p.groundY ?? 0) + .03 + Math.random() * .01, p.z); d.m.scale.setScalar(r); d.m.material.color.set(color);
  d.m.visible = true; d.life = life; d.max = life; d.a = a; d.m.rotation.y = Math.random() * 6;
}

// ---------- floating numbers (DOM, crisp) ----------
let numLayer;
export function setNumLayer(el) { numLayer = el; }
export function floatNum(p, value, color = '#fff', big = false, key = null, suffix = '', prefix = '') {
  if (!numLayer) return;
  // merge rapid hits on the same target into one rising number
  if (key && typeof value === 'number') {
    const ex = FX.nums.find(n => n.key === key && n.life > .45);
    if (ex) { ex.val += value; ex.el.textContent = prefix + Math.round(ex.val) + suffix; ex.life = Math.max(ex.life, .7); ex.pop = .12; if (big || ex.val >= 60) ex.el.classList.add('big'); return; }
  }
  const el = document.createElement('div'); el.className = 'num' + (big ? ' big' : '');
  el.textContent = typeof value === 'number' ? prefix + Math.round(value) + suffix : value; el.style.color = color;
  numLayer.appendChild(el);
  FX.nums.push({ el, key, val: typeof value === 'number' ? value : 0, p: p.clone().add(new THREE.Vector3(R(.5), 0, R(.5))), vy: 2.6, life: .9, max: .9, pop: .15 });
}

export function updateFX(dt, W, H) {
  FX.glow.update(dt); FX.smoke.update(dt);
  for (let i = FX.rings.length - 1; i >= 0; i--) {
    const r = FX.rings[i]; r.life -= dt; const t = 1 - r.life / r.max;
    if (r.life <= 0) { scene.remove(r.m); r.m.material.dispose(); if (r.beam) r.m.geometry.dispose(); FX.rings.splice(i, 1); continue; }
    if (r.beam) { r.m.material.opacity = 1 - t; const s = 1 - t * .7; r.m.scale.set(s, 1, s); }
    else if (r.arc) { const u = r.m.material.uniforms; u.prog.value = Math.min(1.25, t * 2.2); u.fade.value = t < .5 ? 1 : 1 - (t - .5) * 2; r.m.scale.setScalar(r.size * (.85 + t * .3)); }
    else { const s = .2 + r.radius * (1 - (1 - t) ** 3); r.m.scale.setScalar(s); r.m.material.opacity = (1 - t) * .9; }
  }
  for (let i = FX.ghosts.length - 1; i >= 0; i--) {
    const g = FX.ghosts[i]; g.life -= dt; g.mat.opacity = Math.max(0, g.life / g.max) * .45;
    if (g.life <= 0) { scene.remove(g.g); g.mat.dispose(); g.skel.dispose(); FX.ghosts.splice(i, 1); }
  }
  for (const d of FX.decals) if (d.life > 0) { d.life -= dt; d.m.material.opacity = Math.min(1, d.life / 1.2) * d.a; if (d.life <= 0) d.m.visible = false; }
  for (let i = FX.nums.length - 1; i >= 0; i--) {
    const n = FX.nums[i]; n.life -= dt; n.vy -= 7 * dt; n.p.y += n.vy * dt; n.pop = Math.max(0, n.pop - dt);
    if (n.life <= 0) { n.el.remove(); FX.nums.splice(i, 1); continue; }
    tmp.copy(n.p).project(camera);
    if (tmp.z > 1) { n.el.style.opacity = 0; continue; }
    const dist = camera.position.distanceTo(n.p), ds = Math.max(.55, Math.min(1.15, 14 / dist));
    const sc = ds * (1 + n.pop * 4);
    n.el.style.transform = `translate(${(tmp.x * .5 + .5) * W}px,${(-tmp.y * .5 + .5) * H}px) translate(-50%,-50%) scale(${sc})`;
    n.el.style.opacity = Math.min(1, n.life * 3);
  }
  FX.shake = Math.max(0, FX.shake - dt * 2.8);
  FX.fovKick *= Math.pow(.002, dt);
  FX.kick *= Math.pow(.0005, dt);
}

// ---------- sound (synthesised, no files) ----------
let ac = null, master = null, noiseBuf = null;
export const SND = { on: true, vol: .6 };
export function initAudio() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain(); master.gain.value = SND.vol;
    const comp = ac.createDynamicsCompressor(); master.connect(comp); comp.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { ac = null; }
}
function env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
export function tone(freq, dur = .15, type = 'sine', vol = .3, slide = 0, delay = 0) {
  if (!ac || !SND.on) return; const t = ac.currentTime + delay; freq *= .94 + Math.random() * .12;
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
  env(g, t, .005, vol, dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .05);
}
export function noise(dur = .15, vol = .3, freq = 1200, q = 1, type = 'bandpass', slide = 0, delay = 0) {
  if (!ac || !SND.on) return; const t = ac.currentTime + delay;
  const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ac.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (slide) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t + dur);
  const g = ac.createGain(); env(g, t, .004, vol, dur); s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur + .05);
}
// named sounds
export const sfx = {
  punch: (h = 1) => { noise(.09, .5 * h, 600, 1, 'lowpass'); tone(120, .12, 'sine', .5 * h, .5); },
  heavy: () => { noise(.2, .7, 400, 1, 'lowpass', .4); tone(80, .25, 'sine', .7, .4); tone(160, .08, 'square', .12, .5); },
  whoosh: () => noise(.14, .18, 900, 2, 'bandpass', 2.5),
  bball: () => { tone(180, .09, 'sine', .45, .6); noise(.04, .2, 2500, 3); },
  squeak: () => tone(2400, .06, 'square', .05, 1.3),
  zap: () => { tone(1400, .08, 'sawtooth', .12, .35); tone(700, .1, 'square', .06, .5); },
  missile: () => noise(.3, .2, 2000, 1, 'highpass', .5),
  boom: (s = 1) => { noise(.5 * s, .8, 300, .7, 'lowpass', .3); tone(60, .4 * s, 'sine', .8, .4); },
  hit: () => { tone(1900, .04, 'square', .08); tone(2600, .05, 'sine', .08, 1, .02); },
  crit: () => { tone(2400, .05, 'square', .1); tone(3200, .08, 'sine', .12, 1, .05); },
  kill: () => { tone(523, .12, 'triangle', .3); tone(659, .12, 'triangle', .3, 1, .06); tone(784, .2, 'triangle', .3, 1, .12); },
  hurt: () => { noise(.12, .3, 300, 1, 'lowpass'); },
  heal: () => { tone(660, .15, 'sine', .15, 1.5); tone(990, .2, 'sine', .1, 1.3, .05); },
  bark: () => { noise(.07, .4, 900, 4); tone(420, .07, 'square', .12, .7); noise(.07, .35, 900, 4, 'bandpass', 1, .12); tone(420, .07, 'square', .1, .7, .12); },
  ult: () => { tone(110, .9, 'sawtooth', .25, 2); tone(220, .9, 'square', .1, 2); noise(.8, .3, 300, 1, 'lowpass', 6); },
  ready: () => { tone(880, .1, 'sine', .2); tone(1320, .2, 'sine', .2, 1, .1); },
  jump: () => tone(300, .1, 'sine', .12, 1.8),
  land: () => noise(.08, .2, 300, 1, 'lowpass'),
  dash: () => { noise(.2, .35, 700, 1.5, 'bandpass', 3); },
  shield: () => { tone(500, .3, 'sine', .2, 1.6); tone(750, .3, 'triangle', .1, 1.6); },
  pop: () => { noise(.05, .5, 3000, 2); tone(900, .08, 'sine', .2, .3); },
  honk: () => { tone(300, .2, 'sawtooth', .2, 1.4); tone(450, .2, 'square', .08, 1.4); },
  step: () => noise(.03, .05, 500, 1, 'lowpass'),
  thrust: () => noise(.12, .12, 900, .7, 'lowpass'),
  cap: () => tone(1000, .05, 'sine', .05),
  horn: () => { for (const [f, d] of [[392, 0], [523, .15], [659, .3], [784, .45]]) tone(f, .3, 'sawtooth', .12, 1, d); },
};
export function setVolume(v) { SND.vol = v; if (master) master.gain.value = v; }
