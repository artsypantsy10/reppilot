# RepPilot – Workout-App fürs iPhone (PWA)

Stand: **Version 0.5** (alle 4 Schritte + neues Design und Muskel-Figur) – Übungsbibliothek, Workout-Planung, Workout-Modus, Kamera-Rep-Tracking und Statistiken

## Tech-Stack (und warum)

| Baustein | Wahl | Begründung |
|---|---|---|
| Plattform | Progressive Web App (läuft in Safari, „Zum Home-Bildschirm“) | Kein Mac, kein Xcode, kein Apple-Developer-Konto nötig. Startet im Vollbild wie eine App. |
| Sprache | Modernes JavaScript (ES-Module), HTML, CSS – **ohne Build-Schritt** | Du kannst die Dateien direkt hochladen, ohne Node/npm. |
| Datenbank | IndexedDB (eingebaut in Safari) | Lokale Datenbank für die PWA (die Web-Entsprechung zu SQLite); speichert auch Bilder als Blob. |
| Offline | Service Worker (`sw.js`) | App startet auch ohne Netz. |
| Kamera (Schritt 3) | MediaPipe Pose Landmarker (WebAssembly + GPU im Browser) | Läuft komplett auf dem Gerät, es werden keine Bilder hochgeladen. |
| Diagramme (Schritt 4) | Eigene SVG-Diagramme | Keine externe Abhängigkeit, offline-fähig. |

## Ordnerstruktur

```
reppilot/
├── index.html              App-Hülle, iOS-Meta-Tags
├── manifest.webmanifest    Name, Icons, Vollbild-Modus
├── sw.js                   Offline-Cache (VERSION bei Änderungen erhöhen!)
├── css/app.css             Design: Dark Mode, hoher Kontrast, große Buttons
├── icons/                  App-Icons
└── js/
    ├── app.js              Start, Tab-Leiste, Routen
    ├── router.js           Hash-Router (#/workouts/123)
    ├── db.js               IndexedDB, Migrationen, Export/Import
    ├── models.js           Datenmodell, Supersatz-Logik, Dauer-Schätzung
    ├── seed.js             Standardübungen
    ├── ui.js               DOM-Helfer, Icons, Dialoge, Toasts
    ├── sortable.js         Drag & Drop per Finger
    ├── pose/
    │   ├── landmarker.js   lädt MediaPipe Pose (Version fest auf 1.2.3)
    │   ├── presets.js      Erkennungsregeln pro Übung  ← Schwellwerte hier
    │   ├── metrics.js      Gelenkwinkel, Bildausschnitt, Ausführungs-Hinweise
    │   ├── repCounter.js   Zustandsmaschine mit Hysterese
    │   ├── calibration.js  Kalibrierung (Schwellwerte aus 3 Wiederholungen)
    │   └── tracker.js      Kamera, Skelett-Overlay, Anzeige, Ansagen
    ├── muscles.js          Muskelbelastung (Sätze pro Muskelgruppe, Stufen)
    ├── muscleMap.js        SVG-Körperfigur vorne/hinten
    ├── stats.js            Kennzahlen, 1RM, Rekorde, Wochen/Monate, Streak
    ├── charts.js           SVG-Diagramme (Linie, Säulen) mit Tipp-Tooltip
    ├── csv.js              CSV-Export (Excel-tauglich)
    ├── format.js           deutsche Zahlen-/Datumsformate
    ├── training.js         Trainings-Logik: Session, Ablauf, Supersatz-Runden, Statistik
    ├── startTraining.js    Training starten / laufendes fortsetzen
    ├── device.js           Ton, Sprachausgabe, Vibration, Bildschirm anlassen
    ├── theme.js, util.js, version.js
    └── views/              eine Datei pro Bildschirm
        ├── plan.js         Wochenplan
        ├── workouts.js     Workout-Liste
        ├── workoutEdit.js  Workout-Editor
        ├── exercises.js    Übungsbibliothek
        ├── exerciseEdit.js Übung anlegen/bearbeiten
        ├── pickers.js      Auswahl-Dialoge
        ├── train.js        Workout-Modus (Satz, Pause, Übersicht, Zusammenfassung)
        ├── cameraTest.js   Kamera testen & kalibrieren
        ├── poseSettings.js Kamera-Einstellungen im Übungs-Editor
        ├── statsView.js    Statistik-Tab
        ├── muscleCard.js   Karte „Muskeln diese Woche“
        ├── exerciseStats.js Verlauf + Rekorde einer Übung
        ├── sessionDetail.js ein abgeschlossenes Training
        ├── body.js         Körpergewicht & Maße
        ├── more.js         Einstellungen, Backup, Export
        └── notFound.js
```

