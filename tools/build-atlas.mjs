// Merges build/*.json with names, explanations and colours -> web/data/atlas.json, web/data/text.json
import fs from 'node:fs'; import path from 'node:path'; import { gzipSync } from 'node:zlib';
const here = import.meta.dirname, root = path.join(here, '..'), rd = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const lines = f => fs.readFileSync(path.join(here, f), 'utf8').split('\n').filter(l => l && l[0] !== '#').map(l => l.split('|'));
const defs = rd('source-data/definitions.json'), lex = rd('source-data/lexicon.json');
const muscles = new Map(lines('muscles.txt').map(([n, ...r]) => [n, r])), facts = lines('facts.txt').map(r => { const k = r.pop(), d = r.pop(); return [new RegExp('^(?:' + r.join('|') + ')' + (/^Vertebra|^Hypothal/.test(r[0]) ? '' : '(?![a-z])')), d, k]; });
const RENAME = { 'Lat_Fis-post': 'Posterior ramus of lateral sulcus', 'Lat_Fis-ant-Horizont': 'Horizontal ramus of lateral sulcus', 'Lat_Fis-ant-Vertical': 'Ascending ramus of lateral sulcus', 'Sulcus interm_prim-Jensen': 'Intermediate sulcus of Jensen', 'Bucinator': 'Buccinator muscle', 'Bucinator node': 'Buccinator node', '?x': 'Unnamed small artery', '????????': 'Unnamed vein of the heart', "Central canal'": 'Central canal (upper part)', "Inferior vein of left ventricle (//Posterior '')": 'Posterior vein of left ventricle', 'Tendon sheath - abd. pollicis longus - ext. pollicis brevis': 'Tendon sheath of abductor pollicis longus and extensor pollicis brevis', 'Kidney': 'Kidney' };
const pretty = b => RENAME[b] || b.replace(/^\((.*)\)$/, '$1').replace(/\*+/g, '').replace(/\(\s*/g, '(').replace(/['.]+$/, '').replace(/\s+/g, ' ').trim();
const SIDE = { l: 'Left', r: 'Right' };
function clean(s) {
  let url = ''; s = s.replace(/https?:\/\/\S+/g, u => { url ||= u; return ''; }).replace(/\bFeneis\s+[\d.]+/g, '').replace(/={2,}[^=]{1,60}={2,}/g, ' ').replace(/\[\d+\]/g, '').replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').replace(/\.([A-Z][a-z])/g, '. $1').replace(/ -(?=[a-z])/g, ' ').trim();
  if (!/[.!?)]$/.test(s)) { const i = s.lastIndexOf('. '); s = i > 60 ? s.slice(0, i + 1) : s.replace(/[,;:\s]+$/, '') + '.'; }
  return [s, url];
}
// What a structure is, decided from its material in the source file and its name
function kind(sys, mat, n) {
  if (sys === 'skin') return mat === 'k:hair' ? 'hair' : mat === 'k:skin' ? 'skin' : 'nail';
  if (sys === 'skeletal') return /tooth|molar|incisor|canine/.test(n) ? 'tooth' : /cartilage/i.test(n) ? 'cartilage' : /cells of|^Sinus/.test(n) ? 'sinus' : 'bone';
  if (sys === 'joints') return /disc|menisc(us|i)\b(?!.*ligament)|labrum|cartilage|symphysis/i.test(n) && !/ligament/i.test(n) ? 'cartilage' : /pulposus/.test(n) ? 'nucleus' : /capsule/i.test(n) ? 'capsule' : /fat/i.test(n) ? 'fat' : 'ligament';
  if (sys === 'muscular') return mat === 'Fascia' ? 'fascia' : mat === 'Bursa' ? 'bursa' : /sheath/i.test(n) ? 'sheath' : ['Internal rotator', 'Trapezius', 'Diaphragm'].includes(mat) ? 'muscle' : mat === 'Cartilage' ? 'cartilage' : mat === 'Tendon' || /tendon|aponeurosis|linea alba/i.test(n) ? 'tendon' : 'ligament';
  if (sys === 'cardiovascular') return { Artery: 'artery', Vein: 'vein', 'Pulmonary artery': 'pulartery', 'Pulmonary vein': 'pulvein', Trapezius: 'heart' }[mat] || 'valve';
  if (sys === 'lymphatic') return /node/i.test(n) ? 'node' : 'lymphorgan';
  if (sys === 'nervous') {
    if (/nerve|plexus|cauda|ganglion|ganglia|sympathetic|chorda tympani|optic|root of|stria terminalis/i.test(n) && !/Nucleus|nucleus|Choroid/.test(n)) return 'nerve';
    if (mat === 'Cerebellum') return 'cerebellum'; if (mat === 'LCR') return 'fluid'; if (mat === 'Frontal lobe' && !/Midbrain|callosum/.test(n)) return 'cortex';
    if (/eyeball|Cornea|Lens|Vitreous|Sclera|Iris|Retina|Zonular/.test(n)) return 'eye'; if (/Cochlea|Vestibule|Auditory|Tympanic/.test(n)) return 'ear'; if (/acrimal/.test(n)) return 'tear';
    if (/dura|Falx|Tentorium/.test(n)) return 'meninx'; if (/Choroid/.test(n)) return 'choroid';
    if (/tract|fascicul|commissure|matter of|callosum|Fornix|peduncle|Septum/i.test(n)) return 'tract'; if (/Pons|Medulla|Midbrain/.test(n)) return 'stem'; return 'nucleus';
  }
  if (sys === 'visceral') return /pleura|omentum|meso(colon|-appendix)/i.test(n) ? 'membrane' : 'organ';
}
const KIND = { skin: 'Skin', hair: 'Hair', nail: 'Nail', tooth: 'Tooth', cartilage: 'Cartilage', sinus: 'Air space in bone', bone: 'Bone', capsule: 'Joint capsule', fat: 'Fat pad', ligament: 'Ligament', fascia: 'Fascia (connective sheet)', bursa: 'Bursa (fluid cushion)', sheath: 'Tendon sheath', muscle: 'Muscle', tendon: 'Tendon', artery: 'Artery', vein: 'Vein', pulartery: 'Artery to the lungs', pulvein: 'Vein from the lungs', heart: 'Heart muscle', valve: 'Heart valve', node: 'Lymph nodes', lymphorgan: 'Immune organ', nerve: 'Nerve', cerebellum: 'Part of the cerebellum', fluid: 'Fluid space', cortex: 'Part of the brain surface', eye: 'Part of the eye', ear: 'Part of the ear', tear: 'Tear system', meninx: 'Protective covering', choroid: 'Fluid-making tissue', tract: 'Nerve fibre pathway', stem: 'Brainstem', nucleus: 'Nerve cell cluster', membrane: 'Membrane', organ: 'Organ' };
const COL = { skin: 'd9a184', hair: '4a352a', nail: 'ecc9b8', tooth: 'f6f2e6', cartilage: 'bcd0d4', sinus: 'c9b899', bone: 'e6dabf', capsule: 'd6d0bd', fat: 'e8cf7a', ligament: 'd9cfb2', fascia: 'd8d4c6', bursa: '9fc3cc', sheath: 'b5cdd1', tendon: 'e4dcc8', artery: 'c9242b', vein: '3f62b5', pulartery: '5a7cc4', pulvein: 'd8524c', heart: 'a63a33', valve: 'e5cdb5', node: '63a857', lymphorgan: '7a3348', nerve: 'f0c23a', cerebellum: 'c98f83', fluid: '6fb3cc', eye: 'f0efe9', ear: 'd6b27c', tear: 'e6a89a', meninx: 'd9cdb8', choroid: 'b5484a', tract: 'efe6d2', stem: 'd9b48f', nucleus: 'b9806a', membrane: 'ead2b0' };
const ORG = [[/Liver|liver/, '7d2f25'], [/Gallbladder|Bile/, '5d8a3c'], [/Stomach/, 'd48773'], [/Duodenum/, 'd99a6c'], [/Jejunum/, 'e2a58f'], [/colon|taenia|appendix/i, 'c77f68'], [/Oesoph/, 'c27567'], [/pancrea/i, 'e0b674'], [/Kidney/, '8c3b31'], [/Renal pelvis|Ureter|Urethra/, 'e0be8a'], [/bladder/, 'dba67f'], [/Suprarenal/, 'd8a340'], [/lung$/, 'dc9ba0'], [/bronch|Trachea/i, 'c9d4d2'], [/Thyroid/, 'b04a41'], [/arathyroid/, 'd9a24e'], [/hypophysis|Pineal/, 'd98f5f'], [/arotid|andibular|ublingual/, 'e1b78c'], [/Tongue/, 'c9655f'], [/Gingiva|palate|pharynx|Mucosa/, 'd27d78'], [/Epiglottis/, 'e3cfae'], [/Testis|Epididymis|eminal|Ductus|jacul|Prostate/, 'd9b394'], [/Corpus|Glans/, 'cf9482']];
const lobe = n => /central(?! )|entral gyrus|entral sulcus/.test(n) ? 'dbb39f' : /frontal|Orbit|orbital|Olfactory|Straight|opercular|Triangular/i.test(n) ? 'd9a9a0' : /temporal|collateral|fusiform/i.test(n) ? 'd6b48f' : /occipital|Cuneus|Calcarine|Lingual|Lunate/i.test(n) ? 'c49aa8' : /pariet|angular|marginal|Precuneus/i.test(n) ? 'c9b3a0' : 'd4a795';
function shade(hex, n, amt) { let h = 7; for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0; const f = 1 + (((h % 5) - 2) / 2) * amt; return [0, 2, 4].map(i => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * f))).toString(16).padStart(2, '0')).join(''); }
function colour(k, n) { if (k === 'muscle') return shade('a9443a', n, 0.16); if (k === 'cortex') return shade(lobe(n), n, 0.05); if (/^Pleura/.test(n)) return 'e6b3b0'; if (k === 'organ') return (ORG.find(([r]) => r.test(n)) || [0, 'cf8f7c'])[1]; if (k === 'eye') return /Iris/.test(n) ? '4d7f8f' : /Retina/.test(n) ? 'd98a5a' : /Cornea|Lens|Anterior|Vitreous/.test(n) ? 'bcdde6' : COL.eye; if (/Spleen/.test(n)) return '74303f'; if (/thymus/.test(n)) return 'dba58f'; if (/tonsil/i.test(n) && k === 'lymphorgan') return 'd07f76'; return COL[k]; }
function region(c, dx) {
  const x = Math.abs(c[0]), y = c[1]; if (x < 0.05 && y > 0.7 && y < 0.9) return 'Pelvis and hip';
  if (x > 0.2 && y < 0.86) return 'Hand'; if (x > 0.135 && y > 0.86 && y < 1.13) return 'Forearm'; if (x > 0.13 && y >= 1.13 && y < 1.4 && dx < 0.25) return 'Shoulder and arm';
  if (y > 1.52) return 'Head'; if (y > 1.425) return 'Neck'; if (y > 1.215) return 'Chest and upper back'; if (y > 1.02) return 'Abdomen and lower back'; if (y > 0.83) return 'Pelvis and hip'; if (y > 0.52) return 'Thigh'; if (y > 0.42) return 'Knee'; if (y > 0.1) return 'Lower leg'; return 'Foot';
}
const DOES = { artery: 'Carries oxygen-rich blood from the heart to the tissues it supplies.', vein: 'Returns used blood towards the heart.', pulartery: 'Carries used blood to one part of the lung, where it picks up oxygen.', pulvein: 'Carries oxygen-rich blood from the lung back to the left atrium of the heart.', nerve: 'Carries signals between the brain or spinal cord and the body.', bone: 'Gives support and protection, and gives muscles something to pull on.', cartilage: 'Gives smooth, flexible support.', ligament: 'Holds neighbouring bones or tissues together and limits unwanted movement.', capsule: 'Encloses the joint and keeps its lubricating fluid inside.', tendon: 'Passes the pull of muscle on to bone.', fascia: 'Wraps and separates muscles so that they slide past each other.', bursa: 'A small fluid-filled cushion that reduces friction where tendons, skin or muscles move over bone.', sheath: 'A slippery sleeve that lets tendons glide without rubbing.', node: 'Filters lymph fluid and helps immune cells find germs.', cortex: /sulcus|fissure/i, tract: 'Carries nerve signals between parts of the brain and spinal cord.', nucleus: 'A cluster of nerve cells that processes signals.', cerebellum: 'Helps to coordinate movement, balance and timing.', muscle: 'Moves or steadies the nearby bones and soft tissues.', meninx: 'Protects and supports the brain and spinal cord.', fluid: 'A space filled with the clear fluid that cushions the brain and spinal cord.', sinus: 'An air-filled space that lightens the skull and warms the air you breathe.', fat: 'Fills space and cushions the joint.', eye: 'Part of the eye, which turns light into nerve signals.', tear: 'Drains tears from the eye into the nose.', organ: 'Part of the internal organs.', membrane: 'A thin sheet that holds organs in place and carries their vessels.', valve: 'Keeps blood flowing one way through the heart.', tooth: 'Breaks up food.', stem: 'Links the brain with the spinal cord.', ear: 'Part of the ear, used for hearing or balance.' };
const lc = s => s[0].toLowerCase() + s.slice(1);
function fallback(k, n, reg) { // plain description for structures that the source atlas does not describe
  const where = lc(reg), of = n.match(/ of (.+)$/)?.[1], A = /^[AEIOU]/i.test(KIND[k]) ? 'An' : 'A'; let m;
  if (/^Unnamed/.test(n)) return 'This vessel has no name in the source atlas, so only its type and position are shown here.';
  if (m = n.match(/^Nucleus pulposus (\w+)-(\w+)/)) return `The soft, gel-like core of the disc between vertebrae ${m[1]} and ${m[2]}.`;
  if (m = n.match(/^Costal cartilage of (\w+) rib/)) return `The bar of cartilage that carries the ${m[1]} rib forwards towards the breastbone.`;
  if (/segmental artery of (left|right) lung|lobar artery|lingular artery/i.test(n)) return `A branch of the ${/left/.test(n) ? 'left' : 'right'} pulmonary artery that follows the airway into this part of the lung.`;
  if (k === 'pulvein') return `One of the veins that drain the ${/left/i.test(n) ? 'left' : 'right'} lung.`;
  if (/^Intrarenal/.test(n)) return `The fine ${/veins/.test(n) ? 'veins' : 'arteries'} that branch inside the kidney, around its filtering units.`;
  if (k === 'cortex') return /sulcus|ramus/i.test(n) ? 'A groove on the surface of the brain. Grooves let a large sheet of cortex fold into the skull.' : 'A fold on the surface of the brain, made of grey matter.';
  if (k === 'node') return `A group of lymph nodes in the ${where}.`;
  if (k === 'muscle') return `A muscle in the ${where}.`;
  if (k === 'nerve') return of ? `A nerve branch in the ${where}. Its name tells you what it belongs to: ${of}.` : `A nerve in the ${where}.`;
  if (k === 'artery' || k === 'vein') return of && /branch/i.test(n) ? `A branch of the ${lc(of)}, in the ${where}.` : `${A} ${KIND[k].toLowerCase()} in the ${where}.`;
  if (k === 'bursa' || k === 'sheath' || k === 'capsule' || k === 'fascia') return `Found in the ${where}. ${of ? 'It belongs to the ' + lc(of) + '.' : ''}`.trim();
  return `${A} ${lc(KIND[k])} in the ${where}.`;
}
const farBuf = []; let farOff = 0;
const PRE = ['skin', 'muscular', 'skeletal', 'visceral', 'cardiovascular', 'nervous', 'joints', 'lymphatic'], out = { systems: {}, parts: [] }, text = {}; let st = { def: 0, gen: 0, mus: 0, fact: 0 }; const noMus = new Set();
for (const s of PRE) {
  const d = rd(`build/${s}.json`); out.systems[s] = { gz: d.gz, geoms: d.geoms, far: d.far.map(([o, ...r]) => [o + farOff, ...r]) }; { const b = fs.readFileSync(path.join(root, 'build', s + '.far')); farBuf.push(b); farOff += b.length; }
  for (const p of d.parts) {
    const m = p.n.match(/^(.*?)\.(l|r)$/), base = (m ? m[1] : p.n), side = m?.[2] || ''; let n = pretty(base); if (s === 'skin') n = { 'k:skin': 'Skin', 'k:hair': 'Hair' }[p.mat] || 'Nails';
    const k = kind(s, p.mat, n), g = d.geoms[p.g], a = [9, 9, 9], b = [-9, -9, -9];
    for (const x of [g[3], g[6]]) for (const y of [g[4], g[7]]) for (const z of [g[5], g[8]]) for (let i = 0; i < 3; i++) { const v = p.m[i] * x + p.m[4 + i] * y + p.m[8 + i] * z + p.m[12 + i]; a[i] = Math.min(a[i], v); b[i] = Math.max(b[i], v); }
    const c = a.map((v, i) => (v + b[i]) / 2), reg = s === 'skin' ? 'Whole body' : b[1] - a[1] > 0.75 ? 'Whole body' : region(c, b[0] - a[0]);
    const sys = ['fascia', 'bursa', 'sheath'].includes(k) ? 'fascia' : s;
    out.parts.push([n, s, sys, p.g, k, colour(k, n), side, reg, p.m.every((v, i) => v === [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1][i]) ? 0 : p.m.filter((_, i) => i % 4 !== 3), a.map(v => +v.toFixed(4)), b.map(v => +v.toFixed(4))]);
    if (!text[n]) {
      const t = text[n] = {}, f = facts.find(([r]) => r.test(n)), mu = muscles.get(base); const la = lex[base]?.la; if (la && la.toLowerCase() !== n.toLowerCase()) t.la = la;
      if (defs[base]) { const [x, u] = clean(defs[base]); if (x.length > 25) { t.a = x; if (u) t.w = u; st.def++; } }
      if (!t.a) { t.a = s === 'skin' ? { Skin: 'The outer covering of the body, made of a thin outer layer (epidermis) over a thicker, living layer (dermis).', Hair: 'Threads of a tough protein called keratin that grow from follicles in the skin.', Nails: 'Hard plates of keratin at the ends of the fingers and toes.' }[n] : fallback(k, n, reg); t.g = 1; st.gen++; }
      if (mu) { t.m = mu; st.mus++; } else if (k === 'muscle') noMus.add(n);
      if (f) { t.d = f[1]; t.k = f[2]; st.fact++; } else if (mu) t.d = mu[3] + '.'; else t.d = k === 'cortex' ? (/sulcus|ramus/i.test(n) ? 'Marks the border between neighbouring folds of the brain.' : 'Part of the cortex, where thinking, sensing and movement are processed.') : DOES[k] || '';
    }
  }
}
const fz = gzipSync(Buffer.concat(farBuf), { level: 9 }); fs.writeFileSync(path.join(root, 'web/data/far.bin'), fz); out.far = fz.length; out.kinds = KIND; fs.writeFileSync(path.join(root, 'web/data/atlas.json'), JSON.stringify(out)); fs.writeFileSync(path.join(root, 'web/data/text.json'), JSON.stringify(text));
const miss = Object.entries(text).filter(([, t]) => !t.a || !t.d).map(([n]) => n); const keys = new Set(rd('source-data/systems.json').muscular.map(x => x.replace(/\.(l|r)$/, '')));
console.log('parts', out.parts.length, 'names', Object.keys(text).length, st, '\nno text:', miss, '\nmuscle rows that match nothing:', [...muscles.keys()].filter(k => !keys.has(k)), '\nmuscles without table:', [...noMus].join('; '));
const rc = {}; for (const p of out.parts) { const r = rc[p[7]] ||= {}; r[p[2]] = (r[p[2]] || 0) + 1; } console.log(rc); console.log('unused facts:', facts.filter(([r]) => !Object.keys(text).some(n => r.test(n))).map(([r]) => r.source.slice(4, 50)));

if (process.argv[2] === '-v') for (const [r, d] of facts) console.log(d.slice(0, 44), '<=', Object.keys(text).filter(n => text[n].d === d).join('; ').slice(0, 330));
