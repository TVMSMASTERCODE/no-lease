// Bot brains: pick a target, move on a waypoint graph, strafe, aim with human-ish error, use the kit.
import * as THREE from 'three';
import { lineOfSight, groundAt } from './phys.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
let G, api, nodes = [], edges = [];
export const DIFF = { chill: { err: .09, react: .55, rate: .55 }, normal: { err: .045, react: .32, rate: .8 }, savage: { err: .018, react: .16, rate: 1 } };
export let diff = DIFF.normal;
export function setDiff(k) { diff = DIFF[k] || DIFF.normal; }

export function initAI(g, a) {
  G = g; api = a; nodes = G.world.navNodes.map(n => { const p = n.clone(); p.y = groundAt(p.x, p.z, 50); return p; });
  edges = nodes.map(() => []);
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j], d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d > 34 || Math.abs(a.y - b.y) > 1.5) continue;
    if (!lineOfSight(V(a.x, a.y + .6, a.z), V(b.x, b.y + .6, b.z)) || !lineOfSight(V(a.x, a.y + 1.5, a.z), V(b.x, b.y + 1.5, b.z))) continue;
    // check the ground in between is continuous (no pits)
    let ok = true; for (let k = 1; k < 8; k++) { const t = k / 8, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t; const gy = groundAt(x, z, Math.max(a.y, b.y) + .6); if (Math.abs(gy - (a.y + (b.y - a.y) * t)) > 1.2) { ok = false; break; } }
    if (!ok) continue;
    edges[i].push([j, d]); edges[j].push([i, d]);
  }
  window.__nav = { nodes, edges };
}
function nearestNode(p) {
  let b = -1, bd = Infinity;
  for (let i = 0; i < nodes.length; i++) { const d = nodes[i].distanceTo(p); if (d < bd && lineOfSight(V(p.x, p.y + 1, p.z), V(nodes[i].x, nodes[i].y + 1, nodes[i].z))) { bd = d; b = i; } }
  if (b < 0) for (let i = 0; i < nodes.length; i++) { const d = nodes[i].distanceTo(p); if (d < bd) { bd = d; b = i; } }
  return b;
}
function astar(s, g) {
  const open = new Set([s]), came = new Map(), gs = new Map([[s, 0]]), fs = new Map([[s, nodes[s].distanceTo(nodes[g])]]);
  while (open.size) {
    let cur = null, bf = Infinity; for (const n of open) { const v = fs.get(n); if (v < bf) { bf = v; cur = n; } }
    if (cur === g) { const path = [cur]; while (came.has(cur)) { cur = came.get(cur); path.unshift(cur); } return path; }
    open.delete(cur);
    for (const [nb, d] of edges[cur]) {
      const t = gs.get(cur) + d;
      if (t < (gs.get(nb) ?? Infinity)) { came.set(nb, cur); gs.set(nb, t); fs.set(nb, t + nodes[nb].distanceTo(nodes[g])); open.add(nb); }
    }
  }
  return null;
}

function goalFor(f) {
  const P = G.point, W = G.world, B = f.H.bot;
  if (B.support) { // stay behind the most hurt / frontmost ally
    const a = api.alliesOf(f, false).filter(x => x.pos.distanceTo(f.pos) < 40).sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp)[0];
    if (a) return a.pos.clone().add(V((f.id % 2 ? 2.5 : -2.5), 0, f.team === 0 ? -3 : 3));
  }
  // flank-ish offset around the point per bot
  const ang = f.id * 1.7 + (f.team ? Math.PI : 0);
  const r = B.prefer > 10 ? 7 : 3;
  const p = W.point.clone().add(V(Math.cos(ang) * r, 0, Math.sin(ang) * r * .5));
  return p;
}