## Datenmodell

Jeder Datensatz hat `id` (UUID), `createdAt`, `updatedAt`, `rev` und `deletedAt`
(Soft-Delete). Damit ist später ein Cloud-Sync möglich: pro ID gewinnt die neuere
Version, Löschungen werden wie normale Änderungen übertragen. Der JSON-Import nutzt
genau diese Regel schon heute.

| Store | Inhalt | ab Schritt |
|---|---|---|
| `exercises` | name, description, muscleGroup, equipment, trackingType (`reps`, `weight_reps`, `time`, `distance`), notes, image (Blob), builtIn, poseRuleId, pose { enabled, joint, side, camera, rest, active } | 1, 3 |
| `workouts` | name, notes, items[] → { exerciseId, supersetGroup, restSec, sets[] → { reps, weight, duration, distance } } | 1 |
| `plan` | workoutId, date, repeatWeekly, skipDates[], untilDate | 1 |
| `sessions` | Trainingseinheit: workoutId, workoutName, status (active/done), startedAt, endedAt, notes, plan {entryId, date}, current (aktueller Satz), rest {endsAt, total}, items[] → Kopie der Workout-Übungen mit sets[] → { target, actual, done, skipped, completedAt, source } | 2 |
| `records` | Aktueller Bestwert je Übung und Rekordart, ID = `exerciseId:typ` (maxWeight, e1rm, volume, maxReps, totalReps, maxDuration, maxDistance), value, sessionId, achievedAt. Ist ein Zwischenspeicher: wird nach jedem Training, Löschen und Import aus den Trainings neu berechnet | 4 |
| `bodyMetrics` | date, weight, chest, waist, hips, arm, thigh (ein Eintrag pro Tag) | 4 |
| `settings` | Schlüssel/Wert (Theme, …) | 1 |

Alle Stores sind schon angelegt, spätere Schritte brauchen also keinen Daten-Umbau.

## Navigation

Tab-Leiste: **Plan** · **Workouts** · **Statistik** · **Übungen** · **Mehr**.
Vollbild ohne Tab-Leiste: Workout-Modus (`#/train/…`) und Kamera-Test (`#/camera/…`).

## Starten

### A) Auf dem iPhone (dauerhaft, empfohlen) – GitHub Pages, kostenlos
Kamera und Offline-Modus brauchen HTTPS, das liefert GitHub Pages mit.
1. Auf github.com ein Konto anlegen → **New repository** → Name `reppilot`, *Public*.
2. **Add file → Upload files** → den *Inhalt* des Ordners `reppilot` hochladen
   (`index.html` muss ganz oben liegen, nicht in einem Unterordner) → **Commit**.
   Tipp: Am iPhone die ZIP in der Dateien-App antippen, dann wird sie entpackt.
   Das Hochladen klappt am bequemsten an einem beliebigen Computer (auch Windows).
3. **Settings → Pages** → Source: *Deploy from a branch*, Branch `main`, Ordner `/ (root)` → Save.
4. Nach 1–2 Minuten `https://<dein-name>.github.io/reppilot/` in Safari öffnen.
5. **Teilen → Zum Home-Bildschirm**.

### B) Lokal an einem Computer
```bash
cd reppilot
python3 -m http.server 8000      # oder: npx serve
```
Dann `http://localhost:8000` öffnen (Chrome/Safari, Entwicklertools auf iPhone-Größe stellen).

### Updates einspielen
Dateien ersetzen und in `sw.js` **und** `js/version.js` die Version erhöhen.
Das iPhone lädt die neue Version beim nächsten Start im Hintergrund und zeigt sie
beim übernächsten Öffnen an (App einmal ganz schließen und neu öffnen).

