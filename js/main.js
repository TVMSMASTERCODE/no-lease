// NO LEASE: CoMo Showdown — renderer, camera, input, HUD, menus and the main loop.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildWorld } from './world.js';
import { penguin } from './scenery.js';
import { setWorld, rayWorld, groundAt } from './phys.js';
import * as F from './fx.js';
import { HEROES, ORDER, setApi } from './heroes.js';
import { warmup, buildHero, poseHero } from './chars.js';
import * as GM from './game.js';
import { initAI, updateBot, setDiff } from './ai.js';
import { initExtras, updateExtras, cartTime } from './extras.js';
import * as ON from './online.js';

const { G } = GM, faces = {}; // faces: hero portraits for the cards, filled in once the bodies are built
const $ = s => document.querySelector(s);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------- renderer ----------
const canvas = $('#g');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .92;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, .1, 600);
scene.fog = new THREE.Fog('#c9a98a', 70, 420);

// sky: gradient dome with a low golden-hour sun
const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { sun: { value: new THREE.Vector3(-.55, .28, -.78).normalize() } },
  vertexShader: 'varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `varying vec3 vP; uniform vec3 sun;
    float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
    float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
    float fb(vec2 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*n2(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return s; }
    void main(){ vec3 d=normalize(vP); float h=max(d.y,0.); float s=max(dot(d,sun),0.);
      vec3 c=mix(vec3(.80,.56,.36),vec3(.46,.55,.66),smoothstep(.0,.22,h)); c=mix(c,vec3(.10,.22,.47),smoothstep(.10,.75,h));
      c+=vec3(1.,.50,.18)*pow(s,5.)*.42*(1.-smoothstep(.0,.6,h)*.6)+vec3(1.,.78,.5)*pow(s,60.)*.8;
      if(d.y>.015){ vec2 q=d.xz/(d.y+.12)*1.15; float a=fb(q), k=smoothstep(.50,.78,a); float lit=fb(q+normalize(sun.xz)*.16); float sh=clamp((a-lit)*3.2+.55,0.,1.);
        vec3 cc=mix(vec3(.40,.36,.42),vec3(1.12,.86,.64),sh)+vec3(1.,.6,.3)*pow(s,6.)*.7; c=mix(c,cc,k*smoothstep(.015,.16,d.y)*.88);
        float w=fb(vec2(q.x*.5,q.y*2.6)+7.); c=mix(c,vec3(1.,.82,.68),smoothstep(.55,.85,w)*.22*smoothstep(.05,.3,h)); }
      c+=vec3(1.,.92,.75)*pow(s,900.)*7.; if(d.y<0.) c=mix(c,vec3(.30,.26,.22),smoothstep(0.,-.15,d.y));
      gl_FragColor=vec4(c,1.); }`,
}));
scene.add(sky);
// the sky also lights and reflects in everything
{ const ps = new THREE.Scene(), d = sky.clone(); d.material = sky.material.clone(); d.material.fragmentShader = d.material.fragmentShader.replace('*7.;', '*0.;'); ps.add(d); const gen = new THREE.PMREMGenerator(renderer); scene.environment = gen.fromScene(ps, .01, .1, 1000).texture; gen.dispose(); d.material.dispose(); }
scene.environmentIntensity = .95;
const hemi = new THREE.HemisphereLight('#b9cdf0', '#6b5436', .55); scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffcf9a', 3.6); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = sc.bottom = -42; sc.right = sc.top = 42; sc.near = 1; sc.far = 260; sun.shadow.bias = -.0004; sun.shadow.normalBias = .04;
scene.add(sun); scene.add(sun.target);
const fill = new THREE.DirectionalLight('#9fb8ff', .30); fill.position.set(60, 40, 80); scene.add(fill);

// post
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .42, .45, .9); composer.addPass(bloom);
composer.addPass(new OutputPass());
// final grade: gentle contrast, a vignette, fine film grain
const grade = new ShaderPass({ uniforms: { tDiffuse: { value: null }, t: { value: 0 } }, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: `varying vec2 u; uniform sampler2D tDiffuse; uniform float t; void main(){ vec3 c=texture2D(tDiffuse,u).rgb; float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,1.06); c=mix(c,c*c*(3.-2.*c),.28); c+=mix(vec3(-.010,.0,.016),vec3(.014,.004,-.012),l); vec2 q=u-.5; c*=1.-dot(q,q)*.42; c+=(fract(sin(dot(u*vec2(1920.,1080.)+t,vec2(12.9898,78.233)))*43758.5453)-.5)*.018; gl_FragColor=vec4(c,1.); }` });
composer.addPass(grade);

function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix(); F.resizeFX(h);
}
addEventListener('resize', resize);

// ---------- graphics quality ----------
// auto starts high and steps down if the frame rate can't keep up
const Q = { pick: 'auto', level: 2, slow: 0, t: 0, n: 0 };
try { Q.pick = localStorage.getItem('nl-gfx') || 'auto'; } catch (e) {}
function setQuality(l) {
  Q.level = l; renderer.setPixelRatio(Math.min(devicePixelRatio, [.8, 1.1, 1.6][l])); composer.setPixelRatio(renderer.getPixelRatio());
  const sm = [1024, 2048, 3072][l]; if (sun.shadow.mapSize.x !== sm) { sun.shadow.mapSize.set(sm, sm); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  bloom.enabled = l > 0; if (W.lawn) { W.lawn.visible = l > 0; W.lawn.children.forEach(m => { m.userData.full ??= m.count; m.count = l === 2 ? m.userData.full : m.userData.full >> 1; }); }
  G.lowDetail = l === 0; resize();
}
function gfxLabel() { $('#gfx').textContent = 'Graphics: ' + (Q.pick === 'auto' ? 'auto' : ['low', 'medium', 'high'][+Q.pick]); }
function watchFps(dt) { // only while playing, so loading hitches don't count
  if (Q.pick !== 'auto' || G.mode !== 'play' || document.hidden) return; Q.t += dt; Q.n++;
  if (Q.t > 3) { const fps = Q.n / Q.t; Q.t = Q.n = 0; Q.slow = fps < 40 ? Q.slow + 1 : 0; if (Q.slow >= 2 && Q.level > 0) { Q.slow = 0; setQuality(Q.level - 1); } }
}

// ---------- world ----------
G.scene = scene;
const W = buildWorld(scene); G.world = W; setWorld(W);
F.initFX(scene, camera); F.setNumLayer($('#nums'));
setQuality(Q.pick === 'auto' ? 2 : +Q.pick); gfxLabel();

// control point visuals: a glowing ring on the plinth plus a beam of light while being captured
const ptRing = new THREE.Mesh(new THREE.RingGeometry(W.pointR - .35, W.pointR, 64), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .75, side: THREE.DoubleSide, depthWrite: false }));
ptRing.rotation.x = -Math.PI / 2; ptRing.position.set(0, .4, 0); scene.add(ptRing);
const ptFill = new THREE.Mesh(new THREE.CircleGeometry(W.pointR, 64), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .1, depthWrite: false })); ptFill.rotation.x = -Math.PI / 2; ptFill.position.set(0, .39, 0); scene.add(ptFill);
const ptBeam = new THREE.Mesh(new THREE.CylinderGeometry(W.pointR, W.pointR, 30, 48, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color('#ffffff') }, t: { value: 0 } },
  vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: 'varying vec2 vU; uniform vec3 c; uniform float t; void main(){ float a=(1.-vU.y)*(1.-vU.y)*.16*(.7+.3*sin(vU.x*60.+t*3.)); gl_FragColor=vec4(c,a); }' }));
ptBeam.position.set(0, 15.3, 0); scene.add(ptBeam);
// the penguin bounce pad (Harpo's)
const peng = new THREE.Group();
{
  peng.add(new THREE.Mesh(penguin(), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .35, clearcoat: .6 })));
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.4, .15, 24), new THREE.MeshStandardMaterial({ color: '#3fc1ff', emissive: '#1a6a9a', emissiveIntensity: .8 })); pad.position.y = .07; peng.add(pad);
  peng.traverse(o => { if (o.isMesh) o.castShadow = true; });
  peng.position.copy(W.penguin); peng.rotation.y = -Math.PI / 2; scene.add(peng);
}
// pizza health packs
const pizzaSpots = [[-18, -20, 75], [18, 20, 75], [18, -20, 75], [-18, 20, 75], [-43, 0, 150], [43, 0, 150], [0, -46, 75], [0, 46, 75]];
const pizzas = pizzaSpots.map(([x, z, amt]) => {
  const g = new THREE.Group(), y = groundAt(x, z, 20);
  const boxm = new THREE.MeshStandardMaterial({ color: '#f2ead8', roughness: .8 });
  const bx = new THREE.Mesh(new THREE.BoxGeometry(amt > 100 ? .9 : .6, .12, amt > 100 ? .9 : .6), boxm); g.add(bx);
  const sl = new THREE.Mesh(new THREE.ConeGeometry(.3, .55, 3), new THREE.MeshStandardMaterial({ color: '#ffc04a', emissive: '#ff7a1a', emissiveIntensity: .5 })); sl.rotation.z = Math.PI / 2; sl.scale.set(1, 1, .2); sl.position.y = .3; g.add(sl);
  const gl = new THREE.Mesh(new THREE.RingGeometry(.6, .8, 24), new THREE.MeshBasicMaterial({ color: '#7ee08a', transparent: true, opacity: .7, side: THREE.DoubleSide })); gl.rotation.x = -Math.PI / 2; gl.position.y = -.05; g.add(gl);
  g.position.set(x, y + .5, z); scene.add(g);
  return { g, x, z, y, amt, t: 0 };
});

// ---------- game api for the kits ----------
setApi({ later: GM.later, dispose: GM.disposeTree, hurt: GM.hurt, heal: GM.heal, healArea: GM.healArea, melee: GM.melee, splash: GM.splash, shoot: GM.shoot, addPet: GM.addPet, enemiesOf: GM.enemiesOf, alliesOf: GM.alliesOf, center: GM.center });

// ---------- input ----------
const keys = {}, pressed = {};
let mouseL = false, mouseR = false, mLE = false, mRE = false, locked = false, lockFailed = false, lockFails = 0;
// A single refusal can be the browser's cooldown right after Esc; fall back to free-mouse aim only after 3 in a row.
function lockRefused() { if (++lockFails >= 3) lockFailed = true; }
function askLock() { try { const p = canvas.requestPointerLock?.(); if (p?.catch) p.catch(lockRefused); } catch (e) { lockRefused(); } }
document.addEventListener('pointerlockerror', lockRefused);
const look = { sens: .0022, yaw: 0, pitch: 0 };
addEventListener('keydown', e => {
  if (e.repeat) return; keys[e.code] = true; pressed[e.code] = true;
  if (e.code === 'Tab') e.preventDefault();
  if (e.code === 'Escape' && G.mode === 'play') pause(true);
});
addEventListener('keyup', e => { keys[e.code] = false; });
canvas.addEventListener('mousedown', e => {
  F.initAudio();
  if (G.mode !== 'play' || G.menuOpen) return;
  if (!locked && !lockFailed) { askLock(); return; }
  if (!locked && lockFailed && lockFails < 6) askLock(); // keep offering capture while free-mouse aim works
  if (e.button === 0) { mouseL = true; mLE = true; } if (e.button === 2) { mouseR = true; mRE = true; }
});
addEventListener('mouseup', e => { if (e.button === 0) mouseL = false; if (e.button === 2) mouseR = false; });
addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('pointerlockchange', () => { const was = locked; locked = document.pointerLockElement === canvas; if (locked) { lockFails = 0; lockFailed = false; } if (was && !locked && G.mode === 'play') pause(true); });
addEventListener('mousemove', e => {
  if ((!locked && !lockFailed) || G.mode !== 'play' || G.menuOpen) return;
  look.yaw -= e.movementX * look.sens; look.pitch = Math.max(-1.35, Math.min(1.25, look.pitch - e.movementY * look.sens));
});
let pad = null, padPrev = {};
function readPad() {
  const ps = navigator.getGamepads?.() || []; pad = null;
  for (const p of ps) if (p && p.connected) { pad = p; break; }
}
const dz = v => Math.abs(v) < .15 ? 0 : v;

function humanInput(f, dt) {
  const I = f.in; readPad();
  if (G.menuOpen) { for (const k in I) I[k] = typeof I[k] === 'number' ? 0 : false; mLE = mRE = false; return; }
  const b = pad ? pad.buttons.map(x => x.pressed) : [];
  const pe = i => b[i] && !padPrev[i];
  I.fwd = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0); I.side = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  if (pad) { I.fwd -= dz(pad.axes[1]); I.side += dz(pad.axes[0]); look.yaw -= dz(pad.axes[2]) * 3 * dt; look.pitch = Math.max(-1.35, Math.min(1.25, look.pitch - dz(pad.axes[3]) * 2.2 * dt)); }
  I.jump = !!keys.Space || !!b[0]; I.jumpE = !!pressed.Space || pe(0);
  I.down = !!keys.ControlLeft || !!keys.KeyC || !!b[1];
  I.lmb = mouseL || !!b[7]; I.lmbE = mLE || pe(7);
  I.rmb = mouseR || !!b[6]; I.rmbE = mRE || pe(6);
  I.shiftE = !!pressed.ShiftLeft || !!pressed.ShiftRight || pe(4) || pe(10);
  I.eE = !!pressed.KeyE || pe(5) || pe(2);
  I.fE = !!pressed.KeyF || pe(3);
  I.qE = !!pressed.KeyQ || (b[4] && b[5] && (pe(4) || pe(5)));
  if (pad) { if (pe(9)) pause(true); padPrev = { ...b }; }
  mLE = mRE = false;
  f.yaw = look.yaw; f.pitch = look.pitch;
}

// ---------- camera ----------
const camState = { dist: 4.3, shoulder: .85, fov: 70, pos: V(), bob: 0, roll: 0, dip: 0 };
function updateCamera(dt) {
  const f = G.human; if (!f) return;
  const yaw = look.yaw, pitch = look.pitch;
  const dir = V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const right = V(-Math.cos(yaw), 0, Math.sin(yaw));
  const base = f.alive ? f.R.root.position : (G.deathCam || f.pos);
  if (!f.alive && f.lastAttacker?.alive) { // death cam: turn to face whoever got you
    const k = f.lastAttacker.pos, want = Math.atan2(k.x - base.x, k.z - base.z);
    let dy = want - look.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); look.yaw += dy * Math.min(1, dt * 3);
    look.pitch += (-.15 - look.pitch) * Math.min(1, dt * 3);
  }
  const sc = f.R.scale * (f.ultScale || 1);
  const pivot = V(base.x, base.y + 1.65 * sc, base.z).addScaledVector(right, camState.shoulder * Math.min(1.4, sc));
  const want = (f.kind === 'tre' && f.ultT) ? 5.6 : (f.kind === 'angelo' && f.ultT) ? 7 : camState.dist * sc;
  // camera collision: pull in along the ray from the pivot
  const back = dir.clone().negate();
  const hit = rayWorld(pivot, back, want + .3);
  const d = Math.max(.6, Math.min(want, hit - .3));
  camState.curDist = camState.curDist === undefined ? d : (d < camState.curDist ? d : camState.curDist + (d - camState.curDist) * Math.min(1, dt * 5));
  const pos = pivot.clone().addScaledVector(back, camState.curDist);
  // shake + kick
  const sh = F.FX.shake * F.FX.shake * .5;
  pos.x += (Math.random() - .5) * sh; pos.y += (Math.random() - .5) * sh; pos.z += (Math.random() - .5) * sh;
  camera.position.copy(pos);
  camState.roll += ((f.alive ? -f.in.side * .018 : 0) + (f.dash ? -f.in.side * .03 : 0) - camState.roll) * Math.min(1, dt * 8);
  camState.dip += (f.R.anim.land * -.16 - camState.dip) * Math.min(1, dt * 14);
  camera.position.y += camState.dip;
  camera.lookAt(pos.clone().add(dir).add(V(0, F.FX.kick + camState.dip, 0)));
  camera.rotateZ(camState.roll);
  const fov = 70 + F.FX.fovKick + (f.dash ? 6 : 0) + (f.ultT && f.kind !== 'ethan' ? 4 : 0);
  camState.fov += (fov - camState.fov) * Math.min(1, dt * 10);
  camera.fov = camState.fov; camera.updateProjectionMatrix();
  // aim ray from the camera, ignoring yourself, pushed past the hero
  const o = pos.clone(), ad = dir.clone();
  const skip = o.distanceTo(pivot) + .3; o.addScaledVector(ad, skip);
  const r = GM.aimRay(o, ad, 200, f);
  f.aimO.copy(o); f.aimD.copy(ad); f.aimP.copy(o).addScaledVector(ad, Math.max(2, r.t));
  // sun follows the player for crisp shadows
  sun.position.set(base.x - 55, base.y + 60, base.z - 78); sun.target.position.set(base.x, base.y, base.z);
}

// ---------- HUD ----------
const hud = { feed: $('#feed'), line: $('#line'), big: $('#big'), lineT: 0 };
let hpSegs = [];
function setupHud(f) {
  const H = f.H;
  $('#port').textContent = faces[f.kind] ? '' : H.name[0]; $('#port').style.background = faces[f.kind] ? `url(${faces[f.kind]}) 50% 18%/135% no-repeat, linear-gradient(160deg, ${H.color}, #14110f)` : H.color;
  $('#mnm').textContent = H.name.toUpperCase(); $('#mrole').textContent = H.role + (f.team === 1 ? ' · ' + f.name : '');
  const slots = [['lmb', 'LMB'], ['rmb', 'RMB'], ['shift', 'SHIFT'], ['e', 'E'], ['f', 'F']];
  $('#abil').innerHTML = slots.map(([k, l]) => `<div class="ab" id="ab-${k}"><span class="k">${l}</span><span>${H.keys[k]}</span><span class="ch"></span><div class="cd hide"></div></div>`).join('') +
    `<div id="ult"><svg viewBox="0 0 96 96"><circle cx="48" cy="48" r="42" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="8"/><circle id="ultc" cx="48" cy="48" r="42" fill="none" stroke="${H.color}" stroke-width="8" stroke-linecap="round" stroke-dasharray="264" stroke-dashoffset="264"/></svg><span id="ultn">0%</span><small>Q</small></div>`;
  hpSegs = [];
}
function updateHud(dt) {
  const f = G.human; if (!f) return;
  const P = G.point;
  // hp segments: 25 hp each
  const total = f.maxHp + f.maxArmor + Math.max(f.over, 0) + Math.max(f.shield, 0);
  const n = Math.ceil(total / 25);
  if (hpSegs.length !== n) { $('#hpbar').innerHTML = '<i></i>'.repeat(n); hpSegs = [...$('#hpbar').children]; }
  let x = 0; const hpEnd = f.hp, arEnd = hpEnd + f.armor, ovEnd = arEnd + f.over, shEnd = ovEnd + f.shield;
  const low = f.hp < f.maxHp * .3;
  hpSegs.forEach((s, i) => { const v = (i + .5) * 25; s.className = v <= hpEnd ? (low ? 'low' : 'h') : v <= arEnd ? 'a' : v <= ovEnd ? 'o' : v <= shEnd ? 's' : ''; });
  $('#hptxt').innerHTML = `${Math.ceil(f.hp + f.armor + f.over + f.shield)}<small> / ${f.maxHp + f.maxArmor}</small>`;
  const H = f.H;
  for (const k of ['rmb', 'shift', 'e', 'f']) {
    const el = $('#ab-' + k); if (!el) continue;
    let cd = f.cd[k] || 0;
    if (k === 'shift' && H.charges) { el.querySelector('.ch').textContent = f.charges; cd = f.charges > 0 ? 0 : H.chargeTime - f.chargeT; }
    if (k === 'f' && f.fly > 0) cd = 0;
    const c = el.querySelector('.cd'); c.classList.toggle('hide', cd <= 0.05); c.textContent = Math.ceil(cd);
    el.classList.toggle('ready', cd <= .05);
  }
  $('#ultc').setAttribute('stroke-dashoffset', 264 * (1 - (f.ultT ? 1 : f.ult / 100)));
  $('#ultn').textContent = f.ultT ? 'ON' : Math.floor(f.ult) + '%';
  $('#ult').classList.toggle('full', f.ult >= 100 && !f.ultT);
  $('#ammo').innerHTML = H.ammo ? (f.reloadT > 0 ? 'Reloading' : (f.ultT && f.kind === 'ryan' ? '∞' : f.ammo) + `<small> / ${H.ammo}</small>`) : '';
  // objective
  $('#sg').textContent = Math.floor(P.score[0]) + '%'; $('#sr').textContent = Math.floor(P.score[1]) + '%';
  const ownerCol = P.owner === 0 ? '#ffc22e' : P.owner === 1 ? '#ff4a5e' : '#ffffff';
  const capCol = P.capTeam === 0 ? '#ffc22e' : '#ff4a5e';
  $('#ptc').setAttribute('stroke', P.cap > 0 ? capCol : ownerCol);
  $('#ptc').setAttribute('stroke-dashoffset', 176 * (1 - (P.cap > 0 ? P.cap / 100 : P.owner >= 0 ? 1 : 0)));
  $('#ptl').style.color = ownerCol;
  const ot = $('#objtxt');
  if (P.locked > 0) { ot.textContent = 'Point unlocks in ' + Math.ceil(P.locked); ot.className = ''; }
  else if (P.overtime) { ot.textContent = 'OVERTIME'; ot.className = 'ot'; }
  else if (P.contested) { ot.textContent = 'CONTESTED'; ot.className = ''; }
  else if (P.cap > 0) { ot.textContent = (P.capTeam === f.team ? 'Capturing' : 'They\'re capturing') + ' the Columns'; ot.className = ''; }
  else if (P.owner === -1) { ot.textContent = 'Capture the Columns'; ot.className = ''; }
  else { ot.textContent = P.owner === f.team ? 'Hold the Columns' : 'Take back the Columns'; ot.className = ''; }
  // point visuals
  const pc = new THREE.Color(P.cap > 0 ? capCol : ownerCol);
  ptRing.material.color.copy(pc); ptFill.material.color.copy(pc); ptBeam.material.uniforms.c.value.copy(pc); ptBeam.material.uniforms.t.value = G.time;
  ptFill.material.opacity = .08 + (P.contested ? Math.abs(Math.sin(G.time * 6)) * .12 : 0);
  // death
  const dd = $('#dead');
  if (!f.alive) { dd.classList.remove('hide'); dd.innerHTML = `Respawning in ${Math.ceil(f.respawnT)}<small>${f.lastAttacker ? 'Taken out by ' + esc(f.lastAttacker.name) : 'Oops.'} · Esc to switch roommate</small>`; }
  else dd.classList.add('hide');
  // damage vignette
  hud.vig = Math.max(0, (hud.vig || 0) - dt * 2); $('#vig').style.opacity = Math.max(hud.vig, f.alive && f.hp < f.maxHp * .3 ? .35 + Math.sin(G.time * 5) * .1 : 0);
  hud.hm = Math.max(0, (hud.hm || 0) - dt * 4); $('#hm').style.opacity = hud.hm; $('#hm').style.transform = `translate(-50%,-50%) rotate(45deg) scale(${1 + hud.hm * .3})`;
  $('#tip').style.display = locked ? 'none' : ''; $('#tip').textContent = lockFailed ? 'Mouse capture is blocked here: move the mouse to aim, click to fire, Esc for menu' : 'Click to aim · Esc for menu · Tab for scores';
  hud.lineT -= dt; if (hud.lineT <= 0) hud.line.textContent = '';
  for (const d of [...$('#dmgdir').children]) { d._t -= dt; d.style.opacity = Math.max(0, d._t); if (d._t <= 0) d.remove(); else d.style.transform = `rotate(${relAngle(d._from, f)}rad)`; }
  // scoreboard
  $('#board').classList.toggle('hide', !keys.Tab);
  if (keys.Tab) {
    const rows = G.fighters.slice().sort((a, b) => a.team - b.team || b.k.kills - a.k.kills);
    $('#board').innerHTML = `<table><tr><th>Roommate</th><th>KO</th><th>Downs</th><th>Damage</th><th>Healing</th></tr>${rows.map(r => `<tr class="${r.team ? 'r' : 'g'}${r === f ? ' me' : ''}"><td>${esc(r.name)}${r === f ? ' (you)' : ''}${r.owner && r !== f ? ` <small>${esc(r.H.name)}</small>` : ''}</td><td>${r.k.kills}</td><td>${r.k.deaths}</td><td>${Math.round(r.k.dmg)}</td><td>${Math.round(r.k.heal)}</td></tr>`).join('')}</table>`;
  }
}
function relAngle(from, f) { const a = Math.atan2(from.x - f.pos.x, from.z - f.pos.z); return -(a - look.yaw) + Math.PI; }
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function feedMsg(html) {
  const m = document.createElement('div'); m.className = 'msg'; m.innerHTML = html; hud.feed.prepend(m);
  while (hud.feed.children.length > 6) hud.feed.lastChild.remove();
  setTimeout(() => m.remove(), 7000);
}
function bigText(t, col = '#fff') { const b = hud.big; b.textContent = t; b.style.color = col; b.classList.remove('on'); void b.offsetWidth; b.classList.add('on'); }
function sayLine(f, text) { hud.line.innerHTML = `<b style="color:${f ? GM.TEAMCOL[f.team] : '#fff'}">${f ? esc(f.H.name) : ''}</b> ${esc(text)}`; hud.lineT = 2.6; }
const tag = f => `<b class="${f.team ? 'r' : 'g'}">${esc(f.name)}</b>`;

