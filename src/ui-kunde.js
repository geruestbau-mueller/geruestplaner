// ---------- Kunden-Oberfläche ----------
let RAW = null, MODEL = {}, opt = null, pvSides = new Set(), pin = null, pvAuto = false;
const ROOF = { '1000': 'Flachdach', '2100': 'Pultdach', '2200': 'Versetztes Pultdach', '3100': 'Satteldach', '3200': 'Walmdach', '3300': 'Krüppelwalmdach', '3400': 'Mansarddach', '3500': 'Zeltdach', '3600': 'Kegeldach', '3700': 'Kuppeldach', '3800': 'Sheddach', '3900': 'Bogendach', '4000': 'Turmdach', '5000': 'Mischform', '9999': 'Sonstige Dachform' };
const show = id => { for (const s of ['s2', 'sNo', 's3']) $(s).hidden = s !== id; };
function setLift(v) { lifts.forEach((g, i) => g.visible = i <= v); }
function applyMode() { if (kol) kol.visible = false; for (const t of tags) t.el.hidden = t !== pin; }
function afterScaffold() { applyMode(); }
function clearScaffold() { disposeTree(scafRoot); scafRoot = null; for (const t of tags) if (t !== pin) t.el.remove(); tags = pin ? [pin] : []; }
function addPin() {
  const t = RAW.target, F = MODEL.maler.F, src = t.roofs.length ? t.roofs.flat() : t.ground.map(p => [p[0], p[1], t.base + (t.h || 3)]);
  const cx = t.cx ?? t.ground.reduce((s, p) => s + p[0], 0) / t.ground.length, cy = t.cy ?? t.ground.reduce((s, p) => s + p[1], 0) / t.ground.length;
  const [X, Z] = F.loc(cx, cy), top = Math.max(...src.map(p => p[2])) - F.Z0;
  const el = document.createElement('div'); el.className = 'tag'; el.textContent = 'Ihr Haus'; $('tags').appendChild(el);
  pin = { p: [X, top + 2.2, Z], el }; tags.push(pin);
}
function camTo(v, dur = 900) { if (v) tween = { st: performance.now(), dur, p0: cam.position.clone(), t0: ctl.target.clone(), p1: new T.Vector3(...v[0]), t1: new T.Vector3(...v[1]) }; }
// Adresse, Autovervollständigung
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
const STEPNAME = { 'Adresse gefunden': 'Adresse gefunden', 'Gebäudemodell geladen': '3D-Gebäudemodell geladen', 'Gebäude gefunden': 'Ihr Haus gefunden', 'Gelände und Oberfläche': 'Gelände geladen', 'Luftbild geladen': 'Luftbild geladen', 'Luftbild fehlt': 'Luftbild nicht verfügbar' };
function log(k) { $('steps').insertAdjacentHTML('beforeend', `<li class="ok">✓ ${STEPNAME[k] || k}</li>`); }
// Schritt 1 → 2
$('f').onsubmit = async ev => { ev.preventDefault(); const a = inp.value.trim(); if (!a) return; closeSug();
  $('go').disabled = true; $('err').hidden = true; $('steps').innerHTML = '';
  $('s1').hidden = true; $('app').hidden = false; $('load').hidden = false; show(null);
  try { if (!renderer) init3d();
    const raw = await fetchRaw(a, log, PICK && PICK.text === a ? PICK : null);
    RAW = raw; opt = null; pvSides.clear(); ab = new Set(); for (const k in CACHE) delete CACHE[k]; pin = null; for (const t of tags) t.el.remove(); tags = [];
    MODEL = { maler: GP.layout(RAW, 'maler'), dach: GP.layout(RAW, 'dach') };
    buildScene(RAW, MODEL.maler); clearScaffold(); addPin();
    const m = MODEL.maler, rt = RAW.target.roofType, flat = rt === '1000' || m.pitch < 5;
    const facts = [['Dachform', (ROOF[rt] || (flat ? 'Flachdach' : 'Geneigtes Dach'))], ...(flat ? [] : [['Dachneigung', 'ca. ' + Math.round(m.pitch) + '°']]),
      ['Traufhöhe', 'ca. ' + f2(m.eaveMain) + ' m'], ['Gebäudehöhe', 'ca. ' + f2(RAW.target.h || 0) + ' m']];
    $('facts').innerHTML = facts.map(() => '<dt></dt><dd></dd>').join('');
    [...$('facts').children].forEach((el, i) => el.textContent = facts[i >> 1][i & 1]);
    document.querySelector('[data-k=dach] span').textContent = MODEL.dach.flat ? 'Abdichtung, Attika, Lichtkuppeln, mit Seitenschutz an der Dachkante' : 'Dacheindeckung, Dachrinne, Schornstein, mit Fangnetz an der Traufe';
    $('adr2').textContent = RAW.display; $('adr3').textContent = RAW.display;
    spinning = true; $('spin').setAttribute('aria-pressed', 'true'); $('load').hidden = true; show('s2');
  } catch (e) { $('app').hidden = true; $('s1').hidden = false; $('err').textContent = e.message + ' Bitte prüfen Sie die Adresse.'; $('err').hidden = false; }
  $('go').disabled = false; };
