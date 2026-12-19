// Core rules: fighters, damage, healing, projectiles, pets, the control point, the killfeed.
import * as THREE from 'three';
import { moveBody, rayWorld, rayCapsule, lineOfSight, groundAt } from './phys.js';
import { buildHero, poseHero, poseDown, SKINNAME } from './chars.js';
import { HEROES } from './heroes.js';
import * as F from './fx.js';

export const G = {
  scene: null, world: null, fighters: [], projs: [], pets: [], zones: [],
  time: 0, mode: 'menu', human: null, cam: null,
  point: { owner: -1, cap: 0, capTeam: -1, score: [0, 0], contested: false, overtime: false, locked: 8 },
  feed: [], banter: null, stats: null, onEvent: () => {}, timers: [],
};
// sim-time timers (respect pause and hitstop; cleared between matches)
// owner: the fighter this timer acts for. Its timers are dropped once that fighter leaves the match.
export function later(sec, fn, owner) { G.timers.push({ t: sec, fn, owner }); }
export function updateTimers(dt) {
  for (let i = G.timers.length - 1; i >= 0; i--) { const t = G.timers[i]; if (t.owner?.gone) { G.timers.splice(i, 1); continue; } t.t -= dt; if (t.t <= 0) { G.timers.splice(i, 1); try { t.fn(); } catch (e) { console.error(e); } } }
}
// Free GPU memory for a removed object. Shared materials/geometries carry userData.keep and are left alone.
export function disposeTree(obj) {
  if (!obj) return;
  obj.parent?.remove(obj);
  obj.traverse(o => {
    if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose();
    if (o.isSkinnedMesh) o.skeleton.dispose();
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) { if (m.userData.keep) continue; if (m.map && !m.map.userData.keep) m.map.dispose(); m.dispose(); }
  });
}
const V = () => new THREE.Vector3();
const tmp = V(), tmp2 = V(), up = new THREE.Vector3(0, 1, 0);
export const TEAMCOL = ['#ffc22e', '#ff4a5e'];
export const TEAMNAME = ['Gold', 'Black'];

// ---------- fighters ----------
export function makeFighter(kind, team, isBot) {
  const H = HEROES[kind];
  const R = buildHero(kind, team);
  G.scene.add(R.root);
  if (R.drone) G.scene.add(R.drone);
  const f = {
    id: G.fighters.length, kind, team, isBot, H, R,
    life: 0, owner: '', name: '', botName: H.name + (team === 1 ? ' (' + SKINNAME[kind] + ')' : ''),
    pos: V(), vel: V(), yaw: 0, pitch: 0, onGround: true, wasGround: true,
    hp: H.hp, maxHp: H.hp, armor: H.armor || 0, maxArmor: H.armor || 0, over: 0, shield: 0, shieldT: 0,
    alive: true, respawnT: 0, lastHurt: -99, lastHit: -99,
    cd: { lmb: 0, rmb: 0, shift: 0, e: 0, f: 0 }, charges: H.charges || 0, chargeT: 0,
    ult: 0, ultT: 0, ammo: H.ammo || 0, reloadT: 0,
    in: { fwd: 0, side: 0, jump: false, jumpE: false, lmb: false, rmb: false, lmbE: false, rmbE: false, shiftE: false, eE: false, fE: false, qE: false, down: false },
    aimO: V(), aimD: V(0, 0, 1), aimP: V(),
    buff: { spd: 1, dmg: 1, rate: 1 }, slowT: 0, stunT: 0, dash: null, guard: false, fly: 0, hover: 0, airJumps: 0,
    combo: 0, comboT: 0, streak: 0, miss: 0, coyote: 0, jumpBuf: 0, stepT: 0,
    k: { kills: 0, deaths: 0, dmg: 0, heal: 0, gag: 0 }, st: {}, mark: {},
  };
  f.name = f.botName; G.fighters.push(f);
  spawn(f);
  return f;
}
export function spawn(f) {
  f.life++; f.buf = []; f.netInit = false;
  const s = f.team === 0 ? G.world.spawns.gold : G.world.spawns.black;
  const i = G.fighters.filter(x => x.team === f.team).indexOf(f);
  f.pos.set(s.pos.x + (i - 1.5) * 2.4, 0, s.pos.z + (f.team === 0 ? 0 : 0));
  f.pos.y = groundAt(f.pos.x, f.pos.z, 50);
  f.vel.set(0, 0, 0); f.yaw = f.team === 0 ? 0 : Math.PI; f.pitch = 0;
  f.hp = f.maxHp; f.armor = f.maxArmor; f.over = 0; f.shield = 0; f.alive = true; f.dash = null; f.fly = 0; f.stunT = 0; f.slowT = 0;
  f.ultT = 0; f.ammo = f.H.ammo || 0; f.reloadT = 0; f.guard = false;
  f.R.root.visible = true; f.R.root.rotation.set(0, f.yaw, 0);
  f.H.endUlt?.(f, G, true);
  f.st = {}; f.buff = { spd: 1, dmg: 1, rate: 1 };
  if (f.R.drone) f.R.drone.visible = true;
}

