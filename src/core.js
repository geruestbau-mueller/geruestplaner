const T = THREE, $ = id => document.getElementById(id), f2 = GP.f2;
// ---------- data pipeline ----------
function utm32(lat, lon) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const phi = lat * Math.PI / 180, lam = lon * Math.PI / 180, lam0 = 9 * Math.PI / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), Tt = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lam0);
  const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
  return [500000 + k0 * N * (A + (1 - Tt + C) * A ** 3 / 6 + (5 - 18 * Tt + Tt * Tt + 72 * C - 58 * ep2) * A ** 5 / 120),
    k0 * (M + N * Math.tan(phi) * (A * A / 2 + (5 - Tt + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * Tt + Tt * Tt + 600 * C - 330 * ep2) * A ** 6 / 720))];
}
function lzw(src) {
  const out = []; let dict, next, width, bit = 0;
  const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict[i] = [i]; dict[256] = []; dict[257] = []; next = 258; width = 9; };
  const read = () => { let v = 0; for (let i = 0; i < width; i++) { v = (v << 1) | ((src[bit >> 3] >> (7 - (bit & 7))) & 1); bit++; } return v; };
  reset(); let prev = null;
  while (bit + width <= src.length * 8) { const c = read(); if (c === 257) break; if (c === 256) { reset(); prev = null; continue; }
    let e; if (c < next && dict[c]) e = dict[c]; else if (c === next && prev) e = prev.concat([prev[0]]); else break;
    for (const b of e) out.push(b); if (prev) { dict[next++] = prev.concat([e[0]]); if (next + 1 >= (1 << width) && width < 12) width++; } prev = e; }
  return new Uint8Array(out);
}
async function wcs(svc, cov, x0, y0, n) {
  const u = `https://www.wcs.nrw.de/geobasis/${svc}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=${cov}&FORMAT=image/tiff&SUBSET=x(${x0},${x0 + n})&SUBSET=y(${y0},${y0 + n})`;
  const buf = await (await fetch(u)).arrayBuffer(); const dv = new DataView(buf);
  const ifd = dv.getUint32(4, true), cnt = dv.getUint16(ifd, true), Tg = {};
  for (let i = 0; i < cnt; i++) { const e = ifd + 2 + i * 12, t = dv.getUint16(e, true), ty = dv.getUint16(e + 2, true), c = dv.getUint32(e + 4, true), sz = ty === 3 ? 2 : 4;
    const off = c * sz > 4 ? dv.getUint32(e + 8, true) : e + 8; const v = []; for (let k = 0; k < c && k < 256; k++) v.push(ty === 3 ? dv.getUint16(off + 2 * k, true) : dv.getUint32(off + 4 * k, true)); Tg[t] = v; }
  const parts = []; for (let s = 0; s < Tg[273].length; s++) { let b = new Uint8Array(buf, Tg[273][s], Tg[279][s]); if (Tg[259][0] === 5) b = lzw(b); parts.push(b); }
  const all = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  const w = Tg[256][0], h = Tg[257][0];
  return { x0, y1: y0 + n, cell: n / w, w, h, f: new Float32Array(all.buffer.slice(0, w * h * 4)) };
}
const posList = el => { const a = el.textContent.trim().split(/\s+/).map(Number), p = []; for (let i = 0; i < a.length; i += 3) p.push([a[i], a[i + 1], a[i + 2]]); return p; };
const tileCache = {};
async function loadTile(name) {
  if (tileCache[name]) return tileCache[name];
  const r = await fetch(`https://www.opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/lod2_gml/${name}`);
  if (!r.ok) throw new Error('Kachel ' + name + ' nicht verfügbar (' + r.status + ')');
  const txt = await r.text(); const doc = new DOMParser().parseFromString(txt, 'application/xml'); const out = [];
  for (const b of doc.getElementsByTagNameNS('*', 'Building')) {
    if (b.parentNode.localName === 'consistsOfBuildingPart') continue;
    const grounds = [...b.getElementsByTagNameNS('*', 'GroundSurface')].map(g => [...g.getElementsByTagNameNS('*', 'posList')].map(posList)).flat();
    if (!grounds.length) continue;
    const roofs = [...b.getElementsByTagNameNS('*', 'RoofSurface')].map(g => [...g.getElementsByTagNameNS('*', 'posList')].map(posList)).flat();
    const mh = b.getElementsByTagNameNS('*', 'measuredHeight')[0];
    let akt = null; for (const s of b.getElementsByTagNameNS('*', 'stringAttribute')) if (s.getAttribute('name') === 'Grundrissaktualitaet') akt = s.textContent.trim();
    const areaOf = g => { let A = 0; for (let i = 0; i < g.length - 1; i++) A += g[i][0] * g[i + 1][1] - g[i + 1][0] * g[i][1]; return Math.abs(A / 2); };
    const main = grounds.reduce((a, g) => (areaOf(g) > areaOf(a) ? g : a));
    const cx = main.reduce((s, p) => s + p[0], 0) / main.length, cy = main.reduce((s, p) => s + p[1], 0) / main.length;
    const rts = {}; for (const r of b.getElementsByTagNameNS('*', 'roofType')) { const v = r.textContent.trim(); rts[v] = (rts[v] || 0) + 1; }
    const roofType = Object.keys(rts).sort((a, c) => rts[c] - rts[a])[0] || null;
    out.push({ roofType, ground: main, grounds, roofs, h: mh ? +mh.textContent : null, base: Math.min(...grounds.flat().map(p => p[2])), cx, cy, parts: grounds.length, akt });
  }
  return (tileCache[name] = { bytes: txt.length, buildings: out });
}
const PHOTON = q => `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lang=de&limit=7&lat=50.94&lon=7.1&bbox=5.85,50.32,9.47,52.54&layer=house&layer=street`;
const adrText = p => [[p.street || p.name, p.housenumber].filter(Boolean).join(' '), [p.postcode, p.city || p.district].filter(Boolean).join(' ')].filter(Boolean).join(', ');
async function fetchRaw(address, log, picked) {
  const t0 = performance.now(); let tA = t0; const step = (k, extra = '') => { const x = performance.now(); log(k, Math.round(x - tA), extra); tA = x; };
  let hit = picked;
  if (!hit) { const j = await (await fetch(PHOTON(address))).json(); const f = (j.features || []).filter(f => f.properties.state === 'Nordrhein-Westfalen')[0] || (j.features || [])[0];
    if (!f) throw new Error('Adresse nicht gefunden.'); hit = { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], hn: f.properties.housenumber, text: adrText(f.properties) }; }
  const [E, N] = utm32(+hit.lat, +hit.lon);
  if (E < 278000 || E > 536000 || N < 5560000 || N > 5828000) throw new Error('Adresse liegt außerhalb von NRW, dafür gibt es diese Daten nicht.');
  step('Adresse gefunden', (hit.text || '') + (hit.hn ? '' : ' · ohne Hausnummer'));
  const g = [{ display_name: hit.text || address }];
  const tile = `LoD2_32_${Math.floor(E / 1000)}_${Math.floor(N / 1000)}_1_NW.gml`;
  const tl = await loadTile(tile); step('Gebäudemodell geladen', (tl.bytes / 1e6).toFixed(0) + ' MB');
  const inP = (x, y, poly) => GP.inPoly(x, y, poly.map(p => [p[0], p[1]]));
  let target = tl.buildings.find(b => b.grounds.some(gr => inP(E, N, gr))), dist = 0;
  if (!target) { let best = null; for (const b of tl.buildings) { const d = Math.hypot(b.cx - E, b.cy - N); if (d < 40 && (!best || d < best.d)) best = { b, d }; } if (!best) throw new Error('Am Adresspunkt steht laut Gebäudemodell kein Gebäude.'); target = best.b; dist = best.d; }
  const others = tl.buildings.filter(b => b !== target && Math.hypot(b.cx - target.cx, b.cy - target.cy) < 55);
  step('Gebäude gefunden', `${target.parts > 1 ? target.parts + ' Teile, ' : ''}${f2(target.h || 0)} m hoch`);
  const xs = target.ground.map(p => p[0]), ys = target.ground.map(p => p[1]);
  const half = Math.min(45, Math.max(28, (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys)) / 2 + 22));
  const x0 = Math.floor(target.cx - half), y0 = Math.floor(target.cy - half), n = Math.ceil(half * 2);
  const xs0 = target.ground.map(p => p[0]), ys0 = target.ground.map(p => p[1]), nx0 = Math.floor(Math.min(...xs0)) - 3, ny0 = Math.floor(Math.min(...ys0)) - 3, nn = Math.ceil(Math.max(Math.max(...xs0) - nx0, Math.max(...ys0) - ny0)) + 3;
  const [dgm, dom, ndom] = await Promise.all([wcs('wcs_nw_dgm', 'nw_dgm', x0, y0, n), wcs('wcs_nw_dom', 'nw_dom', x0, y0, n), wcs('wcs_nw_ndom', 'nw_ndom', nx0, ny0, nn).catch(() => null)]); // nDOM 0,5 m (Höhe über Gelände) nur über dem Haus
  step('Gelände und Oberfläche', `${n} × ${n} m`);
  let dop = null;
  try { const u = `https://www.wms.nrw.de/geobasis/wms_nw_dop?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=nw_dop_rgb&STYLES=&CRS=EPSG:25832&BBOX=${x0},${y0},${x0 + n},${y0 + n}&WIDTH=1024&HEIGHT=1024&FORMAT=image/jpeg`;
    const blob = await (await fetch(u)).blob(); dop = { url: URL.createObjectURL(blob), x0, y0, n };
    try { const bmp = await createImageBitmap(blob), S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S; const cx = cv.getContext('2d'); cx.drawImage(bmp, 0, 0, S, S); dop.px = cx.getImageData(0, 0, S, S).data; dop.S = S; } catch (e) { }
    step('Luftbild geladen'); } catch (e) { step('Luftbild fehlt'); }
  // greenness of the aerial photo around a point (excess green, ~1.5 m radius); null if no photo
  const green = (Ex, Ny) => { if (!dop || !dop.px) return null; const S = dop.S, k = S / n, ci = (Ex - x0) * k, cj = (y0 + n - Ny) * k, r = Math.max(1, Math.round(1.5 * k)); let s = 0, c = 0;
    for (let j = Math.round(cj) - r; j <= Math.round(cj) + r; j++) for (let i = Math.round(ci) - r; i <= Math.round(ci) + r; i++) { if (i < 0 || j < 0 || i >= S || j >= S) continue; const q = (j * S + i) * 4, R = dop.px[q], G = dop.px[q + 1], B = dop.px[q + 2]; s += (2 * G - R - B) / (R + G + B + 1); c++; }
    return c ? s / c : null; };
  // trees: surface higher than 3.5 m above terrain, outside buildings, local maxima
  const blds = [target, ...tl.buildings.filter(b => Math.abs(b.cx - target.cx) < half + 20 && Math.abs(b.cy - target.cy) < half + 20)];
  const W = dgm.w, H = dgm.h, cand = [];
  for (let j = 2; j < H - 2; j++) for (let i = 2; i < W - 2; i++) { const h = dom.f[j * W + i] - dgm.f[j * W + i]; if (h < 3.5) continue;
    let peak = true; for (let dj = -2; dj <= 2 && peak; dj++) for (let di = -2; di <= 2; di++) { if ((dom.f[(j + dj) * W + i + di] - dgm.f[(j + dj) * W + i + di]) > h) { peak = false; break; } }
    if (!peak) continue; const Ex = x0 + (i + 0.5) * dgm.cell, Ny = y0 + n - (j + 0.5) * dgm.cell;
    if (blds.some(b => b.grounds.some(gr => inP(Ex, Ny, gr)))) continue; const gv = green(Ex, Ny); if (gv !== null && gv < 0.06) continue; cand.push([Ex, Ny, h]); }
  cand.sort((a, b) => b[2] - a[2]); const trees = []; for (const c of cand) { if (trees.every(t => Math.hypot(t[0] - c[0], t[1] - c[1]) > 3)) trees.push(c); if (trees.length >= 30) break; }
  // LoD2-Dächer gegen das Oberflächenmodell prüfen (Bäume über dem Dach landen sonst als Spitzdach im 3D-Modell): steht laut 3D-Modell ein Dach deutlich höher als die gemessene Oberfläche, ist das Modell falsch → flach auf gemessener Höhe
  let korr = 0;
  for (const b of others) { const zs = [];
    for (const gr of b.grounds) { const xs = gr.map(p => p[0]), ys = gr.map(p => p[1]);
      for (let Ex = Math.ceil(Math.min(...xs)) + 0.5; Ex < Math.max(...xs); Ex += 1) for (let Ny = Math.ceil(Math.min(...ys)) + 0.5; Ny < Math.max(...ys); Ny += 1) {
        if (!inP(Ex, Ny, gr)) continue; const i = Math.floor((Ex - x0) / dom.cell), j = Math.floor((y0 + n - Ny) / dom.cell); if (i < 0 || j < 0 || i >= dom.w || j >= dom.h) continue; const gv = green(Ex, Ny); if (gv !== null && gv >= 0.06) continue; zs.push(dom.f[j * dom.w + i]); } } // grüne Zellen = Baumkrone über dem Dach, nicht mitzählen
    if (zs.length < 4) continue; zs.sort((a, c) => a - c); const p90 = zs[Math.floor(zs.length * 0.9)], med = zs[Math.floor(zs.length / 2)];
    const rmax = Math.max(...b.roofs.flat().map(p => p[2]));
    if (rmax - p90 > 1.5 && p90 > b.base + 1.8) { b.roofs = b.grounds.map(gr => gr.map(p => [p[0], p[1], med])); b.roofType = '1000'; b.h = med - b.base; b.korr = true; korr++; } }
  const total = (performance.now() - t0) / 1000;
  return { address, display: g[0].display_name, lat: +hit.lat, lon: +hit.lon, point: [E, N], target, others, dgm, dom, dop, greenAt: green, trees, dist, korr, ndom, parts: target.parts, total, nearEdge: (E % 1000 < 45 || E % 1000 > 955 || N % 1000 < 45 || N % 1000 > 955) };
}
// ---------- 3D ----------
const stage = $('stage'); let renderer, scene, cam, ctl, root = null, scafRoot = null, tags = [], lifts = [], kol = null, levelsAll = [];
function init3d() {
  renderer = new T.WebGLRenderer({ antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; stage.prepend(renderer.domElement);
  scene = new T.Scene(); scene.fog = new T.Fog(0xe9edf0, 90, 200);
  cam = new T.PerspectiveCamera(38, 1, 0.1, 500); ctl = new T.OrbitControls(cam, renderer.domElement); ctl.enableDamping = true; ctl.maxPolarAngle = Math.PI * 0.495; ctl.minDistance = 6; ctl.maxDistance = 140;
  scene.add(new T.HemisphereLight(0xffffff, 0x8a8f7a, 0.8)); const sun = new T.DirectionalLight(0xfff4e0, 0.8); sun.position.set(-25, 45, 30); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 150 }); sun.shadow.bias = -0.0006; scene.add(sun, sun.target);
  const size = () => { const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  new ResizeObserver(size).observe(stage); size();
  const v = new T.Vector3();
  const loop = now => { requestAnimationFrame(loop);
    if (tween) { const k = Math.min(1, (now - tween.st) / tween.dur), e = k < .5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2; cam.position.lerpVectors(tween.p0, tween.p1, e); ctl.target.lerpVectors(tween.t0, tween.t1, e); if (k >= 1) tween = null; }
    ctl.autoRotate = spinning; ctl.autoRotateSpeed = 1.6; ctl.update(); renderer.render(scene, cam);
    const w = stage.clientWidth, h = stage.clientHeight;
    for (const t of tags) { if (t.el.hidden) continue; const back = t.n && ((cam.position.x - t.p[0]) * t.n[0] + (cam.position.z - t.p[2]) * t.n[1]) < 0 && cam.position.y - t.p[1] < 25; v.set(...t.p).project(cam); const vis = !back && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05; t.el.style.display = vis ? '' : 'none'; if (vis) { t.el.style.left = ((v.x + 1) / 2 * w) + 'px'; t.el.style.top = ((1 - v.y) / 2 * h) + 'px'; } } };
  requestAnimationFrame(loop);
}
let DETAIL = false, HAUS_AUS = false;
function hausZeigen() { if (root) root.traverse(o => { if (o.userData && o.userData.haus) o.visible = !HAUS_AUS; }); }
let tween = null, spinning = false, STIL_INIT = false, STIL_DONE = false;
const BAEUME = (() => { try { return new URLSearchParams(location.search).get('baeume') === '1'; } catch (e) { return false; } })(); // Bäume nur mit ?baeume=1 zeichnen; der Hinweis „Bäume am Gerüst“ bleibt
const M = (c, o = {}) => new T.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.8 }, o));
const mat = { wall: M(0xf3efe6, { side: T.DoubleSide }), nb: M(0xe4e1da, { side: T.DoubleSide }), nbRoof: M(0x8d7a70, { side: T.DoubleSide }), roof: M(0x50565c, { side: T.DoubleSide }),
  steel: M(0x9aa3ab, { metalness: 0.55, roughness: 0.42 }), deck: M(0xc8102e, { roughness: 0.6 }), toe: M(0xa50d25), hatch: M(0x3b4650), ladder: M(0xffc400), anchor: M(0x2f6fd0), warn: M(0x8a3ffc, { emissive: 0x2a0a60 }),
  chim: M(0x8a4b3c), stair: M(0xb9c0c7, { metalness: 0.4, roughness: 0.5 }), stairRail: M(0xffc400), endpost: M(0x5d666e, { metalness: 0.5, roughness: 0.45 }), trunk: M(0x6b4b33), claw: M(0x3d4349, { metalness: 0.5, roughness: 0.5 }), leaf: M(0x5f8f3e), leaf2: M(0x4f7d35) };