G.onEvent = (type, d) => {
  const me = G.human;
  if (type === 'hitmarker') { hud.hm = 1; const el = $('#hm'); el.className = d.kill ? 'kill' : d.crit ? 'crit' : ''; }
  if (type === 'hurt') { hud.vig = Math.min(.8, (hud.vig || 0) + d.amt / 120); if (d.from) { const i = document.createElement('i'); i._from = d.from.clone(); i._t = 1; $('#dmgdir').appendChild(i); } }
  if (type === 'kill') {
    const quip = d.killer && Math.random() < .5 ? ` <em>"${esc(d.killer.H.lines.kill[Math.floor(Math.random() * d.killer.H.lines.kill.length)])}"</em>` : '';
    feedMsg(d.killer ? `${tag(d.killer)} ${esc(d.verb)} ${tag(d.victim)}${quip}` : `${tag(d.victim)} ${esc(d.verb)}`);
    if (d.killer === me) { bigText(d.victim.kind === 'angelo' && me.kind === 'tre' ? 'REMATCH WON' : d.victim.kind === 'tre' && me.kind === 'angelo' ? 'REMATCH WON' : 'KNOCKED OUT', '#ffc22e'); }
    if (d.victim === me) G.deathCam = me.pos.clone();
    if (d.killer && (d.killer.kind === 'tre' && d.victim.kind === 'angelo' || d.killer.kind === 'angelo' && d.victim.kind === 'tre')) feedMsg(`<b>REMATCH!</b> <em>Tre vs Angelo, round ${Math.floor(Math.random() * 40) + 2}</em>`);
  }
  if (!me) return;
  if (type === 'line' && d.f && (d.f === me || d.f.pos.distanceTo(me.pos) < 30)) sayLine(d.f, d.text);
  if (type === 'say') { hud.line.innerHTML = `<b>${esc(d.text)}</b>`; hud.lineT = 1.4; }
  if (type === 'ult' && d.f === me) { bigText(me.H.keys.q + '!', me.H.color); F.FX.fovKick = 16; F.FX.shake = .5; }
  if (type === 'ult' && d.f !== me && d.f.pos.distanceTo(me.pos) < 40) feedMsg(`${tag(d.f)} <em>used</em> <b>${esc(d.f.H.keys.q)}</b>`);
  if (type === 'ultready') bigText('ULT READY · Q', me.H.color);
  if (type === 'captured') { bigText(d.team === me.team ? 'WE HAVE THE COLUMNS' : 'THEY TOOK THE COLUMNS', GM.TEAMCOL[d.team]); F.sfx.horn(); feedMsg(`<b class="${d.team ? 'r' : 'g'}">${GM.TEAMNAME[d.team]}</b> <em>took the Columns.</em>`); }
  if (type === 'fizz') { hud.vig = .6; feedMsg('<em>You got FIZZED. Sticky.</em>'); }
  if (type === 'win' && !G.ended) endMatch(d.team);
  if (type === 'respawn' && d.f === me) { look.yaw = me.yaw; look.pitch = 0; G.deathCam = null; if (!G.net && G.pendingHero && G.pendingHero !== me.kind) swapHero(G.pendingHero); }
};