## Testen (Checkliste Schritt 1)
- [ ] Übungen: 7 Standardübungen da · Suche „kniebeu“ findet Kniebeugen · Filter Beine/Kurzhanteln
- [ ] Eigene Übung mit Foto anlegen, bearbeiten, löschen
- [ ] Workout anlegen, 3–4 Übungen hinzufügen, Gewicht „12,5“ eintippen
- [ ] Am Griff ⠿ ziehen → Reihenfolge ändert sich · Alternativ „⋯ → Nach oben/unten“
- [ ] „⋯ → Mit nächster Übung zum Supersatz verbinden“ → farbiger Rand + „Supersatz A“
- [ ] App schließen und neu öffnen → alles noch da
- [ ] Workout duplizieren · im Plan auf Montag „jede Woche“ eintragen → erscheint in den Folgewochen
- [ ] Wiederkehrenden Termin „nur an diesem Tag“ entfernen
- [ ] Mehr → Backup exportieren → in „Dateien“ sichern · Hell/Dunkel umschalten

## Workout-Modus (Schritt 2)

**Starten:** im Plan über ▶ (der Tag wird danach als „Erledigt“ markiert), im Workout-Editor
über „Training starten“ oder in der Workout-Liste über ⋯.

**Ablauf:** Die Reihenfolge berechnet `buildSteps()` in `training.js`:
- normale Übung: Satz 1 → Pause → Satz 2 → Pause …
- Supersatz A+B: A1 → B1 → Pause → A2 → B2 → Pause … (Pause erst nach der letzten Übung der Runde)
- nach dem letzten Satz des Trainings gibt es keine Pause mehr, danach folgt die Zusammenfassung

**Werte anpassen:** große −/+ Tasten (Gewicht in 1-kg-Schritten unter 20 kg, darüber 2,5 kg;
Wdh. ±1; Zeit ±5 s; Distanz ±100 m) oder direkt auf die Zahl tippen. Änderst du z. B. das Gewicht,
wird es für die restlichen Sätze dieser Übung übernommen. Erledigte Sätze lassen sich in der
Pause („Ändern“) oder in der Übersicht ☰ korrigieren oder wiederholen.

**Pausentimer:** Die Endzeit wird als Zeitstempel gespeichert. Wird die App zwischendurch
geschlossen oder das iPhone gesperrt, stimmt die Zeit beim Zurückkehren trotzdem, und das
Training läuft dort weiter, wo du warst („Training fortsetzen“-Banner).

**Zeit-Übungen (z. B. Plank):** eigener Countdown mit „Timer starten“.

**Zusammenfassung:** Dauer, Sätze, Volumen (Σ Gewicht × Wdh.), Wiederholungen, Notiz. Optional
„als neue Vorgaben ins Workout übernehmen“, damit das nächste Training mit deinen echten Werten startet.

**Einstellungen (Mehr → Training):** Ton, Countdown-Pieptöne, Sprachansagen, Bildschirm anlassen, Ton testen.

### Checkliste Schritt 2
- [ ] Workout mit Supersatz starten → Reihenfolge A1, B1, Pause, A2, B2 stimmt
- [ ] Gewicht im 1. Satz erhöhen → 2. Satz übernimmt den Wert
- [ ] In der Pause App schließen, nach 20 s öffnen → Banner „Training fortsetzen“, Timer stimmt
- [ ] Pausenende: Ton (Stumm-Schalter aus!) und ggf. Sprachansage
- [ ] Übersicht ☰ → erledigten Satz korrigieren, offenen Satz direkt anspringen, „+ Satz“
- [ ] Training speichern mit „Vorgaben übernehmen“ → Workout zeigt neue Werte, Plan zeigt „Erledigt“


## Kamera-Rep-Tracking (Schritt 3)

**Wichtig:** Die Kamera funktioniert nur über **https** (GitHub Pages) – nicht in der
Claude-Testversion und nicht über `http://` im WLAN.

### So benutzt du es
1. Training starten → bei Übungen mit Kamera-Regel oben **Manuell | Kamera** umschalten.
   Die Wahl wird pro Übung gemerkt.
2. Beim ersten Mal erklärt die App, wofür die Kamera dient, danach fragt iOS nach der Erlaubnis.
3. Handy aufstellen wie angezeigt (z. B. Kniebeuge: seitlich auf Hüfthöhe, 2–3 m).
4. „Ausgangsposition einnehmen“ → loslegen. Große Zahl = gezählte Wiederholungen,
   der Balken rechts zeigt, wie weit du in der Bewegung bist (grün = Umkehrpunkt erreicht).
