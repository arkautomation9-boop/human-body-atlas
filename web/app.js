import * as THREE from 'three';
import { OrbitControls } from './vendor/addons/OrbitControls.js';
import { RoomEnvironment } from './vendor/addons/RoomEnvironment.js';
import { SYSTEMS, GROUPS, ALIAS } from './groups.js';

const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, narrow = () => innerWidth <= 1020;
const ORDER = ['skin', 'muscular', 'skeletal', 'visceral', 'cardiovascular', 'nervous', 'joints', 'lymphatic'];
const CLEAR = { Cornea: .16, Lens: .5, 'Vitreous body': .12, 'Anterior chamber of eyeball': .08, 'Anterior segment of eyeball': .08, 'Posterior segment of eyeball': .12 };
const SOFT = { membrane: .3, fascia: .45, capsule: .55, sheath: .6, bursa: .7, meninx: .4, fluid: .6 }; // see-through tissues

/* ---------- scene ---------- */
const canvas = $('scene'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.02; renderer.localClippingEnabled = true;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, .02, 30), body = new THREE.Group(); scene.add(body, camera); body.matrixAutoUpdate = false;
{ const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .42; pm.dispose(); }
{ const key = new THREE.DirectionalLight('#fff4e6', 2.1), rim = new THREE.DirectionalLight('#cfe8ff', .9); key.position.set(-1.2, 1.6, 2); rim.position.set(1.8, .8, -1.5); camera.add(key, rim, key.target, rim.target); key.target.position.set(0, 0, -3); rim.target.position.set(0, 0, -3); }
const controls = new OrbitControls(camera, canvas); controls.enableDamping = !calm; controls.dampingFactor = .12; controls.minDistance = .06; controls.maxDistance = 18; controls.zoomToCursor = true;
let dirty = true; controls.addEventListener('change', () => { dirty = true; rest = performance.now(); });

/* ---------- state ---------- */
const parts = [], geo = new Map(), loaded = new Set(); let atlas, text, groups = [];
const st = { on: {}, peel: 50, apart: 0, outline: true, fade: true, sel: [], group: null, hover: null, hidden: new Set(), iso: false, core: null, only: null };
const setOn = list => { for (const s in SYSTEMS) st.on[s] = list.includes(s); };
const ALL = Object.keys(SYSTEMS).filter(s => s !== 'fascia'); setOn(ALL);

// "Peel" sweeps three cutting planes across the body, one layer after another: skin, muscles, bones
const clip = { skin: new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0), muscle: new THREE.Plane(new THREE.Vector3(-1, 0, 0), 9), bone: new THREE.Plane(new THREE.Vector3(-1, 0, 0), 9) };
const clipOf = p => p.sys === 'skin' ? 'skin' : p.sys === 'muscular' || p.sys === 'fascia' ? 'muscle' : p.sys === 'skeletal' || p.sys === 'joints' ? 'bone' : null;
const cutX = i => { const t = Math.min(1, Math.max(0, (st.peel - i * 100) / 100)); return t <= 0 ? 9 : t >= 1 ? -9 : .36 - .72 * t; };

/* ---------- materials ---------- */
const mats = new Map(), softOf = p => SOFT[p.kind] || CLEAR[p.name] || 0;
function material(p, mode) {
  const c = clipOf(p), soft = softOf(p), key = [p.color, c, soft, p.kind, mode].join();
  let m = mats.get(key); if (m) return m;
  m = new THREE.MeshStandardMaterial({ color: '#' + p.color, roughness: { bone: .72, tooth: .3, nerve: .6, skin: .62, hair: .8, cortex: .5 }[p.kind] || .46, clippingPlanes: c && mode !== 'sel' ? [clip[c]] : null });
  if (soft) { m.transparent = true; m.opacity = mode !== 'sel' ? soft : CLEAR[p.name] ? soft * 1.6 : Math.max(soft, .75); m.depthWrite = false; m.side = THREE.DoubleSide; }
  if (p.sys === 'skin') { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -400; } // keeps bones just under the skin from showing through
  else if (mode) { m.polygonOffset = true; m.polygonOffsetFactor = -3; m.polygonOffsetUnits = -30; }
  if (mode === 'hover') { m.emissive.set('#' + p.color).multiplyScalar(.35); }
  if (mode === 'sel') { m.emissive.set('#' + p.color).multiplyScalar(.22); }
  if (mode === 'mark') { m.color.lerp(new THREE.Color('#8d4fd6'), .62); m.emissive.set('#3c1169'); }
  mats.set(key, m); return m;
}
// Faded parts: only their rims are drawn, so that whatever is selected shows through
const ghosts = {};
function ghost(p) {
  const c = clipOf(p), key = c + (p.sys === 'skin');
  return ghosts[key] ||= new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 20, clipping: !!c, clippingPlanes: c && p.sys !== 'skin' ? [clip[c]] : null, uniforms: { a: { value: p.sys === 'skin' ? .34 : .2 } },
    vertexShader: '#include <clipping_planes_pars_vertex>\nvarying vec3 n,v;void main(){vec4 mvPosition=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);v=normalize(-mvPosition.xyz);gl_Position=projectionMatrix*mvPosition;\n#include <clipping_planes_vertex>\n}',
    fragmentShader: '#include <clipping_planes_pars_fragment>\nuniform float a;varying vec3 n,v;void main(){\n#include <clipping_planes_fragment>\nfloat r=1.-abs(dot(normalize(n),normalize(v)));gl_FragColor=vec4(.83,.93,.9,a*(.07+r*r*.93));\n#include <colorspace_fragment>\n}' });
}