// ---------- menus ----------
let chosen = 'tre', diffK = 'normal';
function cardHtml(k, small) {
  const H = HEROES[k];
  return `<button class="card${k === chosen ? ' sel' : ''}" data-h="${k}" style="--c:${H.color}">${faces[k] ? `<img src="${faces[k]}" alt="">` : '<i class="ph"></i>'}<h3>${H.name}</h3><div class="r">${H.role}</div>${small ? '' : `<p>${H.blurb}</p><ul>${Object.entries(H.keys).map(([a, b]) => `<li><b>${a.toUpperCase()}</b>${b}</li>`).join('')}</ul>`}</button>`;
}
function renderCards() {
  $('#cards').innerHTML = ORDER.map(k => cardHtml(k)).join('');
  $('#cards2').innerHTML = $('#cards3').innerHTML = ORDER.map(k => cardHtml(k, true)).join('');
}
renderCards();
document.addEventListener('click', e => {
  const c = e.target.closest('.card');
  if (c) {
    chosen = c.dataset.h; renderCards(); F.initAudio(); F.sfx.cap();
    ON.setKind(chosen);
    if (G.mode === 'pause') { G.pendingHero = chosen; if (G.human && (GM.inSpawn(G.human, G.human.team) || !G.human.alive)) { if (G.human.alive && chosen !== G.human.kind) swapHero(chosen); } }
    return;
  }
  const d = e.target.closest('[data-d]');
  if (d) { diffK = d.dataset.d; document.querySelectorAll('[data-d]').forEach(b => b.classList.toggle('on', b === d)); }
});
$('#gfx').onclick = () => { const o = ['auto', '2', '1', '0']; Q.pick = o[(o.indexOf(Q.pick) + 1) % 4]; try { localStorage.setItem('nl-gfx', Q.pick); } catch (e) {} setQuality(Q.pick === 'auto' ? 2 : +Q.pick); gfxLabel(); };
$('#snd').onclick = () => { F.SND.on = !F.SND.on; $('#snd').textContent = 'Sound: ' + (F.SND.on ? 'on' : 'off'); };
$('#play').onclick = () => { F.initAudio(); startMatch(); };
$('#resume').onclick = () => pause(false);
$('#quit').onclick = () => { ON.leave(); $('#pause').classList.add('hide'); toTitle(); };
$('#again').onclick = () => { if (G.net) { ON.rematch(); return; } $('#endsc').classList.add('hide'); startMatch(); };
$('#totitle').onclick = () => { ON.leave(); $('#endsc').classList.add('hide'); toTitle(); };