5. **Satz beenden** → die gezählte Zahl erscheint zum Prüfen. Mit −/+ korrigieren,
   dann **Satz erledigt**. (Im Verlauf wird gespeichert, dass der Satz per Kamera gezählt wurde.)

### So funktioniert die Erkennung
1. **Pose:** MediaPipe Pose Landmarker findet in jedem Kamerabild 33 Körperpunkte
   (Schultern, Ellbogen, Hüfte, Knie …) mit einer Sichtbarkeit von 0–1. Alles läuft auf dem iPhone.
2. **Winkel:** Aus drei Punkten wird ein Gelenkwinkel berechnet, z. B. Knie = Winkel
   Hüfte–Knie–Knöchel (180° = gestreckt). Punkte mit Sichtbarkeit unter 0,5 werden ignoriert.
3. **Glättung:** Der Winkel wird geglättet (exponentieller Mittelwert), damit einzelne
   Ausreißer nicht stören.
4. **Zustandsmaschine mit Hysterese:**
   ```
   p = (Winkel − Ausgangsposition) / (Umkehrpunkt − Ausgangsposition)

   warten ──p ≤ 0──▶ OBEN ──p ≥ 1──▶ UNTEN ──p ≤ 0──▶ OBEN  (+1 Wiederholung)
   ```
   Eine Wiederholung zählt erst, wenn du **ganz** zum Umkehrpunkt **und** wieder ganz zurück
   gekommen bist. Zittern um eine einzelne Schwelle kann deshalb nie doppelt zählen.
   Zusätzlich: Jede Schwelle muss 2 Bilder hintereinander überschritten sein, und zwischen
   zwei Wiederholungen liegen mindestens 0,35 s.
5. **Halbe Wiederholungen** (mehr als 50 % des Wegs, aber Umkehrpunkt verfehlt) werden nicht
   gezählt. Stattdessen erscheint ein Hinweis wie „Tiefer gehen“.

### Regeln der Standardübungen (`js/pose/presets.js`)

| Übung | Gelenk | Seite | Kamera | Ausgangsposition | Umkehrpunkt | Ausführungs-Hinweis |
|---|---|---|---|---|---|---|
| Kniebeugen | Knie | besser sichtbare | seitlich | 160° | 100° | „Brust aufrecht halten“ |
| Liegestütze | Ellbogen | besser sichtbare | seitlich | 155° | 95° | „Rücken gerade – Hüfte nicht durchhängen lassen“ |
| Bizeps-Curls | Ellbogen | stärker gebeugte | frontal | 145° | 65° | „Oberarme am Körper lassen“ |
| Ausfallschritte | Knie | stärker gebeugte | seitlich | 160° | 105° | „Brust aufrecht halten“ |
| Schulterdrücken | Ellbogen | Durchschnitt | frontal | 95° | 155° | „Arme ganz strecken“ |
| Sit-ups | Hüfte | besser sichtbare | seitlich | 120° | 70° | „Weiter aufrichten“ |
| Hampelmänner | Schulter (Arm heben) | Durchschnitt | frontal | 35° | 130° | „Arme ganz nach oben“ |

### Schwellwerte anpassen – drei Wege
1. **Kalibrieren (empfohlen):** Übung bearbeiten → Kamera-Zählung → **Testen & kalibrieren**
   → **Kalibrieren** → 3 langsame Wiederholungen. Die App misst deinen Winkelbereich
   (z. B. 172° bis 82°) und setzt die Schwellwerte mit 20 % Sicherheitsabstand
   (→ 154° und 100°). Sie zeigt vorher an, wie viele Wiederholungen sie damit gezählt hätte.
2. **Regler** im Übungs-Editor: Ausgangsposition und Umkehrpunkt in 5°-Schritten.
   Unter dem Regler steht der Abstand (Hysterese) – unter 20° warnt die App.
3. **Im Code:** `js/pose/presets.js` (Werte `rest` und `active`), feinere Stellschrauben in
   `js/pose/repCounter.js` (`EMA_ALPHA`, `CONFIRM_FRAMES`, `MIN_REP_MS`, `PARTIAL_MIN`).

