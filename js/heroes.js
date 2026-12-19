// The four kits. Each function gets the fighter f and the game G (passed in, so no import cycle).
import * as THREE from 'three';
import * as F from './fx.js';
import { buildHero, buildDog } from './chars.js';
import { groundAt, lineOfSight, moveBody, rayWorld } from './phys.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
let api = null; // game helpers, set by main (hurt, heal, shoot, melee, splash, ...)
export function setApi(a) { api = a; }

// ---------- shared meshes ----------
function tex(draw, s = 128) { const c = document.createElement('canvas'); c.width = c.height = s; draw(c.getContext('2d'), s); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const ballTex = tex((g, s) => { g.fillStyle = '#e8782c'; g.fillRect(0, 0, s, s); g.strokeStyle = '#2a160b'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.stroke(); g.beginPath(); g.arc(0, s / 2, s * .4, -1.2, 1.2); g.stroke(); g.beginPath(); g.arc(s, s / 2, s * .4, Math.PI - 1.2, Math.PI + 1.2); g.stroke(); });
const vballTex = tex((g, s) => { const c = ['#ffffff', '#2447a8', '#ffd23e']; for (let i = 0; i < 6; i++) { g.fillStyle = c[i % 3]; g.fillRect(0, i * s / 6, s, s / 6); } });
const M = {
  ball: new THREE.MeshStandardMaterial({ map: ballTex, roughness: .6 }),
  fireball: new THREE.MeshStandardMaterial({ map: ballTex, emissive: '#ff5a10', emissiveIntensity: .7, roughness: .5 }),
  vball: new THREE.MeshStandardMaterial({ map: vballTex, roughness: .5 }),
  stool: new THREE.MeshStandardMaterial({ color: '#9aa0a8', metalness: .8, roughness: .3 }),
  seat: new THREE.MeshStandardMaterial({ color: '#7c2620', roughness: .7 }),
  gold: new THREE.MeshStandardMaterial({ color: '#ffd23e', emissive: '#ffb000', emissiveIntensity: .7, roughness: .3, metalness: .5 }),
  cyan: new THREE.MeshBasicMaterial({ color: '#7fe8ff' }),
  red: new THREE.MeshBasicMaterial({ color: '#ff6a5a' }),
  can: new THREE.MeshStandardMaterial({ color: '#ffd23e', metalness: .6, roughness: .3 }),
  canBand: new THREE.MeshStandardMaterial({ color: '#1f86c9', metalness: .5, roughness: .3 }),
  missile: new THREE.MeshStandardMaterial({ color: '#eef3fa', metalness: .5, roughness: .3 }),
  bubble: new THREE.MeshStandardMaterial({ color: '#8fd8ff', transparent: true, opacity: .28, roughness: .05, metalness: .2, emissive: '#2a7aa8', emissiveIntensity: .6, depthWrite: false }),
  white: new THREE.MeshStandardMaterial({ color: '#f7f2ea', roughness: .9 }),
  black: new THREE.MeshStandardMaterial({ color: '#2f2b30', roughness: .9 }),
  tan: new THREE.MeshStandardMaterial({ color: '#d2a878', roughness: .9 }),
  orange: new THREE.MeshStandardMaterial({ color: '#dc7430', roughness: .8 }),
  skin19: new THREE.MeshStandardMaterial({ color: '#c98e66', roughness: .8 }),
  jersey19: new THREE.MeshStandardMaterial({ color: '#17161b', roughness: .8 }),
  blue19: new THREE.MeshStandardMaterial({ color: '#2447a8', roughness: .8 }),
  armor: new THREE.MeshStandardMaterial({ color: '#1f57c3', metalness: .6, roughness: .3 }),
  armorEvil: new THREE.MeshStandardMaterial({ color: '#1b2333', metalness: .6, roughness: .3 }),
};
for (const m of Object.values(M)) { m.userData.keep = true; if (m.map) m.map.userData.keep = true; }
const ballGeo = new THREE.SphereGeometry(.24, 18, 14); ballGeo.userData.keep = true;
const mesh = (g, m) => { const x = new THREE.Mesh(g, m); x.castShadow = true; return x; };
function stoolMesh() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(.34, .34, .12, 16), M.seat));
  for (let i = 0; i < 4; i++) { const l = mesh(new THREE.CylinderGeometry(.03, .03, .9, 6), M.stool); const a = i * Math.PI / 2 + .78; l.position.set(Math.sin(a) * .22, -.45, Math.cos(a) * .22); l.rotation.set(Math.cos(a) * .2, 0, -Math.sin(a) * .2); g.add(l); }
  const r = mesh(new THREE.TorusGeometry(.26, .02, 6, 16), M.stool); r.rotation.x = Math.PI / 2; r.position.y = -.55; g.add(r);
  return g;
}
function canMesh() { const g = new THREE.Group(); g.add(mesh(new THREE.CylinderGeometry(.1, .1, .3, 12), M.can)); const b = mesh(new THREE.CylinderGeometry(.102, .102, .1, 12), M.canBand); g.add(b); return g; }
function orbMesh(color) { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(.18, 12, 10), new THREE.MeshBasicMaterial({ color }))); const s = new THREE.Mesh(new THREE.SphereGeometry(.3, 12, 10), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .35, blending: THREE.AdditiveBlending, depthWrite: false })); g.add(s); return g; }
function boltMesh(color) { const m = new THREE.Mesh(new THREE.CapsuleGeometry(.07, .9, 4, 8), new THREE.MeshBasicMaterial({ color })); m.geometry.rotateX(Math.PI / 2); return m; }
function missileMesh(evil) { const g = new THREE.Group(); const b = mesh(new THREE.CylinderGeometry(.06, .06, .4, 8), M.missile); b.rotation.x = Math.PI / 2; g.add(b); const t = new THREE.Mesh(new THREE.ConeGeometry(.06, .14, 8), evil ? M.red : M.cyan); t.rotation.x = Math.PI / 2; t.position.z = .27; g.add(t); return g; }
const dogMesh = buildDog;
function girl19() {
  const R = buildHero('nineteen', 0), g = R.root; R.fx.rim.value = .2;
  for (const [a, z] of [[R.armL, -.12], [R.armR, .12]]) { a.j.rotation.z = z; a.k.rotation.x = -.5; }
  g.userData = { legs: [R.legL.j, R.legR.j], arms: [R.armL.j, R.armR.j], knees: [R.legL.k, R.legR.k] };
  return g;
}
function miniBot(evil) { // Angelo.exe: a tiny flying copy of Angelo's helmet with thrusters
  const g = new THREE.Group();
  const h = mesh(new THREE.SphereGeometry(.28, 14, 12), evil ? M.armorEvil : M.armor); g.add(h);
  const v = new THREE.Mesh(new THREE.BoxGeometry(.36, .07, .05), evil ? M.red : M.cyan); v.position.set(0, .05, .26); g.add(v);
  const f = new THREE.Mesh(new THREE.ConeGeometry(.12, .4, 8, 1, true), new THREE.MeshBasicMaterial({ color: evil ? '#ff6a5a' : '#7fe8ff', transparent: true, opacity: .7, blending: THREE.AdditiveBlending, depthWrite: false })); f.rotation.x = Math.PI; f.position.y = -.4; g.add(f);
  return g;
}