export function enemiesOf(f) { return G.fighters.filter(x => x.alive && x.team !== f.team); }
export function alliesOf(f, self = true) { return G.fighters.filter(x => x.alive && x.team === f.team && (self || x !== f)); }
export function center(f, out = V()) { return out.set(f.pos.x, f.pos.y + 1.05 * f.R.scale, f.pos.z); }
export function headPos(f, out = V()) { return out.set(f.pos.x, f.pos.y + 1.72 * f.R.scale * (f.ultScale || 1), f.pos.z); }
export function radius(f) { return .42 * f.R.scale * (f.ultScale || 1); }
export function height(f) { return 1.95 * f.R.scale * (f.ultScale || 1); }

// ---------- damage and healing ----------
export function hurt(t, amt, src, o = {}) {
  if (!t.alive || amt <= 0) return 0;
  if (t.invulnT > 0) return 0;
  const team = src?.team ?? -1;
  if (team === t.team && src !== t) return 0;
  // online: whoever owns the attacker decides the hit; guests send it to the host
  const N = G.net;
  if (N && !o.net) {
    if (!(src ? N.owns(src) : N.host)) return 0;
    if (!N.host) { const a = amt * (src?.buff?.dmg || 1) * (o.mult || 1); N.damage(t, a, src, o); hitFeedback(t, a, src, o); return a; }
  }
  let a = amt * (src?.buff?.dmg || 1) * (o.mult || 1);
  // spawn protection: no damage inside own spawn room
  if (inSpawn(t, t.team)) a *= .1;
  // Tre's guard: front-arc reduction
  if (t.guard && src && src !== t) {
    const d = V().subVectors(src.pos, t.pos); d.y = 0; d.normalize();
    const fwd = V().set(Math.sin(t.yaw), 0, Math.cos(t.yaw));
    if (d.dot(fwd) > .35) { const blocked = a * .65; a -= blocked; t.over = Math.min(100, t.over + blocked * .15); t.k.gag += blocked; F.sparks(center(t).addScaledVector(fwd, .6), '#ffd9a0', 4, 5, .1); }
  }
  const total = a;
  // layers: shield -> overhealth -> armor -> hp
  for (const layer of ['shield', 'over', 'armor']) { const take = Math.min(t[layer], a); t[layer] -= take; a -= take; }
  t.hp -= a;
  t.lastHurt = G.time;
  if (src && src !== t) {
    src.k.dmg += total; src.lastHit = G.time;
    if (!src.ultT) src.ult = Math.min(100, src.ult + total / src.H.ultCost * 100);
    t.lastAttacker = src;
  }
  if (t === G.human) { F.sfx.hurt(); G.onEvent('hurt', { from: src ? src.pos : null, amt: total }); }
  hitFeedback(t, total, src, o); N?.tell(t, src, total, o);
  if (o.kb) {
    const kb = o.kb.clone(); if (t.kind === 'tre' && t.ultT) kb.multiplyScalar(.3);
    t.vel.add(kb); if (kb.y > 2) t.onGround = false;
  }
  if (o.stun) t.stunT = Math.max(t.stunT, o.stun);
  if (o.slow) t.slowT = Math.max(t.slowT, o.slow);
  if (o.heavy && !N && !(src === G.human || t === G.human)) t.freezeT = o.hitstop || .06; // bots get a local freeze only
  if (t.hp <= 0) kill(t, src, o.verb);
  return total;
}
function hitFeedback(t, total, src, o) {
  if (src && src !== t && src === G.human) { (o.crit ? F.sfx.crit : F.sfx.hit)(); G.onEvent('hitmarker', { crit: o.crit, kill: t.hp <= 0 }); }
  t.R.fx.flash.value = o.heavy ? 1.1 : .7;
  if (src === G.human || (t === G.human && total >= 25)) F.floatNum(headPos(t).add(V().set(0, .3, 0)), total, o.crit ? '#ffd23e' : (t === G.human ? '#ff8a8a' : '#ffffff'), o.crit || o.heavy || total >= 60, t.id + (o.crit ? 'c' : 'd'), o.crit ? '!' : '');
  if (o.heavy && (src === G.human || t === G.human)) { F.FX.hitstop = Math.max(F.FX.hitstop, o.hitstop || .06); F.FX.shake = Math.max(F.FX.shake, .35); }
}
export function heal(t, amt, src, quiet) {
  if (!t.alive || amt <= 0) return 0;
  const N = G.net;
  if (N && !N.host) { if (src && N.owns(src) && t.hp < t.maxHp) { N.heal(t, amt, src); return Math.min(amt, t.maxHp - t.hp); } return 0; }
  if (N && src && !N.owns(src) && quiet !== 'claim') return 0;
  const room = t.maxHp - t.hp, h = Math.min(room, amt);
  if (h <= 0) return 0;
  t.hp += h;
  if (src) { src.k.heal += h; if (!src.ultT) src.ult = Math.min(100, src.ult + h / src.H.ultCost * 100); }
  if (!quiet && (src === G.human || t === G.human)) F.floatNum(headPos(t).add(V().set(0, .3, 0)), h, '#7ee08a', false, t.id + 'h', '', '+');
  return h;
}
export function kill(t, src, verb) {
  t.alive = false; t.hp = 0; t.k.deaths++; t.respawnT = 6;
  t.H.endUlt?.(t, G, true);
  let killer = src && src !== t ? src : t.lastAttacker && t.lastAttacker !== t ? t.lastAttacker : null;
  if (killer) { killer.k.kills++; killer.ult = Math.min(100, killer.ult + 4); if (killer === G.human) F.sfx.kill(); }
  // comedic tumble: launch a ragdoll-ish copy of the rig
  const dir = (src && src !== t) ? V().subVectors(t.pos, src.pos).setY(0).normalize() : V().set(0, 0, 1);
  G.corpses.push({ R: t.R, f: t, vel: dir.clone().multiplyScalar(5.5).add(V().set(0, 4.5, 0)), side: Math.sin(t.yaw) * dir.x + Math.cos(t.yaw) * dir.z > 0 ? 1 : -1, t: 0, life: 3.2 });
  F.glowBurst(center(t), TEAMCOL[t.team], 30, 6, .4, .6);
  F.confetti(center(t), 24);
  F.sfx.pop();
  if (t.R.drone) t.R.drone.visible = false;
  verb = verb || (killer ? killer.H.verbs[Math.floor(Math.random() * killer.H.verbs.length)] : 'tripped over a scooter');
  if (G.net?.host) G.net.killed(t, killer, verb);
  G.onEvent('kill', { killer, victim: t, verb });
}
export function inSpawn(f, team) {
  const s = team === 0 ? G.world.spawns.gold.pos : G.world.spawns.black.pos;
  return Math.abs(f.pos.x - s.x) < 10 && Math.abs(f.pos.z - s.z) < 11;
}

