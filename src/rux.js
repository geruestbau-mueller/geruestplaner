// ---------- Rux Super 65: Zuordnung der Planer-Stückliste zu Artikelnummern ----------
// Quelle: Bauteilkatalog im Scafom-rux-Konfigurator (abgerufen 16.12.2026, Angaben dort „unverbindliche Richtwerte“).
// Nur Artikelnummer, Bezeichnung, Maß und Gewicht. Teile ohne Katalogeintrag bleiben als eigene Zeile stehen.
const RUX = (() => {
  const K = { // Art.-Nr.: [Bezeichnung, Gewicht kg]
    '01525': ['Vertikalrahmen Stahl SUPER 65 0,50 x 0,65 m', 8.2], '01526': ['Vertikalrahmen Stahl SUPER 65 1,00 x 0,65 m', 11.7],
    '01531': ['Vertikalrahmen Stahl SUPER 65 1,50 x 0,65 m', 15.4], '01538': ['Vertikalrahmen Stahl SUPER 65 2,00 x 0,65 m', 18.9],
    '00357': ['Gewindefußplatte Ø 38 mm 0,30 m', 2.8], '01075': ['Gerüstbohle Holz 45 mm 1,00 x 0,24 m (Unterlage)', 6.0],
    '04590': ['Belagbohle Stahl ULTRA 0,65 x 0,29 m', 4.0], '04591': ['Belagbohle Stahl ULTRA 1,00 x 0,29 m', 6.2], '04592': ['Belagbohle Stahl ULTRA 1,50 x 0,29 m', 9.3],
    '04593': ['Belagbohle Stahl ULTRA 2,00 x 0,29 m', 12.4], '04594': ['Belagbohle Stahl ULTRA 2,50 x 0,29 m', 15.7], '04595': ['Belagbohle Stahl ULTRA 3,00 x 0,29 m', 18.3],
    '04741': ['Alu-Leitergangsrahmen Robust mit Leiter 2,50 x 0,58 m', 23.5], '04742': ['Alu-Leitergangsrahmen Robust mit Leiter 3,00 x 0,58 m', 26.0],
    '00691': ['Rückengeländer 0,65 m', 1.2], '00693': ['Rückengeländer 1,00 m', 1.8], '00694': ['Rückengeländer 1,50 m', 2.7], '00695': ['Rückengeländer 2,00 m', 3.6], '00696': ['Rückengeländer 2,50 m', 4.4], '00697': ['Rückengeländer 3,00 m', 5.3],
    '01058': ['Bordbrett 0,65 x 0,15 m', 2.3], '01066': ['Bordbrett 1,00 x 0,17 m', 3.1], '01061': ['Bordbrett 1,50 x 0,17 m', 4.6], '01062': ['Bordbrett 2,00 x 0,17 m', 6.0], '01063': ['Bordbrett 2,50 x 0,17 m', 7.5], '01064': ['Bordbrett 3,00 x 0,17 m', 8.9],
    '01544': ['Stirngeländer-Rahmen 1,00 x 0,65 m', 11.5], '01546': ['Geländerpfosten mit Traverse 1,00 x 0,65 m', 5.9], '00686': ['Geländerpfosten 1,05 m', 4.2],
    '01548': ['Geländerpfosten mit Traverse für Schutznetz 2,00 x 0,65 m', 9.4], '00689': ['Geländerpfosten ohne Traverse für Schutznetz 2,00 m (Netz-Endpfosten)', 8.0],
    '00594_19': ['Kupplungskonsole 0,30 m mit Stutzen', 4.0], '00610': ['Diagonale für Feld 2,50 x 2,00 m (Länge 3,20 m)', 9.2], '04963': ['Normalkupplung BB metrisch', 1.3]
  };
  const L = { '0,65': '0', '1,00': '1', '1,50': '2', '2,00': '3', '2,50': '4', '3,00': '5' };
  const belag = ['04590', '04591', '04592', '04593', '04594', '04595'], holm = ['00691', '00693', '00694', '00695', '00696', '00697'], bord = ['01058', '01066', '01061', '01062', '01063', '01064'];
  // Planer-Bezeichnung → [[Art.-Nr., Faktor], ...]; null = kein Katalogteil
  function zuordnen(name) {
    let m;
    if (/^Stellrahmen 2,00/.test(name)) return [['01538', 1]];
    if (/^Ausgleichsrahmen 1,00/.test(name)) return [['01526', 1]];
    if (/^Ausgleichsrahmen 0,50/.test(name)) return [['01525', 1]];
    if (/^Fußspindel/.test(name)) return [['00357', 1]];
    if (name === 'Unterlagsbohle') return [['01075', 1]];
    if ((m = name.match(/^Durchstiegsbelag (\d,\d\d) m/))) return m[1] === '3,00' ? [['04742', 1]] : m[1] === '2,50' ? [['04741', 1]] : null;
    if ((m = name.match(/^Belag (\d,\d\d) m$/)) && L[m[1]]) return [[belag[L[m[1]]], 2]]; // zwei Bohlen 0,29 m je Feld (Systembreite 0,65 m)
    if ((m = name.match(/^Geländerholm (\d,\d\d) m/)) && L[m[1]]) return [[holm[L[m[1]]], 1]];
    if ((m = name.match(/^Bordbrett (\d,\d\d) m/)) && L[m[1]]) return [[bord[L[m[1]]], 1]];
    if (/^Stirnseitenschutz/.test(name)) return [['01544', 0.5]]; // Planer zählt 2 Holme je Stirnseite, Rux hat einen Stirngeländer-Rahmen
    if (name === 'Geländerpfosten oberste Lage') return [['01546', 1]];
    if (/^Geländerpfosten verlängert/.test(name)) return [['00686', 1]];
    if (name === 'Schutzwandpfosten 2,00 m') return [['01548', 1]];
    if (name === 'Netz-Endpfosten') return [['00689', 1]];
    if (/^Konsole 0,36/.test(name)) return [['00594_19', 1]];
    if (name === 'Vertikaldiagonale') return [['00610', 1]];
    if (name === 'Gerüsthalter + Ringschraube') return [['04963', 1]];
    return null;
  }
  function liste(counts) {
    const rux = {}, eigen = [];
    for (const [name, n] of Object.entries(counts)) { if (!(n > 0)) continue; const z = zuordnen(name);
      if (!z) { eigen.push({ name, n }); continue; }
      for (const [nr, f] of z) { const r = rux[nr] || (rux[nr] = { nr, name: K[nr][0], kg: K[nr][1], n: 0, aus: [] }); r.n += n * f; r.aus.push(name); } }
    const rows = Object.values(rux).map(r => Object.assign(r, { n: Math.ceil(r.n - 1e-9) })).sort((a, b) => a.nr.localeCompare(b.nr));
    if (counts['Gerüsthalter + Ringschraube']) eigen.push({ name: 'Gerüsthalter (Länge nach Wandabstand) + Ringschraube', n: counts['Gerüsthalter + Ringschraube'] });
    const kg = rows.reduce((s, r) => s + r.n * r.kg, 0);
    return { rows, eigen, kg };
  }
  return { liste, K };
})();