function pause(on) {
  if (on) { if (G.mode !== 'play' || G.menuOpen) return; if (G.net) G.menuOpen = true; else G.mode = 'pause'; $('#ptitle').textContent = G.net ? 'MENU' : 'PAUSED'; mouseL = mouseR = false; document.exitPointerLock?.(); $('#pause').classList.remove('hide'); chosen = G.human?.kind || chosen; renderCards(); }
  else { G.menuOpen = false; if (G.mode === 'pause') G.mode = 'play'; $('#pause').classList.add('hide'); askLock(); }
}
function toTitle() { clearMatch(); G.menuOpen = false; $('#pause').classList.add('hide'); $('#endsc').classList.add('hide'); $('#lobby').classList.add('hide'); G.mode = 'menu'; $('#hud').classList.add('hide'); $('#title').classList.remove('hide'); renderCards(); }

function clearMatch() {
  for (const f of G.fighters) f.H.endUlt?.(f, G, true);
  G.timers.length = 0; G.pendingHero = null; G.deathCam = null; G.ended = false;
  for (const f of G.fighters) retire(f);
  for (const p of G.projs) if (p.mesh) scene.remove(p.mesh);
  for (const p of G.pets) if (p.mesh) scene.remove(p.mesh);
  G.fighters = []; G.projs = []; G.pets = []; G.corpses = []; G.human = null;
  hud.feed.innerHTML = '';
}
function startMatch() {
  clearMatch(); setDiff(diffK);
  G.point = { owner: -1, cap: 0, capTeam: -1, score: [0, 0], contested: false, overtime: false, locked: 10 };
  // Gold: you + the other three roommates (bots). Black: all four in costumes.
  const mine = chosen;
  G.human = GM.makeFighter(mine, 0, false);
  for (const k of ORDER) if (k !== mine) GM.makeFighter(k, 0, true);
  for (const k of ORDER) GM.makeFighter(k, 1, true);
  look.yaw = 0; look.pitch = -.05;
  setupHud(G.human);
  G.mode = 'play'; G.time = 0; G.ended = false;
  $('#title').classList.add('hide'); $('#hud').classList.remove('hide');
  askLock();
  bigText('LAST CALL AT THE COLUMNS', '#ffc22e');
  GM.later(.6, () => feedMsg('<b>Group chat</b> <em>whoever holds the Columns keeps the lease. loser pays utilities.</em>'));
}
// online match: the host's roster says who stands where
function startNet(list, diff) {
  clearMatch(); setDiff(diff); G.menuOpen = false; $('#pause').classList.add('hide');
  G.point = { owner: -1, cap: 0, capTeam: -1, score: [0, 0], contested: false, overtime: false, locked: 10 };
  for (const [k, t] of list) GM.makeFighter(k, t, true);
  G.mode = 'play'; G.time = 0; for (const p of pizzas) { p.t = 0; p.g.visible = true; }
  $('#title').classList.add('hide'); $('#hud').classList.remove('hide'); askLock(); bigText('LAST CALL AT THE COLUMNS', '#ffc22e');
}
function possess(f) { G.human = f; look.yaw = f.yaw; look.pitch = -.05; setupHud(f); }
function replaceAt(i, kind) {
  const old = G.fighters[i]; old.H.endUlt?.(old, G, true); const nf = GM.makeFighter(kind, old.team, old.isBot); G.fighters.pop(); G.fighters.splice(i, 1, nf);
  nf.id = i; nf.k = old.k; nf.pos.copy(old.pos); nf.yaw = old.yaw; nf.alive = old.alive; nf.respawnT = old.respawnT; nf.life = old.life; nf.owner = old.owner; nf.synced = old.synced; nf.R.root.position.copy(nf.pos);
  if (!nf.alive) { nf.R.root.visible = false; if (nf.R.drone) nf.R.drone.visible = false; } retire(old); if (G.human === old) possess(nf); return nf;
}
ON.initOnline({ startNet, replaceAt, possess, toTitle, endMatch, toLobby: () => { toTitle(); $('#title').classList.add('hide'); }, diff: () => diffK, chosen: () => chosen, cart: cartTime,
  pizzas: m => { if (m === undefined) return pizzas.reduce((a, p, i) => a | (p.t > 0 ? 1 << i : 0), 0); pizzas.forEach((p, i) => { const off = !!(m & 1 << i); if (off && p.t <= 0) { F.sfx.heal(); F.glowBurst(p.g.position, '#9dffb0', 16, 3, .35, .4); } p.t = off ? 1 : 0; p.g.visible = !off; }); },
  feed: (n, t) => feedMsg(`<b>${esc(n)}</b> <em>${esc(t)}</em>`), background: dt => step(dt, true) });