// ---------- Darstellungsstil (Vorschläge 16.12.2026): ?stil=heute | luftbild | realistisch | modell ----------
const STIL = (() => { try { const v = new URLSearchParams(location.search).get('stil'); return ['heute', 'luftbild', 'realistisch', 'modell'].includes(v) ? v : 'heute'; } catch (e) { return 'heute'; } })();
const putzTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#efe9dd'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) { const v = 205 + Math.random() * 40 | 0; g.fillStyle = `rgba(${v},${v - 6},${v - 18},0.18)`; g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5); }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; return t; })();
function stilAnwenden() {
  if (STIL === 'realistisch') { renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95; scene.children.forEach(l => { if (l.isHemisphereLight) l.intensity = 0.45; if (l.isDirectionalLight) l.intensity = 1.25; }); renderer.outputEncoding = T.sRGBEncoding;
    mat.wall = new T.MeshStandardMaterial({ map: putzTex, roughness: 0.95, side: T.DoubleSide }); mat.nb = new T.MeshStandardMaterial({ map: putzTex, color: 0xe6e1d8, roughness: 0.95, side: T.DoubleSide });
    mat.steel = M(0xc3c9ce, { metalness: 0.75, roughness: 0.35 }); mat.endpost = mat.steel; mat.trunk = M(0x5a4030, { roughness: 1 }); mat.leaf = M(0x2b5a1f, { roughness: 0.9 }); mat.leaf2 = M(0x224a18, { roughness: 0.9 }); mat.deck = M(0xc8102e, { roughness: 0.6 }); mat.toe = M(0xa50d25);
    const seen = new Set(); for (const k in mat) { const m = mat[k]; if (m && m.color && !m.map && !seen.has(m)) { seen.add(m); m.color.convertSRGBToLinear(); } } netMat.color.convertSRGBToLinear(); }
  if (STIL === 'modell') { mat.wall = M(0xffffff, { side: T.DoubleSide, roughness: 1 }); mat.nb = M(0xf1f1ef, { side: T.DoubleSide, roughness: 1 }); mat.roof = M(0xd9dbdd, { side: T.DoubleSide, roughness: 1 }); mat.nbRoof = M(0xe8e8e6, { side: T.DoubleSide, roughness: 1 });
    mat.steel = M(0x4a5056, { roughness: 0.6 }); mat.endpost = mat.steel; mat.trunk = M(0xcfd3cc); mat.leaf = M(0xc7d4bf, { transparent: true, opacity: 0.85 }); mat.leaf2 = mat.leaf; mat.chim = M(0xcfcfcf); }
}
const deckTex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#b5121f'; g.fillRect(0, 0, 128, 64); g.fillStyle = 'rgba(255,255,255,0.10)'; for (const y of [6, 32, 58]) g.fillRect(0, y - 1, 128, 2);
  g.fillStyle = '#5e0a12'; for (let x = 6; x < 128; x += 16) for (const y of [14, 22, 42, 50]) { g.beginPath(); g.ellipse(x + (y % 16 ? 8 : 0), y, 4.5, 1.6, 0, 0, 6.3); g.fill(); }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t; })();