/* ---------- loading ---------- */
async function bytes(url, onProgress) {
  const r = await fetch(url); if (!r.ok) throw Error(`${url}: ${r.status}`);
  let n = 0; const count = new TransformStream({ transform(c, t) { n += c.length; onProgress?.(n); t.enqueue(c); } });
  return new Uint8Array(await new Response(r.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
function decode(buf, g, raw) { // undo the delta coding written by tools/convert.mjs, then work out smooth normals
  const [off, nv, ni, x0, y0, z0, x1, y1, z1] = g, lo = [x0, y0, z0], hi = [x1, y1, z1], pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint16Array(ni), h = off + nv * 3, io = off + nv * 6;
  for (let k = 0; k < 3; k++) { let acc = 0; const s = (hi[k] - lo[k] || 1) / 65535; for (let i = 0; i < nv; i++) { const j = k * nv + i; acc = (acc + buf[off + j] + buf[h + j] * 256) & 65535; pos[i * 3 + k] = lo[k] + acc * s; } }
  let hw = 0; for (let i = 0; i < ni; i++) { const v = (hw - (buf[io + i] + buf[io + ni + i] * 256)) & 65535; if (v === hw) hw++; idx[i] = v; }
  for (let i = 0; i < ni; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const q of [a, b, c]) { nor[q] += x; nor[q + 1] += y; nor[q + 2] += z; }
  }
  for (let i = 0; i < nv * 3; i += 3) { const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1; nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l; }
  if (raw) return { pos, nor, idx };
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(pos, 3)); G.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); G.setIndex(new THREE.BufferAttribute(idx, 1));
  G.boundingBox = new THREE.Box3(new THREE.Vector3(...lo), new THREE.Vector3(...hi)); G.boundingSphere = G.boundingBox.getBoundingSphere(new THREE.Sphere()); return G;
}
const breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
async function loadSystem(src, onProgress) {
  const S = atlas.systems[src], buf = await bytes(`data/${src}.bin`, onProgress); let t = performance.now();
  for (const p of parts) if (p.src === src) {
    const key = src + p.g; if (!geo.has(key)) geo.set(key, decode(buf, S.geoms[p.g]));
    p.mesh = new THREE.Mesh(geo.get(key)); p.mesh.matrixAutoUpdate = false; p.mesh.userData.p = p; place(p); body.add(p.mesh);
    if (performance.now() - t > 14) { await breathe(); t = performance.now(); }
  }
  loaded.add(src); paint();
}

// Distance view: lighter meshes merged into a few pieces, so that the whole body turns smoothly
const far = []; let farOn = true;
async function loadFar(onProgress) {
  const buf = await bytes('data/far.bin', onProgress), B = new Map(), cache = new Map(); let t = performance.now();
  for (const p of parts) if (p.src !== 'skin') { const k = [p.sys, clipOf(p), softOf(p)].join(); (B.get(k) || B.set(k, []).get(k)).push(p); }
  for (const list of B.values()) {
    const g = list.map(p => { const k = p.src + p.g; if (!cache.has(k)) cache.set(k, decode(buf, atlas.systems[p.src].far[p.g], true)); return cache.get(k); });
    const nv = g.reduce((s, x) => s + x.pos.length, 0), ni = g.reduce((s, x) => s + x.idx.length, 0), P = new Float32Array(nv), N = new Float32Array(nv), C = new Uint8Array(nv), I = new Uint32Array(ni), c = new THREE.Color(); let v = 0, j = 0;
    for (let q = 0; q < list.length; q++) {
      const { pos, nor, idx } = g[q], m = list[q].m, b = v / 3, flip = m[0] * (m[4] * m[8] - m[7] * m[5]) - m[3] * (m[1] * m[8] - m[7] * m[2]) + m[6] * (m[1] * m[5] - m[4] * m[2]) < 0; c.set('#' + list[q].color);
      for (let i = 0; i < pos.length; i += 3, v += 3) for (let r = 0; r < 3; r++) { P[v + r] = m[r] * pos[i] + m[3 + r] * pos[i + 1] + m[6 + r] * pos[i + 2] + m[9 + r]; N[v + r] = m[r] * nor[i] + m[3 + r] * nor[i + 1] + m[6 + r] * nor[i + 2]; C[v + r] = Math.round([c.r, c.g, c.b][r] * 255); }
      for (let i = 0; i < idx.length; i += 3) { I[j++] = b + idx[i]; I[j++] = b + idx[i + (flip ? 2 : 1)]; I[j++] = b + idx[i + (flip ? 1 : 2)]; }
      if (performance.now() - t > 14) { await breathe(); t = performance.now(); }
    }
    const G = new THREE.BufferGeometry(), p = list[0], cut = clipOf(p), soft = softOf(p); G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.BufferAttribute(N, 3)); G.setAttribute('color', new THREE.BufferAttribute(C, 3, true)); G.setIndex(new THREE.BufferAttribute(I, 1));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, clippingPlanes: cut ? [clip[cut]] : null }); if (soft) { mat.transparent = true; mat.opacity = soft; mat.depthWrite = false; mat.side = THREE.DoubleSide; }
    const mesh = new THREE.Mesh(G, mat); mesh.matrixAutoUpdate = false; body.add(mesh); far.push({ mesh, mat, p, cut, soft });
  }
  paint();
}

