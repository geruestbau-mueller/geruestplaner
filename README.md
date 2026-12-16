# Gerüstplaner – Testversion

Automatische Gerüstplanung aus den offenen Geodaten NRW. Adresse eingeben, nach
2–3 Sekunden steht das Haus in 3D mit geplantem Rux-Super-Gerüst da.
**Prototyp, nicht für Kunden freigegeben.**

## Zwei Apps

| Datei | Für wen | Inhalt |
|---|---|---|
| `kunde.html` | Kunde auf der Website | Adresse → „Ist das Ihr Haus?“ (Rohling in 3D) → Fassade / Dach / Photovoltaik, Gerüst baut sich auf. Keine Anker, keine Prüfpunkte, keine Materialliste. Preisfeld ist ein Platzhalter. |
| `intern.html` | Büro / Kolonne | Maler- oder Dachgerüst, Kunden- und Kolonnenansicht (Anker, Hindernisse), Materialliste, offene Prüfpunkte, Zeitmessung je Schritt. |

Beide sind einzelne HTML-Dateien ohne Server: herunterladen und in Chrome öffnen.
Als claude.ai-Artefakt laufen sie nicht, weil die Sandbox dort Abrufe bei den NRW-Servern blockiert.

## Datenquellen (alle frei, im Browser abgerufen, CORS ok)

- Adresssuche und Autovervollständigung: Photon (photon.komoot.io, OSM). Nur Fair-Use, **für den Livebetrieb einen Dienst mit Vertrag einsetzen**. ogc-api.nrw.de blockt Aufrufe von außen (403), Nominatim verbietet Autovervollständigung.
- Gebäude: LoD2-CityGML, 1-km-Kacheln von opengeodata.nrw.de (23–47 MB, größter Zeitblock). Dachform aus `bldg:roofType` (1000 Flach, 3100 Sattel, 3200 Walm …), Neigung aus den Dachflächen.
- Gelände/Oberfläche: WCS DGM1 / DOM1 (wcs.nrw.de), Bäume = DOM − DGM > 3,5 m.
- Luftbild: WMS DOP (wms.nrw.de).
- 3D: three.js r128.

Gemessen an drei Testadressen: 1,7 s, 2,7 s und 1,9 s.

## Aufbau des Codes (`src/`)

- `layout.js` – Modul `GP`: die eigentliche Gerüstlogik, unabhängig von der Darstellung. `GP.layout(raw, 'maler'|'dach')` liefert Felder, Ebenen, Beläge, Materialzählung und Prüfpunkte. Kann so in den Rechner übernommen werden.
- `core.js` – Datenabruf (`fetchRaw`), CityGML-/TIFF-Parser, 3D-Szene und Gerüstzeichnung.
- `ui-intern.js` / `ui-kunde.js` – die beiden Oberflächen.
- `shell.html` / `shell-kunde.html` – HTML/CSS-Rahmen.
- `build.py` – setzt alles zu `../intern.html` und `../kunde.html` zusammen: `cd src && python3 build.py`.

## Regeln dieser Version

- Rux Super 65: Wandabstand 0,30 m, Regelfeld 2,50 m, je Seite ein Passfeld 3,00 / 2,00 / 1,50 / 1,00 m; längere Seiten laufen an den Ecken durch.
- Malergerüst: alle 2 m eine Lage, ein gemeinsames Ebenenraster fürs ganze Haus, oberste Lage 1,00 m unter der Haupttraufe, Giebel treppen ab. Erste Lage frühestens 1,50 m über dem tiefsten Geländepunkt des Feldes (auf der hohen Seite mind. 0,50 m Luft), Ziel rund 2,40 m: Das gemeinsame Raster wird dafür verschoben: oberste Lage 1,00–2,00 m unter der Traufe (Malergerüst) bzw. 1,00–1,50 m (Dachgerüst). Felder mit erster Lage über 2,80 m bekommen einen Hinweis.
- Giebel: Feldeinteilung symmetrisch zum First, ein Feld mittig unter dem First, Passfelder außen. Giebellagen enden 0,20 m unter der Dachlinie am niedrigeren Stiel des Feldes (Dachüberstand), Lagen über Traufhöhe links/rechts gespiegelt.
- Umlauf: Wo ein Lauf um die Ecke in den nächsten übergeht, entfällt der Stirnseitenschutz (`joinStart`/`joinEnd`).
- Dachüberstand: nicht in LoD2, Vorgabe 0,50 m; in `intern.html` vom Bauleiter änderbar (Feld „Dachüberstand“). Bei Testhaus (Ist-Wert 0,80 m) streute die Messung aus dem TrueDOP zwischen 0,3 und 1,1 m → nicht automatisch verwenden. Abstand Traufkante–Schutzwand mindestens 0,30 m, sonst Konsole 0,36 m außen (wird in der Materialliste gezählt).
- Hang: Ausgleich mit Rahmen 2,00 m bzw. Ausgleichsrahmen 1,00 / 0,50 m, Spindeln 0–0,60 m.
- Dachgerüst (wie Rux-Konfigurator): Schutzwand 2,00 m an den Traufen mit durchgehendem Schutznetz je Laufabschnitt, Schutzwandpfosten je Stiel, Netz-Endpfosten an beiden Enden; Ortgang: gestufte Giebelfelder unter der Dachlinie mit normalem Geländer, keine verlängerten Pfosten. Flachdach (roofType 1000 oder < 5°): umlaufend Seitenschutz bis 1,00 m über Dachkante, keine Schutzwand.
- Mehrteilige Gebäude: eingerüstet wird der gemeinsame Außenumriss aller Gebäudeteile (`GP.outline`).
- Bäume: Spitze im Oberflächenmodell > 3,5 m über Gelände **und** grün im Luftbild (Excess Green ≥ 0,06). Filtert Materialstapel, Regale, Kräne.
- Zugang: Leitergang im zweiten Feld der längsten Seite. Ein außenliegender Treppenturm ist im Code vorbereitet (`TREPPE` in layout.js), aber vorerst abgeschaltet.
- Photovoltaik: Gerüst mit Fangnetz an der Traufseite; vorausgewählt ist die Seite, die am meisten nach Süden zeigt (Flachdach: alle Seiten), der Kunde kann ändern.