// ---------- aim helpers ----------
// Find what the aim ray hits first (fighters of other teams, or world). Returns {t, f, head}.
export function aimRay(o, d, max, src, opts = {}) {
  let best = rayWorld(o, d, max), hitF = null, head = false;
  for (const f of G.fighters) {
    if (!f.alive || f === src || (opts.team !== undefined ? f.team !== opts.team : f.team === src.team)) continue;
    const t = rayCapsule(o, d, f.pos, height(f), radius(f));
    if (t >= 0 && t < best) {
      best = t; hitF = f;
      const hy = o.y + d.y * t; head = hy > f.pos.y + 1.5 * f.R.scale * (f.ultScale || 1);
    }
  }
  return { t: best, f: hitF, head };
}

// Melee in a cone in front of f. Returns targets hit.
export function melee(f, range, angle, dmg, kbF, kbUp, o = {}) {
  const fwd = V().set(Math.sin(f.yaw), 0, Math.cos(f.yaw));
  const hits = [];
  for (const t of enemiesOf(f)) {
    const d = V().subVectors(t.pos, f.pos); const dy = d.y; d.y = 0; const dist = d.length();
    if (dist > range + radius(t) || Math.abs(dy) > 2.2) continue;
    if (dist > .6 && d.normalize().dot(fwd) < Math.cos(angle)) continue;
    if (!lineOfSight(center(f), center(t))) continue;
    const kb = d.clone().setY(0).normalize().multiplyScalar(kbF); kb.y = kbUp;
    hurt(t, dmg, f, { ...o, kb });
    hits.push(t);
    const hp = center(t).addScaledVector(d, -.3);
    F.sparks(hp, o.color || '#fff3c0', o.heavy ? 22 : 10, o.heavy ? 12 : 7, .16, d);
    if (o.heavy) F.ring(hp, o.color || '#ffffff', 1.6, .2, 1, 0, d);
  }
  return hits;
}
export function splash(p, r, dmg, src, o = {}) {
  let n = 0;
  for (const t of G.fighters) {
    if (!t.alive) continue;
    if (t.team === src.team && !(o.self && t === src)) continue;
    if (o.exclude && (o.exclude === t || o.exclude.has?.(t))) continue;
    const c = center(t), d = c.distanceTo(p); if (d > r + radius(t)) continue;
    if (!lineOfSight(p.clone().setY(p.y + .3), c)) continue;
    const k = 1 - Math.min(1, d / (r + radius(t))) * .5;
    const kb = V().subVectors(c, p).setY(0).normalize().multiplyScalar((o.kb || 0) * k); kb.y = (o.kbUp || 0) * k;
    hurt(t, dmg * (t === src ? .5 : 1) * k, src, { ...o, kb });
    o.out?.add(t); n++;
  }
  return n;
}
export function healArea(p, r, amt, src, quiet = true) {
  let n = 0; for (const t of alliesOf(src)) if (center(t).distanceTo(p) < r) { n += heal(t, amt, src, quiet) > 0; }
  return n;
}

