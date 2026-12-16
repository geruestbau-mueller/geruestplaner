// ---------- Preislogik 2027 (Entwurf 16.12.2026) ----------
// Montage = Einsatzpauschale + Gerüstfläche × m²-Satz × Höhenfaktor (Höhenfaktor nur privat)
// Einsatzpauschale = Grundbetrag + Fahrten × einfache Fahrzeit (auf 15 min aufgerundet) × Kolonnensatz
// Miete je angefangene Woche = Prozent aller Positionen, mindestens Mindestmiete
// Alle Werte netto. Die Werte gehören später in die Einstellungsmaske im Dashboard.
const PREIS_CFG = {
  grund: 700, kolonne: 210, fahrten: 4, runden: 15,
  satz: { privat: { lk3: 5.0, lk4: 5.7 }, gewerblich: { lk3: 4.5, lk4: 5.2 } },
  hoehe: [[3.9, 0.8], [4.9, 0.9], [Infinity, 1.0]],
  dachfang: { privat: 12, gewerblich: 10 },
  mieteProzent: 5, mieteMin: 75, pvFreiWochen: 2,
  lager: { lat: null, lon: null, adresse: 'Grandkaule 15, 53859 Niederkassel' },
  maxKm: 75, gewerbeIndividuellAb: 500
};
const PREIS = (() => {
  const C = PREIS_CFG;
  const hav = (a, b, c, d) => { const R = 6371, r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  async function lager() {
    if (C.lager.lat) return C.lager;
    try { const j = await (await fetch(PHOTON(C.lager.adresse))).json(); const f = (j.features || [])[0];
      if (f) { C.lager.lon = f.geometry.coordinates[0]; C.lager.lat = f.geometry.coordinates[1]; } } catch (e) {}
    if (!C.lager.lat) { C.lager.lat = 50.8135; C.lager.lon = 7.0402; C.lager.geschaetzt = true; }
    return C.lager;
  }
  // Fahrzeit Lager → Baustelle: Routenplaner (OSRM), sonst Schätzung aus Luftlinie
  async function fahrzeit(lat, lon) {
    const L = await lager(), luft = hav(L.lat, L.lon, lat, lon);
    try { const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 4000);
      const j = await (await fetch(`https://router.project-osrm.org/route/v1/driving/${L.lon},${L.lat};${lon},${lat}?overview=false`, { signal: ctl.signal })).json(); clearTimeout(to);
      if (j.routes && j.routes[0]) return { min: j.routes[0].duration / 60, km: j.routes[0].distance / 1000, quelle: 'Routenplaner', luft };
    } catch (e) {}
    return { min: 5 + luft * 1.3 * 60 / 50, km: luft * 1.3, quelle: 'geschätzt aus Luftlinie', luft };
  }
  // Gerüstfläche nach ATV DIN 18451: je Feld Länge × Höhe von der Aufstandsfläche bis Oberkante Seitenschutz (+1,00 m)
  function flaeche(model) {
    const by = {}; let A = 0, Ah = 0;
    for (const r of model.runs) { let a = 0, hmax = 0, len = 0;
      r.fields.forEach((f, i) => { const ds = r.decks[i]; if (!ds || !ds.length) return;
        const g = Math.min(r.G[i].gi, r.G[i].go, r.G[i + 1].gi, r.G[i + 1].go), h = Math.max(...ds) + 1.0 - g;
        a += f * h; hmax = Math.max(hmax, h); len += f; });
      if (!len) continue;
      const fak = C.hoehe.find(([u]) => hmax < u)[1]; // Höhenfaktor je Seite nach ihrer größten Gerüsthöhe
      const s = by[r.name] || (by[r.name] = { name: r.name, len: 0, h: 0, a: 0, ah: 0 });
      s.len += len; s.h = Math.max(s.h, hmax); s.a += a; s.ah += a * fak; A += a; Ah += a * fak; }
    return { A: Math.ceil(A), Ah, seiten: Object.values(by) };
  }
  function rechne(model, kind, opt) {
    const o = Object.assign({ kunde: 'privat', lk: 'lk3', pv: false }, opt);
    const F = flaeche(model), fz = o.fahrt;
    const t = fz ? Math.max(C.runden, Math.ceil(fz.min / C.runden) * C.runden) / 60 : null;
    const einsatz = t === null ? null : C.grund + C.fahrten * t * C.kolonne;
    const satz = C.satz[o.kunde][o.lk], hf = o.kunde === 'privat' ? F.Ah / Math.max(1e-9, F.A) : 1;
    const m2 = F.A * satz * hf;
    const pos = [];
    if (einsatz !== null) pos.push(['Einsatzpauschale (Grundbetrag ' + eur(C.grund) + ' + ' + C.fahrten + ' Fahrten × ' + f2(t) + ' h × ' + eur(C.kolonne) + ')', einsatz]);
    pos.push([`Gerüstfläche ${F.A} m² × ${f2(satz)} €${hf < 0.999 ? ' × Höhenfaktor ' + f2(hf) : ''}`, m2]);
    const netz = kind === 'dach' ? (model.counts['Schutznetz Dachfang (Meter)'] || 0) : 0;
    if (netz) pos.push([`Dachfang mit Fangnetz ${netz} lfm × ${eur(C.dachfang[o.kunde])}`, netz * C.dachfang[o.kunde]]);
    const sum = pos.reduce((s, p) => s + p[1], 0);
    const miete = Math.max(C.mieteMin, sum * C.mieteProzent / 100);
    const hinweise = [];
    if (fz && fz.luft > C.maxKm) hinweise.push(`Über ${C.maxKm} km Luftlinie: individuelle Anfrage.`);
    if (o.kunde === 'gewerblich' && F.A >= C.gewerbeIndividuellAb) hinweise.push(`Gewerblich ab ${C.gewerbeIndividuellAb} m²: individuell kalkulieren.`);
    if (o.pv) hinweise.push(`Photovoltaik: Miete erst ab der ${C.pvFreiWochen + 1}. Woche. Die PV-Pauschale 2027 ist noch nicht festgelegt, gerechnet ist hier die normale Formel.`);
    if (einsatz === null) hinweise.push('Fahrzeit fehlt noch, Einsatzpauschale nicht enthalten.');
    return { F, t, einsatz, satz, hf, m2, netz, pos, sum, miete, hinweise, fz, o };
  }
  const eur = v => Math.round(v).toLocaleString('de-DE') + ' €';
  return { C, fahrzeit, flaeche, rechne, eur };
})();