// take a fighter out of the match for good: its queued timers die and its GPU memory is freed
function retire(f) {
  f.gone = true; f.alive = false;
  GM.disposeTree(f.R.root); GM.disposeTree(f.R.drone);
  if (f.blob) { scene.remove(f.blob); f.blob.material.dispose(); }
}
function swapHero(kind) {
  const old = G.human; if (!old || old.kind === kind) return;
  old.H.endUlt?.(old, G, true);
  const i = G.fighters.indexOf(old);
  retire(old);
  G.fighters.splice(i, 1);
  // keep the roster to one of each hero on Gold: swap with the bot playing that hero
  const bot = G.fighters.find(x => x.team === 0 && x.kind === kind);
  const nf = GM.makeFighter(kind, 0, false);
  G.fighters.pop(); G.fighters.splice(i, 0, nf);
  nf.k = old.k; nf.pos.copy(old.pos); nf.yaw = old.yaw; nf.alive = old.alive; nf.respawnT = old.respawnT; if (!nf.alive) { nf.R.root.visible = false; if (nf.R.drone) nf.R.drone.visible = false; }
  if (bot) { // the bot takes over your old hero
    bot.H.endUlt?.(bot, G, true);
    const bi = G.fighters.indexOf(bot); retire(bot); G.fighters.splice(bi, 1);
    const nb = GM.makeFighter(old.kind, 0, true); nb.k = bot.k; nb.pos.copy(bot.pos); nb.yaw = bot.yaw; nb.alive = bot.alive; nb.respawnT = bot.respawnT; if (!nb.alive) { nb.R.root.visible = false; if (nb.R.drone) nb.R.drone.visible = false; }
  }
  G.fighters.forEach((f, j) => f.id = j);
  G.human = nf; G.pendingHero = null; setupHud(nf);
}
function endMatch(team) {
  if (G.ended) return; G.ended = true; ON.matchOver(team);
  GM.later(2.2, () => {
    G.mode = 'end'; document.exitPointerLock?.();
    const me = G.human, win = team === me.team;
    $('#endt').textContent = win ? 'YOU KEEP THE LEASE' : 'EVICTED';
    const all = G.fighters;
    const mvp = all.slice().sort((a, b) => (b.k.kills * 3 + b.k.dmg / 100 + b.k.heal / 80) - (a.k.kills * 3 + a.k.dmg / 100 + a.k.heal / 80))[0];
    $('#mvp').textContent = 'MVP: ' + mvp.name + (mvp === me ? ' (you!)' : '');
    const pick = (fn) => all.slice().sort((a, b) => fn(b) - fn(a))[0];
    const badges = [
      ['Most KOs', pick(f => f.k.kills), f => f.k.kills + ' knockouts'],
      ['Damage dealer', pick(f => f.k.dmg), f => Math.round(f.k.dmg) + ' damage'],
      ['Team mom', pick(f => f.k.heal), f => Math.round(f.k.heal) + ' healing'],
      ['Floor inspector', pick(f => f.k.deaths), f => f.k.deaths + ' times on the floor'],
    ];
    $('#badges').innerHTML = badges.map(([t, f, s]) => `<div><b>${t}</b>${esc(f.name)}<br>${s(f)}</div>`).join('');
    $('#again').textContent = G.net && !ON.isHost() ? 'Waiting for the host…' : 'Rematch'; $('#again').disabled = !!G.net && !ON.isHost(); $('#totitle').textContent = G.net ? 'Leave room' : 'Pick someone else';
    $('#pause').classList.add('hide'); G.menuOpen = false; $('#endsc').classList.remove('hide'); $('#hud').classList.add('hide');
  });
  bigText(team === G.human.team ? 'VICTORY' : 'DEFEAT', GM.TEAMCOL[team]); F.sfx.horn();
  for (const f of G.fighters) if (f.team === team && f.alive) F.confetti(GM.center(f), 60);
}

