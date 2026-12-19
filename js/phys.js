// Collision and ray queries against the world's boxes and cylinders.
import * as THREE from 'three';

let W = null;
export function setWorld(w) { W = w; }

const v = new THREE.Vector3();

// Move a vertical capsule (feet at p, radius r, height h) by delta, sliding along walls.
// Returns { onGround, hitWall, ceil }.
export function moveBody(p, vel, dt, r, h, out = {}) {
  out.onGround = false; out.hitWall = false; out.ceil = false;
  const steps = Math.max(1, Math.ceil(vel.length() * dt / (r * .8)));
  const sdt = dt / steps;
  for (let s = 0; s < steps; s++) {
    // horizontal
    p.x += vel.x * sdt; p.z += vel.z * sdt;
    for (let it = 0; it < 2; it++) {
      for (const b of W.boxes) {
        if (p.y + h <= b.min.y || p.y >= b.max.y) continue;
        // step up small ledges (stairs)
        const cx = Math.max(b.min.x, Math.min(p.x, b.max.x)), cz = Math.max(b.min.z, Math.min(p.z, b.max.z));
        const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (b.max.y - p.y <= .55 && vel.y <= 1) { p.y = b.max.y; continue; }
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2), push = r - d;
          p.x += dx / d * push; p.z += dz / d * push;
          const nx = dx / d, nz = dz / d, vn = vel.x * nx + vel.z * nz;
          if (vn < 0) { vel.x -= vn * nx; vel.z -= vn * nz; }
        } else {
          // centre inside the box: push out along the smallest axis
          const ox = Math.min(p.x - b.min.x, b.max.x - p.x), oz = Math.min(p.z - b.min.z, b.max.z - p.z);
          if (ox < oz) { p.x = (p.x - b.min.x < b.max.x - p.x) ? b.min.x - r : b.max.x + r; vel.x = 0; }
          else { p.z = (p.z - b.min.z < b.max.z - p.z) ? b.min.z - r : b.max.z + r; vel.z = 0; }
        }
        out.hitWall = true;
      }
      for (const c of W.cyls) {
        if (p.y + h <= c.y0 || p.y >= c.y1) continue;
        const dx = p.x - c.x, dz = p.z - c.z, d2 = dx * dx + dz * dz, R = r + c.r;
        if (d2 >= R * R) continue;
        if (c.y1 - p.y <= .55 && vel.y <= 1) { p.y = c.y1; continue; }
        const d = Math.sqrt(d2) || 1e-4, push = R - d, nx = dx / d, nz = dz / d;
        p.x += nx * push; p.z += nz * push;
        const vn = vel.x * nx + vel.z * nz; if (vn < 0) { vel.x -= vn * nx; vel.z -= vn * nz; }
        out.hitWall = true;
      }
    }
    // vertical
    p.y += vel.y * sdt;
    const top = groundAt(p.x, p.z, p.y + .56, r * .7);
    if (p.y <= top && vel.y <= 0) { p.y = top; vel.y = 0; out.onGround = true; }
    // ceilings
    for (const b of W.boxes) {
      if (vel.y <= 0) break;
      if (p.x + r * .6 < b.min.x || p.x - r * .6 > b.max.x || p.z + r * .6 < b.min.z || p.z - r * .6 > b.max.z) continue;
      if (p.y + h > b.min.y && p.y < b.min.y) { p.y = b.min.y - h; vel.y = 0; out.ceil = true; }
    }
  }
  // stay on ground if close (walking down stairs)
  if (!out.onGround && vel.y <= 0) {
    const top = groundAt(p.x, p.z, p.y + .05, r * .7);
    if (p.y - top < .06) { p.y = top; out.onGround = true; }
  }
  return out;
}

// Highest walkable surface under (x,z) that is not above maxY.
export function groundAt(x, z, maxY, r = .3) {
  let g = 0;
  for (const b of W.boxes) {
    if (b.max.y > maxY || b.max.y <= g) continue;
    if (x + r < b.min.x || x - r > b.max.x || z + r < b.min.z || z - r > b.max.z) continue;
    g = b.max.y;
  }
  for (const c of W.cyls) {
    if (c.y1 > maxY || c.y1 <= g) continue;
    const dx = x - c.x, dz = z - c.z; if (dx * dx + dz * dz > (c.r + r) * (c.r + r)) continue;
    g = c.y1;
  }
  return g;
}

// Ray against the static world. Returns distance (or max).
export function rayWorld(o, d, max) {
  let best = max;
  for (const b of W.boxes) {
    const t = rayBox(o, d, b.min, b.max); if (t >= 0 && t < best) best = t;
  }
  for (const c of W.cyls) {
    const t = rayCyl(o, d, c); if (t >= 0 && t < best) best = t;
  }
  return best;
}
export function rayBox(o, d, mn, mx) {
  let t0 = -Infinity, t1 = Infinity;
  for (const k of ['x', 'y', 'z']) {
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < mn[k] || o[k] > mx[k]) return -1; continue; }
    let a = (mn[k] - o[k]) / d[k], b = (mx[k] - o[k]) / d[k];
    if (a > b) [a, b] = [b, a];
    if (a > t0) t0 = a; if (b < t1) t1 = b;
    if (t0 > t1) return -1;
  }
  if (t1 < 0) return -1;
  return t0 >= 0 ? t0 : -1; // starting inside counts as no hit
}
function rayCyl(o, d, c) {
  const ox = o.x - c.x, oz = o.z - c.z, a = d.x * d.x + d.z * d.z;
  if (a < 1e-9) return -1;
  const b = 2 * (ox * d.x + oz * d.z), cc = ox * ox + oz * oz - c.r * c.r, disc = b * b - 4 * a * cc;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0) return -1;
  const y = o.y + d.y * t; if (y < c.y0 || y > c.y1) return -1;
  return t;
}
// Ray vs a vertical capsule segment (feet at p, height h, radius r). Returns t or -1.
export function rayCapsule(o, d, p, h, r) {
  // sample-free closest approach between ray and segment
  const ax = p.x, ay = p.y + r, az = p.z, by = p.y + h - r;
  // treat as infinite cylinder + clamp
  const ox = o.x - ax, oz = o.z - az, a = d.x * d.x + d.z * d.z;
  let t = -1;
  if (a > 1e-9) {
    const b = 2 * (ox * d.x + oz * d.z), c = ox * ox + oz * oz - r * r, disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const tt = (-b - Math.sqrt(disc)) / (2 * a), y = o.y + d.y * tt;
      if (tt >= 0 && y >= ay && y <= by) t = tt;
    }
  }
  for (const cy of [ay, by]) {
    const tt = raySphere(o, d, v.set(ax, cy, az), r);
    if (tt >= 0 && (t < 0 || tt < t)) t = tt;
  }
  return t;
}
export function raySphere(o, d, c, r) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z, cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc; if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc); return t >= 0 ? t : (cc < 0 ? 0 : -1);
}
// Point inside any solid?
export function pointSolid(q) {
  for (const b of W.boxes) if (q.x > b.min.x && q.x < b.max.x && q.y > b.min.y && q.y < b.max.y && q.z > b.min.z && q.z < b.max.z) return true;
  for (const c of W.cyls) { const dx = q.x - c.x, dz = q.z - c.z; if (q.y > c.y0 && q.y < c.y1 && dx * dx + dz * dz < c.r * c.r) return true; }
  return false;
}
export function lineOfSight(a, b) {
  const d = v.subVectors(b, a); const len = d.length(); if (len < 1e-4) return true;
  const dir = d.clone().divideScalar(len);
  return rayWorld(a, dir, len) >= len - .05;
}