// ---------- projectiles ----------
const projGeo = new Map();
export function shoot(src, o) {
  // o: { pos, dir, speed, r, dmg, grav, bounces, life, mesh, color, trail, splash, splashR, kb, kbUp, heal, homing, onHit, onLand, verb, spin }
  const p = { src, team: src.team, pos: o.pos.clone(), vel: o.dir.clone().multiplyScalar(o.speed), r: o.r ?? .15, dmg: o.dmg ?? 0, grav: o.grav ?? 0, bounces: o.bounces ?? 0, life: o.life ?? 3, mesh: o.mesh || null, color: o.color || '#fff', trail: o.trail ?? .2, o, age: 0, hitSet: new Set() };
  if (p.mesh) { p.mesh.position.copy(p.pos); G.scene.add(p.mesh); }
  G.projs.push(p);
  return p;
}
export function updateProjs(dt) {
  for (let i = G.projs.length - 1; i >= 0; i--) {
    const p = G.projs[i], o = p.o; p.age += dt; p.life -= dt;
    // homing
    if (o.homing && o.target?.alive) {
      const want = center(o.target).sub(p.pos).normalize().multiplyScalar(p.vel.length());
      p.vel.lerp(want, Math.min(1, o.homing * dt));
    }
    p.vel.y -= p.grav * dt;
    const step = p.vel.length() * dt, dir = V().copy(p.vel).normalize();
    let done = false;
    // fighters (sweep along the step)
    for (const f of G.fighters) {
      if (!f.alive || f === p.src || p.hitSet.has(f)) continue;
      const ally = f.team === p.team;
      if (ally && !o.heal) continue;
      if (ally && f.hp >= f.maxHp) continue;
      const t = rayCapsule(p.pos, dir, f.pos, height(f), radius(f) + p.r);
      if (t >= 0 && t <= step) {
        const hp = p.pos.clone().addScaledVector(dir, t);
        if (ally) { heal(f, o.heal, p.src); F.glowBurst(hp, '#9dffb0', 12, 3, .3, .4); F.sfx.heal(); }
        else {
          const head = hp.y > f.pos.y + 1.5 * f.R.scale * (f.ultScale || 1) && o.crit !== false;
          const kb = dir.clone().setY(0).multiplyScalar(o.kb || 0); kb.y = o.kbUp || 0;
          hurt(f, p.dmg * (head ? 1.5 : 1) * (p.bonus || 1), p.src, { crit: head, kb, verb: o.verb, heavy: o.heavy, stun: o.stun, slow: o.slow });
          o.onHitF?.(p, f);
          F.sparks(hp, p.color, 10, 7, .14, dir.clone().negate());
        }
        p.pos.copy(hp);
        p.hitSet.add(f); p.direct = f;
        if (o.pierce) continue;
        done = true; break;
      }
    }
    if (!done) {
      const wt = rayWorld(p.pos, dir, step);
      if (wt < step) {
        p.pos.addScaledVector(dir, wt);
        if (p.bounces > 0) {
          p.bounces--; p.bonus = (p.bonus || 1) * (o.bankBonus || 1);
          // reflect on the dominant axis (approximate normal by probing)
          const n = probeNormal(p.pos, dir);
          p.vel.reflect(n).multiplyScalar(o.restitution ?? .75);
          p.pos.addScaledVector(n, .05);
          o.onBounce?.(p);
        } else { done = true; }
      } else p.pos.addScaledVector(dir, step);
    }
    if (p.pos.y < 0 && !done) { if (p.bounces > 0) { p.bounces--; p.pos.y = .01; p.vel.y = Math.abs(p.vel.y) * (o.restitution ?? .7); o.onBounce?.(p); } else { p.pos.y = 0; done = true; } }
    if (p.mesh) { p.mesh.position.copy(p.pos); if (o.spin) { p.mesh.rotation.x += o.spin * dt; p.mesh.rotation.z += o.spin * .6 * dt; } if (o.face) p.mesh.lookAt(tmp2.copy(p.pos).add(p.vel)); }
    if (p.trail) { F.trailDot(p.pos, p.color, p.trail, o.trailLife ?? .22); if (o.smoke) F.smokeDot(p.pos, o.smoke, .35, .5); }
    if (done || p.life <= 0) {
      if (o.splashR) { splash(p.pos, o.splashR, o.splash, p.src, { kb: o.kb || 6, kbUp: o.kbUp ?? 3, verb: o.verb, heavy: o.splash > 40, exclude: p.direct }); F.ring(p.pos, p.color, o.splashR, .3); F.glowBurst(p.pos, p.color, 18, o.splashR * 2, .45, .35); F.puff(p.pos, '#d9d2c4', 8, 2.5, .8); F.decal({ x: p.pos.x, z: p.pos.z, groundY: groundAt(p.pos.x, p.pos.z, p.pos.y + .5) }, '#1a1410', o.splashR * .5, 6, .45); F.sfx.boom(.5); if (distToHuman(p.pos) < 25) F.FX.shake = Math.max(F.FX.shake, .25); }
      o.onEnd?.(p);
      if (p.mesh) disposeTree(p.mesh);
      G.projs.splice(i, 1);
    }
  }
}
function probeNormal(p, dir) {
  // pick the axis whose reversal the ray came from: compare small offsets back along each axis
  const n = V(), e = .08;
  let best = null, bd = Infinity;
  for (const ax of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    n.set(...ax); if (n.dot(dir) >= 0) continue;
    const t = rayWorld(tmp2.copy(p).addScaledVector(n, e), tmp.copy(n).negate(), e * 2);
    if (t < bd) { bd = t; best = ax; }
  }
  return best ? V().set(...best) : dir.clone().negate();
}
export function distToHuman(p) { return G.human ? G.human.pos.distanceTo(p) : 99; }