Faustregeln: **Zählt zu wenig?** Umkehrpunkt Richtung Ausgangsposition schieben
(Kniebeuge 100° → 110°). **Zählt halbe Bewegungen?** Umkehrpunkt weiter weg (100° → 90°).
**Zählt doppelt?** Abstand vergrößern.

### Eigene Übungen
Übung bearbeiten → Kamera-Zählung einschalten → Gelenk wählen (Knie, Ellbogen, Hüfte, Schulter)
**oder „Automatisch beim Kalibrieren erkennen“**: Halte die Ausgangsposition kurz still
(damit weiß die App, welches Ende der Bewegung „Start“ ist) und mach 3 Wiederholungen.
Die App misst alle Gelenke gleichzeitig und nimmt das mit der größten Bewegung.

### Grenzen und typische Fehlerquellen
- **Kamerawinkel:** Winkel werden im 2D-Bild gemessen. Schräg gefilmt wirkt ein 90°-Knie
  wie 120°. Für Beuge-Übungen (Kniebeuge, Liegestütz, Sit-up) die Kamera **seitlich** stellen,
  für Arm-heben-Übungen (Hampelmann, Schulterdrücken) **frontal**. Bei falschem Winkel: kalibrieren.
- **Verdeckte Gelenke:** Bei seitlicher Aufnahme ist die abgewandte Körperseite verdeckt – deshalb
  nutzen viele Regeln „besser sichtbare Seite“. Weite Kleidung, Hanteln vor dem Körper oder
  Möbel im Bild verschlechtern die Erkennung. Die App sagt, welcher Körperteil fehlt.
- **Bildausschnitt:** Ganzer Körper muss im Bild sein, mit etwas Rand. Zu nah → „Etwas weiter weg“.
- **Licht:** Dunkle Räume und Gegenlicht (Fenster hinter dir) sind die häufigste Fehlerquelle.
  Die App prüft jede Sekunde die Helligkeit und warnt.
- **Schnelle Bewegungen:** Bei sehr schnellen Hampelmännern kann bei Bewegungsunschärfe eine
  Wiederholung fehlen. Gezählte Reps lassen sich nach dem Satz immer korrigieren.
- **Mehrere Personen:** Es wird nur eine Person verfolgt – andere bitte aus dem Bild.
- **Akku & Wärme:** Kamera + Erkennung brauchen viel Energie (grob vergleichbar mit einem
  Videoanruf). In den Pausen pausiert die Erkennung. Für lange Einheiten: Ladekabel, Einstellung
  „Erkennung: Schnell“.
- **Erster Start braucht Internet:** Programmcode (ca. 15 MB WebAssembly) und Modell (ca. 6 MB) werden
  einmalig geladen und dann offline aus dem Cache genutzt. Kamerabilder werden nie übertragen.
- **iOS-Home-Bildschirm-Apps** fragen je nach iOS-Version bei jedem Start erneut nach der Kamera.

### Checkliste Schritt 3
- [ ] Übungen → Kniebeugen → Testen & kalibrieren → Kamera starten → Skelett erscheint
- [ ] 5 Kniebeugen → Zähler 5 · eine halbe Kniebeuge → nicht gezählt, Hinweis „Tiefer gehen“
- [ ] Aus dem Bild gehen → Hinweis, welcher Körperteil fehlt · Licht aus → „Zu dunkel“
- [ ] Kalibrieren → Ergebnis übernehmen → Regler im Editor zeigen die neuen Werte
- [ ] Training: Kamera einschalten → Satz beenden → Zahl korrigieren → Satz erledigt
- [ ] Eigene Übung mit „Automatisch erkennen“ anlegen und kalibrieren


## Statistik (Schritt 4)

- **Woche / Monat:** Trainings, Volumen, Trainingszeit, Sätze – jeweils mit Vergleich zum
  vorherigen Zeitraum; mit ‹ › zurückblättern. Säulendiagramm der letzten 12 Wochen bzw. Monate
  (Säule antippen zeigt Details).
- **Streak:** Wochen in Folge mit mindestens einem Training. Die laufende Woche bricht die Serie nicht.
- **Persönliche Rekorde** werden automatisch erkannt:
  - *während des Trainings* direkt nach dem Satz (Hinweis + Banner in der Pause + Pokal am Satz),
  - *in der Zusammenfassung* inklusive Rekorden pro Einheit (Volumen, Wdh. gesamt),
  - im Statistik-Tab („Neueste Rekorde“) und als hervorgehobene Punkte im Diagramm.
  Das allererste Training einer Übung zählt nicht als Rekord (es gibt noch keinen Vergleich).
