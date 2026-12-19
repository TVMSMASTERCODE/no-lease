// Tiny sculpting kit: signed distance shapes plus a surface-nets mesher that turns them into smooth meshes.
import * as THREE from 'three';

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const mix = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// smooth union, smooth subtraction (cut b out of a), smooth intersection
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
export const scut = (a, b, k) => smax(a, -b, k);
export const sph = (x, y, z, cx, cy, cz, r) => Math.hypot(x - cx, y - cy, z - cz) - r;
export const ell = (x, y, z, cx, cy, cz, rx, ry, rz) => {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k0 = Math.hypot(a, b, c), k1 = Math.hypot(a / rx, b / ry, c / rz);
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1;
};
// capsule from A to B with a different radius at each end
export const cone = (x, y, z, ax, ay, az, bx, by, bz, r1, r2) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, px = x - ax, py = y - ay, pz = z - az;
  const t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (r1 + (r2 - r1) * t);
};
// how far along A->B a point is (0..1, unclamped)
export const along = (x, y, z, ax, ay, az, bx, by, bz) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  return ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz);
};
export const rbox = (x, y, z, cx, cy, cz, hx, hy, hz, r) => {
  const a = Math.abs(x - cx) - hx + r, b = Math.abs(y - cy) - hy + r, c = Math.abs(z - cz) - hz + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};

// value noise and a "crumpled cloth" ridge pattern built from it
const h3 = (i, j, k) => { let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1274126177) | 0; n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967295; };
export const noise = (x, y, z) => {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); x -= i; y -= j; z -= k; x = x * x * (3 - 2 * x); y = y * y * (3 - 2 * y); z = z * z * (3 - 2 * z);
  return mix(mix(mix(h3(i, j, k), h3(i + 1, j, k), x), mix(h3(i, j + 1, k), h3(i + 1, j + 1, k), x), y), mix(mix(h3(i, j, k + 1), h3(i + 1, j, k + 1), x), mix(h3(i, j + 1, k + 1), h3(i + 1, j + 1, k + 1), x), y), z);
};
export const creases = (x, y, z) => {
  const w = noise(x * 5, y * 5, z * 5) * 2.4, v = noise(x * 4 + 7, y * 4, z * 4 + 3) * 2.0;
  const a = 1 - Math.abs(noise(x * 7 + w, y * 15 + v, z * 7 + w) * 2 - 1), b = 1 - Math.abs(noise(x * 13 + v, y * 27 + w, z * 13) * 2 - 1);
  return (a * a * .72 + b * b * .28) * (.35 + .65 * v * .5);
};

// Mesh the zero surface of f inside [min,max] with cells of size h. Normals come from the field itself.
export function sculpt(f, min, max, h, colorFn = null) {
  const nx = Math.ceil((max[0] - min[0]) / h) + 1, ny = Math.ceil((max[1] - min[1]) / h) + 1, nz = Math.ceil((max[2] - min[2]) / h) + 1;
  const V = new Float32Array(nx * ny * nz), id = (i, j, k) => i + nx * (j + ny * k);
  // Probe the middle of each block first and skip blocks that cannot contain the surface.
  const B = 6, reach = h * B * .866 * 2.1 + h;
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) {
    const m = f(min[0] + (i0 + B / 2) * h, min[1] + (j0 + B / 2) * h, min[2] + (k0 + B / 2) * h), far = Math.abs(m) > reach;
    for (let k = k0; k < Math.min(nz, k0 + B); k++) for (let j = j0; j < Math.min(ny, j0 + B); j++) for (let i = i0; i < Math.min(nx, i0 + B); i++)
      V[id(i, j, k)] = far ? m : f(min[0] + i * h, min[1] + j * h, min[2] + k * h);
  }
  const vid = new Int32Array(nx * ny * nz).fill(-1), pos = [], idx = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const c = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const b = id(i, j, k); let m = 0;
    for (let q = 0; q < 8; q++) { const v = V[b + (q & 1) + (q >> 1 & 1) * nx + (q >> 2) * nx * ny]; c[q] = v; if (v < 0) m++; }
    if (m === 0 || m === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [p, q] of E) {
      const a = c[p], d = c[q]; if ((a < 0) === (d < 0)) continue;
      const t = a / (a - d); n++;
      sx += (p & 1) + ((q & 1) - (p & 1)) * t; sy += (p >> 1 & 1) + ((q >> 1 & 1) - (p >> 1 & 1)) * t; sz += (p >> 2) + ((q >> 2) - (p >> 2)) * t;
    }
    vid[b] = pos.length / 3; pos.push(min[0] + (i + sx / n) * h, min[1] + (j + sy / n) * h, min[2] + (k + sz / n) * h);
  }
  const quad = (a, b, c2, d, flip) => { if (a < 0 || b < 0 || c2 < 0 || d < 0) return; if (flip) idx.push(a, c2, b, a, d, c2); else idx.push(a, b, c2, a, c2, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const b = id(i, j, k), s = V[b] < 0;
    if (s !== (V[b + 1] < 0)) quad(vid[b - nx - nx * ny], vid[b - nx * ny], vid[b], vid[b - nx], !s);
    if (s !== (V[b + nx] < 0)) quad(vid[b - 1 - nx * ny], vid[b - 1], vid[b], vid[b - nx * ny], !s);
    if (s !== (V[b + nx * ny] < 0)) quad(vid[b - 1 - nx], vid[b - nx], vid[b], vid[b - 1], !s);
  }
  const nrm = new Float32Array(pos.length), col = new Float32Array(pos.length).fill(1), e = h * .4;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1;
    nrm[i] = gx / l; nrm[i + 1] = gy / l; nrm[i + 2] = gz / l;
    if (colorFn) { const q = colorFn(x, y, z); col[i] = q[0]; col[i + 1] = q[1]; col[i + 2] = q[2]; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// Hair strands, dreads, grass: many tapered curved tubes in one mesh.
export class Strands {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  // start point, direction, length, root radius, tip radius, bend vector (added along the way), shade
  add(p0, d, len, r0, r1, bend, shade = 1, segs = 4, sides = 5, curl = 0, push = null) {
    const base = this.p.length / 3, P = new THREE.Vector3(), T = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3();
    const ref = Math.abs(d.y) > .9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, r = s === segs ? r1 : mix(r0, r1, t * t);
      P.copy(p0).addScaledVector(d, len * t).addScaledVector(bend, len * t * t);
      T.copy(d).addScaledVector(bend, 2 * t).normalize();
      A.crossVectors(T, ref).normalize(); B.crossVectors(T, A);
      if (curl) P.addScaledVector(A, Math.sin(t * curl) * len * .22).addScaledVector(B, (Math.cos(t * curl) - 1) * len * .22);
      if (push) push(P, r);
      for (let q = 0; q < sides; q++) {
        const a = q / sides * Math.PI * 2, cx = Math.cos(a), cy = Math.sin(a);
        const nx = A.x * cx + B.x * cy, ny = A.y * cx + B.y * cy, nz = A.z * cx + B.z * cy;
        this.p.push(P.x + nx * r, P.y + ny * r, P.z + nz * r); this.n.push(nx, ny, nz);
        const k = shade * mix(.72, 1.15, t); this.c.push(k, k, k);
      }
      if (s) for (let q = 0; q < sides; q++) { const a = base + (s - 1) * sides + q, b = base + (s - 1) * sides + (q + 1) % sides; this.i.push(a, b, a + sides, b, b + sides, a + sides); }
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i); return g;
  }
}