// ---------- pets (dogs, #19, robot clones) ----------
export function addPet(p) { G.pets.push(p); if (p.mesh) G.scene.add(p.mesh); return p; }
export function updatePets(dt) {
  const dogs = G.pets.filter(p => p.dog); G.dogZoomies = [0, 1].map(t => dogs.some(p => p.team === t && p.dog === 'bw') && dogs.some(p => p.team === t && p.dog === 'antler'));
  for (let i = G.pets.length - 1; i >= 0; i--) {
    const p = G.pets[i]; p.life -= dt;
    if (p.life <= 0 || p.update(p, dt, G) === false) { p.end?.(p, G); if (p.mesh) disposeTree(p.mesh); G.pets.splice(i, 1); }
  }
}

// ---------- the control point ----------
export function updatePoint(dt) {
  const P = G.point, W = G.world;
  if (P.locked > 0) { P.locked -= dt; return; }
  const on = [0, 0];
  for (const f of G.fighters) if (f.alive && Math.hypot(f.pos.x - W.point.x, f.pos.z - W.point.z) < W.pointR && f.pos.y < 4) on[f.team]++;
  P.on = on;
  P.contested = on[0] > 0 && on[1] > 0;
  if (!P.contested) {
    const t = on[0] ? 0 : on[1] ? 1 : -1;
    if (t >= 0 && t !== P.owner) {
      if (P.capTeam !== t) { P.cap = Math.max(0, P.cap - dt * 30); if (P.cap === 0) P.capTeam = t; }
      else { P.cap += dt * (100 / 7) * (1 + (on[t] - 1) * .25); if (Math.floor(G.time * 6) !== Math.floor((G.time - dt) * 6)) F.sfx.cap(); }
      if (P.cap >= 100) { P.owner = t; P.cap = 0; P.capTeam = -1; G.onEvent('captured', { team: t }); }
    } else if (t < 0 && P.cap > 0) P.cap = Math.max(0, P.cap - dt * 10);
  }
  if (P.owner >= 0) {
    // overtime: the owner can't finish while the other team is on the point
    const other = 1 - P.owner;
    const blocking = on[other] > 0;
    if (P.score[P.owner] < 99 || !blocking) P.score[P.owner] = Math.min(100, P.score[P.owner] + dt / 1.05);
    P.overtime = P.score[P.owner] >= 99 && blocking;
    if (P.score[P.owner] >= 100) G.onEvent('win', { team: P.owner });
  }
}