export function updateBot(f, dt) {
  const I = f.in, B = f.H.bot, b = f.bot || (f.bot = { path: null, pathT: 0, react: 0, target: null, strafe: 1, strafeT: 0, stuckT: 0, lastPos: f.pos.clone(), aimErr: V(), errT: 0, think: 0 });
  I.lmbE = I.rmbE = I.shiftE = I.eE = I.fE = I.qE = I.jumpE = false; I.lmb = false; I.rmb = false; I.jump = false; I.down = false;
  if (!f.alive) return;
  const eye = V(f.pos.x, f.pos.y + 1.6 * f.R.scale, f.pos.z);

  // --- choose a target (every so often)
  b.think -= dt;
  if (b.think <= 0) {
    b.think = .25;
    let best = null, bs = -Infinity;
    for (const t of api.enemiesOf(f)) {
      const d = t.pos.distanceTo(f.pos); if (d > 45) continue;
      if (!lineOfSight(eye, api.center(t))) continue;
      const s = -d - (t.hp / t.maxHp) * 15 + (t === b.target ? 8 : 0) + (t === G.human ? 2 : 0);
      if (s > bs) { bs = s; best = t; }
    }
    if (best !== b.target) { b.react = diff.react * (.7 + Math.random() * .6); }
    b.target = best;
  }
  const t = b.target && b.target.alive ? b.target : null;
  b.react -= dt;

  // --- where to go
  let goal = goalFor(f);
  if (t) {
    const d = t.pos.distanceTo(f.pos);
    if (B.prefer < 4) goal = t.pos.clone(); // brawlers always close the gap
    else if (d > B.prefer + 3) goal = t.pos.clone();
    else if (d < B.prefer - 3 && B.prefer > 6) goal = f.pos.clone().add(V().subVectors(f.pos, t.pos).setY(0).normalize().multiplyScalar(4));
    else goal = null; // hold and strafe
  }
  if (f.hp < f.maxHp * .3 && (!t || t.hp >= 60) && B.prefer > 6) { // retreat a little when low
    const spawn = f.team === 0 ? G.world.spawns.gold.pos : G.world.spawns.black.pos;
    goal = spawn.clone();
  }
  let moveTo = null;
  if (goal) {
    if (lineOfSight(V(f.pos.x, f.pos.y + .6, f.pos.z), V(goal.x, goal.y + .6, goal.z)) && f.pos.distanceTo(goal) < 30) moveTo = goal;
    else {
      b.pathT -= dt;
      if (!b.path || b.pathT <= 0) { b.pathT = 2; b.pullT = 0; const s = nearestNode(f.pos), g = nearestNode(goal); b.path = s >= 0 && g >= 0 ? astar(s, g) : null; b.pi = 0; }
      if (b.path) {
        while (b.pi < b.path.length - 1 && nodes[b.path[b.pi]].distanceTo(f.pos) < 2.5) b.pi++;
        // string-pull: skip ahead to the farthest path node we can already see (checked a few times a second)
        b.pullT = (b.pullT || 0) - dt;
        if (b.pullT <= 0) {
          b.pullT = .3;
          const from = V(f.pos.x, f.pos.y + .7, f.pos.z);
          for (let j = Math.min(b.path.length - 1, b.pi + 3); j > b.pi; j--) { const n = nodes[b.path[j]]; if (lineOfSight(from, V(n.x, n.y + .7, n.z))) { b.pi = j; break; } }
          if (b.pi === b.path.length - 1 && lineOfSight(from, V(goal.x, goal.y + .7, goal.z))) b.direct = true; else b.direct = false;
        }
        moveTo = b.direct ? goal : nodes[b.path[b.pi]];
      } else moveTo = goal;
    }
  }

  // --- aim
  if (t) {
    b.errT -= dt; if (b.errT <= 0) { b.errT = .3 + Math.random() * .4; b.aimErr.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(diff.err * 2); }
    const tc = api.center(t);
    // lead moving targets for projectile heroes
    const spd = f.kind === 'angelo' ? 95 : f.kind === 'ryan' ? 44 : 32;
    tc.addScaledVector(t.vel, Math.min(.6, tc.distanceTo(eye) / spd) * .8);
    if (f.kind === 'ryan' || f.kind === 'ethan') tc.y += tc.distanceTo(eye) * .025; // arc compensation
    const dir = V().subVectors(tc, eye).normalize().add(b.aimErr).normalize();
    const wantYaw = Math.atan2(dir.x, dir.z), wantPitch = Math.asin(Math.max(-1, Math.min(1, dir.y)));
    let dy = wantYaw - f.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    f.yaw += dy * Math.min(1, dt * 10); f.pitch += (wantPitch - f.pitch) * Math.min(1, dt * 10);
    f.aimO.copy(eye); f.aimD.set(Math.sin(f.yaw) * Math.cos(f.pitch), Math.sin(f.pitch), Math.cos(f.yaw) * Math.cos(f.pitch));
    f.aimP.copy(eye).addScaledVector(f.aimD, tc.distanceTo(eye));
  } else if (moveTo) {
    const d = V().subVectors(moveTo, f.pos); const wantYaw = Math.atan2(d.x, d.z);
    let dy = wantYaw - f.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); f.yaw += dy * Math.min(1, dt * 6); f.pitch *= .9;
    f.aimO.copy(eye); f.aimD.set(Math.sin(f.yaw), 0, Math.cos(f.yaw)); f.aimP.copy(eye).addScaledVector(f.aimD, 20);
  }

  // --- move (convert world direction into local fwd/side input)
  let wx = 0, wz = 0;
  if (moveTo) { const d = V().subVectors(moveTo, f.pos); d.y = 0; if (d.length() > .6) { d.normalize(); wx = d.x; wz = d.z; } }
  if (t) { // strafe while fighting
    b.strafeT -= dt; if (b.strafeT <= 0) { b.strafeT = .5 + Math.random() * 1.2; b.strafe = Math.random() < .5 ? -1 : 1; if (Math.random() < .25 && f.onGround) I.jumpE = true; }
    const sk = B.prefer < 4 ? .25 : .8, r = V(-Math.cos(f.yaw), 0, Math.sin(f.yaw)); wx += r.x * b.strafe * sk; wz += r.z * b.strafe * sk;
  }
  // separation from teammates
  for (const a of api.alliesOf(f, false)) { const d = V().subVectors(f.pos, a.pos); d.y = 0; const l = d.length(); if (l < 2 && l > .01) { wx += d.x / l * (2 - l); wz += d.z / l * (2 - l); } }
  const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
  I.fwd = Math.max(-1, Math.min(1, wx * fx + wz * fz));
  I.side = Math.max(-1, Math.min(1, -(wx * Math.cos(f.yaw) - wz * Math.sin(f.yaw))));

  // stuck: hop and try a new path
  b.stuckT += dt;
  if (b.stuckT > 1.2) { if (f.pos.distanceTo(b.lastPos) < .8 && (I.fwd || I.side)) { I.jumpE = true; b.path = null; b.strafe *= -1; } b.lastPos.copy(f.pos); b.stuckT = 0; }

  // --- use the kit
  if (t && b.react <= 0) {
    const d = t.pos.distanceTo(f.pos), facing = V().subVectors(api.center(t), eye).normalize().dot(f.aimD) > .93;
    const roll = Math.random() < diff.rate;
    if (facing && d < B.range + 1 && roll) { I.lmb = true; I.lmbE = true; }
    if (f.kind === 'tre') {
      if (d < 3.5 && f.hp < f.maxHp * .5 && Math.random() < .3) I.rmb = true;
      if (f.cd.shift <= 0 && d < B.shiftRange && d > 3.5 && facing && Math.random() < dt * 3) I.shiftE = true;
      if (f.cd.f <= 0 && (f.hp < f.maxHp * .6 || d < 15) && Math.random() < dt * .8) I.fE = true;
    } else if (f.cd.rmb <= 0 && facing && d < B.range && Math.random() < dt * 1.2) { I.rmb = true; I.rmbE = true; }
    if (B.shiftRange && f.kind !== 'tre' && f.cd.shift <= 0 && (f.charges > 0 || !f.H.charges) && Math.random() < dt * .6) I.shiftE = true;
    if (B.eRange && f.cd.e <= 0 && d < B.eRange && Math.random() < dt * .8) I.eE = true;
    if (B.fRange && f.cd.f <= 0 && d < B.fRange && Math.random() < dt * .5 && f.kind !== 'ethan') I.fE = true;
    // ultimate
    if (f.ult >= 100) {
      const near = api.enemiesOf(f).filter(e => e.pos.distanceTo(f.pos) < 10).length;
      if ((B.ultWhen === 'close' && d < 6) || (B.ultWhen === 'mid' && d < 20) || (B.ultWhen === 'group' && near >= 2) || (B.ultWhen === 'group' && d < 14 && Math.random() < dt * .3)) I.qE = true;
    }
  }
  if (f.kind === 'ethan') { // support logic: shield hurt allies, ult when the team is hurting, antler dog
    const hurtAllies = api.alliesOf(f).filter(a => a.pos.distanceTo(f.pos) < 20 && a.hp < a.maxHp * .55);
    if (f.cd.f <= 0 && hurtAllies.length && Math.random() < dt * 2) I.fE = true;
    if (f.cd.e <= 0 && hurtAllies.length && Math.random() < dt * 1.5) I.eE = true;
    if (f.ult >= 100 && hurtAllies.length >= 2) I.qE = true;
    // heal: aim at a hurt ally when no enemy is close
    const h = hurtAllies.find(a => a !== f && lineOfSight(eye, api.center(a)));
    if (h && (!t || t.pos.distanceTo(f.pos) > 12)) {
      const c = api.center(h); const dir = V().subVectors(c, eye).normalize();
      f.yaw = Math.atan2(dir.x, dir.z); f.pitch = Math.asin(dir.y);
      f.aimO.copy(eye); f.aimD.copy(dir); f.aimP.copy(c); I.lmb = true;
    }
  }
  if (f.kind === 'angelo' && f.ultT > 0 && t) f.aimP.copy(t.pos);
}