// ---------- helpers ----------
function handPos(f, side = 1) { const h = side > 0 ? f.R.armR.h : f.R.armL.h; f.R.root.updateMatrixWorld(true); return h.getWorldPosition(V()); }
function aimDirFrom(f, from) { return V().subVectors(f.aimP, from).normalize(); }
function setPose(f, pose, dur) { f.R.anim.pose = pose; f.R.anim.poseT = 0; f.R.anim.poseDur = dur; }
function fwdFlat(f) { return V(Math.sin(f.yaw), 0, Math.cos(f.yaw)); }
function inputDir(f) { const fw = fwdFlat(f), rt = V(-Math.cos(f.yaw), 0, Math.sin(f.yaw)); const d = V().addScaledVector(fw, f.in.fwd).addScaledVector(rt, f.in.side); return d.lengthSq() < .01 ? fw : d.normalize(); }
function say(f, G, text) { f.yellT = .8; G.onEvent('line', { f, text }); }
function nearestEnemyToAim(f, G, maxD = 30, cone = .9) {
  let best = null, bs = -1;
  for (const t of api.enemiesOf(f)) {
    const c = api.center(t), d = c.distanceTo(f.aimO); if (d > maxD) continue;
    const dot = V().subVectors(c, f.aimO).normalize().dot(f.aimD); if (dot < cone) continue;
    const s = dot - d / 200; if (s > bs && lineOfSight(f.aimO, c)) { bs = s; best = t; }
  }
  return best;
}
function dashStart(f, dir, speed, time, o = {}) {
  f.dash = { v: dir.clone().multiplyScalar(speed), t: time, ...o };
  F.FX.fovKick = Math.max(F.FX.fovKick, o.fov ?? 8);
  F.sfx.dash();
}
function ghostTrail(f, color) { if (!f._gt || f._gt <= 0) { F.ghost(f.R, color, .28); f._gt = .055; } }

