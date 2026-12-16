// ---------- UI ----------
let RAW = null, kind = 'maler', mode = 'kunde';
function setLift(v) { lifts.forEach((g, i) => g.visible = i <= v); $('lift').value = v; }
function afterScaffold() { $('lift').max = lifts.length - 1; setLift(lifts.length - 1); applyMode(); }
function applyMode() { if (kol) kol.visible = mode === 'kol'; for (const t of tags) t.el.hidden = !!t.kol && mode !== 'kol';
  $('mKunde').setAttribute('aria-pressed', mode === 'kunde'); $('mKol').setAttribute('aria-pressed', mode === 'kol'); $('kMaler').setAttribute('aria-pressed', kind === 'maler'); $('kDach').setAttribute('aria-pressed', kind === 'dach'); }
function showModel(first) {
  const model = GP.layout(RAW, kind);
  if (first) buildScene(RAW, model);
  buildScaffold(model, kind);
  $('flags').innerHTML = model.flags.map(([h, t]) => `<li><span class="flag">${h}.</span> ${t}</li>`).join('');
  { const R = RUX.liste(model.counts), kgf = v => v.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' kg';
    $('mat').innerHTML = '<tr class="mh"><td>Art.-Nr.</td><td>Rux Super 65</td><td>Stück</td><td>Gewicht</td></tr>' + R.rows.map(() => '<tr><td class="nr"></td><td></td><td></td><td></td></tr>').join('')
      + (R.eigen.length ? '<tr class="mh"><td></td><td>Ohne Rux-Artikel</td><td>Stück</td><td></td></tr>' + R.eigen.map(() => '<tr><td></td><td></td><td></td><td></td></tr>').join('') : '')
      + '<tr class="mt"><td></td><td>Gewicht Rux-Teile</td><td></td><td></td></tr>';
    const trs = [...$('mat').querySelectorAll('tr')].filter(t => !t.classList.contains('mh'));
    R.rows.forEach((r, i) => { const c = trs[i].cells; c[0].textContent = r.nr; c[1].textContent = r.name; c[1].title = 'aus: ' + r.aus.join(', '); c[2].textContent = r.n; c[3].textContent = kgf(r.n * r.kg); });
    R.eigen.forEach((r, i) => { const c = trs[R.rows.length + i].cells; c[1].textContent = r.name; c[2].textContent = r.n; });
    trs[trs.length - 1].cells[3].textContent = kgf(R.kg);
    const nl = +String($('nutzlast').value).replace(',', '.'); $('touren').textContent = nl > 0 ? `${Math.ceil(R.kg / (nl * 1000))} LKW-Fahrt${Math.ceil(R.kg / (nl * 1000)) > 1 ? 'en' : ''} je Richtung bei ${f2(nl)} t Nutzlast (ohne Netze und Gerüsthalter)` : 'Nutzlast eintragen, dann rechnet der Planer die LKW-Fahrten.'; LASTM = model; }
  $('matTitle').textContent = 'Materialliste ' + (kind === 'dach' ? 'Dachgerüst' : 'Malergerüst');
  renderPreis(model);
  $('chips').innerHTML = [['Gerüstlänge', f2(model.len) + ' m'], ['Felder', model.nFields], ['Teile', model.total], ['Traufe', '+' + f2(model.eaveMain) + ' m'], ['Dach', Math.round(model.pitch) + '°']].map(([a, b]) => `<span>${a} <b>${b}</b></span>`).join('');
}

let PICK = null, sugT = 0, sugN = 0, sugI = -1, SUG = [];
const sug = $('sug'), inp = $('addr');
function closeSug() { sug.hidden = true; inp.setAttribute('aria-expanded', 'false'); sugI = -1; }
function drawSug() { sug.innerHTML = SUG.map((s, i) => `<li role="option" id="sug${i}" aria-selected="${i === sugI}" data-i="${i}"><b></b><span></span></li>`).join('');
  [...sug.children].forEach((li, i) => { li.firstChild.textContent = SUG[i].a; li.lastChild.textContent = SUG[i].b; });
  sug.hidden = !SUG.length; inp.setAttribute('aria-expanded', String(!!SUG.length)); if (sugI >= 0) inp.setAttribute('aria-activedescendant', 'sug' + sugI); }
