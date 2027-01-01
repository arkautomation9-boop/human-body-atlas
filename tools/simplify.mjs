// Quadric-error mesh simplification (after Garland & Heckbert; iterative-threshold variant).
export function weld(pos, idx) {
  const n = pos.length / 3, map = new Map(), remap = new Uint32Array(n), out = [];
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = pos[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  const q = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9) / 60000;
  for (let i = 0; i < n; i++) {
    const a = Math.round((pos[i * 3] - lo[0]) / q), b = Math.round((pos[i * 3 + 1] - lo[1]) / q), c = Math.round((pos[i * 3 + 2] - lo[2]) / q);
    const key = (a * 65536 + b) * 65536 + c; // below 2^48, exact in a double
    let j = map.get(key);
    if (j === undefined) { j = out.length / 3; map.set(key, j); out.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); }
    remap[i] = j;
  }
  const t = [];
  for (let i = 0; i < idx.length; i += 3) { const a = remap[idx[i]], b = remap[idx[i + 1]], c = remap[idx[i + 2]]; if (a !== b && b !== c && a !== c) t.push(a, b, c); }
  return { pos: Float64Array.from(out), idx: Uint32Array.from(t) };
}

export function simplify(pos, idx, target) {
  const nv = pos.length / 3; let nt = idx.length / 3;
  if (nt <= target) return { pos, idx };
  // normalise so that the mean edge is 0.01
  let sum = 0; for (let t = 0; t < nt; t++) { const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3; sum += Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]); }
  const scale = 0.01 / (sum / nt || 1), P = new Float64Array(pos.length), ox = pos[0], oy = pos[1], oz = pos[2];
  for (let i = 0; i < nv; i++) { P[i * 3] = (pos[i * 3] - ox) * scale; P[i * 3 + 1] = (pos[i * 3 + 1] - oy) * scale; P[i * 3 + 2] = (pos[i * 3 + 2] - oz) * scale; }
  let T = Uint32Array.from(idx), N = new Float64Array(nt * 3), E = new Float64Array(nt * 4), del = new Uint8Array(nt), dirty = new Uint8Array(nt);
  const Q = new Float64Array(nv * 10), border = new Uint8Array(nv), ts = new Uint32Array(nv), tc = new Uint32Array(nv);
  let R = new Uint32Array(nt * 3), RV = new Uint8Array(nt * 3), rlen = 0;
  const p = [0, 0, 0];
  const err = (q, x, y, z) => q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
  const q = new Float64Array(10);
  function edge(a, b) {
    for (let k = 0; k < 10; k++) q[k] = Q[a * 10 + k] + Q[b * 10 + k];
    const det = q[0] * (q[4] * q[7] - q[5] * q[5]) - q[1] * (q[1] * q[7] - q[5] * q[2]) + q[2] * (q[1] * q[5] - q[4] * q[2]);
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2], mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
    const bd = border[a] && border[b];
    if (Math.abs(det) > 1e-9 && !bd) {
      const x = -1 / det * (q[1] * (q[5] * q[8] - q[7] * q[6]) - q[2] * (q[4] * q[8] - q[5] * q[6]) + q[3] * (q[4] * q[7] - q[5] * q[5]));
      const y = 1 / det * (q[0] * (q[5] * q[8] - q[7] * q[6]) - q[2] * (q[1] * q[8] - q[2] * q[6]) + q[3] * (q[1] * q[7] - q[2] * q[5]));
      const z = -1 / det * (q[0] * (q[4] * q[8] - q[5] * q[6]) - q[1] * (q[1] * q[8] - q[2] * q[6]) + q[3] * (q[1] * q[5] - q[2] * q[4]));
      const L = Math.hypot(ax - bx, ay - by, az - bz);
      if (Math.hypot(x - mx, y - my, z - mz) < L * 1.5) { p[0] = x; p[1] = y; p[2] = z; return Math.abs(err(q, x, y, z)) + L * L * 1e-4; }
    }
    const e1 = err(q, ax, ay, az), e2 = err(q, bx, by, bz), e3 = err(q, mx, my, mz), e = Math.min(e1, e2, e3);
    if (e === e3) { p[0] = mx; p[1] = my; p[2] = mz; } else if (e === e1) { p[0] = ax; p[1] = ay; p[2] = az; } else { p[0] = bx; p[1] = by; p[2] = bz; }
    return Math.abs(e) + ((ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2) * 1e-4;
  }
  function normal(t) {
    const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z) || 1;
    N[t * 3] = x / l; N[t * 3 + 1] = y / l; N[t * 3 + 2] = z / l;
  }
  function terr(t) { const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2]; const x = E[t * 4] = edge(a, b), y = E[t * 4 + 1] = edge(b, c), z = E[t * 4 + 2] = edge(c, a); E[t * 4 + 3] = Math.min(x, y, z); }
  function refs() {
    tc.fill(0); for (let i = 0; i < nt * 3; i++) tc[T[i]]++;
    let s = 0; for (let i = 0; i < nv; i++) { ts[i] = s; s += tc[i]; tc[i] = 0; }
    if (R.length < s * 2 + 64) { R = new Uint32Array(s * 2 + 64); RV = new Uint8Array(s * 2 + 64); }
    for (let t = 0; t < nt; t++) for (let j = 0; j < 3; j++) { const v = T[t * 3 + j], k = ts[v] + tc[v]++; R[k] = t; RV[k] = j; } rlen = s;
  }
  function flipped(v0, v1, flags) {
    for (let k = 0; k < tc[v0]; k++) {
      const t = R[ts[v0] + k]; if (del[t]) { flags[k] = 0; continue; }
      const s = RV[ts[v0] + k], a = T[t * 3 + (s + 1) % 3], b = T[t * 3 + (s + 2) % 3];
      if (a === v1 || b === v1) { flags[k] = 1; continue; } flags[k] = 0;
      let x1 = P[a * 3] - p[0], y1 = P[a * 3 + 1] - p[1], z1 = P[a * 3 + 2] - p[2], x2 = P[b * 3] - p[0], y2 = P[b * 3 + 1] - p[1], z2 = P[b * 3 + 2] - p[2];
      const l1 = Math.hypot(x1, y1, z1) || 1e-12, l2 = Math.hypot(x2, y2, z2) || 1e-12; x1 /= l1; y1 /= l1; z1 /= l1; x2 /= l2; y2 /= l2; z2 /= l2;
      if (Math.abs(x1 * x2 + y1 * y2 + z1 * z2) > 0.999) return true;
      let nx = y1 * z2 - z1 * y2, ny = z1 * x2 - x1 * z2, nz = x1 * y2 - y1 * x2; const l = Math.hypot(nx, ny, nz) || 1;
      if ((nx * N[t * 3] + ny * N[t * 3 + 1] + nz * N[t * 3 + 2]) / l < 0.2) return true;
    }
    return false;
  }
  const grow = n => { if (R.length < n) { const a = new Uint32Array(n * 2); a.set(R); R = a; const b = new Uint8Array(n * 2); b.set(RV); RV = b; } };
  let deleted = 0; const start = nt; let f0 = new Uint8Array(4096), f1 = new Uint8Array(4096);
  const update = (v0, v, flags) => { for (let k = 0; k < tc[v]; k++) { const t = R[ts[v] + k]; if (del[t]) continue; if (flags[k]) { del[t] = 1; deleted++; continue; } T[t * 3 + RV[ts[v] + k]] = v0; dirty[t] = 1; terr(t); grow(rlen + 1); R[rlen] = t; RV[rlen] = RV[ts[v] + k]; rlen++; } };
  for (let it = 0; it < 120; it++) {
    if (start - deleted <= target) break;
    if (it % 5 === 0) {
      if (it > 0) { let d = 0; for (let t = 0; t < nt; t++) if (!del[t]) { if (d !== t) { T.copyWithin(d * 3, t * 3, t * 3 + 3); N.copyWithin(d * 3, t * 3, t * 3 + 3); E.copyWithin(d * 4, t * 4, t * 4 + 4); } d++; } nt = d; del.fill(0); }
      refs();
      if (it === 0) {
        const cnt = new Map();
        for (let v = 0; v < nv; v++) { cnt.clear(); for (let k = 0; k < tc[v]; k++) { const t = R[ts[v] + k]; for (let j = 0; j < 3; j++) { const u = T[t * 3 + j]; cnt.set(u, (cnt.get(u) || 0) + 1); } } for (const [u, c] of cnt) if (c === 1) { border[u] = 1; border[v] = 1; } }
        for (let t = 0; t < nt; t++) {
          normal(t); const a = N[t * 3], b = N[t * 3 + 1], c = N[t * 3 + 2], v = T[t * 3] * 3, d = -(a * P[v] + b * P[v + 1] + c * P[v + 2]);
          const m = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d];
          for (let j = 0; j < 3; j++) { const o = T[t * 3 + j] * 10; for (let k = 0; k < 10; k++) Q[o + k] += m[k]; }
        }
        for (let t = 0; t < nt; t++) terr(t);
      }
    }
    dirty.fill(0);
    const th = 1e-9 * Math.pow(it + 3, 5);
    for (let t = 0; t < nt; t++) {
      if (E[t * 4 + 3] > th || del[t] || dirty[t]) continue;
      for (let j = 0; j < 3; j++) if (E[t * 4 + j] < th) {
        const a = T[t * 3 + j], b = T[t * 3 + (j + 1) % 3]; if (border[a] !== border[b]) continue;
        edge(a, b);
        if (f0.length < tc[a]) f0 = new Uint8Array(tc[a] * 2); if (f1.length < tc[b]) f1 = new Uint8Array(tc[b] * 2);
        if (flipped(a, b, f0) || flipped(b, a, f1)) continue;
        P[a * 3] = p[0]; P[a * 3 + 1] = p[1]; P[a * 3 + 2] = p[2]; for (let k = 0; k < 10; k++) Q[a * 10 + k] += Q[b * 10 + k];
        const s = rlen; update(a, a, f0); update(a, b, f1); ts[a] = s; tc[a] = rlen - s; break;
      }
      if (start - deleted <= target) break;
    }
  }
  const out = []; for (let t = 0; t < nt; t++) if (!del[t]) out.push(T[t * 3], T[t * 3 + 1], T[t * 3 + 2]);
  const used = new Int32Array(nv).fill(-1), op = []; const oi = new Uint32Array(out.length);
  for (let i = 0; i < out.length; i++) { const v = out[i]; if (used[v] < 0) { used[v] = op.length / 3; op.push(P[v * 3] / scale + ox, P[v * 3 + 1] / scale + oy, P[v * 3 + 2] / scale + oz); } oi[i] = used[v]; }
  return { pos: Float64Array.from(op), idx: oi };
}