/* ---------- what is drawn, and how ---------- */
const spread = p => { const k = st.apart / 100; return p.sys === 'skin' ? [0, 0, 0] : [p.c[0] * 1.5 * k, (p.c[1] - .95) * .35 * k, (p.c[2] - .005) * 3.4 * k]; };
function place(p) { const [x, y, z] = p.o = spread(p), m = p.m; p.mesh.matrix.set(m[0], m[3], m[6], m[9] + x, m[1], m[4], m[7], m[10] + y, m[2], m[5], m[8], m[11] + z, 0, 0, 0, 1); p.mesh.matrixWorldNeedsUpdate = true; }
const shown = p => st.on[p.sys] && !(p.sys === 'skin' && st.apart > 2);
function paint() {
  const sel = new Set(st.sel), focus = st.fade && sel.size && !st.sel.every(p => p.sys === 'skin');
  clip.skin.constant = cutX(0); clip.muscle.constant = cutX(1); clip.bone.constant = cutX(2);
  const sealed = st.on.skin && st.peel <= 0 && st.apart <= 2 && !focus, alone = st.iso && sel.size, useFar = far.length && farOn && !st.apart && !st.hidden.size;
  for (const f of far) { // also stands in for systems that are still loading
    const gone = f.cut && clip[f.cut].constant < -1; f.mesh.visible = (useFar || !loaded.has(f.p.src)) && shown(f.p) && !gone && !sealed && !alone;
    if (f.mesh.visible) { f.mesh.material = focus ? ghost(f.p) : f.mat; f.mesh.renderOrder = focus ? 2 : f.soft ? 1 : 0; }
  }
  for (const p of parts) {
    const m = p.mesh; if (!m) continue; const cut = clipOf(p), gone = cut && clip[cut].constant < -1;
    let v = shown(p) && !gone && !st.hidden.has(p) && !(sealed && p.sys !== 'skin'), mode = ''; p.pick = v;
    if (sel.has(p)) { v = p.pick = true; mode = focus || p.sys === 'skin' ? 'sel' : 'mark'; if (p.sys === 'skin') mode = ''; }
    else if (st.iso && sel.size) v = p.pick = false;
    else if (focus && v) mode = 'ghost';
    if (!v && p.name === 'Skin' && st.outline && !(st.iso && sel.size) && st.apart <= 2) { v = true; mode = 'ghost'; }
    if (p === st.hover && mode !== 'sel' && mode !== 'mark' && p.sys !== 'skin') mode = 'hover';
    if (useFar && p.sys !== 'skin' && (mode === '' || mode === 'ghost')) v = false;
    m.visible = v; if (v) { m.material = mode === 'ghost' ? ghost(p) : material(p, mode); m.renderOrder = mode === 'ghost' ? 2 : m.material.transparent ? 1 : 0; }
  }
  dirty = true;
}

/* ---------- picking: own ray test, because mirrored parts confuse the built-in one ---------- */
const ray = new THREE.Raycaster(), inv = new THREE.Matrix4(), lo = new THREE.Vector3(), ld = new THREE.Vector3();
function aim(x, y) { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2), camera); return ray.ray; }
function boxHit(p, o, d, off) { let a = 0, b = Infinity; for (let i = 0; i < 3; i++) { const q = 1 / d[i]; let s = (p.a[i] + off[i] - 1e-4 - o[i]) * q, e = (p.b[i] + off[i] + 1e-4 - o[i]) * q; if (s > e) [s, e] = [e, s]; if (s > a) a = s; if (e < b) b = e; if (!(a <= b)) return -1; } return a; }
function hit(p, r, test) { // nearest distance along the ray, or Infinity
  inv.copy(p.mesh.matrix).invert(); lo.copy(r.origin).applyMatrix4(inv); ld.copy(r.direction).transformDirection(inv); // normalised in local space
  const e = inv.elements, k = Math.hypot(e[0] * r.direction.x + e[4] * r.direction.y + e[8] * r.direction.z, e[1] * r.direction.x + e[5] * r.direction.y + e[9] * r.direction.z, e[2] * r.direction.x + e[6] * r.direction.y + e[10] * r.direction.z);
  const P = p.mesh.geometry.attributes.position.array, I = p.mesh.geometry.index.array, { x: ox, y: oy, z: oz } = lo, { x: dx, y: dy, z: dz } = ld; let best = Infinity;
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, ax = P[a], ay = P[a + 1], az = P[a + 2], ux = P[b] - ax, uy = P[b + 1] - ay, uz = P[b + 2] - az, vx = P[c] - ax, vy = P[c + 1] - ay, vz = P[c + 2] - az;
    const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx, det = ux * hx + uy * hy + uz * hz; if (det > -1e-16 && det < 1e-16) continue;
    const f = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az, u = f * (sx * hx + sy * hy + sz * hz); if (u < 0 || u > 1) continue;
    const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = f * (dx * qx + dy * qy + dz * qz); if (v < 0 || u + v > 1) continue;
    const t = f * (vx * qx + vy * qy + vz * qz) / k; if (t > 1e-4 && t < best && (!test || test(r.origin.x + r.direction.x * t))) best = t;
  }
  return best;
}
function pick(x, y) {
  const r = aim(x, y), o = r.origin.toArray(), d = r.direction.toArray(), c = []; let best = null, bt = Infinity, soft = null, sf = Infinity;
  for (const p of parts) if (p.mesh && p.pick) { const t = boxHit(p, o, d, p.o); if (t >= 0) c.push([t, p]); }
  c.sort((a, b) => a[0] - b[0]);
  for (const [t, p] of c) { if (t > bt) break; const cl = clipOf(p), lim = cl && (cl === 'skin' || !st.sel.includes(p)) ? clip[cl].constant : 9, h = hit(p, r, lim > 1 ? null : X => X <= lim); if (h === Infinity) continue; if (SOFT[p.kind] || CLEAR[p.name]) { if (h < sf) { sf = h; soft = p; } } else if (h < bt) { bt = h; best = p; } }
  return best || soft;
}
// Everything a needle would pass through at this point, with its depth below the skin
function core(x, y) {
  if (st.apart > 2) return null; const r = aim(x, y), o = r.origin.toArray(), d = r.direction.toArray(), skin = parts.find(p => p.name === 'Skin'), z = skin?.mesh ? hit(skin, r) : Infinity, out = [];
  for (const p of parts) if (p.mesh && p.src !== 'skin' && (p.sys !== 'fascia' || st.on.fascia) && boxHit(p, o, d, [0, 0, 0]) >= 0) { const t = hit(p, r); if (t < Infinity) out.push([t, p]); }
  if (!out.length) return null; out.sort((a, b) => a[0] - b[0]); const s = Math.min(z, out[0][0]);
  if (z < Infinity) out.unshift([z, skin]); return out.map(([t, p]) => ({ p, mm: Math.round((t - s) * 1000) }));
}