function reset() { $('app').hidden = true; $('s1').hidden = false; inp.value = ''; PICK = null; spinning = false; inp.focus(); }
$('again1').onclick = reset; $('again2').onclick = reset;
$('no').onclick = () => show('sNo');
$('yes').onclick = () => { show('s3'); spinning = false; $('spin').setAttribute('aria-pressed', 'false'); };
// Schritt 3: Varianten
function eaveSides() { const m = MODEL.dach, seen = [];
  for (const r of m.runs) { const eave = r.kindTop.filter(k => !k.gable).length >= r.kindTop.length / 2; const nm = r.name;
    if (eave && r.fields.length >= 3 && !seen.includes(nm)) seen.push(nm); }
  return seen; }
let timer = null;
function grow() { clearInterval(timer); let v = 0; setLift(0); timer = setInterval(() => { v++; setLift(v); if (v >= lifts.length - 1) clearInterval(timer); }, 260); }
let ab = new Set(); // vom Kunden abgewählte Seiten (Fassade/Dach)
const CACHE = {};
function modelFor(kind, excl) { const key = kind + '|' + [...excl].sort().join(','); if (!CACHE[key]) CACHE[key] = excl.size ? GP.layout(Object.assign({}, RAW, { exclude: excl }), kind) : MODEL[kind]; return CACHE[key]; }
function sideNames(kind) { const seen = []; for (const r of MODEL[kind].runs) if (r.fields.length && !seen.includes(r.name)) seen.push(r.name); return seen; }
function render() {
  document.querySelectorAll('.opt').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === opt)));
  $('pvBox').hidden = opt !== 'pv'; $('sideBox').hidden = !(opt === 'maler' || opt === 'dach');
  let model = null, kind = 'maler';
  if (opt === 'maler' || opt === 'dach') { kind = opt; const names = sideNames(kind);
    $('sides2').innerHTML = names.map(n => `<button data-s="${n}" aria-pressed="${!ab.has(n)}"></button>`).join('');
    [...$('sides2').children].forEach(b => { b.textContent = b.dataset.s; b.onclick = () => { if (!ab.has(b.dataset.s) && ab.size >= names.length - 1) return; ab.has(b.dataset.s) ? ab.delete(b.dataset.s) : ab.add(b.dataset.s); render(); }; });
    $('sideHint').textContent = ab.size ? `Abgewählt: ${[...ab].join(', ')}. Erneut antippen, um eine Seite wieder einzurüsten.` : 'Alle Seiten sind ausgewählt. Tippen Sie eine Seite an, um sie abzuwählen, zum Beispiel wenn dort angebaut ist oder nicht gearbeitet wird.';
    model = modelFor(kind, ab); }
  else if (opt === 'pv') { kind = 'dach'; const s = eaveSides();
    $('sides').innerHTML = s.map(n => `<button data-s="${n}" aria-pressed="${pvSides.has(n)}"></button>`).join('');
    [...$('sides').children].forEach(b => { b.textContent = b.dataset.s; b.onclick = () => { pvAuto = false; pvSides.has(b.dataset.s) ? pvSides.delete(b.dataset.s) : pvSides.add(b.dataset.s); render(); }; });
    $('pvHint').hidden = false; $('pvHint').textContent = !pvSides.size ? 'Bitte eine oder mehrere Seiten wählen.' : pvAuto ? (MODEL.dach.flat ? 'Flachdach: Gerüst rundum vorausgewählt. Bitte prüfen.' : 'Vorausgewählt ist die Seite, die am meisten nach Süden zeigt. Bitte prüfen und bei Bedarf ändern.') : '';
    if (pvSides.size) model = modelFor('dach', new Set(sideNames('dach').filter(n => !pvSides.has(n)))); }
  clearScaffold(); $('sum').hidden = !model; $('reqNote').hidden = true;
  if (!model) return;
  buildScaffold(model, kind); grow();
  const len = model.runs.reduce((a, r) => a + r.fields.reduce((x, y) => x + y, 0), 0), top = Math.max(...model.runs.flatMap(r => r.decks.flat()), 0);
  const what = opt === 'maler' ? (ab.size ? 'Fassadengerüst an ausgewählten Seiten' : 'Fassadengerüst rund ums Haus') : opt === 'dach' ? (MODEL.dach.flat ? 'Dachgerüst mit Seitenschutz an der Dachkante' : 'Dachgerüst mit Fangnetz an der Traufe') : 'Gerüst mit Fangnetz an der Modulseite' + (pvSides.size > 1 ? 'n' : '');
  $('sumTxt').innerHTML = '<b></b><p class="note" style="margin:4px 0 0"></p>';
  $('sumTxt').firstChild.textContent = what;
  kundePreis(model, kind);
  $('sumTxt').lastChild.textContent = `Gerüstlänge ca. ${f2(len)} m, oberste Arbeitsebene ca. ${f2(top)} m. Genaue Planung nach Ihrer Anfrage durch unseren Bauleiter.`;
}
const PV_PREF = ['Süd', 'Südwest', 'Südost', 'West', 'Ost', 'Nordwest', 'Nordost', 'Nord'];
document.querySelectorAll('.opt').forEach(b => b.onclick = () => { opt = b.dataset.k; pvSides.clear(); ab = new Set();
  if (opt === 'pv') { const s = eaveSides(); if (MODEL.dach.flat) s.forEach(x => pvSides.add(x)); else { const best = PV_PREF.map(p => s.find(x => x === p + 'seite')).find(Boolean) || s[0]; if (best) pvSides.add(best); } pvAuto = true; }
  render(); });