const toeMat = (() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#a50d25'; g.fillRect(0, 0, 1024, 128); g.fillStyle = '#ffffff'; g.font = '800 70px Archivo, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('GERÜSTBAU MÜLLER', 512, 68); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 8;
  return new T.MeshStandardMaterial({ map: t, roughness: 0.7 }); })();
const deckDetMat = new T.MeshStandardMaterial({ map: deckTex, metalness: 0.35, roughness: 0.55 });
const uvScale = (geo, su, sv) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return geo; };
const netMat = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d'); g.fillStyle = 'rgba(150,200,150,0.28)'; g.fillRect(0, 0, 128, 128); g.strokeStyle = 'rgba(40,95,55,0.95)'; g.lineWidth = 2;
  for (let i = 0; i <= 128; i += 12.8) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); }
  const tx = new T.CanvasTexture(c); tx.wrapS = tx.wrapT = T.RepeatWrapping; tx.anisotropy = 4; return new T.MeshStandardMaterial({ map: tx, transparent: true, side: T.DoubleSide, roughness: 0.95, depthWrite: false }); })();
const netGeo = (w, h) => { const g = new T.PlaneGeometry(w, h), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h); return g; };
const tube = (len, r) => new T.CylinderGeometry(r, r, len, 8);
function bar(a, b, m, parent, r = 0.028) { if (DETAIL) r = r >= 0.028 ? 0.0242 : r >= 0.022 ? 0.017 : r; const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz); if (L < 0.01) return; const o = new T.Mesh(tube(L, r), m);
  o.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(dx / L, dy / L, dz / L)); o.castShadow = true; parent.add(o); }
