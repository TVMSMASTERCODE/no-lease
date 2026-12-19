// Online matches. The host's laptop runs the bots, health, score and respawns. Every player moves their own fighter
// and judges their own hits; those hits go to the host as claims. Everyone replays everyone's moves, so it looks the same.
import * as THREE from 'three';
import * as N from './net.js';
import * as GM from './game.js';
import * as F from './fx.js';
import { HEROES, ORDER } from './heroes.js';

const { G } = GM, $ = s => document.querySelector(s), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ARTIFACT = 'https://claude.ai/artifact/9QbEy5s4RmcKdtn8BCKcUv';
const fin = (v, lo, hi, d = 0) => typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, now = () => performance.now();
export const cleanName = s => String(s ?? '').replace(/[^\p{L}\p{N} _.'!-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14);
const DELAY = { room: 150, peer: 110, local: 90 };

let ui; // hooks from main: startNet, replaceAt, endMatch, toTitle, showHud
let T = null, me = '', host = false, hostId = '', code = '', myName = '', myKind = 0, myTeam = -1, joinedAt = 0;
let phase = 0, mid = 0, winner = 0, diff = 'normal', roster = [], peers = new Map(), order = [], sendT = 0, seq = 1, lastSig = '';
let casts = [], botCasts = [], events = [], claims = [], heals = new Map(), healT = 0, acks = {};
export const online = () => !!T;
export const isHost = () => host;
let lastFrame = 0; // when the browser last drew a frame; covered or background windows stop drawing
export const frameDrawn = () => { lastFrame = now(); };

// ---------- hooks the game rules call ----------
const net = {
  get host() { return host; },
  owns: f => f.owner === me || (host && !f.owner),
  damage(t, amt, src, o) { // a guest landed a hit
    claims.push([seq++, 'd', t.id, src ? src.id : -1, r1(amt), o.kb ? [r1(o.kb.x), r1(o.kb.y), r1(o.kb.z)] : 0, r2(o.stun || 0), r2(o.slow || 0), (o.crit ? 1 : 0) | (o.heavy ? 2 : 0), String(o.verb || '').slice(0, 60)]);
  },
  heal(t, amt, src) { const k = t.id + ',' + src.id; heals.set(k, (heals.get(k) || 0) + amt); },
  tell(t, src, amt, o) { if (t.owner && t.owner !== me) events.push([seq++, now(), 'h', t.id, src ? src.id : -1, Math.round(amt), o.kb ? [r1(o.kb.x), r1(o.kb.y), r1(o.kb.z)] : 0, r2(o.stun || 0), r2(o.slow || 0)]); },
  killed(t, killer, verb) { events.push([seq++, now(), 'x', t.id, killer ? killer.id : -1, String(verb).slice(0, 60)]); },
  cast(f, slot) {
    const a = f.aimP, rec = [seq++, now(), slot, Math.round(a.x * 10), Math.round(a.y * 10), Math.round(a.z * 10), r1(f.in.fwd), r1(f.in.side) , f.in.jump ? 1 : 0];
    if (f.owner === me) casts.push(rec); else if (host) botCasts.push([rec[0], rec[1], f.id, ...rec.slice(2)]);
  },
  remote: moveRemote,
};

// ---------- lobby ----------
export function initOnline(hooks) {
  ui = hooks;
  let saved = ''; try { saved = localStorage.getItem('nl-name') || ''; } catch (e) {} $('#oname').value = saved;
  $('#online').onclick = openLobby;
  $('#oback').onclick = () => { leave(); ui.toTitle(); };
  $('#ocreate').onclick = () => enter(N.newCode(), true);
  $('#ojoin').onclick = () => { const c = $('#ocode').value.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8); if (c) enter(c, false); else status('Type the room code first.'); };
  $('#ocode').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') $('#ojoin').click(); }; $('#oname').onkeydown = e => e.stopPropagation();
  $('#ostart').onclick = () => host && hostStart();
  $('#oteam').onclick = () => { const r = roster.find(x => x[2] === me); myTeam = r ? 1 - r[1] : 1; tick(0, true); };
  $('#ocopy').onclick = async () => { try { await navigator.clipboard.writeText(link()); $('#ocopy').textContent = 'Copied'; } catch (e) { $('#ocopy').textContent = 'Select the link and copy it'; } setTimeout(() => $('#ocopy').textContent = 'Copy link', 1800); };
  $('#orooms').onclick = e => { const b = e.target.closest('[data-code]'); if (b) enter(b.dataset.code, false); };
  const c = N.params.get('room') || N.params.get('join') || (location.hash.match(/^#room-([a-z0-9]{3,8})$/) || [])[1];
  if (c) { $('#ocode').value = c.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8); openLobby(); $('#ohint').textContent = 'You were invited. Put in your name, then press Join.'; }
  // keep the match alive when this tab is in the background (browsers stop animation frames there)
  try { const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),33)'], { type: 'text/javascript' }))); let last = now(); w.onmessage = () => { const t = now(), dt = Math.min(.1, (t - last) / 1000); last = t; if (T && t - lastFrame > 120) ui.background(dt); }; } catch (e) {}
  addEventListener('pagehide', () => T?.close());
}
const status = t => { $('#ostatus').textContent = t; };
const link = () => N.kind() === 'room' ? `${ARTIFACT}#room-${code}` : `${location.origin}${location.pathname}?${N.params.has('local') ? 'local=1&join' : 'room'}=${code}`;
function openLobby() {
  $('#title').classList.add('hide'); $('#lobby').classList.remove('hide'); $('#oin').classList.add('hide'); $('#oout').classList.remove('hide'); status('');
  $('#ohint').textContent = N.kind() === 'room' ? 'Friends need to be invited to this page first (Share, top right), and signed in to Claude.' : 'Make a room and send the link. Your friends just open it.';
  if (N.kind() === 'room') browse();
}
let browsing = false;
async function browse() {
  if (browsing) return; browsing = true; const root = await N.claudeRoot(); if (!root) { status('Online rooms are not available in this view. Open the page on claude.ai while signed in.'); browsing = false; return; }
  const show = () => { const list = (root.peers?.() || []).map(p => p.presence?.lobby).filter(l => l && /^[a-z0-9]{3,8}$/.test(l.code)); $('#orooms').replaceChildren(...list.slice(0, 8).map(l => { const b = document.createElement('button'); b.className = 'btn alt'; b.dataset.code = l.code; b.textContent = `Join ${cleanName(l.name) || 'a friend'} (${fin(l.n, 1, 8, 1)}/8)`; return b; })); };
  root.onPeers(show); show();
}
async function enter(c, asHost) {
  if (T) return; myName = cleanName($('#oname').value) || ORDER[myKind][0].toUpperCase() + ORDER[myKind].slice(1); try { localStorage.setItem('nl-name', myName); } catch (e) {}
  if (entering) return; entering = true; try { await connectTo(c, asHost); } finally { entering = false; }
}
let entering = false;
async function connectTo(c, asHost) {
  while (!G.ready) { status('Loading the roommates. You will join in a moment…'); await new Promise(r => setTimeout(r, 250)); }
  status(asHost ? 'Opening a room…' : 'Joining…'); F.initAudio(); me = N.uid(); host = asHost; hostId = asHost ? me : ''; code = c; peers = new Map(); order = []; phase = 0; roster = []; mid = 0; lastSig = ''; casts = []; botCasts = []; events = []; claims = []; heals.clear(); acks = {}; joinedAt = now(); diff = ui.diff(); myKind = ORDER.indexOf(ui.chosen()); myTeam = -1;
  try { T = await N.connect(c, asHost, me, { state: onState, leave: onLeave, lost: kicked }); } catch (e) { T = null; status(e.message || 'Could not connect.'); return; }
  G.net = net; $('#oout').classList.add('hide'); $('#oin').classList.remove('hide'); $('#olink').value = link(); $('#ocodeshow').textContent = code.toUpperCase(); status(''); announce(); tick(0, true); drawLobby();
}
function announce() { if (N.kind() !== 'room') return; N.claudeRoot().then(r => { try { r?.presence({ lobby: T && host ? { code, name: myName, n: peers.size + 1 } : null }); } catch (e) {} }); }
export function leave() { if (!T) return; const t = T; T = null; announce(); t.close(); G.net = null; G.menuOpen = false; host = false; phase = 0; $('#plates').replaceChildren(); }
function kicked(msg) { if (!T) return; leave(); ui.toTitle(); openLobby(); status(msg); }
export function setKind(k) { myKind = ORDER.indexOf(k); if (T) tick(0, true); }
function drawLobby() {
  if (phase || !T) return;
  const col = t => roster.filter(r => r[1] === t).map(r => { const d = document.createElement('div'); d.className = 'slot' + (r[2] === me ? ' me' : r[2] ? '' : ' bot'); const b = document.createElement('b'), i = document.createElement('span'); b.textContent = r[2] ? r[3] : 'Bot'; i.textContent = HEROES[ORDER[r[0]]].name; d.style.setProperty('--c', HEROES[ORDER[r[0]]].color); d.append(b, i); return d; });
  $('#ogold').replaceChildren(...col(0)); $('#oblack').replaceChildren(...col(1));
  $('#ostart').classList.toggle('hide', !host); $('#owait').textContent = host ? (peers.size ? `${peers.size + 1} players in. Bots fill the empty spots.` : 'Waiting for friends. You can start now and they can still join mid-match.') : roster.length ? 'Waiting for the host to start.' : 'Looking for the host…';
}

// ---------- who plays what (host only) ----------
function fillRoster() {
  const all = [[me, { name: myName, kind: myKind, team: myTeam }], ...order.filter(i => peers.has(i)).map(i => [i, peers.get(i)])].slice(0, 8);
  if (!phase) { // lobby: deal everyone in again from scratch
    const t = [[], []]; for (const [id, p] of all) { let k = p.team >= 0 ? p.team : (t[0].length <= t[1].length + 1 ? 0 : 1); if (t[k].length >= 4) k = 1 - k; t[k].push([p.kind, k, id, p.name]); }
    for (const k of [0, 1]) for (let h = 0; t[k].length < 4; h++) { const free = [0, 1, 2, 3].find(x => !t[k].some(r => r[0] === x)); t[k].push([free ?? h % 4, k, '', '']); }
    roster = [...t[0], ...t[1]]; return;
  }
  const ids = new Set(all.map(a => a[0]));
  for (const r of roster) if (r[2] && !ids.has(r[2])) { r[2] = ''; r[3] = ''; }
  for (const [id, p] of all) {
    let i = roster.findIndex(r => r[2] === id);
    if (i < 0) { const n = t => roster.filter(r => r[1] === t && r[2]).length, want = p.team >= 0 ? p.team : n(0) <= n(1) ? 0 : 1; for (const t of [want, 1 - want]) { i = roster.findIndex(r => r[1] === t && !r[2] && r[0] === p.kind); if (i < 0) i = roster.findLastIndex(r => r[1] === t && !r[2]); if (i >= 0) break; } if (i < 0) continue; roster[i][2] = id; roster[i][3] = p.name; }
    const r = roster[i], f = G.fighters[i];
    if (r[0] !== p.kind && (!f || !f.alive || GM.inSpawn(f, f.team) || f.owner !== id)) { const twin = roster.find(q => q !== r && q[1] === r[1] && !q[2] && q[0] === p.kind); if (twin) twin[0] = r[0]; r[0] = p.kind; }
  }
}
function applyRoster() {
  for (let i = 0; i < 8; i++) {
    const r = roster[i]; let f = G.fighters[i]; if (!r || !f) continue; const k = ORDER[r[0]];
    if (f.kind !== k) f = ui.replaceAt(i, k);
    if (f.owner !== r[2]) { f.owner = r[2]; f.buf = []; f.isBot = !r[2]; }
    f.name = r[2] ? r[3] : f.botName; if (r[2] === me) { if (myTeam < 0) myTeam = r[1]; if (G.human !== f) ui.possess(f); } // stay on this side for rematches
  }
}
function hostStart() { phase = 0; fillRoster(); phase = 1; mid++; begin(); events = []; botCasts = []; tick(0, true); }
function begin() { ui.startNet(roster.map(r => [ORDER[r[0]], r[1]]), diff); $('#lobby').classList.add('hide'); $('#endsc').classList.add('hide'); lastSig = ''; applyRoster(); }
export function rematch() { if (host) hostStart(); }

// ---------- sending ----------
const pack = f => [r2(f.pos.x), r2(f.pos.y), r2(f.pos.z), r2(f.yaw), r2(f.pitch), r1(f.vel.x), r1(f.vel.y), r1(f.vel.z), (f.onGround ? 1 : 0) | (f.guard ? 2 : 0), f.life || 0];
export function tick(dt, force) {
  if (!T) return; sendT -= dt; healT -= dt; const t = now();
  if (healT <= 0) { healT = .2; if (!host) for (const [k, v] of heals) { const [a, b] = k.split(',').map(Number); claims.push([seq++, 'h', a, b, r1(v)]); } heals.clear(); }
  if (sendT > 0 && !force) return; sendT = 1 / (T.kind === 'room' ? 18 : 24);
  const keep = (a, ms, i = 1) => a.filter(x => t - x[i] < ms); casts = keep(casts, 900); botCasts = keep(botCasts, 700); events = keep(events, 1600);
  const s = { v: 1, id: me, n: myName, k: myKind, tm: myTeam, t: Math.round(t) }, f = G.fighters.find(x => x.owner === me);
  if (phase && f) { s.f = pack(f); if (f.ultT > 0) s.f.push(Math.round(f.aimP.x * 10), Math.round(f.aimP.y * 10), Math.round(f.aimP.z * 10)); s.c = casts.map(c => [c[0], ...c.slice(2)]); }
  if (host) {
    fillRoster(); if (phase) applyRoster();
    Object.assign(s, { h: 1, ph: phase, mid, df: diff, r: roster, a: acks, w: winner });
    if (phase) {
      const P = G.point; s.p = [P.owner, r1(P.cap), P.capTeam, r1(P.score[0]), r1(P.score[1]), P.contested ? 1 : 0, P.overtime ? 1 : 0, r1(P.locked)];
      s.hp = G.fighters.map(f => [Math.ceil(f.hp), Math.round(f.armor), Math.round(f.over), Math.round(f.shield), r1(f.ult), f.life || 0, f.alive ? 0 : r1(Math.max(.1, f.respawnT)), f.k.kills, f.k.deaths, Math.round(f.k.dmg), Math.round(f.k.heal)]);
      s.b = {}; for (const f of G.fighters) if (!f.owner) { s.b[f.id] = pack(f); if (f.ultT > 0 && f.kind === 'angelo') s.b[f.id].push(Math.round(f.aimP.x * 10), Math.round(f.aimP.y * 10), Math.round(f.aimP.z * 10)); }
      s.bc = botCasts.map(c => [c[0], ...c.slice(2)]); s.e = events.map(e => [e[0], ...e.slice(2)]); s.g = r1(ui.cart()); s.z = ui.pizzas();
    }
  } else s.q = claims.slice(0, 24);
  T.send(N.fit(s, ['e', 'bc', 'c'])); if (!phase) drawLobby();
}

// ---------- receiving ----------
function onLeave(id) { const p = peers.get(id); peers.delete(id); if (id === hostId) return kicked('The host left, so the room closed.'); if (p && phase) ui.feed(p.name, 'left. A bot is covering.'); announce(); if (host) tick(0, true); }
function fresh(p, key, list, fn) { // run each numbered item once, skipping history from before we met
  if (!Array.isArray(list)) return; const first = p[key] === undefined; if (first) p[key] = 0;
  for (const it of list.slice(0, 80)) { if (!Array.isArray(it) || !(it[0] > p[key])) continue; p[key] = it[0]; if (!first) fn(it); }
}
function onState(id, s) {
  let p = peers.get(id); const isNew = !p;
  if (isNew) { if (peers.size >= 7) return; p = { off: undefined, last: -1 }; peers.set(id, p); if (!order.includes(id)) order.push(id); }
  if (s.t <= p.last && p.last - s.t < 5000) return; p.last = fin(s.t, 0, 1e13);
  p.name = cleanName(s.n) || 'Guest'; p.kind = fin(s.k | 0, 0, 3); p.team = fin(s.tm | 0, -1, 1);
  const d = now() - p.last; p.off = p.off === undefined || d < p.off ? d : p.off + (d - p.off) * .02;
  if (isNew) { announce(); if (phase) ui.feed(p.name, 'joined.'); }
  if (s.h === 1 && !host && (!hostId || hostId === id)) { hostId = id; fromHost(p, s); }
  if (!phase) { if (host && isNew) tick(0, true); return; }
  const f = G.fighters.find(x => x.owner === id);
  if (f && Array.isArray(s.f)) { sample(f, s.f, p.last + p.off); }
  fresh(p, 'lc', s.c, c => f && replay(f, c.slice(1)));
  if (host && Array.isArray(s.q)) for (const c of s.q.slice(0, 40)) { if (!Array.isArray(c) || !(c[0] > (acks[id] || 0))) continue; acks[id] = c[0]; claim(id, c); }
}
function claim(id, c) {
  const t = G.fighters[c[2]], src = G.fighters[c[3]]; if (!t || !src || src.owner !== id) return;
  if (c[1] === 'h') return void GM.heal(t, fin(c[4], 0, 400), src, 'claim');
  if (c[1] !== 'd') return; const k = c[5]; GM.hurt(t, fin(c[4], 0, 300), src, { net: true, kb: Array.isArray(k) ? V(fin(k[0], -30, 30), fin(k[1], -30, 30), fin(k[2], -30, 30)) : null, stun: fin(c[6], 0, 2), slow: fin(c[7], 0, 4), crit: !!(c[8] & 1), heavy: !!(c[8] & 2), verb: c[9] ? String(c[9]).slice(0, 60) : undefined });
}
function fromHost(p, s) {
  if (Array.isArray(s.r) && s.r.length === 8) roster = s.r.map((r, i) => [fin(r[0] | 0, 0, 3), i < 4 ? 0 : 1, String(r[2] || '').slice(0, 12), cleanName(r[3])]);
  if (s.a && typeof s.a === 'object') { const a = fin(s.a[me], 0, 1e9); claims = claims.filter(c => c[0] > a); }
  diff = ['chill', 'normal', 'savage'].includes(s.df) ? s.df : 'normal';
  if (s.ph === 0) { if (phase) { phase = 0; ui.toLobby(); $('#lobby').classList.remove('hide'); $('#endsc').classList.add('hide'); } return drawLobby(); }
  if (s.mid !== mid || !phase) { if (!G.ready) return; mid = s.mid; phase = 1; delete p.le; delete p.lb; begin(); }
  const sig = JSON.stringify(roster); if (sig !== lastSig) { lastSig = sig; applyRoster(); }
  const P = G.point, q = s.p; if (Array.isArray(q)) { const was = P.owner; P.owner = fin(q[0], -1, 1); P.cap = fin(q[1], 0, 100); P.capTeam = fin(q[2], -1, 1); P.score = [fin(q[3], 0, 100), fin(q[4], 0, 100)]; P.contested = !!q[5]; P.overtime = !!q[6]; P.locked = fin(q[7], 0, 60); if (P.owner !== was && P.owner >= 0) G.onEvent('captured', { team: P.owner }); }
  fresh(p, 'le', s.e, e => hear(e.slice(1)));
  (s.hp || []).forEach((h, i) => { const f = G.fighters[i]; if (f && Array.isArray(h)) vitals(f, h.map(x => fin(x, 0, 1e7))); });
  if (s.b && typeof s.b === 'object') for (const i in s.b) { const f = G.fighters[i]; if (f && !f.owner && Array.isArray(s.b[i])) sample(f, s.b[i], p.last + p.off); }
  fresh(p, 'lb', s.bc, c => { const f = G.fighters[c[1]]; if (f && !f.owner) replay(f, c.slice(2)); });
  if (typeof s.g === 'number') ui.cart(fin(s.g, 0, 1e7)); if (typeof s.z === 'number') ui.pizzas(s.z);
  if (s.ph === 2 && phase === 1) { phase = 2; ui.endMatch(fin(s.w, 0, 1)); }
}
export function matchOver(team) { if (host) { phase = 2; winner = team; } }
function vitals(f, h) {
  const before = f.hp + f.armor + f.over + f.shield; f.hp = h[0]; f.armor = h[1]; f.over = h[2]; f.shield = h[3]; f.shieldT = h[3] > 0 ? 1 : 0; const after = f.hp + f.armor + f.over + f.shield;
  if (after < before - 4 && f.alive) { f.R.fx.flash.value = Math.max(f.R.fx.flash.value, .6); f.lastHurt = G.time; }
  if (!(f.ultT > 0) && !(f.ultLock > G.time)) f.ult = h[4];
  Object.assign(f.k, { kills: h[7], deaths: h[8], dmg: h[9], heal: h[10] });
  if (f.life !== h[5]) { const firstLook = !f.synced; f.synced = true; if (h[6] === 0 && !firstLook) { GM.spawn(f); f.buf = []; G.onEvent('respawn', { f }); } f.life = h[5]; }
  f.synced = true;
  if (h[6] > 0) { f.respawnT = h[6]; if (f.alive) { f.deadFor = (f.deadFor || 0) + 1; if (f.deadFor > 6) GM.kill(f, null, 'got knocked out'); } } else f.deadFor = 0;
}
function hear(e) {
  const t = G.fighters[e[1]], s = G.fighters[e[2]]; if (!t) return;
  if (e[0] === 'x') { if (t.alive) GM.kill(t, s || null, String(e[3] || 'knocked out').slice(0, 60)); return; }
  if (e[0] !== 'h' || t.owner !== me) return; const amt = fin(e[3], 0, 999), k = e[4];
  if (s) t.lastAttacker = s; F.sfx.hurt(); G.onEvent('hurt', { from: s ? s.pos : null, amt }); if (amt >= 25) F.FX.shake = Math.max(F.FX.shake, .3);
  if (Array.isArray(k)) { t.vel.add(V(fin(k[0], -30, 30), fin(k[1], -30, 30), fin(k[2], -30, 30))); if (k[1] > 2) t.onGround = false; }
  t.stunT = Math.max(t.stunT, fin(e[5], 0, 2)); t.slowT = Math.max(t.slowT, fin(e[6], 0, 4));
}

// ---------- other people's fighters ----------
function sample(f, a, at) {
  const b = f.buf ||= [], s = { at, p: V(fin(a[0], -95, 95), fin(a[1], -20, 80), fin(a[2], -115, 115)), yaw: fin(a[3], -1e4, 1e4), pitch: fin(a[4], -2, 2), v: V(fin(a[5], -60, 60), fin(a[6], -60, 60), fin(a[7], -60, 60)), g: a[8] & 1, guard: !!(a[8] & 2), life: a[9] };
  if (host && s.life !== f.life) return; // still describing the body from before a respawn
  if (a.length >= 13) f.aimNet = V(fin(a[10], -3000, 3000) / 10, fin(a[11], -500, 1500) / 10, fin(a[12], -3000, 3000) / 10);
  if (b.length && at <= b[b.length - 1].at) return; b.push(s); if (b.length > 30) b.shift();
}
function moveRemote(f, dt) {
  const b = f.buf; if (!b?.length) return; const at = now() - DELAY[T?.kind || 'peer'];
  while (b.length > 2 && b[1].at <= at) b.shift();
  const A = b[0], B = b[1] || A; let k = B === A ? 0 : Math.min(1.25, Math.max(0, (at - A.at) / Math.max(1, B.at - A.at)));
  if (A.p.distanceTo(B.p) > 7) k = at >= B.at ? 1 : 0; // a respawn, not a run
  const x = f.pos, was = f.onGround; if (f.netInit) { const n = A.p.clone().lerp(B.p, k); x.distanceTo(n) > 7 ? x.copy(n) : x.lerp(n, Math.min(1, dt * 30)); } else { x.copy(B.p); f.netInit = true; }
  const dy = Math.atan2(Math.sin(B.yaw - A.yaw), Math.cos(B.yaw - A.yaw)); f.yaw = A.yaw + dy * Math.min(1, k); f.pitch = A.pitch + (B.pitch - A.pitch) * Math.min(1, k);
  const S = k > .5 ? B : A; f.vel.copy(S.v); f.onGround = !!S.g; f.guard = S.guard; if (f.ultT > 0 && f.aimNet) aim(f, f.aimNet);
  if (f.onGround && !was) return true; // just landed
}
function aim(f, p) { f.aimP.copy(p); f.aimO.set(f.pos.x, f.pos.y + 1.6 * f.R.scale, f.pos.z); f.aimD.subVectors(p, f.aimO).normalize(); }
const SLOTS = { l: 'lmb', r: 'rmb', s: 'shift', e: 'e', f: 'f', q: 'ult' };
function replay(f, c) {
  if (!f.alive) return; const s = SLOTS[c[0]]; if (!s) return; if (s === 'ult' && host && f.ult < 85) return;
  aim(f, V(fin(c[1], -3000, 3000) / 10, fin(c[2], -500, 3000) / 10, fin(c[3], -3000, 3000) / 10)); f.in.fwd = fin(c[4], -1, 1); f.in.side = fin(c[5], -1, 1); f.in.jump = !!c[6];
  f.cd[s] = 0; f.reloadT = 0; if (f.H.ammo) f.ammo = Math.max(f.ammo, 1); if (f.H.charges) f.charges = Math.max(f.charges, 1);
  try { GM.doCast(f, s, true); } catch (e) { console.error(e); } f.in.fwd = f.in.side = 0; f.in.jump = false;
}

// ---------- name tags over the other humans ----------
const tags = new Map(), tv = V();
export function plates(cam, w, h) {
  const box = $('#plates'); const on = T && G.mode === 'play';
  for (const f of G.fighters) { const show = on && f.owner && f.owner !== me && f.alive; let d = tags.get(f.id); if (!show) { if (d) d.style.display = 'none'; continue; }
    if (!d) { d = document.createElement('div'); d.append(document.createElement('b'), document.createElement('i')); box.append(d); tags.set(f.id, d); } if (!d.isConnected) box.append(d);
    GM.headPos(f, tv).y += .42; const dist = tv.distanceTo(cam.position), friend = f.team === G.human?.team; tv.project(cam); const vis = tv.z < 1 && Math.abs(tv.x) < 1.1 && (friend || dist < 24); d.style.display = vis ? '' : 'none'; if (!vis) continue;
    d.style.transform = `translate(${(tv.x * .5 + .5) * w}px,${(-tv.y * .5 + .5) * h}px) translate(-50%,-100%)`; d.className = f.team ? 'r' : 'g'; if (d.firstChild.textContent !== f.name) d.firstChild.textContent = f.name; d.lastChild.style.setProperty('--h', Math.max(0, Math.min(1, f.hp / f.maxHp))); }
}