// ---------- the kits ----------
export const HEROES = {
  // ================= TRE =================
  tre: {
    name: 'Tre', role: 'Brawler', hp: 450, speed: 7.0, jump: 8.6, ultCost: 1400, color: '#ff3b2e', airJumps: 0,
    blurb: 'Pre-Workout. Punch first, cardio later.',
    keys: { lmb: 'Haymaker combo', rmb: 'High guard', shift: 'Shoulder check', e: 'Barstool toss', f: 'Call #19', q: 'PRE-WORKOUT' },
    cds: { shift: 6, e: 7, f: 14 },
    verbs: ['haymakered', 'rocked', 'dry scooped', 'benched', 'shoulder checked', 'served a knuckle sandwich to'],
    lines: { ult: ['DRY SCOOPED IT. DON\'T TOUCH MY SHAKER!', 'I CAN HEAR COLORS!', 'LEG DAY IS EVERY DAY!'], kill: ['Sent back to the freshman dorm.', 'Pull up a seat.', 'That\'s a security deposit.'] },
    lmb(f, G) {
      const ult = f.ultT > 0, chain = f.comboT > 0 ? (f.combo + 1) % 3 : 0;
      f.combo = chain; f.comboT = .75;
      const heavy = chain === 2, rate = ult ? .26 : .44;
      f.cd.lmb = rate * (heavy ? 1.25 : 1);
      setPose(f, heavy ? 'hook' : chain ? 'jabR' : 'jabL', heavy ? .34 : .24);
      F.sfx.whoosh();
      const lunge = fwdFlat(f).multiplyScalar(heavy ? 7 : 3.5); f.vel.x += lunge.x; f.vel.z += lunge.z;
      api.later(heavy ? .11 : .07, () => {
        if (!f.alive) return;
        const dmg = (heavy ? 60 : 38) * (ult ? 1.5 : 1);
        const c = api.center(f).addScaledVector(fwdFlat(f), .9);
        F.slash(c, f.yaw, ult ? '#ff3b2e' : '#fff1c8', heavy ? 2.1 : 1.6, heavy ? .5 : chain ? -.3 : .3);
        const hits = api.melee(f, ult ? 3.8 : 3.2, .95, dmg, heavy ? 11 : 3, heavy ? 4 : 1, { heavy, color: ult ? '#ff5a3a' : '#fff3c0', hitstop: heavy ? .08 : .04, verb: heavy ? 'haymakered' : 'jabbed' });
        if (hits.length) { f.over = Math.min(ult ? 250 : 100, f.over + 8 * hits.length); (heavy ? F.sfx.heavy : F.sfx.punch)(); if (f === G.human) F.FX.shake = Math.max(F.FX.shake, heavy ? .4 : .15); }
      }, f);
    },
    rmb(f, G) { f.guard = true; },
    shift(f, G) {
      f.cd.shift = 6; f.guard = false; setPose(f, 'dash', .5); say(f, G, 'SCOOT!');
      const hit = new Set();
      dashStart(f, fwdFlat(f), 21, .55, {
        tick(f, G, dt) {
          ghostTrail(f, '#ff3b2e'); f._gt -= dt;
          F.trailDot(api.center(f), '#ff6a4a', .5, .3, 1);
          for (const t of api.enemiesOf(f)) {
            if (hit.has(t) || t.pos.distanceTo(f.pos) > 1.6) continue;
            hit.add(t);
            api.hurt(t, 50, f, { kb: fwdFlat(f).multiplyScalar(16).setY(5), heavy: true, stun: .6, hitstop: .09, verb: 'shoulder checked' });
            F.ring(api.center(t), '#ff3b2e', 2.5, .25, 1, 0, fwdFlat(f)); F.sfx.heavy(); F.sparks(api.center(t), '#ffb080', 20, 12);
            f.dash.t = Math.min(f.dash.t, .08);
          }
        },
        onWall(f, G) { if (f.dash) f.dash.t = 0; F.FX.shake = Math.max(F.FX.shake, f === G.human ? .3 : 0); F.puff(api.center(f), '#bbb', 8, 3); F.sfx.punch(.6); },
      });
    },
    e(f, G) { // barstool toss
      f.cd.e = 7; setPose(f, 'throw', .4); F.sfx.whoosh();
      const from = handPos(f).add(V(0, .3, 0));
      api.shoot(f, { pos: from, dir: aimDirFrom(f, from).add(V(0, .08, 0)).normalize(), speed: 28, grav: 7, r: .35, dmg: 80, splash: 35, splashR: 2.5, kb: 9, kbUp: 4, mesh: stoolMesh(), spin: 14, color: '#ffcf80', trail: .25, life: 2.5, heavy: true, verb: 'benched' });
    },
    f(f, G) { // call #19
      f.cd.f = 14; setPose(f, 'whistle', .5); say(f, G, 'NINETEEN! SET ME UP!');
      const m = girl19(); const back = fwdFlat(f).multiplyScalar(-4); m.position.copy(f.pos).add(back).add(V(2, 0, 0));
      let phase = 0, t0 = 0;
      api.addPet({ mesh: m, life: 4.5, update(p, dt, G) {
        t0 += dt; const ud = m.userData;
        if (phase === 0) { // sprint in next to Tre
          const target = V().copy(f.pos).add(V(Math.cos(f.yaw) * 1.6, 0, -Math.sin(f.yaw) * 1.6));
          const d = V().subVectors(target, m.position); d.y = 0;
          if (d.length() > .3 && t0 < 1) { m.position.addScaledVector(d.normalize(), Math.min(d.length(), 14 * dt)); m.rotation.y = Math.atan2(d.x, d.z); ud.legs[0].rotation.x = Math.sin(t0 * 20) * .8; ud.legs[1].rotation.x = -Math.sin(t0 * 20) * .8; ud.knees[0].rotation.x = .3 + Math.max(0, -Math.cos(t0 * 20)) * 1.2; ud.knees[1].rotation.x = .3 + Math.max(0, Math.cos(t0 * 20)) * 1.2; ud.arms[0].rotation.x = -Math.sin(t0 * 20) * .7; ud.arms[1].rotation.x = Math.sin(t0 * 20) * .7; }
          else { phase = 1; t0 = 0; m.rotation.y = f.yaw; F.sfx.bball(); }
          m.position.y = groundAt(m.position.x, m.position.z, m.position.y + 1);
        } else if (phase === 1) { // bump-set and spike at the nearest enemy, heal Tre and an ally
          ud.arms.forEach(a => a.rotation.x = -2.6); m.position.y = groundAt(m.position.x, m.position.z, m.position.y + 1) + Math.sin(Math.min(1, t0 * 2) * Math.PI) * 1.3;
          if (t0 > .45) {
            phase = 2; t0 = 0;
            const allies = api.alliesOf(f).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
            api.heal(f, 100, f); F.glowBurst(api.center(f), '#9dffb0', 20, 3, .4, .5);
            const other = allies.find(a => a !== f && a.pos.distanceTo(f.pos) < 14); if (other) { api.heal(other, 100, f); F.glowBurst(api.center(other), '#9dffb0', 20, 3, .4, .5); }
            F.sfx.heal();
            const tgt = nearestEnemyToAim(f, G, 30, .5) || api.enemiesOf(f).sort((a, b) => a.pos.distanceTo(f.pos) - b.pos.distanceTo(f.pos))[0];
            const from = m.position.clone().add(V(0, 2.2, 0));
            const dir = tgt ? api.center(tgt).sub(from).normalize() : fwdFlat(f).add(V(0, -.1, 0)).normalize();
            const b = mesh(new THREE.SphereGeometry(.26, 16, 12), M.vball);
            api.shoot(f, { pos: from, dir, speed: 34, grav: 3, r: .3, dmg: 55, splash: 30, splashR: 2.4, kb: 5, kbUp: 9, mesh: b, spin: 20, color: '#ffffff', trail: .3, homing: 4, target: tgt, verb: 'got spiked on by #19 with' });
            F.sfx.punch(1); F.confetti(from, 20);
          }
        } else { ud.arms.forEach(a => a.rotation.x = -3); m.position.y = groundAt(m.position.x, m.position.z, m.position.y + 1); if (t0 > .8) { m.rotation.y += dt * 8; } if (t0 > 1.6) return false; }
      }, end(p) { F.puff(m.position.clone().add(V(0, 1, 0)), '#ffffff', 10, 2); } });
    },
    ult(f, G) {
      f.ultT = 8; f.buff.spd = 1.45; f.buff.dmg = 1; f.over = Math.min(250, f.over + 150); f.ultScale = 1.22;
      f.R.parts.glove.visible = true; setPose(f, 'flex', .7);
      say(f, G, this.lines.ult[Math.floor(Math.random() * 3)]);
      F.ring(f.pos, '#ff3b2e', 7, .5); F.glowBurst(api.center(f), '#ff3b2e', 50, 9, .5, .6); F.FX.shake = .6;
      f.R.fx.rimCol.value.set('#ff3b2e'); f.R.fx.rim.value = 2.2;
    },
    ultTick(f, G, dt) { if (Math.random() < dt * 30) F.smokeDot(api.center(f).add(V((Math.random() - .5) * .6, .6, (Math.random() - .5) * .6)), '#ff8a7a', .4, .5); },
    endUlt(f, G, quiet) {
      f.buff.spd = 1; f.ultScale = 1; f.R.parts.glove.visible = false; f.R.fx.rim.value = .9; f.R.fx.rimCol.value.set(f.team === 0 ? '#ffc22e' : '#ff4a5e');
      if (!quiet && f.alive) { setPose(f, 'guard', .5); say(f, G, '...sugar crash.'); }
    },
    tick(f, G, dt) { f.comboT = Math.max(0, f.comboT - dt); },
    bot: { range: 3, prefer: 2.5, shiftRange: 12, eRange: 22, fRange: 20, ultWhen: 'close' },
  },

  // ================= RYAN =================
  ryan: {
    name: 'Ryan', role: 'Shooter', hp: 250, speed: 7.6, jump: 9, ultCost: 1300, color: '#ee7a23', ammo: 10, charges: 2, chargeTime: 4,
    blurb: 'Game Time. Bank shots and a very good dog.',
    keys: { lmb: 'Bouncing basketball', rmb: 'Fadeaway three', shift: 'Crossover (2)', e: 'Good dog', f: 'FIZZ can', q: 'GAME TIME' },
    cds: { shift: 4, e: 10, f: 9, rmb: 4 },
    verbs: ['crossed up', 'posterized', 'bank-shotted', 'swished on', 'dropped buckets on'],
    lines: { ult: ['HEADBAND\'S ON. NOBODY\'S GUARDING ME.', 'IT\'S GAME TIME, BABY!', 'BALL DON\'T LIE!'], kill: ['CALLED GLASS!', 'From the parking lot of Shakespeare\'s!', 'He doesn\'t bite. Okay, he bites.'] },
    lmb(f, G) {
      const ult = f.ultT > 0;
      if (!ult) { if (f.reloadT > 0) return; if (f.ammo <= 0) { f.reloadT = 1.3; F.sfx.bball(); return; } f.ammo--; }
      const hot = f.streak >= 4 || ult, twin = f.st.twin > 0;
      f.cd.lmb = (ult ? .17 : .4) / (1 + Math.min(4, f.streak) * .08);
      f._side = -(f._side || 1);
      setPose(f, f._side > 0 ? 'shootR' : 'shootL', .2);
      const from = handPos(f, f._side);
      const p = api.shoot(f, { pos: from, dir: aimDirFrom(f, from), speed: 44, grav: 5, r: .2, dmg: (hot ? 52 : 44) + (twin ? 15 : 0), bounces: ult ? 2 : 1, bankBonus: 1.2, restitution: .8, mesh: mesh(ballGeo, twin ? M.gold : hot ? M.fireball : M.ball), spin: 18, color: twin ? '#ffe680' : hot ? '#ff7a20' : '#ffb070', trail: hot ? .45 : .2, smoke: hot ? '#55453a' : null, life: 2.2, homing: ult ? 2.5 : 0, target: ult ? nearestEnemyToAim(f, G, 40, .9) : null, verb: 'bank-shotted',
        onBounce: () => F.sfx.bball(),
        onHitF: () => { f.streak = Math.min(8, f.streak + 1); f.miss = 0; },
        onEnd: (p) => { if (!p.hitSet.size && !p._hit) { f.miss++; if (f.miss >= 2) f.streak = 0; } } });
      p.o.onHitF = () => { p._hit = true; f.streak = Math.min(8, f.streak + 1); f.miss = 0; if (twin) { const e = api.alliesOf(f).find(x => x.kind === 'ethan'); if (e) api.heal(e, 10, f, true); } };
      F.sfx.bball(); F.FX.kick += .012;
    },
    rmb(f, G, edge) {
      if (!edge || f.cd.rmb > 0) return;
      f.cd.rmb = 4; setPose(f, 'lob', .45);
      const back = fwdFlat(f).multiplyScalar(-8); f.vel.x = back.x; f.vel.z = back.z; f.vel.y = 6; f.onGround = false;
      const from = handPos(f).add(V(0, .4, 0));
      const d = aimDirFrom(f, from); d.y += .35; d.normalize();
      api.shoot(f, { pos: from, dir: d, speed: 27, grav: 16, r: .3, dmg: 70, splash: 45, splashR: 3, kb: 7, kbUp: 5, mesh: mesh(new THREE.SphereGeometry(.32, 18, 14), M.fireball), spin: 10, color: '#ff8a2a', trail: .5, smoke: '#5a4a40', life: 3, heavy: true, verb: 'hit a fadeaway three on' });
      F.sfx.whoosh(); say(f, G, 'FADEAWAY!');
    },
    shift(f, G) {
      f.charges--; setPose(f, 'dash', .25);
      const d = inputDir(f); dashStart(f, d, 40, .22, { tick(f, G, dt) { ghostTrail(f, '#ff8a2a'); f._gt -= dt; }, fov: 10 });
      F.sfx.squeak(); F.puff(f.pos, '#d8d0c0', 6, 2, .4);
      f.vel.y = Math.max(f.vel.y, 0); if (!f.onGround) f.airJumps = 1;
    },
    e(f, G) { // good dog
      f.cd.e = 10; setPose(f, 'whistle', .5); F.sfx.bark(); say(f, G, 'GO GET \'EM!');
      const m = dogMesh('bw'); m.position.copy(f.pos).add(fwdFlat(f));
      let tgt = nearestEnemyToAim(f, G, 30, .7) || api.enemiesOf(f).filter(t => t.pos.distanceTo(f.pos) < 25).sort((a, b) => a.hp - b.hp)[0];
      let bites = 0, bt = 0, t0 = 0;
      api.addPet({ mesh: m, life: 6, dog: 'bw', team: f.team, vel: V(), update(p, dt, G) {
        t0 += dt; const ud = m.userData;
        if (!tgt || !tgt.alive) { tgt = api.enemiesOf(f).filter(t => t.pos.distanceTo(m.position) < 25).sort((a, b) => a.pos.distanceTo(m.position) - b.pos.distanceTo(m.position))[0]; if (!tgt) return t0 < 1.5; }
        const d = V().subVectors(tgt.pos, m.position); d.y = 0; const dist = d.length();
        if (dist > 1.1) { const sp = 12 * (G.dogZoomies[f.team] ? 1.35 : 1); p.vel.set(d.x / dist * sp, p.vel.y, d.z / dist * sp); }
        else { p.vel.x *= .5; p.vel.z *= .5; bt -= dt; if (bt <= 0) { bt = .55; bites++; api.hurt(tgt, 35, f, { slow: 2, verb: 'got bitten (by a good dog) thanks to', kb: d.normalize().multiplyScalar(2) }); F.sfx.bark(); F.puff(api.center(tgt), '#ffffff', 6, 2, .5, .4); F.floatNum(api.center(tgt).add(V(0, 1, 0)), 'CHOMP', '#ffffff'); if (bites >= 2) return false; } }
        p.vel.y -= 25 * dt; const out = moveBody(m.position, p.vel, dt, .3, .8); if (out.onGround && out.hitWall && dist > 1.5) p.vel.y = 8;
        m.rotation.y = Math.atan2(d.x, d.z);
        ud.legs.forEach((l, i) => l.rotation.x = Math.sin(t0 * 22 + i * 1.6) * .8); ud.tail.rotation.z = Math.sin(t0 * 30) * .6;
      }, end() { F.puff(m.position.clone().add(V(0, .5, 0)), '#ffffff', 8, 2); } });
    },
    f(f, G) { // FIZZ can
      f.cd.f = 9; setPose(f, 'throw', .35); F.sfx.whoosh();
      const from = handPos(f).add(V(0, .3, 0)); const d = aimDirFrom(f, from); d.y += .18; d.normalize();
      api.shoot(f, { pos: from, dir: d, speed: 22, grav: 15, r: .15, dmg: 0, bounces: 2, restitution: .4, mesh: canMesh(), spin: 12, color: '#ffe07a', trail: .15, life: 1.3, verb: 'got FIZZED by',
        onEnd(p) {
          api.splash(p.pos, 4.5, 40, f, { kb: 11, kbUp: 6, verb: 'got FIZZED by', heavy: true });
          F.ring(p.pos, '#ffe07a', 4.5, .4); F.sfx.pop(); F.sfx.boom(.4);
          for (let i = 0; i < 40; i++) F.FX.smoke.spawn(p.pos.x, p.pos.y + .3, p.pos.z, (Math.random() - .5) * 9, Math.random() * 7, (Math.random() - .5) * 9, i % 2 ? '#fff4c2' : '#ffd23e', .35, 1, 12, 1.5, .4);
          F.decal({ x: p.pos.x, z: p.pos.z, groundY: groundAt(p.pos.x, p.pos.z, p.pos.y + .5) }, '#e8c13a', 2.6, 6, .4);
          for (const t of api.enemiesOf(f)) if (t.pos.distanceTo(p.pos) < 5 && t === G.human) G.onEvent('fizz', {});
        } });
    },
    ult(f, G) {
      f.ultT = 7; f.buff.spd = 1.42; f.over = Math.min(150, f.over + 75);
      f.R.parts.jersey.visible = true; f.R.parts.band.visible = true; setPose(f, 'flex', .5);
      say(f, G, this.lines.ult[Math.floor(Math.random() * 3)]);
      F.ring(f.pos, '#ff7a20', 6, .5); F.glowBurst(api.center(f), '#ff7a20', 40, 8, .5, .6); F.sfx.horn();
      // orbiting flaming balls
      f.st.orbit = []; for (let i = 0; i < 4; i++) { const b = mesh(ballGeo, M.fireball); G.scene.add(b); f.st.orbit.push(b); }
    },
    ultTick(f, G, dt) {
      (f.st.orbit || []).forEach((b, i) => { const a = G.time * 4 + i * Math.PI / 2; b.position.set(f.pos.x + Math.cos(a) * 1.1, f.pos.y + 1.3 + Math.sin(a * 2) * .2, f.pos.z + Math.sin(a) * 1.1); b.rotation.x += dt * 10; F.trailDot(b.position, '#ff7a20', .3, .2); });
    },
    tick(f, G, dt) { if (f.st.twin > 0) { f.st.twin -= dt; if (Math.random() < dt * 20) F.trailDot(handPos(f), '#ffe680', .25, .3, .5); } },
    endUlt(f, G) { f.buff.spd = 1; f.R.parts.jersey.visible = false; f.R.parts.band.visible = false; (f.st.orbit || []).forEach(b => api.dispose(b)); f.st.orbit = null; f.ammo = this.ammo; },
    bot: { range: 30, prefer: 14, shiftRange: 8, eRange: 25, fRange: 18, ultWhen: 'mid' },
  },

  // ================= ETHAN =================
  ethan: {
    name: 'Ethan', role: 'Support', hp: 300, speed: 7.0, jump: 8.6, ultCost: 1350, color: '#ffd23e',
    blurb: 'Crowned. Heals friends, bonks enemies, owns the groceries.',
    keys: { lmb: 'Royal lob (heal / hurt)', rmb: 'Crown slam', shift: 'Vault leap', e: 'Antler dog', f: 'Whale shield', q: 'CROWNED' },
    cds: { shift: 5.5, e: 12, f: 10, rmb: 3.5 },
    verbs: ['taxed', 'royally bonked', 'knighted (hard)', 'crowned on', 'decreed against'],
    lines: { ult: ['BOW DOWN. I BOUGHT THE GROCERIES.', 'LONG LIVE THE KING!', 'ALL HAIL. NO CAP. WELL, ONE CAP.'], kill: ['Taxed.', 'Respect the antlers.', 'Saved by the whale.'] },
    lmb(f, G) {
      const ult = f.ultT > 0;
      f.cd.lmb = ult ? .32 : .5; setPose(f, 'cast', .25);
      const from = handPos(f).add(V(0, .2, 0));
      api.shoot(f, { pos: from, dir: aimDirFrom(f, from), speed: 32, grav: 2.5, r: .28, dmg: ult ? 60 : 34, heal: ult ? 85 : 50, mesh: orbMesh('#ffd23e'), color: '#ffe680', trail: .35, life: 1.4, verb: 'royally bonked' });
      F.sfx.zap();
    },
    rmb(f, G, edge) {
      if (!edge || f.cd.rmb > 0) return;
      f.cd.rmb = 3.5; setPose(f, 'slam', .45);
      api.later(.16, () => {
        if (!f.alive) return;
        const ult = f.ultT > 0, c = api.center(f).addScaledVector(fwdFlat(f), 1.2);
        api.melee(f, 5.2, .7, ult ? 120 : 70, 10, 4, { heavy: true, color: '#ffd23e', hitstop: .08, verb: 'taxed' });
        F.slash(c.setY(f.pos.y + .3), f.yaw, '#ffd23e', 2.6, 0, .25);
        for (let i = 1; i <= 4; i++) api.later(i * .03, () => { const p = V().copy(f.pos).addScaledVector(fwdFlat(f), i * 1.2); F.ring(p, '#ffd23e', 1.4, .3); F.sparks(p, '#ffe680', 6, 5, .12); }, f);
        F.sfx.heavy(); if (f === G.human) F.FX.shake = .35;
      }, f);
    },
    shift(f, G) {
      f.cd.shift = 5.5; F.sfx.jump(); F.sfx.whoosh(); setPose(f, 'flex', .4);
      const d = inputDir(f); f.vel.x = d.x * 9; f.vel.z = d.z * 9; f.vel.y = 11.5; f.onGround = false; f.st.vault = true;
      F.ring(f.pos, '#ffd23e', 2.5, .3); F.puff(f.pos, '#fff', 8, 2);
    },
    onLand(f, G) { if (f.st.vault) { f.st.vault = false; api.healArea(f.pos, 4.5, 30, f, false); F.ring(f.pos, '#9dffb0', 4.5, .4); F.glowBurst(f.pos.clone().setY(f.pos.y + .3), '#9dffb0', 16, 4, .4, .5); F.sfx.heal(); } },
    e(f, G) { // antler dog
      f.cd.e = 12; setPose(f, 'whistle', .5); F.sfx.bark(); say(f, G, 'GOOD BOY, GO HEAL!');
      const m = dogMesh('antler'); m.position.copy(f.pos).add(fwdFlat(f));
      let t0 = 0, butt = 0;
      api.addPet({ mesh: m, life: 6, dog: 'antler', team: f.team, vel: V(), update(p, dt, G) {
        t0 += dt; const ud = m.userData;
        const tgt = api.alliesOf(f).filter(a => a.pos.distanceTo(m.position) < 25).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] || f;
        const d = V().subVectors(tgt.pos, m.position); d.y = 0; const dist = d.length();
        const sp = dist > 2 ? 11 : 0; if (dist > .01) p.vel.set(d.x / dist * sp, p.vel.y, d.z / dist * sp);
        p.vel.y -= 25 * dt; const out = moveBody(m.position, p.vel, dt, .3, .8); if (out.hitWall && out.onGround) p.vel.y = 8;
        m.rotation.y = Math.atan2(d.x, d.z);
        ud.legs.forEach((l, i) => l.rotation.x = Math.sin(t0 * 20 + i * 1.6) * .7 * (sp ? 1 : .1)); ud.tail.rotation.z = Math.sin(t0 * 25) * .7;
        // heal pulse
        api.healArea(m.position, 5.5, 32 * dt * (G.dogZoomies[f.team] ? 1.1 : 1), f);
        if (Math.random() < dt * 12) F.FX.glow.spawn(m.position.x + (Math.random() - .5) * 4, m.position.y + .3, m.position.z + (Math.random() - .5) * 4, 0, 1.5, 0, '#9dffb0', .25, .6);
        // antler headbutt
        butt -= dt;
        if (butt <= 0) for (const e of api.enemiesOf(f)) if (e.pos.distanceTo(m.position) < 3) { butt = 2; api.hurt(e, 30, f, { kb: V().subVectors(e.pos, m.position).setY(0).normalize().multiplyScalar(8).setY(3), verb: 'got antler-booped thanks to' }); F.sfx.punch(.7); F.floatNum(api.center(e).add(V(0, 1, 0)), 'BOOP', '#ffd23e'); break; }
      }, end() { F.puff(m.position.clone().add(V(0, .5, 0)), '#ffffff', 8, 2); } });
    },
    f(f, G) { // crowned whale shield on an ally (aimed) or self
      let tgt = null, bs = .9;
      for (const a of api.alliesOf(f, false)) { const c = api.center(a), dist = c.distanceTo(f.aimO); if (dist > 28) continue; const dot = V().subVectors(c, f.aimO).normalize().dot(f.aimD); if (dot > bs && lineOfSight(f.aimO, c)) { bs = dot; tgt = a; } }
      if (!tgt && f.isBot) tgt = api.alliesOf(f, false).filter(a => a.pos.distanceTo(f.pos) < 25).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      tgt = tgt || f;
      f.cd.f = 10; setPose(f, 'cast', .4); F.sfx.shield();
      tgt.shield = 150; tgt.shieldT = 4; tgt.slowT = 0;
      if (tgt.kind === 'ryan') { tgt.st.twin = 6; } // twin synergy: golden balls
      const bub = new THREE.Mesh(new THREE.SphereGeometry(1.3, 24, 16), M.bubble);
      const crown = mesh(new THREE.ConeGeometry(.16, .2, 7), M.gold); crown.position.y = 1.4; bub.add(crown);
      F.glowBurst(api.center(tgt), '#8fd8ff', 30, 5, .4, .5);
      if (tgt !== f) say(f, G, tgt.kind === 'ryan' ? 'DON\'T TELL MOM.' : 'WHALE SHIELD!');
      api.addPet({ mesh: bub, life: 4, update(p, dt) { p.age = (p.age || 0) + dt; if (!tgt.alive || tgt.shield <= 0 && p.age > .6) { F.glowBurst(bub.position, '#8fd8ff', 24, 5, .35, .4); F.sfx.pop(); return false; } bub.position.copy(api.center(tgt)); bub.scale.setScalar(tgt.R.scale * (tgt.ultScale || 1) * (1 + Math.sin(G.time * 6) * .03)); } });
    },
    ult(f, G) {
      f.ultT = 8; f.buff.spd = 1.1; f.over = Math.min(150, f.over + 80);
      f.R.parts.crown.visible = true; setPose(f, 'cast', .7);
      say(f, G, this.lines.ult[Math.floor(Math.random() * 3)]);
      for (const a of api.alliesOf(f)) if (a.pos.distanceTo(f.pos) < 14) { api.heal(a, 150, f); F.glowBurst(api.center(a), '#ffe680', 24, 4, .4, .5); }
      F.ring(f.pos, '#ffd23e', 12, .7); F.ring(f.pos, '#ffffff', 8, .5); F.glowBurst(api.center(f).add(V(0, 1, 0)), '#ffd23e', 60, 9, .5, .8); F.sfx.horn(); F.FX.shake = .4;
      f.R.fx.rimCol.value.set('#ffd23e'); f.R.fx.rim.value = 2;
    },
    ultTick(f, G, dt) {
      api.healArea(f.pos, 10, 50 * dt, f);
      if (Math.random() < dt * 40) { const a = Math.random() * 6.28, r = Math.random() * 10; F.FX.glow.spawn(f.pos.x + Math.cos(a) * r, f.pos.y + .2, f.pos.z + Math.sin(a) * r, 0, 2 + Math.random() * 2, 0, '#ffe680', .3, .7); }
    },
    endUlt(f) { f.buff.spd = 1; f.R.parts.crown.visible = false; f.R.fx.rim.value = .9; f.R.fx.rimCol.value.set(f.team === 0 ? '#ffc22e' : '#ff4a5e'); },
    tick(f, G, dt) {
      // Royal Presence: allies within 8 m heal slowly; Ethan heals himself out of combat
      for (const a of api.alliesOf(f, false)) if (a.pos.distanceTo(f.pos) < 8) api.heal(a, 10 * dt, f, true);
      if (G.time - f.lastHurt > 3) api.heal(f, 6 * dt, null, true);
      // crown tilts when hurt
      if (f.R.parts.crown) f.R.parts.crown.rotation.z = f.hp < f.maxHp * .3 ? .3 : 0;
    },
    bot: { range: 26, prefer: 12, shiftRange: 0, eRange: 0, fRange: 25, ultWhen: 'allies', support: true },
  },

  // ================= ANGELO =================
  angelo: {
    name: 'Angelo', role: 'Armored AI', hp: 225, armor: 75, speed: 7.2, jump: 8.6, ultCost: 1500, color: '#2f8cff', ammo: 24,
    blurb: 'Cobalt-23 suit, BRICK-AI drone, a few too many backup copies of himself.',
    keys: { lmb: 'Repulsor pulses', rmb: 'Micro-missiles', shift: 'Thruster boost', e: 'ANGELO.EXE clones', f: 'Flight', q: 'SLAM DUNK PROTOCOL' },
    cds: { shift: 5, e: 14, f: 10, rmb: 6 },
    verbs: ['uninstalled', 'posterized', 'deleted', 'repulsed', 'force-quit', 'patched out'],
    lines: { ult: ['REMATCH. IN 3D.', 'SLAM DUNK PROTOCOL: ENGAGED.', 'BRICK-AI, CALCULATE THE DUNK.'], kill: ['POSTERIZED. Uploading clip.', 'Scoreboard says 23 beats polo.', 'Recalculating... dignity not found.'] },
    lmb(f, G) {
      if (f.reloadT > 0) return; if (f.ammo <= 0) { f.reloadT = 1.4; F.sfx.zap(); return; }
      f.ammo--; f.cd.lmb = .13; f._side = -(f._side || 1);
      setPose(f, 'shoot2', .15);
      const from = handPos(f, f._side), evil = f.team === 1, col = evil ? '#ff6a5a' : '#7fe8ff';
      api.shoot(f, { pos: from, dir: aimDirFrom(f, from), speed: 95, grav: 0, r: .1, dmg: 14, mesh: boltMesh(col), face: true, color: col, trail: .18, trailLife: .12, life: .8, verb: 'repulsed' });
      F.FX.glow.spawn(from.x, from.y, from.z, 0, 0, 0, col, .6, .06); F.sfx.zap(); F.FX.kick += .006;
    },
    rmb(f, G, edge) {
      if (!edge || f.cd.rmb > 0) return;
      f.cd.rmb = 7; setPose(f, 'cast', .4); F.sfx.missile();
      const tgt = nearestEnemyToAim(f, G, 45, .8);
      const evil = f.team === 1;
      for (let i = 0; i < 6; i++) api.later(i * .07, () => {
        if (!f.alive) return;
        const from = api.center(f).add(V(Math.cos(f.yaw) * (i % 2 ? .4 : -.4), .8, -Math.sin(f.yaw) * (i % 2 ? .4 : -.4)));
        const d = aimDirFrom(f, from).add(V((Math.random() - .5) * .5, .4 + Math.random() * .3, (Math.random() - .5) * .5)).normalize();
        api.shoot(f, { pos: from, dir: d, speed: 30, grav: 0, r: .15, dmg: 16, splash: 8, splashR: 2, kb: 3, kbUp: 2, homing: tgt ? 3.2 : 0, target: tgt, mesh: missileMesh(evil), face: true, color: evil ? '#ff8a7a' : '#9feaff', trail: .22, smoke: '#9aa4b0', life: 2.2, verb: 'missiled' });
        F.sfx.missile();
      }, f);
    },
    shift(f, G) {
      f.cd.shift = 5; setPose(f, 'fly', .45);
      const d = inputDir(f); if (f.in.jump) d.y = .5; d.normalize();
      dashStart(f, d, 26, .42, { keepY: true, noGrav: true, tick(f, G, dt) { ghostTrail(f, f.team === 1 ? '#ff5a5a' : '#3fa0ff'); f._gt -= dt; f.R.thrust?.forEach(t => t.visible = true); }, end(f) { f.R.thrust?.forEach(t => t.visible = f.fly > 0); f.vel.y = Math.max(f.vel.y * .4, 0); } });
      F.ring(f.pos, '#7fe8ff', 2, .25); F.sfx.thrust();
    },
    e(f, G) { // ANGELO.EXE: three little robot copies that hunt and zap, then self-destruct
      f.cd.e = 14; setPose(f, 'cast', .5); say(f, G, 'Deploying ANGELO.EXE. Please do not turn off your roommate.');
      const evil = f.team === 1, col = evil ? '#ff6a5a' : '#7fe8ff';
      for (let i = 0; i < 2; i++) {
        const m = miniBot(evil); m.position.copy(api.center(f)).add(V(Math.cos(i * 2.1) * 1.2, 1, Math.sin(i * 2.1) * 1.2));
        let zap = .3 + i * .13, t0 = 0;
        api.addPet({ mesh: m, life: 6, vel: V(), update(p, dt, G) {
          t0 += dt;
          const tgt = api.enemiesOf(f).filter(t => t.pos.distanceTo(m.position) < 30).sort((a, b) => a.pos.distanceTo(m.position) - b.pos.distanceTo(m.position))[0];
          const want = tgt ? api.center(tgt).add(V(Math.cos(t0 * 2 + i * 2) * 3.5, 2.2, Math.sin(t0 * 2 + i * 2) * 3.5)) : api.center(f).add(V(Math.cos(t0 + i * 2) * 2, 1.5, Math.sin(t0 + i * 2) * 2));
          p.vel.lerp(want.sub(m.position).multiplyScalar(2.2), Math.min(1, dt * 4));
          m.position.addScaledVector(p.vel, dt);
          if (tgt) m.lookAt(api.center(tgt)); m.position.y += Math.sin(t0 * 8) * .01;
          zap -= dt;
          if (tgt && zap <= 0 && lineOfSight(m.position, api.center(tgt))) { zap = .5; api.hurt(tgt, 7, f, { verb: 'got swarmed by ANGELO.EXE, courtesy of' }); F.beam(m.position, api.center(tgt), col, .05, .08); F.sfx.zap(); }
        }, end(p, G) { api.splash(m.position, 2.5, 25, f, { kb: 6, kbUp: 3, verb: 'got self-destructed on by ANGELO.EXE, courtesy of' }); F.glowBurst(m.position, col, 20, 5, .4, .4); F.ring(m.position, col, 2.5, .3); F.sfx.boom(.35); } });
      }
    },
    f(f, G) { // flight
      f.cd.f = 10; f.fly = 4.5; f.onGround = false; f.vel.y = 6; F.sfx.thrust(); F.ring(f.pos, '#7fe8ff', 2.5, .3);
      f.R.thrust?.forEach(t => t.visible = true);
      say(f, G, 'Flight mode. Do not pick up my calls.');
    },
    endFly(f) { f.cd.f = 10; f.R.thrust?.forEach(t => t.visible = false); },
    ult(f, G) { // SLAM DUNK PROTOCOL: rocket up, aim, meteor down
      f.ultT = 2.6; f.st.dunk = 0; f.fly = 0; f.dash = null;
      f.vel.set(0, 16, 0); f.onGround = false; f.invulnT = 0;
      f.R.parts.visor.visible = true; f.R.thrust?.forEach(t => t.visible = true);
      say(f, G, this.lines.ult[Math.floor(Math.random() * 3)]);
      F.ring(f.pos, '#7fe8ff', 5, .4); F.glowBurst(api.center(f), '#7fe8ff', 40, 7, .5, .5);
      // ball of energy above his hands
      const b = new THREE.Group(); b.add(mesh(new THREE.SphereGeometry(.55, 20, 16), M.fireball)); const halo = new THREE.Mesh(new THREE.SphereGeometry(.85, 16, 12), new THREE.MeshBasicMaterial({ color: '#2f8cff', transparent: true, opacity: .16, blending: THREE.AdditiveBlending, depthWrite: false })); b.add(halo);
      const seams = new THREE.Mesh(new THREE.TorusGeometry(.56, .03, 6, 24), new THREE.MeshBasicMaterial({ color: '#7fe8ff' })); b.add(seams); const seams2 = seams.clone(); seams2.rotation.y = Math.PI / 2; b.add(seams2);
      G.scene.add(b); f.st.dball = b;
      const rg = new THREE.Mesh(new THREE.RingGeometry(2.6, 3, 40), new THREE.MeshBasicMaterial({ color: '#ff5a2a', transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false })); rg.rotation.x = -Math.PI / 2;
      const rg2 = new THREE.Mesh(new THREE.RingGeometry(6.6, 7, 48), new THREE.MeshBasicMaterial({ color: '#ffb02a', transparent: true, opacity: .5, side: THREE.DoubleSide, depthWrite: false })); rg2.rotation.x = -Math.PI / 2; rg.add(rg2); rg2.rotation.x = 0;
      G.scene.add(rg); f.st.dring = rg;
    },
    ultTick(f, G, dt) {
      const s = f.st; s.dunk += dt;
      setPose(f, 'dunk', .2);
      if (s.dunk < .55) { f.vel.y = Math.max(f.vel.y, 10); }
      else if (s.dunk < 1.3) { f.vel.set(0, 0, 0); f.hover = 1; }
      else if (!s.diving) {
        s.diving = true; f.hover = 0;
        const d = V().subVectors(s.dring.position, f.pos); const t = .32; f.vel.copy(d.divideScalar(t)); f.dash = { v: f.vel.clone(), t, keepY: true, noGrav: true, tick(f) { ghostTrail(f, '#3fa0ff'); f._gt -= .016; } };
        F.sfx.whoosh(); F.FX.fovKick = 14;
      }
      // target ring follows the aim point on the ground within 22 m
      const tp = f.aimP.clone(); const h = V().subVectors(tp, f.pos).setY(0); if (h.length() > 22) h.setLength(22);
      if (!s.diving) { const x = f.pos.x + h.x, z = f.pos.z + h.z; s.dring.position.set(x, groundAt(x, z, f.pos.y) + .1, z); }
      s.dring.rotation.z += dt * 3; s.dring.scale.setScalar(1 + Math.sin(G.time * 12) * .05);
      s.dball.position.copy(api.center(f)).add(V(0, 1.6, 0)); s.dball.rotation.y += dt * 8;
      F.trailDot(s.dball.position, '#ff8a3a', .6, .2, 1);
      if (s.diving && (f.onGround || !f.dash || f.ultT < .06 || f.pos.distanceTo(s.dring.position) < 1.2)) {
        // IMPACT (wherever he lands, even if a wall cut the dive short)
        const p = f.pos.distanceTo(s.dring.position) < 2 ? s.dring.position.clone() : V(f.pos.x, groundAt(f.pos.x, f.pos.z, f.pos.y + .5), f.pos.z);
        const inner = new Set();
        api.splash(p, 3, 190, f, { kb: 14, kbUp: 10, heavy: true, hitstop: .12, verb: 'POSTERIZED', out: inner });
        api.splash(p, 7, 85, f, { kb: 9, kbUp: 7, verb: 'POSTERIZED', exclude: inner });
        F.ring(p, '#3fa0ff', 8, .5); F.ring(p, '#ff8a3a', 5, .35); F.ring(p, '#ffffff', 3, .25);
        F.glowBurst(p.clone().setY(p.y + .5), '#7fe8ff', 80, 14, .6, .6); F.sparks(p, '#ffb060', 40, 16, .2); F.puff(p, '#cfc6b4', 30, 6, 1.2, 1);
        F.decal({ x: p.x, z: p.z, groundY: p.y - .1 }, '#0e1a30', 4, 8, .6); F.sfx.boom(1.5); if (f === G.human || p.distanceTo(G.human?.pos || p) < 20) { F.FX.shake = 1; F.FX.hitstop = .12; }
        G.onEvent('say', { text: 'SLAM DUNK!' });
        s.diving = false; f.dash = null; f.ultT = 0.001; f.vel.set(0, 6, 0); // one impact only; the ult ends next frame
      }
    },
    endUlt(f, G) {
      const s = f.st; if (s.dball) api.dispose(s.dball); if (s.dring) api.dispose(s.dring); s.dball = s.dring = null; s.diving = false; f.hover = 0; f.dash = null;
      if (f.R.parts.visor) f.R.parts.visor.visible = f.team === 1; f.R.thrust?.forEach(t => t.visible = false);
    },
    tick(f, G, dt) {
      if (f.fly > 0 && Math.random() < dt * 30) { const p = f.R.legL.h.getWorldPosition(V()); F.trailDot(p, f.team === 1 ? '#ff6a5a' : '#7fe8ff', .35, .2, .5); const q = f.R.legR.h.getWorldPosition(V()); F.trailDot(q, f.team === 1 ? '#ff6a5a' : '#7fe8ff', .35, .2, .5); if (f === G.human && Math.random() < .2) F.sfx.thrust(); }
    },
    bot: { range: 35, prefer: 16, shiftRange: 10, eRange: 28, fRange: 0, ultWhen: 'group' },
  },
};
export const ORDER = ['tre', 'ryan', 'ethan', 'angelo'];