const add = (geo, m, x, y, z, parent, cast = true) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; parent.add(o); return o; };
function beam(a, b, w, h, m, parent) { const dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz); if (L < 0.01) return; const o = new T.Mesh(new T.BoxGeometry(L, h, w), m);
  o.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); o.rotation.y = -Math.atan2(dz, dx); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; }
function disposeTree(o) { if (!o) return; o.traverse(c => { if (c.geometry) c.geometry.dispose(); }); o.parent && o.parent.remove(o); }
function building(b, F, roofM, wallM, parent, over, dop) {
  const edges = {}; const key = (p, q) => [p, q].map(v => v[0].toFixed(1) + ',' + v[1].toFixed(1)).sort().join('|');
  const ext = [];
  const Z0 = F.Z0; const L = p => { const [X, Z] = F.loc(p[0], p[1]); return [X, Z, p[2] - Z0]; };
  const roofs = b.roofs.length ? b.roofs : b.grounds.map(g => g.map(p => [p[0], p[1], p[2] + (b.h || 3)]));
  for (const poly0 of roofs) { const poly = poly0.slice(0, poly0.length - (Math.hypot(poly0[0][0] - poly0[poly0.length - 1][0], poly0[0][1] - poly0[poly0.length - 1][1]) < 0.01 ? 1 : 0)).map(L); if (poly.length < 3) continue;
    let tris; try { tris = T.ShapeUtils.triangulateShape(poly.map(p => new T.Vector2(p[0], p[1])), []); } catch (e) { continue; }
    const pos = []; for (const t of tris) for (const k of t) { const p = poly[k]; pos.push(p[0], p[2], p[1]); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    if (dop) { const uvs = []; for (const t of tris) for (const k of t) { const w = poly0[k]; uvs.push((w[0] - dop.x0) / dop.n, (w[1] - dop.y0) / dop.n); } g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2)); }
    g.computeVertexNormals(); const m = new T.Mesh(g, roofM); m.castShadow = true; m.receiveShadow = true; m.userData.haus = 1; parent.add(m);
    const pl = GP.planeOf(poly.map(p => [p[0], p[1], p[2]])), p2 = poly.map(p => [p[0], p[1]]);
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; const k = key(p, q); (edges[k] = edges[k] || []).push([p, q, pl, p2]); } }
  // roof overhang (not in LoD2): extend each outer roof edge outward along its own roof plane
  if (over) { const pos = [], byV = {};
    for (const k in edges) { if (edges[k].length > 1) continue; const [p, q, pl, p2] = edges[k][0]; const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz); if (L < 0.3) continue;
      let n = [dz / L, -dx / L]; const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; if (GP.inPoly(m[0] + n[0] * 0.1, m[1] + n[1] * 0.1, p2)) n = [-n[0], -n[1]];
      const g = pl(m[0] + n[0], m[1] + n[1]) - pl(m[0], m[1]); if (Math.abs(g) < 0.05 && Math.abs(q[2] - p[2]) < 0.05) continue; // flat roof: no overhang
      const d = (Math.abs(q[2] - p[2]) < 0.15 && g < 0) ? over.eave : over.verge;
      const P = [p[0] + n[0] * d, p[1] + n[1] * d], Q = [q[0] + n[0] * d, q[1] + n[1] * d]; const py = pl(...P), qy = pl(...Q);
      pos.push(p[0], p[2], p[1], q[0], q[2], q[1], Q[0], qy, Q[1], p[0], p[2], p[1], Q[0], qy, Q[1], P[0], py, P[1]);
      for (const [v, w] of [[p, P], [q, Q]]) { const kv = v[0].toFixed(1) + ',' + v[1].toFixed(1); (byV[kv] = byV[kv] || []).push([v, w, pl]); } }
    for (const kv in byV) { const a = byV[kv]; if (a.length !== 2) continue; const v = a[0][0], w1 = a[0][1], w2 = a[1][1]; const c = [w1[0] + w2[0] - v[0], w1[1] + w2[1] - v[1]]; const cy = Math.min(a[0][2](...c), a[1][2](...c));
      pos.push(v[0], v[2], v[1], w1[0], a[0][2](...w1), w1[1], c[0], cy, c[1], v[0], v[2], v[1], c[0], cy, c[1], w2[0], a[1][2](...w2), w2[1]); }
    if (pos.length) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      if (dop) { const uvs = []; for (let i = 0; i < pos.length; i += 3) { const [E, N] = F.world(pos[i], pos[i + 2]); uvs.push((E - dop.x0) / dop.n, (N - dop.y0) / dop.n); } g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2)); }
      g.computeVertexNormals(); const m = new T.Mesh(g, roofM); m.castShadow = true; m.receiveShadow = true; m.userData.haus = 1; parent.add(m); } }
  const pos = [], y0 = b.base - Z0 - 2; for (const k in edges) { if (edges[k].length > 1) continue; const [p, q] = edges[k][0];
    pos.push(p[0], y0, p[1], q[0], y0, q[1], q[0], q[2], q[1], p[0], y0, p[1], q[0], q[2], q[1], p[0], p[2], p[1]); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  { const uv = []; for (let i = 0; i < pos.length; i += 18) { const L2 = Math.hypot(pos[i + 3] - pos[i], pos[i + 5] - pos[i + 2]) / 3, h0 = pos[i + 1] / 3; uv.push(0, h0, L2, h0, L2, pos[i + 7] / 3, 0, h0, L2, pos[i + 7] / 3, 0, pos[i + 16] / 3); } g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); }
  g.computeVertexNormals(); const m = new T.Mesh(g, wallM); m.castShadow = true; m.receiveShadow = true; m.userData.haus = 1; parent.add(m);
}
function buildScene(raw, model) {
  disposeTree(root); root = new T.Group(); scene.add(root);
  const F = model.F, gS = GP.sampler(raw.dgm);
  // terrain with aerial photo
  const R = raw.dgm.w * raw.dgm.cell / 2 - 2, seg = 120; const g = new T.PlaneGeometry(2 * R, 2 * R, seg, seg); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv; const cE = raw.dgm.x0 + raw.dgm.w * raw.dgm.cell / 2, cN = raw.dgm.y1 - raw.dgm.h * raw.dgm.cell / 2; const [cX, cZ] = F.loc(cE, cN);
  for (let i = 0; i < p.count; i++) { const X = p.getX(i) + cX, Z = p.getZ(i) + cZ; p.setX(i, X); p.setZ(i, Z); const [E, N] = F.world(X, Z); p.setY(i, gS(E, N) - F.Z0 - 0.03);
    if (raw.dop) uv.setXY(i, (E - raw.dop.x0) / raw.dop.n, (N - raw.dop.y0) / raw.dop.n); }
  g.computeVertexNormals(); const gm = M(0x8db065); if (raw.dop) { const tx = new T.TextureLoader().load(raw.dop.url); tx.encoding = T.sRGBEncoding; gm.map = tx; gm.color.set(0xffffff); }
  const tm = new T.Mesh(g, gm); tm.receiveShadow = true; root.add(tm);
  if (!STIL_DONE) { stilAnwenden(); STIL_DONE = true; }
  let roofT = mat.roof, roofN = mat.nbRoof, dopR = null;
  if (raw.dop && (STIL === 'luftbild' || STIL === 'realistisch')) { const tx = gm.map; roofT = new T.MeshStandardMaterial({ map: tx, roughness: 0.85, side: T.DoubleSide }); roofN = roofT; dopR = raw.dop;
    if (STIL === 'realistisch') { const kontrast = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = pow(diffuseColor.rgb, vec3(1.45));'); };
      roofT.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n { vec3 c0 = diffuseColor.rgb; float l = dot(c0, vec3(0.299, 0.587, 0.114)); vec3 dk = pow(c0, vec3(1.9)) * 0.75; diffuseColor.rgb = mix(dk, min(c0 * 1.25, vec3(1.0)), smoothstep(0.58, 0.78, l)); }'); }; roofT.color.set(0xffffff); gm.onBeforeCompile = kontrast; gm.color.set(0xd2d2d2); } }
  if (STIL === 'modell' && gm.map) { gm.color.set(0xf4f4f2); gm.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n float lum = dot(diffuseColor.rgb, vec3(0.299,0.587,0.114)); diffuseColor.rgb = mix(vec3(lum), vec3(0.93), 0.55);'); }; }
  building(raw.target, F, roofT, mat.wall, root, model.over, dopR);
  for (const d of model.dormers || []) { const w = d.x1 - d.x0, dd = d.z1 - d.z0, hb = d.top - d.base + 0.4;
    if (d.type === 'Gaube') { add(new T.BoxGeometry(w, hb, dd), mat.wall, (d.x0 + d.x1) / 2, d.base - 0.4 + hb / 2, (d.z0 + d.z1) / 2, root); add(new T.BoxGeometry(w + 0.3, 0.15, dd + 0.3), mat.roof, (d.x0 + d.x1) / 2, d.top + 0.07, (d.z0 + d.z1) / 2, root); }
    else add(new T.BoxGeometry(Math.min(w, 0.8), hb, Math.min(dd, 0.8)), mat.chim, (d.x0 + d.x1) / 2, d.base - 0.4 + hb / 2, (d.z0 + d.z1) / 2, root); }
  for (const o of raw.others) building(o, F, roofN, mat.nb, root, null, dopR);
  root.children.forEach(c => { if (c !== tm) c.userData.haus = 1; });
  for (const [E, N, h] of (BAEUME ? raw.trees.filter(t => t[2] >= 5).slice(0, 10) : [])) { const [X, Z] = F.loc(E, N); /* nur die 10 höchsten Bäume zeichnen, der Hinweis „Bäume am Gerüst“ prüft weiter alle */ const y = gS(E, N) - F.Z0; const r = Math.min(3.2, h * 0.22);
    add(new T.CylinderGeometry(0.16, 0.24, h * 0.45, 8), mat.trunk, X, y + h * 0.22, Z, root);
    if (STIL === 'realistisch') { let sd = Math.abs(Math.sin(E * 12.9898 + N * 78.233)) * 1e4; const rnd = () => (sd = (sd * 9301 + 49297) % 233280) / 233280;
      for (let k = 0; k < 9; k++) { const a = rnd() * 6.28, d = r * (0.2 + rnd() * 0.55), hy = 0.5 + rnd() * 0.42, rr = r * (0.45 + rnd() * 0.35); const o = add(new T.IcosahedronGeometry(rr, 2), rnd() < 0.5 ? mat.leaf : mat.leaf2, X + Math.cos(a) * d, y + h * hy, Z + Math.sin(a) * d, root); o.scale.y = 0.85; } }
    else for (const [dx, dy, dz, k, m] of [[0, 0.66, 0, 1, mat.leaf], [r * .35, 0.55, r * .3, .75, mat.leaf2], [-r * .3, 0.58, -r * .25, .7, mat.leaf2]]) add(new T.IcosahedronGeometry(r * k, 1), m, X + dx, y + h * dy, Z + dz, root); }
  const span = Math.max(...model.fp.map(q => Math.hypot(q[0], q[1])));
  views = { iso: [[-span * 1.4 - 8, span + 10, span * 1.6 + 10], [0, 3, 0]], top: [[0, span * 3 + 16, span * 0.9 + 4], [0, 0, 0]] };
  cam.position.set(...views.iso[0]); ctl.target.set(...views.iso[1]);
}
let views = {};
function buildScaffold(model, kind) {
  disposeTree(scafRoot); scafRoot = new T.Group(); root.add(scafRoot);
  for (const t of tags) t.el.remove(); tags = [];
  levelsAll = [...new Set(model.runs.flatMap(r => r.decks.flat()))].sort((a, b) => a - b);
  lifts = [new T.Group(), ...levelsAll.map(() => new T.Group())]; for (const l of lifts) scafRoot.add(l);
  kol = new T.Group(); scafRoot.add(kol);
  const li = y => 1 + levelsAll.findIndex(L => Math.abs(L - y) < 0.01);
  for (const r of model.runs) {
    const e = r.e, pAt = (s, off) => model.pAt(e, s, off), n = r.fields.length;
    r.std.forEach((st, j) => { if (!st) return;
      for (const lg of st.legs) { const [x, z] = lg.p;
        add(new T.BoxGeometry(0.18, 0.02, 0.18), mat.steel, x, lg.gb + 0.01, z, lifts[0], false); bar([x, lg.gb, z], [x, lg.fb, z], mat.steel, lifts[0], 0.02);
        if (lg.fb < st.foot) bar([x, lg.fb, z], [x, st.foot, z], mat.steel, lifts[0]);
        if (lg.bad) bar([x, lg.gb, z], [x, lg.fb + 0.05, z], mat.warn, kol, 0.05);
        for (let y = st.foot; y < st.top - 0.01; y += 2) bar([x, Math.max(y, lg.fb), z], [x, y + 2, z], mat.steel, lifts[Math.max(0, li(y + 2))]);
        bar([x, st.top, z], [x, st.top + 1, z], mat.steel, lifts[li(st.top)]); }
      const pi = st.legs[0].p, po = st.legs[1].p;
      for (const y of st.levels) { if (!DETAIL) { bar([pi[0], y, pi[1]], [po[0], y, po[1]], mat.steel, lifts[li(y)], 0.03); continue; }
        const L = lifts[li(y)]; beam([pi[0], y - 0.025, pi[1]], [po[0], y - 0.025, po[1]], 0.05, 0.05, mat.steel, L); // Riegel als U-Profil, Bohlenklauen liegen darauf
        for (const k of [0.25, 0.75]) { const q = [pi[0] + (po[0] - pi[0]) * k, pi[1] + (po[1] - pi[1]) * k]; add(new T.CylinderGeometry(0.008, 0.008, 0.06, 6), mat.claw, q[0], y + 0.03, q[1], L, false); }
        const dx = po[0] - pi[0], dz = po[1] - pi[1], w = Math.hypot(dx, dz), ux = dx / w, uz = dz / w;
        for (const h of [0.5, 1.0]) { const k = add(new T.CylinderGeometry(0.009, 0.009, 0.07, 6), mat.claw, po[0] + ux * 0.045, y + h, po[1] + uz * 0.045, L, false); k.rotation.z = Math.PI / 2; k.rotation.y = -Math.atan2(uz, ux); } }
      if (DETAIL) for (const q of [pi, po]) bar([q[0], st.top, q[1]], [q[0], st.top + 0.22, q[1]], mat.claw, lifts[li(st.top)], 0.019);
      if (DETAIL) { const dx = po[0] - pi[0], dz = po[1] - pi[1], w = Math.hypot(dx, dz), ux = dx / w, uz = dz / w;
        for (const y of st.levels) { const L = lifts[li(y)]; bar([pi[0], y - 0.32, pi[1]], [pi[0] + ux * 0.16, y, pi[1] + uz * 0.16], mat.steel, L, 0.014); bar([po[0], y - 0.32, po[1]], [po[0] - ux * 0.16, y, po[1] - uz * 0.16], mat.steel, L, 0.014);
          const lo = st.levels[0]; if (y > lo + 0.01 || st.foot < y - 1.99) { for (const q of [pi, po]) add(new T.CylinderGeometry(0.034, 0.034, 0.09, 10), mat.claw, q[0], y - 2 + 0.05, q[1], L, false); } }
        for (const lg of st.legs) { add(new T.CylinderGeometry(0.045, 0.045, 0.05, 6), mat.claw, lg.p[0], Math.max(lg.fb - 0.08, lg.gb + 0.1), lg.p[1], lifts[0], false); add(new T.BoxGeometry(0.15, 0.008, 0.15), mat.claw, lg.p[0], lg.gb + 0.004, lg.p[1], lifts[0], false); } }
      if (j % 2 === 0) { const y = st.top, w = pAt(r.bnd[j], 0.0); bar([pi[0], y + 0.3, pi[1]], [w[0], y + 0.3, w[1]], mat.anchor, kol, 0.035); } });
    const ang = Math.atan2(e.u[1], e.u[0]);
    r.fields.forEach((f, i) => { const a0 = r.bnd[i], a1 = r.bnd[i + 1], am = (a0 + a1) / 2; const ds = r.decks[i]; if (!ds.length) return;
      { const q = pAt(am, 1.4); tags.push({ p: [q[0], Math.min(...ds) - 0.9, q[1]], t: f2(f), c: 'fl', kol: true, n: e.n }); }
      const [cx, cz] = pAt(am, 0.625);
      ds.forEach(y => { const L = lifts[li(y)]; const lead = r.leiter === i;
        if (DETAIL && !lead) { for (const o of [0.475, 0.775]) { const [bx, bz] = pAt(am, o); const pk = add(uvScale(new T.BoxGeometry(f - 0.06, 0.045, 0.29), (f - 0.06) / 0.5, 1), deckDetMat, bx, y + 0.0375, bz, L); pk.rotation.y = -ang;
            for (const aa of [a0 + 0.035, a1 - 0.035]) { const [hx, hz] = pAt(aa, o); const cl = add(new T.BoxGeometry(0.05, 0.07, 0.29), mat.claw, hx, y + 0.03, hz, L, false); cl.rotation.y = -ang; } } }
        else { const d = add(new T.BoxGeometry(f - 0.04, 0.06, 0.62), lead ? mat.hatch : mat.deck, cx, y + 0.03, cz, L); d.rotation.y = -ang; }
        if (r.blocked[i]) { const o = add(new T.BoxGeometry(f, 0.08, 0.66), mat.warn, cx, y + 0.045, cz, kol); o.rotation.y = -ang; }
        const p0 = pAt(a0, 0.95), p1 = pAt(a1, 0.95); for (const h of [0.5, 1.0]) bar([p0[0], y + h, p0[1]], [p1[0], y + h, p1[1]], mat.steel, L, 0.022);
        if (DETAIL) for (const h of [0.5, 1.0]) for (const [aa, sg] of [[a0, 1], [a1, -1]]) { const q = pAt(aa + sg * 0.05, 0.99); const pl = add(new T.BoxGeometry(0.09, 0.045, 0.01), mat.steel, q[0], y + h, q[1], L, false); pl.rotation.y = -ang; }
        const [tx, tz] = pAt(am, 0.93); const outZ = (-Math.sin(ang)) * e.n[0] + Math.cos(ang) * e.n[1] > 0, tms = [mat.toe, mat.toe, mat.toe, mat.toe, outZ ? toeMat : mat.toe, outZ ? mat.toe : toeMat]; const tb = add(uvScale(new T.BoxGeometry(f - 0.04, 0.15, 0.03), Math.max(1, Math.round((f - 0.04) / 1.2)), 1), tms, tx, y + 0.135, tz, L); tb.rotation.y = -ang;
        if (lead) { const l0 = pAt(a0 + 0.55, 0.625), l1 = pAt(a0 + 1.6, 0.625); for (const sg of [-0.18, 0.18]) { const o0 = [l0[0] + e.n[0] * sg, l0[1] + e.n[1] * sg], o1 = [l1[0] + e.n[0] * sg, l1[1] + e.n[1] * sg]; bar([o0[0], y - 1.95, o0[1]], [o1[0], y - 0.02, o1[1]], mat.ladder, L, 0.02); } }
        for (const [jj, aa] of [[i - 1, a0], [i + 1, a1]]) { const nb = r.decks[jj]; if ((jj < 0 && r.joinStart && r.joinStart.has(y)) || (jj >= n && r.joinEnd && r.joinEnd.has(y))) continue; if (!nb || !nb.includes(y)) { const e0 = pAt(aa, 0.30), e1 = pAt(aa, 0.95); for (const h of [0.5, 1.0]) bar([e0[0], y + h, e0[1]], [e1[0], y + h, e1[1]], mat.steel, L, 0.02); } } });
      if (kind === 'dach' && r.kindTop[i].guard > 1.01) { const top = Math.max(...ds), h = r.kindTop[i].guard, L = lifts[lifts.length - 1]; const kons = r.kindTop[i].kons, off = kons ? 1.31 : 0.95; const p0 = pAt(a0, off), p1 = pAt(a1, off), pm = pAt(am, off + 0.01);
        if (kons && DETAIL) { const [kx, kz] = pAt(am, 1.13); const kd = add(uvScale(new T.BoxGeometry(f - 0.06, 0.045, 0.29), (f - 0.06) / 0.5, 1), deckDetMat, kx, top + 0.0375, kz, L); kd.rotation.y = -ang;
          for (const a of [a0, a1]) { const q0 = pAt(a, 0.95), q1 = pAt(a, 1.30), qm = pAt(a, 1.27);
            beam([q0[0], top - 0.025, q0[1]], [q1[0], top - 0.025, q1[1]], 0.045, 0.05, mat.steel, L); // Konsolarm
            bar([q0[0], top - 0.42, q0[1]], [qm[0], top - 0.05, qm[1]], mat.steel, L, 0.017); // Strebe
            for (const yy of [top - 0.02, top - 0.42]) add(new T.BoxGeometry(0.09, 0.07, 0.09), mat.claw, q0[0], yy, q0[1], L, false); // Kupplungen am Ständer
            bar([q1[0], top, q1[1]], [q1[0], top + 0.18, q1[1]], mat.claw, L, 0.019); } } // Stutzen
        else if (kons) { const [kx, kz] = pAt(am, 1.13); const kd = add(new T.BoxGeometry(f - 0.04, 0.06, 0.34), mat.deck, kx, top + 0.03, kz, L); kd.rotation.y = -ang; for (const a of [a0, a1]) { const q0 = pAt(a, 0.95), q1 = pAt(a, 1.31); bar([q0[0], top - 0.5, q0[1]], [q1[0], top, q1[1]], mat.steel, L, 0.025); bar([q0[0], top, q0[1]], [q1[0], top, q1[1]], mat.steel, L, 0.025); } }
        for (const q of [p0, p1]) bar([q[0], kons ? top : top + 1, q[1]], [q[0], top + h, q[1]], mat.steel, L, 0.03); bar([p0[0], top + h, p0[1]], [p1[0], top + h, p1[1]], mat.steel, L, 0.022);
        if (!r.kindTop[i].net) { bar([p0[0], top + h - 0.5, p0[1]], [p1[0], top + h - 0.5, p1[1]], mat.steel, L, 0.022); return; }
        bar([p0[0], top + 0.15, p0[1]], [p1[0], top + 0.15, p1[1]], mat.steel, L, 0.02); } });
    // continuous Schutznetz along each run section + Endpfosten
    if (kind === 'dach') { const L = lifts[lifts.length - 1]; let i = 0;
      while (i < n) { if (!(r.kindTop[i] && r.kindTop[i].net && r.decks[i].length)) { i++; continue; } let j = i; while (j + 1 < n && r.kindTop[j + 1] && r.kindTop[j + 1].net && r.decks[j + 1].length) j++;
        const top = Math.max(...r.decks[i]), h = r.kindTop[i].guard, off = r.kindTop[i].kons ? 1.31 : 0.95, s0 = r.bnd[i], s1 = r.bnd[j + 1], len = s1 - s0, mid = pAt((s0 + s1) / 2, off + 0.02);
        const pl = new T.Mesh(netGeo(len, h - 0.15), netMat); pl.position.set(mid[0], top + 0.15 + (h - 0.15) / 2, mid[1]); pl.rotation.y = -ang; L.add(pl);
        for (const s of [s0, s1]) { const q = pAt(s, off), qi = pAt(s, off - 0.65); bar([q[0], top, q[1]], [q[0], top + h + 0.05, q[1]], mat.endpost, L, 0.045); bar([qi[0], top, qi[1]], [q[0], top + h * 0.6, q[1]], mat.endpost, L, 0.025); }
        i = j + 1; } }
    for (let i = 0; i < n; i += 5) { const ds = r.decks[i]; for (const y of ds) { const a = pAt(r.bnd[i], 0.95), b = pAt(r.bnd[i + 1], 0.95); bar([a[0], y - 2, a[1]], [b[0], y, b[1]], mat.steel, lifts[li(y)], 0.024); } }
    if (n >= 2 && r.decks.some(d => d.length)) { const mid = pAt((r.bnd[0] + r.bnd[n]) / 2, 2.2); tags.push({ p: [mid[0], Math.max(...r.decks.flat()) + 1.8, mid[1]], t: r.name, c: '' }); }
    r.blocked.forEach((b, i) => { if (b && r.decks[i].length) { const q = pAt((r.bnd[i] + r.bnd[i + 1]) / 2, 1.2); tags.push({ p: [q[0], Math.max(...r.decks[i]) + 1.4, q[1]], t: 'Hindernis', c: 'warn', kol: true }); } });
  }
  // external stair tower
  for (const r of model.runs) { if (!r.treppe) continue; const e = r.e, pAt = (s, off) => model.pAt(e, s, off), T0 = r.treppe, ang = Math.atan2(e.u[1], e.u[0]);
    const s0 = r.bnd[T0.i], s1 = r.bnd[T0.i + 1], O = [0.95, 1.6, 2.25], top = T0.top, G = lifts[0];
    for (const s of [s0, s1]) for (const o of O.slice(1)) { const [x, z] = pAt(s, o), g = model.ground(x, z); add(new T.BoxGeometry(0.18, 0.02, 0.18), mat.steel, x, g + 0.01, z, G, false); bar([x, g, z], [x, top + 1, z], mat.steel, G, 0.026); }
    T0.levels.forEach((y, k) => { const L = lifts[Math.max(0, levelsAll.findIndex(v => Math.abs(v - y) < 0.01) + 1)] || lifts[lifts.length - 1];
      for (const s of [s0, s1]) { const a = pAt(s, 0.95), b = pAt(s, 2.25); bar([a[0], y, a[1]], [b[0], y, b[1]], mat.steel, L, 0.03); }
      const ro = [pAt(s0, 2.25), pAt(s1, 2.25)]; for (const h of [0.5, 1.0]) bar([ro[0][0], y + h, ro[0][1]], [ro[1][0], y + h, ro[1][1]], mat.steel, L, 0.022);
      // landings at both ends across both lanes
      for (const [sa, sb] of [[s0, s0 + 0.45], [s1 - 0.45, s1]]) { const [cx, cz] = pAt((sa + sb) / 2, 1.6); const d = add(new T.BoxGeometry(sb - sa, 0.06, 1.26), mat.stair, cx, y + 0.03, cz, L); d.rotation.y = -ang; }
      // flight from the level below (or the ground) up to this level, lanes alternate
      const yb = k ? T0.levels[k - 1] : T0.gT + 0.15, lane = (k % 2) ? 1.275 : 1.925, up = k % 2 === 0;
      const sa = up ? s0 + 0.45 : s1 - 0.45, sb = up ? s1 - 0.45 : s0 + 0.45; const p0 = pAt(sa, lane), p1 = pAt(sb, lane);
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1], dy = y - yb, len = Math.hypot(dx, dz, dy);
      const fl = new T.Mesh(new T.BoxGeometry(len, 0.08, 0.6), mat.stair); fl.position.set((p0[0] + p1[0]) / 2, (y + yb) / 2, (p0[1] + p1[1]) / 2);
      fl.rotation.order = 'YZX'; fl.rotation.y = -Math.atan2(dz, dx); fl.rotation.z = Math.atan2(dy, Math.hypot(dx, dz)); fl.castShadow = true; L.add(fl);
      for (const off of [-0.32, 0.32]) { const q0 = pAt(sa, lane + off), q1 = pAt(sb, lane + off); bar([q0[0], yb + 1.0, q0[1]], [q1[0], y + 1.0, q1[1]], mat.stairRail, L, 0.022); } });
    const [tx, tz] = pAt((s0 + s1) / 2, 3.0); tags.push({ p: [tx, top + 2.2, tz], t: 'Treppenturm', c: '', kol: true }); }
  for (const t of tags) { const el = document.createElement('div'); el.className = 'tag ' + t.c; el.textContent = t.t; t.el = el; $('tags').appendChild(el); }
  hausZeigen(); afterScaffold();
}