/* ---------- camera ---------- */
let ratio = 1, slow = 0, last = 0, rest = 0; let fly = null; const HOME = new THREE.Vector3(0, .88, 0);
function pads() { return narrow() ? { l: 0, r: 0, t: $('left').offsetHeight + 8, b: innerHeight * ($('info').classList.contains('big') ? .72 : .36) + $('bar').offsetHeight + 22 } : { l: $('left').offsetWidth + 24, r: $('info').offsetWidth + 24, t: 20, b: $('bar').offsetHeight + 28 }; }
function size() {
  const w = innerWidth, h = innerHeight, p = pads(); ratio = Math.min(devicePixelRatio, 2); renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); camera.aspect = w / h;
  camera.setViewOffset(w, h, (p.r - p.l) / 2, (p.b - p.t) / 2, w, h); camera.updateProjectionMatrix(); dirty = true;
}
function fit(box) { // distance at which the box fills the free area between the panels
  const p = pads(), s = box.getSize(new THREE.Vector3()), t = Math.tan(camera.fov * Math.PI / 360), fw = Math.max(.2, (innerWidth - p.l - p.r) / innerHeight), fh = Math.max(.2, (innerHeight - p.t - p.b) / innerHeight);
  return Math.max(s.y / 2 / (t * fh), Math.max(s.x, s.z) / 2 / (t * fw)) * 1.1 + s.z / 2;
}
function go(target, dir, dist) {
  const to = target.clone().addScaledVector(dir.clone().normalize(), dist); if (calm) { controls.target.copy(target); camera.position.copy(to); controls.update(); dirty = true; return; }
  const off0 = camera.position.clone().sub(controls.target), s0 = new THREE.Spherical().setFromVector3(off0), s1 = new THREE.Spherical().setFromVector3(to.clone().sub(target)); let dt = s1.theta - s0.theta; dt = ((dt + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  fly = { t: performance.now(), ms: 750, a: controls.target.clone(), b: target.clone(), s0, s1, dt };
}
const boxOf = list => { const b = new THREE.Box3(); for (const p of list) { const o = p.o || [0, 0, 0]; b.expandByPoint(lo.set(p.a[0] + o[0], p.a[1] + o[1], p.a[2] + o[2])); b.expandByPoint(lo.set(p.b[0] + o[0], p.b[1] + o[1], p.b[2] + o[2])); } return b; };
// A pair far apart, such as the hands, is framed and labelled on one side only
const front = l => l.length > 1 && l.every(p => Math.abs(p.c[0]) > .05) && l.some(p => p.c[0] < 0) ? l.filter(p => p.c[0] > 0) : l;
const WHOLE = new THREE.Box3(new THREE.Vector3(-.34, 0, -.15), new THREE.Vector3(.34, 1.745, .15));
const VIEW = { front: [0, .04, 1], back: [0, .04, -1], side: [1, .04, .001] };
function view(name = 'front', far = true) { if (far) go(HOME, new THREE.Vector3(...VIEW[name]), fit(WHOLE) * (1 + st.apart / 160)); else go(controls.target.clone(), new THREE.Vector3(...VIEW[name]), camera.position.distanceTo(controls.target)); }
function zoomTo(list) {
  list = front(list);
  const b = boxOf(list), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()), dir = camera.position.clone().sub(controls.target).normalize();
  if (c.z < -.045 && s.z < .12 && Math.abs(c.x) < .2) dir.set(c.x * 2, .1, -1); else if (Math.abs(c.x) > .045 && c.y > 1.5 && s.x < .05) dir.set(Math.sign(c.x), .12, .75); else if (dir.z < .2) dir.set(.25 * Math.sign(c.x || 1), .1, 1);
  go(c, dir, Math.max(.14, fit(b) * 1.45));
}

/* ---------- selection ---------- */
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), SIDE = { l: 'Left', r: 'Right' };
const title = p => p.side ? `${SIDE[p.side]} ${/^[A-Z][a-z]/.test(p.name) ? p.name[0].toLowerCase() + p.name.slice(1) : p.name}` : p.name;
function select(list, o = {}) {
  st.sel = list; st.group = o.group || null; st.core = o.core || null; st.only = null; if (!list.length || !o.keep) st.iso = false; for (const p of list) st.hidden.delete(p); st.hover = null;
  paint(); info(); rows(); if (o.zoom && list.length) zoomTo(list);
  const h = list.length ? '#' + slug(st.group?.name || title(list[0])) : ' '; try { history.replaceState(null, '', h === ' ' ? location.pathname + location.search : h); } catch { /* sandboxed */ }
}
const clear = () => select([]);
function only(sys) { // show one system on its own
  if (sys === 'body') { setOn(ALL); st.peel = 50; } else if (sys === 'all') { setOn(ALL); st.on.skin = false; st.peel = 150; } else { setOn(sys === 'fascia' ? ['fascia', 'muscular'] : [sys]); st.peel = 0; }
  st.hidden.clear(); st.iso = false; st.sel = []; st.group = null; st.core = null; st.only = sys; $('peel').value = st.peel; try { history.replaceState(null, '', location.pathname + location.search); } catch { /* sandboxed */ } paint(); info(); rows(); view('front');
}