function choose(i) { const s = SUG[i]; if (!s) return; PICK = s; inp.value = s.text; closeSug(); if (s.hn) $('f').requestSubmit(); else inp.focus(); }
inp.addEventListener('input', () => { PICK = null; clearTimeout(sugT); const q = inp.value.trim(); if (q.length < 4) { SUG = []; closeSug(); return; }
  sugT = setTimeout(async () => { const n = ++sugN; try { const j = await (await fetch(PHOTON(q))).json(); if (n !== sugN) return;
    const seen = new Set(); SUG = (j.features || []).filter(f => f.properties.state === 'Nordrhein-Westfalen').map(f => { const p = f.properties;
      return { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], hn: p.housenumber, text: adrText(p), a: [p.street || p.name, p.housenumber].filter(Boolean).join(' '), b: [p.postcode, p.city || p.district].filter(Boolean).join(' ') + (p.housenumber ? '' : ' · Hausnummer ergänzen') }; })
      .filter(s => !seen.has(s.text) && seen.add(s.text)).slice(0, 6); sugI = -1; drawSug(); } catch (e) { closeSug(); } }, 220); });
inp.addEventListener('keydown', e => { if (sug.hidden) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sugI = (sugI + (e.key === 'ArrowDown' ? 1 : SUG.length - 1)) % SUG.length; drawSug(); }
  else if (e.key === 'Enter' && sugI >= 0) { e.preventDefault(); choose(sugI); } else if (e.key === 'Escape') closeSug(); });
sug.addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); choose(+li.dataset.i); } });
inp.addEventListener('blur', () => setTimeout(closeSug, 150));
const st = $('status');
function log(k, ms, extra) { st.insertAdjacentHTML('beforeend', `<div><span class="ok">✓ ${k}${extra ? ' · ' + extra : ''}</span><span>${(ms / 1000).toFixed(1)} s</span></div>`); }
$('f').onsubmit = async ev => { ev.preventDefault(); const a = $('addr').value.trim(); if (!a) return; closeSug();
  $('go').disabled = true; st.hidden = false; st.innerHTML = '<div><b>Plane …</b><span></span></div>';
  try { if (!renderer) init3d(); $('empty').hidden = true;
    RAW = await fetchRaw(a, log, PICK && PICK.text === a ? PICK : null); $('ueber').value = '0.50'; const t1 = performance.now(); showModel(true); log('Gerüst eingeteilt und gezeichnet', performance.now() - t1);
    st.insertAdjacentHTML('beforeend', `<div style="border-top:1px solid #3a3f45;margin-top:6px;padding-top:6px"><b>Gesamt</b><b>${(RAW.total + (performance.now() - t1) / 1000).toFixed(1)} s</b></div>`);
    if (RAW.nearEdge) st.insertAdjacentHTML('beforeend', '<div class="note" style="color:#c9ccd0">Gebäude am Kachelrand: Nachbarhäuser jenseits der Kachel fehlen.</div>');
    $('bar').hidden = false; setTimeout(() => { st.hidden = true; }, 9000);
  } catch (e) { st.insertAdjacentHTML('beforeend', `<div class="err">✗ ${e.message}</div>`); }
  $('go').disabled = false; };