// soft contact shadows under every fighter (reads height while jumping/flying)
const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const blobGeo = new THREE.PlaneGeometry(1.4, 1.4); blobGeo.rotateX(-Math.PI / 2);
function updateBlobs() {
  for (const f of G.fighters) {
    if (!f.blob) { f.blob = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })); f.blob.renderOrder = 2; scene.add(f.blob); }
    const vis = f.alive; f.blob.visible = vis; if (!vis) continue;
    const gy = groundAt(f.pos.x, f.pos.z, f.pos.y + .3), h = f.pos.y - gy;
    f.blob.position.set(f.pos.x, gy + .04, f.pos.z); f.blob.material.opacity = Math.max(0, 1 - h / 8); f.blob.scale.setScalar(f.R.scale * (f.ultScale || 1) * (1 + h * .05));
  }
}

// ---------- the loop ----------
const frus = new THREE.Frustum(), fm = new THREE.Matrix4(), fs = new THREE.Sphere();
// skinned bodies can't be culled by three.js, so skip whole fighters that are off screen, and hair detail that is too far to see
function cullFighters() {
  camera.updateMatrixWorld(); frus.setFromProjectionMatrix(fm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const f of G.fighters) { if (!f.R.root.visible) continue; const p = f.R.root.position, d = p.distanceTo(camera.position); fs.center.set(p.x, p.y + 1, p.z); fs.radius = 2.6; if (f !== G.human && d > 12 && !frus.intersectsSphere(fs)) { f.R.root.visible = false; f._culled = true; } else if (f.R.fine) for (const m of f.R.fine) m.visible = d < (G.lowDetail ? 14 : 34); }
}
const clock = new THREE.Clock();
let fpsT = 0, fpsN = 0, accSim = 0;
const STEP = 1 / 120;
function frame() {
  requestAnimationFrame(frame); ON.frameDrawn();
  step(Math.min(clock.getDelta(), 1 / 20));
}
// one simulation + render step; window.__step lets a test drive the game when the tab is throttled
function step(dt, hidden) {
  watchFps(dt); fpsT += dt; fpsN++; if (fpsT > .5) { $('#fps').textContent = Math.round(fpsN / fpsT) + ' fps'; fpsT = fpsN = 0; }
  if (G.mode === 'play' || G.mode === 'end') {
    // hit stop: slow the whole sim for a few frames on heavy hits
    let simDt = dt;
    if (G.net) F.FX.hitstop = 0;
    if (F.FX.hitstop > 0) { F.FX.hitstop -= dt; simDt = dt * .08; }
    G.time += simDt;
    if (G.human && G.mode === 'play') humanInput(G.human, dt);
    if (!G.net || ON.isHost()) for (const f of G.fighters) if (f.isBot) updateBot(f, simDt);
    for (const f of G.fighters) GM.updateFighter(f, simDt);
    GM.updateProjs(simDt); GM.updatePets(simDt); GM.updateCorpses(simDt); GM.updateTimers(simDt);
    updateExtras(simDt, G.human); updateBlobs();
    if (G.mode === 'play' && (!G.net || ON.isHost())) GM.updatePoint(simDt);
    for (const k in pressed) pressed[k] = false;
    // pizza pickups
    for (const p of pizzas) {
      if (G.net && !ON.isHost()) { p.g.rotation.y += dt * 1.5; continue; }
      if (p.t > 0) { p.t -= simDt; p.g.visible = p.t <= 0; continue; }
      p.g.rotation.y += dt * 1.5; p.g.position.y = p.y + .5 + Math.sin(G.time * 3) * .12;
      for (const f of G.fighters) if (f.alive && f.hp < f.maxHp && Math.hypot(f.pos.x - p.x, f.pos.z - p.z) < 1.3 && Math.abs(f.pos.y - p.y) < 2) { GM.heal(f, p.amt, null); p.t = p.amt > 100 ? 15 : 10; p.g.visible = false; F.sfx.heal(); F.glowBurst(GM.center(f), '#9dffb0', 16, 3, .35, .4); if (f === G.human) feedMsg('<em>Shakespeare\'s slice. Still warm.</em>'); break; }
    }
    // penguin squash
    G.penguinSquash = Math.max(0, (G.penguinSquash || 0) - dt * 3); peng.scale.set(1 + G.penguinSquash * .3, 1 - G.penguinSquash * .45, 1 + G.penguinSquash * .3);
    updateCamera(dt);
    for (const f of G.fighters) if (f._culled) { f._culled = false; f.R.root.visible = true; }
    for (const f of G.fighters) if (f !== G.human && f.alive) { const near = f.pos.distanceTo(camera.position) < 2.2 || V(f.pos.x, f.pos.y + 1, f.pos.z).distanceTo(camera.position) < 1.6; f.R.root.visible = !near; if (f.R.drone) f.R.drone.visible = !near; }
    F.updateFX(dt, innerWidth, innerHeight);
    updateHud(dt);
  } else if (G.mode === 'photo') {
    F.updateFX(dt, innerWidth, innerHeight);
  } else {
    // menu: slow orbit around the Columns
    G.time += dt;
    const a = G.time * .08;
    camera.position.set(Math.sin(a) * 38, 14 + Math.sin(G.time * .2) * 3, Math.cos(a) * 38); camera.lookAt(0, 5, 0);
    camera.fov = 60; camera.updateProjectionMatrix();
    sun.position.set(-55, 60, -78); sun.target.position.set(0, 0, 0);
    F.updateFX(dt, innerWidth, innerHeight);
  }
  ON.tick(dt); if (hidden) return; ON.plates(camera, innerWidth, innerHeight);
  cullFighters(); W.wind.value += dt; grade.uniforms.t.value = (G.time * 60) % 100; composer.render();
}
initAI(G, { enemiesOf: GM.enemiesOf, alliesOf: GM.alliesOf, center: GM.center });
initExtras(scene, G, { hurt: GM.hurt, center: GM.center });
// Sculpt every body once while the title is up, then photograph each roommate for the cards.
function portrait(kind, team) {
  const s = new THREE.Scene(), R = buildHero(kind, team), c = new THREE.PerspectiveCamera(24, .82, .1, 20), o = document.createElement('canvas'); o.width = 328; o.height = 400;
  s.environment = scene.environment; s.environmentIntensity = .9; R.fx.rim.value = .5; R.fx.rimCol.value.set(HEROES[kind].color); s.add(R.root);
  const k = new THREE.DirectionalLight('#ffdcb4', 3.4), b = new THREE.DirectionalLight(HEROES[kind].color, 2.6); k.position.set(2, 3, 3); b.position.set(-3, 2, -2.5); s.add(k, b);
  for (let i = 0; i < 30; i++) poseHero(R, { hspeed: 0, onGround: true, vy: 0, localX: 0, localZ: 1, idleBreath: .5 }, .03);
  R.lids.forEach(l => l.visible = false); R.root.rotation.y = -.32; const y = 1.47 * R.scale; c.position.set(0, y + .04, 2.25); c.lookAt(0, y, 0);
  const pr = renderer.getPixelRatio(), bg = renderer.getClearAlpha(); renderer.setPixelRatio(1); renderer.setSize(328, 400, false); renderer.setClearColor(0, 0); renderer.render(s, c); o.getContext('2d').drawImage(canvas, 0, 0);
  renderer.setClearColor(0, bg); renderer.setPixelRatio(pr); resize(); GM.disposeTree(R.root); return o.toDataURL('image/webp', .9);
}
G.ready = false;
// Let the page paint between jobs. Timers are slowed to a crawl in a background tab, messages are not.
const breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
(async () => {
  const jobs = warmup().concat(ORDER.map(k => () => { faces[k] = portrait(k, 0); renderCards(); }));
  for (let i = 0; i < jobs.length; i++) { $('#load').textContent = `Sculpting roommates… ${Math.round(i / jobs.length * 100)}%`; await breathe(); try { jobs[i](); } catch (e) { console.error(e); } }
  G.ready = true; $('#play').disabled = $('#online').disabled = false;
  $('#load').textContent = 'Click a roommate, then Play. The game captures your mouse; press Esc to get it back.'; G.onReady?.();
})();
frame();
// expose for debugging
window.__G = G; window.__step = dt => step(dt); window.__cam = camera;