/* ---------- side panel ---------- */
function rows() {
  const n = {}; for (const p of parts) n[p.sys] = (n[p.sys] || 0) + 1;
  const row = (id, name, color, sw) => `<div class="row${st.only === id ? ' only' : ''}${sw && !st.on[id] ? ' off' : ''}"><button data-only="${id}" aria-pressed="${st.only === id}"><span class="dot" style="background:${color}"></span>${name}${sw ? `<small>${n[id] || ''}</small>` : ''}</button>${sw ? `<input class="sw" type="checkbox" role="switch" id="sw-${id}" data-sw="${id}" aria-label="Show ${name.toLowerCase()}"${st.on[id] ? ' checked' : ''}>` : ''}</div>`;
  const f = document.activeElement?.id, sx = $('layers').scrollLeft;
  $('layers').innerHTML = row('body', 'Whole body', 'linear-gradient(90deg,#d9a184 50%,#a9443a 50%)') + Object.entries(SYSTEMS).map(([id, s]) => row(id, s.name, s.color, 1)).join(''); $('layers').scrollLeft = sx; if (f?.startsWith('sw-')) $(f)?.focus();
}
const partBtn = p => `<button data-p="${p.i}">${esc(title(p))}</button>`;
function coreList(all) {
  const c = st.core; if (!c?.length) return ''; const L = all ? c : c.slice(0, 14);
  return `<h3>Beneath this point</h3><p class="src">What lies under the spot you clicked, from the skin inwards.</p><ol class="core">${L.map(({ p, mm }) => `<li><span class="mm">${mm} mm</span><i style="background:#${p.color}"></i><button data-p="${p.i}" data-core="1"${st.sel.includes(p) ? ' aria-current="true"' : ''}>${esc(title(p))}</button></li>`).join('')}</ol>${c.length > L.length ? `<button class="more" id="allcore">Show all ${c.length} layers</button>` : ''}`;
}
const byRegion = (list, open) => { const R = {}; for (const p of list) (R[p.region] ||= []).push(p); return Object.entries(R).sort((a, b) => REG.indexOf(a[0]) - REG.indexOf(b[0])).map(([r, l]) => `<details${open ? ' open' : ''}><summary>${r}<small>${l.length}</small></summary><ul class="list">${l.sort((a, b) => a.name.localeCompare(b.name)).map(p => `<li>${partBtn(p)}</li>`).join('')}</ul></details>`).join(''); };
const REG = ['Whole body', 'Head', 'Neck', 'Chest and upper back', 'Abdomen and lower back', 'Pelvis and hip', 'Shoulder and arm', 'Forearm', 'Hand', 'Thigh', 'Knee', 'Lower leg', 'Foot'];
const ACTS = one => `<div class="acts"><button id="zoom">Zoom in</button><button id="iso" aria-pressed="${st.iso}">Show alone</button><button id="hide">Hide</button>${one?.side ? `<button id="other">${one.side === 'l' ? 'Right' : 'Left'} side</button>` : ''}</div>`;
const FOOT = `<div class="foot"><p>For learning only, not medical advice.</p><details><summary>Sources and licence</summary><p>3D models: BodyParts3D, The Database Center for Life Science, CC BY-SA 2.1 Japan. Z-Anatomy, the open source atlas of anatomy, CC BY-SA 4.0. Inner ear by University of Dundee School of Medicine, CC BY-NC-SA 4.0. Kidney by lissiecowley, CC BY-NC 4.0. Cranial nerves by University of Dundee, CAHID, CC BY 4.0. White matter and Brainder models from the University of Washington.</p><p>Converted from the web exports by nqwrc/3d-anatomy and ArianArsenal/anatomy-explorer, then simplified and recoloured here. Descriptions marked Wikipedia are by Wikipedia contributors, CC BY-SA 3.0.</p><p>As a whole, this atlas may be shared and adapted for non-commercial use with credit, under CC BY-NC-SA 4.0.</p></details></div>`;
function info(all) {
  const el = $('info'), one = st.sel.length === 1 && !st.group ? st.sel[0] : null; let h = '<button id="grab" aria-label="Make this panel taller or shorter"></button>';
  if (one) {
    const t = text[one.name] || {}, skin = one.name === 'Skin' && st.core, sib = groups.filter(g => g.parts.includes(one)), where = one.region === 'Whole body' ? '' : ', ' + one.region.toLowerCase();
    h += `<button class="x" id="close" aria-label="Close">×</button><p class="kind"><span class="dot" style="background:#${one.color}"></span>${esc(atlas.kinds[one.kind] + where)}</p><h2>${esc(title(one))}</h2>${t.la ? `<p class="latin" lang="la">${esc(t.la)}</p>` : ''}`;
    if (t.d) h += `<p class="lead">${esc(t.d)}</p>`; if (skin) h += coreList(all); h += ACTS(one);
    if (t.m) h += `<dl><dt>Starts at</dt><dd>${esc(t.m[0])}</dd><dt>Attaches to</dt><dd>${esc(t.m[1])}</dd><dt>Nerve</dt><dd>${esc(t.m[2])}</dd></dl>`;
    if (t.k) h += `<div class="know"><h3>Good to know</h3><p>${esc(t.k)}</p></div>`;
    if (t.a && t.a !== t.d) h += `<h3>In detail</h3><p>${esc(t.a)}</p>`;
    h += `<p class="src">${t.g ? 'Written for this atlas. ' : 'Text from Wikipedia, shortened. '}<a href="${esc(t.w || 'https://en.wikipedia.org/w/index.php?search=' + encodeURIComponent(one.name))}" target="_blank" rel="noopener">${t.w ? 'Read the full article' : 'Look it up on Wikipedia'}</a></p>`;
    if (!skin) h += coreList(all);
    if (sib.length) h += `<h3>Part of</h3><div class="chips">${sib.map(g => `<button data-g="${g.i}">${esc(g.name)}</button>`).join('')}</div>`;
  } else if (st.group) {
    const g = st.group; h += `<button class="x" id="close" aria-label="Close">×</button><p class="kind">${st.sel.length} structures</p><h2>${esc(g.name)}</h2><p class="lead">${esc(g.does)}</p>${ACTS()}<h3>In detail</h3><p>${esc(g.text)}</p><div class="know"><h3>Good to know</h3><p>${esc(g.know)}</p></div><h3>Its parts</h3>${g.parts.length > 30 ? byRegion(g.parts) : `<ul class="list">${g.parts.map(p => `<li>${partBtn(p)}</li>`).join('')}</ul>`}`;
  } else if (SYSTEMS[st.only]) {
    const s = SYSTEMS[st.only], l = parts.filter(p => p.sys === st.only); h += `<p class="kind"><span class="dot" style="background:${s.color}"></span>${l.length} structures</p><h2>${s.name}</h2><p class="lead">${s.text}</p><h3>All structures by region</h3>${byRegion(l, l.length < 12)}`;
  } else h += `<h2>${matchMedia('(pointer:coarse)').matches ? 'Tap' : 'Click'} any part of the body</h2><p class="lead">You will see its name, what it does and everything that lies beneath it.</p><p>Drag to turn the body, scroll or pinch to zoom, and use <b>Peel layers</b> to take off the skin, then the muscles, then the bones.</p><h3>Or start with</h3><div class="chips">${groups.filter(g => g.start).map(g => `<button data-g="${g.i}">${esc(g.name)}</button>`).join('')}</div><h3>In this atlas</h3><p>${parts.length.toLocaleString('en')} separate structures of an adult male body, in nine layers. Female reproductive organs are not in the source model.</p>`;
  if (st.hidden.size) h += `<p style="margin-top:16px"><button class="more" id="unhide">Show ${st.hidden.size} hidden ${st.hidden.size === 1 ? 'part' : 'parts'}</button></p>`;
  const keep = all ? el.scrollTop : 0; el.innerHTML = h + FOOT; el.scrollTop = keep;
}
$('info').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const s = st.sel;
  if (b.dataset.p) { const p = parts[b.dataset.p]; select([p], { zoom: !b.dataset.core, core: b.dataset.core ? st.core : null }); if (!st.on[p.sys] || st.fade === false) paint(); }
  else if (b.dataset.g) pickGroup(groups[b.dataset.g]);
  else if (b.id === 'close') clear(); else if (b.id === 'zoom') zoomTo(s); else if (b.id === 'iso') { st.iso = !st.iso; b.setAttribute('aria-pressed', st.iso); paint(); }
  else if (b.id === 'hide') { const h = [...s]; clear(); for (const p of h) st.hidden.add(p); paint(); info(); }
  else if (b.id === 'unhide') { st.hidden.clear(); paint(); info(); } else if (b.id === 'allcore') info(true);
  else if (b.id === 'other') { const p = s[0], q = parts.find(x => x.name === p.name && x.src === p.src && x.side && x.side !== p.side); if (q) select([q], { zoom: true }); }
  else if (b.id === 'grab') { $('info').classList.toggle('big'); size(); }
});
const pickGroup = g => select(g.parts, { group: g, zoom: true });
$('layers').addEventListener('click', e => { const b = e.target.closest('[data-only]'); if (b) only(b.dataset.only); });
$('layers').addEventListener('change', e => { const s = e.target.dataset.sw; if (!s) return; st.on[s] = e.target.checked; st.only = null; if (s === 'skin' && st.on.skin && st.peel >= 100) { st.peel = 50; $('peel').value = 50; } if (s === 'muscular' && st.on.muscular && st.peel >= 200) { st.peel = 100; $('peel').value = 100; } paint(); rows(); if (!st.sel.length) info(); });
$('outline').onchange = e => { st.outline = e.target.checked; paint(); }; $('fade').onchange = e => { st.fade = e.target.checked; paint(); };
$('peel').oninput = e => { st.peel = +e.target.value; if (st.only && st.only !== 'body') { setOn(ALL); st.only = null; rows(); info(); } paint(); };
$('apart').oninput = e => { st.apart = +e.target.value; for (const p of parts) if (p.mesh) place(p); paint(); }; $('apart').onchange = () => { if (!st.sel.length) view('front'); };
$('bar').addEventListener('click', e => { const v = e.target.dataset.v; if (v) view(v, !st.sel.length); });
$('reset').onclick = () => { st.apart = 0; $('apart').value = 0; for (const p of parts) if (p.mesh) place(p); only('body'); };

