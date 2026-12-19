// Getting bytes between laptops. Three ways, one shape:
//   room  - inside claude.ai, through the page's shared room (players sign in and are invited to the page)
//   peer  - on a normal website, browser to browser (WebRTC; the free PeerJS service introduces the players)
//   local - two tabs in the same browser, for testing (?local=1)
// Each player keeps publishing one "latest state" object. Messages may be lost, so anything that matters is repeated until seen.
const PEERJS = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js', PREFIX = 'nolease-como-';
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
export const newCode = () => uid().slice(0, 5);
export const params = new URLSearchParams(location.search);
const LIMIT = 3900; // the room capability takes at most 4 KiB

let root; // the page-wide room on claude.ai, used to list open games
export const inClaude = () => !!window.claude?.use && !params.has('room') && !params.has('local');
export async function claudeRoot() {
  if (!window.claude?.use) return null;
  if (root === undefined) root = await Promise.race([window.claude.use('room'), new Promise(r => setTimeout(() => r(null), 65000))]).catch(() => null);
  if (!root) { const r = root; root = undefined; return r; }
  return root;
}
export const kind = () => params.has('local') ? 'local' : inClaude() ? 'room' : 'peer';

// cb: { state(id, obj), leave(id), lost(message) }
export async function connect(code, host, me, cb) {
  const k = kind(), seen = new Map(); // id -> last time heard
  const got = s => { if (!s || typeof s !== 'object' || s.v !== 1 || typeof s.id !== 'string' || s.id.length > 12 || s.id === me) return; seen.set(s.id, performance.now()); cb.state(s.id, s); };
  const gone = id => { if (seen.delete(id)) cb.leave(id); };
  const sweep = setInterval(() => { const t = performance.now(); for (const [id, at] of [...seen]) if (t - at > 9000) gone(id); }, 1000);
  let send, close;

  if (k === 'room') {
    const base = await claudeRoot(); if (!base) { clearInterval(sweep); throw new Error('Online rooms are not available here. Sign in to Claude and open the link you were invited to.'); }
    const room = await base.join('nl-' + code), owner = new Map();
    const take = p => { const s = p?.presence?.s; if (!s) return; if (p.peer !== undefined) { const o = owner.get(p.peer); if (o && o !== s.id) return; owner.set(p.peer, s.id); } got(s); };
    const off = room.onPeers(d => { for (const p of d.peers || []) take(p); for (const l of d.left || []) { const key = l?.peer ?? l, id = owner.get(key); if (id) { owner.delete(key); gone(id); } } });
    for (const p of room.peers?.() || []) take(p);
    send = s => { try { const r = room.presence({ s }); r?.catch?.(() => {}); } catch (e) {} };
    close = () => { try { typeof off === 'function' && off(); room.leave?.(); } catch (e) {} };
  } else if (k === 'local') {
    const ch = new BroadcastChannel('nl-' + code); ch.onmessage = e => e.data.bye ? gone(e.data.bye) : got(e.data);
    send = s => ch.postMessage(s); close = () => { ch.postMessage({ bye: me }); ch.close(); };
  } else {
    if (!window.Peer) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = PEERJS; s.onload = ok; s.onerror = () => no(new Error('Could not load the connection library. Check your internet.')); document.head.append(s); });
    const conns = new Map(); // host: connection -> player id; guest: the one connection to the host
    const peer = host ? new window.Peer(PREFIX + code) : new window.Peer();
    await new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('Could not reach that room. Check the code, and make sure the host still has the game open.')), 20000);
      const wire = c => {
        c.on('data', s => { if (!s || typeof s !== 'object') return; if (s.bye) return gone(s.bye); if (host) { if (!conns.get(c)) conns.set(c, s.id); if (conns.get(c) !== s.id) return; for (const o of conns.keys()) if (o !== c && o.open && (o.dataChannel?.bufferedAmount || 0) < 60000) o.send(s); } got(s); });
        c.on('close', () => { const id = conns.get(c); conns.delete(c); if (host) { if (id) { gone(id); for (const o of conns.keys()) if (o.open) o.send({ bye: id }); } } else cb.lost('The host closed the room.'); });
      };
      peer.on('error', e => { clearTimeout(t); const m = e.type === 'peer-unavailable' ? 'No room with that code. Ask the host to check it.' : e.type === 'unavailable-id' ? 'That code is taken. Try again.' : 'Connection problem: ' + e.type; no(new Error(m)); });
      peer.on('open', () => { if (host) { clearTimeout(t); ok(); } else { const c = peer.connect(PREFIX + code, { serialization: 'json', reliable: true }); conns.set(c, null); wire(c); c.on('open', () => { clearTimeout(t); ok(); }); } });
      if (host) peer.on('connection', c => { if (conns.size >= 7) { c.on('open', () => c.close()); return; } conns.set(c, null); wire(c); });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
    }).catch(e => { clearInterval(sweep); peer.destroy(); throw e; });
    send = s => { for (const c of conns.keys()) if (c.open && (c.dataChannel?.bufferedAmount || 0) < 60000) c.send(s); };
    close = () => peer.destroy();
  }
  return { kind: k, code, send, close() { clearInterval(sweep); close(); } };
}
// keep a state object under the size limit by dropping the oldest repeats first
export function fit(s, lists) { const enc = new TextEncoder(); let n = 0; while (enc.encode(JSON.stringify(s)).length > LIMIT && n++ < 200) { const l = lists.map(k => s[k]).filter(a => a?.length).sort((a, b) => b.length - a.length)[0]; if (!l) break; l.shift(); } return s; }