// Use a move. Online, the owner's use is announced so every other machine can replay it.
export function doCast(f, slot, edge) {
  const H = f.H, cd = f.cd[slot];
  if (slot === 'ult') { f.ult = 0; H.ult(f, G); F.sfx.ult(); G.onEvent('ult', { f }); } else H[slot](f, G, edge);
  if (G.net?.owns(f) && (slot === 'lmb' || slot === 'rmb' ? f.cd[slot] > cd : true)) G.net.cast(f, slot === 'ult' ? 'q' : slot[0]);
}
// run, jump, dash, fly and collide: only for fighters this machine is in charge of
function moveOwn(f, dt, I, H, A) {
  // movement
  const fwd = tmp.set(Math.sin(f.yaw), 0, Math.cos(f.yaw)), right = tmp2.set(-Math.cos(f.yaw), 0, Math.sin(f.yaw));
  let speed = H.speed * f.buff.spd * (f.slowT > 0 ? .65 : 1) * (f.guard ? .6 : 1);
  const wish = V().addScaledVector(fwd, I.fwd).addScaledVector(right, I.side);
  if (wish.lengthSq() > 1) wish.normalize();
  if (I.fwd < 0) speed *= .9;
  if (f.stunT > 0) wish.set(0, 0, 0);
  if (f.dash) {
    f.dash.t -= dt;
    f.vel.x = f.dash.v.x; f.vel.z = f.dash.v.z; if (f.dash.v.y !== undefined && f.dash.keepY) f.vel.y = f.dash.v.y;
    f.dash.tick?.(f, G, dt);
    if (f.dash.t <= 0) { const d = f.dash; f.dash = null; d.end?.(f, G); f.vel.x *= .35; f.vel.z *= .35; }
  } else {
    const accel = f.onGround ? 70 : 18;
    const tx = wish.x * speed, tz = wish.z * speed;
    const dx = tx - f.vel.x, dz = tz - f.vel.z, dl = Math.hypot(dx, dz), mx = accel * dt;
    // keep momentum from knockback when in the air
    if (f.onGround || dl < 30) { if (dl > mx) { f.vel.x += dx / dl * mx; f.vel.z += dz / dl * mx; } else { f.vel.x = tx; f.vel.z = tz; } }
  }
  // jump (with coyote time and buffer)
  f.coyote = f.onGround ? .11 : Math.max(0, f.coyote - dt);
  f.jumpBuf = I.jumpE ? .12 : Math.max(0, f.jumpBuf - dt);
  if (f.fly > 0) {
    f.fly -= dt;
    const vy = I.jump ? 7 : I.down ? -7 : 0; f.vel.y += (vy - f.vel.y) * Math.min(1, dt * 6);
    if (f.fly <= 0) H.endFly?.(f, G);
  } else if (f.jumpBuf > 0 && f.coyote > 0 && f.stunT <= 0) {
    f.vel.y = H.jump || 8.6; f.coyote = 0; f.jumpBuf = 0; f.onGround = false; A.jumpT = 1; F.sfx.jump(); F.puff(f.pos, '#d8d0c0', 5, 1.5, .4, .4);
  } else if (f.jumpBuf > 0 && !f.onGround && f.airJumps > 0 && f.stunT <= 0) {
    f.airJumps--; f.vel.y = (H.jump || 8.6) * .95; f.jumpBuf = 0; A.jumpT = 1; F.ring(f.pos, '#ffffff', 1.5, .25); F.sfx.jump();
  }
  if (f.onGround) f.airJumps = H.airJumps || 0;
  const grav = f.fly > 0 || f.hover > 0 ? 0 : (f.dash?.noGrav ? 0 : 22);
  if (!f.dash?.keepY) f.vel.y -= grav * dt;
  f.vel.y = Math.max(f.vel.y, -40);
  // penguin bounce pad
  const pg = G.world.penguin;
  if (pg && f.onGround && Math.hypot(f.pos.x - pg.x, f.pos.z - pg.z) < 1.3) {
    const to = G.world.penguinTo; f.vel.set((to.x - f.pos.x) / 1.73, 26, (to.z - f.pos.z) / 1.73); f.dash = null; f.onGround = false; F.sfx.honk(); G.penguinSquash = 1;
    F.ring(f.pos, '#ffffff', 2.5, .3); if (f === G.human) G.onEvent('say', { text: 'HONK.' });
  }
  const out = moveBody(f.pos, f.vel, dt, radius(f) * .9, height(f));
  if (out.onGround && !f.wasGround && f.vel.y <= 0) {
    const impact = Math.min(1, (f.lastVy || 0) / -14);
    A.land = Math.max(A.land, .4 + impact * .6); if (impact > .2) { F.puff(f.pos, '#d8d0c0', 6 + impact * 10, 2 + impact * 3, .5, .5); F.sfx.land(); }
    H.onLand?.(f, G, impact);
  }
  if (f.dash && out.hitWall) f.dash.onWall?.(f, G);
  f.lastVy = f.vel.y; f.onGround = out.onGround; f.wasGround = out.onGround;
  if (f.onGround && f.vel.y < 0) f.vel.y = 0;
  // fell out of the world? respawn
  if (f.pos.y < -10) hurt(f, 9999, null);
}