/* ---------- search ---------- */
let found = [], cur = 0; const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function search() {
  const q = norm($('q').value.trim()), ul = $('hits'); if (q.length < 2) { ul.hidden = true; $('q').setAttribute('aria-expanded', false); found = []; return; }
  const side = /\b(left|right)\b/.exec(q)?.[1]?.[0], w = q.replace(/\b(left|right)\b/g, '').trim() || q, al = Object.entries(ALIAS).filter(([k]) => k.startsWith(w)).map(([, v]) => v), out = [], seen = new Set();
  const sc = n => n === w ? 0 : n.startsWith(w) ? 1 : n.includes(' ' + w) ? 2 : n.includes(w) ? 3 : 9;
  for (const g of groups) { const s = sc(norm(g.name)); if (s < 3) out.push([s - .5, g.name.length, { g, t: g.name, s: `${g.parts.length} structures` }]); }
  for (const p of parts) { let s = Math.min(sc(p.key), al.includes(p.name) ? .2 : 9, p.la ? sc(p.la) + .6 : 9); if (s >= 9) continue; if (p.side && side && p.side !== side) continue; const k = p.name + p.src; if (!side && seen.has(k)) continue; seen.add(k); out.push([s + (p.name.startsWith('Unnamed') ? 5 : 0), p.name.length, { p, t: side ? title(p) : p.name, s: `${atlas.kinds[p.kind]}${p.region === 'Whole body' ? '' : ', ' + p.region.toLowerCase()}` }]); }
  found = out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 40).map(x => x[2]); cur = 0;
  ul.innerHTML = found.length ? found.map((f, i) => `<li role="option" id="hit${i}" data-i="${i}" aria-selected="${i === 0}">${esc(f.t)}<small>${esc(f.s)}</small></li>`).join('') : '<li aria-disabled="true">No match. Try a shorter word.</li>'; ul.hidden = false; $('q').setAttribute('aria-expanded', true); if (found.length) $('q').setAttribute('aria-activedescendant', 'hit0');
}
function choose(i) { const f = found[i]; if (!f) return; $('hits').hidden = true; $('q').setAttribute('aria-expanded', false); $('q').value = ''; $('q').blur(); f.g ? pickGroup(f.g) : select([f.p], { zoom: true }); }
$('q').oninput = search; $('q').onfocus = search;
$('q').onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const L = $('hits').children; L[cur]?.setAttribute('aria-selected', false); cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % (found.length || 1); L[cur]?.setAttribute('aria-selected', true); L[cur]?.scrollIntoView({ block: 'nearest' }); $('q').setAttribute('aria-activedescendant', 'hit' + cur); } else if (e.key === 'Enter') choose(cur); else if (e.key === 'Escape') { $('hits').hidden = true; $('q').blur(); e.stopPropagation(); } };
$('hits').onpointerdown = e => { const li = e.target.closest('[data-i]'); if (li) { e.preventDefault(); choose(+li.dataset.i); } }; $('q').onblur = () => { $('hits').hidden = true; };
addEventListener('keydown', e => { if (e.key === 'Escape') clear(); if (e.key === '/' && document.activeElement !== $('q')) { e.preventDefault(); $('q').focus(); } });

