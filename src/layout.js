// ===== Gerüstplaner: Feldeinteilung (ohne 3D, testbar) =====
const GP = (() => {
  const inPoly = (x, z, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if (((zi > z) != (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c; } return c; };
  const f2 = v => v.toFixed(2).replace('.', ',');
  let RULE = 'min'; const setRule = r => { RULE = r; };
  const TREPPE = false; // Treppenturm: vorerst aus (Entscheidung 16.12.2026)
  const OVER = { eave: 0.50, verge: 0.50 }, MIN_GAP = 0.30, FIRST_MIN = 1.5, FIRST_TARGET = 2.4;
  const COMPASS = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'];

  function frameFrom(raw) {
    // local frame: origin at footprint centroid, x along longest wall; X = dE*c + dN*s, Z = dE*s - dN*c (north = -Z for c=1)
    const g = raw.target.ground; let best = 0, c = 1, s = 0;
    for (let i = 0; i < g.length - 1; i++) { const dx = g[i + 1][0] - g[i][0], dy = g[i + 1][1] - g[i][1], L = Math.hypot(dx, dy); if (L > best) { best = L; c = dx / L; s = dy / L; } }
    const E0 = g.reduce((a, p) => a + p[0], 0) / g.length, N0 = g.reduce((a, p) => a + p[1], 0) / g.length;
    const Z0 = raw.target.base;
    const loc = (E, N) => { const dE = E - E0, dN = N - N0; return [dE * c + dN * s, dE * s - dN * c]; };
    const world = (X, Z) => [E0 + X * c + Z * s, N0 + X * s - Z * c];
    return { E0, N0, Z0, c, s, loc, world };
  }

  function sampler(grid) { // grid: {x0,y1,cell,w,h,f} x0 = west edge, y1 = north edge
    return (E, N) => {
      let fi = (E - grid.x0) / grid.cell - 0.5, fj = (grid.y1 - N) / grid.cell - 0.5;
      fi = Math.min(grid.w - 1.001, Math.max(0, fi)); fj = Math.min(grid.h - 1.001, Math.max(0, fj));
      const i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j, F = grid.f, W = grid.w;
      return (1 - a) * (1 - b) * F[j * W + i] + a * (1 - b) * F[j * W + i + 1] + (1 - a) * b * F[(j + 1) * W + i] + a * b * F[(j + 1) * W + i + 1];
    };
  }

  function simplify(pts) { // pts: [[X,Z]] closed or open ring
    let p = pts.slice(); if (Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 0.01) p.pop();
    let changed = true;
    while (changed && p.length > 3) {
      changed = false;
      for (let i = 0; i < p.length; i++) {
        const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length];
        const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
        const cr = ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) / (l1 * l2 || 1);
        if (l1 < 0.5 || l2 < 0.5 && Math.abs(cr) < 0.3 || Math.abs(cr) < 0.12) { p.splice(i, 1); changed = true; break; }
      }
    }
    // tiny edges (< 0.6 m) removed by merging endpoints
    for (let i = 0; i < p.length && p.length > 3; i++) { const b = p[i], c = p[(i + 1) % p.length]; if (Math.hypot(c[0] - b[0], c[1] - b[1]) < 0.6) { p.splice(i, 1); i--; } }
    return p;
  }

  // ---- fields centred on the ridge for gable walls: centre field straddles the ridge, Passfeld at the outer ends
  function sideFields(len) { // fill len from the centre field outward; returns {arr, err}
    let best = null;
    for (let n = 0; n <= Math.ceil(len / 2.5) + 1; n++) for (const p of [0, 3, 2, 1.5, 1]) {
      const s = n * 2.5 + p; const d = s - len; if (d > 0.05 || d < -0.4) continue;
      const sc = Math.abs(d) + (p ? 0.03 : 0); if (!best || sc < best.sc) best = { arr: [...Array(n).fill(2.5), ...(p ? [p] : [])], err: d, sc };
    }
    return best;
  }

  function planeOf(poly) { // poly [[X,Z,y]] -> y = a X + b Z + d
    for (let i = 0; i < poly.length - 2; i++) {
      const [x1, z1, y1] = poly[0], [x2, z2, y2] = poly[i + 1], [x3, z3, y3] = poly[i + 2];
      const ux = x2 - x1, uz = z2 - z1, uy = y2 - y1, vx = x3 - x1, vz = z3 - z1, vy = y3 - y1;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (Math.abs(nx) + Math.abs(nz) + Math.abs(ny) < 1e-6 || Math.abs(ny) < 1e-6) continue;
      // nx*(X-x1)+ny*(y-y1)+nz*(Z-z1)=0  -> y = y1 - (nx*(X-x1)+nz*(Z-z1))/ny
      return (X, Z) => y1 - (nx * (X - x1) + nz * (Z - z1)) / ny;
    }
    const y = poly[0][2]; return () => y;
  }

  function fieldsFor(span) {
    let best = null;
    for (let n = 0; n <= Math.ceil(span / 2.5) + 1; n++) for (const p of [0, 3, 2, 1.5, 1]) {
      const s = n * 2.5 + p; if (s < 0.9) continue; const d = s - span; if (d > 0.08 || d < -0.65) continue;
      const score = Math.abs(d) + (p ? 0.05 : 0); if (!best || score < best.score) best = { n, p, s, score };
    }
    if (!best) { const n = Math.max(1, Math.floor(span / 2.5)); best = { n, p: 0, s: n * 2.5 }; }
    const arr = Array(best.n).fill(2.5); if (best.p) arr.splice(Math.min(1, arr.length), 0, best.p); return arr;
  }

  // outer outline of all ground parts (parts share edges; split at T-junctions, drop shared segments, chain the rest)
  function outline(grounds) {
    const ringArea = r => { let A = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; A += a[0] * b[1] - b[0] * a[1]; } return A / 2; };
    const rings = grounds.map(g => { let r = g.map(p => [p[0], p[1]]); const f = r[0], l = r[r.length - 1]; if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 0.01) r = r.slice(0, -1); if (ringArea(r) < 0) r.reverse(); return r; }).filter(r => r.length >= 3);
    if (rings.length < 2) return rings[0] || null;
    const pts = rings.flat(), segs = [];
    for (const r of rings) for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) continue;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, cut = [0, L];
      for (const p of pts) { const t = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy; if (t <= 0.03 || t >= L - 0.03) continue; const d = Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux); if (d < 0.05) cut.push(t); }
      cut.sort((x, y) => x - y); for (let k = 0; k < cut.length - 1; k++) if (cut[k + 1] - cut[k] > 0.03) segs.push([[a[0] + ux * cut[k], a[1] + uy * cut[k]], [a[0] + ux * cut[k + 1], a[1] + uy * cut[k + 1]]]);
    }
    const key = p => Math.round(p[0] * 20) + ',' + Math.round(p[1] * 20), ukey = s => [key(s[0]), key(s[1])].sort().join('|'), cnt = {};
    for (const s of segs) cnt[ukey(s)] = (cnt[ukey(s)] || 0) + 1;
    const outer = segs.filter(s => cnt[ukey(s)] === 1), from = {};
    for (const s of outer) (from[key(s[0])] = from[key(s[0])] || []).push(s);
    const used = new Set(), out = [];
    for (const s0 of outer) { if (used.has(s0)) continue; const ring = []; let s = s0, guard = 0;
      while (s && !used.has(s) && guard++ < 5000) { used.add(s); ring.push(s[0]); s = (from[key(s[1])] || []).find(x => !used.has(x)); }
      if (ring.length >= 3) out.push(ring); }
    if (!out.length) return null;
    const best = out.reduce((a, r) => (Math.abs(ringArea(r)) > Math.abs(ringArea(a)) ? r : a));
    return best;
  }

  function layout(raw, kind) {
    let best = null;
    const maxSh = kind === 'dach' ? 0.5 : 1.0;
    for (let k = 0; k <= Math.round(maxSh / 0.05); k++) { const sh = k * 0.05, m = layoutAt(raw, kind, sh);
      const fs = m.firsts.filter(v => v !== null); const sc = fs.reduce((a, v) => a + (v - FIRST_TARGET) ** 2 + (v > 2.8 ? 4 : 0) + (v > 2.6 ? 1 : 0), 0) / (fs.length || 1) + sh * 0.02 + 3 * (m.versatz || 0) / (fs.length || 1);
      if (!best || sc < best.sc - 1e-9) best = { sc, m }; }
    return best.m;
  }

  function layoutAt(raw, kind, shift) {
    const OV = Object.assign({}, OVER, raw.over || {});
    const F = frameFrom(raw), Z0 = F.Z0;
    const gS = sampler(raw.dgm);
    const ground = (X, Z) => { const [E, N] = F.world(X, Z); return gS(E, N) - Z0; };
    const T = raw.target;
    const roofSrc = T.roofs.length ? T.roofs : T.grounds.map(g => g.map(p => [p[0], p[1], T.base + (T.h || 3)]));
    const roofs = roofSrc.map(r => r.map(p => { const [X, Z] = F.loc(p[0], p[1]); return [X, Z, p[2] - Z0]; }));
    const roofP = roofs.map(r => ({ poly: r.map(p => [p[0], p[1]]), y: planeOf(r) }));
    const roofAt = (X, Z) => { let m = null; for (const r of roofP) if (inPoly(X, Z, r.poly)) { const y = r.y(X, Z); if (m === null || y > m) m = y; } return m; };
    const others = raw.others.map(o => o.ground.map(p => F.loc(p[0], p[1])));
    const areaW = r => { let A = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; A += a[0] * b[1] - b[0] * a[1]; } return Math.abs(A / 2); };
    let outl = T.grounds && T.grounds.length > 1 ? outline(T.grounds) : null;
    if (!outl || areaW(outl) < areaW(T.ground) * 0.98) outl = T.ground;
    let fp = simplify(outl.map(p => F.loc(p[0], p[1]))); if (fp.length < 3) throw new Error('Grundriss zu klein oder unklar.');
    // orientation: make outward normal = (dz,-dx) by ensuring counter-clockwise in X/Z sense
    let area = 0; for (let i = 0; i < fp.length; i++) { const a = fp[i], b = fp[(i + 1) % fp.length]; area += a[0] * b[1] - b[0] * a[1]; }
    if (area < 0) fp.reverse();
    const fpIn = (X, Z) => inPoly(X, Z, fp);
    const edges = fp.map((a, i) => { const b = fp[(i + 1) % fp.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; let n = [u[1], -u[0]];
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (fpIn(m[0] + n[0] * 0.2, m[1] + n[1] * 0.2)) n = [-n[0], -n[1]]; return { a, b, L, u, n, i }; });
    // roofline along an edge (inset 0.15 m)
    const roofLine = (e, s) => { const ss = Math.min(Math.max(s, 0.1), e.L - 0.1); const X = e.a[0] + e.u[0] * ss - e.n[0] * 0.15, Z = e.a[1] + e.u[1] * ss - e.n[1] * 0.15; return roofAt(X, Z); };
    for (const e of edges) { const r = []; for (let k = 0; k <= 8; k++) { const v = roofLine(e, e.L * k / 8); if (v !== null) r.push(v); } e.rmin = r.length ? Math.min(...r) : null; e.rmax = r.length ? Math.max(...r) : null; }
    // ridge position along a gable edge -> symmetric field layout
    const gableFields = (e, s0, s1) => {
      if (e.rmax === null || e.rmax - e.rmin < 0.8) return null;
      let best = -1e9, sr = [];
      for (let s = 0.2; s <= e.L - 0.2; s += 0.2) { const v = roofLine(e, s); if (v === null) continue; if (v > best + 0.05) { best = v; sr = [s]; } else if (Math.abs(v - best) <= 0.05) sr.push(s); }
      if (!sr.length) return null; const sR = (sr[0] + sr[sr.length - 1]) / 2;
      if (sR - s0 < 2.5 || s1 - sR < 2.5) return null;
      let pick = null;
      for (const c of [2.5, 3, 2]) { const L = sideFields(sR - c / 2 - s0), R = sideFields(s1 - sR - c / 2); if (!L || !R) continue;
        const sc = Math.abs(L.err) + Math.abs(R.err) + (c !== 2.5 ? 0.1 : 0); if (!pick || sc < pick.sc) pick = { sc, fl: [...L.arr.slice().reverse(), c, ...R.arr], st: sR - c / 2 - L.arr.reduce((a, b) => a + b, 0) }; }
      return pick;
    };
    // ---- roof superstructures from the laser surface model (DOM 1 m): dormers, chimneys
    const dormers = [];
    if (raw.dom) {
      const fein = raw.ndom && raw.ndom.cell < 0.75; // nDOM 0,5 m (Höhe über Gelände) statt DOM 1 m, wenn vorhanden
      const D = fein ? raw.ndom : raw.dom, cells = [], idx = {}, gAbs = sampler(raw.dgm), all = [];
      const greenAt = typeof raw.greenAt === 'function' ? raw.greenAt : (raw.green && !fein ? (i, j) => raw.green[j * D.w + i] : null);
      const edgeDist = (X, Z) => Math.min(...edges.map(e => { const t = Math.max(0, Math.min(e.L, (X - e.a[0]) * e.u[0] + (Z - e.a[1]) * e.u[1])); return Math.hypot(X - (e.a[0] + e.u[0] * t), Z - (e.a[1] + e.u[1] * t)); }));
      for (let j = 0; j < D.h; j++) for (let i = 0; i < D.w; i++) {
        const E = D.x0 + (i + 0.5) * D.cell, N = D.y1 - (j + 0.5) * D.cell; const [X, Z] = F.loc(E, N);
        if (!fpIn(X, Z)) continue; const near = edgeDist(X, Z) < 0.6; const r = roofAt(X, Z); if (r === null) continue;
        const v = D.f[j * D.w + i]; if (!(v > -50 && v < 200)) continue; const res0 = (fein ? gAbs(E, N) + v : v) - Z0 - r;
        const pi = roofP.findIndex(q => inPoly(X, Z, q.poly)); all.push({ i, j, X, Z, res0, r, pi, E, N, near }); }
      // systematischen Versatz je Dachfläche abziehen (Oberflächenmodell und 3D-Modell stammen aus verschiedenen Jahren/Verfahren)
      const bias = {}; for (const c of all) if (!c.near) (bias[c.pi] = bias[c.pi] || []).push(c.res0);
      for (const k in bias) { const a = bias[k].sort((x, y) => x - y); bias[k] = a[Math.floor(a.length / 2)]; }
      for (const c of all) { const { i, j, X, Z, r, E, N } = c; const res = c.res0 - (Math.abs(bias[c.pi]) < 1.0 ? bias[c.pi] : 0); if (res < 0.45 || res > 6 || (c.near && res < 1.2)) continue; // am Rand nur deutliche Aufbauten (Schornstein an der Außenwand)
        if (greenAt) { const g = typeof raw.greenAt === 'function' ? greenAt(E, N) : greenAt(i, j); if (g !== null && g > 0.06) continue; }
        idx[i + ',' + j] = cells.length; cells.push({ i, j, X, Z, res, r });
      }
      const seen = new Set();
      for (const c of cells) { if (seen.has(c)) continue; const grp = [], st = [c]; seen.add(c);
        while (st.length) { const a = st.pop(); grp.push(a); for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const k = idx[(a.i + di) + ',' + (a.j + dj)]; if (k === undefined) continue; const b = cells[k]; if (!seen.has(b)) { seen.add(b); st.push(b); } } }
        const xs = grp.map(g => g.X), zs = grp.map(g => g.Z), h = Math.max(...grp.map(g => g.res)), base = Math.min(...grp.map(g => g.r));
        const top = Math.max(...grp.map(g => g.res + g.r));
        const mean = grp.reduce((a, g) => a + g.res, 0) / grp.length;
        const k = fein ? 4 : 1, hc = D.cell / 2; // Zellen je m²
        const type = grp.length >= 4 * k && mean >= 0.55 ? 'Gaube' : (grp.length <= 3 * k && grp.length >= (fein ? 2 : 1) && h >= (fein ? 0.8 : 1.0) ? 'Aufbau' : null); if (!type) continue;
        const d = { x0: Math.min(...xs) - hc, x1: Math.max(...xs) + hc, z0: Math.min(...zs) - hc, z1: Math.max(...zs) + hc, h, base, top, n: grp.length, type };
        d.flush = edges.filter(e => { const pts = [[d.x0, d.z0], [d.x1, d.z0], [d.x0, d.z1], [d.x1, d.z1]]; return pts.some(([X, Z]) => { const t = (X - e.a[0]) * e.u[0] + (Z - e.a[1]) * e.u[1], o = (X - e.a[0]) * e.n[0] + (Z - e.a[1]) * e.n[1]; return t > 0 && t < e.L && Math.abs(o) < 0.9; }); }).map(e => e.i);
        dormers.push(d); }
    }
    // dormer flush with a wall: scaffold there goes up to 1 m below the dormer eave
    const dormerLimit = (e, a0, a1) => { let lim = -1e9; for (const d of dormers) { if (d.type !== 'Gaube' || !d.flush.includes(e.i)) continue;
      const ts = [[d.x0, d.z0], [d.x1, d.z0], [d.x0, d.z1], [d.x1, d.z1]].map(([X, Z]) => (X - e.a[0]) * e.u[0] + (Z - e.a[1]) * e.u[1]);
      if (Math.max(...ts) > a0 && Math.min(...ts) < a1) lim = Math.max(lim, d.top - 1.0 - 0.6); } return lim; };
    let highFirst = 0, zwischen = 0; const firsts = [], stats = [];
    const main = edges.reduce((a, e) => (e.rmin !== null && e.L > a.L ? e : a), { L: 0 });
    // pitch estimate; flat roof = roof type 1000 or under 5°
    let pitch = 0; for (const r of roofs) { if (r.length < 3) continue; const pl = planeOf(r); const gx = pl(1, 0) - pl(0, 0), gz = pl(0, 1) - pl(0, 0); const ang = Math.atan(Math.hypot(gx, gz)) * 180 / Math.PI; if (ang < 75) pitch = Math.max(pitch, ang); }
    const flat = T.roofType === '1000' || pitch < 5;
    const allR = roofs.flat().map(p => p[2]); const ridge = Math.max(...allR);
    const eaveMain = main.rmin ?? (ridge * 0.7);
    const TOP = eaveMain - 1.0 - shift;
    const GRID = []; for (let k = -6; k <= 6; k++) GRID.push(+(TOP + 2 * k).toFixed(3));
    // corner extensions
    const N = edges.length;
    for (let i = 0; i < N; i++) {
      const e = edges[i], f = edges[(i + 1) % N];
      const cross = e.u[0] * f.u[1] - e.u[1] * f.u[0]; // >0 left turn
      const convex = (cross * (e.n[0] * -e.u[1] + e.n[1] * e.u[0])) < 0 ? true : false;
      // determine convex by checking point outside both normals
      const corner = e.b; const probe = [corner[0] + (e.n[0] + f.n[0]) * 0.3, corner[1] + (e.n[1] + f.n[1]) * 0.3];
      const isConvex = !fpIn(...probe);
      const longE = e.L >= f.L;
      if (isConvex) { e.e1 = longE ? 0.95 : 0.30; f.e0 = longE ? 0.30 : 0.95; }
      else { e.e1 = longE ? -0.30 : -0.95; f.e0 = longE ? -0.95 : -0.30; }
    }
    const pAt = (e, s, off) => [e.a[0] + e.u[0] * s + e.n[0] * off, e.a[1] + e.u[1] * s + e.n[1] * off];
    const counts = {}; const cnt = (k, n = 1) => { counts[k] = (counts[k] || 0) + n; };
    const runs = []; const flags = []; let versatz = 0, collisions = 0, longSp = 0, maxSp = 0, ausgl = 0, gmin0 = 1e9, gmax0 = -1e9;
    const blockedBy = (X, Z) => others.some(o => inPoly(X, Z, o)) || fpIn(X, Z);
    const longest = edges.reduce((a, e) => (e.L > a.L ? e : a), edges[0]);
    for (const e of edges) {
      const s0 = -e.e0, s1 = e.L + e.e1, span = s1 - s0; if (span < 0.9) continue;
      let fl = fieldsFor(span), st; { const sum = fl.reduce((a, b) => a + b, 0); st = s0 + (span - sum) / 2; }
      const sym = gableFields(e, s0, s1); if (sym) { fl = sym.fl; st = sym.st; }
      const bnd = [st]; for (const f of fl) bnd.push(bnd[bnd.length - 1] + f);
      const G = bnd.map(s => { const pi = pAt(e, s, 0.30), po = pAt(e, s, 0.95); return { gi: ground(...pi), go: ground(...po), pi, po }; });
      const ang = Math.atan2(F.world(e.n[0], e.n[1])[0] - F.world(0, 0)[0], F.world(e.n[0], e.n[1])[1] - F.world(0, 0)[1]); // azimuth from north
      const dir = COMPASS[Math.round(((ang * 180 / Math.PI) + 360) % 360 / 45) % 8];
      if (raw.exclude && raw.exclude.has(dir + 'seite')) continue; // vom Kunden abgewählte Seite
      const run = { e, bnd, fields: fl, G, name: dir + 'seite', decks: [], blocked: [], kindTop: [] };
      fl.forEach((f, i) => {
        const g4 = [G[i].gi, G[i].go, G[i + 1].gi, G[i + 1].go], gmin = Math.min(...g4), gmax = Math.max(...g4);
        gmin0 = Math.min(gmin0, gmin); gmax0 = Math.max(gmax0, gmax);
        const a0 = bnd[i], a1 = bnd[i + 1]; const rs = [roofLine(e, a0), roofLine(e, (a0 + a1) / 2), roofLine(e, a1)].filter(v => v !== null);
        const rmin = rs.length ? Math.min(...rs) : eaveMain, rmax = rs.length ? Math.max(...rs) : eaveMain, rc = roofLine(e, (a0 + a1) / 2) ?? rmin;
        const gable = rmax - rmin > 0.5 || (e.rmax - e.rmin > 0.8);
        const limit = gable ? rmin - 0.2 : rmin - 0.5; // gable: inner Stiele stay 0.20 m below the roof line at both ends of the field
        const lim2 = Math.max(limit, dormerLimit(e, a0, a1));
        const gref = RULE === 'avg' ? (gmin + gmax) / 2 : RULE === 'min' ? gmin : gmax;
        let ds = GRID.filter(L => L >= gref + FIRST_MIN && L >= gmax + 0.5 && L <= lim2 + 0.01);
        if (!ds.length) { // Hang: Raster passt hier nicht (Gelände nahe an der Traufe) → Lage um 0,50/1,00/1,50 m versetzt, auf Ausgleichsrahmen
          const lo = Math.max(gref + FIRST_MIN, gmax + 0.5);
          let bestD = 1e9; for (const o of [0.5, -0.5, 1.0, -1.0, 1.5, -1.5]) { const alt = GRID.map(G => +(G + o).toFixed(3)).filter(L => L >= lo && L <= lim2 + 0.01); if (alt.length) { const d = Math.abs(Math.min(...alt) - gref - FIRST_TARGET); if (d < bestD - 1e-6) { bestD = d; ds = alt; } } } if (ds.length) versatz++; }
        else if (kind === 'maler' && ds.length === 1 && ds[0] - gref > 2.6) { // einzelne Lage zu hoch über dem Gelände (tiefer Gebäudeteil am Hang) → um 0,50/1,00 m tiefer setzen, wenn zulässig
          for (const o of [-0.5, -1.0]) { const L = +(ds[0] + o).toFixed(3); if (L >= gref + FIRST_MIN && L >= gmax + 0.5 && L - gref <= 2.6 && L >= rmin - 2.0) { ds = [L]; versatz++; break; } } }
        stats.push(ds.length ? [Math.min(...ds) - gmin, Math.min(...ds) - gmax] : null);
        firsts.push(ds.length ? Math.min(...ds) - gref : null);
        if (ds.length && Math.min(...ds) - gmin > 2.8) highFirst++;
        const mid = pAt(e, (a0 + a1) / 2, 0.62), c1 = pAt(e, a0 + 0.1, 0.62), c2 = pAt(e, a1 - 0.1, 0.62);
        const blk = blockedBy(...mid) || blockedBy(...c1) || blockedBy(...c2);
        if (blk && ds.length) collisions++;
        run.decks.push(ds); run.blocked.push(blk); run.kindTop.push({ gable, rmax, rmin });
      });
      if (sym) { const n = run.decks.length; for (let i = 0; i < Math.floor(n / 2); i++) { const j = n - 1 - i, hi = y => y > TOP + 0.01, both = y => run.decks[i].some(z => Math.abs(z - y) < 0.01) && run.decks[j].some(z => Math.abs(z - y) < 0.01); if (!run.blocked[i] && !run.blocked[j]) { run.decks[i] = run.decks[i].filter(y => !hi(y) || both(y)); run.decks[j] = run.decks[j].filter(y => !hi(y) || both(y)); } } }
      { const li = [1, 2, 3, 0].find(i => i < fl.length && fl[i] >= 2.5 && !run.blocked[i] && run.decks[i].length); run.leiter = (e === longest && fl.length >= 3 && li !== undefined) ? li : null; }
      runs.push(run);
    }
    // external stair tower (Treppenturm 2,50 × 1,30 m) on the longest run with a free 2,50 m field; replaces the Leitergang
    let treppe = null;
    if (TREPPE) { const opts = [];
      for (const r of runs) r.fields.forEach((f, i) => { if (Math.abs(f - 2.5) < 0.01 && !r.blocked[i] && r.decks[i].length) opts.push({ r, i, top: Math.max(...r.decks[i]) }); });
      opts.sort((a, b) => b.top - a.top || b.r.e.L - a.r.e.L);
      for (const o of opts) { const r = o.r, i = o.i;
        const s0 = r.bnd[i], s1 = r.bnd[i + 1], pts = [[s0, 1.6], [s0, 2.25], [s1, 1.6], [s1, 2.25]].map(([s, o]) => pAt(r.e, s, o));
        if (pts.some(p => blockedBy(...p))) continue;
        const gT = Math.min(...pts.map(p => ground(...p)), r.G[i].go, r.G[i + 1].go), top = Math.max(...r.decks[i]);
        const levels = []; for (let y = top; y >= gT + 1.0; y -= 2) levels.unshift(+y.toFixed(3));
        r.treppe = { i, gT, top, levels }; treppe = { run: r, i, levels, gT }; break; } }
    if (treppe) for (const r of runs) r.leiter = null; // Leitergang replaced by the stair tower
    // Umlauf: run ends that continue into a neighbouring run at the same level stay open (no Stirnseitenschutz)
    const deckAt = (q, X, Z, y) => { const e = q.e, s = (X - e.a[0]) * e.u[0] + (Z - e.a[1]) * e.u[1], o = (X - e.a[0]) * e.n[0] + (Z - e.a[1]) * e.n[1];
      if (o < 0.25 || o > 1.0) return false; for (let k = 0; k < q.fields.length; k++) if (s >= q.bnd[k] - 0.05 && s <= q.bnd[k + 1] + 0.05 && q.decks[k].includes(y)) return true; return false; };
    for (const r of runs) { const n = r.fields.length; r.joinStart = new Set(); r.joinEnd = new Set();
      for (const [end, s, set] of [[0, r.bnd[0] - 0.2, r.joinStart], [n - 1, r.bnd[n] + 0.2, r.joinEnd]]) {
        const p = pAt(r.e, s, 0.625); for (const y of r.decks[end]) if (runs.some(q => q !== r && deckAt(q, p[0], p[1], y))) set.add(y); } }
    // frames, spindles, counts
    const stds = [];
    for (const r of runs) {
      const n = r.fields.length; r.std = [];
      for (let j = 0; j <= n; j++) {
        const ds = [...(r.decks[j - 1] || []), ...(r.decks[j] || [])]; if (!ds.length) { r.std.push(null); continue; }
        const lo = Math.min(...ds), top = Math.max(...ds), foot = lo - 2;
        const plan = gb => { let need = foot - gb, k2 = 0, k1 = 0, k5 = 0, up = 0;
          if (need < 0) { for (const u of [0.5, 1, 1.5]) if (need + u >= 0 && need + u <= 0.6) { up = u; break; } if (!up) up = 1.5; return [0, 0, 0, up]; }
          while (need > 0.6) { if (need - 2 >= 0) { k2++; need -= 2; } else if (need - 1 >= 0) { k1++; need -= 1; } else if (need - 0.5 >= 0) { k5++; need -= 0.5; } else break; } return [k2, k1, k5, 0]; };
        const pa = plan(r.G[j].gi), pb = plan(r.G[j].go);
        const K2 = Math.max(pa[0], pb[0]), K1 = Math.max(pa[1], pb[1]), K5 = Math.max(pa[2], pb[2]), UP = Math.max(pa[3], pb[3]);
        if (K2) cnt('Stellrahmen 2,00 × 0,65 m (Ausgleich unten)', K2); if (K1) cnt('Ausgleichsrahmen 1,00 m', K1); if (K5) cnt('Ausgleichsrahmen 0,50 m', K5);
        if (UP) { if (UP !== 1.5) cnt('Ausgleichsrahmen 1,00 m'); if (UP !== 1) cnt('Ausgleichsrahmen 0,50 m'); cnt('Stellrahmen 2,00 × 0,65 m', -1); }
        if (K2 || K1 || K5 || UP) ausgl++;
        const legs = [[r.G[j].pi, r.G[j].gi, pa], [r.G[j].po, r.G[j].go, pb]].map(([p, gb, pl]) => { const fb = foot - 2 * pl[0] - pl[1] - 0.5 * pl[2] + pl[3]; const sp = fb - gb; maxSp = Math.max(maxSp, sp); const bad = sp > 0.6 || sp < 0; if (bad) longSp++; return { p, gb, fb, sp, bad }; });
        const gLo = Math.min(...ds.filter(v => GRID.some(G => Math.abs(G - v) < 0.01)).concat([top])), xtra = +(gLo - lo).toFixed(2);
        if (xtra > 0.01) { if (xtra >= 0.99) cnt('Ausgleichsrahmen 1,00 m (Zwischenlage)', 1); if (Math.abs(xtra - 0.5) < 0.01 || Math.abs(xtra - 1.5) < 0.01) cnt('Ausgleichsrahmen 0,50 m (Zwischenlage)', 1); }
        cnt('Fußspindel', 2); cnt('Unterlagsbohle', 1); cnt('Stellrahmen 2,00 × 0,65 m', Math.round((top - gLo) / 2) + 1); cnt('Geländerpfosten oberste Lage');
        r.std.push({ lo, top, foot, legs, levels: ds.filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b) });
      }
      r.fields.forEach((f, i) => {
        const lab = f2(f); r.decks[i].forEach(y => {
          const lead = r.leiter === i; cnt(lead ? `Durchstiegsbelag ${lab} m mit Leiter` : `Belag ${lab} m`); cnt(`Geländerholm ${lab} m`, 2); cnt(`Bordbrett ${lab} m`);
          for (const jj of [i - 1, i + 1]) { const nb = r.decks[jj]; if ((jj < 0 && r.joinStart.has(y)) || (jj >= r.fields.length && r.joinEnd.has(y))) continue; if (!nb || !nb.includes(y)) cnt('Stirnseitenschutz (Holm 0,65 m)', 2); }
        });
        if (kind === 'dach' && r.decks[i].length) {
          const top = Math.max(...r.decks[i]); const k = r.kindTop[i];
          const h = flat ? Math.max(1.0, Math.min(3.0, k.rmax + 1.0 - top)) : k.gable ? 1.0 : 2.0; r.kindTop[i].guard = h; r.kindTop[i].flat = flat; r.kindTop[i].kons = !k.gable && !flat && 0.95 - OV.eave < MIN_GAP;
          if (h > 1.01) {
            if (flat) { cnt(`Geländerholm ${lab} m (Seitenschutz Dachkante)`, 2); cnt('Geländerpfosten verlängert (Dachkante)', 1); }
            else if (k.gable) { cnt(`Geländerholm ${lab} m (Seitenschutz Ortgang)`, 2); cnt('Geländerpfosten verlängert (Ortgang)', 1); }
            else { r.kindTop[i].net = true; if (0.95 - OV.eave < MIN_GAP) { cnt('Konsole 0,36 m (außen, Schutzwand)', 1); r.hasKons = true; } cnt(`Geländerholm ${lab} m (Schutzwand oben)`); cnt('Schutzwandpfosten 2,00 m', 1); cnt('Geländerpfosten oberste Lage', -1); }
          }
        }
      });
      if (r.hasKons) cnt('Konsole 0,36 m (außen, Schutzwand)', 1);
      // Schutznetz: one continuous net per run section, Endpfosten at both ends of each section
      if (kind === 'dach') { let segs = 0, len = 0, inSeg = false;
        r.fields.forEach((f, i) => { const on = !!(r.kindTop[i] && r.kindTop[i].net); if (on) { len += f; if (!inSeg) segs++; } inSeg = on; });
        if (segs) { r.netSegs = segs; cnt(`Schutznetz Dachfang (Meter)`, Math.ceil(len)); cnt('Netz-Endpfosten', 2 * segs); cnt('Schutzwandpfosten 2,00 m', segs); cnt('Geländerpfosten oberste Lage', -segs); } }
      for (let i = 0; i < n; i += 5) if (r.decks[i].length) cnt('Vertikaldiagonale', r.decks[i].length);
      for (let j = 0; j <= n; j += 2) if (r.std[j]) cnt('Gerüsthalter + Ringschraube', Math.max(1, Math.ceil((r.std[j].top - r.std[j].lo) / 4) + 0));
    }
    if (treppe) { const nL = treppe.levels.length, h = treppe.levels[nL - 1] - treppe.gT;
      cnt(`Treppenturm außen 2,50 × 1,30 m (Höhe ${f2(h)} m)`, 1); cnt('Treppenlauf Alu 2,50 m', nL); cnt('Stellrahmen 2,00 × 0,65 m (Treppenturm)', 4 * Math.ceil(h / 2)); cnt('Fußspindel (Treppenturm)', 4); cnt('Treppengeländer', 2 * nL); cnt('Belag 0,65 m Podest (Treppenturm)', 2 * nL); cnt('Geländerholm 2,50 m (Treppenturm außen)', 2 * nL); }
    // flags
    if (raw.dist > 0.5) flags.push(['Adresspunkt neben dem Gebäude', `Der Adresspunkt liegt ${Math.round(raw.dist)} m neben dem Gebäude. Ich habe das nächste Gebäude genommen (${f2(T.h || 0)} m hoch). Bei Gewerbegrundstücken mit mehreren Gebäuden bitte prüfen, ob es das richtige ist.`]);
    if (raw.korr) flags.push(['Nachbardach korrigiert', `${raw.korr} Nachbargebäude ${raw.korr > 1 ? 'standen' : 'stand'} im 3D-Modell deutlich höher als im gemessenen Oberflächenmodell. Meist ist das eine Baumkrone über dem Dach, die das 3D-Modell als Dach gelesen hat. Dort ist ein flaches Dach auf gemessener Höhe gezeichnet.`]);
    if (raw.parts > 1) flags.push(['Mehrteiliges Gebäude', `Das Gebäude besteht im Modell aus ${raw.parts} Teilen. Eingerüstet ist der gemeinsame Außenumriss. Wo ein höherer Teil über einen niedrigeren hinausragt, ist innen nicht eingerüstet: vor Ort prüfen.`]);
    if (collisions) flags.push(['Hindernis im Gerüststreifen', `${collisions} Felder stoßen an ein Nebengebäude oder eine Gebäudeecke (violett). Dort braucht es eine Lösung vor Ort: Garagendach, Konsole oder Überbrückung.`]);
    if (shift > 0.001) flags.push(['Ebenen verschoben', `Damit die erste Lage möglichst bei rund 2,40 m über Gelände liegt, sitzt die oberste Lage ${f2(1 + shift)} m unter der Traufe (${kind === 'dach' ? 'Dachfanggerüst: höchstens 1,50 m' : 'Malergerüst: bis 2,00 m'}).`]);
    flags.push(['Gelände', `Rund ums Haus liegt das Gelände zwischen ${f2(gmin0)} und ${f2(gmax0)} m über dem Gebäudesockel. ${ausgl} Stielpaare stehen auf zusätzlichen Rahmen. ${longSp ? longSp + ' Spindeln liegen außerhalb 0 bis 0,60 m (violett).' : 'Alle Spindeln zwischen 0 und 0,60 m.'}`]);
    if (raw.trees) { const near = raw.trees.filter(t => runs.some(r => r.bnd.some((s, j) => { const p = pAt(r.e, s, 1.0); const [X, Z] = F.loc(t[0], t[1]); return Math.hypot(X - p[0], Z - p[1]) < 2.0; }))).length; if (near) flags.push(['Bäume am Gerüst', `${near} Bäume oder hohe Sträucher stehen weniger als 2 m vom Gerüst entfernt.`]); }
    if (kind === 'dach' && flat) flags.push(['Flachdach', 'Flachdach: umlaufend Seitenschutz bis 1,00 m über die Dachkante, keine Schutzwand. Ist eine Attika von mindestens 1,00 m vorhanden, kann er entfallen: vor Ort prüfen.']);
    if (kind === 'dach' && !flat) {
      flags.push(['Dachfanggerüst', pitch > 20 ? `Dachneigung rund ${Math.round(pitch)}°, also über 20°: Schutzwand an der Traufe ist Pflicht. Oberste Lage 1,00 m unter der Traufe.` : `Dachneigung rund ${Math.round(pitch)}°: unter 20° genügt Seitenschutz, die Schutzwand ist hier trotzdem eingezeichnet.`]);
    }
    if (dormers.length) { const g = dormers.filter(d => d.type === 'Gaube'), s = dormers.filter(d => d.type !== 'Gaube'), fl = g.filter(d => d.flush.length);
      flags.push(['Aufbauten aus den Laserdaten', `Im Oberflächenmodell (${raw.ndom ? '0,5' : '1'}-m-Raster) stehen auf dem Dach ${g.length ? g.length + ' Gaube' + (g.length > 1 ? 'n' : '') : ''}${g.length && s.length ? ' und ' : ''}${s.length ? s.length + ' kleinere' + (s.length > 1 ? ' Aufbauten' : 'r Aufbau') + ' (Schornstein, Gaube oder Antenne)' : ''}. Lage und Größe rund ±0,5 m.${fl.length ? ` ${fl.length} davon ${fl.length > 1 ? 'stehen' : 'steht'} bündig an der Fassade (Zwerchgaube): Gerüst dort bis unter die Gaubentraufe geführt.` : ''}`]); }
    if (versatz) flags.push(['Höhenversatz', `${versatz} Felder liegen am Hang so hoch, dass die durchgehende Ebenenteilung dort keine Lage zulässt. Dort ist die Lage um 0,50 bis 1,50 m versetzt (Ausgleichsrahmen), mit Stirnseitenschutz am Übergang. Vor Ort prüfen, ob ein Übergang mit Treppe oder Leiter nötig ist.`]);
    if (highFirst) flags.push(['Erste Lage hoch', `${highFirst} Felder haben die erste Lage mehr als 2,80 m über dem tiefsten Geländepunkt, weil das Gelände innerhalb des Feldes stark fällt (Treppe, Mauer, Böschung). Dort vor Ort eine Zwischenlage auf Ausgleichsrahmen festlegen.`]);
    if (kind === 'dach' && !flat) { const gap = 0.95 - OV.eave;
      flags.push([raw.over ? 'Dachüberstand' : 'Dachüberstand angenommen', `${raw.over ? 'Dachüberstand vom Bauleiter eingegeben: ' + f2(OV.eave) + ' m.' : 'Der Dachüberstand steht nicht in den Gebäudedaten. Angenommen sind ' + f2(OV.eave) + ' m.'} Von der Traufkante bis zur Schutzwand bleiben ${f2(gap)} m, ${gap >= MIN_GAP ? 'Mindestabstand ' + f2(MIN_GAP) + ' m eingehalten' : 'weniger als die geforderten ' + f2(MIN_GAP) + ' m: außen Konsolen 0,36 m an der obersten Lage (in der Materialliste)'}. Überstand vor Ort messen.`]); }
    if (treppe) flags.push(['Treppenturm', `Außenliegender Treppenturm 2,50 × 1,30 m an der ${treppe.run.name} mit ${treppe.levels.length} Treppenläufen bis zur obersten Lage. Platz vor dem Gerüst (rund 1,30 m zusätzlich) vor Ort prüfen.`]);
    flags.push(['Nicht in den Daten', 'Fenster, Türen, Balkone, Vordächer, Markisen und Terrassen stehen nicht im Gebäudemodell, Gauben nur grob aus den Laserdaten. Sie kommen aus Fotos oder dem Ortstermin.']);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return { versatz, F, runs, counts, total, flags, treppe, TOP, shift, firsts, stats, eaveMain, ridge, pitch, flat, dormers, over: OV, ground, roofs, others, fp, len: runs.reduce((a, r) => a + (r.bnd[r.bnd.length - 1] - r.bnd[0]), 0), nFields: runs.reduce((a, r) => a + r.fields.length, 0), pAt };
  }
  return { layout, setRule, outline, planeOf, sampler, frameFrom, inPoly, f2 };
})();
if (typeof module !== 'undefined') module.exports = GP;
