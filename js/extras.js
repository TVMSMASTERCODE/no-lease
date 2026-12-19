// Set dressing and comedy: billboards, string lights, the campus security golf cart, speed lines.
import * as THREE from 'three';
import * as F from './fx.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
let G, api, cart, cartT = 0, lines, lctx, lightsMat;

function boardTex(lines, bg, fg, accent) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 1024, 512);
  g.fillStyle = accent; g.fillRect(0, 430, 1024, 82);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach(([t, size, y, col]) => { g.font = `${size}px Bungee, Impact, Arial Black, sans-serif`; g.fillStyle = col || fg; g.fillText(t, 512, y); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function initExtras(scene, g, a) {
  G = g; api = a; const W = G.world;
  // ---------- billboards on the hall roofs, facing the quad ----------
  const boards = [
    { x: -36, z: -22, ry: Math.PI / 2, lines: [['NO LEASE?', 150, 170], ['NO PROBLEM.', 110, 320, '#ffd23e']], bg: '#c2322a', fg: '#ffffff', acc: '#1b1b1f' },
    { x: 36, z: 22, ry: -Math.PI / 2, lines: [['FIZZ', 210, 190, '#1f86c9'], ['PINEAPPLE. IT POPS.', 64, 350]], bg: '#ffd23e', fg: '#1b1b1f', acc: '#1f86c9' },
    { x: -36, z: 24, ry: Math.PI / 2, lines: [['GOOD DOGS', 130, 180], ['ONLY ON THE QUAD', 70, 330, '#ffd23e']], bg: '#2f2b30', fg: '#ffffff', acc: '#ffd23e' },
    { x: 36, z: -22, ry: -Math.PI / 2, lines: [['PRE-WORKOUT', 104, 170, '#ff3b2e'], ['SCOOP. SWING. REGRET.', 60, 330]], bg: '#141418', fg: '#ffffff', acc: '#ff3b2e' },
  ];
  const pole = new THREE.MeshStandardMaterial({ color: '#3a3d44', metalness: .6, roughness: .4 });
  for (const b of boards) {
    const grp = new THREE.Group();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), new THREE.MeshStandardMaterial({ map: boardTex(b.lines, b.bg, b.fg, b.acc), roughness: .6, emissive: '#ffffff', emissiveMap: boardTex(b.lines, b.bg, b.fg, b.acc), emissiveIntensity: .18 }));
    m.position.y = 4; grp.add(m);
    const back = new THREE.Mesh(new THREE.BoxGeometry(12.4, 6.4, .3), pole); back.position.set(0, 4, -.2); grp.add(back);
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(.15, .15, 4, 8), pole); p.position.set(s * 4, 1, -.3); grp.add(p); }
    grp.position.set(b.x, 15, b.z); grp.rotation.y = b.ry; grp.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
    scene.add(grp);
  }
  // ---------- string lights over 9th Street and around the Columns ----------
  const bulbs = [];
  const sag = (a, b, n) => { for (let i = 0; i <= n; i++) { const t = i / n; bulbs.push(V(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - Math.sin(t * Math.PI) * 1.2, a.z + (b.z - a.z) * t)); } };
  for (let x = -40; x < 40; x += 16) sag(V(x, 7, -70.5), V(x + 8, 7.5, -48), 10);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, b = (i + 1) / 6 * Math.PI * 2; sag(V(Math.cos(a) * 11, 6, Math.sin(a) * 7), V(Math.cos(b) * 11, 6, Math.sin(b) * 7), 8); }
  lightsMat = new THREE.MeshBasicMaterial({ color: '#ffd9a0' });
  const im = new THREE.InstancedMesh(new THREE.SphereGeometry(.12, 8, 6), lightsMat, bulbs.length);
  const cols = ['#ffd9a0', '#ff9a7a', '#9fe0ff', '#ffe680', '#b0ffb0'];
  bulbs.forEach((p, i) => { im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)); im.setColorAt(i, new THREE.Color(cols[i % cols.length]).multiplyScalar(2)); });
  scene.add(im);
  // ---------- campus security golf cart ----------
  cart = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: '#f4f4f0', roughness: .5 }), dark = new THREE.MeshStandardMaterial({ color: '#202226', roughness: .6 }), yel = new THREE.MeshStandardMaterial({ color: '#ffd23e', roughness: .5 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, .6, 2.6), white); body.position.y = .6; cart.add(body);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.4, .5, .6), dark); seat.position.set(0, 1.1, -.3); cart.add(seat);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.6, .1, 1.9), white); roof.position.set(0, 2.25, -.1); cart.add(roof);
  for (const [x, z] of [[-.7, .8], [.7, .8], [-.7, -1], [.7, -1]]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 1.4, 6), dark); p.position.set(x, 1.55, z * .95); cart.add(p); const w = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .2, 14), dark); w.rotation.z = Math.PI / 2; w.position.set(x * 1.05, .3, z); cart.add(w); }
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.52, .15, 2.62), yel); stripe.position.y = .7; cart.add(stripe);
  const sirenR = new THREE.Mesh(new THREE.BoxGeometry(.3, .18, .2), new THREE.MeshBasicMaterial({ color: '#ff3030' })); sirenR.position.set(-.25, 2.4, 0); cart.add(sirenR);
  const sirenB = new THREE.Mesh(new THREE.BoxGeometry(.3, .18, .2), new THREE.MeshBasicMaterial({ color: '#3060ff' })); sirenB.position.set(.25, 2.4, 0); cart.add(sirenB);
  cart.userData = { sirenR, sirenB };
  // a little guard driver
  const guard = new THREE.Group(); const gb = new THREE.Mesh(new THREE.CapsuleGeometry(.22, .4, 4, 8), new THREE.MeshStandardMaterial({ color: '#2b3a5c' })); gb.position.y = 1.55; guard.add(gb);
  const gh = new THREE.Mesh(new THREE.SphereGeometry(.18, 12, 10), new THREE.MeshStandardMaterial({ color: '#e0b090' })); gh.position.y = 2.0; guard.add(gh);
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(.2, .2, .1, 12), new THREE.MeshStandardMaterial({ color: '#1b2333' })); hat.position.y = 2.15; guard.add(hat);
  guard.position.set(-.35, 0, -.2); cart.add(guard);
  cart.traverse(o => { if (o.isMesh) o.castShadow = true; });
  scene.add(cart);
  // speed lines overlay
  lines = document.createElement('canvas'); lines.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;opacity:0';
  document.body.insertBefore(lines, document.getElementById('nums')); lctx = lines.getContext('2d');
}