/* ---------- pointer ---------- */
let down = null, mouse = null; const hov = p => { if (p === st.hover) return; st.hover = p; canvas.classList.toggle('on', !!p); paint(); };
canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY, performance.now()]; fly = null; $('tip').style.display = 'none'; hov(null); document.activeElement?.blur?.(); });
canvas.addEventListener('pointerup', e => { if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6 || performance.now() - down[2] > 600) { down = null; return; } down = null; const p = pick(e.clientX, e.clientY); if (p) select([p], { core: core(e.clientX, e.clientY) }); else if (st.sel.length) clear(); });
canvas.addEventListener('pointercancel', () => { down = null; });
canvas.addEventListener('dblclick', () => { if (st.sel.length) zoomTo(st.sel); });
canvas.addEventListener('pointermove', e => { mouse = e.pointerType === 'mouse' && !e.buttons ? [e.clientX, e.clientY] : null; }); canvas.addEventListener('pointerleave', () => { mouse = null; hov(null); $('tip').style.display = 'none'; });
function hoverTick() { if (!mouse) return; const [x, y] = mouse; mouse = null; const p = pick(x, y), t = $('tip'); hov(p); if (p && !st.sel.includes(p)) { t.textContent = title(p); t.style.display = 'block'; t.style.transform = `translate(${Math.min(x + 16, innerWidth - 240)}px,${y + 18}px)`; } else t.style.display = 'none'; }

