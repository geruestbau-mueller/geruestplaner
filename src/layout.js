// ===== Gerüstplaner: Feldeinteilung (ohne 3D, testbar) =====
const GP = (() => {
  const inPoly = (x, z, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if (((zi > z) != (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c; } return c; };
  const f2 = v => v.toFixed(2).replace('.', ',');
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
    const main = edges.reduce((a, e) => (e.rmin !== null && e.L > a.L ? e : a), { L: 0 });
    // pitch estimate; flat roof = roof type 1000 or under 5°
    let pitch = 0; for (const r of roofs) { if (r.length < 3) continue; const pl = planeOf(r); const gx = pl(1, 0) - pl(0, 0), gz = pl(0, 1) - pl(0, 0); const ang = Math.atan(Math.hypot(gx, gz)) * 180 / Math.PI; if (ang < 75) pitch = Math.max(pitch, ang); }
    const flat = T.roofType === '1000' || pitch < 5;
    const allR = roofs.flat().map(p => p[2]); const ridge = Math.max(...allR);
    const eaveMain = main.rmin ?? (ridge * 0.7);
    const TOP = eaveMain - 1.0;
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
    const runs = []; const flags = []; let collisions = 0, longSp = 0, maxSp = 0, ausgl = 0, gmin0 = 1e9, gmax0 = -1e9;
    const blockedBy = (X, Z) => others.some(o => inPoly(X, Z, o)) || fpIn(X, Z);
    const longest = edges.reduce((a, e) => (e.L > a.L ? e : a), edges[0]);
    for (const e of edges) {
      const s0 = -e.e0, s1 = e.L + e.e1, span = s1 - s0; if (span < 0.9) continue;
      const fl = fieldsFor(span); const sum = fl.reduce((a, b) => a + b, 0); let st = s0 + (span - sum) / 2;
      const bnd = [st]; for (const f of fl) bnd.push(bnd[bnd.length - 1] + f);
      const G = bnd.map(s => { const pi = pAt(e, s, 0.30), po = pAt(e, s, 0.95); return { gi: ground(...pi), go: ground(...po), pi, po }; });
      const ang = Math.atan2(F.world(e.n[0], e.n[1])[0] - F.world(0, 0)[0], F.world(e.n[0], e.n[1])[1] - F.world(0, 0)[1]); // azimuth from north
      const dir = COMPASS[Math.round(((ang * 180 / Math.PI) + 360) % 360 / 45) % 8];
      const run = { e, bnd, fields: fl, G, name: dir + 'seite', decks: [], blocked: [], kindTop: [] };
      fl.forEach((f, i) => {
        const g4 = [G[i].gi, G[i].go, G[i + 1].gi, G[i + 1].go], gmin = Math.min(...g4), gmax = Math.max(...g4);
        gmin0 = Math.min(gmin0, gmin); gmax0 = Math.max(gmax0, gmax);
        const a0 = bnd[i], a1 = bnd[i + 1]; const rs = [roofLine(e, a0), roofLine(e, (a0 + a1) / 2), roofLine(e, a1)].filter(v => v !== null);
        const rmin = rs.length ? Math.min(...rs) : eaveMain, rmax = rs.length ? Math.max(...rs) : eaveMain, rc = roofLine(e, (a0 + a1) / 2) ?? rmin;
        const gable = rmax - rmin > 0.5 || (e.rmax - e.rmin > 0.8);
        const limit = gable ? Math.max(rc - 0.2, rmin - 0.5) : rmin - 0.5;
        const ds = GRID.filter(L => L >= gmin + 1.2 && L >= gmax + 0.6 && L <= limit + 0.01);
        const mid = pAt(e, (a0 + a1) / 2, 0.62), c1 = pAt(e, a0 + 0.1, 0.62), c2 = pAt(e, a1 - 0.1, 0.62);
        const blk = blockedBy(...mid) || blockedBy(...c1) || blockedBy(...c2);
        if (blk && ds.length) collisions++;
        run.decks.push(ds); run.blocked.push(blk); run.kindTop.push({ gable, rmax, rmin });
      });
      run.leiter = (e === longest && fl.length >= 3) ? 1 : null;
      runs.push(run);
    }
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
        cnt('Fußspindel', 2); cnt('Unterlagsbohle', 1); cnt('Stellrahmen 2,00 × 0,65 m', Math.round((top - foot) / 2)); cnt('Geländerpfosten oberste Lage');
        r.std.push({ lo, top, foot, legs, levels: ds.filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b) });
      }
      r.fields.forEach((f, i) => {
        const lab = f2(f); r.decks[i].forEach(y => {
          const lead = r.leiter === i; cnt(lead ? `Durchstiegsbelag ${lab} m mit Leiter` : `Belag ${lab} m`); cnt(`Geländerholm ${lab} m`, 2); cnt(`Bordbrett ${lab} m`);
          for (const jj of [i - 1, i + 1]) { const nb = r.decks[jj]; if (!nb || !nb.includes(y)) cnt('Stirnseitenschutz (Holm 0,65 m)', 2); }
        });
        if (kind === 'dach' && r.decks[i].length) {
          const top = Math.max(...r.decks[i]); const k = r.kindTop[i];
          const h = (k.gable || flat) ? Math.max(1.0, Math.min(3.0, k.rmax + 1.0 - top)) : 2.0; r.kindTop[i].guard = h; r.kindTop[i].flat = flat;
          if (h > 1.01) {
            if (flat) { cnt(`Geländerholm ${lab} m (Seitenschutz Dachkante)`, 2); cnt('Geländerpfosten verlängert (Dachkante)', 1); }
            else { cnt(k.gable ? `Seitenschutznetz Ortgang ${lab} m` : `Dachfangnetz ${lab} m (Schutzwand)`); cnt(`Geländerholm ${lab} m (Schutzwand oben)`); cnt(k.gable ? 'Geländerpfosten verlängert (Ortgang)' : 'Schutzwandstütze 2,00 m', 1); }
          }
        }
      });
      for (let i = 0; i < n; i += 5) if (r.decks[i].length) cnt('Vertikaldiagonale', r.decks[i].length);
      for (let j = 0; j <= n; j += 2) if (r.std[j]) cnt('Gerüsthalter + Ringschraube', Math.max(1, Math.ceil((r.std[j].top - r.std[j].lo) / 4) + 0));
    }
    // flags
    if (raw.dist > 0.5) flags.push(['Adresspunkt neben dem Gebäude', `Der Adresspunkt liegt ${Math.round(raw.dist)} m neben dem Gebäude. Ich habe das nächste Gebäude genommen (${f2(T.h || 0)} m hoch). Bei Gewerbegrundstücken mit mehreren Gebäuden bitte prüfen, ob es das richtige ist.`]);
    if (raw.parts > 1) flags.push(['Mehrteiliges Gebäude', `Das Gebäude besteht im Modell aus ${raw.parts} Teilen. Eingerüstet ist der gemeinsame Außenumriss. Wo ein höherer Teil über einen niedrigeren hinausragt, ist innen nicht eingerüstet: vor Ort prüfen.`]);
    if (collisions) flags.push(['Hindernis im Gerüststreifen', `${collisions} Felder stoßen an ein Nebengebäude oder eine Gebäudeecke (violett). Dort braucht es eine Lösung vor Ort: Garagendach, Konsole oder Überbrückung.`]);
    flags.push(['Gelände', `Rund ums Haus liegt das Gelände zwischen ${f2(gmin0)} und ${f2(gmax0)} m über dem Gebäudesockel. ${ausgl} Stielpaare stehen auf zusätzlichen Rahmen. ${longSp ? longSp + ' Spindeln liegen außerhalb 0 bis 0,60 m (violett).' : 'Alle Spindeln zwischen 0 und 0,60 m.'}`]);
    if (raw.trees) { const near = raw.trees.filter(t => runs.some(r => r.bnd.some((s, j) => { const p = pAt(r.e, s, 1.0); const [X, Z] = F.loc(t[0], t[1]); return Math.hypot(X - p[0], Z - p[1]) < 2.0; }))).length; if (near) flags.push(['Bäume am Gerüst', `${near} Bäume oder hohe Sträucher stehen weniger als 2 m vom Gerüst entfernt.`]); }
    if (kind === 'dach' && flat) flags.push(['Flachdach', 'Flachdach: umlaufend Seitenschutz bis 1,00 m über die Dachkante, keine Schutzwand. Ist eine Attika von mindestens 1,00 m vorhanden, kann er entfallen: vor Ort prüfen.']);
    if (kind === 'dach' && !flat) {
      flags.push(['Dachfanggerüst', pitch > 20 ? `Dachneigung rund ${Math.round(pitch)}°, also über 20°: Schutzwand an der Traufe ist Pflicht. Oberste Lage 1,00 m unter der Traufe.` : `Dachneigung rund ${Math.round(pitch)}°: unter 20° genügt Seitenschutz, die Schutzwand ist hier trotzdem eingezeichnet.`]);
      flags.push(['Abstand Schutzwand zur Traufkante', 'Der Dachüberstand steht nicht in den Daten. Abstand vor Ort messen und bei Bedarf außen Konsolen setzen.']);
    }
    flags.push(['Nicht in den Daten', 'Fenster, Türen, Balkone, Vordächer, Markisen, Terrassen und Gauben stehen nicht im Gebäudemodell. Sie kommen aus Fotos oder dem Ortstermin.']);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return { F, runs, counts, total, flags, TOP, eaveMain, ridge, pitch, flat, ground, roofs, others, fp, len: runs.reduce((a, r) => a + (r.bnd[r.bnd.length - 1] - r.bnd[0]), 0), nFields: runs.reduce((a, r) => a + r.fields.length, 0), pAt };
  }
  return { layout, outline, sampler, frameFrom, inPoly, f2 };
})();
if (typeof module !== 'undefined') module.exports = GP;