- **Pro Übung:** Diagramm für geschätztes 1RM, Gewicht, Volumen, Wiederholungen (bzw. Zeit/Distanz),
  Rekord-Kacheln und Liste aller Trainings. Antippen/Ziehen über dem Diagramm zeigt Datum und Wert.
- **Geschätztes 1RM** nach Epley: Gewicht × (1 + Wdh./30), nur Sätze bis 12 Wiederholungen.
  **Volumen** = Σ Gewicht × Wiederholungen.
- **Trainingsverlauf:** jede Einheit mit Sätzen, Kamera-Symbol bei per Kamera gezählten Sätzen,
  Notiz bearbeitbar, löschbar (Rekorde werden dann neu berechnet).
- **Körperdaten:** Gewicht und optional Brust, Taille, Hüfte, Oberarm, Oberschenkel – mit Diagramm.
- **Export (Mehr → Daten):** Trainingsverlauf als CSV (eine Zeile pro Satz), Körperdaten als CSV,
  vollständige Sicherung als JSON. CSV nutzt Semikolon und Dezimalkomma, damit Excel/Numbers
  sie auf deutschen Geräten direkt richtig öffnen.

### Muskel-Figur
Vorder- und Rückansicht mit 10 Muskelgruppen (Brust, Schultern, Bizeps, Trizeps, Unterarme, Bauch,
Rücken, Gesäß, Beine, Waden). Gezählt werden erledigte Sätze der Woche:
Hauptmuskel = 1 Satz, mitbeanspruchte Muskeln = ½ Satz, „Ganzkörper“ = ¼ Satz für jede Gruppe.
Farbstufen: 0 · 1–3 · 4–7 · 8–11 · 12+ Sätze (im Monatsmodus als Durchschnitt pro Woche).
Mitbeanspruchte Muskeln lassen sich im Übungs-Editor festlegen; für die Standardübungen sind sie
vorbelegt (`DEFAULT_SECONDARY` in `js/muscles.js`). Kompakt im Plan, ausführlich in der Statistik
mit Antippen einzelner Muskeln und Rangliste.

### Checkliste Schritt 4
- [ ] Zwei Trainings speichern, beim zweiten mehr Gewicht → „Neuer Rekord!“ in der Pause
- [ ] Statistik → Übung → zwischen 1RM / Gewicht / Volumen wechseln, Diagramm antippen
- [ ] Training im Verlauf öffnen, Notiz ändern, löschen → Rekorde passen sich an
- [ ] Körpergewicht eintragen, gleichen Tag erneut speichern → Eintrag wird aktualisiert
- [ ] Mehr → Trainingsverlauf als CSV → in „Dateien“ sichern und in Numbers öffnen

## Bekannte Grenzen
- Safari kann Website-Daten löschen, wenn die Seite lange nicht genutzt wird. Als
  Home-Bildschirm-App ist der Speicher deutlich besser geschützt – trotzdem
  regelmäßig ein Backup exportieren (bis Cloud-Sync kommt).
- Daten sind an Safari bzw. die Home-Bildschirm-App gebunden: Beide haben auf iOS
  getrennte Speicher. Nutze nach der Installation nur noch das Home-Icon
  (vorher erstellte Daten per Backup mitnehmen).
- Vibration (`navigator.vibrate`) unterstützt Safari nicht. Der Pausentimer meldet sich
  deshalb per Ton, Sprachansage und Anzeige.
- Der Stumm-Schalter des iPhones schaltet die Pieptöne ab. Sprachansagen sind meist trotzdem hörbar.
- Bei gesperrtem Bildschirm pausiert iOS Web-Apps: Es gibt dann keinen Ton am Pausenende.
  Darum ist „Bildschirm anlassen“ standardmäßig an (benötigt iOS 16.4 oder neuer).
  Echte Hintergrund-Benachrichtigungen bräuchten einen Push-Server.

## Ideen für später
- Cloud-Sync (Datenmodell ist vorbereitet: UUIDs, updatedAt, Soft-Delete, Zusammenführen nach „neuer gewinnt“)
- Apple Health (nur mit nativer App möglich)
- Gewichtsvorschläge für Progression
