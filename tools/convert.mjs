// Usage: node convert.mjs <system>   source-data/<system>.glb -> web/data/<system>.bin + build/<system>.json
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { gzipSync } from 'node:zlib';
import { weld, simplify } from './simplify.mjs';
const here = import.meta.dirname, root = path.join(here, '..'), sys = process.argv[2], require = createRequire(import.meta.url);
const buf = fs.readFileSync(path.join(root, 'source-data', sys + '.glb')), jl = buf.readUInt32LE(12), g = JSON.parse(buf.subarray(20, 20 + jl)), bin = buf.subarray(28 + jl);
const draco = await require('./draco_wasm_wrapper.cjs')({ wasmBinary: fs.readFileSync(path.join(here, 'draco_decoder.wasm')) });
const { MeshoptDecoder } = await import('./meshopt_decoder.mjs'); await MeshoptDecoder.ready;
const views = new Map();
function meshoptView(i) {
  if (views.has(i)) return views.get(i);
  const v = g.bufferViews[i], e = v.extensions?.EXT_meshopt_compression; let out;
  if (!e) { const o = v.byteOffset || 0; out = { data: new Uint8Array(bin.subarray(o, o + v.byteLength)), stride: v.byteStride }; }
  else { const src = new Uint8Array(bin.subarray(e.byteOffset || 0, (e.byteOffset || 0) + e.byteLength)), t = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(t, e.count, e.byteStride, src, e.mode, e.filter); out = { data: t, stride: e.byteStride }; }
  views.set(i, out); return out;
}
const CT = { 5120: [Int8Array, 127], 5121: [Uint8Array, 255], 5122: [Int16Array, 32767], 5123: [Uint16Array, 65535], 5125: [Uint32Array, 1], 5126: [Float32Array, 1] };
function accessor(i, comps) {
  const a = g.accessors[i], { data, stride } = meshoptView(a.bufferView), [C, max] = CT[a.componentType], bs = C.BYTES_PER_ELEMENT, st = stride || comps * bs, out = new Float64Array(a.count * comps), dv = new DataView(data.buffer, data.byteOffset);
  const rd = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
  for (let k = 0; k < a.count; k++) for (let c = 0; c < comps; c++) { const x = dv[rd]((a.byteOffset || 0) + k * st + c * bs, true); out[k * comps + c] = a.normalized ? Math.max(x / max, -1) : x; }
  return out;
}
function prim(p) {
  const e = p.extensions?.KHR_draco_mesh_compression;
  if (!e) return { pos: accessor(p.attributes.POSITION, 3), idx: Uint32Array.from(accessor(p.indices, 1)) };
  const v = g.bufferViews[e.bufferView], data = new Int8Array(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)), D = new draco.Decoder(), m = new draco.Mesh();
  const s = D.DecodeArrayToMesh(data, data.byteLength, m); if (!s.ok()) throw Error(s.error_msg());
  const np = m.num_points(), nf = m.num_faces(), at = D.GetAttributeByUniqueId(m, e.attributes.POSITION);
  let ptr = draco._malloc(np * 12); D.GetAttributeDataArrayForAllPoints(m, at, draco.DT_FLOAT32, np * 12, ptr); const pos = new Float32Array(draco.HEAPF32.buffer, ptr, np * 3).slice(); draco._free(ptr);
  ptr = draco._malloc(nf * 12); D.GetTrianglesUInt32Array(m, nf * 12, ptr); const idx = new Uint32Array(draco.HEAPF32.buffer, ptr, nf * 3).slice(); draco._free(ptr); draco.destroy(m); draco.destroy(D);
  return { pos, idx };
}
const mul = (a, b) => { const o = Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
function local(n) {
  if (n.matrix) return n.matrix; const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, ...t, 1];
}
// triangle budget per mesh: small ones untouched, large ones reduced more strongly
const KEEP = { skin: 0.62 }, CAP = { skin: 90000, skeletal: 16000, visceral: 16000, muscular: 9000, nervous: 9000, cardiovascular: 7000, joints: 5000, lymphatic: 4000 };
const budget = n => n < 900 ? n : Math.min(CAP[sys], Math.max(900, Math.round(n * (KEEP[sys] || (n > 12000 ? 0.34 : 0.45)))));
const near = { chunks: [], geoms: [], off: 0, tris: 0 }, far = { chunks: [], geoms: [], off: 0, tris: 0 }, parts = [], cache = new Map(); let t0 = 0;
const split16 = a => { const u = new Uint16Array(a.buffer), o = new Uint8Array(u.length * 2); for (let i = 0; i < u.length; i++) { o[i] = u[i] & 255; o[u.length + i] = u[i] >> 8; } return o; };
function emit(raw) {
  t0 += raw.idx.length / 3; const w = weld(raw.pos, raw.idx), s = simplify(w.pos, w.idx, budget(w.idx.length / 3)), n = s.idx.length / 3;
  if (sys !== 'skin') encode(simplify(s.pos, s.idx, Math.max(Math.min(n, 90), Math.round(n * 0.15))), far); // distance view
  return encode(s, near);
}
function encode(s, out) {
  const ren = new Int32Array(s.pos.length / 3).fill(-1), ord = [], I = new Uint32Array(s.idx.length);
  for (let i = 0; i < I.length; i++) { const v = s.idx[i]; if (ren[v] < 0) { ren[v] = ord.length; ord.push(v); } I[i] = ren[v]; }
  const nv = ord.length, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  if (nv > 65535) throw Error('too many vertices');
  for (const v of ord) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], s.pos[v * 3 + k]); hi[k] = Math.max(hi[k], s.pos[v * 3 + k]); }
  const P = new Uint16Array(nv * 3), D = new Int16Array(I.length); // positions stored axis by axis as deltas
  for (let k = 0; k < 3; k++) { let prev = 0; const r = hi[k] - lo[k] || 1; for (let i = 0; i < nv; i++) { const q = Math.round((s.pos[ord[i] * 3 + k] - lo[k]) / r * 65535); P[k * nv + i] = q - prev; prev = q; } }
  let hw = 0; for (let i = 0; i < I.length; i++) { D[i] = hw - I[i]; if (I[i] === hw) hw++; } // high-water-mark coding
  const a = split16(P), b = split16(D); out.chunks.push(a, b); const r = x => +x.toPrecision(7);
  out.geoms.push([out.off, nv, I.length, ...lo.map(r), ...hi.map(r)]); out.off += a.length + b.length; out.tris += I.length / 3; return out.geoms.length - 1;
}
function geom(mi, pi) { const k = mi + '/' + pi; if (!cache.has(k)) { const ps = g.meshes[mi].primitives, raws = (pi < 0 ? ps : [ps[pi]]).map(prim); let raw = raws[0]; if (raws.length > 1) { const pos = [], idx = []; for (const r of raws) { const b = pos.length / 3; for (const x of r.pos) pos.push(x); for (const x of r.idx) idx.push(x + b); } raw = { pos, idx }; } cache.set(k, emit(raw)); } return cache.get(k); }
(function walk(ids, M) { for (const i of ids) { const n = g.nodes[i], W = mul(M, local(n)); if ('mesh' in n) { const ps = g.meshes[n.mesh].primitives; for (let p = sys === 'skin' ? 0 : -1; p < (sys === 'skin' ? ps.length : 0); p++) parts.push({ n: n.extras?.za_name || n.name, mat: g.materials[ps[Math.max(p, 0)].material]?.name || "Bone-1", g: geom(n.mesh, p), m: W.map(x => +x.toPrecision(7)) }); } walk(n.children || [], W); } })(g.scenes[g.scene || 0].nodes, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const gz = gzipSync(Buffer.concat(near.chunks.map(c => Buffer.from(c))), { level: 9 });
fs.mkdirSync(path.join(root, 'build'), { recursive: true }); fs.writeFileSync(path.join(root, 'web/data', sys + '.bin'), gz); fs.writeFileSync(path.join(root, 'build', sys + '.json'), JSON.stringify({ sys, gz: gz.length, geoms: near.geoms, parts, far: far.geoms }));
fs.writeFileSync(path.join(root, 'build', sys + '.far'), Buffer.concat(far.chunks.map(c => Buffer.from(c))));
console.log(sys.padEnd(15), 'parts', parts.length, 'meshes', near.geoms.length, 'tris', t0, '->', near.tris, 'far', far.tris, 'MB', (gz.length / 1e6).toFixed(2));