/* ---------- label with a leader line, as in an anatomy plate ---------- */
const v3 = new THREE.Vector3();
function label() {
  const on = st.sel.length && !(st.sel[0].sys === 'skin'); $('leader').style.display = $('tag').style.display = on ? 'block' : 'none'; if (!on) return;
  boxOf(front(st.sel)).getCenter(v3); if (st.sel.length === 1 && st.anchorFor !== st.sel[0]) { st.anchorFor = st.sel[0]; st.anchor = surface(st.sel[0], v3); } if (st.sel.length === 1) v3.copy(st.anchor).add(lo.set(...st.sel[0].o));
  v3.project(camera); const x = (v3.x + 1) / 2 * innerWidth, y = (1 - v3.y) / 2 * innerHeight, t = $('tag'), name = st.group?.name || title(st.sel[0]); if (t.textContent !== name) t.textContent = name;
  const p = pads(), w = t.offsetWidth, right = x + 70 + w < innerWidth - p.r, tx = Math.max(p.l + 4, right ? x + 60 : x - 60 - w), ty = Math.max(p.t + 4, Math.min(innerHeight - p.b - 40, y - 66)), L = $('leader').children;
  t.style.transform = `translate(${tx}px,${ty}px)`; const a = { x1: x, y1: y, x2: right ? tx : tx + w, y2: ty + t.offsetHeight / 2 }; for (const k in a) L[0].setAttribute(k, a[k]); L[1].setAttribute('cx', x); L[1].setAttribute('cy', y);
}
function surface(p, c) { const P = p.mesh.geometry.attributes.position, best = new THREE.Vector3(), q = new THREE.Vector3(), M = new THREE.Matrix4().copy(p.mesh.matrix).setPosition(p.m[9], p.m[10], p.m[11]), cc = c.clone().sub(lo.set(...p.o)); let d = Infinity; for (let i = 0; i < P.count; i++) { q.fromBufferAttribute(P, i).applyMatrix4(M); const e = q.distanceToSquared(cc); if (e < d) { d = e; best.copy(q); } } return best; }

/* ---------- loop: draws only when something changed ---------- */
function frame(now) {
  requestAnimationFrame(frame);
  if (fly) { const k = Math.min(1, (now - fly.t) / fly.ms), e = Math.max(0, k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2), s = new THREE.Spherical(Math.exp(THREE.MathUtils.lerp(Math.log(fly.s0.radius), Math.log(fly.s1.radius), e)), THREE.MathUtils.lerp(fly.s0.phi, fly.s1.phi, e), fly.s0.theta + fly.dt * e); controls.target.lerpVectors(fly.a, fly.b, e); camera.position.setFromSpherical(s).add(controls.target); dirty = true; if (k >= 1) fly = null; }
  controls.update(); hoverTick();
  if (!dirty) { if (rest && now - rest > 220) { rest = 0; if (renderer.getPixelRatio() !== ratio) { renderer.setPixelRatio(ratio); dirty = true; } } if (!dirty) return; }
  dirty = false; if (now - last < 200) slow = slow * .8 + (now - last) * .2; last = now;
  if (rest && slow > 26 && ratio > 1.1 && renderer.getPixelRatio() === ratio) renderer.setPixelRatio(1.1);
  const d = camera.position.distanceTo(controls.target); if (farOn !== d > 1.7) { farOn = d > 1.7; paint(); dirty = false; } camera.near = Math.max(.005, d * .05); camera.far = d + 6; camera.updateProjectionMatrix(); renderer.render(scene, camera); label();
}
addEventListener('resize', size);
function fromHash() { const h = location.hash.slice(1); if (!h) return false; const g = groups.find(x => slug(x.name) === h), p = g ? null : parts.find(x => slug(title(x)) === h); if (g) pickGroup(g); else if (p?.mesh) select([p], { zoom: true }); return !!(g || p); }
addEventListener('hashchange', fromHash);

/* ---------- start ---------- */
try {
  const json = async u => { const r = await fetch(u); if (!r.ok) throw Error(`${u}: ${r.status}`); return r.json(); };
  [atlas, text] = await Promise.all([json('data/atlas.json'), json('data/text.json')]);
  const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  atlas.parts.forEach(([name, src, sys, g, kind, color, side, region, m, a, b], i) => parts.push({ i, name, src, sys, g, kind, color, side, region, m: m || ID, a, b, c: a.map((v, k) => (v + b[k]) / 2), o: [0, 0, 0], key: norm(name), la: text[name]?.la ? norm(text[name].la) : '' }));
  groups = GROUPS.map((g, i) => ({ ...g, i, parts: parts.filter(g.test) }));
  rows(); info(); size(); camera.position.set(0, .95, fit(WHOLE)); controls.target.copy(HOME); { const d = fit(WHOLE); camera.position.set(-d * .12, .88 + d * .04, d * .99); } controls.update(); requestAnimationFrame(frame);
  const total = ORDER.reduce((s, k) => s + atlas.systems[k].gz, atlas.far); let done = 0;
  await loadSystem('skin', n => { $('loadp').value = n / total; }); done = atlas.systems.skin.gz; await loadFar(n => { $('loadp').value = (done + n) / total; }); done += atlas.far; $('load').className = 'mini';
  for (const s of ORDER.slice(1)) { $('loadt').textContent = `Loading ${SYSTEMS[s].name.toLowerCase()}`; await loadSystem(s, n => { $('loadp').value = (done + n) / total; }); done += atlas.systems[s].gz; }
  $('load').hidden = true; fromHash(); window.__ready = true; window.__app = { renderer, st, parts, groups, scene, camera, controls, pick, core, select, only, paint };
} catch (e) { $('load').className = ''; $('load').hidden = false; $('loadt').textContent = location.protocol === 'file:' ? 'Open this page through the start script, not by double-clicking the file.' : `The body could not be loaded (${e.message}). Reload the page to try again.`; console.error(e); }