## Bekannte Lücken / Ideen für Mike

1. Eigener Adressdienst mit Schlüssel statt Photon.
2. LoD2-Kachel serverseitig vorverarbeiten (pro Gebäude statt 40 MB je Abruf) → deutlich unter 1 s.
3. Preis aus dem Angebotsrechner einsetzen (Gerüstfläche liegt aus der Planung vor).
4. Gauben: Das DOM per WCS hat nur 1 m Raster, Gauben auf Einfamilienhäusern verschwimmen. Besser: Laserpunktwolke NRW (3D-Messdaten, LAS) serverseitig je Gebäude auswerten. Fenster, Türen, Markisen fehlen. Haustür soll der Kunde per Klick markieren (Breite noch ungeklärt).
5. Geplantes Gerüst als Datensatz am Lead speichern, bei Kundenbestätigung einfrieren (Version 1), im Dashboard per Klick in die Baustellenakte übernehmen.
6. Kundenseite: „Nein, stimmt nicht“ → bisherige Maßeingabe, Lead markieren „Gebäude nicht bestätigt“.

## Preislogik 2027 (Entwurf, 16.12.2026) – `src/preis.js`

- Montage = Einsatzpauschale + Gerüstfläche × m²-Satz × Höhenfaktor (nur privat, je Seite nach größter Gerüsthöhe).
- Einsatzpauschale = Grundbetrag 700 € + 4 Fahrten × einfache Fahrzeit (auf 15 min aufgerundet) × 210 €/h. Gleichzeitig Mindestpreis.
- m²-Sätze: privat 5,00 / 5,70 €, gewerblich 4,50 / 5,20 € (LK 3 / LK 4). Dachfang Netz 12 / 10 €/lfm.
- Miete je angefangene Woche ab Freigabe: 5 % aller Positionen, mindestens 75 €. PV: erste 2 Wochen inklusive.
- Gerüstfläche nach ATV DIN 18451 aus der Einteilung: je Feld Länge × (oberste Lage + 1,00 m − tiefster Geländepunkt).
- Fahrzeit: Test über den öffentlichen OSRM-Server (nur für den Prototyp, Nutzungsbedingungen beachten), sonst Schätzung aus Luftlinie. Für den Betrieb einen eigenen Routing-Dienst oder einen bezahlten Dienst nehmen.
- Alle Werte stehen in `PREIS_CFG` und gehören später in die Einstellungsmaske im Dashboard. In `intern.html` lassen sie sich zum Testen ändern.
- Kunde: Datei-Upload (Fotos, Pläne als Bild oder PDF) ist im Prototyp nur Oberfläche, es wird nichts übertragen.

## Aufgabe für Mike: Laserscan-Punktwolke serverseitig (vereinbart 16.12.2026)

- Quelle: Geobasis NRW, 3D-Messdaten Laserscanning, LAZ je km², z. B. `https://www.opengeodata.nrw.de/produkte/geobasis/hm/3dm_l_las/3dm_l_las/3dm_32_370_5646_1_nw.laz` (rund 125 MB, 4–10 Punkte/m², Stand je nach Gebiet, hier 2021).
- Ziel: Schornsteine, Gauben, Dachüberstände und Vordächer genauer erkennen, als es das nDOM 0,5 m im Browser kann. Dachfenster bleiben nur im Luftbild sichtbar.
- Vorschlag: Kachel auf dem Server holen und zwischenspeichern, Punkte im Gebäudeumriss + 2 m ausschneiden (PDAL), je Haus eine kleine Datei (Punkte oder 0,25-m-Raster) an den Planer liefern. Der Planer nutzt heute schon `raw.ndom` (0,5 m) — ein feineres Raster kann an derselben Stelle eingesetzt werden.