// ---------- per-frame fighter update ----------
export function updateFighter(f, dt) {
  if (f.freezeT > 0) { f.freezeT -= dt; dt *= .12; }
  const R = f.R, A = R.anim;
  R.fx.flash.value = Math.max(0, R.fx.flash.value - dt * 7);
  if (!f.alive) {
    f.respawnT -= dt;
    if (f.respawnT <= 0 && (!G.net || G.net.host)) { spawn(f); G.onEvent('respawn', { f }); }
    return;
  }
  for (const k in f.cd) f.cd[k] = Math.max(0, f.cd[k] - dt);
  f.slowT = Math.max(0, f.slowT - dt); f.stunT = Math.max(0, f.stunT - dt); f.invulnT = Math.max(0, (f.invulnT || 0) - dt);
  if (f.shieldT > 0) { f.shieldT -= dt; if (f.shieldT <= 0) f.shield = 0; }
  // charges
  if (f.H.charges && f.charges < f.H.charges) { f.chargeT += dt; if (f.chargeT >= f.H.chargeTime) { f.charges++; f.chargeT = 0; } }
  // passive ult trickle
  if (!f.ultT) f.ult = Math.min(100, f.ult + dt * .45);
  if (f.ult >= 100 && !f.ultReady) { f.ultReady = true; if (f === G.human) { F.sfx.ready(); G.onEvent('ultready', {}); } }
  if (f.ult < 100) f.ultReady = false;
  // armor regen
  if (f.maxArmor && G.time - f.lastHurt > 4) f.armor = Math.min(f.maxArmor, f.armor + dt * 30);
  // overhealth decay (Tre's pump)
  if (f.over > 0 && G.time - f.lastHit > 4 && !f.ultT) f.over = Math.max(0, f.over - dt * 8);
  // spawn room heal
  if (inSpawn(f, f.team)) heal(f, dt * 120, null, true);
  // reload
  if (f.reloadT > 0) { f.reloadT -= dt; if (f.reloadT <= 0) f.ammo = f.H.ammo; }

  const I = f.in, H = f.H;
  // abilities (the hero kit decides what happens)
  const mine = !G.net || G.net.owns(f);
  if (f.stunT <= 0 && mine) {
    if (I.qE && f.ult >= 100 && !f.ultT) { f.ultLock = G.time + 1.2; doCast(f, 'ult'); }
    if (I.shiftE) { if (H.charges ? f.charges > 0 : f.cd.shift <= 0) doCast(f, 'shift'); }
    if (I.eE && f.cd.e <= 0) doCast(f, 'e');
    if (I.fE && f.cd.f <= 0) doCast(f, 'f');
    if (I.rmb) doCast(f, 'rmb', I.rmbE); else if (f.guard) { f.guard = false; }
    if (I.lmb && f.cd.lmb <= 0) doCast(f, 'lmb', I.lmbE);
  }
  if (f.ultT > 0) { f.ultT -= dt; if (f.ultT > 0) H.ultTick?.(f, G, dt); if (f.ultT <= 0) { f.ultT = 0; H.endUlt?.(f, G); } }
  H.tick?.(f, G, dt);

  if (mine) moveOwn(f, dt, I, H, A); else {
    if (f.dash) { f.dash.t -= dt; f.dash.tick?.(f, G, dt); if (f.dash && f.dash.t <= 0) { const d = f.dash; f.dash = null; d.end?.(f, G); } }
    if (f.fly > 0) { f.fly -= dt; if (f.fly <= 0) H.endFly?.(f, G); }
    if (G.net.remote(f, dt)) { A.land = .7; F.puff(f.pos, '#d8d0c0', 8, 3, .5, .5); H.onLand?.(f, G, .5); }
    if (G.net.host && f.pos.y < -10) hurt(f, 9999, null);
  }

  // footsteps
  const hs = Math.hypot(f.vel.x, f.vel.z);
  if (f.onGround && hs > 2) { f.stepT -= dt * hs; if (f.stepT <= 0) { f.stepT = 2.4; if (f === G.human) F.sfx.step(); if (hs > 9) F.puff(f.pos, '#d8d0c0', 2, .8, .3, .3); } }

  // pose the rig
  R.root.position.copy(f.pos);
  let dyaw = f.yaw - R.root.rotation.y; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
  R.root.rotation.y += dyaw * Math.min(1, dt * 18);
  const lx = f.vel.x * Math.cos(f.yaw) - f.vel.z * Math.sin(f.yaw), lz = f.vel.x * Math.sin(f.yaw) + f.vel.z * Math.cos(f.yaw);
  A.aimPitch = f.pitch;
  const st = { hspeed: hs, onGround: f.onGround, vy: f.vel.y, localX: -lx / Math.max(1, hs), localZ: lz / Math.max(1, hs), idleBreath: G.time, holdPose: f.holdPose || (f.guard ? 'guard' : f.fly > 0 ? 'fly' : null), angry: f.ultT > 0 || f.dash, yell: f.yellT > 0 };
  f.yellT = Math.max(0, (f.yellT || 0) - dt);
  poseHero(R, st, dt);
  const us = f.ultScale || 1; if (us !== 1) R.body.scale.multiplyScalar(us);
  // BRICK-AI drone orbits Angelo's shoulder
  if (R.drone) {
    const a = G.time * 1.3 + f.id;
    R.drone.position.set(f.pos.x + Math.cos(f.yaw) * .9 + Math.sin(a) * .15, f.pos.y + 2.25 + Math.sin(G.time * 3) * .1, f.pos.z - Math.sin(f.yaw) * .9 + Math.cos(a) * .15);
    R.drone.rotation.y = f.yaw + Math.sin(G.time) * .3;
    R.drone.rotation.z = f.hp < f.maxHp * .35 ? Math.PI : 0; // flips upside down when Angelo is hurting
  }
}

export function updateCorpses(dt) {
  for (let i = G.corpses.length - 1; i >= 0; i--) {
    const c = G.corpses[i]; c.life -= dt;
    if (c.f.alive) { G.corpses.splice(i, 1); continue; }
    const r = c.R.root; c.vel.y -= 20 * dt; c.t += dt;
    r.position.addScaledVector(c.vel, dt);
    const g = groundAt(r.position.x, r.position.z, r.position.y + 1) + .10 * Math.min(1, c.t * 2);
    if (r.position.y < g) { r.position.y = g; c.vel.y = Math.abs(c.vel.y) > 3 ? Math.abs(c.vel.y) * .25 : 0; c.vel.x *= .55; c.vel.z *= .55; if (!c.thud) { c.thud = true; F.puff(r.position, '#d8d0c0', 10, 2.5, .6, .5); F.sfx.land(); } }
    const q = Math.min(1, c.t / .6); r.rotation.order = 'YXZ'; r.rotation.x = c.side * Math.PI / 2 * q * q * (3 - 2 * q);
    poseDown(c.R, c.t);
    if (c.life <= 0) { r.visible = false; G.corpses.splice(i, 1); }
  }
}
G.corpses = []; G.dogZoomies = [false, false];