$('kMaler').onclick = () => { kind = 'maler'; RAW && showModel(false); };
$('kDach').onclick = () => { kind = 'dach'; RAW && showModel(false); };
$('mKunde').onclick = () => { mode = 'kunde'; applyMode(); }; $('mKol').onclick = () => { mode = 'kol'; applyMode(); };
$('lift').oninput = () => setLift(+$('lift').value);
$('ueber').onchange = () => { const v = Math.max(0, Math.min(1.5, +String($('ueber').value).replace(',', '.') || 0)); if (RAW) { RAW.over = { eave: v, verge: v }; showModel(true); } };
let timer = null; $('play').onclick = () => { clearInterval(timer); let v = 0; setLift(0); timer = setInterval(() => { v++; setLift(v); if (v >= lifts.length - 1) clearInterval(timer); }, 700); };
$('spin').onclick = () => { spinning = !spinning; $('spin').setAttribute('aria-pressed', spinning); };
document.querySelectorAll('[data-cam]').forEach(b => b.onclick = () => { const v = views[b.dataset.cam]; if (!v) return; tween = { st: performance.now(), dur: 900, p0: cam.position.clone(), t0: ctl.target.clone(), p1: new T.Vector3(...v[0]), t1: new T.Vector3(...v[1]) }; });
window.__GP_TEST = { cam: (p, t) => { tween = null; cam.position.set(...p); ctl.target.set(...t); }, setRaw: r => { RAW = r; if (!renderer) init3d(); $('empty').hidden = true; showModel(true); $('bar').hidden = false; } };
// ---------- Preis (Entwurf 2027) ----------
let LAST = null;
const cfgGet = p => p.split('.').reduce((o, k) => o[k], PREIS_CFG), cfgSet = (p, v) => { const ks = p.split('.'), last = ks.pop(); ks.reduce((o, k) => o[k], PREIS_CFG)[last] = v; };
document.querySelectorAll('[data-c]').forEach(el => { el.value = cfgGet(el.dataset.c); el.onchange = () => { const v = +String(el.value).replace(',', '.'); if (isFinite(v)) cfgSet(el.dataset.c, v); renderPreis(); }; });
['pKunde', 'pLk', 'pMin'].forEach(id => $(id).onchange = () => renderPreis());
async function ensureFahrt() { if (!RAW) return null; if (!RAW.fahrt) RAW.fahrt = PREIS.fahrzeit(RAW.lat, RAW.lon); return RAW.fahrt; }
async function renderPreis(model) { if (model) LAST = model; if (!LAST || !RAW) return; const out = $('pOut');
  let fz = await ensureFahrt(); const man = $('pMin').value.trim(); if (man !== '') fz = Object.assign({}, fz, { min: +man.replace(',', '.'), quelle: 'von Hand' });
  const P = PREIS.rechne(LAST, kind, { kunde: $('pKunde').value, lk: $('pLk').value, fahrt: fz }), e = PREIS.eur;
  const rows = [];
  rows.push(`<tr class="pside"><td>Fahrzeit Lager → Baustelle (${fz.quelle})</td><td>${Math.round(fz.min)} min · ${Math.round(fz.km)} km</td></tr>`);
  for (const s of P.F.seiten) rows.push(`<tr class="pside"><td>${s.name}: ${f2(s.len)} m × bis ${f2(s.h)} m hoch</td><td>${Math.round(s.a)} m²</td></tr>`);
  for (const [t, v] of P.pos) rows.push(`<tr><td></td><td>${e(v)}</td></tr>`);
  rows.push(`<tr class="ptot"><td>Montage netto</td><td>${e(P.sum)}</td></tr>`);
  rows.push(`<tr><td>Miete je angefangene Woche ab Freigabe (${f2(PREIS_CFG.mieteProzent)} % aller Positionen, mind. ${e(PREIS_CFG.mieteMin)})</td><td>${e(P.miete)}</td></tr>`);
  rows.push(`<tr class="pside"><td>Beispiel 4 Wochen: Montage + 4 × Miete</td><td>${e(P.sum + 4 * P.miete)}</td></tr>`);
  out.className = ''; out.innerHTML = `<table>${rows.join('')}</table>` + (P.hinweise.length ? `<p class="note">${P.hinweise.map(h => '• ' + h).join('<br>')}</p>` : '') + '<p class="note">Fläche nach ATV DIN 18451: je Feld Länge × Höhe vom tiefsten Geländepunkt bis Oberkante Seitenschutz (oberste Lage + 1,00 m). Alles netto.</p>';
  const tds = out.querySelectorAll('tr:not(.pside):not(.ptot) td:first-child'); P.pos.forEach((p, k) => tds[k].textContent = p[0]);
}

$('hausAus').onclick = () => { HAUS_AUS = !HAUS_AUS; $('hausAus').setAttribute('aria-pressed', HAUS_AUS); hausZeigen(); };
$('detail').onclick = () => { DETAIL = !DETAIL; $('detail').setAttribute('aria-pressed', DETAIL); if (RAW) showModel(false); };

let LASTM = null; $('nutzlast').oninput = () => { if (LASTM) showModel(false); };