// the cart drives a loop around the lawn's stone border path
const loop = [V(-28, 0, -42), V(28, 0, -42), V(28, 0, 44), V(-28, 0, 44)];
function cartPos(t, out) {
  const per = [56, 86, 56, 86], total = per.reduce((a, b) => a + b);
  let d = (t % total + total) % total, i = 0; while (d > per[i]) { d -= per[i]; i++; }
  const a = loop[i], b = loop[(i + 1) % 4];
  out.lerpVectors(a, b, d / per[i]); return Math.atan2(b.x - a.x, b.z - a.z);
}
const tmp = V();
export const cartTime = v => v === undefined ? cartT : Math.abs(v - cartT) > 2 ? (cartT = v) : (cartT += (v - cartT) * .2);
export function updateExtras(dt, human) {
  if (!cart) return;
  // golf cart
  cartT += dt * 6.5;
  const yaw = cartPos(cartT, tmp); cart.position.copy(tmp); cart.position.y = .05;
  let dy = yaw - cart.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); cart.rotation.y += dy * Math.min(1, dt * 4);
  const on = Math.floor(G.time * 6) % 2; cart.userData.sirenR.visible = !!on; cart.userData.sirenB.visible = !on;
  const fwd = V(Math.sin(cart.rotation.y), 0, Math.cos(cart.rotation.y));
  for (const f of G.fighters) {
    if (!f.alive || f.cartT > G.time) continue;
    const d = V().subVectors(f.pos, cart.position); d.y = 0;
    const along = d.dot(fwd), side = Math.abs(d.x * fwd.z - d.z * fwd.x);
    if (along > -1.3 && along < 1.6 && side < 1.1 && f.pos.y < 1.5) {
      f.cartT = G.time + 1.2;
      api.hurt(f, 20, null, { kb: fwd.clone().multiplyScalar(13).add(V(0, 7, 0)), heavy: true, verb: 'got ticketed by campus security' });
      F.sfx.honk(); F.sparks(api.center(f), '#ffffff', 10, 6); F.ring(f.pos, '#ffd23e', 2.5, .3);
      F.floatNum(api.center(f).add(V(0, 1.2, 0)), 'TICKETED', '#ffd23e', true);
      G.onEvent('say', { text: f === human ? 'Campus security wrote you a ticket.' : f.H.name + ' got ticketed.' });
    }
  }
  if (human && human.pos.distanceTo(cart.position) < 9 && Math.random() < dt * .6) F.sfx.honk();
  // speed lines
  const W = innerWidth, H = innerHeight;
  if (lines.width !== W) { lines.width = W; lines.height = H; }
  const k = human ? Math.min(1, Math.max(0, (F.FX.fovKick - 2) / 8) + (human.dash ? .6 : 0) + (human.fly > 0 && Math.hypot(human.vel.x, human.vel.z) > 6 ? .25 : 0)) : 0;
  lines.style.opacity = k;
  if (k > .02) {
    lctx.clearRect(0, 0, W, H); lctx.strokeStyle = 'rgba(255,255,255,.55)';
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2, r0 = Math.max(W, H) * (.32 + Math.random() * .12), r1 = r0 + 80 + Math.random() * 220;
      lctx.lineWidth = 1 + Math.random() * 2.5;
      lctx.beginPath(); lctx.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0); lctx.lineTo(W / 2 + Math.cos(a) * r1, H / 2 + Math.sin(a) * r1); lctx.stroke();
    }
  }
}
