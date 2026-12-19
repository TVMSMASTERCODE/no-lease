// Quad Squad: the map. Francis Quad on the Mizzou campus, squeezed into an arena.
// South end: 9th Street storefronts (Gold spawn). North end: Jesse Hall (Black spawn).
// Middle: the six Columns, which are also the control point.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import * as S from './scenery.js';
import { rnd } from './scenery.js';

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function signTex(text, bg, fg, font = 'bold 64px Arial') {
  return canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4);
  });
}

// ---------- world builder ----------
export function buildWorld(scene) {
  const W = { boxes: [], cyls: [], spawns: {}, point: new THREE.Vector3(0, 0, 0), pointR: 9, navNodes: [] };
  const buckets = new Map(); // material -> geometries (merged at the end)
  const std = (tex, o = {}, dirt = .4) => S.weather(new THREE.MeshStandardMaterial({ ...tex, roughness: .9, ...o }), dirt);
  const M = {
    brick: std(S.brick(), { bumpScale: 2.4 }),
    stone: std(S.stone(), { bumpScale: 1.8, roughness: .85 }),
    column: std(S.stone('#b5a78e', 512, 512), { bumpScale: 1.2, roughness: .92 }),
    grass: std(S.grass(), { bumpScale: 2.2, roughness: 1 }, 0),
    path: std(S.stone('#a79d8b', 128, 128), { bumpScale: 1.8 }, 0),
    asphalt: std(S.asphalt(), { bumpScale: 1.4, roughness: .88 }, 0),
    white: std({}, { color: '#d8d3c8', roughness: .7 }),
    trim: std(S.stone('#cfc5b2', 256, 256), { bumpScale: .8, roughness: .75 }),
    roof: std(S.slate(), { bumpScale: 2, roughness: .7 }, 0),
    dome: std({}, { color: '#9fb5ac', roughness: .38, metalness: .5 }, 0),
    wood: std(S.planks(), { bumpScale: 1.5, roughness: .75 }),
    metal: std({}, { color: '#25282d', roughness: .42, metalness: .75 }),
    gold: new THREE.MeshStandardMaterial({ color: '#e0a526', roughness: .28, metalness: .95 }),
    glass: new THREE.MeshStandardMaterial({ color: '#27353f', roughness: .06, metalness: .85, envMapIntensity: 1.5 }),
    glassWarm: new THREE.MeshStandardMaterial({ color: '#20160c', roughness: .08, metalness: .4, emissive: '#ffffff', emissiveMap: S.shopTex(), emissiveIntensity: .85 }),
    frame: std({}, { color: '#e4ded2', roughness: .6 }, 0),
    leaf: std({}, { color: '#1c3012', roughness: .9 }, 0),
    bark: std(S.planks(), { color: '#8a7766', bumpScale: 4, roughness: 1 }, .2),
    black: std({}, { color: '#1b1c1f', roughness: .5 }),
    tiger: std({}, { color: '#a8743a', roughness: .38, metalness: .85, envMapIntensity: 1.8 }, 0),
    goldTeam: new THREE.MeshStandardMaterial({ color: '#d99c1c', roughness: .45, metalness: .3 }),
    couch: std({}, { color: '#56682f', roughness: 1 }, .25),
    cone: new THREE.MeshStandardMaterial({ color: '#e8541a', roughness: .55 }),
  };
  W.M = M;
  const add = (geo, mat) => { if (!buckets.has(mat)) buckets.set(mat, []); buckets.get(mat).push(geo); };
  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
  const place = (geo, x, y, z, ry = 0, rx = 0, rz = 0) => {
    tmpE.set(rx, ry, rz); tmpQ.setFromEuler(tmpE);
    tmpM.compose(new THREE.Vector3(x, y, z), tmpQ, new THREE.Vector3(1, 1, 1));
    return geo.applyMatrix4(tmpM);
  };
  // box with world uvs so brick scales nicely
  const worldUV = (geo, s = .25) => {
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (ay > .5) uv.setXY(i, x * s, z * s); else if (ax > .5) uv.setXY(i, z * s, y * s); else uv.setXY(i, x * s, y * s);
    }
    return geo;
  };
  // solid box: visual + collider
  const box = (x0, y0, z0, x1, y1, z1, mat, solid = true, uvs = .25) => {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    if (uvs) worldUV(g, uvs);
    if (mat) add(g, mat);
    if (solid) W.boxes.push({ min: new THREE.Vector3(x0, y0, z0), max: new THREE.Vector3(x1, y1, z1) });
  };
  const cyl = (x, z, r, y0, y1, mat, seg = 16, solid = true, rTop = r) => {
    const g = new THREE.CylinderGeometry(rTop, r, y1 - y0, seg); g.translate(x, (y0 + y1) / 2, z);
    if (mat) add(g, mat);
    if (solid) W.cyls.push({ x, z, r: Math.max(r, rTop), y0, y1 });
  };

  // ---------- ground ----------
  box(-90, -1, -110, 90, 0, 110, M.asphalt, true, .12);
  // the quad lawn, raised a hair
  box(-26, 0, -40, 26, .05, 42, M.grass, false, .08);
  // stone paths: border, center axis, diagonals
  box(-30, 0, -44, 30, .07, -40, M.path, false); box(-30, 0, 42, 30, .07, 46, M.path, false);
  box(-30, 0, -44, -26, .07, 46, M.path, false); box(26, 0, -44, 30, .07, 46, M.path, false);
  box(-2.5, 0, -40, 2.5, .08, 42, M.path, false);
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(3.2, .08, 62); g.rotateY(s * .62); g.translate(0, .04, 0); worldUV(g); add(g, M.path);
  }
  // 9th street (south) and the street in front of Jesse (north)
  for (let x = -60; x <= 60; x += 8) { box(x - 1.6, 0, -57.1, x + 1.6, .02, -56.9, M.white, false); }
  // crosswalks from the spawns onto the quad
  for (const z0 of [-66, 48]) for (let x = -5; x <= 5; x += 1.4) box(x - .45, 0, z0 - (z0 > 0 ? 0 : 0), x + .45, .025, z0 + (z0 > 0 ? 4 : 18), M.white, false, 0);
  // sidewalks
  box(-62, 0, -52, 62, .18, -48, M.path, true); box(-62, 0, -70, 62, .18, -66, M.path, true);

  // ---------- the Columns (control point) ----------
  // two rows of three, a stone plinth around them
  const colPos = [];
  for (const cx of [-6, 0, 6]) for (const cz of [-3.2, 3.2]) colPos.push([cx, cz]);
  const ionic = S.ionicCap(); ionic.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: ionic.attributes.position.count * 2 }, (_, i) => i % 2 ? ionic.attributes.position.getY(i >> 1) * .4 : ionic.attributes.position.getX(i >> 1) * .4), 2));
  box(-11, 0, -6.5, 11, .35, 6.5, M.stone, true);
  for (const [cx, cz] of colPos) {
    box(cx - 1.1, .35, cz - 1.1, cx + 1.1, .95, cz + 1.1, M.column, true, .5);
    cyl(cx, cz, .78, .95, 10.6, null, 16, true, .68);
    const sh = S.flutedColumn(.78, .66, 9.2); sh.translate(cx, 1.2, cz); add(sh, M.column);
    const foot = new THREE.TorusGeometry(.80, .13, 10, 32); foot.rotateX(Math.PI / 2); foot.translate(cx, 1.08, cz); add(foot, M.column);
    const cap = ionic.clone(); cap.translate(cx, 10.42, cz); add(cap, M.column);
    box(cx - 1.02, 10.6, cz - 1.02, cx + 1.02, 11.0, cz + 1.02, null, true);
  }
  W.colPos = colPos;

  // ---------- Jesse Hall (north) ----------
  const JZ = 52; // front face
  box(-30, 0, JZ, 30, 15, JZ + 22, M.brick, true);
  box(-31, 15, JZ - 1, 31, 16, JZ + 23, M.trim, true);
  // portico: steps up to a balcony (high ground) at y=4
  for (let i = 0; i < 8; i++) box(-14, 0, JZ - 12 + i * .9, 14, .5 * (i + 1), JZ - 11.1 + i * .9, M.stone, true);
  box(-14, 0, JZ - 4.8, 14, 4, JZ, M.stone, true); // balcony deck top at 4
  // balustrade (low wall) on the balcony edge but with a gap at the stairs
  box(-14, 4, JZ - 4.8, -6, 5, JZ - 4.4, M.white, true); box(6, 4, JZ - 4.8, 14, 5, JZ - 4.4, M.white, true);
  // portico columns and pediment
  for (let x = -12; x <= 12; x += 4.8) { cyl(x, JZ - 2.6, .55, 4, 13.5, null, 12); const c = S.flutedColumn(.55, .46, 9.1, 16); c.translate(x, 4.3, JZ - 2.6); add(c, M.white); box(x - .75, 4, JZ - 3.35, x + .75, 4.3, JZ - 1.85, M.white, false); box(x - .7, 13.2, JZ - 3.3, x + .7, 13.5, JZ - 1.9, M.white, false); }
  const ped = S.prism(31, 5, 4.4); ped.translate(0, 14.4, JZ - 2.6); add(ped, M.trim);
  const ped2 = S.prism(24, 3.5, .3); ped2.translate(0, 14.95, JZ - 4.75); add(ped2, M.white);
  for (const s of [-1, 1]) { const rk = new THREE.BoxGeometry(16.6, .45, 5); rk.rotateZ(-s * Math.atan2(5, 15.5)); rk.translate(s * 7.9, 17.1, JZ - 2.7); add(rk, M.white); }
  box(-15, 13.5, JZ - 4.6, 15, 14.4, JZ - .6, M.white, true);
  // the dome
  cyl(0, JZ + 11, 7.5, 16, 21, M.white, 24);
  const dome = new THREE.SphereGeometry(7.2, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2); dome.scale(1, 1.25, 1); dome.translate(0, 21, JZ + 11); add(dome, M.dome);
  cyl(0, JZ + 11, .9, 30, 33, M.white, 12); const spire = new THREE.ConeGeometry(.6, 3, 10); spire.translate(0, 34.5, JZ + 11); add(spire, M.gold);
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; const g = new THREE.CylinderGeometry(.28, .28, 4.4, 10); g.translate(Math.sin(a) * 7.75, 18.6, JZ + 11 + Math.cos(a) * 7.75); add(g, M.white); const w = new THREE.BoxGeometry(1.2, 2.8, .2); w.rotateY(a + .196); w.translate(Math.sin(a + .196) * 7.5, 18.6, JZ + 11 + Math.cos(a + .196) * 7.5); add(w, M.glass); const rb = new THREE.TorusGeometry(7.25, .10, 6, 24, Math.PI / 2); rb.scale(1, 1.25, 1); rb.rotateY(a); rb.translate(0, 21, JZ + 11); add(rb, M.dome); }
  const lip = new THREE.CylinderGeometry(8.2, 8.0, .5, 48); lip.translate(0, 21, JZ + 11); add(lip, M.white);
  // one window: glass set back in a frame with muntins and a stone sill. n = outward normal axis ('x'|'z'), s = its sign
  const win = (n, s, at, u, y, w, h, gm = M.glass) => {
    const b = (u0, y0, u1, y1, d0, d1, m) => { const a = at + s * d0, c = at + s * d1; n === 'z' ? box(u0, y0, Math.min(a, c), u1, y1, Math.max(a, c), m, false, 0) : box(Math.min(a, c), y0, u0, Math.max(a, c), y1, u1, m, false, 0); };
    b(u - w / 2, y, u + w / 2, y + h, 0, .04, gm); b(u - w / 2 - .14, y, u - w / 2, y + h + .14, 0, .14, M.frame); b(u + w / 2, y, u + w / 2 + .14, y + h + .14, 0, .14, M.frame); b(u - w / 2, y + h, u + w / 2, y + h + .14, 0, .14, M.frame);
    b(u - .035, y, u + .035, y + h, 0, .09, M.frame); for (const k of [1 / 3, 2 / 3]) b(u - w / 2, y + h * k - .03, u + w / 2, y + h * k + .03, 0, .08, M.frame); b(u - w / 2 - .25, y - .18, u + w / 2 + .25, y, 0, .26, M.trim); b(u - w / 2 - .2, y + h + .14, u + w / 2 + .2, y + h + .42, 0, .10, M.trim);
  };
  // windows on Jesse
  for (let x = -26; x <= 26; x += 4) if (Math.abs(x) > 15) for (const y of [3, 9]) win('z', -1, JZ, x, y, 2, 3.4);
  for (let x = -10; x <= 10; x += 5) win('z', -1, JZ, x, x === 0 ? 4 : 6, x === 0 ? 2.4 : 1.8, x === 0 ? 4.6 : 3);
  for (const y of [1.2]) box(-30.15, y - 1.2, JZ - .15, 30.15, y, JZ, M.stone, false)
  // black spawn room: inside Jesse with doors under the balcony
  W.spawns.black = { pos: new THREE.Vector3(0, 0, JZ + 9), yaw: Math.PI, door: new THREE.Vector3(0, 0, JZ - 14) };
  // carve: Jesse is solid, so the spawn sits behind it on a back patio reached by two side passages
  W.spawns.black.pos.set(0, 0, 82);
  box(-30, 0, 82, -22, 6, 92, M.brick, true); box(22, 0, 82, 30, 6, 92, M.brick, true);
  box(-30, 0, 92, 30, 8, 95, M.brick, true);

  // ---------- 9th Street storefronts (south) ----------
  const SZ = -70; // back of the street
  const shops = [
    { x0: -46, x1: -28, h: 11, name: "SHAKESPEARE'S", bg: '#1b4d2c', fg: '#f5e9c8', awning: '#1b4d2c' },
    { x0: -26, x1: -10, h: 9, name: "BOOCHES", bg: '#262222', fg: '#f2d14b', awning: '#7c2620' },
    { x0: 10, x1: 26, h: 9.5, name: 'THE BLUE NOTE', bg: '#163a78', fg: '#ffffff', awning: '#163a78' },
    { x0: 28, x1: 46, h: 12, name: "HARPO'S", bg: '#111111', fg: '#ffb627', awning: '#9c1f1f' },
  ];
  for (const s of shops) {
    box(s.x0, 0, SZ - 14, s.x1, s.h, SZ, M.brick, true);
    box(s.x0 - .3, s.h, SZ - 14.3, s.x1 + .3, s.h + .6, SZ + .3, M.trim, true);
    // shop windows (warm)
    box(s.x0 + 1.5, .6, SZ - .05, s.x1 - 1.5, 3.4, SZ + .08, M.glassWarm, false, 0);
    for (let x = s.x0 + 2.6; x < s.x1 - 1.4; x += 3.5) win('z', 1, SZ, x, 6.2, 1.7, 2.2);
    box(s.x0 + 1.3, .35, SZ, s.x1 - 1.3, .6, SZ + .2, M.frame, false, 0); for (let x = s.x0 + 1.5; x < s.x1 - 1; x += (s.x1 - s.x0 - 3) / 5) box(x - .07, .6, SZ, x + .07, 3.4, SZ + .16, M.frame, false, 0);
    // sign
    const sm = new THREE.MeshStandardMaterial({ map: signTex(s.name, s.bg, s.fg), emissive: '#ffffff', emissiveMap: signTex(s.name, s.bg, s.fg), emissiveIntensity: .35 });
    const sg = new THREE.PlaneGeometry(s.x1 - s.x0 - 3, 2.2); sg.translate((s.x0 + s.x1) / 2, 4.75, SZ + .32); box(s.x0 + 1.4, 3.6, SZ, s.x1 - 1.4, 5.95, SZ + .3, M.black, false, 0); add(sg, sm);
    // awning
    const am = new THREE.MeshStandardMaterial({ color: s.awning, roughness: .9 });
    const ag = new THREE.BoxGeometry(s.x1 - s.x0 - 1, .2, 2.4); ag.rotateX(-.35); ag.translate((s.x0 + s.x1) / 2, 3.9, SZ + 1.1); add(ag, am);
  }
  // Harpo's rooftop bar: stairs up the side and a deck = Gold high ground
  // (the penguin bounce pad at the foot launches you up here; see main.js)
  box(28, 12, -84, 46, 12.06, -70, M.wood, false);
  W.penguin = new THREE.Vector3(48.5, 0, -60); W.penguinTo = new THREE.Vector3(37, 12, -78);
  box(28, 12.6, -70.3, 46, 13.6, -70, M.wood, true); // fence
  // gold spawn: the middle of the street gap (between Booches and Blue Note) leads back to a lot
  W.spawns.gold = { pos: new THREE.Vector3(0, 0, -80), yaw: 0 };
  box(-10, 0, -96, 10, 7, -93, M.brick, true);
  box(-10, 0, -96, -9, 7, -70, M.brick, true); box(9, 0, -96, 10, 7, -70, M.brick, true);
  // spawn gates (team colored arches)
  for (const [z, mat, txt, bg, fg] of [[-71, M.goldTeam, '9TH STREET', '#f1b82d', '#1b1b1f'], [74.5, M.black, 'JESSE HALL', '#202124', '#ffffff']]) {
    box(-8.5, 7, z - .5, 8.5, 8, z + .5, mat, true);
    for (const s of [-1, 1]) box(s * 9 - .4, 0, z - .5, s * 9 + .4, 8, z + .5, mat, true);
    const t = signTex(txt, bg, fg, 'bold 72px Arial'); const sm = new THREE.MeshBasicMaterial({ map: t });
    for (const side of [-1, 1]) { const g = new THREE.PlaneGeometry(10, 1.6); if (side > 0) g.rotateY(Math.PI); g.translate(0, 6.2, z + side * .55 * (z < 0 ? 1 : -1)); add(g, sm); }
    box(-5, 5.4, z - .3, 5, 7, z + .3, null, false);
  }
  // fill between shops at the street edge
  box(-62, 0, SZ - 14, -46, 8, SZ, M.brick, true); box(46, 0, SZ - 14, 46.5, 8, SZ, M.brick, true);
  box(-62, 0, -100, -46, 8, -84, M.brick, true); box(50, 0, -100, 62, 8, -60, M.brick, true);

  // ---------- flanking halls (east & west) with arcades ----------
  for (const s of [-1, 1]) {
    const xi = s * 34, xo = s * 52; // inner face, outer face
    const [a, b] = s < 0 ? [xo, xi] : [xi, xo];
    // two buildings per side with a gap (an alley) in the middle at z -6..6
    box(a, 0, -40, b, 14, -6, M.brick, true);
    box(a, 0, 6, b, 14, 40, M.brick, true);
    box(a - .4, 14, -40.4, b + .4, 15, -5.6, M.trim, true); box(a - .4, 14, 5.6, b + .4, 15, 40.4, M.trim, true);
    // gabled roofs
    for (const [z0, z1] of [[-40, -6], [6, 40]]) {
      const rg = S.prism(19.6, 5.4, z1 - z0 + 1.6); worldUV(rg, .18); rg.translate((a + b) / 2, 15, (z0 + z1) / 2); add(rg, M.roof);
      for (const zz of [z0 - .75, z1 + .75]) { const gb = S.prism(18.4, 5, .3); worldUV(gb); gb.translate((a + b) / 2, 15, zz + (zz < z0 ? -.1 : .1)); add(gb, M.brick); }
      box((a + b) / 2 - 1, 17, (z0 + z1) / 2 - 8, (a + b) / 2 + 1, 23, (z0 + z1) / 2 - 6, M.brick, false); // chimney
    }
    // windows
    for (let z = -37; z <= 37; z += 4) if (Math.abs(z) > 7) for (const y of [4.5, 9.5]) win('x', -s, xi, z, y, 1.9, 3);
    // arcade walkway in front: raised deck at y=3 along the inner face with stairs at the ends
    const d0 = s < 0 ? xi : xi - 5 * s, d1 = s < 0 ? xi + 5 : xi; // deck x range
    const dx0 = Math.min(d0, d1), dx1 = Math.max(d0, d1);
    box(dx0, 0, -34, dx1, 3, -10, M.stone, true);
    box(dx0, 0, 10, dx1, 3, 34, M.stone, true);
    // railing (half cover) on the deck edge, gaps every 8m
    const ex = s < 0 ? dx1 - .4 : dx0, ex1 = ex + .4;
    for (const [z0, z1] of [[-34, -26], [-22, -14], [14, 22], [26, 34]]) box(ex, 3, z0, ex1, 4.1, z1, M.white, true);
    // stairs at the deck ends (towards the middle alley and the ends)
    for (const [zs, dir] of [[-10, 1], [10, -1], [-34, -1], [34, 1]]) {
      for (let i = 0; i < 6; i++) box(dx0, 0, zs + dir * i * .8 - (dir > 0 ? 0 : .8), dx1, 3 - i * .5, zs + dir * i * .8 + (dir > 0 ? .8 : 0), M.stone, true);
    }
    // arcade columns along the deck
    for (let z = -32; z <= 32; z += 6) if (Math.abs(z) > 9) cyl(s < 0 ? dx1 - .6 : dx0 + .6, z, .35, 3, 9, M.white, 10);
    box(dx0, 9, -34, dx1, 9.6, -10, M.white, true); box(dx0, 9, 10, dx1, 9.6, 34, M.white, true);
    // alley through the middle to the back flank route
    // back flank street: x 52..60, closed by a tall wall at 62
    box(s < 0 ? -64 : 62, 0, -70, s < 0 ? -62 : 64, 10, 74, M.brick, true);
    // dumpsters and crates in the alley/flank
    box(s * 56 - 1.2, 0, -20, s * 56 + 1.2, 1.6, -16, M.metal, true);
    box(s * 57 - 1, 0, 18, s * 57 + 1, 2, 20.5, M.wood, true);
    box(s * 43 - 1, 0, -2.2, s * 43 + 1, 1.3, -.2, M.wood, true);
    // back corners linking flank to spawns
    box(a, 0, 40, b, 8, 46, M.brick, true);
  }

  // ---------- mid cover ----------
  // Speakers Circle (south of the Columns): round raised platform with a low ring wall
  cyl(0, -24, 6, 0, .5, M.stone, 32);
  for (let i = 0; i < 12; i++) {
    if (i % 3 === 0) continue;
    const a = i / 12 * Math.PI * 2, x = Math.sin(a) * 5.7, z = -24 + Math.cos(a) * 5.7;
    const g = new THREE.BoxGeometry(2.6, 1.2, .5); g.rotateY(a); g.translate(x, 1.1, z); add(g, M.white);
    W.boxes.push({ min: new THREE.Vector3(x - 1, .5, z - 1), max: new THREE.Vector3(x + 1, 1.7, z + 1) });
  }
  // the bronze tiger on a pedestal (north)
  box(-2, 0, 23, 2, 2.4, 27, M.stone, true);
  W.tigerAt = new THREE.Vector3(0, 2.4, 25);
  const hedges = []; W.hedges = hedges;
  // planters and benches mirrored
  for (const s of [-1, 1]) for (const z of [-14, 14]) {
    box(s * 15 - 2.5, 0, z - 1, s * 15 + 2.5, 1.1, z + 1, M.stone, true);
    const hedge = new THREE.BoxGeometry(4.6, .9, 1.6); hedge.translate(s * 15, 1.5, z); add(hedge, M.leaf); hedges.push([s * 15, z]);
  }
  for (const s of [-1, 1]) for (const z of [-32, 32]) {
    box(s * 9 - 1.4, 0, z - .3, s * 9 + 1.4, .55, z + .3, M.wood, true);
    box(s * 9 - 1.4, .55, z + .2, s * 9 + 1.4, 1.1, z + .35, M.wood, true);
  }
  // big low walls near spawns to break sightlines
  for (const z of [-44, 46]) for (const s of [-1, 1]) box(s * 6, 0, z - .6, s * 16, 1.4, z + .6, M.stone, true);
  // the "couch on the lawn" — comedy and cover
  const sofa = S.couch();
  for (const [x, z, ry] of [[-18, -4, .4], [18, 5, -2.7]]) {
    const g = sofa.clone(); g.rotateY(ry); g.translate(x, .05, z); add(g, M.couch);
    W.boxes.push({ min: new THREE.Vector3(x - 1.5, 0, z - 1.5), max: new THREE.Vector3(x + 1.5, 1.3, z + 1.5) });
  }

  // ---------- trees ----------
  const spots = []; W.wind = { value: 0 };
  for (const s of [-1, 1]) for (const z of [-36, -24, 34, 22, 10, -10]) { const x = s * rnd(20, 23); spots.push([x, z, rnd(.95, 1.2)]); W.cyls.push({ x, z, r: .5, y0: 0, y1: 6 }); }
  S.trees(scene, spots, hedges, M.bark, W.wind);
  const onPath = (x, z) => Math.abs(x) < 2.7 || Math.abs(x) < 11.2 && Math.abs(z) < 6.7 || [-1, 1].some(s => Math.abs(x * Math.cos(.62) - s * z * Math.sin(.62)) < 1.75 && Math.hypot(x, z) < 31.5) || Math.hypot(x, z + 24) < 6.2 || Math.abs(x) < 2.1 && Math.abs(z - 25) < 2.1;
  W.lawn = S.lawn(scene, (x, z) => !onPath(x, z), 52000, W.wind);
  // lamp posts (get light bulbs later as emissive)
  W.lamps = [];
  for (const s of [-1, 1]) for (const z of [-38, -20, 20, 38]) {
    cyl(s * 27.5, z, .12, 0, 5, M.metal, 6, true);
    W.lamps.push(new THREE.Vector3(s * 27.5, 5.3, z));
  }
  // traffic cones on 9th street
  for (let i = 0; i < 7; i++) { const c = new THREE.ConeGeometry(.3, .8, 10); c.translate(rnd(-40, 40), .4, rnd(-64, -54)); add(c, M.cone); }

  // ---------- outer bounds (invisible walls so no one falls off the world) ----------
  W.boxes.push({ min: new THREE.Vector3(-90, -5, -110), max: new THREE.Vector3(-62, 60, 110) });
  W.boxes.push({ min: new THREE.Vector3(62, -5, -110), max: new THREE.Vector3(90, 60, 110) });
  W.boxes.push({ min: new THREE.Vector3(-90, -5, -110), max: new THREE.Vector3(90, 60, -100) });
  W.boxes.push({ min: new THREE.Vector3(-90, -5, 95), max: new THREE.Vector3(90, 60, 110) });
  W.boxes.push({ min: new THREE.Vector3(-90, 60, -110), max: new THREE.Vector3(90, 61, 110) });

  // ---------- merge and add ----------
  for (const [mat, geos] of buckets) {
    // normalise attributes so merge works (all have position/normal/uv)
    const ok = geos.map(g => { const ng = g.index ? g.toNonIndexed() : g; if (!ng.attributes.uv) ng.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(ng.attributes.position.count * 2), 2)); return ng; });
    for (const g of ok) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const merged = mergeGeometries(ok, false);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.matrixAutoUpdate = false; mesh.castShadow = mat !== M.grass && mat !== M.asphalt && mat !== M.path;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  const tiger = new THREE.Mesh(S.tiger(), M.tiger); tiger.position.copy(W.tigerAt); tiger.rotation.y = -Math.PI / 2 + .25; tiger.scale.setScalar(.92); tiger.castShadow = tiger.receiveShadow = true; scene.add(tiger);

  // lamp bulbs
  const bulbM = new THREE.MeshBasicMaterial({ color: '#ffe2a8' });
  const bulbG = new THREE.SphereGeometry(.28, 10, 8);
  const bulbs = new THREE.InstancedMesh(bulbG, bulbM, W.lamps.length);
  W.lamps.forEach((p, i) => bulbs.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)));
  scene.add(bulbs);

  // control point ring (drawn by main, which recolors it)
  // nav nodes for bots: a hand-placed graph of walkable points
  const N = (x, z, y = 0) => new THREE.Vector3(x, y, z);
  W.navNodes = [
    // gold spawn and street
    N(0, -82), N(0, -66), N(-20, -60), N(20, -60), N(-40, -58), N(40, -58), N(56, -58),
    // south quad
    N(-14, -46), N(14, -46), N(0, -36), N(-20, -34), N(20, -34), N(-8, -24), N(8, -24),
    // mid
    N(-15, -8), N(15, -8), N(-15, 8), N(15, 8), N(-9, 0), N(9, 0), N(0, -9), N(0, 9),
    // north quad
    N(-8, 22), N(8, 22), N(-20, 34), N(20, 34), N(0, 36), N(-14, 46), N(14, 46),
    // jesse steps and street
    N(0, 40), N(-25, 48), N(25, 48), N(-34, 50), N(34, 50),
    // black spawn route around Jesse
    N(-36, 60), N(36, 60), N(-36, 74), N(36, 74), N(-18, 82), N(18, 82), N(0, 82),
    // flanks (back alleys)
    N(-57, -56), N(-57, -30), N(-57, 0), N(-57, 30), N(-57, 48), N(57, -30), N(57, 0), N(57, 30), N(57, 48),
    // middle alleys
    N(-43, 0), N(43, 0), N(-31, 0), N(31, 0),
  ];
  return W;
}