$('req').onclick = () => { $('reqNote').hidden = false; };
$('spin').onclick = () => { spinning = !spinning; $('spin').setAttribute('aria-pressed', String(spinning)); };
document.querySelectorAll('[data-cam]').forEach(b => b.onclick = () => camTo(views[b.dataset.cam]));
window.__GP_TEST = { setRaw: r => { $('s1').hidden = true; $('app').hidden = false; if (!renderer) init3d(); RAW = r; pin = null; tags = [];
  for (const k in CACHE) delete CACHE[k]; ab = new Set(); MODEL = { maler: GP.layout(RAW, 'maler'), dach: GP.layout(RAW, 'dach') }; buildScene(RAW, MODEL.maler); clearScaffold(); addPin();
  $('facts').innerHTML = '<dt>Dachform</dt><dd>Test</dd>'; $('load').hidden = true; show('s2'); } };

// ---------- Preis (Entwurf 2027) und Uploads ----------
let PN = 0;
async function kundePreis(model, kind) { const n = ++PN; $('priceTxt').textContent = 'wird berechnet …';
  if (!RAW.fahrt) RAW.fahrt = PREIS.fahrzeit(RAW.lat, RAW.lon); const fz = await RAW.fahrt; if (n !== PN) return;
  const P = PREIS.rechne(model, kind, { kunde: 'privat', lk: 'lk3', fahrt: fz, pv: opt === 'pv' }), e = PREIS.eur;
  if (fz.luft > PREIS_CFG.maxKm) { $('priceTxt').textContent = 'Ihr Haus liegt außerhalb unseres festen Einsatzgebiets. Wir prüfen Ihre Anfrage und melden uns mit einem Angebot.'; return; }
  const lo = Math.round(P.sum * 0.9 / 10) * 10, hi = Math.round(P.sum * 1.1 / 10) * 10;
  $('priceTxt').innerHTML = '<span class="big"></span><span class="l1"></span><br><span class="l2 note"></span>';
  $('priceTxt').querySelector('.big').textContent = `${e(lo)} bis ${e(hi)}`;
  $('priceTxt').querySelector('.l1').textContent = `für Auf- und Abbau, An- und Abfahrt${P.netz ? ', Fangnetz' : ''}, netto zzgl. 19 % MwSt.`;
  $('priceTxt').querySelector('.l2').textContent = `Miete ab Freigabe rund ${e(P.miete)} je Woche${opt === 'pv' ? ' (die ersten ' + PREIS_CFG.pvFreiWochen + ' Wochen inklusive)' : ''}. Gerüstfläche ca. ${P.F.A} m².`;
}
$('files').onchange = () => { const fs = [...$('files').files]; $('fileList').innerHTML = fs.map(() => '<li></li>').join('');
  [...$('fileList').children].forEach((li, i) => li.textContent = `${fs[i].name} (${Math.max(1, Math.round(fs[i].size / 1024))} KB)`); };
