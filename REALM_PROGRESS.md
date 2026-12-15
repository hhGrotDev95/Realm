# Realm – Fortschritt

Letzter dokumentierter Stand: 15.12.2026. Aktuelle Übergaben stehen am Ende; ältere Abschnitte beschreiben den damaligen Stand.

**Aktuelle Entscheidung (31.10.2026): Realm bleibt die Basis; seine iPhone-Integration und Geräteprüfung werden fortgesetzt. Nur das separate V2 bleibt pausiert. Vorhandene Änderungen erhalten. Maßgeblicher Ablauf: [Realm-iPhone-Integration](docs/IPHONE_INTEGRATION.md); Basisentscheidung: [Architekturvergleich](docs/ARCHITECTURE_OPTIONS.md).**

- Runde 1 (Aufgaben 1–3): Branch `claude/realm-next`, gemergt als PR #4
- Runde 2 (Aufgaben 4–6): Branch `claude/realm-next-2`, gemergt als PR #5
- Loop (fortlaufende Verbesserungen, je eine pro Runde): ab Aufgabe 7

# Runde 1

## Auswahl der Aufgaben

Kriterium: höchster Nutzen auf dem Festivalgelände und ohne externe Zugänge (Cloudflare-Konto, App-Store, Push-Schlüssel) umsetzbar.

| # | Aufgabe | Warum jetzt |
| --- | --- | --- |
| 1 | Offline-Warteschlange für soziale Aktionen | Auf Festivals ist das Netz regelmäßig weg; bisher gingen Chat, Zusagen und Meldungen dann verloren. |
| 2 | Offizielle Meldungen über das Backend | Warnungen des Veranstalters (Gewitter, Bühnenpause) kamen nur aus Demo-Daten. |
| 3 | Effizienter Sync | 8-s-Polling mit Vollabgleich belastet Netz und Akku; bei Ausfall wurde im Takt weiter gefeuert. |

Bewusst **nicht** gewählt (blockiert): Deployment (braucht Cloudflare-Konto), Web-Push (braucht VAPID-Schlüssel und Deployment), Passkeys/native Schritte (native App).

## 1 · Offline-Warteschlange — erledigt

- Chat, Meetups, Zusagen, Votes und Meldungen landen zuerst in einer persistierten Outbox (`localStorage`) und werden der Reihe nach gesendet; Netzwerk-, 429- und 5xx-Fehler bleiben in der Schlange, Validierungsfehler werden verworfen und gemeldet.
- Client-IDs machen Wiederholungen idempotent: gleicher Gast → `200` mit vorhandenem Datensatz, fremder Gast → `409`, ungültige ID → `400`.
- Ausstehende Nachrichten erscheinen als „Wird gesendet …“; eine Statuspille zeigt „Offline · N Änderungen warten“.

Dateien: `worker/src/index.ts`, `src/api.ts` (`OutboxOp`, `execute`, `retryable`, `opId`), `src/store.tsx` (Outbox, `flush`, `enqueue`), `src/App.tsx`, `src/sheets.tsx`, `src/styles.css`, `src/data.ts`.

Nachweis:
- API-Test „client ids make retries idempotent“ (doppelte Nachricht und Meetup werden einmal gespeichert, fremde/ungültige IDs abgelehnt).
- Live-E2E „offline: message is queued, shown as pending and delivered after reconnect“ – Ben schreibt im Funkloch, lädt offline neu, geht online; Lea erhält die Nachricht genau einmal.

## 2 · Offizielle Meldungen — erledigt

- Migration `0002_announcements.sql`; `GET /api/announcements` öffentlich (ohne Profil).
- `POST/PATCH/DELETE /api/admin/announcements` mit `ADMIN_TOKEN`-Secret (Vergleich in konstanter Zeit); ohne Secret sind die Routen gesperrt (`403`).
- Veranstalter-CLI `worker/scripts/announce.mjs` (`npm run announce -- add|list|remove`).
- Die App lädt Meldungen minütlich für alle, speichert sie offline, zählt das Alter offline weiter und blendet abgelaufene aus; Warnungen und Kritisches erscheinen als Hinweis oben auf Home. Demo-Meldungen nur noch ohne Backend.

Dateien: `worker/migrations/0002_announcements.sql`, `worker/src/index.ts`, `worker/scripts/announce.mjs`, `worker/package.json`, `src/api.ts`, `src/store.tsx`, `src/sheets.tsx`, `README.md`.

Nachweis:
- API-Test „announcements: admin-only writes, public reads, expiry“ (401 ohne/mit falschem Token, 400 bei ungültiger Stufe, Anlegen, öffentlich lesen, Ändern, Löschen, 404 danach).
- Live-E2E „official announcement from the organizer CLI reaches the app as an alert“ – CLI veröffentlicht, Lea sieht die Warnung auf Home inkl. „Gültig noch 30 Min.“.

## 3 · Effizienter Sync — erledigt

- Chat wird nach dem ersten Vollabruf nur noch inkrementell geladen (`?since=`), jeder 15. Abruf gleicht vollständig ab; neue Nachrichten werden per ID zusammengeführt.
- Polling per `setTimeout`-Schleife: 8 s im Normalfall, bei Fehlern exponentielles Backoff bis 2 min; Rückkehr ins Netz oder in den sichtbaren Tab synchronisiert sofort und setzt das Backoff zurück.

Dateien: `src/api.ts`, `src/store.tsx`, `src/data.ts`.

Nachweis:
- Live-E2E „sync is incremental and backs off while the network is down“ – Abrufe enthalten `since=`; offline höchstens 3 Versuche in 40 s (gemessen: 2) statt ~5.
- Live-E2E „new messages arrive incrementally without a reload“ – Nachricht erscheint ohne Reload, ältere bleiben genau einmal erhalten.

## Prüfläufe Runde 1

| Prüfung | Ergebnis |
| --- | --- |
| `npm run typecheck` (Web) · `cd worker && npm run typecheck` | ohne Fehler |
| `cd worker && npm test` | 18 API-Tests bestanden |
| `npm run build && npm run test:e2e` (Demo-Modus) | 8 Abläufe bestanden |
| `npm run test:live` (2 Nutzer, echte API, lokale D1) | 11 Szenarien bestanden |
| GitHub Actions auf PR #4 (Head `c270628`) | `web`, `api`, `live` grün |

# Runde 2

## Auswahl der Aufgaben

| # | Aufgabe | Warum jetzt |
| --- | --- | --- |
| 4 | Timetable-Änderungen live | Verschiebungen und Absagen sind auf Festivals Alltag; der Plan der Besucher war davon bisher nicht betroffen. |
| 5 | Veranstalter-Konsole im Browser | Meldungen und Änderungen ließen sich nur per CLI pflegen – im Festivalbetrieb unrealistisch. |
| 6 | Barrierefreiheits-Audit | Nie systematisch geprüft; Kontrast im Freien bei Nacht und Screenreader-Nutzung sind Kernanforderungen. |

Weiterhin blockiert: Deployment und Web-Push (Cloudflare-Konto bzw. VAPID-Schlüssel), native Funktionen.

## 4 · Timetable-Änderungen live — erledigt

- Migration `0003_timetable_changes.sql`; `GET /api/timetable/changes` öffentlich, `PUT/DELETE /api/admin/timetable/:actId` mit Admin-Token; Validierung von Act-ID, Zeitpaar (Ende nach Beginn), Bühne und „mindestens eine Änderung“.
- Die App wendet Änderungen auf den gemeinsamen Timetable an (alle Screens sehen dieselbe Version, offline gecacht). Verschobene Acts zeigen „Neu 22:30 statt 22:15“, abgesagte werden durchgestrichen und fallen aus Konflikten und Jetzt/Als-Nächstes heraus.
- Betrifft eine Änderung einen Act im eigenen Plan, erscheint auf Home ein Hinweis (Absage rot, Verschiebung gelb); das Act-Sheet nennt alte und neue Zeit und den Grund.
- Der Demo-Modus nutzt denselben Mechanismus (Arcturus +15 Min.); die frühere doppelte Demo-Meldung dazu ist entfernt.
- Entfernt: `Cache-Control: max-age=20` auf öffentlichen Lesezugriffen – Worker-Antworten werden ohnehin nicht am Edge gecacht, der Header verzögerte nur Änderungen (im Test reproduziert).

Dateien: `worker/migrations/0003_timetable_changes.sql`, `worker/src/index.ts`, `src/data.ts` (`applyTimetableChanges`, `DEMO_CHANGES`), `src/api.ts`, `src/store.tsx`, `src/time.ts`, `src/screens/Lineup.tsx` (`ChangeTag`), `src/screens/Home.tsx` (`PlanChanges`), `src/sheets.tsx`, `src/styles.css`.

Nachweis:
- API-Test „timetable changes: admin-only, validated, public, revertible“.
- Smoke-Test „timetable change is shown on Home and in the line-up“ (Demo).
- Live-E2E „organizer cancels an act: plan alert and struck-through row“.

## 5 · Veranstalter-Konsole — erledigt

- `/#admin`, nachgeladen nur dort (eigener Chunk). Anmeldung mit Admin-Token, geprüft über `GET /api/admin/session`, nur im `sessionStorage` des Tabs gehalten.
- Meldungen: Titel, Text, Ort, Stufe (Info/Warnung/Kritisch), Gültigkeit; Liste aktiver Meldungen mit Entfernen.
- Timetable: Tagesauswahl, Act wählen, Zeit direkt oder per ±5/15/30 Min. verschieben, Bühne wechseln, absagen, Hinweis; Validierung (Format, Ende nach Beginn, „Keine Änderung“) und Zurücksetzen.
- Ohne Backend zeigt die Konsole „Kein Server konfiguriert“ statt toter Knöpfe.

Dateien: `src/admin/Admin.tsx`, `src/main.tsx`, `src/api.ts` (`adminApi`), `src/styles.css`, `worker/src/index.ts`, `README.md`.

Nachweis:
- API-Test-Erweiterung: `GET /api/admin/session` → 401 mit falschem, 200 mit richtigem Token.
- Live-E2E „organizer console: login, announcement, timetable change reach the app“ – falsches Token wird abgelehnt; Meldung und Verschiebung (+30 Min.) erscheinen bei Lea; Zurücksetzen funktioniert.

## 6 · Barrierefreiheit — erledigt

- Neuer Test `npm run test:a11y` (axe-core, WCAG 2.1 A/AA + Best Practices) über 12 Ansichten: Home, Act-Sheet, Line-up (Liste, Filter, Timeline), Konflikt-Resolver, Karte, Ort-Sheet, Crew, Chat, Profil, Konsole. Läuft jetzt auch in CI.
- Erster Lauf: 13 schwerwiegende Befunde. Behoben an der Ursache:
  - Kontrast: `--text-3` von `#7d7c8a` auf `#9493a1` (≥ 4,5 : 1 auf allen Flächen, nachgerechnet).
  - Dialoge ohne Namen: jedes Sheet hat ein `aria-label`.
  - Verschachtelte Bedienelemente: Act-Zeile und Herz sind jetzt Geschwister-Buttons statt Button-im-Button.
  - Seitenüberschrift (`h1` in App-Bar und Konsole) und Landmark (`main`) für die Karte.
- Zweiter Lauf: 0 Befunde in allen 12 Ansichten (auch keine moderaten).

Dateien: `tests/a11y.mjs`, `package.json`, `.github/workflows/ci.yml`, `src/styles.css`, `src/ui.tsx`, `src/sheets.tsx`, `src/screens/Lineup.tsx`, `src/screens/MapScreen.tsx`, `src/App.tsx`, `src/admin/Admin.tsx`.

## Prüfläufe Runde 2

| Prüfung | Ergebnis |
| --- | --- |
| `npm run typecheck` (Web) · `cd worker && npm run typecheck` | ohne Fehler |
| `cd worker && npm test` | 19 API-Tests bestanden |
| `npm run build && npm run test:e2e` (Demo-Modus) | 9 Abläufe bestanden |
| `npm run test:a11y` | 12 Ansichten, 0 Befunde |
| `npm run test:live` (2 Nutzer + Veranstalter, echte API, lokale D1) | 13 Szenarien bestanden |

GitHub Actions auf PR #5 (Head `fd9d7be`): `web` (inkl. a11y), `api`, `live` grün.

# Loop

## 7 · Moderation im Crew-Chat — erledigt (Branch `claude/realm-moderation`)

- Migration `0004_moderation.sql`: `message_flags`, `crew_bans`, Soft-Delete (`deleted`, `updated_at`) für Nachrichten.
- Eigene Nachrichten löschen; die Gründerin/der Gründer der Crew löscht beliebige Nachrichten und entfernt Mitglieder (`DELETE /api/crews/:id/messages/:msgId`, `DELETE /api/crews/:id/members/:guestId`).
- Fremde Nachrichten melden (`POST …/messages/:msgId/flag`, einmal pro Person, nicht die eigene, Rate-Limit); ab 2 Meldungen ausgeblendet – nur die verfassende Person sieht ihren Text noch, mit Hinweis.
- Entfernte Mitglieder verlieren sofort den Zugriff (404), ihr Gerät meldet „Du bist nicht mehr Mitglied dieser Crew“, und der Einladungscode funktioniert für sie nicht mehr (403).
- Löschungen und Ausblendungen kommen auch über den inkrementellen `?since=`-Abruf an (`updated_at`), nicht erst beim Vollabgleich.
- UI: Tippen auf eine Nachricht zeigt „In Meetup umwandeln“, „Löschen“ (eigene bzw. als Gründer:in) und „Melden“; neues Sheet „Mitglieder“ mit Gründer:in-Kennzeichnung und „Entfernen“. Im Demo-Modus funktionieren Löschen und Melden lokal.

Dateien: `worker/migrations/0004_moderation.sql`, `worker/src/index.ts`, `worker/test/api.test.mjs`, `src/api.ts`, `src/data.ts`, `src/store.tsx`, `src/sheets.tsx` (`Chat`, `Members`), `src/screens/Crew.tsx`, `src/styles.css`, `tests/*.mjs`.

Nachweis:
- API-Test „moderation: delete own, flag others, owner deletes and removes“ (Rechte, Idempotenz, Ausblenden bei 2, inkrementelle Zustellung, Autor:in sieht eigenen Text, Rauswurf + Sperre).
- Smoke-Test (Demo): melden → ausgeblendet, eigene löschen → „Nachricht gelöscht“.
- Live-E2E „moderation: owner deletes a message, member reports one“ und „… the owner removes him“ (Rauswurf erreicht das Gerät, erneuter Beitritt abgelehnt).
- a11y: neue Ansichten „Crew-Chat · Nachrichtenaktionen“ und „Mitglieder“ ohne Befund.

| Prüfung | Ergebnis |
| --- | --- |
| Typecheck Web + Worker, Build | ohne Fehler |
| `cd worker && npm test` | 20 API-Tests bestanden |
| `npm run test:e2e` | 9 Abläufe bestanden |
| `npm run test:a11y` | 13 Ansichten, 0 Befunde |
| `npm run test:live` | 14 Szenarien bestanden |

GitHub Actions auf PR #6: grün, gemergt.

# Plattform (Produktvision „digitales Zuhause eines Festivals“)

Fahrplan, je Schritt ein PR: 1 Mandanten · 2 Festival anlegen + Import · 3 Branding · 4 Module · 5 FAQ + FAQ-Bot · 6 Karteneditor · 7 DE/EN · 8 Push · 9 Nutzungszahlen · 10 Kalender, Gruppenroute, Festival-Chat.

## P1 · Mandantenfähigkeit — erledigt (Branch `claude/realm-tenants`)

- Migration `0005_festivals.sql`: `festivals` (Status Entwurf/veröffentlicht/archiviert, Theme- und Modul-JSON), `festival_days`, `stages`, `acts`, `pois` mit Constraints und Indizes; `festival_id` auf Crews, Meldungen, Ankündigungen; Pläne, Schritte und Timetable-Änderungen mit Festival im Primärschlüssel neu aufgebaut. Altdaten werden dem ursprünglichen Festival `realm` zugeordnet.
- Migration `0006` (generiert aus `src/data.ts` per `worker/scripts/build-seed.mts`): Demo-Festival „Realm Open Air“ und ein zweites, „Nordlicht Sessions“, inklusive absichtlich kollidierender Act-ID `1-maduk`.
- Worker: Mandant aus `X-Festival`, serverseitig aufgelöst; Mitgliedschaft, Crews, Beitrittscodes, Pläne (nur bekannte Acts, Rest als `rejected`), Schritte, Standorte (nur eigene Bühnen), Meetups (nur eigene Acts), Meldungen, Votes, Ankündigungen und Timetable-Änderungen sind festivalgebunden. Entwürfe nur für Admins, Archiv schreibgeschützt.
- App: lädt das Festival vor dem ersten Rendern (Offline-Cache zuerst, frische Daten im Hintergrund), Festivalname, Daten und Ort aus den Festivaldaten, Zustand je Festival getrennt, Festivalwechsel im Profil; Fehlerbildschirm statt leerer App, wenn ein Festival weder online noch im Cache ist.
- Konsole: Festivalauswahl inkl. Entwürfen; Meldungen und Timetable wirken nur auf das gewählte Festival. CLI: `--festival`/`REALM_FESTIVAL`.

Durch die Tests gefundene und behobene Fehler:
- `ALTER TABLE … ADD COLUMN … REFERENCES` mit Standardwert scheitert in SQLite bei aktiven Fremdschlüsseln – fiel nur bei vorhandenen Daten auf (Migrationstest).
- Der API-Client wertete eine abgebrochene Antwort als leeren Erfolg `{}`; beim Offline-Neuladen wurde so ein leeres Festival gespeichert und die App startete nicht mehr. Jetzt: unlesbare Antwort = Netzwerkfehler, Festivaldokument wird vor Speichern und Laden geprüft.

Bekannte Grenze: Die Geländegrafik der Karte ist noch die des Demo-Festivals; eigene Geländepläne kommen mit dem Karteneditor (P6).

Dateien: `worker/migrations/0005_festivals.sql`, `worker/migrations/0006_seed_demo_festivals.sql`, `worker/scripts/build-seed.mts`, `worker/scripts/announce.mjs`, `worker/src/index.ts`, `worker/test/api.test.mjs`, `worker/test/migration.test.mjs`, `worker/package.json`, `src/festival.ts`, `src/main.tsx`, `src/api.ts`, `src/data.ts`, `src/store.tsx`, `src/sheets.tsx`, `src/admin/Admin.tsx`, `src/App.tsx`, `src/screens/Home.tsx`, `src/screens/Wrapped.tsx`, `src/screens/Lineup.tsx`, `tests/live.mjs`, `README.md`.

| Prüfung | Ergebnis |
| --- | --- |
| Typecheck Web + Worker, Build | ohne Fehler |
| `cd worker && npm test` | 23 API-Tests (neu: Festivals, Mandantentrennung, Entwurf/Archiv) + Migrationstest |
| `npm run test:e2e` (Demo) | 9 Abläufe bestanden |
| `npm run test:a11y` | 13 Ansichten, 0 Befunde |
| `npm run test:live` | 16 Szenarien (neu: Plan anlegen, Festivalwechsel mit getrennten Crews) |

GitHub Actions auf PR #7: `web`, `api`, `live` grün, gemergt.

## P2 · Festival anlegen und Import — erledigt (Branch `claude/realm-import`)

- Worker: Festival anlegen (Entwurf, Tage aus Startdatum mit Wochentagen), bearbeiten und Status setzen (Veröffentlichen nur mit Bühne und Act), Bühnen pflegen (belegte Bühnen nicht löschbar), Import mit `dryRun`, `merge`/`replace`, serverseitiger Neuvalidierung, Zeilennummern, Dubletten- und Überschneidungs-Warnungen, automatischen neuen Bühnen und stabilen IDs (`<Tag>-<Name>` oder eigene ID). Fehler blockieren den gesamten Import (422 mit Zeilenfehlern). `replace` legt vorher einen Snapshot an (Migration `0007`), der wiederherstellbar ist.
- Parser im Browser (`src/import/parse.ts`): JSON, CSV (`,` `;` Tab, Quotes, BOM), XLSX (nachgeladen), deutsche und englische Spalten, Tag als Nummer/Datum/Wochentag/Bezeichnung, Zeiten inkl. `24:30`, `01:30`, `22 Uhr`, Excel-Zeitzellen, kombinierte Zeitfenster, fehlendes Ende → 60 Min. mit Warnung.
- Konsole: „Neues Festival“, wiederaufnehmbarer Assistent (Grunddaten → Bühnen → Timetable → Prüfen & veröffentlichen), Tabs Import, Bühnen, Status (veröffentlichen, archivieren, reaktivieren, zurück auf Entwurf), Vorschau von Entwürfen in der App mit Banner. Admin-Lesezugriffe nutzen jetzt das Admin-Token (vorher scheiterten Meldungen/Änderungen bei Entwürfen).
- Doku für Veranstalter: `docs/IMPORT.md`.

Beim Testen gefunden und behoben: nach dem Veröffentlichen blieb der Assistent ohne markierten Tab stehen – die Konsole wechselt jetzt in die Status-Ansicht.

| Prüfung | Ergebnis |
| --- | --- |
| Typecheck Web + Worker, Build | ohne Fehler |
| `npm run test:import` | 8 Parser-Tests (CSV DE/EN, JSON, XLSX, Nachtzeiten, Zeilenfehler) |
| `cd worker && npm test` | 24 API-Tests (neu: Einrichtung + Import inkl. Favoriten-Erhalt, Snapshot, Archiv) + Migrationstest (7 Migrationen) |
| `npm run test:e2e` · `npm run test:a11y` | 9 Abläufe · 13 Ansichten ohne Befund |
| `npm run test:live` | 17 Szenarien (neu: Festival per Assistent anlegen, XLSX mit Zeilenfehler, Vorschau, Veröffentlichen, Besucher sieht Nachtset am Freitag) |

GitHub Actions auf PR #8: `web`, `api`, `live` grün, gemergt.

## P3 · Branding — erledigt (Branch `claude/realm-branding`)

- `src/theme/contrast.ts`: WCAG-Kontrast, automatische Textfarbe auf der Markenfarbe, abgeleitete CSS-Variablen; dieselbe Datei prüft in Konsole und Worker.
- Worker: `PUT /api/admin/festivals/:slug/theme` – Farbe muss alle Kontrastprüfungen bestehen (Text auf Buttons 4,5:1, Farbe als Text auf dem Hintergrund 4,5:1, auf Karten 3:1), Schrift aus fester Liste, Logo nur als PNG/WebP/JPEG/SVG-Data-URL bis ca. 150 kB (keine externen URLs).
- App: Farbe, Schrift und Logo werden beim Laden des Festivals gesetzt; Hero-Verlauf, Hover, Toast und Wrapped folgen der Markenfarbe statt fester Violett-Werte. Ohne Logo zeigt die App-Leiste den Anfangsbuchstaben des Festivals.
- Konsole: Tab „Branding“ mit Voreinstellungen, Farbwähler, Hex-Feld, Kontrastliste, Schriftwahl, Logo-Upload (Rasterbilder auf 256 px verkleinert) und Live-Vorschau.

Dateien: `src/theme/contrast.ts`, `src/theme/apply.ts`, `src/admin/Branding.tsx`, `src/admin/Admin.tsx`, `src/api.ts`, `src/festival.ts`, `src/data.ts`, `src/App.tsx`, `src/styles.css`, `src/screens/Wrapped.tsx`, `worker/src/index.ts`, `worker/test/api.test.mjs`, `tests/theme.test.mts`, `tests/live.mjs`, `package.json`, `README.md`.

| Prüfung | Ergebnis |
| --- | --- |
| Typecheck Web + Worker, Build | ohne Fehler |
| `npm run test:import` | 8 Parser- + 9 Kontrast-Prüfungen |
| `cd worker && npm test` | 25 API-Tests (neu: Branding-Validierung) + Migrationstest |
| `npm run test:e2e` · `npm run test:a11y` | 9 Abläufe · 13 Ansichten ohne Befund |
| `npm run test:live` | 17 Szenarien; der Festival-Ablauf prüft jetzt auch: unlesbare Farbe nicht speicherbar, Farbe/Schrift/Logo erreichen die Besucher-App |

GitHub Actions auf PR #9: `web`, `api`, `live` grün, gemergt.

## P4 · Module — erledigt (Branch `claude/realm-modules`)

- `src/modules.ts`: zentrale Liste (Crew & Freunde, Crew-Chat, Standort, Step-Challenge, Community-Meldungen, Rückblick) mit Abhängigkeiten; standardmäßig alles an, gespeichert werden nur ausgeschaltete Module.
- Worker: `PUT /api/admin/festivals/:slug/modules` (unbekannte Module und widersprüchliche Abhängigkeiten → 400); die Mandanten-Middleware weist Routen ausgeschalteter Module mit 403 ab (Crews, Meetups, Chat, Standort, Schritte, Meldungen); der Crew-Snapshot liefert ohne Chat/Standort/Schritte keine entsprechenden Daten.
- App: Crew-Tab, Meetup- und Crew-Module auf Home, „Crew einladen“, „Vor diesem Set treffen“, „Hier treffen“, „Problem melden“, Abstimmen bei Meldungen, Freunde- und Meldungs-Ebene der Karte, Chat-/Standort-/Schritte-Zeilen und der Rückblick erscheinen nur bei aktivem Modul; Polling fragt ausgeschaltete Module nicht ab.
- Konsole: Tab „Module“ mit Schaltern; Abschalten nimmt abhängige Module mit, Einschalten ihre Voraussetzungen.

Beim Testen gefunden und behoben: Die gemeinsame `Switch`-Komponente war ein `<button>` ohne `type` und schickte in Formularen das Formular schon beim Umschalten ab.

| Prüfung | Ergebnis |
| --- | --- |
| Typecheck Web + Worker, Build | ohne Fehler |
| `npm run test:import` | 8 Parser- + 9 Kontrast- + 7 Modul-Prüfungen |
| `cd worker && npm test` | 26 API-Tests (neu: Module, Abhängigkeiten, Auswirkung auf Snapshot) + Migrationstest |
| `npm run test:e2e` · `npm run test:a11y` | 9 Abläufe · 13 Ansichten ohne Befund |
| `npm run test:live` | 17 Szenarien; der Festival-Ablauf schaltet jetzt „Crew & Freunde“ ab: Crew-Tab verschwindet beim Besucher, API lehnt ab |

GitHub Actions auf PR #10: `web`, `api`, `live` grün, gemergt.

## P5 · FAQ und FAQ-Bot — erledigt (Branch `claude/realm-faq`)

- Migration `0008_faq.sql` (FAQ je Festival mit Quelle, Stand, Status Entwurf/Freigegeben; Demo-FAQ generiert aus `DEMO_FAQ` per `worker/scripts/build-faq-seed.mts`).
- Worker: freigegebene FAQ im Festivaldokument (nur bei aktivem Modul), Admin-Routen zum Lesen, Anlegen/Ändern, Löschen; Entwürfe bleiben privat.
- Bot `src/faq/match.ts`: lokale Suche (Synonyme DE/EN, Umlaute, Wortstämme, Gewichtung Frage/Stichworte/Kategorie, Abdeckung), Antwort nur über einer Schwelle **und** mit Treffer in Frage/Stichworten/Kategorie; sonst Vorschläge oder ehrliches „keine freigegebene Antwort“ mit Verweis aufs Info-Zelt. Erzeugt nie eigenen Text.
- App: „Infos & FAQ“ (Fragezeichen in der App-Leiste) mit Bot, Suche, Kategorien und aufklappbaren Antworten, jeweils mit Quelle und Stand; offline nutzbar.
- Konsole: Tab „FAQ“ mit Liste, Editor, Freigabe und Bot-Testfeld. Neue Module „FAQ & Infos“ und „FAQ-Bot“.
- Nebenbei: `allowImportingTsExtensions`, damit `src/data.ts` auch von Node-Skripten (Seeds, Unit-Tests) geladen werden kann – der Import von `./modules` aus P4 hatte das Seed-Skript gebrochen.

Beim Testen gefunden und behoben: „Wer ist der Headliner am Samstag?“ bekam die Einlass-Antwort, weil „Samstag“ im Antworttext steht – jetzt zählt ein Treffer nur im Antworttext höchstens als Vorschlag.

| Prüfung | Ergebnis |
| --- | --- |
| Typecheck Web + Worker, Build | ohne Fehler |
| Unit-Tests (`npm run test:import`) | 8 Parser, 9 Kontrast, 7 Module, 19 FAQ-Bot (14 Fragen richtig beantwortet, 3 unbekannte ehrlich abgelehnt) |
| `cd worker && npm test` | 27 API-Tests (neu: FAQ-Entwurf/Freigabe/Modul) + Migrationstest (8 Migrationen) |
| `npm run test:e2e` · `npm run test:a11y` | 10 Abläufe (neu: Bot) · 14 Ansichten ohne Befund (neu: FAQ mit Bot-Antwort) |
| `npm run test:live` | 17 Szenarien; Festival-Ablauf: FAQ-Entwurf unsichtbar, nach Freigabe beantwortet der Bot die Frage – auch offline |

## Nächste Schritte

1. Bundle unter 500 kB (Karte, Wrapped, Sheets nachladen) – der Build warnt.
2. P6: Karteneditor (eigener Geländeplan, Marker mit relativen Koordinaten).
3. P7: Sprachen DE/EN.

## Runde: App-Paket & echtes Offline (claude/realm-bundle)
- Startpaket von 521 kB (gzip 165) auf 300 kB Haupt-Chunk (gzip 92) gesenkt: framer-motion über `LazyMotion` + nachgeladene `domMax`-Features, Karte/Crew/Wrapped/FAQ als Lazy-Chunks. Keine >500-kB-Warnung mehr.
- Echter Fehler gefunden: Der Service Worker cachte nur `/` – die App war nach einem Besuch **nicht** offline nutzbar. Jetzt: Build-Manifest `sw-assets.json` (Vite-Plugin), vollständiges Precaching, `ignoreVary` (Assets mit `Vary: Origin`).
- `LazyBoundary`: ein fehlgeschlagener Chunk-Load zeigt „Erneut versuchen“ statt die App abstürzen zu lassen.
- Smoke-Test prüft Offline jetzt ehrlich (Server wird beendet, da `setOffline` Service-Worker-Fetches nicht abdeckt).
- Geprüft: typecheck, test:import, build, test:e2e, test:a11y, test:live – alles grün.

## Runde: Karteneditor (Schritt 6, claude/realm-map-editor)
- Konsole → „Karte“: eigenen Geländeplan hochladen (PNG/JPEG/WebP, wird auf 1600 px skaliert und als JPEG gespeichert, max. ~650 kB), Bühnen und Punkte per Drag & Drop verschieben, neue Punkte per Klick setzen, Name/Kategorie/Status/Beschreibung/„wichtig“ bearbeiten, löschen. Tastatur: Pfeiltasten verschieben (Shift = große Schritte).
- API `PUT /api/admin/festivals/:slug/map` (validiert Koordinaten 0–1000 × 0–940, Kategorien, max. 300 Punkte); Migration 0009 (`festivals.site_map`).
- Behoben: Bühnen neuer Festivals fehlten auf der Karte, weil Bühnen-Pins nur aus der Seed-Tabelle kamen. Bühnen-Pins werden jetzt aus den Bühnen selbst erzeugt (eine Quelle für Positionen).
- Besucher-Karte zeigt den hochgeladenen Plan (Satelliten-Ebene entfällt dann).
- Geprüft: typecheck, Worker-API (28 Tests inkl. neuem Karten-Test), Migrationstest, test:import, e2e, a11y, live (neuer Schritt: Plan hochladen, Punkt per Klick setzen, mit Tastatur verschieben, Besucher findet ihn in der Kartensuche).

## Runde: Deutsch/Englisch (Schritt 7, claude/realm-i18n)
- Besucher-App komplett zweisprachig: 467 UI-Texte über `t('Deutscher Text')` (`src/i18n/`); Sprache folgt dem Browser, lässt sich im Profil umschalten und wird gemerkt; `<html lang>` passt sich an.
- Wochentage aus dem Datum in der jeweiligen Sprache, Daten/Zahlen über `Intl` (`locale()`, `num()`, `formatRange`).
- Festival-Inhalte (Acts, FAQ, Meldungen) bleiben wie vom Veranstalter geschrieben; Fehlermeldungen des Servers und die Veranstalter-Konsole sind noch deutsch.
- Wächter-Test `tests/i18n.test.mts`: jeder `t()`-Text hat eine englische Übersetzung mit denselben Platzhaltern, keine verwaisten Einträge, keine Template-Strings.
- Nebenbei behoben: Tagesumschalter zeigte den Monat fest als „.07.“; Wrapped behauptete immer „Drei Tage. Fünf Stages.“ und „3 Tage“ – jetzt aus den echten Festivaldaten.
- Tests laufen jetzt explizit mit `locale: 'de-DE'` (Playwright-Standard ist Englisch); neuer Smoke-Schritt prüft die englische App und den Sprachwechsel.
- Geprüft: typecheck, test:import (inkl. i18n), build, e2e, a11y, live.

## Runde: Auswertung für Veranstalter (Schritt 9, claude/realm-analytics)
- Konsole → „Auswertung“: Kennzahlen (Profile mit Plan, Crews, Personen in Crews, Chat, Meetups, Step-Challenge), meistgeplante Acts, Heatmap „Erwarteter Andrang“ (Bühne × Stunde, je Tag), FAQ-Bot: Fragen ohne Antwort (mit „Erledigt“) und häufig genutzte Antworten.
- Datenschutz: nur Summen; jede Gruppe unter 3 wird serverseitig zurückgehalten (auch Freitextfragen – erst wenn 3 Personen dieselbe Frage stellen). FAQ-Bot-Ereignisse sind anonym (keine Gast-ID), werden nach 365 Tagen gelöscht und hängen am Modul „FAQ-Bot“.
- API: `POST /api/faq/events`, `GET /api/admin/festivals/:slug/analytics`, `DELETE …/analytics/faq-misses`; Migration 0010.
- Grenze: Planzahlen kennt der Server nur von Besucher:innen mit Server-Profil (entsteht beim ersten sozialen Feature) – in der Konsole so beschrieben.
- Geprüft: Worker-API (29 inkl. neuem Auswertungstest), Migration, test:import, e2e, a11y, live (neuer Schritt: 3 Planungen + 3 Bot-Lücken erscheinen, „Erledigt“ entfernt die Frage).
- Ablauf ab jetzt: eigene PRs werden nach grüner CI selbst gemergt (Absprache vom 20.10.).
## Runde: Mein Tag & Kalender-Export (Schritt 10a, claude/realm-agenda)
- „Mein Plan“ zeigt zwischen zwei Sets die freie Zeit und den Laufweg zur nächsten Stage; reicht die Zeit nicht für den Weg, wird es als „Knapp“ markiert.
- Kalender-Export (.ics): ganzer Plan („Plan in den Kalender“) oder einzelner Act (Act-Sheet); Erinnerung 15 Min. vorher, stabile UIDs (erneuter Import aktualisiert statt zu verdoppeln), Sets nach Mitternacht am richtigen Datum, RFC-5545-Escaping und Zeilenumbruch.
- Tests: `tests/ics.test.mts` (14 Prüfungen), Smoke-Schritt lädt die Datei wirklich herunter und prüft sie; i18n-Wächter fing die neuen Texte ab (474 Texte).

## Runde: Fairer Treffpunkt / Gruppenroute (Schritt 10b, claude/realm-group-route)
- Crew → unter „Wo ist meine Crew?“: Vorschlag „Fairer Treffpunkt für alle“ – der offene Ort (Stage, Bar, Food, Info, Wasser, Eingang), an dem der längste Weg aller Crew-Mitglieder mit geteiltem Standort am kürzesten ist (Minimax, bei Gleichstand kleinste Gesamtstrecke). Direkt „Route“ oder „Hier treffen“ (Meetup).
- `src/meet.ts` rein und getestet (`tests/meet.test.mts`, 7 Prüfungen); Smoke-Schritt folgt der Route bis zum Banner.
## Runde: Festival-Chat (Schritt 10c, claude/realm-festival-chat)
- Neues Opt-in-Modul „Festival-Chat“: öffentlicher Chat für alle Besucher eines Festivals, standardmäßig **aus**. Modul-Register kennt jetzt Opt-in-Module (`off: true`); gespeichert wird jede Abweichung vom Standard (vorher nur „aus“ – ein eingeschaltetes Opt-in-Modul wäre verloren gegangen).
- Moderation: Name nötig zum Schreiben, 300 Zeichen, 10 Nachrichten/Min.; 3 Meldungen blenden aus (Autor sieht weiter); Konsole „Chat-Moderation“ (nur wenn Modul an): ausgeblendete zuerst, Wiederherstellen oder Löschen. Nachrichten verfallen 30 Tage nach der letzten Änderung.
- App: Einstieg auf Home und im Crew-Bereich, eigenes nachladbares Sheet mit inkrementellem Polling (8 s).
- Nebenbei: Namensdialog fragte immer „Wie soll deine Crew dich nennen?“ – jetzt neutral „Wie sollen dich andere nennen?“.
- Geprüft: Worker-API (30, neuer Chat-Test inkl. Mandantentrennung), Modul-Tests (11), i18n (486), e2e, a11y, live (neuer Schritt: einschalten → schreiben mit Namensabfrage → Spam per Polling → 3 Meldungen → ausgeblendet → Veranstalter löscht).

## Runde: Englische Veranstalter-Inhalte (claude/realm-content-en)
- FAQ und Meldungen haben eine optionale englische Fassung (Konsole: „Englische Fassung (optional)“). Englische Besucher:innen sehen sie, sonst die deutsche; der FAQ-Bot versteht dann englische Fragen (deutsche Stichworte bleiben zusätzlich durchsuchbar).
- API: `en`-Objekt in FAQ (`en: { question, answer, keywords }`) und Meldungen (`titleEn`, `bodyEn` → `en: { title, body }`); halbe Fassungen (Frage ohne Antwort) werden abgelehnt – auch schon in der Konsole. Migration 0012.
- Grenze: Kategorie-Namen, Act-Bios und Ortsnamen bleiben wie eingegeben.
- Geprüft: Worker-API (neuer Test), Migration, test:import, e2e, a11y, live (neuer Schritt: englische Fassung pflegen → englischer Besucher sieht FAQ und Meldung auf Englisch, Bot beantwortet englische Frage).
## Prüfbericht-Behebung · Welle 0 (claude/realm-fix-wave0)
- F07 Chat-Absturz in neuen Chrome-Versionen (Crew- und Festival-Chat), D07 Fokus im Dialog + Schließen-Knopf, D06 Lesbarkeit vergangener Acts, D08 Line-up auf 320 px. Jeder Fix mit einem Test, der am alten Stand nachweislich anschlägt; Übersicht in `docs/AUDIT.md`.
- Tests: Browser-Setup zentral (`tests/browser.mjs`, `BROWSER=chromium|firefox|webkit`), CI-Job `browsers` für Firefox und WebKit.

## Prüfbericht-Behebung · Welle 1 (claude/realm-fix-wave1)
- F02, F03, F10, F13, D04 und feste Schrittwerte – Details und Tests in `docs/AUDIT.md`. Neue Migration nicht nötig; Server: `isPrivacyAction`, Standort-TTL 2 h (+ Cron), Modul-/Archiv-Abschaltung beendet Freigaben.

## Prüfbericht-Behebung · Welle 2 (claude/realm-fix-wave2)
- F04/D02 ehrliche Navigation, D01 keine Demo-Inhalte im Live-Modus + Demo-Kennzeichen, D03 Warnungen in jeder Phase oben. Details in `docs/AUDIT.md`. Nebenbei gefunden und behoben: nach der Standortwahl startete die angeforderte Richtung nicht (Karte kannte den Ort noch nicht).

## Prüfbericht-Behebung · Welle 3 (claude/realm-fix-wave3)
- F05 Beitrittsfreigabe + Code-Erneuerung beim Entfernen, F09 Übergabe der Verantwortung, F11 Festival im Einladungslink, F06 ehrliche Zählung von Community-Meldungen + Freigabe durch Veranstalter, D05 Soforthilfe im Meldeformular. Migration `0013_crew_safety.sql`. Details in `docs/AUDIT.md`.
- Die API-Tests geben späteren Gästen eigene Test-IPs (seit Welle 4 nur noch Komfort).

## Prüfbericht-Behebung · Welle 4 (claude/realm-fix-wave4)
- F08 Anmeldung hinter Festival-WLAN (Proof of Work statt Sperre), F17 Timeouts, adaptives Polling, Kapazitätsziel + lokales Lastskript (`docs/CAPACITY.md`). Migration `0014_signup_challenges.sql`. Staging-Lasttest bleibt offen bis zum Deployment.

## Prüfbericht-Behebung · Welle 5a (claude/realm-fix-wave5)
- F01 Veranstalter-Konten: Einladung, Passwort, TOTP-Pflicht, Sitzungen, Festival-Bindung, Änderungsprotokoll; Konsolen-Tab „Zugang“. Migration `0015_admin_accounts.sql`.
- Erstes Konto: mit dem Plattform-Schlüssel anmelden („Plattform-Schlüssel verwenden“) → Tab „Zugang“ → sich selbst einladen. Danach den Schlüssel nur noch für CLI/Notfall nutzen.

## Prüfbericht-Behebung · Welle 5b (claude/realm-fix-wave5b)
- D10 Freigabe-Checkliste (Server + Konsole), D09 kompakte Konsolen-Navigation ≤ 720 px. Migration `0016_demo_medical.sql`.

## Prüfbericht-Behebung · Welle 6a (claude/realm-fix-wave6)
- F14 Schriften lokal (keine Google-Verbindung mehr), F16 vollständige Snapshots inkl. Live-Änderungen und Bühnenattributen.
- Welle 6b: F12 Löschfristen (Cron + `docs/DATA_RETENTION.md`), Profillöschung über alle Festivals. Migration `0017_guest_activity.sql`.
- Welle 6c: F15 Zeitmodell (Festival-Zeitzone, einheitliche Nachtgrenze 06:00) und Erinnerungen über alle Tage; Konsole: Zeitzone unter „Status“. Migration `0018_festival_timezone.sql`.
- Nacharbeit zu PR #32: Erinnerungs-Glocke mit `aria-pressed`; der Smoke-Test prüft den dauerhaften Zustand statt einer kurzlebigen Toast-Bestätigung. Der erste Folge-Head `3c021217` blieb in Firefox rot; erst der zusätzliche Ausgangszustands-Check (`9ed41053`) bestand CI. Eine eindeutige Ursache des flüchtigen Firefox-Verhaltens ist nicht abschließend bewiesen. Lokal: Unit-Tests, Build, Smoke und a11y mit Chrome bestanden. Vollständige CI wird vor dem Merge erneut geprüft.
- Nachtrag D08: Kartenübersicht auf 320 px (offener Teil aus Welle 0).
- **Welle 7a – Abschlussprüfung (20.10.2026):** vorhandenen WIP-Stand mit D08 und #32 zusammengeführt. Der Festival-Chat benutzt bereits `name(visitor, 'Uma')`; der gemeinsame Helfer prüft jetzt zusätzlich, dass „Weiter“ vor der Altersbestätigung gesperrt ist. Lokal bestanden: Import/Unit, Build, Smoke, a11y, vollständiger Live-Test sowie 41 API-Tests und Migrationstest mit 19 Migrationen. Finale Rechtstexte und Betreiberentscheidungen bleiben offen; technische Bereitstellung ist keine rechtliche Freigabe.

- PR #32 gemergt (`cfea513`, CI `39402205182` grün); D08 als PR #33 gemergt (`d40a6fc`, CI `39403712434` grün auf Head `6fb071b`). D08 enthält zusätzlich einen Schutz für leere Markerlisten.

## Prüfbericht-Behebung · Welle 7b
- Meldegründe für Crew-/Festival-Chat und Community-Inhalte; Veranstalter sehen nur gemeldete Crew-Inhalte. Entscheidung mit Pflichtbegründung, atomarem Änderungsprotokoll und privaten Autorenhinweisen im Chat/Profil. Migration `0020_moderation.sql`.
- Review-Korrekturen: kein Wiederbeleben entfernter Lage-Meldungen durch Bestätigungen; gebündelte D1-Abfragen statt N+1; erstmalige Meldung über die Identitätsabfrage; Umbruch langer Begründungen; neue Meldungen öffnen Prüfstatus erneut.
- PR #35 gemergt (`017d824f`): CI `39712702847` auf Head `d0cb8d30` mit web, api, live, Firefox und WebKit vollständig grün. Lokal: Import/Unit, Build, Smoke, 42 API-Tests/20 Migrationen und 17 a11y-Ansichten bestanden; intermittierende lokale Live-Zeitüberschreitungen werden in Welle 8 mit angeglichener Laufzeit weiter geprüft. Keine Tests deaktiviert. Rechtliche und betriebliche Voraussetzungen bleiben offen; siehe `docs/MODERATION.md`.
- CI verwendet explizit Ubuntu 24.04: Der Wechsel von `ubuntu-latest` auf Ubuntu 26.04 verhinderte die Browserinstallation mit Playwright 1.56.1. Melde- und Festival-Auswahlselektoren präzisiert; der Test einer ersten benannten Meldung benutzt den vorhandenen Vertrag einer namenlosen Gastsitzung.

## Prüfbericht-Behebung · Welle 7c
- `docs/DEVICE_STORAGE.md` inventarisiert tatsächliche Browser-Schlüssel, Inhalte, Auslöser, Löschmöglichkeiten und offene Erforderlichkeits-/Einwilligungsentscheidungen nach § 25 TDDDG. Eine Dokumentation erteilt keine rechtliche Freigabe.
- `scripts/licenses.mjs` erzeugt `docs/LICENSES.md` aus beiden installierten Abhängigkeitsbäumen und den Lockfiles; Scoped Packages, verschachtelte und fehlende optionale Pakete sind erfasst. Lokal: 88 installierte Paketwurzeln, 117 nur im Lockfile; `node scripts/licenses.mjs --check` bestanden. Mitlieferung von Lizenztexten und Rechte an Festivalinhalten bleiben gesondert zu prüfen.
- Der bei der Speicherinventur gefundene Same-Origin-API-Cache wird in Welle 8 korrigiert und separat getestet.
- Nachtrag aus der erneuten CI-Abnahme: Beim Wechsel von Festival- zu Crew-Moderation konnte eine alte Antwort die neue Liste samt Entscheidungsformular überschreiben. Request-Zähler und Cleanup ignorieren überholte Ergebnisse/Fehler; der Live-Test liefert die alte Festival-Antwort gezielt nach dem bereits bearbeiteten Crew-Formular aus.

## Welle 8a · Service-Worker-Cache nur für die App (23.10.2026, Branch `ccr-c4b0523e-z6874b`)
- Befund aus Welle 7c behoben: `public/sw.js` cachte jede erfolgreiche gleiche-Origin-GET-Antwort – bei einer API unter derselben Origin also Sitzungen, Crew-Chat usw. ohne Ablauf im Cache Storage.
- Jetzt Positivliste: nur `/`, `/assets/*`, `icon.svg`, `manifest.webmanifest`. `/api/…` (auch als Navigation) und alle anderen Pfade gehen ungecacht ans Netz. Die Offline-Shell wird nur durch eine erfolgreiche HTML-Antwort ersetzt (kein 503/JSON mehr als Startseite). Cache-Schreiben über `waitUntil`, Antwort wird nicht verzögert.
- Update-Bereinigung: Da der Cache-Name nur von den Build-Dateien abhängt, bleibt er bei reiner sw.js-Änderung gleich – die Aktivierung löscht deshalb zusätzlich alle Nicht-App-Einträge im behaltenen Cache und `realm-runtime`.
- Test `tests/sw.test.mts` (15 Prüfungen, in `test:import`): führt sw.js gegen einen nachgebildeten Cache Storage aus; am alten Stand schlägt er an („same-origin API requests bypass the worker“).
- CI (PR #37): `browsers (firefox)` scheiterte in einem von zwei Läufen desselben Commits am Erinnerungs-Schritt („reminders shown: []“). Ursache im Test: Die Erinnerung wartet nach dem Vorspulen der Uhr auf `getRegistration()` in Echtzeit, der Test nur fest 300 ms. Jetzt wartet er bis 5 s auf das Ergebnis (danach weiter 300 ms für eine fälschlich zweite Erinnerung). Firefox lokal nicht installiert – nur CI prüft das.
- CI `live` (gleicher PR): „crew tab still visible“ – die App zeigt nach dem Neuladen zuerst die Offline-Kopie des Festivals (`realm.bundle:*`) und erst danach die frische mit abgeschaltetem Modul; der Test prüfte sofort. Jetzt wartet er bis 10 s auf das Verschwinden (erster konkreter Fund für Welle 8b). Lokal: `npm run test:live` vollständig grün.
- Geprüft: typecheck, test:import (alle), build, test:e2e inkl. echtem Offline-Schritt (Server aus, App und Lazy-Screens laden) – grün. test:live/a11y/API nicht erneut gelaufen (sw.js wird nur im Produktions-Build registriert; Live-Test nutzt den Dev-Server).

## Welle 8b · Live-Test-Laufzeiten und Plan-Sync (24.10.2026, Branch `ccr-c4b0523e-64s280`)
- Zeitüberschreitungen untersucht: `tests/live.mjs` misst jetzt jeden Schritt (`✓ … (12.3 s)`, bei Fehler `✗ … (s)`) und nennt am Ende die fünf langsamsten. 3 Läufe hintereinander lokal grün, keine Zeitüberschreitung reproduzierbar; die Laufzeiten sind stabil (größter Posten 57 s Backoff-Messung, 41 s Festival-Assistent). Ursache aus Welle 7b damit lokal nicht nachweisbar – die Zeiten in künftigen CI-Logs zeigen, welcher Schritt hängt.
- Testskript: Wrangler und Vite liefen weiter, wenn Migration oder Browserstart scheiterten (Aufräumen nur im `finally` nach dem Browserstart). Jetzt `process.on('exit')`.
- **Fehler 1 (Plan-Sync):** Scheiterte der Plan-Upload (Funkloch, überlastetes WLAN), wurde er erst bei der nächsten Planänderung oder beim Neustart wiederholt – Crew-Avatare, Auswertung und eine Wiederherstellung sahen bis dahin einen alten Plan. Jetzt: Wiederholung mit Backoff (15 s → 2 min) bei Netz-/5xx-Fehlern und sofort, wenn das Netz zurückkommt; offline wird kein Upload versucht.
- **Fehler 2 (Wiederherstellung):** „Profil mit Code wiederherstellen“ setzte zuerst die Sitzung und lud dann `/api/me`. Dauerte das länger als 800 ms, lud das neue Gerät seinen (meist leeren) Plan hoch und überschrieb den gespeicherten Plan. Jetzt wird das Profil vor dem Sitzungswechsel gelesen; scheitert das, bleibt das bisherige Token aktiv.
- Neue Live-Schritte: „a plan change whose upload fails is retried without another edit“ und im Wiederherstellungsschritt verzögertes `/api/me` (2 s) mit Prüfung des Server-Plans. Beide schlagen am alten Stand an (`plan never reached the server (1 upload attempts)` bzw. `restore overwrote the saved plan: []`).
- Lokale Umgebung: Playwright findet den vorinstallierten Browser nur mit `CHROMIUM_PATH=/opt/pw-browsers/chromium`.
- Geprüft: typecheck Web + Worker, test:import, build, test:e2e, test:a11y, test:live (vollständig grün). Worker-API-Tests nicht gelaufen (kein Worker-Code geändert).

## Welle 8c · Lokaler Zustand übersteht zweiten Tab, Schäden und vollen Speicher (25.10.2026, Branch `ccr-c4b0523e-lwdrrd`)
- **Fehler 1 (zwei Tabs):** Jeder Tab schrieb seinen gesamten Zustand bei jeder Änderung. Ein zweiter offener Tab (z. B. installierte App und Browser) überschrieb dadurch Planänderungen des ersten. Nachgestellt: Herz in Tab A, Herz in Tab B, gespeichert sind 17 statt 18 Acts. Jetzt übernimmt jeder Tab die Änderungen des anderen über das `storage`-Ereignis, inklusive Sitzungstoken. Eine Profillöschung in einem Tab wird so nicht mehr vom anderen rückgängig gemacht.
- **Fehler 2 (beschädigter Zustand):** Der Start übernahm den gespeicherten Zustand ungeprüft (`{...state, ...JSON.parse(raw)}`). Ein einziges Feld mit falschem Typ (z. B. `reminders: null` aus einer älteren Version) brachte die App beim Start zum Absturz („Cannot convert undefined or null to object“, leerer Bildschirm). Jetzt prüft `restore()` jedes Feld einzeln: Falsche Typen fallen auf den Standardwert zurück, alles andere bleibt erhalten, auch Plan und Sitzung.
- **Fehler 3 (voller Speicher):** Schlug das Speichern fehl (QuotaExceeded, z. B. durch mehrere Festival-Kopien mit Geländeplan bis ~650 kB, oder gesperrte Websitedaten), wurde das stillschweigend ignoriert, und Änderungen fehlten beim nächsten Start. Jetzt geht die App in Stufen vor: Zuerst werden Offline-Kopien **anderer** Festivals entfernt, dann wird ohne ältere Chat-Nachrichten und Community-Meldungen gespeichert (beides lädt der Server erneut). Klappt beides nicht, erscheint einmal ein Hinweis, dass Änderungen beim Schließen verloren gehen.
- Dateien: `src/persist.ts` (neu, rein), `src/store.tsx`, `src/i18n/en-core.ts`, `tests/persist.test.mts` (11 Prüfungen, in `test:import`), `tests/smoke.mjs` (neuer Schritt), `docs/DEVICE_STORAGE.md`.
- Gegenprobe am alten Stand: Der neue Smoke-Schritt scheitert mit „the other tab overwrote a plan change: 16 → 17“. Ein Skript mit beschädigtem Feld zeigt den Absturz (Seitenfehler, Home erscheint nicht); mit der Korrektur startet die App.
- Geprüft (lokal, Chromium): typecheck, test:import (alle, inkl. 11 neuer Prüfungen), build, test:e2e (18 Schritte), test:a11y (keine Befunde), test:live (vollständig grün). Worker-API-Tests nicht gelaufen (kein Worker-Code geändert). Firefox/WebKit nur über CI.
- Grenze: Ändern zwei Tabs **gleichzeitig** (innerhalb weniger Millisekunden), gewinnt weiterhin der letzte. Ob ein voller Speicher im Feld tatsächlich auftritt, ist ohne Telemetrie nicht belegt. Die Absicherung kostet wenig und verhindert stillen Verlust.

## Welle 8d · Speicherübersicht im Profil (26.10.2026, Branch `ccr-c4b0523e-5f8zk2`)
- Backlog 5(a) aus Welle 8c umgesetzt: Profil → „Gerät“ zeigt, wie viel Realm auf dem Gerät speichert („Auf diesem Gerät gespeichert: N kB“), und gesondert die Offline-Kopien **anderer** Festivals. „Platz freigeben“ entfernt nach Rückfrage nur diese Kopien (`realm.bundle:<anderes>`); Pläne/Profile aller Festivals (`realm.v2:*`), die eigene Kopie und Einstellungen bleiben. Nutzen: Besucher:innen mehrerer Festivals können Speicher selbst zurückholen, bevor die Notfall-Stufen aus Welle 8c greifen.
- Größe = (Schlüssel + Wert) × 2 Byte (UTF-16, so zählen Browser das Kontingent); nur `realm.*`-Schlüssel. Nur im Live-Modus sichtbar (Demo hat keine Festival-Kopien); bei gesperrtem Speicher entfällt die Zeile.
- `src/persist.ts`: `otherBundleKeys`, `usage`, `dropOtherBundles` (über `storage.key(i)`, damit auch ohne echten Browser testbar); `src/store.tsx` nutzt `otherBundleKeys` für die Speicher-voll-Stufe statt einer eigenen Kopie der Regel.
- Geprüft (lokal, Chromium): typecheck, test:import (alle, persist jetzt 13 Prüfungen), build, test:e2e, test:a11y (keine Befunde; die neue Zeile erscheint dort nicht, weil a11y im Demo-Modus läuft), test:live vollständig grün inkl. neuem Schritt „the profile shows device storage and frees other festivals' offline copies without touching plans“. Worker-API-Tests nicht gelaufen (kein Worker-Code geändert). Firefox/WebKit nur über CI.

## Welle 8e · Plan folgt einem Re-Import des Veranstalters (29.10.2026, Branch `ccr-c4b0523e-3wv0ze`)
- Vorab: PR #40 (Welle 8d) war seit 26.10. grün und konfliktfrei, aber ungemergt – gemäß Absprache gemergt (`63e90b3`). Die Läufe vom 27./28.10. starteten auf dem alten Branch-Stand `b8ccffe` und bauten den längst gemergten Karteneditor (P6) erneut (Branches `…-9s9p1x`, `…-3z5mzs`, CI rot, nicht gemergt, verworfen). Gegenmaßnahme: neue `CLAUDE.md` mit „immer von `origin/main` ausgehen“, Prüfbefehlen und `CHROMIUM_PATH`.
- **Fehler (Nutzerablauf):** Ersetzt der Veranstalter das Programm per Import („Ersetzen“) und verschiebt dabei einen Act auf einen anderen Tag, bekommt er eine neue ID (`<Tag>-<Name>`); entfernte Acts verschwinden ganz. Der Plan der Besucher:innen behielt die alten IDs: Der Act fehlte **stillschweigend** in „Mein Plan“, Erinnerungen und „Warst du da?“ hingen an einer toten ID, die Planzählung im Profil stimmte nicht.
- Jetzt: Enthält der Plan unbekannte Acts, lädt die App das Festival **neu vom Server** (nie gegen eine ältere Offline-Kopie – sonst könnte ein zweiter Tab mit altem Stand einen gerade neu geplanten Act löschen; offline passiert nichts) und gleicht ab (`src/planReconcile.ts`):
  - **verlegt:** genau ein Act desselben Artists ist neu im Programm → der Plan zieht mit, Erinnerung und „Warst du da?“ ebenso. Ein zweites, schon vorher vorhandenes Set desselben Artists wird nie als Verlegung geraten.
  - **entfernt:** aus dem Plan genommen und benannt („Nachtfalter ist nicht mehr im Programm · Fr 00:30“).
  - Hinweis oben auf Home (vor „Änderung in deinem Plan“), einzeln mit „Verstanden“ quittierbar, übersteht Neustarts (`planNotices` im lokalen Zustand, beim Laden geprüft).
- Grenze: Ist die App zwischen dem Laden des neuen Programms und dem Abgleich geschlossen worden, fehlt beim nächsten Start der alte Stand – dann heißt es „Ein Act aus deinem Plan ist nicht mehr im Programm“ ohne Namen, und eine Verlegung wird nicht erkannt.
- Nebenbei: Doc-Kommentar von `FestivalPicker` (durch #40 verrutscht) wieder an der richtigen Stelle.
- Dateien: `src/planReconcile.ts` (neu, rein), `src/data.ts` (`EARLIER_LINEUPS`), `src/festival.ts` (`refetchFestival`), `src/store.tsx`, `src/screens/Home.tsx` (`PlanNotices`), `src/i18n/en-screens.ts`, `tests/planReconcile.test.mts` (10 Prüfungen, in `test:import`), `tests/live.mjs` (neuer Schritt), `docs/DEVICE_STORAGE.md`, `CLAUDE.md`.
- Geprüft (lokal, Chromium): typecheck, i18n-Wächter (566 Texte), test:import (alle, inkl. 10 neuer Plan-Abgleich-Prüfungen), build, test:e2e (alle Smoke-Schritte), test:a11y (keine Befunde), test:live vollständig grün inkl. neuem Schritt „organizer re-imports the line-up …“ (4,4 s). Worker-API-Tests nicht gelaufen (kein Worker-Code geändert). Eine Gegenprobe des neuen Live-Schritts am alten Stand wurde nicht ausgeführt. Firefox/WebKit nur über CI.

## Welle 8f · Konsole warnt vor betroffenen Plänen beim Import „Ersetzen“ (30.10.2026, Branch `ccr-c4b0523e-euuewh`)
- Backlog 5(c) aus Welle 8e umgesetzt. Bisher zeigte die Prüfung nur „N entfernt“; ob Besucher:innen diese Acts im Plan hatten, sah der Veranstalter nicht.
- Worker: Bei `mode: 'replace'` mit entfernten Acts liefert der Import (Trockenlauf und echter Lauf) `plans`: `visitorsLosing` (verschiedene Gäste mit einem wirklich entfallenden Act), `visitorsFollowing` (Gäste mit einem verlegten Act) und bis zu 10 Acts mit ≥ 3 Plänen (`movedTo` oder `null`). Verlegung = genau ein Act desselben Artists ist neu im Import – dieselbe Regel wie in der App (`src/planReconcile.ts`). Datenschutz wie in der Auswertung: nur Zahlen, `0` = niemand, `null` = 1–2 (nicht beziffert). Funktion `planImpact` in `worker/src/index.ts`; keine Migration.
- Konsole (Import → „Ersetzen“): Hinweis „Pläne von Besucher:innen sind betroffen“ (gelb, wenn jemand Acts verliert, sonst neutral) mit Erklärung, was die App den Betroffenen zeigt; die Bestätigungsfrage nennt die Zahlen ebenfalls. `docs/IMPORT.md` ergänzt.
- Tests: neuer API-Test „replace import dry run: how many synced plans lose or follow removed acts“ (Verlegung, Zurückhalten < 3, zweites neues Set ist keine Verlegung, `merge` → `null`, Trockenlauf schreibt nichts). Live-Schritt „organizer re-imports …“ prüft jetzt zuerst die Konsole: Hinweis, keine Auflistung eines Acts mit < 3 Plänen, Bestätigungstext, abgebrochene Bestätigung importiert nichts.
- Beim Testen gemerkt: Besucher:innen ohne Sitzung (nie etwas Soziales genutzt) synchronisieren ihren Plan nicht und werden deshalb nicht mitgezählt. Der Hinweis sagt das („mit dem Server abgeglichene Pläne“).
- Geprüft (lokal, Chromium): typecheck Web + Worker, test:import (alle), build, Worker `npm test` (43 API-Tests + Migrationstest), test:e2e, test:a11y (keine Befunde; die Konsole läuft dort ohne Server, der neue Hinweis wird also nicht von axe erfasst), test:live vollständig grün (neuer Teil im Re-Import-Schritt, 6,2 s). Eine Gegenprobe am alten Stand wurde nicht ausgeführt (das Feld `plans` existierte dort nicht). Firefox/WebKit nur über CI.

## Welle 8g · Zwei CI-Flakes behoben, Timetable nennt betroffene Pläne (31.10.2026, Branch `ccr-c4b0523e-ubsp37`)
- Vorab: PR #42 (Welle 8f) war grün, aber gegen den alten `main` (`11c9450`) gebaut. Lokal mit dem aktuellen `main` (#43, Staging) zusammengeführt und vollständig geprüft (typecheck, test:import, build, 44 API-Tests + Migrationstest, e2e, a11y, live – grün), dann gemäß Absprache gemergt (`e7ddf7d`).
- **Flake 1 (Firefox, Erinnerungs-Glocke, seit Welle 6c wiederkehrend):** CI-Log von Job 123910211888 ausgewertet: `pointerdown` auf der Glocke, `pointerup`/`click` auf dem Zwischenraum von `.sheet-actions` – die Glocke bewegte sich zwischen Drücken und Loslassen (Sheet fährt per Feder ein, Inhalt per x-Slide; unter `clock.install` greift Playwrights Stabilitätsprüfung offenbar nicht verlässlich). Der Test wartet jetzt in Echtzeit, bis die Glocke dreimal hintereinander dieselbe Position hat (`settled` in `tests/smoke.mjs`).
- **Flake 2 (lokal 1 von 5 Läufen, Zwei-Tab-Schritt):** „tab A does not show the plan change made in tab B: 0 → 12 open“ – gezählt wurde, bevor die „Alle“-Liste gerendert war. Der Test wartet jetzt auf die Liste und gibt der Anzeige im Hintergrund-Tab bis 5 s.
- **Feature (Backlog 5e):** Konsole → Live-Änderungen zeigt je Act „N Pläne“ und im Formular „In N abgeglichenen Plänen – diese Besucher:innen sehen die Änderung als Hinweis auf Home“ bzw. „In weniger als 3 … (oder keinem)“. Quelle sind die vorhandenen Auswertungs-Aggregate (`GET …/analytics`, Gruppen < 3 zurückgehalten) – kein Worker-Code, keine neue Datenerhebung. Schlägt das Laden fehl, bleibt die Liste wie bisher.
- Dateien: `src/admin/Admin.tsx` (`Timetable`, `PlanReach`), `tests/smoke.mjs`, `tests/live.mjs` (Konsolen-Schritt: drei Gäste planen Ruby Kade → Zahl ≥ 3; ein anderer Act → „weniger als 3“).
- Geprüft (lokal, Chromium): typecheck, test:import (alle), build, test:e2e 8 × hintereinander grün nach der Korrektur (vorher 1 von 5 rot), test:a11y (keine Befunde), test:live vollständig grün inkl. neuer Prüfung. Worker-API-Tests nach #42-Merge nicht erneut gelaufen (kein Worker-Code geändert). Firefox nicht lokal installiert – ob Flake 1 dort wirklich weg ist, zeigt erst die CI (über mehrere Läufe beobachten). Keine Gegenprobe des neuen Live-Teils am alten Stand (das Element `plan-reach` existierte dort nicht).

## Welle 8h · Konsole bereitet nach Absage/Verschiebung eine Meldung vor (04.11.2026, Branch `ccr-c4b0523e-w3jd4e`)
- Vorab: PR #44 (Welle 8g) war seit 31.10. grün und konfliktfrei, aber ungemergt – gemäß Absprache gemergt (`733a74d`). Session-Branch stand wieder auf `b8ccffe`; gemäß `CLAUDE.md` auf `origin/main` zurückgesetzt.
- Backlog 5(f) umgesetzt. Problem: Eine Absage im Tab „Live-Änderungen“ erreicht als Hinweis nur Besucher:innen, die den Act geplant **und** ihren Plan abgeglichen haben; alle anderen (z. B. Leute vor der Bühne) sehen nur die Markierung im Line-up. Eine passende Meldung musste der Veranstalter bisher von Hand im anderen Tab abtippen.
- Jetzt: Nach dem Veröffentlichen einer Absage, Zeit- oder Bühnenänderung erscheint unter dem Formular „Die Änderung ist live …“ mit **„Meldung vorbereiten“**. Das wechselt zu „Meldungen“ mit vorausgefülltem Formular (Hinweis „Vorausgefüllt aus der Änderung an …“, „Verwerfen“):
  - Absage → Stufe **Warnung** (oben auf Home für alle), „Abgesagt: Maduk (Freitag 22:00, Generator)“, Text mit Grund aus dem Hinweisfeld.
  - Verschiebung/Bühnenwechsel → Stufe **Info** (nur Updates-Liste), „Verschoben: Maduk jetzt 00:30 statt 22:00, auf Lagoon statt Generator“.
  - Englische Fassung wird mit erzeugt; der (deutsche) Grund bleibt dort weg statt Sprachen zu mischen.
  - Ort = (neue) Bühne. Gültigkeit = bis 30 Min. nach Set-Ende (Festival-Zeitzone über `actTime`); leer (= bis gelöscht), wenn das Set vorbei ist oder weiter als 7 Tage (API-Grenze) entfernt – sonst liefe eine früh angelegte Meldung vor dem Festival ab.
  - Nichts wird automatisch veröffentlicht; nur-Hinweis-Änderungen bieten nichts an.
- Dateien: `src/admin/announcementDraft.ts` (neu, rein), `src/admin/Admin.tsx` (`ConsoleTabs`, `Announcements`, `Timetable`), `src/styles.css` (`.admin-draft`), `tests/announcementDraft.test.mts` (6 Prüfungen, in `test:import`), `tests/live.mjs` (Konsolen-Schritt: Angebot → Entwurf mit Titel und Stufe Info → Verwerfen leert das Formular → zurück und Zurücksetzen).
- Konsole bleibt deutsch (wie bisher, vom i18n-Wächter ausgenommen). Kein Worker-Code, keine Migration.

## Welle 8i · Zurückgesetzte Änderung räumt ihre Meldung ab (05.11.2026, Branch `ccr-c4b0523e-kv0u74`)
- Vorab: Session-Branch stand wieder auf `b8ccffe`. Weil dort die `CLAUDE.md` mit dem Hinweis noch fehlt, wurde zuerst erneut ein Karteneditor (P6) begonnen; erst ein Blick auf die CI-Läufe zeigte den Stand von `main`. Arbeit verworfen, Branch auf `origin/main` (`d6a8ce3`) gesetzt. Keine offenen PRs außer Alt-PR #26.
- Backlog 5(g) umgesetzt. Problem: Nach „Zurücksetzen“ einer Absage/Verschiebung blieb die dazu veröffentlichte Meldung stehen und widersprach dem Programm.
- Migration `0021_announcement_act.sql`: optionale Spalte `act_id` an Meldungen (+ Index). Worker: `POST /api/admin/announcements` nimmt `actId` an (nur Acts des eigenen Festivals, sonst 400); Lese-Antworten tragen `actId`. PATCH lässt die Verknüpfung unverändert.
- Konsole: Aus „Meldung vorbereiten“ veröffentlichte Meldungen merken sich den Act (Liste „Aktiv“ zeigt „Zur Änderung an …“). Nach **Zurücksetzen** – oder einer erneuten Änderung desselben Acts – erscheint „… spielt wieder wie ursprünglich geplant. Diese Meldung ist noch aktiv und stimmt nicht mehr: „…““ mit **Meldung entfernen** / **Behalten**. Nichts wird automatisch gelöscht; schon entfernte Meldungen (404) gelten als erledigt, andere Fehler werden gemeldet.
- Dateien: `worker/migrations/0021_announcement_act.sql`, `worker/src/index.ts`, `worker/test/api.test.mjs`, `src/api.ts`, `src/admin/announcementDraft.ts`, `src/admin/Admin.tsx`, `tests/live.mjs`.
- Prüfungen (lokal, Linux, Node 22, Chromium): `npm run typecheck`, `npm run test:import`, `npm run build` ohne Fehler · Worker-Typecheck · 43 API-Tests (erweitert: unbekannter/fremder Act → 400, `actId` in Antworten, bleibt bei PATCH) · Migrationstest (21 Migrationen) · `test:e2e` alle bestanden · `test:a11y` ohne schwerwiegende Befunde · `test:live` alle bestanden (Konsolen-Ablauf: verknüpfte Meldung veröffentlichen → Zurücksetzen → Angebot → entfernen → öffentliche Liste ohne Ruby Kade). Firefox/WebKit nur in CI.
- Nebenbei im Live-Test: Die Prüfung des Änderungsprotokolls nutzt jetzt `.first()`, da es nun zwei Meldungs-Einträge gibt.

## Welle 8j · Offizielle Meldung direkt beim Act (06.11.2026, Branch `ccr-c4b0523e-n2tvvo`)
- Vorab: PR #46 (Welle 8i) war grün, konfliktfrei und gegen den aktuellen `main` gebaut – gemäß Absprache gemergt (`275831c`). Session-Branch stand wieder auf `b8ccffe`; gemäß `CLAUDE.md` auf `origin/main` gesetzt.
- Backlog 5(h) umgesetzt. Problem: Eine aus einer Absage/Verschiebung vorbereitete Meldung (mit `actId`) war für Besucher:innen nur in „Updates“ bzw. als Warnung auf Home sichtbar – wer den Act im Line-up öffnete, sah sie nicht.
- Jetzt: Das Act-Sheet zeigt alle aktiven offiziellen Meldungen mit passender `actId` (Bereich „Meldungen zu diesem Auftritt“, gleiche Darstellung wie in Updates, inkl. Gültigkeit) direkt unter dem Änderungshinweis. Auf Home öffnet ein Tipp auf eine solche Meldung den Act statt nur den Bühnen-Ort. Englische Besucher:innen sehen die englische Fassung (Mapping im Store unverändert).
- Dateien: `src/data.ts` (`FestivalUpdate.actId`), `src/store.tsx` (Feld durchreichen), `src/sheets.tsx` (`ActSheet`), `src/screens/Home.tsx`, `src/i18n/en-sheets.ts`, `tests/live.mjs` (Konsolen-Schritt: nach Veröffentlichen der verknüpften Meldung öffnet Lea Ruby Kade und sieht „Verschoben: Ruby Kade jetzt 18:45 statt 17:45“ im Act-Sheet). Kein Worker-Code, keine Migration.
- Prüfungen (lokal, Linux, Chromium): `npm run typecheck`, `npm run test:import` (alle, inkl. i18n-Wächter), `npm run build` ohne Fehler · `test:e2e` alle bestanden · `test:a11y` ohne schwerwiegende Befunde · `test:live` alle bestanden (Konsolen-Schritt 6,0 s). **Gegenprobe:** mit dem alten `src/` scheitert der neue Live-Schritt (Timeout auf `act-announcements`). Worker-Tests nicht erneut gelaufen (kein Worker-Code geändert). Firefox/WebKit nur in CI.

## Welle 8k · Updates führen zum Auftritt (07.11.2026, Branch `ccr-c4b0523e-qub45z`)
- Vorab: Session-Branch stand wieder auf `b8ccffe`; gemäß `CLAUDE.md` auf `origin/main` (`6717219`) gesetzt. Offene PRs: nur Alt-PR #26.
- Backlog 5(i) umgesetzt. Problem: Im Sheet „Updates“ war eine offizielle Meldung zu einer Absage/Verschiebung nur Text – wer wissen wollte, wann und wo der Act jetzt spielt, musste ihn im Line-up suchen.
- Jetzt: Meldungen mit `actId` zeigen in „Updates“ den Knopf **„Zum Auftritt“** (Screenreader: „Zum Auftritt: Ruby Kade“), der das Act-Sheet öffnet; Zurück führt wieder zu den Updates. Nur, solange der Act noch im Programm ist (`actById`); im Act-Sheet selbst kein Selbstverweis.
- Dateien: `src/sheets.tsx` (`UpdateItem` mit optionalem `onAct`, `Updates`), `src/i18n/en-sheets.ts` („Go to set“), `tests/live.mjs` (Konsolen-Schritt: kein Knopf im Act-Sheet; Home → Updates → „Zum Auftritt“ → Act-Sheet mit Meldung → Zurück zu Updates → zu).
- Prüfungen (lokal, Linux, Chromium): `npm run typecheck`, `npm run test:import` (alle, inkl. i18n-Wächter), `npm run build` ohne Fehler · `test:e2e` alle bestanden · `test:a11y` ohne schwerwiegende Befunde · `test:live` alle bestanden (Konsolen-Schritt 9,1 s). **Gegenprobe:** mit dem alten `src/sheets.tsx` scheitert der neue Live-Teil (Knopf „Zum Auftritt: Ruby Kade“ fehlt). Worker-Tests nicht gelaufen (kein Worker-Code geändert). Firefox/WebKit nur in CI.

## Welle 8l · Zwei Tabs verlieren keine wartende Nachricht (08.11.2026, Branch `ccr-c4b0523e-nuggvm`)
- Vorab: Session-Branch stand wieder auf `b8ccffe`; gemäß `CLAUDE.md` auf `origin/main` gesetzt. PR #48 (Welle 8k) war grün, konfliktfrei und gegen den aktuellen `main` gebaut – gemäß Absprache gemergt (`a1a24f3`). Offene PRs danach: nur Alt-PR #26.
- Backlog 5(d) umgesetzt: neuer Live-Schritt „two tabs offline: messages written in both arrive exactly once after reconnect“ – Ben hat zwei Tabs offen, schreibt offline nacheinander und gleichzeitig in beiden, geht online; Lea sieht jede Nachricht genau einmal, die Outbox ist danach leer. Das lief am alten Stand bereits grün.
- **Dabei gefundener Fehler:** Jeder Tab übernimmt beim `storage`-Ereignis den *gesamten* Zustand des anderen Tabs. Speichert der andere Tab einen Stand von *vor* der neuen Nachricht (z. B. direkt nach seinem Poll, der alle 8 s den Zustand ändert und speichert), verschwand die wartende Nachricht aus Outbox, Chat-Anzeige und – beim nächsten Speichern – aus dem Gerätespeicher. Offline geschrieben und App geschlossen = Nachricht weg, ohne Hinweis. **Gegenprobe:** Der Live-Schritt spielt genau diesen veralteten Stand ein und scheiterte am alten Code („a stale state from the other tab dropped a queued message from storage“).
- Jetzt (`src/outboxMerge.ts`, rein): Jeder Tab merkt sich seine selbst eingereihten Aktionen, bis ein Stand des anderen Tabs sie enthält. Fehlen sie in einem übernommenen Stand, ohne dass der andere Tab sie je gesehen hat, bleiben sie erhalten (samt „Wird gesendet …“-Blase bzw. Meetup) und der geheilte Zustand wird erneut gespeichert. Fehlen sie, nachdem der andere Tab sie gesehen hat, hat er sie gesendet – sie werden nicht wiederbelebt. Damit „gesendet“ von „veraltet“ unterscheidbar ist, speichert der Zustand die IDs der letzten 50 gesendeten Aktionen (`outboxSent`, keine Inhalte); ein veralteter Stand, der eine hier schon gesendete Aktion noch enthält, bringt sie nicht zurück. Datenschutz-Entscheidungen (Standort, Schritte löschen): Liegt im übernommenen Stand schon eine für dasselbe Ziel vor, gilt diese (wie bisher, keine Dublette). Doppeltes Senden bleibt durch Client-IDs harmlos.
- CI-Lauf 1 von PR #49 war rot („outbox not empty after delivery: 2“): Lea bekam jede Nachricht genau einmal, aber Aktionen blieben bis zum nächsten Poll liegen – in einem Hintergrund-Tab (pollt nicht) dauerhaft. Zwei Ursachen im ersten Merge: (1) sendet der andere Tab eine nur übernommene, nie von ihm gespeicherte Aktion, galt sie hier als „verdrängt“ und wurde neu eingereiht; (2) ein veralteter Stand mit einer hier schon gesendeten Aktion brachte sie zurück. Lokal reproduziert (2 von 2 rot), mit `outboxSent` behoben, danach 3 von 3 Live-Läufen grün. Der Test wartet bis 3 s auf das Leeren (unter dem 8-s-Poll, ein Wiedereinreihen fiele also weiter auf).
- Grenze: Nur die Outbox wird zusammengeführt. Plan und andere Felder folgen weiterhin dem zuletzt gespeicherten Stand („letzter Schreiber gewinnt“); das gleiche Millisekunden-Rennen kann dort theoretisch eine Plan-Änderung überschreiben (bisher nie beobachtet; der Smoke-Test „two open tabs never overwrite each other’s plan“ deckt die normale Abfolge ab).
- Dateien: `src/outboxMerge.ts` (neu), `src/store.tsx` (`queuedHere`, `storage`-Handler, `enqueue`, `enqueuePrivacy`, `flush`), `tests/outboxMerge.test.mts` (9 Prüfungen, in `test:import`), `tests/live.mjs`, `docs/DEVICE_STORAGE.md`, `package.json`. Kein Worker-Code, keine Migration, keine neuen UI-Texte.
- Prüfungen (lokal, Linux, Chromium): `npm run typecheck`, `npm run test:import` (alle, inkl. 9 neuer Merge-Prüfungen), `npm run build` ohne Fehler · `test:e2e` alle bestanden · `test:a11y` ohne schwerwiegende Befunde · `test:live` nach der Korrektur 3 × hintereinander alle bestanden (neuer Schritt 5,4–5,7 s). Gegenprobe am alten `src/store.tsx`: neuer Live-Teil scheitert. Worker-Tests nicht gelaufen (kein Worker-Code geändert). Firefox/WebKit nur in CI.

## Welle 8m · Updates führen zum Ort auf der Karte (09.11.2026, Branch `ccr-c4b0523e-duj9va`)
- Vorab: Session-Branch stand wieder auf `b8ccffe`; gemäß `CLAUDE.md` auf `origin/main` (`e9c4d6f`) gesetzt. Offene PRs: nur Alt-PR #26.
- Backlog 5(j) umgesetzt. Problem: Eine offizielle Meldung ohne Act, aber mit Ort (in der Konsole frei getippt, z. B. „Lagoon“), führte in „Updates“ nirgends hin; Home öffnete nur Meldungen mit Punkt-ID (`poi`), die Konsolen-Meldungen nie haben.
- Jetzt (`src/updatePoi.ts`, rein): Der Ort wird einem Kartenpunkt zugeordnet – zuerst über `poi`, sonst über den Namen (Groß-/Kleinschreibung und Leerzeichen egal; „Bühne X“, „Stage X“, „X Stage“, „X-Bühne“ meinen die Bühne X). Nur bei **genau einem** Treffer; mehrdeutige oder unbekannte Orte bekommen keinen geratenen Link. In „Updates“ zeigt eine solche Meldung **„Auf der Karte zeigen“** (Screenreader: „Auf der Karte zeigen: Lagoon“), wechselt zur Karte, zentriert und öffnet den Ort. Gilt für alle Quellen mit auflösbarem Ort; Meldungen mit Act behalten „Zum Auftritt“. Home nutzt dieselbe Auflösung.
- **Dabei gefundener Fehler:** Im Live-Betrieb legte der Karten-Deep-Link das Ort-Sheet zweimal auf den Sheet-Stapel – das erste Escape/Zurück schien nichts zu tun (Live-Test reproduziert: nach Escape weiterhin „Lagoon“, nach dem zweiten leer). Betraf auch den vorhandenen Knopf „Auf der Karte zeigen“ im Ort-Sheet. Behoben in `openSheet` (`src/store.tsx`): Ein Sheet, das schon oben liegt, wird nicht noch einmal gestapelt (deckt auch Doppeltipps ab). Warum der Effekt in der Karte live doppelt feuert, ist nicht weiter untersucht – die Absicherung wirkt unabhängig davon.
- Dateien: `src/updatePoi.ts` (neu), `src/sheets.tsx` (`UpdateItem` mit `onMap`, `Updates`), `src/screens/Home.tsx`, `src/store.tsx` (`openSheet`), `src/i18n/en-sheets.ts`, `tests/updatePoi.test.mts` (6 Prüfungen, in `test:import`), `tests/live.mjs` (CLI-Meldungs-Schritt: kein „Zum Auftritt“, „Auf der Karte zeigen: Lagoon“ → Ort-Sheet „Lagoon“ → ein Escape schließt), `package.json`. Kein Worker-Code, keine Migration.
- Prüfungen (lokal, Linux, Chromium): `npm run typecheck`, `npm run test:import` (alle, inkl. 6 neuer Prüfungen und i18n-Wächter), `npm run build` ohne Fehler · `test:e2e` 18 bestanden · `test:a11y` ohne schwerwiegende Befunde · `test:live` 29 bestanden. **Gegenprobe:** mit dem alten `openSheet` scheitert der neue Live-Teil (Sheet nach einem Escape noch offen). Worker-Tests nicht gelaufen (kein Worker-Code geändert). Firefox/WebKit nur in CI.

## Welle 8n · Konsole erkennt den Ort einer Meldung (10.11.2026, Branch `ccr-c4b0523e-ls6063`)
- Vorab: Session-Branch stand wieder auf `b8ccffe`; gemäß `CLAUDE.md` auf `origin/main` (`bb58a0c`) gesetzt. Offene PRs: nur Alt-PR #26.
- Backlog 5(l) umgesetzt. Problem: Ob eine Meldung in der App zur Karte führt (Welle 8m), hing davon ab, dass der frei getippte Ort exakt einen Kartenpunkt trifft – die Konsole verriet das nicht.
- Jetzt: Das Feld „Ort“ schlägt die Kartenpunkte des gewählten Festivals vor (Datalist, Namen ohne Dubletten) und sagt live (`aria-live`, per `aria-describedby` am Feld): „Wird auf der Karte verlinkt: …“, „N Kartenpunkte heißen so – … keinen Kartenlink“ oder „Kein Kartenpunkt mit diesem Namen – …“. Bei eindeutigem Treffer wird zusätzlich die Punkt-ID (`poi`) gespeichert (Worker kannte das Feld schon), damit der Link auch bei späterer Schreibweise des Orts stabil bleibt; die App bevorzugt `poi` und fällt sonst auf den Namen zurück.
- `src/updatePoi.ts`: neue Funktion `matchPlace` (Treffer / mehrdeutig / keiner); `poiForUpdate` nutzt sie – Verhalten unverändert (bestehende 6 Prüfungen grün).
- Dateien: `src/updatePoi.ts`, `src/admin/Admin.tsx` (`Announcements`), `src/api.ts` (`announce` mit `poi`), `tests/updatePoi.test.mts` (+1 Prüfung), `tests/live.mjs` (Konsolen-Schritt: „Parkplatz“ → kein Kartenpunkt, Vorschlagsliste enthält „Shuttle-Terminal“, „shuttle-terminal “ → verlinkt, öffentliche API liefert die `poi` des Terminals). Kein Worker-Code, keine Migration; Konsole bleibt deutsch (vom i18n-Wächter ausgenommen).
- Prüfungen (lokal, Linux, Chromium): `npm run typecheck`, `npm run test:import` (alle, 7 Ort-Prüfungen), `npm run build` ohne Fehler · `test:e2e` alle bestanden · `test:a11y` ohne schwerwiegende Befunde · `test:live` alle bestanden (Konsolen-Schritt 9,6 s). Keine Gegenprobe am alten Stand gefahren (der neue Live-Teil setzt UI voraus, die es vorher nicht gab). Worker-Tests nicht gelaufen (kein Worker-Code geändert). Firefox/WebKit nur in CI.

## Welle 8o · Konsole zeigt, welche Meldungen zur Karte führen (12.11.2026, Branch `ccr-c4b0523e-l24oy2`)
- Vorab: Session-Branch stand wieder auf `b8ccffe`; gemäß `CLAUDE.md` auf `origin/main` gesetzt. PR #51 (Welle 8n) war grün, konfliktfrei und auf aktuellem `main` – gemäß Absprache gemergt (`7253229`). Offene PRs danach: nur Alt-PR #26. **Hinweis:** Der Durchlauf vom 11.11. (`ccr-c4b0523e-rihs9d`) hat P6 trotz `CLAUDE.md` ein weiteres Mal auf `b8ccffe` gebaut – ohne PR, verworfen (P6 ist seit `a210f77` in `main`); Branch kann gelöscht werden.
- Backlog 5(m) umgesetzt: In der Konsole zeigt die Liste „Aktiv“ bei jeder Meldung mit Ort, ob die App sie mit der Karte verknüpft – „Karte: Shuttle-Terminal“ oder „Ort „Parkplatz“ – kein Kartenlink“. Dieselbe Auflösung wie in der App (`poiForUpdate`: zuerst `poi`, sonst eindeutiger Name), daher auch für ältere Meldungen ohne `poi` richtig.
- Ebenfalls aus 5(m): Der Worker lehnt bei `POST` und `PATCH /api/admin/announcements` eine `poi` ab, die nicht zu diesem Festival gehört (400 „Kartenpunkt gehört nicht zu diesem Festival“), analog zu `actId`.
- Dateien: `src/admin/Admin.tsx` (`MapLinkNote`), `worker/src/index.ts` (`poiExists`), `worker/test/api.test.mjs` (unbekannte/fremde `poi` → 400, eigene → 201, `PATCH` behält bzw. prüft `poi`), `tests/live.mjs` (Konsolen-Schritt: „Karte: Shuttle-Terminal“ in der Liste). Keine Migration, keine neuen App-Texte (Konsole ist deutsch).
- **Durch den Live-Test gefundener Fehler in der eigenen Änderung:** Bühnen-Pins stehen nicht in der Tabelle `pois`, sondern werden im Festivaldokument aus `stages` als `stage-<id>` erzeugt. Die erste Fassung von `poiExists` lehnte deshalb jede Meldung zu einer Bühne ab (vorbereitete Meldung zur Verschiebung von Ruby Kade → 400). Jetzt prüft `poiExists` beide Quellen; API-Test um `stage-lagoon` (gültig) und `stage-gibts-nicht` (400) ergänzt.
- Prüfungen (lokal, Linux, Chromium): `npm run typecheck`, Worker-Typecheck, `npm run test:import` (alle), `npm run build` ohne Fehler · `test:e2e` 18 bestanden · `test:a11y` ohne schwerwiegende Befunde · Worker `npm test` 44 bestanden (inkl. Migrationstest) · `test:live` 29 bestanden (nach der Korrektur; erster Lauf scheiterte wie oben beschrieben). Firefox/WebKit nur in CI.

## Welle 8p · Aktive Meldungen in der Konsole bearbeiten (14.11.2026, Branch `ccr-c4b0523e-t3zbje`)
- Vorab: Session-Branch stand wieder auf `b8ccffe`; gemäß `CLAUDE.md` auf `origin/main` (`a08bef9`) gesetzt. Offene PRs: nur Alt-PR #26.
- Backlog 5(n) umgesetzt. Problem: Die Liste „Aktiv“ konnte nur entfernen. Tippfehler, Verlängerung oder Hochstufung Info → Warnung hieß Löschen und neu anlegen – Alter, Kartenpunkt und die Verknüpfung zur Timetable-Änderung (`actId`) gingen verloren.
- Jetzt: Stift-Knopf je Meldung („„…“ bearbeiten“) füllt das Formular („Meldung bearbeiten“, Gültigkeit = verbleibende Minuten), Hinweis „Alter und Verknüpfungen bleiben erhalten. Eine geänderte Gültigkeit zählt ab dem Speichern.“, Knöpfe „Abbrechen“ / „Änderungen speichern“ (gesperrt, solange nichts geändert ist). Gesendet wird nur, was sich geändert hat (`announcementPatch`): eine unveränderte Gültigkeit behält ihren Ablauf statt neu zu starten, ein unveränderter Ort seine `poi`; geleerte Felder gehen als `null`. Was vorher im Formular stand (neue Meldung, vorbereiteter Entwurf), kommt nach Speichern/Abbrechen zurück. Wurde die Meldung inzwischen entfernt (404), sagt die Konsole das und verlässt den Bearbeiten-Modus. Wird die gerade bearbeitete Meldung entfernt, endet der Modus ebenfalls.
- **Dabei gefundener Worker-Fehler:** `PATCH` mit `titleEn: null` ließ den englischen Text (`body_en`) in der Datenbank stehen; beim erneuten Hinzufügen eines englischen Titels tauchte der alte Text wieder auf. Jetzt wie bei `POST`: ohne englischen Titel kein englischer Text. Gegenprobe: neuer API-Test scheitert am alten Stand („old English text came back“).
- Dateien: `src/admin/announcementDraft.ts` (`announcementForm`, `announcementPatch`, rein), `src/admin/Admin.tsx` (`Announcements`), `src/api.ts` (`adminApi.updateAnnouncement`), `worker/src/index.ts` (PATCH `body_en`), `worker/test/api.test.mjs`, `tests/announcementDraft.test.mts` (+3 Prüfungen), `tests/live.mjs` (Konsolen-Schritt: vorausgefüllt, Speichern ohne Änderung gesperrt, Abbrechen stellt leeres Formular her, Titel + Stufe „Warnung“ ändern → keine Dublette, Kartenlink bleibt, Lea sieht die Warnung auf Home). Keine Migration, keine neuen App-Texte (Konsole ist deutsch).
- CI-Lauf 1 von PR #53: `live` rot im unberührten Schritt „a hanging request times out …“ (F17): Lea las ihre Chat-Blasen direkt nach dem Neuladen, als noch die Offline-Kopie ohne die neuen Nachrichten angezeigt wurde (Ausgabe: nur ältere Nachrichten; Ben hatte beide schon zugestellt). Ursache ist ein Rennen im Test, kein App-Fehler. Der Test wartet jetzt bis zu 15 s auf „Und danach“, bevor er die Reihenfolge prüft; lokal erneut alle Live-Schritte grün.
- CI-Lauf 2: `live` rot im Konsolen-Schritt (`→ 18:45` fehlte). **Echter Konsolen-Fehler, nicht von 8p verursacht:** Nach einem Tab-Wechsel lädt „Live-Änderungen“ die veröffentlichten Änderungen neu. Wählt man einen Act und verschiebt ihn („+30 Min.“), bevor das Laden fertig ist, wird das Formular mit dem geladenen Stand neu aufgebaut und die Eingabe verworfen; veröffentlicht wird der alte Stand. Jetzt zeigt die Konsole bis dahin „Lade Änderungen …“; schlägt das Laden fehl, öffnet sich das Formular wie bisher ab dem Line-up. Der Live-Test verzögert die Antwort jetzt gezielt um 1,5 s. **Gegenprobe:** Am alten `Admin.tsx` scheitert er genau wie in der CI, mit der Korrektur ist er grün.
- Prüfungen (lokal, Linux, Chromium): `npm run typecheck`, Worker-Typecheck, `npm run test:import` (alle), `npm run build` ohne Fehler · Worker `npm test` 43 API-Tests + Migrationstest bestanden · `test:e2e` alle bestanden · `test:a11y` ohne schwerwiegende Befunde · `test:live` alle bestanden (Konsolen-Schritt 9,9 s). Firefox/WebKit nur in CI.

## Historischer Web-Backlog · Stand 14.11.2026

Für neue Arbeitspakete gilt der jüngste datierte Übergabeeintrag und der Winterplan, insbesondere A2b. Die folgenden Web-Vorschläge sind kein Auftrag, die native Release-Priorität zu überspringen.
1. CI der nächsten PRs beobachten: Ist `browsers (firefox)` am Erinnerungs-Schritt weiterhin gelegentlich rot (trotz Welle 8g), Ereignisprotokoll im Log mit Glocken-Position vergleichen. Schrittzeiten prüfen; hängt ein Schritt wiederholt, dort ansetzen (Welle 8b bleibt beobachtend offen).
2. Produktentscheidung offen (Stand jetzt geprüft): Erinnerungen, „Warst du da?“ und Konfliktentscheidungen liegen **nur lokal** (Worker und API-Client kennen sie nicht). Bei „Profil wiederherstellen“ auf einem neuen Gerät gehen sie verloren. Mitnehmen (Komfort) oder lokal lassen (Datensparsamkeit)? Bis zur Entscheidung nicht umsetzen.
3. Offen ohne Zugang: Staging-Lasttest/Monitoring (F17, braucht Deployment), finale Rechtstexte und § 25-TDDDG-Entscheidungen (Betreiber, siehe `docs/DEVICE_STORAGE.md`).
4. Alt-PR #26 (D08, durch #33 erledigt) kann geschlossen werden – Entscheidung des Repo-Inhabers.
5. Backlog (Nutzen/Aufwand): (a) Speicherübersicht – erledigt in Welle 8d. (b) Plan folgt Re-Import – erledigt in Welle 8e. (c) Warnung vor betroffenen Plänen beim Import „Ersetzen“ – erledigt in Welle 8f. (e) Plan-Zahlen bei Einzeländerungen – erledigt in Welle 8g. (f) Meldung aus Absage/Verschiebung vorbereiten – erledigt in Welle 8h. (g) Verknüpfte Meldung beim Zurücksetzen entfernen – erledigt in Welle 8i. (h) Offizielle Meldung im Act-Sheet – erledigt in Welle 8j. (i) „Zum Auftritt“ in Updates – erledigt in Welle 8k. (d) Outbox bei zwei Tabs – erledigt in Welle 8l (inkl. Fehlerbehebung). (j) Ort-Meldungen → Karte – erledigt in Welle 8m. (l) Ortsvorschläge und Erkennung in der Konsole – erledigt in Welle 8n. (m) Kartenlink in der Liste „Aktiv“ + Worker prüft `poi` – erledigt in Welle 8o. **Nächste Umsetzung: (n)** – siehe unten. Ebenfalls zu prüfen: Sollen Pläne von Gästen ohne Sitzung überhaupt anonym gezählt werden? Das wäre eine Produktentscheidung (Datensparsamkeit) – nicht eigenmächtig umsetzen. (j) Danach prüfen: Meldungen ohne `actId`, aber mit Bühnen-Ort (`place`) führen in Updates noch nirgends hin – „Auf der Karte zeigen“ analog zu Home (`poi`). Aufwand klein: `UpdateItem` in `src/sheets.tsx`, Ort über `place` → POI auflösen wie auf Home (`src/screens/Home.tsx`), `focusPoi` + Tab „Map“; Live-Prüfung im Konsolen-Schritt. (l) Danach: Die Konsole könnte beim Feld „Ort“ die Kartenpunkte des Festivals vorschlagen (Datalist) und anzeigen, ob der Ort erkannt wird („wird auf der Karte verlinkt“ / „kein Kartenpunkt“) – dann verlinken Meldungen verlässlich. Aufwand klein: `AnnouncementForm` in `src/admin/Admin.tsx`, Punkte aus dem geladenen Festival, `poiForUpdate` wiederverwenden; Live-Prüfung im Konsolen-Schritt. Optional `poi` mitspeichern (Worker kennt das Feld bereits). (m) Konsole, Liste „Aktiv“: bei Meldungen mit Ort anzeigen, ob sie verlinkt sind („Karte: Shuttle-Terminal“) – älteren Meldungen ohne `poi` sieht man das sonst nicht an. Aufwand klein: `Announcements` in `src/admin/Admin.tsx`, `poiForUpdate` mit `POIS`; Live-Prüfung im Konsolen-Schritt. Ebenfalls klein: Der Worker prüft `poi` bei `POST /api/admin/announcements` nicht gegen die Punkte des Festivals (die App ignoriert fremde IDs, harmlos) – bei Gelegenheit wie `actId` mit 400 ablehnen, API-Test ergänzen. (n) Aktive Meldung in der Konsole bearbeiten – erledigt in Welle 8p. **Nächste Umsetzung: (o)** Bald ablaufende Meldungen in der Liste „Aktiv“ hervorheben („läuft in 5 Min. ab“) und mit einem Knopf „+30 Min.“ verlängern (`updateAnnouncement` mit `validMin = Rest + 30`); Aufwand klein, Live-Prüfung im Konsolen-Schritt. Frühere Beschreibung von (n): Heute kann die Liste „Aktiv“ nur entfernen; ein Tippfehler, eine Verlängerung („noch 30 Min.“) oder eine Hochstufung Info → Warnung erfordert Löschen und Neu-Anlegen – dabei gehen Alter und die Verknüpfung zur Timetable-Änderung (`actId`) verloren. Der Worker kann das bereits (`PATCH /api/admin/announcements/:id`, prüft seit 8o auch `poi`). Aufwand klein bis mittel: `adminApi.updateAnnouncement` in `src/api.ts`, Knopf „Bearbeiten“ je Eintrag in `Announcements` (`src/admin/Admin.tsx`), das vorhandene Formular mit den Werten füllen (Gültigkeit = verbleibende Minuten), „Änderungen speichern“/„Abbrechen“; Live-Prüfung im Konsolen-Schritt (Stufe ändern → Lea sieht Warnung auf Home). Nutzen: hoch im Festivalbetrieb, keine Abhängigkeit. (k) Danach abwägen: Plan-Änderungen beim Tab-Abgleich ebenso zusammenführen wie die Outbox (siehe Grenze in Welle 8l) – Nutzen klein, nur wenn einfach testbar.
6. Unbenutzte Alt-Branches mit bereits erledigter Arbeit (`ccr-c4b0523e-4xuz1d`, `…-9s9p1x`, `…-3z5mzs`, `…-ob2a6c`, `…-b2l3ty`, `…-arx1xq`, `…-rihs9d` – alles Doppelbauten von P6) können gelöscht werden. `ccr-c4b0523e-s9bhkw` enthält eine fertige Umsetzung für Punkt 2 (Erinnerungen/„Warst du da?“ bei Wiederherstellung, Stand 22.10., vor 8b/8c) – nach einer Entscheidung „mitnehmen“ als Vorlage nutzen, nicht blind mergen.

## Übernahme und Cloudflare-Staging (30.10.2026, Codex)

- Ausgangspunkt: frischer Checkout von `origin/main` auf `11c9450`, identisch mit dem übergebenen ZIP. Branch `codex/staging-preview`. PR #42 enthält bereits Claudes Importwarnung und bleibt zur separaten Prüfung erhalten. Keine alten Branches, Stashes oder PRs gelöscht; GitHub-Standardbranch weiterhin `claude/realm-festival-app`.
- Eine eigene Umgebung `realm-staging` verwendet Workers Static Assets und dieselbe Origin für Web-App und API, mit eigener D1-Datenbank (EU-Jurisdiktion). Bestehende LIR-Deployments bleiben unberührt. Produktions-Konfiguration und persönliche Admin-Einrichtung sind nicht Teil dieser Bereitstellung.
- `build:staging` erstellt eine Statusseite unter `/development` und `/build-info.json` mit Commit, Build-Zeit und Kennzeichnung eines veränderten Arbeitsverzeichnisses. `check:staging` prüft HTTP-/API-Routing, ein Build-Asset, Festivaldaten und optional den exakten sauberen Quellcommit ausschließlich lesend.
- Der vorbereitete GitHub-Workflow aktualisiert Staging optional nach erfolgreicher Push-CI auf `main`; überholte CI-Ergebnisse werden vor Migration/Deploy übersprungen. Aktivierung erfordert den separaten Cloudflare-CI-Token, die dokumentierte Repository-Variable und die Umstellung des Standardbranches. Bisher keine automatische Veröffentlichung aus GitHub aktiviert.
- Konkreter Review-Fund behoben: Eine zweite HTML-Seite konnte als Offline-App-Shell gespeichert werden. Der Service Worker behandelt jetzt nur Navigationen auf `/` als App-Shell (Screens verwenden Query/Hash). Regressionstest scheiterte am alten Stand; jetzt 18 Service-Worker-Prüfungen grün, einschließlich `/development` und `/development.html`.
- Wrangler innerhalb des vorhandenen Versionsbereichs auf 4.156.0 aktualisiert; die bei Installation gefundenen Undici-/Miniflare-Entwicklungsabhängigkeitsbefunde sind damit behoben (`npm audit`: 0 Befunde). Kein pauschales `audit fix`.
- Lokal auf macOS/Node 26.5.0 tatsächlich bestanden: Web-/Worker-Typprüfung, alle Unit-/Strukturprüfungen, Demo- und Staging-Build, 18 Browser-Smoke-Szenarien und A11y mit Chrome, 42 API-Tests, Altdaten-Migrationstest mit allen 20 Migrationen, vollständiger Live-Test mit 28 Szenarien. Kombinierter lokaler Staging-HTTP-Check und Wrangler-Deploy-Dry-Run ebenfalls bestanden. Firefox/WebKit und Node 22 müssen die CI bestätigen; kein Cloudflare-Lasttest.
- Delegation: Luna `researcher` für Cloudflare-Architektur, zwei Luna `worker` für Staging-Check und Statusseite; Astra `reviewer` für unabhängige Prüfung. Root hat Konfiguration, Integration, Tests und Veröffentlichung übernommen.
- Nächste Schritte nach der ersten Veröffentlichung: Cloudflare-Ergebnis und Quellcommit gegenprüfen; Admin-Einladung einrichten; GitHub-CI-Token/Standardbranch für automatische Vorschauen; PR #42 separat prüfen; Lasttest/Monitoring sowie Betreiber- und Produktentscheidungen bleiben offen.


## Winterplanung und Betriebszugänge (30.10.2026, Codex)

- PR #43 nach vollständig grüner PR-CI zusammengeführt (`062d8eb`); auch die main-Push-CI ist grün. GitHub-Standardbranch auf `main` umgestellt. PR #42 und alte Branches unverändert.
- Persönliches Plattform-Admin-Konto eingerichtet; Hannes hat Passwort und TOTP selbst eingerichtet. Abschluss über reine Statusabfrage bestätigt. Temporärer Bootstrap-Schlüssel entfernt; die verwendete Einladung ist verbraucht.
- Nach ausdrücklicher Freigabe separaten Cloudflare-CI-Token angelegt und ausschließlich in GitHub-Environment `staging` hinterlegt, Deploymentbranch `main`. Repository-Variable `REALM_STAGING_DEPLOY_ENABLED=true`. Tokenablauf 28.01.2027. Berechtigungen und Betriebsdetails: `docs/STAGING.md`.
- Manueller GitHub-Staginglauf 41051288845 erfolgreich, inklusive Migration/Deploy/Commit-Nachweis; öffentliche Build-/Health-Abfrage bestätigt `062d8eb`, `dirty=false`, API gesund. Erster neu ausgelöster automatischer Folgelauf noch nicht beobachtet. Keine neue native oder Produktionsbereitstellung.
- `docs/WINTER_RELEASE_PLAN.md` ist der lokale abhakbare Plan für öffentliche iOS-/Android-Apps und Web bis Let It Roll Winter am 22.–23.01.2027. Bestätigte Vorgaben: unabhängige Community-App, persönliche Entwicklerkonten noch anzulegen, beide öffentlichen Stores als Ziel. Bestehende LIR-V1 und separates Capacitor-V2-Projekt sowie die beiden relevanten ChatGPT-Chats und anonymisierte Besucherhinweise einbezogen. Keine privaten Chat-Rohdaten, Passwörter oder Tokens in Dokumenten.
- Architekturentscheidung ausdrücklich vor neuer nativer Implementierung: vorhandenes LIR-V2 anhand reproduzierbarer Geräte-Builds gegen Realm abnehmen und eine gemeinsame Basis bestimmen. Authentifizierung/Datenmodelle sind nicht direkt austauschbar. Bestehende V1 und LIR-V2 unverändert.
- Tatsächlich delegiert: Luna Researcher `native_release_plan`, Luna Explorer `realm_gap_plan` und `lir_v1_audit`, Luna Worker `winter_roadmap`; Astra Reviewer `winter_plan_review`. Reviewkorrekturen: abgeschlossene CI-Einrichtung korrekt markieren; Play-App-Einrichtung vor den obligatorischen geschlossenen Test legen. Dokumentationsänderungen mit `git diff --check` und lokalen Linkprüfungen kontrolliert; keine App-Codeänderung, deshalb keine zusätzliche lokale Volltestsuite.
- Lokales Git-Fetch wurde durch eine ungültige zusätzliche Ref-Datei `staging-preview 2` blockiert. Datei unverändert nach `.git/invalid-ref-backups/` verschoben; echte Branch-Refs erhalten. Danach Fetch erfolgreich, Dokumentationsbranch `codex/winter-release-plan` von aktuellem `origin/main` angelegt. Ursache der zusätzlichen Datei unbestätigt.
- Nächster konkreter Arbeitsschritt: Entwicklerkonten/Tester organisieren und das begrenzte Architektur-/Geräte-Build-Gate A2 durchführen. Dokumente dieses Schritts noch nicht committed oder veröffentlicht.

## Persönliche Dokumentation und Chat-Übergabe (30.10.2026, Codex)

- Auf Nutzerwunsch lokale Mappe `../DOKU/` mit Einstieg, wiederverwendbarem Startprompt, verständlicher Cloudflare-Erklärung, Kostenübersicht, rechtlichen Betreiberaufgaben und persönlicher Aufgabenliste erstellt. Sie liegt außerhalb dieses öffentlichen Repositories; die übergeordnete `.gitignore` schließt sie aus. Keine privaten Abrechnungsdetails in diese Fortschrittsdatei übernommen.
- Bestehende Cloudflare-Abonnements, angezeigte Nutzung, Rechnungsstatus und Kostenwarnung ausschließlich gelesen; Ergebnis mit Prüfdatum in der persönlichen Kostenübersicht dokumentiert. Öffentliche Anbieterpreise und Store-/Datenschutzanforderungen anhand offizieller Quellen geprüft. Keine Tarifänderung, kein Kauf und keine neue Zugriffsvergabe.
- `AGENTS.md` verlangt künftig verständliche Pflege der vorhandenen persönlichen Doku bei relevanten Änderungen sowie datierte Übergaben mit Tests, Grenzen und nächstem Schritt. Der Startprompt liest den aktuellen Git-/Plan-/PR-Stand neu und unterscheidet lokale Arbeit, main, Staging, native Geräteprüfung und tatsächliche Store-Freigabe. Eine später abgeschlossene Architekturentscheidung wird nicht durch den Prompt wieder geöffnet.
- Tatsächlich gelaufen: Luna Researcher `costs_research` und `legal_research`, Luna Worker `handover_docs`; Astra Reviewer `owner_docs_review`. Reviewkorrektur: Budgetwarnung betrifft nutzungsabhängige Kontokosten, nicht die gesamte Rechnung einschließlich Grundgebühren.
- Prüfung: lokale Dokumentlinks, Markdown-Codeblöcke, Leerzeichen, Git-Ausschluss der persönlichen Mappe und `git diff --check` kontrolliert. Nur Dokumentation/Arbeitsanleitung und lokaler Git-Ausschluss geändert; keine App-Tests oder neue native Builds erforderlich bzw. ausgeführt.
- Übergabe: weiterhin lokaler Branch `codex/winter-release-plan`; bestehende uncommittete Winterplan-/Staging-Dokumentation erhalten. Diese Dokumente und die neuen Anleitungen sind lokal, nicht committed, gepusht oder deployed. Die persönliche Mappe ist bewusst nicht Teil der öffentlichen Versionsverwaltung und benötigt eine private Sicherung.
- Nächster Entwicklungsschritt bleibt A2 (reproduzierbare Geräte-Builds und Wahl einer führenden Basis), parallel A1 (Entwicklerkonten/Tester). Vor kostenrelevanten Tests Betreiberbudget und aktuelle Tarifbedingungen klären. Kein neuer Architekturwechsel oder Funktionsumfang durch diese Doku beschlossen.

## A2 · Frischer V2-Build und native Vorprüfung (30.10.2026, Codex)

- Nächsten offenen Entwicklungsschritt A2 begonnen; `DOKU/STARTPROMPT.md`, aktuelle Projektanleitung, Winterplan, jüngste Übergaben und persönliche Doku gelesen. Nach erfolgreichem Fetch steht `origin/main` weiterhin auf `062d8eb`. Offene PRs #26 und #42 geprüft, unverändert gelassen. Branch `codex/a2-build-preflight` angelegt; sämtliche vorherigen uncommitteten Dokumentänderungen erhalten.
- Separaten V2-Kandidaten auf Commit `7380ba9389c46a77d7f77b8e0a21810da46da341` geprüft. 242 versionierte Dateien gegen den unveränderten Git-Index verifiziert und in eine temporäre Prüfkopie übernommen; keine lokalen Geheimnisse, Abhängigkeiten oder Datenbanken kopiert. Ein hängender `git archive`-Versuch wurde abgebrochen, Ursache ungeklärt. Original-V2 und seine zwei vorhandenen unversionierten Dokumentkopien unverändert.
- Frische V2-Installation mit Projekt-pnpm 11.19.0 und `--frozen-lockfile` in neuem Paketstore bestanden, Lockfile unverändert. Passkey-Patch-Prüfung (6/6), sechs Typprüfungen, 109 Tests (31 Domain, 16 Admin, 19 Web, 43 API), Web-/Admin-Build und lokaler Worker-Dry-Run grün. `@lir/mobile sync` erfolgreich; jeweils 24 Web-Dateien bytegleich in Android/iOS übernommen. Das Mobile-Paket besitzt kein natives Build-/Testskript; `pnpm build` erzeugt keine installierbare Handy-App. Web-Karten-Chunkwarnung bleibt als ungeprüftes Geräte-Performance-Thema bestehen.
- Native Versuche tatsächlich ausgeführt: Android `assembleDebug` stoppt vor Kompilierung wegen fehlender Java-Laufzeit; iOS-Simulator-Build stoppt, weil nur Command Line Tools statt Xcode aktiv sind. Android-SDK/`adb`/`sdkmanager` nicht auffindbar. Projekt verlangt Java 21 und SDK 36; Xcode-Anforderung anhand offizieller Capacitor-8-Doku geprüft. Hannes bestätigt nur ein vorhandenes iPhone; Modell/OS und Android-Testgerät offen. Kein Signing, kein installierbares natives Artefakt und keine Geräteabnahme.
- Realm-Referenz aktuell geprüft: Web-/Worker-Typecheck, alle 17 Dateien der Unit-/Struktursuite und Web-Build bestanden; 42 API-Tests sowie Altdatenprüfung über 4 alte + 16 neue Migrationen bestanden. API-Prüfung nach Sandbox-Portfehler mit erlaubtem lokalen Loopback wiederholt; nur temporäre Testkopien/D1-Pfade genutzt, vorhandene Testdaten erhalten. Keine Browser-E2E, Live-Staging-, Push-, Hintergrundortungs-, Last- oder Store-Prüfung in diesem Durchlauf.
- Ergebnis und Anleitung in `docs/NATIVE_BUILD_GATE.md`: Quell-/Lockfilebindung, echte Befehle und Ergebnisse, API-/Identitäts-/Offline-Lücken, Werkzeugvoraussetzungen und noch auszufüllende Geräteabnahme. Winterplan um belegten A2-Zwischenstand ergänzt; **A2 bleibt offen, keine führende Basis gewählt**. Persönliche Erklärung in `../DOKU/NATIVE_TESTS.md`, Einstieg und Aufgabenliste aktualisiert; keine Kostenfreigabe, neuen Konten oder rechtlichen Betreiberentscheidungen.
- Tatsächlich delegiert: Luna Explorer `a2_candidate_audit` für V2-Bestand, Luna Tester `a2_realm_checks` für Realm-Prüfungen, Luna Researcher `a2_toolchain_requirements` für offizielle Werkzeugvoraussetzungen und Astra Reviewer `a2_review` für unabhängige Schlussprüfung. Review ohne handlungsrelevante Befunde; keine erneute Testausführung durch den Reviewer. Root führte den frischen V2-Durchlauf und die Integration der Dokumentation aus.
- Abschlusskontrolle: Der direkte Aufruf des Projekt-pnpm ließ rekursive Unterbefehle zunächst das globale pnpm 11.25.0 finden. Nach explizitem Voranstellen des temporären pnpm-Binärordners liefern auch Unterbefehle 11.19.0; Typprüfungen, 109 Tests, Build und Sync damit erfolgreich wiederholt. Anleitung um diese Versionskontrolle ergänzt. Sechs Dokumente auf lokale Links (27 Ziele), Codeblöcke und Leerzeichen geprüft; `git diff --check` bestanden, Git-Ausschluss der persönlichen Doku bestätigt. Original-V2 weiterhin ohne Änderungen an versionierten Dateien.
- Übergabe: nur Dokumentationsänderungen, lokal auf `codex/a2-build-preflight`; nicht committed, gepusht, gemergt oder deployed. Web-Staging unverändert, kein nativer Geräte-Build und keine Store-Freigabe. Persönliche Doku bleibt außerhalb des öffentlichen Repositorys.
- **Nächster konkreter Schritt:** Hannes richtet Xcode ein und stellt iPhone-Modell/OS sowie Gerät bereit; Entwicklung baut und prüft den V2-Kandidaten auf diesem iPhone. Parallel Android-Werkzeuge (Java 21/SDK 36) und ein echtes Android-Testgerät organisieren. Danach API, Offline-Neustart, Outbox ohne Doppelsendung und Signing auf beiden Geräten protokollieren und erst damit A2 entscheiden. A1/Store-Konten bleiben unabhängig offen.

## Releaseumfang auf iPhone und Website geändert (30.10.2026, Codex)

- Ausdrückliche neue Nutzerentscheidung: Realm als native iPhone-App veröffentlichen; Android und weitere Geräte nutzen die responsive Website. Diese Entscheidung ersetzt die frühere Vorgabe zweier nativer Store-Apps. Google-Play-Konto, Android-Build-/Signing-/Store-Gates und Googles geschlossene Testpflicht aus dem aktiven Winterplan entfernt. Vorhandenen Android-Code und historische Testergebnisse erhalten; keine Codebestände zusammengeführt oder gelöscht.
- A2 bleibt offen: reproduzierbarer echter iPhone-Build mit API, Offline-Outbox, Signing und geprüfter Web-Kompatibilität erforderlich. V2 bleibt Kandidat, Realm Referenz. Hintergrundortung/APNs/native Erinnerungen für iPhone und Browserfunktionen getrennt abnehmen; keine Funktionsgleichheit aller Zugänge behauptet. Zieltermin 22.01.2027 und Apple-/Betreiberfreigaben bleiben bestehen.
- Erstes Testgerät laut Hannes: iPhone 17 Pro Max mit iOS 27. Modell/OS sind Nutzerangaben, noch kein Gerätebefund; genaue Unterversion/Build, Verbindung und Signing offen. USB-Abfrage meldete kein angeschlossenes iPhone. Xcode weiterhin nicht installiert, aktive Umgebung nur Command Line Tools. Für iOS 27 aktuelle Xcode-27-/SDK-Kombination anhand offizieller Apple-Unterlagen vorbereitet; Mac App Store zeigte Xcode 27.1.
- Versuch der Xcode-Einrichtung über die Mac-Oberfläche durch verweigerte macOS-Bildschirmaufnahme blockiert. Keine Installation gestartet, keine Sicherheitseinstellung oder Berechtigung geändert; Hannes um Installation und erstes Öffnen aus dem offiziellen App Store gebeten. Kein weiterer nativer Buildversuch ohne diese Voraussetzung. `pnpm --filter @lir/mobile exec capacitor sync ios` mit pnpm 11.19.0 in der bestehenden temporären Prüfkopie erfolgreich; Anleitung auf diesen iOS-spezifischen Ablauf umgestellt. Original-V2 unverändert.
- Aktualisierte Dateien: `README.md`, `docs/WINTER_RELEASE_PLAN.md`, `docs/NATIVE_BUILD_GATE.md`, dieses Protokoll; außerhalb des öffentlichen Repositorys persönliche `README`, `STARTPROMPT`, `MEINE_AUFGABEN`, `NATIVE_TESTS`, `KOSTEN` und `RECHT`. Die persönliche Kostenübersicht führt Google-Registrierung nicht mehr als geplante Ausgabe; bestehende Cloudflare-Kontoaufnahme unverändert. Keine Konten eröffnet, Verträge abgeschlossen oder Dienste bestellt.
- Delegation: Luna Worker `iphone_release_scope` hat Winterplan und Geräteprotokoll angepasst; Root hat die aktuelle Geräteangabe, Werkzeugprüfung und persönliche Dokumentation integriert. Astra Reviewer `iphone_scope_review` fand einen verbliebenen Android-Buildbefehl im aktiven iOS-Anleitungsblock; dieser wurde entfernt, der historische Fehlversuch bleibt dokumentiert.
- Dokumentprüfung: zehn aktualisierte Dateien, 36 lokale Linkziele, Codeblöcke und Leerzeichen kontrolliert; `git diff --check` bestanden. Persönliche Doku weiter durch die übergeordnete `.gitignore` ausgeschlossen. Original-V2 ohne Änderungen an versionierten Dateien. Keine erneuten App-/API-Suiten für reine Planänderungen.
- Übergabe: weiterhin nur lokale Änderungen auf `codex/a2-build-preflight`, vorherige Arbeit erhalten; nach Fetch `origin/main` weiterhin `062d8eb`, offene PRs #26/#42 unverändert. Nicht committed, gepusht, gemergt oder deployed. Web-Staging unverändert; kein nativer Geräte-Build, keine Store-Freigabe. Die App-/API-Suiten wurden für diese Dokumentationsänderung nicht erneut ausgeführt; frühere Ergebnisse bleiben im vorigen Eintrag datiert.
- **Nächster konkreter Schritt:** Xcode installieren und erstmals öffnen, iPhone 17 Pro Max entsperrt verbinden; anschließend tatsächliche Xcode-/iOS-Version, Gerätesichtbarkeit und Test-Signierung prüfen, V2 nativ bauen und Start/API/Offline/Outbox auf dem iPhone abnehmen. Parallel Web-Browsermatrix prüfen; keine Android-Werkzeuginstallation oder Google-Play-Vorbereitung mehr.

## V2-Geräteversuch, Korrekturen und ausdrückliche Pause (30.10.2026, Codex)

- Tatsächliche Umgebung: Xcode 27.2 (27B52), iPhone 17 Pro Max mit iOS 27.2 (24B115), USB gekoppelt. Hannes aktivierte den Entwicklermodus und erlaubte ausdrücklich die Nutzung seines vorhandenen Personal Teams für den lokalen Test einschließlich Provisionierung. Eine bezahlte Store-Mitgliedschaft ist damit nicht belegt. Das Personal Team unterstützt die im Projekt angeforderte APNs-Fähigkeit nicht; der lokale Testbuild verwendet eine separate gültige leere Entitlements-Plist. Die Release-Entitlements bleiben erhalten.
- **Auf dem iPhone installiert:** separater LIR-Companion-V2-Kandidat, App-ID `app.lircompanion.unofficial`, Version 1.0, Build 1, Basis `7380ba9`. Generischer unsignierter iOS-Build sowie signierter Gerätebuild bestanden. Erstes Profil ohne Gerät und anschließend ungültig versiegelte inkrementelle Ausgabe verworfen; vollständiger Neuaufbau mit frischem DerivedData bestand die Signaturprüfung und enthielt das Gerät im Profil. Installation und Start per `devicectl` Exit 0. Dies ist keine native Ausgabe der aktuellen Realm-Oberfläche.
- **Korrigierter Gerätebefund:** Die erste knappe Nutzerantwort wurde zunächst als Staging-/Offline-Erfolg interpretiert. Die anschließende rein lesende Prüfung fand einen Favoriten und drei Outbox-Einträge ausschließlich für `edition-preview-2027`. Hannes präzisierte Home als „LIR VORSCHAU 2027“ und Künstler Aurora Echo, Moss Circuit, Night Orbit. Damit sind Vorschau-Start und lokale Vorschau-Favoriten belegt, keine Staging-Daten, kein verifizierter Offline-Release und keine serverseitige Outbox-Verarbeitung. Die anfängliche Interpretation ist ausdrücklich zurückgenommen.
- Ursache des nativen API-Ausfalls: Capacitor 8.5 ignoriert `registerPluginType` bei aktivierter automatischer Registrierung; SecureSession stand nicht in der generierten Pluginliste. Die Tokenabfrage scheiterte bereits vor jeder HTTP-Anfrage und der Release-Loader fiel auf die Vorschau zurück. Einzeilige Umstellung auf `registerPluginInstance(SecureSessionPlugin())` lokal vorbereitet und unabhängig anhand des Capacitor-Codes geprüft. Noch kein Gerätenachweis für diese Korrektur.
- **Veröffentlicht:** ausschließlich der separat gefundene und ausdrücklich freigegebene CORS-Fix auf `api-v2-staging.lir-timetable.com`, Worker-Version `3955f395-3c5f-47ea-818f-2291c30485ce` (zuvor `ff1ff728-f223-4ddc-828f-0b2c5224836e`). Drei öffentliche Antwortpfade verwenden den Hono-Kontext statt roher Responses. Regression zuerst rot, danach 43 API-Tests/7 Dateien grün; Typprüfung, Staging-Konfigurationsprüfung und Deployment-Dry-Run bestanden. Live-Health und Release 200/304 liefern die erlaubten CORS-/Vary-/nosniff-Header; fremde Origin bleibt 403. Die 178 Test-Acts und der Release-Hash blieben unverändert. Keine Datenbankmigration, kein V2-Web-/Admin-Deploy, keine Änderung an Realm-Staging, V1 oder Produktion, keine Store-Veröffentlichung.
- Weiterer lokaler V2-Fix: schema-validierter Festival-Release in Dexie (45 Tage), Netzwerk zuerst; Cache-Ausfall verändert einen erfolgreichen Netzwerkabruf nicht. Gespeicherte Daten erlauben lokale Planansicht, aber keine destruktive Editionsbereinigung oder Crew-/Konto-Synchronisierung mit unbestätigter Edition. Unabhängiger Review fand zunächst zwei unzureichend gesperrte Crew-/Settings-Pfade; beide durch Nicht-Mounten im Cachemodus geschlossen. Offline-Regressionsprüfung am alten API-Code schlug fehl; final 33 Webtests/6 Dateien und Web-Typprüfung bestanden, anschließend Web-Build und iOS-Sync erfolgreich. Gate-Tests belegen Mount-Verhalten, keine realen laufenden Geräteanfragen.
- **Build 2:** Version 1.0 (Build 2), mit korrigierter Pluginregistrierung und lokalem Release-Cache, war beim Bearbeiten der Pause bereits fertig (`xcodebuild` Exit 0 / `BUILD SUCCEEDED`). Er liegt unter `/private/tmp/realm-a2-snapshot-oo0oye_6/ios-iphone-build2/Build/Products/Debug-iphoneos/App.app`. Nicht installiert, nicht gestartet, keine Geräteabnahme und keine separate abschließende Signaturprüfung. Auf dem iPhone verbleibt Build 1. Keine weitere Testaufforderung an Hannes.
- **Quellstand erhalten:** Realm auf `codex/a2-build-preflight`, Anwendungs-/Worker-Code unverändert; frühere Dokumentänderungen erhalten. Separates V2 auf neuem lokalem Branch `codex/iphone-a2-validation` von `7380ba9`, drei geänderte Dateien (API-Route, API-Test, Swift-Brücke), vorhandene unversionierte Dokumentkopien erhalten. Die sieben weiteren Web-Änderungen liegen in der temporären Prüfkopie und im zusätzlich gesicherten persönlichen Patch. Keine Änderungen dieses Arbeitsschritts committed, gepusht oder gemergt. Persönliche Belege und beide Patches unter `../DOKU/A2_PATCHES/`; keine privaten Gerätekennungen, Schlüssel oder Profile in den veröffentlichtbaren Dokumenten.
- **Pause und Einordnung:** Hannes hat weitere Implementierung, Deployments und iPhone-Tests bis zur Klärung des Nutzens für Realm ausdrücklich angehalten. Die bisherige Arbeit richtete die wiederverwendbare Mac-/Signing-Umgebung ein und evaluierte/reparierte V2; sie portierte keine Realm-Funktion. Der ausschließlich lesende Vergleich in `docs/ARCHITECTURE_OPTIONS.md` spricht bei Erhalt des heutigen Realm-Umfangs zunächst für Realm plus iPhone-Hülle. V2 als Basis würde zusätzlich Oberfläche, Adminabläufe, Datenmodelle und Authentifizierung betreffen. Empfehlung ist keine Entscheidung oder Umsetzungsfreigabe; A2 bleibt offen.
- Tatsächlich beteiligt: Luna Explorer `ios_build_audit`, Luna Worker `v2_public_cors_fix`, `native_release_cache`, `iphone_build_docs` und Astra Reviewer `v2_cors_review`. Nach der Pause ausschließlich lesend: Luna Explorer `realm_iphone_path_readonly` und `v2_basis_path_readonly`. Nach der Pause keine neuen Builds, App-/API-Suiten, Geräteaktionen oder Veröffentlichungen gestartet; nur bestehendes Build-Ergebnis gelesen, Dokumentation und Sicherungsmanifest aktualisiert.
- **Nächster Schritt ausschließlich:** Hannes entscheidet anhand des Vergleichs über die führende Basis und den zu erhaltenden Realm-Funktionsumfang. Bis dahin technische Umsetzung und Testreihe pausiert. Winterplan, Geräteprotokoll, Startprompt und persönliche Dokumentation halten diese Grenze fest.
- Abschluss der Dokumentation: unabhängige Schlussprüfung der Status-/Vergleichstexte durchgeführt; verbliebene historische Aussagen „V2 unverändert“/„Build ausstehend“ und der ungenaue Pluginname korrigiert. Zehn Dokumente mit 60 lokalen Linkzielen, Markdown-Codeblöcke und JSON-Belege geprüft; `git diff --check` in Realm und V2 bestanden. Persönliche DOKU weiterhin von Git ausgeschlossen. Keine zusätzliche App-/Geräteprüfung in diesem Dokumentationsabschluss.

## Realm als Basis gewählt · erste iPhone-Hülle (31.10.2026, Codex)

- **Neue ausdrückliche Entscheidung:** Realm bleibt mit seiner Oberfläche, seinen Funktionen und seinem Backend die führende Basis und erhält eine iPhone-Hülle. V2 bleibt pausiert. A2a ist damit abgeschlossen; A2b/Geräteabnahme bleibt offen. Frühere Aussagen zur noch offenen Auswahl sind historische Einträge und durch diese Entscheidung ersetzt. Winterplan, Architekturvergleich und persönliche DOKU entsprechend aktualisiert; das frühere Geräteprotokoll ist jetzt ausdrücklich V2-Historie.
- Nach Fetch unverändert aktuelles `origin/main` = `062d8ebf33474fcd55404e9d898d036d42000bdb`; offene PRs #26/#42 gelesen, unverändert. Neuer lokaler Branch `codex/realm-iphone-integration` auf dieser Basis. Vorhandene uncommittete Änderungen an Anleitungen/Plan/Staging/Protokoll erhalten. Keine Quell-, Build-, Geräte- oder Deployment-Aktion im separaten V2-Projekt.
- **Implementiert:** Capacitor Core/CLI/iOS exakt 8.5.3 mit Lockfile, eigenes iPhone-Xcode-Projekt und gebundener Swift-Paketversion. Entwicklungs-App-ID `app.realm.festival`, Realm-Icon aus vorhandenem SVG, dunkler Startbildschirm, Version 1.0/Build 1, iPhone-only. Nach Review Mindest-iOS 16.4 und explizites Safari-16.4-Webbuildziel, passend zur bestehenden CSS/Webfunktionalität. Keine neue Produktoberfläche, API-/Auth-Verträge oder Datenbankmigration.
- `build:ios`/`ios:sync` bauen das vorhandene Realm-Frontend im Staging-Modus getrennt nach `dist-ios/`; die native App lädt gebündelte Dateien, keine `server.url`. Fehlende/relative/unsichere API- oder öffentliche Linkadresse stoppen den Build. `native-build.json` dokumentiert API, Webadresse, Quellcommit und `dirty`. Native Origin dauerhaft `capacitor://localhost`, vorhandene Speicherkeys/Outbox erhalten; Safari-Speicher ist separat. Web-Service-Worker nur im Browser; native Oberfläche liegt bereits im App-Bundle. Crew-/Demo-/Admin-Einladungen zeigen aus der Hülle auf die öffentliche Website; Browserlinks behalten die bisherige Origin.
- **Backendgrenze lokal vorbereitet:** Staging-Allowlist um genau `capacitor://localhost` ergänzt. Erweiterte API-Prüfung nutzt explizite erlaubte Origins und belegt Preflight einschließlich Authorization/Content-Type/X-Festival, öffentliche 200- und unauthentifizierte 401-Antworten sowie fehlendes ACAO für fremde Origins. Keine Worker-Logik-/D1-Änderung. Rein lesender Live-Check auf Realm-Staging: Health 200, aber weiterhin **kein** `Access-Control-Allow-Origin` für iPhone. Der lokale CORS-Stand wurde nicht veröffentlicht; ein frischer nativer API-Start ist deshalb noch nicht möglich.
- **Tatsächlich bestanden:** Web-Typecheck, `test:import` mit 18 Unit-/Strukturdateien einschließlich neuer Native-URL-/Buildwachen, Web-Build; 18 Browser-Smoke-Szenarien inklusive Web-Offline-Neustart, Tab-Synchronisation und kleinen Displays in lokalem Google Chrome über Playwright. Worker-Typecheck, 42 API-Tests und Migrationstest über 4 alte + 16 neue Migrationen in isolierter Kopie mit eigener Test-D1. `npm run ios:sync` und finaler generischer unsignierter iOS-Debug-Build: Xcode 27.2 (27B52), SDK 27.2, Node 26.5.0/npm 11.17.0, `BUILD SUCCEEDED`/Exit 0. iPhone-Gerätefamilie und MinimumOSVersion 16.4 im fertigen Bundle geprüft; alle Webdateien bytegleich zwischen `dist-ios`, Xcode-Quellbundle und App-Artefakt. Web-CI um iPhone-Webbuild ergänzt; noch kein neuer Remote-CI-Lauf. Zusätzlich `npm run test:live` mit allen 28 Mehrbenutzerszenarien in isolierter Kopie bestanden (Exit 0), einschließlich exakter Browser-Einladungsadresse, Beitritt/Freigabe, Chat, Offline-Zustellung, Wiederholungen und Profilwiederherstellung/-löschung. Keine Änderungen an vorhandener lokaler D1.
- **Artefakt:** `/private/tmp/realm-iphone-derived/Build/Products/Debug-iphoneos/App.app`, unsigniert, nicht installiert/gestartet, temporär. Bundlebaum-SHA256 `762d42b291132c84d70109a8b26e45c3922931739306fb984b5081165d282b8f` (sortierte relative Dateipfade, NUL, Dateiinhalt, NUL; 77 Dateien); ausführbare Datei `App` SHA256 `4d94c30f9cf3ea9bb616822be4bdc96b98edf23e7aff32961df2c036cc69b4d3`. Quellbasis `062d8eb` mit lokalen Änderungen, kein bereits festgeschriebener Release-Commit.
- **Prüfgrenzen und Werkzeugbefunde:** Kein Signing/Provisionieren, keine Realm-Geräteinstallation, kein Simulatorlauf, keine native API-/Offline-/Outbox-/Push-/Hintergrundstandort-/Keychain-Abnahme, keine neue WebKit-/Firefox-/A11y-/Lastprüfung. Die ersten Browserstarts scheiterten am fehlenden Headless-Paket bzw. unvollständigen Chromium-Cache; Tests und Icon-Rasterung anschließend mit vorhandenem Google Chrome erfolgreich. Lokale Wrangler-Ports benötigten Sandbox-Freigabe; vorhandene lokale D1-Daten blieben erhalten. `npm audit` meldet sechs moderate transitive CLI-Entwicklungsabhängigkeiten; kein erzwungener Major-Downgrade oder ungeprüfter Override. Details/weitere native Funktionsgrenzen in `docs/IPHONE_INTEGRATION.md`.
- **Delegation und Review:** Luna Explorer `native_boundary`, Researcher `capacitor_facts`, Worker `plan_update` und `native_cors`, Tester `backend_checks`; Astra Reviewer `integration_review`. Reviewer fand die zu niedrige iOS-Mindestversion; auf 16.4 korrigiert, ausdrücklich nachgeprüft und neu gebaut. Keine weiteren handlungsrelevanten Reviewbefunde im Umfang des ersten Integrationsschritts. Root integrierte Code, Assets und Dokumentation.
- **Übergabe:** Änderungen an Paket-/Build-/CI-Konfiguration, `ios/`, kleinen Plattform-/Linkgrenzen, Worker-CORS-Konfiguration/-Tests, Readme/Plan/Integrationsleitfaden und persönlicher DOKU liegen nur lokal, uncommitted, ungepusht und undeployed. Persönliche DOKU bleibt außerhalb des öffentlichen Repositories und Git-ausgeschlossen. Finale Whitespace-/Dokumentlinkprüfung bestanden. Web-Staging, V2 und Store unverändert.
- **Nächster konkreter Schritt:** vorbereitete Realm-Staging-CORS-Änderung nach Review gezielt veröffentlichen und live nachweisen; danach Realm signiert installieren und Start/echte API-Daten, Flugmodus/Prozessende/Neustart und Outbox-Wiederverbindung serverseitig ohne Duplikate auf dem iPhone abnehmen. Sichere Sitzung, Teilen/Clipboard, ICS-Export, Universal Links und native Erinnerungen anschließend gezielt integrieren/prüfen. A2b bleibt offen; V2 bleibt pausiert.

## Realm-Staging freigegeben und iPhone-Testbuild installiert (31.10.2026, Codex)

- **Ausdrücklicher Auftrag:** vorbereitete API-Freigabe auf Realm-Staging veröffentlichen, Realm installieren und anschließend echte API-/Offline-/Outbox-Abläufe prüfen. V2 bleibt pausiert. Aktueller Branch `codex/realm-iphone-integration`, Basis und erneut geprüftes `origin/main` weiterhin `062d8ebf33474fcd55404e9d898d036d42000bdb`; offene PRs #26/#42 unverändert. Vorhandene lokale Änderungen erhalten.
- **Veröffentlicht:** ausschließlich die Realm-Staging-Einstellung `ALLOWED_ORIGINS` um `capacitor://localhost` ergänzt, neben der bisherigen Web-Origin. Cloudflare-Settings-PATCH mit vollständiger, vorher und nachher geprüfter Bindungsliste; D1-Bindung erhalten. Version `52a1aed1-473f-48f8-8aff-cf3a1d9e4e85` durch `bab7d612-aef8-4c5b-ab9f-2e7092c23919` ersetzt, Deployment `fde57f46-8757-4099-baf5-2a6c009b7279` am 31.10.2026 um 04:55:02 UTC zu 100 %. Kein Worker-/Web-Quellupload, keine Migration, keine Produktion oder V2-Veröffentlichung.
- **Live-Prüfung bestanden:** zwölf Kombinationen aus nativer, Web- und fremder Origin mit Preflight 204, Festival-GET 200, fehlender Authentifizierung 401 und fehlender Route 404. Nur erlaubte Origins erhalten passendes ACAO; Preflight erlaubt Authorization, Content-Type und X-Festival. Worker-Modulhash unverändert `57841d4a2aa2e302870eba32c6ef18e4ece5daa0bfb305e99a254e3bec9cdf43`; Web-Buildinfo, Index und Festivalantwort bytegleich, ebenso Asset-Routing, Zeitpläne und D1-Bindung. Öffentliche HTTP-Prüfungen vom Mac sind noch kein App-API-Nachweis.
- **Signiert und frisch installiert:** Realm 1.0/Build 1 (`app.realm.festival`) für iPhone 17 Pro Max/iOS 27.2 (24B115), Xcode 27.2 (27B52), Mindest-iOS 16.4. Hannes hat Entwicklermodus einschließlich Bestätigung nach Neustart aktiviert. Vollständiger signierter Neuaufbau mit vorhandenem lokalem Team in frischem DerivedData erfolgreich; `codesign --verify --deep --strict` bestanden, Zielgerät im eingebetteten Profil enthalten. Vor Installation per Bundle-ID keine vorhandene Realm-App gefunden; erneute Prüfung unmittelbar vor Installation sichert die frische Installation ab. `devicectl` meldet Installation erfolgreich. Signatur-/Teamdaten und Gerätekennungen bleiben privat; bezahlte Apple-Mitgliedschaft ist dadurch nicht belegt.
- **Installiertes Artefakt:** `/private/tmp/realm-iphone-signed-final/Build/Products/Debug-iphoneos/App.app`, 81 Dateien, Bundlebaum-SHA256 `67a6389e14fcf2a3435f7f330a19fbce7fdad55a07ab20e5154a494022b555e5`. `native-build.json` nennt Staging als API-/Webziel, Quellbasis `062d8eb` mit `dirty: true`, Buildzeit 31.10.2026 04:28:11.718 UTC. Dies ist ein lokaler Testbuild, kein festgeschriebener Release-/Store-Build.
- **Geräteprüfung noch offen:** Hannes wurde gebeten, für den ersten Start Flugmodus einzuschalten und WLAN auszuschalten; die Beobachtung des Fehler-/Leerzustands steht aus. Eine anschließend rein lesend kopierte Realm-App-Library enthält keine Realm-Speicherdateien oder -Keys. Das belegt weder erfolgreichen Start noch Offline-Verhalten. Echte Festival-API, Profil/Crew, Favorit, persistierte Offline-Nachricht nach Prozessende und genau einmalige serverseitige Zustellung sind weiterhin unbestätigt. Keine Vorschau oder Installation wird als bestandener Laufzeittest gezählt. A2b bleibt offen.
- **Dokumentation und Prüfgrenzen:** `docs/STAGING.md`, `docs/IPHONE_INTEGRATION.md`, `docs/WINTER_RELEASE_PLAN.md` und persönliche DOKU aktualisiert. Bereinigte Deployment-/Signatur-/Installationsbelege liegen ausschließlich in der Git-ausgeschlossenen persönlichen DOKU; rohe Geräte-/Kontodaten bleiben privat. Für diese Einstellungsbereitstellung und Dokumentation wurden die früheren Web-/API-/Migrationstests nicht erneut ausgeführt. Die aktuellen Prüfungen sind Live-CORS, Unverändertheitsvergleich, signierter Build, Signatur-/Profilprüfung und Installation; kein Simulator-, Store- oder vollständiger Native-Abnahmelauf.
- **Delegation:** Luna Researcher `staging_patch_audit`, Explorer `device_test_design`, Worker `staging_handover`; Astra Reviewer `deployment_review` prüfte die gezielte Veröffentlichung unabhängig. Root führte den Settings-PATCH, Vorher-/Nachherprüfung, Signing und die frische Installation durch. Das erste Installationskommando wurde automatisch abgelehnt, weil es vorhandene App-Daten nicht vor Überschreiben absicherte; die getrennte Bestandsprüfung und eine unmittelbar erneut geprüfte Leerliste vor Installation lösten diesen Punkt ohne Datenverlust.
- **Quellstand und nächster Schritt:** Quell-/Dokumentänderungen weiterhin lokal, uncommitted und ungepusht; nur die beschriebene Staging-Einstellung ist veröffentlicht. Der aktuelle main-Quellstand enthält noch die alte Allowlist. Vor dem nächsten regulären Pipeline-Deploy muss die geprüfte CORS-Quelländerung integriert sein, sonst könnte die native Origin zurückgesetzt werden. Zunächst den ersten Offline-Start beobachten, danach echte API-Daten laden und eine markierte Offline-Nachricht über App-Neustart bis zu genau einer Servernachricht verfolgen. V2 unverändert pausiert.
- **Abschlussreview und Dokumentprüfung:** Unabhängiger Review bestätigte Versions-, Signing- und Installationsbelege; die Beschreibung des Unverändertheitsvergleichs wurde auf die tatsächlich geprüften Dateien, Einstellungen und Bindungen eingegrenzt. Kein vollständiger Vergleich aller statischen Assets oder D1-Daten behauptet. `git diff --check` bestanden; 55 lokale Linkziele in sieben aktuellen Anleitungen gültig, Codeblöcke geschlossen und persönliche DOKU weiterhin Git-ausgeschlossen. Die erforderliche Nutzerbeobachtung für den Offline-Erststart steht weiterhin aus.

## Realm-Gerätetest · Offline-Start, Cache und Outbox belegt (31.10.2026, Codex)

- **Ausgangslage frisch geprüft:** `origin/main` nach Fetch jetzt `e7ddf7d` (PR #42 integriert), offene PRs #26/#44. Bestehender Branch `codex/realm-iphone-integration` auf `062d8eb` mit allen vorhandenen lokalen Änderungen erhalten. Für diesen Test bewusst den bereits installierten Realm-Build 1 verwendet; kein neuer Quell-/Buildstand hergestellt oder mit `main` zusammengeführt. Der veraltete globale Pause-Hinweis am Anfang dieses Protokolls ist auf die Entscheidung vom 31.10. korrigiert; V2 bleibt pausiert.
- **Vorprüfung:** zwölf aktuelle öffentliche Staging-CORS-Fälle bestanden (native/Web/fremde Origin; Preflight 204, Festival 200, fehlende Authentifizierung 401, fehlende Route 404). Öffentliche Web-Buildinfo weiterhin `062d8eb`, `dirty: false`; Festival `realm-open-air` mit 59 Test-Acts. Kein belegtes Winterprogramm. Auch `e7ddf7d` enthält noch die Web-only-Allowlist: Die CORS-Quelländerung muss vor dem nächsten regulären Pipeline-Deploy integriert werden.
- **Build unverändert:** iPhone 17 Pro Max/iOS 27.2 verbunden, Entwicklermodus aktiv; Geräteabfrage bestätigt installierte App `app.realm.festival`, Version 1.0/Build 1. Vorhandenes App-Artefakt weiterhin 81 Dateien, SHA-256 `67a6389e14fcf2a3435f7f330a19fbce7fdad55a07ab20e5154a494022b555e5`. Alle 53 `dist-ios`-Dateien entsprechen ihren Gegenstücken im Bundle (zusätzlich dort zwei Cordova-Dateien). `npm run test:native` bestanden. `codesign --verify --deep --strict` scheiterte innerhalb der Sandbox mit `CSSMERR_TP_NOT_TRUSTED`, bestand außerhalb derselben mit Exit 0; keine Zertifikats-/Vertrauenseinstellung geändert.
- **Erster Offline-Start:** Hannes beobachtete im Flugmodus mit ausgeschaltetem WLAN „Festival nicht erreichbar“ mit „Erneut versuchen“. Die erste neue App-Library-Kopie enthielt keine Realm-Schlüssel. Dieser UI-Nachweis stammt aus seiner Antwort; kein Screenshot oder nativer HTTP-Mitschnitt aufgenommen.
- **API-Download belegt:** Nach Netzrückkehr und Retry enthielt die App erstmals `realm.bundle:realm-open-air`, inhaltlich identisch zur aktuellen Staging-API (59 Acts), sowie genau einen Favoriten. Der API-Beleg ist die frisch entstandene native Speicherkopie mit Serververgleich, nicht nur ein angezeigter Festivalname. Alle vier Hauptansichten wurden nicht ausdrücklich als geprüft bestätigt.
- **Offline-Prozessneustart bestanden:** Hannes legte eine eigene Staging-Testcrew an und schrieb offline genau eine synthetische Nachricht. Vor Neustart: eine persistierte Nachrichtenaktion, serverseitig noch 0 Treffer. Nach `devicectl ... launch --terminate-existing app.realm.festival` (Exit 0) dieselbe Plan-Prüfsumme und dieselbe Outbox-ID-Prüfsumme, weiterhin 0 Servertreffer. Hannes bestätigte, dass Favorit und „Wird gesendet …“ sichtbar erhalten blieben.
- **Wiederverbindung und Duplikatprüfung bestanden:** Nach Netzrückkehr bestätigte Hannes den gesendeten Zustand. App-Speicher: Outbox 0, Favorit unverändert; authentifizierter Crew-GET: dieselbe Aktions-ID und der Testmarker jeweils genau einmal. Nach weiterem Online-Prozessneustart (Exit 0) erneut Outbox 0 und genau eine Servernachricht. Nachweiskette: Outbox **1 → 1 → 0 → 0**, Server **0 → 0 → 1 → 1**. Die frische Testcrew lieferte insgesamt 0 bzw. 1 Nachricht; der API-Endpunkt ist auf die neuesten 200 begrenzt.
- **Nebenwirkungen und Grenzen:** Über die App entstanden Testprofil, Testcrew und eine synthetische Staging-Nachricht; diese bleiben erhalten. Die Verifikations-GETs ändern keine Nachrichten, können aber `last_seen` aktualisieren. Keine Migration, keine Neuinstallation, kein Signing-/Web-/Worker-Deploy, keine Produktion oder Store-Veröffentlichung. Ein Gerät, ein Offline-Zyklus und ein zusätzlicher Online-Neustart; kein Dauertest oder allgemeiner Zustellgarantienachweis. Sichere Sitzung/Keychain, native Dienste und vollständige Bedien-/Browser-Abnahme bleiben offen. A2b und B4 nicht abgehakt.
- **Dokumentation und Delegation:** Integrationsleitfaden, Winterplan, Staging-Hinweis, dieses Protokoll sowie persönliche README, STARTPROMPT, MEINE_AUFGABEN und NATIVE_TESTS aktualisiert. Bereinigte JSON-Nachweise liegen ausschließlich in der Git-ausgeschlossenen persönlichen DOKU; rohe App-Kopien bleiben privat unter `/private/tmp/realm-runtime-checks/`. Luna Explorer `iphone_runtime_path` untersuchte Ablauf/Speichergrenzen, Luna Tester `installed_build_checks` prüfte URL-Wachen und vorhandenes Artefakt; Astra Reviewer `runtime_evidence_review` prüfte Methodik und Dokumentation. Der Reviewhinweis auf das mögliche Auth-Aktivitätsupdate wurde berücksichtigt. Root führte Geräte-/Serverabgleiche und Dokumentintegration aus; Hannes führte Netzumschaltung und UI-Schritte aus.
- **Prüfgrenzen:** Für diesen Geräte-/Dokumentationsschritt keine erneuten vollständigen Web-/Worker-/API-/Migrations-/Browser-Suiten, kein Build oder `ios:sync`; Anwendungscode unverändert. Aktuelle Prüfungen sind die oben genannten CORS-/Artefakt-/Native-Guard-/Gerätefälle. Frühere breite Suiten bleiben historische Nachweise.
- **Übergabe:** Nur die genannten Dokumente und privaten Prüfbelege dieses Schritts lokal geändert; nichts committed, gepusht, gemergt oder veröffentlicht. Der installierte native Build ist unverändert und nun im beschriebenen Umfang geprüft. Vorhandene fremde/lokale Änderungen bleiben erhalten; V2 unberührt.
- **Nächster konkreter Schritt:** Entwicklung und Hannes prüfen Home/Line-up/Karte/Crew auf dem iPhone systematisch auf Safe Areas, Tastatur, große Schrift und Rückkehr aus dem Hintergrund. Anschließend die nativen Integrationsgrenzen einzeln schließen und abnehmen. Unabhängig davon vor jedem nächsten Pipeline-Deploy den aktuellen `main` mit der geprüften CORS-Quelländerung sichern; keinen automatischen Merge veranlassen.
- **Abschlusskontrolle:** Unabhängiger Schlussreview des tatsächlichen Dokument-Deltas und der bereinigten Nachweise ohne weitere Befunde. Acht Dokumente mit 61 lokalen Linkzielen und zehn neue JSON-Belege einschließlich verknüpfter Einzelbelege geprüft; Codeblöcke, Whitespace und `git diff --check` bestanden. Git-Ausschluss der persönlichen DOKU erneut bestätigt.


## Realm-Bedienprüfung · Hauptansichten, Hintergrund und Tastaturbefund (31.10.2026, Codex)

- **Umfang und Ausgangslage:** Auf ausdrücklichen Nutzerwunsch A2b am vorhandenen Realm 1.0/Build 1 fortgesetzt: iPhone 17 Pro Max/iOS 27.2, Hochformat. Aktueller Fetch bestätigt `origin/main` `e7ddf7d`, offene PRs #26/#44. Branch `codex/realm-iphone-integration`, Basis `062d8eb` mit sämtlichen vorhandenen Änderungen erhalten. Geräte-/App-Abfragen bestätigen die verbundene installierte Realm-App; kein neuer Build, kein Sync und keine Installation.
- **Vier Ansichten und Bildschirmränder:** Hannes bestätigte Home, Line-up, Karte und Crew einschließlich Scroll-Enden, Act-/Ortsdetails und Crew-Chat als bedienbar, ohne verdeckte oder abgeschnittene Ränder. Gilt für seine bisherige Schriftgröße im Hochformat auf diesem Gerät; Nutzerbeobachtung, keine flächendeckende Screenshot-Abnahme.
- **Tastatur fehlgeschlagen:** Nach Eingabe eines synthetischen Chatentwurfs war die Oberfläche verschoben/vergrößert; Geräteaufnahme zeigt abgeschnittenen Senden-Knopf rechts und nicht sichtbaren Chatkopf. Nach Schließen der Tastatur blieb der Fehler laut Hannes und zweiter Aufnahme bestehen. Ein Prozessneustart stellt Home wieder normal dar, behebt die Ursache aber nicht. Line-up- und Karten-Suchfelder wurden in der Antwort nicht einzeln bestätigt.
- **Unerwartetes Absenden:** Der nur als Entwurf vorgesehene Testtext erschien nach Schließen als Chatnachricht. Hannes bestätigt, ausschließlich das Häkchen über der Tastatur betätigt zu haben. Der Code sendet über Formular-Submit; implizites Submit per Enter ist möglich, ein eigener Blur-Sendehandler existiert nicht. Ohne Ereignismitschnitt ist die konkrete iOS-Ereignisfolge offen. Keine Ursache als bewiesen behandelt, keine weitere Nachricht durch Codex gesendet; der angezeigte Zusatztext bleibt als Testdaten erhalten. Keine separate Serverzustellprüfung für diese Nachricht.
- **Große Schrift teilweise geprüft:** Hannes meldet sichtbares Textwachstum und lesbare übrige Ansichten/Details, beanstandet aber den Chat. Seine bereitgestellte Aufnahme zeigt sämtliche Chatbedienelemente vollständig, die Eingabe jedoch weit über dem unteren Rand mit großer Leerfläche darunter. Chatlayout weiter ungeklärt. Die genaue iOS-Stufe und ein kontrollierter Home-Schriftvergleich sind nicht unabhängig belegt. Die ursprüngliche Textgröße ist laut Hannes wiederhergestellt. A2b und B4 bleiben offen.
- **Hintergrundrückkehr als UI-Teiltest bestanden:** Hannes bestätigt alle vier Ansichten nach jeweils etwa 10 Sekunden über den Home-Bildschirm sowie das Act-Detail nach etwa 30 Sekunden Sperren/Entsperren als erhalten und bedienbar. Kein erfasster Lebenszyklus und keine unabhängig gemessenen Zeiten. Die spätere lesende Prozessabfrage (Exit 0, genau ein Treffer für Realm) fand eine andere Prozesskennung als die frühere Vergleichsmessung. Der Messabstand umfasst auch Textgrößenänderungen und Wartezeit; Zeitpunkt und Ursache des Wechsels bleiben offen. Daher keine Behauptung ununterbrochener Prozesslaufzeit und keine Zuordnung dieses Wechsels zum Hintergrundtest. Die zwei diagnostischen Neustarts zählen nicht als Hintergrundtest; ein Chatentwurf bleibt wegen des bekannten Tastaturfehlers bis zur Korrektur ausgeklammert.
- **Diagnosegrenze und Delegation:** Luna Explorer `iphone_ui_boundaries` prüfte CSS, Bedienpfade und Formularereignisse; Luna Researcher `ios_input_text_diagnosis` prüfte Capacitor-/WebKit-Grenzen und Primärquellen. Geerbte 15px-Eingabeschrift, `100dvh`-Hülle und das scrollbare Sheet sind Anhaltspunkte, kein Ursachennachweis. Für die Korrektur zuerst Fokus-/Blur-/Submit-Ereignisse und Visual-Viewport-Größe, Offset und Skalierung messen; keine pauschale Plugin-Umarbeitung. Root führte Geräteaufnahmen, Neustarts und Dokumentation aus; Hannes bediente das iPhone. Astra Reviewer `iphone_ui_review` prüfte den tatsächlichen Dokumentdelta unabhängig.
- **Dokumentation und Grenzen:** Dieses Protokoll, Integrationsleitfaden, Winterplan sowie persönliche README, STARTPROMPT, MEINE_AUFGABEN und NATIVE_TESTS aktualisiert. Nutzerantworten und vier bereinigte Geräteaufnahmen sind im privaten `realm-ui-evidence-2026-10-31.json` verknüpft. Unpassende Aufnahmen mit fremdem Bildschirminhalt bzw. Crew-Zugangscode nicht in die dauerhaften Belege übernommen. Keine Tokens, Gerätekennung oder Crew-Codes in öffentlichen Dokumenten. Anwendungscode unverändert; deshalb keine erneuten Web-/API-/Browser-Suiten, Builds, CORS- oder Signaturprüfungen. Frühere Prüfungen bleiben datierte historische Nachweise.
- **Übergabe:** Änderungen dieses Bedienlaufs ausschließlich lokale Dokumentation und private Belege; nicht committed, gepusht, gemergt oder deployed. Installierter Realm-Build unverändert, V2 unberührt und pausiert. Die bereits dokumentierte CORS-Quellintegration bleibt Voraussetzung vor einem regulären Pipeline-Deploy.
- **Nächster konkreter Schritt:** Den bestätigten Tastatur-/Sendefehler mit Fokus-/Viewport-/Submit-Messungen gezielt eingrenzen, korrigieren und auf dem iPhone samt Suchfeldern, Chat bei großer Schrift und Hintergrundwechsel mit Chatentwurf nachtesten. Weitere native Integrationen und B4-Fälle bleiben getrennte Aufgaben.
- **Abschlusskontrolle der Bedienprüfung:** Reviewhinweis zur überholten Prozesskennung im privaten Beleg behoben und im Schlussreview bestätigt; keine weiteren handlungsrelevanten Befunde. Sieben Dokumente mit 60 lokalen Linkzielen, geschlossene Codeblöcke und Whitespace geprüft; JSON gültig und vier Screenshot-Prüfsummen passend. Der ergänzte Großschriftbefund wurde ebenfalls unabhängig ohne neue Befunde geprüft. `git diff --check` bestanden, private DOKU weiterhin Git-ausgeschlossen. Die abschließenden Nutzerantworten zu Rückstellung und Hintergrund sowie die begrenzte Prozessvergleichsaussage sind oben und im privaten Beleg ergänzt; auch dieser Abschlussdelta wurde unabhängig ohne neue Befunde geprüft.


## A2b · Crew-Chat-Korrektur und Gerätevergleich (13.11.2026, Codex)

- **Quellstand:** STARTPROMPT, Projektunterlagen und persönliche Doku frisch gelesen; Fetch auf `origin/main` `a08bef99194663a8ef257d286283321c51affde8`, nur PR #26 offen. Vorhandene Änderungen gesichert und auf `codex/realm-chat-keyboard` mit aktueller main-Basis übertragen; Paket-Skriptkonflikt unter Erhalt der neueren Tests aufgelöst. Keine fremden Änderungen verworfen. Web-Staging liefert `a08bef9`, gebaut 12.11., clean.
- **Lokale Korrektur:** Crew-Chat sendet ausschließlich durch Aktivierung des Senden-Knopfs; kein implizites Formular-Submit, Enter/Blur erhalten den Entwurf. Eigene scrollbare Nachrichtenhistorie, am Chatbereich ausgerichtete Eingabe, mindestens 16px Eingabeschrift mit Wachstum. Nach dem ersten Gerätenachtest zusätzlich `useChatKeyboard`: ausschließlich das native Crew-Sheet an den unskalierten sichtbaren Bereich oberhalb der Tastatur anpassen; Pan über Geräte-Clientrect kompensieren, Safe Area oben beachten und normale Ränder nach Schließen wiederherstellen. Zeitversetzte Höhen-/Pan-Rückstellung berücksichtigt. Keine globale Hüllenänderung, Zoomsperre oder zusätzliche Keyboard-Bibliothek.
- **Regressionen und Prüfungen:** Alter Chat scheitert mit `Enter cleared the unsent draft`; erster Fix scheitert im ergänzten Test an Sheetoberkante −338,52px bei 440×541 sichtbarem Bereich. Finale fünf Chat-Browserfälle bestanden mit Exit 0: explizites Senden, Enter/Blur, lange Historie/320px, geerbte 22px-Schrift, Höhenwechsel, simulierte native Pan-/Viewport-Geometrie, getrennte Rückstellereihenfolge, bewusster Zoom und Aufräumen beim Sheetwechsel. Simulation ist kein iOS-Tastaturnachweis. Ein Test las die Profilanimation zu früh; der Check wartet jetzt auf sichtbare Geometrie. Typprüfung, finale Web-/iOS-Bundles und `git diff --check` bestanden. Vor dem ergänzten nativen Höhenpatch bestanden außerdem `test:import` inklusive Native-Guards, alle 18 Chrome-Smoke-Fälle und Barrierefreiheitssuite ohne schwerwiegende Befunde. Playwright-Headless-Shell fehlte; vorhandenes Google Chrome über `CHROMIUM_PATH` verwendet. CI-Einbindung für Chromium/Firefox/WebKit ergänzt; Remote-CI/andere Browser und vollständige Worker-/API-/Migrations-/Live-Suiten nicht wiederholt.
- **Signierte Gerätebuilds:** Realm 1.0 Builds 2, 3 und 4 jeweils gebaut, mit `codesign --verify --deep --strict` geprüft, je 54 Webdateien bytegleich zum Bundle nachgewiesen und nacheinander als Update installiert; Versionen per Geräteabfrage bestätigt. Keine App-Daten gelöscht. Aktuell installiert **Build 4**. Private Artefakt-/Versionsbelege liegen in DOKU; temporäre Apps unter `/private/tmp/realm-keyboard-{baseline,fix,fit}-ios/Build/Products/Debug-iphoneos/App.app`. CLI-Buildnummern 2/3/4 überschreiben die noch unveränderte Projekt-Buildnummer 1; dies sind lokale Staging-Testbuilds, keine Store-Artefakte.

| Gerätefall | Tatsächlicher Befund |
| --- | --- |
| Build 2, bisheriger Chat | 15px-Eingabe, Fokuszoom 1→1,0659, sichtbare Breite 440→413; Senden abgeschnitten, Kopf weg. Nach Häkchen laut Hannes weiter verschoben. Später selektiv wiedergewonnener Diagnoseverlauf bestätigt Blur, weiterhin Skalierung 1,0659 und Scroll/Offset 59. Im **leeren** Häkchen-Versuch kein Keydown oder Submit; Ursache des unerwarteten Versands vom 31.10. damit nicht bewiesen. |
| Build 3, erster Fix | 16px und Skalierung 1; nach Blur wieder 440×956, Scroll/Offset 0. Bei Tastatur jedoch Hülle 956px hoch, Pan 415px, Sheetoberkante −339px. Hannes präzisiert seine erste pauschale Sichtbarkeitsantwort: Kopf und Nachrichten verschwinden nach oben. Deshalb keine vollständige Abnahme. |
| Build 4, ergänzter Höhenfix | Nutzerbestätigung, sofort beim Fokus aufgenommener Screenshot und Messwerte stimmen überein: Kopf, Schließen, Nachrichten, Eingabe und Senden sichtbar. Sheet y=62…541 (Höhe 479), Eingabe/Senden bis y=533 bei sichtbarer Höhe 541; 16px, Skalierung 1. Nach Blur normale 956px-Höhe und Scroll/Offset 0. |
| Build 4, nichtleerer Entwurf | Hannes bestätigt: „Realm Entwurf 4“ bleibt nach ausschließlich dem weißen Häkchen in der Zubehörleiste im Eingabefeld, keine neue Nachrichtenblase, Ansicht normal. Nutzerbeobachtung; kein Serverzustellcheck. Eine zusätzlich sichtbare kurze Nachricht wurde laut Hannes bewusst über Senden verschickt. |

- **Bedienpaket abgeschlossen:** Hannes bestätigt in Build 4 den Erhalt von Entwurf/Nachrichten und die Bedienbarkeit nach etwa 10 Sekunden Home-Bildschirm sowie etwa 30 Sekunden Sperre; beide Suchfelder (Line-up und Karte) ohne Verschiebung. Beim angeforderten Maximum der app-spezifischen iOS-Schrift meldet er sichtbares Textwachstum und lesbare/erreichbare vier Ansichten samt Details und Chat. Die Chataufnahme zeigt alle Bedienelemente sowie den erhaltenen Entwurf. Der ursprüngliche Textwert ist anschließend ausdrücklich als wiederhergestellt bestätigt. Das sind Nutzerbeobachtungen plus begrenzte Aufnahmen/Messungen; exakte Textkategorie/Skalierungszunahme, durchgehende Prozesslaufzeit und ein kontrollierter Schriftvergleich sind nicht unabhängig belegt. Ein Gerät im Hochformat; keine pauschale Accessibility-/A2b-/B4-Abnahme.
- **Diagnose und Datenschutz:** Maximal 300 lokale Ereignis-/Viewport-/Geometriemesswerte im eigenen Schlüssel `realm.debug.keyboard.v1`, keine Eingabetexte, Nachrichten, Tokens oder Gerätekennungen. Build 4 enthält zusätzlich streng bereinigten Wiederabruf nur dieses Diagnosekeys beim Start; 64 frühere Messwerte wurden so wiedergewonnen. Syntaxprüfung, isolierter VM-Test mit 330 manipulierten Einträgen (Begrenzung, kein Sentinel-Leck, ausschließlich Diagnose-Key) und unabhängiger Review bestanden. Zeit-/Fontwerte sind im neuen Format numerisch. Normales `build:ios` entfernt die ausdrücklich injizierte Diagnose aus dem Bundle; gespeicherte Diagnosewerte bleiben davon unberührt. Eine Vollkopie der App-Library wurde von der automatischen Freigabeprüfung wegen möglicher Chats/Tokens abgelehnt und **nicht ausgeführt**. Die sichere Alternative verwendet nur gefilterte Diagnosewerte. Eine Aufnahme außerhalb von Realm wurde verworfen. Konsolenverbindungen endeten teils mit Exit 0; keine Absturzursache oder durchgehende Prozesslaufzeit daraus behauptet.
- **Staging tatsächlich geändert:** Native Origin war nach neuerem Web-Deploy wieder entfernt. Autorisiertes Settings-PATCH stellt `capacitor://localhost` neben der Web-Origin wieder her; 12/12 CORS-Fälle bestanden. Worker-Modulhash, D1-Bindung, Zeitpläne und drei öffentliche Antworten unverändert; einzige weitere Settings-Differenz Deployment-Metadatum `workers/triggered_by`: `version_upload`→`upload`. Kein Code-/Asset-Upload oder Migration; kein vollständiger Assets-Routing-/D1-Inhaltsvergleich. Lokale Quelländerung vor nächstem Pipeline-Deploy integrieren, sonst erneute Rücksetzung möglich.
- **Delegation und Review:** Luna Explorer `keyboard_layout_audit` untersuchte Layout und native Geometrie; Luna Worker `chat_regression` baute rote/grüne Regressionen, `keyboard_probe` Diagnose/Datenschutzcheck und Signing-Abgleich; Luna Researcher `staging_settings_patch` klärte Cloudflare- und Viewport-Grenzen. Astra Reviewer `chat_keyboard_review` prüfte Code, Datenschutz, Testabdeckung und Geräteaufnahme. Hinweise zu Fontprüfung, CI und versetzter Höhen-/Pan-Rückstellung eingearbeitet; letzter Nachreview ohne neue Befunde. Root verantwortet Integration, UI-Fix, Builds, CORS und Geräteabgleich.
- **Übergabe:** Lokal geändert, nichts committed/gepusht/gemergt. Web-Code nicht neu deployed; ausschließlich autorisierte Staging-Einstellung live geändert. Build 4 auf dem eigenen iPhone installiert und im oben angegebenen Teilumfang geprüft. V2 unberührt. A2b/B4 und Store-Freigabe offen; der 6.-November-Prüfpunkt ist noch keine vollständige A2b-Abnahme. Persönliche DOKU bleibt Git-ausgeschlossen.
- **Nächster konkreter Schritt:** Native Sitzungs-/Tokenablage und Logout/Profilwechsel/Neustart prüfen und die offene sichere Sitzung/Keychain-Integration gezielt schließen. Danach Teilen/Clipboard, Kalenderexport, Universal Links und native Erinnerungen einzeln abnehmen. Vor regulärem Web-Deploy die geprüfte CORS-Quelländerung integrieren; keinen automatischen Merge auslösen.

- **Abschlussdokumentation:** Fortschrittsprotokoll, Winterplan, iPhone-/Staging-Leitfaden und persönliche README/STARTPROMPT/MEINE_AUFGABEN/NATIVE_TESTS aktualisiert. Veraltete aktive Build-1-/Tastatur-Nächste-Schritte als historisch eingeordnet; aktuelle Geräteversion ist Build 4. Bereinigte Mess-, Build- und Bildbelege ausschließlich in der privaten DOKU.
- **Abschlusskontrolle:** Acht Dokumente mit 66 lokalen Linkzielen und geschlossenen Codeblöcken geprüft; elf im privaten Gesamtbeleg verknüpfte Dateien mit passenden SHA-256-Prüfsummen. Unabhängiger Abschlussreview ohne handlungsrelevante Befunde. `git diff --check` bestanden, DOKU weiterhin Git-ausgeschlossen.


## Gemeinsamer Realm-Stand · PR #53/#26 und iPhone-Korrekturen (16.11.2026, Codex)

- **Auftrag und Ausgangspunkt:** Hannes hat Prüfung und Zusammenführung der offenen PRs #53/#26 mit sämtlichen lokalen Realm-iPhone-Korrekturen ausdrücklich freigegeben. Frisch abgerufenes `origin/main`: `a08bef9`. Die 49 geänderten/neuen Quelldateien wurden vor der Integration separat gesichert und als `0fd63fe` auf `codex/realm-shared-2026-11-16` committed; keine vorhandene Arbeit verworfen und keine private DOKU veröffentlicht.
- **PR #53:** Head `4df944c` mit Merge-Commit `13aef45` übernommen. Die Veranstalterkonsole bearbeitet aktive Meldungen unter Erhalt von Alter, Kartenpunkt und Act-Verknüpfung. Der unabhängige Review fand zwei zusätzliche Fehler; `b0ccae3` sperrt Formular/Zeilenaktionen während laufender Mutationen und weist inzwischen abgelaufene Meldungen mit 404 zurück. Regressionen prüfen den verzögerten PATCH samt Entwurfswiederherstellung und abgelaufene Zeilen sowohl bei Text-/Stufenänderung als auch beim Versuch einer Verlängerung.
- **PR #26:** Seine D08-Kartenimplementierung ist durch PR #33 (`d40a6fc`) ersetzt. Die aktuelle Karte und ihre Prüfungen für 320×568 und 320×640 bleiben erhalten. Nur die weiterhin relevante Wartebedingung aus `514a9b9` wurde im Branding-Live-Test angepasst: nach Reload auf frische Festivalfarbe warten. Kein erneuter Einbau der konkurrierenden älteren Kartenlogik.
- **iPhone und gemeinsame Anleitung:** Capacitor-Hülle, getrennte native Assets, öffentliche Einladungslinks, native Staging-CORS-Allowlist und geprüfter Crew-Tastaturfix sind erstmals Teil des gemeinsamen Integrationsbranches. CI prüft native Web-Assets und Crew-Chat in Chromium/Firefox/WebKit. `AGENTS.md`, `CLAUDE.md` und README verweisen auf aktuellen `main`, Winterplan und die jüngste Übergabe; alte Web-Backlogs sind historisch eingeordnet. Fehlende private DOKU, Xcode oder Gerät in Cloud-Läufen dürfen nicht als erledigte Prüfung ausgegeben werden.
- **Lokale Prüfungen:** Web-/Worker-Typprüfung, 21 Unit-/Native-Testdateien, Web-Build, 18 Chrome-Smoke-Fälle, fünf Chat-Regressionen und 17 Barrierefreiheitsansichten bestanden. 43 API-Tests sowie Migrationstest mit vier alten und 17 neuen Migrationen bestanden. Alle 29 Live-Szenarien bestanden im Nachlauf einschließlich verzögertem PATCH/Entwurfserhalt und frischem Branding. Der erste ausführbare Live-Lauf scheiterte vorher am bestehenden Zwei-Tab-Offlinetest (`Gleichzeitig B`); dieselbe Stelle bestand im Nachlauf, kein Produktcode dafür geändert. Lokale Sandbox-Versuche scheiterten zuvor am Loopback-Bind (EPERM), außerhalb der Sandbox liefen die lokalen Testserver. `ios:sync` sowie unsignierter generischer Xcode-Debug-Build bestanden; alle 53 Webdateien stimmen zwischen `dist-ios`, nativem Quellbundle und gebauter App überein. `git diff --check` und 53 lokale Linkziele in neun Repository-Dokumenten geprüft.
- **Review:** Luna Explorer prüfte PR #26 gegen PR #33, Astra Reviewer prüfte PR #53 und anschließend die native Integration auf Regressionen und veröffentlichbare Inhalte. Luna Worker korrigierte die beiden Meldungsfehler samt Regressionen. Root verantwortet Zusammenführung, Gesamtprüfung und Veröffentlichung des autorisierten Quellstands. Keine gefundenen Zugangsdaten, Signierungsidentitäten oder privaten Rohdaten im neuen Quellbestand.
- **Grenzen:** Kein neuer signierter/auf dem iPhone installierter Build, keine neue Geräteabnahme. Build 4 vom 13.11. bleibt der letzte tatsächlich geprüfte Gerätestand. A2b/B4, sichere native Sitzung und Store-Freigabe bleiben offen. Kein neuer automatischer Coding-Zeitplan oder API-Zugang eingerichtet; persönliche Hinweise zur täglichen lokalen/Cloud-Arbeit bleiben in DOKU.
- **Veröffentlichung und Übernahme:** [Integrations-PR #54](https://github.com/hhGrotDev95/Realm/pull/54) enthält den gemeinsamen Quellstand; die Übernahme nach `main` ist ausdrücklich autorisiert und an die Gesamt-CI gebunden. Da lokales `git push` keinen Schreiblogin hatte, wurde die verbundene GitHub-Integration verwendet. Der erste GitHub-Dateibaum `5e5755d5ba8292975bce8b579a2ed16cb37e78e3` stimmt exakt mit dem lokalen Code-Commit `b0ccae3` überein; PR #53 ist als Commit-Vorfahre erhalten. Die lokalen Sicherungscommits bleiben erhalten. Aktueller Merge-/CI-Status ist am PR, der tatsächliche Web-Deploy an [build-info.json](https://realm-staging.heidlhannes95.workers.dev/build-info.json) nachvollziehbar; die persönliche Abschlussübergabe hält den beobachteten Endstand fest. Die native CORS-Allowlist ist Teil dieses regulären Quellstands, nicht mehr nur ein separates Settings-PATCH.
- **Nächster konkreter Schritt:** A2b – native Sitzungs-/Tokenablage sowie Logout, Profilwechsel und Neustart prüfen und die Keychain-Lücke gezielt schließen. Danach die weiteren Integrationsgrenzen aus `docs/IPHONE_INTEGRATION.md` abnehmen. Keine Wiederholung des bereits abgeschlossenen Bedienpakets, keine V2-Arbeit.


### Nachprüfung der Integration · Zwei-Tab-Outbox und Profilgrenzen (16.11.2026)

Die erste GitHub-CI des Code-Stands `9d6e71f` bestand vollständig. Beim
anschließenden Dokumentationsstand `0d356564` bestand erneut Web/API/Firefox/WebKit,
aber der Live-Job [43875079964](https://github.com/hhGrotDev95/Realm/actions/runs/43875079964)
scheiterte an einer nach Wiederverbindung fehlenden/bis dahin unbestätigten
Nachricht im Zwei-Tab-Test. Zusammen mit dem früheren lokalen Aussetzer war dies
ein Anlass zur Ursachenprüfung, nicht nur zu einem erneuten CI-Start.

`mergeOutbox` nahm irrtümlich an: Wenn ein anderer Tab eine Aktion einmal gesehen
hat und sie in einem später eintreffenden Snapshot fehlt, sei sie gesendet.
Ein älterer Snapshot kann diese Annahme widerlegen. Der neue Unit-Fall reproduzierte
am alten Code deterministisch eine leere Warteschlange statt der erhaltenen
Nachricht. Die Korrektur verlangt ausdrückliche Abschluss-IDs; die bestehenden
Regeln für ersetzte Datenschutzentscheidungen bleiben erhalten. Bestätigte
Chatzeilen werden im selben Profil und derselben Crew gegen alte wartende Zeilen
geschützt; frische Serverstände einschließlich Moderation behalten Vorrang.

Der unabhängige Review ergänzte die Profilgrenze: Ein Tab übernimmt bei einer
anderen Profilkennung nur deren Warteschlange. Laufende Sends/Refreshes prüfen
ihren Sitzungskontext nach dem Warten; die Zustandsreferenz wechselt synchron.
Profilwiederherstellung und Löschung anderer gespeicherter Profile verwenden
anfragebezogene Tokens, ohne währenddessen den aktiven API-Token auszutauschen.
Eine echte Profilablösung verwirft die alte lokale Queue, die Wiederherstellung
desselben Profils erhält Queue/Bestätigungen und passende Crew-Daten.

Nach der finalen Runtime-Korrektur bestanden erneut Typprüfung, die gesamte
Unit-/Native-Suite (darunter 13 gezielte Outbox-Fälle), Web-Build, 18 Chrome-Smoke-
und fünf Chat-Regressionen. `ios:sync` und der unsignierte generische Xcode-Build
bestanden; alle 53 Webdateien stimmen zwischen Ausgabe, nativem Quellbundle und
gebauter App überein (zusätzlich zwei identische generierte Cordova-Stubs).

Die Live-Suite umfasst nun 30 Szenarien, darunter veraltete wartende Snapshots
nach bestätigter Zustellung, Profilwechsel während einer verzögerten Sendung und
Wiederherstellung desselben Profils mit wartenden Nachrichten. Die neuen Fälle
prüfen ausdrückliche Bestätigungen, Sitzungskontext und genau einmalige
Serverzustellung. Bei der Erweiterung wurden zwei Testabläufe korrigiert:
das verbliebene Profilfenster vor Navigation schließen und den Plan über die
Oberfläche samt Serverabgleich vorbereiten, statt einen laufenden leeren
Browserplan allein durch eine serverseitige Teständerung zu ersetzen.
Unabhängiger Review von Runtime und Regressionen ohne verbleibenden materiellen
Befund. Der Profilwechseltest verwendet ein synthetisches Speicherereignis;
die Authentifizierung bei Löschung mehrerer Profile ist nicht separat live geprüft.

Der veröffentlichte Stand wird vor Übernahme mit allen fünf GitHub-CI-Jobs
geprüft; vollständige Laufresultate, finaler Commit und Merge sind am
[Integrations-PR #54](https://github.com/hhGrotDev95/Realm/pull/54) nachvollziehbar.
Die persönliche Abschlussübergabe hält den tatsächlich beobachteten
main-/Staging-Stand und die öffentlichen CORS-Prüfungen fest.
Diese Browser-Sitzungsgrenzen ersetzen weiterhin keine native Keychain-Integration
oder Geräteabnahme; der nächste A2b-Schritt bleibt unverändert.


## Private Projektübersicht und Release-Abgleich (16.11.2026, Codex)

Auf Nutzerauftrag entsteht eine separate, mobile Projektübersicht auf Cloudflare.
Sie fasst den dokumentierten Stand, nächste Schritte, persönliche Entscheidungen,
Meilensteine und Test-/Adminlinks zusammen. Die öffentliche Realm-App und ihre
Anmeldung werden dadurch nicht verändert. Hannes hat den täglichen Claude-Lauf
laut eigener Angabe deaktiviert; kein neuer KI-Zeitplan wurde eingerichtet.

Der Balken zählt ausschließlich die verpflichtenden A–D-Punkte im Winterplan:
aktuell 3 von 17 abgeschlossen (18 %). Dies ist weder der Anteil fertigen Codes
noch eine Zeit- oder Store-Reife-Schätzung. Der Zeitplan ist gefährdet: der
6.-November-Prüfpunkt ist nicht vollständig erfüllt; Build 4 ist intern vorhanden,
weitere Geräteprüfungen und die Beta-/TestFlight-Voraussetzungen bleiben offen.

Die Zusammenfassung steht in `docs/PROJECT_STATUS.json`; der Build liest die
Checkboxen aus `docs/WINTER_RELEASE_PLAN.md`. Ändern sich Freigabepunkte oder die
jüngste datierte Übergabe, verlangt er eine erneute Prüfung der Zusammenfassung.
Ein separater GitHub-Workflow prüft und veröffentlicht Änderungen nach Übernahme
in `main`. Diese Veröffentlichung benötigt keinen eingeschalteten Laptop.
Sie aktualisiert den Status; sie führt keine tägliche KI-Entwicklung aus.

Der Status-Worker liefert HTML und JSON ausschließlich nach einer vom Cloudflare-
Runtime bestätigten Access-Identität und genauem Eigentümerabgleich. Fehlende
Konfiguration oder Identität sperrt die Auslieferung. Keine Static Assets,
Datenbank, Besucherprofile oder private DOKU-Dateien werden eingebunden.
Der separate Worker ist veröffentlicht. Access schützt sämtlichen Traffic mit
einer Allow-Regel ausschließlich für den Eigentümer; der zusätzliche genaue
Identitätsabgleich bleibt aktiv. Erfolgreiche Eigentümeranmeldung über Cloudflare
und vollständige Anzeige in Safari beobachtet. Vor Access waren sechs anonyme/
gefälschte Aufrufe mit 403 gesperrt, danach führten dieselben sechs zur Anmeldung
(302). 15 Unit-/Daten-/Drift-/Zugangstests bestanden; UI bei 320/390/1280 px,
verdoppelte Schrift, axe ohne schwere Befunde und Wrangler-Bundleprüfung bestanden.
Luna-Implementierungen für Daten/Renderer und unabhängiger Astra-Review eingesetzt.
Review-Funde behoben: Status-Driftkontrolle und main-Push-Trigger ohne Pfadfilter,
damit ein neuerer fachfremder Commit die einzige Veröffentlichung nicht unterdrückt.
Native A2b-/B4-Abnahme, Keychain und Store-Freigabe bleiben offen. Der neue
GitHub-Ablauf und sein tatsächliches Ergebnis folgen nach Übernahme; die bisher
veröffentlichte Erstausgabe ist noch als lokale Vorschau gekennzeichnet.

Hannes bestätigt am 16.11.: Die kostenpflichtige Apple-Developer-Mitgliedschaft
ist noch nicht eingerichtet. A1 bleibt offen; Personal-Team-Testbuilds sind
kein TestFlight-/App-Store-Zugang.


Der erste Portal-PR-Lauf fand unter Linux bei 320 px und 200-%-Schrift einen
horizontalen Überlauf. Lokal mit Arial reproduziert: Das nicht umbrechende
Zuständigkeitslabel „Hannes + Entwicklung“ war zu breit. Es darf jetzt innerhalb
seiner Spalte umbrechen. Der UI-Test prüft zusätzlich diese Schrift-Fallback-
Variante und nennt bei Überläufen die betroffenen Elemente. Das ist eine echte
Darstellungskorrektur; der Test wurde nicht abgeschwächt.


## Projektportal: automatische Veröffentlichung nachgewiesen (16.11.2026, Codex)

[PR #55](https://github.com/hhGrotDev95/Realm/pull/55) ist nach vollständig grüner
[PR-CI](https://github.com/hhGrotDev95/Realm/actions/runs/43889887632) und
[Portal-Prüfung](https://github.com/hhGrotDev95/Realm/actions/runs/43889887693)
in `main` übernommen (`0ab654d8`). Der folgende automatische
[Portal-Lauf 43891577824](https://github.com/hhGrotDev95/Realm/actions/runs/43891577824)
bestand einschließlich echter Veröffentlichung und sechs anonymen/gefälschten
Zugriffsprüfungen. Cloudflare-Version `83352637-2e2a-42cf-9613-b396be513bc1`.
Die Statusseite steht unter <https://realm-project-status.heidlhannes95.workers.dev>.
Nach Neuladen zeigte Safari unter bestehender Eigentümeranmeldung ausdrücklich
`Commit 0ab654d8`, keine lokale Vorschau; der automatische Inhalt ist damit im
Browser beobachtet.
Eigentümeranmeldung über Cloudflare ist belegt; Zugang ausschließlich für den
Eigentümer, öffentliche Festival-App unabhängig davon.

15 Portal-Unitprüfungen und vier UI-Varianten bestehen. Der Nachtrag ändert nur
Dokumentation und kuratierte Statusdaten; Anwendung, Backend, Access-Code und
Workflow bleiben unverändert. Er wird über einen geprüften Dokumentations-PR
veröffentlicht und verwendet danach dieselbe automatische Portal-Pipeline.
Quellcommit und Erzeugungsdatum sind auf der Seite ablesbar; das fachliche
Prüfdatum bleibt getrennt. Persönliche Kontodaten und Gerätebelege bleiben in DOKU.

Hannes bestätigt Claude-Zeitplan deaktiviert und bezahlte Apple-Mitgliedschaft
noch nicht eingerichtet. Kein neuer täglicher KI-Lauf, keine neue API-Abrechnung,
keine zusätzliche iPhone-Installation. 3/17 Freigabepunkte; Novembertermine
gefährdet. Nächster Entwicklungsschritt: sichere native Sitzung/Keychain mit
Logout, Profilwechsel und Neustart; Hannes klärt parallel Apple-Konto und
Betreiber-/Rechtsangaben. A2b/B4 und Store-Freigabe bleiben offen.

## A2b: Keychain und sichere Sitzungswechsel (16.11.2026, Codex)

Auf Nutzerauftrag folgt auf das abgeschlossene Tastaturpaket die native Sitzung. Branch `codex/realm-native-session`, Basis `95975e7`. Besucher-Token und Wiederherstellungscode wandern vor dem ersten App-Store-Mount in die gerätegebundene iOS-Keychain. Der native Webspeicher behält nur Sitzungskennungen; datenerhaltende Migration, Aliasbehandlung, Journal/Revision und explizite Abmeldemarkierungen sichern Prozessabbrüche ab. Authentifizierungswechsel sperren zwischenzeitliche Bedien-/Hintergrundschreibvorgänge und brechen alte Anfragen ab. Eigener Logout mit serverseitigem Widerruf, Wiederherstellung gleicher Identität mit erhaltener Outbox, keine Übertragung privater Daten oder Rückzugsentscheidungen auf andere Profile. Endgültige Löschung bleibt separat; unsichere Serverantworten bieten ausdrücklich nur bestätigte Gerätebereinigung an. Details: [NATIVE_SESSION.md](docs/NATIVE_SESSION.md).

**Bisher geprüft:** App-/Worker-Typprüfung, vollständige Unit-/Native-Guards, 16 gezielte Vault- und 7 Löschtests, 44 API-Tests sowie Migrationen (4 alte + 17 neue) bestanden. Fünf Chat-/Tastaturfälle und 18 Browser-Smoke-Fälle bestanden. Unabhängiger Astra-Review: keine verbleibenden Befunde nach Korrekturen. Explorations-/Rechercheagenten prüften bestehende Identitätswege und native APIs; begrenzte Luna-Arbeitspakete lieferten Oberfläche/Übersetzungen und Tests. Alle 30 Live-Szenarien im unveränderlichen Snapshot und die neue Browser-Sitzungssuite mit nativer Bridge-/API-Simulation bestehen; die Barrierefreiheitsprüfung läuft noch. Frühe Live-Läufe wurden durch Änderungen am laufenden Vite-Entwicklungsserver unterbrochen; der abschließende Lauf verwendet einen unveränderlichen Quellsnapshot.

**Gerät:** Build 5 (Realm 1.0) mit unveränderter Bundle-ID/Signierungsidentität erstellt, Signatur und alle 53 Webdateien verglichen, installiert und gestartet. Opt-in-Diagnose beobachtet Keychain `read-present`, ein Profil/Sitzungsmarker, null Web-Tokens/-Recovery-Codes, zwei Favoriten, leere Outbox. Hannes bestätigt vorhandenen Namen, Crew und Favoriten. Das ist kein Nachweis der gesamten Sitzungsstrecke; Der anschließende Offline-Prozessneustart liest die Keychain erneut; dieselben Zähler bleiben erhalten. Hannes bestätigt Profil/Crew/Favoriten und Bedienbarkeit auch offline. Recovery-Code laut Nutzer sicher verfügbar. Abmeldung/Wiederherstellung und Profilwechsel folgen nach Veröffentlichung des Serverteils. Keine vollständige App-Speicherkopie, keine Credentials/Chattexte in Diagnose oder Repo. Native Buildmetadaten nennen die Basis plus lokale Änderungen; private Hashbelege binden den tatsächlichen App-Quellstand.

**Apple:** Hannes meldet die Mitgliedschaft jetzt als eingerichtet. App Store Connect verlangt laut seiner Rückmeldung die Bestätigung aktualisierter Bedingungen; Anleitung zur Bestätigung durch den Kontoinhaber gegeben. Nutzbarer Store-Zugang, Team-/öffentliche Entwickleridentität und TestFlight sind noch nicht abgenommen. A1/A2b/B4 bleiben offen; der Fortschrittsbalken bleibt ehrlich bei 3/17 Gates.

**Veröffentlichung:** Änderungen lokal; PR, finaler CI-/Merge- und Portal-Deploy-Nachweis folgen nach den laufenden Prüfungen. Öffentliche Statusdaten und private DOKU werden mit den tatsächlichen Ergebnissen gepflegt. Kein täglicher KI-Lauf oder zusätzlicher kostenpflichtiger Dienst eingerichtet.

**Nächster Schritt:** aktuelle Geräte-Sitzungsstrecke abschließen, erst danach die weiteren A2b-Grenzen bearbeiten. Die bereits am 13.11. bestätigten Tastatur-/Schriftgrößenfälle werden nicht pauschal neu begonnen.

## A2b-Sitzungsprüfung abgeschlossen und veröffentlicht (16.11.2026, Codex)

**Ergebnis:** Das beauftragte Sitzungs-Teilpaket ist auf Realm 1.0/Build 5 am iPhone 17 Pro Max geprüft. [PR #57](https://github.com/hhGrotDev95/Realm/pull/57) ist nach unabhängigem Review und grüner Head-CI zusammengeführt; gemeinsamer Quellstand `ef7383846bf3d22992815ec99b232a3e991450c1`. Der saubere geprüfte PR-Commit `d89c643b3457e615f775edb286c7beabf72020de` wurde für den Gerätetest gezielt in Staging veröffentlicht (Worker-Version `67642d90-a3f1-42bc-a9b0-f19a987aadff`). Keine Datenbankmigration. Die spätere main-Pipeline veröffentlicht denselben Anwendungscode mit aktualisiertem Commitnachweis; `/development` bleibt die Quelle für den tatsächlich ausgelieferten Stand.

**Gerätenachweise:**

- Datenerhaltendes Upgrade mit gleicher App-/Signierungsidentität; Signatur und 53 gebündelte Webdateien geprüft. Hannes bestätigt bisherigen Namen, Crew und beide Favoriten.
- Offline-Prozessneustart bei vom Nutzer bestätigtem Flugmodus/WLAN aus: Keychain erneut gelesen, Profil/Crew/Favoriten und Bedienbarkeit laut Nutzer erhalten.
- Separates Testprofil B privat im Browser erzeugt und per Code in der nativen App wiederhergestellt: Nutzer bestätigt eigenen Namen ohne bisherige Crew/Favoriten, auch nach erneutem Prozessneustart. Rückkehr mit Code A bringt ursprüngliches Profil, Crew und beide Favoriten zurück. Auf den Verlust lokaler Pins/Erinnerungen/Einstellungen beim Besitzerwechsel wurde vorher hingewiesen.
- Online abgemeldet; Nutzer bestätigt Abmeldestatus bei erhaltenen Favoriten. Nach Prozessneustart weiter abgemeldet, keine automatische Wiederanmeldung. Anschließende Wiederherstellung mit Code A laut Nutzer vollständig und bedienbar. Ursprüngliches Profil ist am Ende wieder aktiv.
- Die eingeschränkte native Diagnose bestätigt bei allen erfassten Zuständen **null Web-Tokens und null Recovery-Codes im Webspeicher**, Keychain-Lese-/Schreibereignisse, Sitzungsmarker `1 → 0 → 1`, Abmeldestatus `0 → 1 → 0`, Favoriten `2 → 0 (B) → 2 (A)` und leere Outbox. Keine Codes, Tokens, Profilkennungen oder Chatinhalte in Logs/Doku. Der genaue alte Bearer wurde auf dem echten Gerät nicht extrahiert oder erneut gegen den Server getestet; dessen Widerrufsvertrag ist durch API-Tests abgesichert.

**Prüfungen:** App-/Worker-Typprüfung und gesamte Unit-/Native-Suite bestanden; 16 Vault- und 7 Löschfehlerchecks; native Browser-Sitzungssuite mit isolierter Bridge/API bestanden. 44 API-Tests und Migrationen (4 alte + 17 neue), 30 lokale Mehrbenutzer-Szenarien, 18 Smoke-Fälle, fünf Chat-/Tastaturfälle sowie 17 Barrierefreiheitsansichten ohne schwerwiegende Befunde bestanden. Der abschließende Live-Snapshot wurde byteweise mit allen aktuellen `src`-Dateien verglichen. Head-CI [43899464857](https://github.com/hhGrotDev95/Realm/actions/runs/43899464857) mit Web, API, Firefox, WebKit und Live einschließlich neuer Sitzungssuite grün. Portal: 15 Unit-/Zugriffsprüfungen und vier Bildschirm-/Schriftvarianten bestanden; Portal-CI [43899508755](https://github.com/hhGrotDev95/Realm/actions/runs/43899508755) grün. Öffentliche Staging-Buildinfo entspricht `d89c643`, `dirty: false`; zwölf CORS-Fälle einschließlich nativer Origin bestanden. Der erste reine urllib-Abruf wurde mit 403 abgewiesen; curl lieferte die erwartete Buildinfo, der finale CORS-Nachweis verwendet curl.

**Veröffentlichung und Pflege:** Der Code ist gemergt, Staging aktualisiert. Portal-Automatik [43901327913](https://github.com/hhGrotDev95/Realm/actions/runs/43901327913) hat den ersten integrierten Stand erfolgreich veröffentlicht. Dieser reine Dokumentationsnachtrag auf `codex/realm-session-evidence` ergänzt die erst danach abgeschlossenen Gerätefälle; sein Merge aktualisiert das Portal erneut. Finale CI-/Deploy-IDs und private Diagnosebelege stehen zusätzlich in der persönlichen DOKU. Die öffentliche Dokumentation enthält keine private DOKU oder Zugangsdaten. Build 5 bleibt das tatsächlich installierte Artefakt; kein TestFlight-/Store-Release.

**Grenzen und nächste Schritte:** Ein iPhone, aktuelle installierte App, keine Neuinstallation, kein physischer Gerätewechsel und keine vollständige Last-/B4-Abnahme. Die Fehler-/Crash- und Reinstallfälle der Speichergrenze sind synthetisch geprüft. A2b bleibt wegen Teilen/Clipboard, Kalenderexport, Universal Links und nativen Erinnerungen offen; diese Teilstrecken jetzt priorisieren. Apple-Mitgliedschaft laut Nutzer eingerichtet, App Store Connect fordert noch aktualisierte Bedingungen. Der Kontoinhaber muss sie bestätigen; nutzbarer Store-Zugang, Team und öffentliche Store-Identität bleiben A1-Nachweise. Fortschritt weiterhin 3/17 vollständige Freigabepunkte, nicht Anteil fertiger App-Funktionen.

## A2b: Teilen und Clipboard auf dem iPhone (17.11.2026, Codex)

**Änderung:** Der Geräte-Vergleich bestätigte, dass Build 5 bereits das iOS-Teilen-Menü öffnet. Die Codeprüfung fand dennoch falsche Erfolgsmeldungen bei fehlender/abgewiesener Zwischenablage. `sharing.ts` und `useSharing.ts` vereinheitlichen Ergebnisbehandlung und laufende Aktionen: Kopiert-Meldung erst nach erfolgreichem Schreiben; Abbruch bleibt still und löst kein automatisches Kopieren aus; echte Fehler erscheinen übersetzt. Home verwendet wie Crew das Teilen-Menü; Einladungstext und URL werden ohne doppelte URL übergeben. Wrapped verwendet dieselbe Grenze, Recovery-Codes ausschließlich den Kopierweg. Keine neuen Plugins, Berechtigungen, Backend- oder Keychain-Änderungen. [Vertrag und Grenzen](docs/SHARING.md).

**Gerät:** Realm 1.0 Build 6 mit unveränderter Bundle-/Signierungsidentität gebaut und datenerhaltend installiert. Signatur und 53 gebündelte Webdateien stimmen überein. Nutzer bestätigt Crew- und Home-Teilen-Menü, Abbrechen ohne falsche Meldung/Bedienverlust, genau einen vollständigen öffentlichen Einladungslink mit Festival und Crew-Code sowie korrekte Festival-/Einladungsansicht im privaten Safari-Tab. Recovery-Code per Kopieren laut Nutzer vollständig im eigenen Passwortmanager verglichen; keine Codes, Einladungslinks oder Zwischenablageinhalte erfasst. Auch offline funktionieren Teilen-Menü und Linkkopie laut Nutzer. Wrapped kopiert den vorhandenen kurzen Rückblicktext korrekt; Netz und ursprüngliche Zeiteinstellung sind ausdrücklich wiederhergestellt. Der vorhandene Text-/Link-Teilumfang ist damit auf diesem iPhone geprüft. Buildmetadaten benennen Basis `afb4dc26` plus lokale Änderungen; private Quellhashbelege binden den tatsächlichen App-Inhalt.

**Prüfungen:** App-Typprüfung, gesamte Unit-/Import-/Native-Suite einschließlich acht neuer Sharing-Fälle bestanden; sieben Browserfälle mit synthetischen APIs in Brave, 18 Smoke-, fünf Chat-/Tastaturfälle und 17 Barrierefreiheitsansichten ohne schwere Befunde bestanden. Lokales WebKit fehlt; die neue Sharing-Suite ist für Chromium, Firefox und WebKit in CI eingebunden. Unabhängiger Astra-Review der Implementierung und Test-/CI-Ergänzung ohne offene Befunde. Luna-Exploration und Recherche prüften Aufrufstellen und Plattformoptionen; ein begrenzter Luna-Arbeitsschritt lieferte Unit-/Browserfälle. Browser-Mocks ersetzen keine OS-Geräteabnahme. Der Portaltest für unveränderte fachliche Prüfdaten hatte das Datum der echten Statusdatei fest auf 16.11. erwartet; seine Fixture setzt jetzt explizit ein altes Prüfdatum und einen anderen Erzeugungszeitpunkt, damit tägliche Aktualisierungen korrekt testbar bleiben. Portal-Unitprüfungen erneut bestanden.

**CI-Nachtrag:** Push-Lauf 44035404037 bestand Web, API, Firefox und WebKit, blieb aber im bestehenden Sitzungs-Browsertest vor der Abmeldebestätigung hängen. Der parallele PR-Lauf bestand dieselbe Stelle. Ursache im Test: ein auf 60 ms beschleunigter Standorttimer erzeugte bereits vor dem Klick wieder eine wartende Änderung und konnte den Abmelden-Knopf sperren. Die Fixture wartet jetzt den ersten Versand ab, hält den Keychain-Schreibvorgang mit einem expliziten Gate offen und löst den gespeicherten Timer gezielt während dieser Sperre aus. Der vollständige Sitzungs-Browsertest bestand nach der Timerkorrektur zweimal in Brave; die abschließende Fassung mit begrenzter Wartezeit, garantiert freigegebenem Gate sowie Prüfungen von Speicherung und Standort-API-Verkehr bestand erneut. Anwendung/Build 6 bleiben bytegleich; keine erneute Geräteinstallation nötig. Die neue CI prüft diese gezielte Testkorrektur nochmals.

**Veröffentlichung:** Anwendung, Tests und Dokumentation werden gemeinsam über den geprüften PR und die vorhandenen main-Pipelines veröffentlicht. Der native Build 6 ist ein eigenes installiertes Artefakt; Git-/Dokumentationscommits installieren keine neue App. Vor Veröffentlichung lieferte öffentliches Web-Staging noch `afb4dc26974786e1909c6dcf2f05f9e3122230c4`, sauber. Aktuelle Commit-/CI-/Deploy-Belege stehen in der persönlichen DOKU; `/development` zeigt die tatsächliche Web-Auslieferung. Portalpflege umfasst Releaseplan, diese Übergabe und `PROJECT_STATUS.json`; private DOKU bleibt außerhalb des Repositories.

**Grenzen und nächster Schritt:** Kalenderexport auf dem iPhone prüfen, danach Universal Links und native Erinnerungen. Hannes wünscht zusätzlich Wrapped-Bilder für WhatsApp/Social Media (einzelne Seiten oder Abschlusskarte). Diese Funktion ist noch nicht implementiert; empfohlen ist zuerst eine Zusammenfassungskarte nach den verbleibenden A2b-Grundlagen. E1 und Portal halten den Wunsch offen fest. Keine Nachricht an Dritte versendet, kein beliebiges Empfangsziel und kein zweites iPhone geprüft. Keine neue Sitzungs-/Neuinstallationsabnahme. A2b/B4, Apple-Konto-Nutzbarkeit und Store-Freigabe bleiben offen; 3/17 vollständige Gates. Zu Apples aktualisierten Bedingungen liegt keine neue Nutzerbestätigung vor.

## A2b: Kalenderexport im Code vorbereitet (02.12.2026, Codex)

**Auftrag und Ergebnis:** Heute ausdrücklich nur Code und Vorbereitung. Auf
`codex/realm-calendar-prep`, Basis `aca4ff48`, werden Plan und Einzelact als
Kalenderdatei exportiert. Die bisherige Ausgabe verwendete frei interpretierbare
Ortszeiten und maskierte Semikolons nicht korrekt. Jetzt bindet der Export
Beginn/Ende an die Festivalzeitzone und liefert UTC-Zeitpunkte, einschließlich
Nacht-/Monatswechsel. Ungültige Daten, leere Exporte sowie nicht vorhandene oder
mehrdeutige Sommerzeit-Uhrzeiten werden abgewiesen. Text- und UID-Werte können keine
zusätzlichen ICS-Zeilen einschleusen; UTF-8-Faltung und stabile IDs bleiben erhalten.

Die iOS-Bridge `RealmCalendarExport` übergibt eine begrenzte temporäre `.ics`-Datei
an `UIActivityViewController`. Kein Kalenderzugriff, kein direktes Schreiben in
Kalender und keine neue Paketabhängigkeit. Dialogabbruch bleibt still, echte Fehler
werden übersetzt gemeldet, laufende Exporte gegen Mehrfachklicks gesperrt. Der Browser
startet weiterhin einen Download. Keine Meldung behauptet einen abgeschlossenen
Import. Exportdateien sind Momentaufnahmen ohne automatische Aktualisierung;
Duplikatbehandlung und Übernahme der enthaltenen Erinnerung liegen beim Importziel.
Details und konkreter Geräteablauf: [CALENDAR_EXPORT.md](docs/CALENDAR_EXPORT.md).

**Prüfstand:** App-Typprüfung, vollständige Unit-/Import-/Native-Suite,
Web-Build und `ios:sync` bestanden. Sieben Kalender-Browserfälle in Brave bestehen:
Plan und Einzelact, Dateiinhalt in fremder Gerätezeitzone, native Übergabe/Abbruch/
Fehler/fehlende Bridge, Mehrfachklicks, Offline und englische Rückmeldung. Die native
Bridge ist dabei simuliert. Auch erneuter Versuch nach Fehler bestanden. Alle 18
Smoke-Fälle und 17 Barrierefreiheitsansichten ohne schwere Befunde bestanden.
Generischer, unsignierter Xcode-Debug-Build einschließlich abschließender
Präsentationsschutzprüfung erfolgreich (`CODE_SIGNING_ALLOWED=NO`). Portal-Build
und 15 Unit-/Drift-/Zugangsprüfungen sowie vier UI-/Schriftvarianten bestanden.
Alle 53 Webdateien stimmen in Ausgabe, nativem Quellbundle und gebauter App
byteweise überein. `git diff --check` bestanden.
Lokales Firefox/WebKit und Worker-/Live-Suite wurden in diesem Paket nicht
wiederholt; Backend unverändert. Die Kalender-Browsersuite ist zusätzlich in den
vorhandenen Chromium-/Firefox-/WebKit-CI-Jobs eingebunden. Der erste lokale
Browserstart war durch den Sandbox-Portschutz gesperrt; nach regulärer Freigabe
bestanden die Tests.

**Review und Grenzen:** Luna-Arbeitspakete für ICS und Swift-Bridge abgeschlossen;
Exploration/Recherche aus der Vorbereitung berücksichtigt. Der unabhängige
Astra-Review-Agent wurde durch ein Nutzungslimit beendet, ohne ein Reviewresultat
zu liefern. Integrationsprüfung durch den Hauptagenten erfolgt; unabhängiger Review
bleibt vor Übernahme offen. Kein iPhone angeschlossen oder installiert, keine
Signierung, kein Kalenderimport und keine neue A2b-/B4-Abnahme. Build 6 vom
17. November bleibt der zuletzt installierte und geprüfte Stand.

**Statuspflege und nächste Schritte:** Releaseplan und Portalzusammenfassung
halten die verstrichenen November-Prüf-/Betatermine und offenen Voraussetzungen
fest; weiterhin 3/17 vollständige Gates. Keine neue Apple-/Betreiberentscheidung.
Das Quellpaket wird über einen PR-Entwurf zur Prüfung bereitgestellt;
kein Merge, Staging-/Portal-Deploy oder Store-Release in diesem Paket. Nach Review
einen neuen signierten Testbuild vorbereiten und Systemdialog, Abbruch, Offline,
Nachtzeiten sowie tatsächlichen Import am iPhone prüfen. Erst danach Universal
Links und native Erinnerungen; Wrapped-Bilder bleiben nachrangig.


## Apple-Zugang geprüft und iPhone-Build 7 installiert (02.12.2026, Codex)

**Auftrag und Ergebnis:** Nach der Codevorbereitung meldet Hannes den Apple-Zugang
als wieder nutzbar und verbindet sein iPhone. App Store Connect ist in Safari
angemeldet; App-Liste leer, Neue-App-Dialog erreichbar und die bestehende Bundle-ID
`app.realm.festival` auswählbar. Kein App-Eintrag erstellt, kein Build hochgeladen
und keine Vereinbarung akzeptiert. Der angezeigte EU-Händlerstatus sowie
öffentliche Betreiberidentität und Distributionsbereitschaft bleiben offen.
[App-Eintrag und TestFlight-Ablauf](docs/APP_STORE_CONNECT.md) sind dokumentiert.

**Build und Installation:** `ios:sync` aus sauberem `c5455503` bestanden. Realm 1.0
Build 7 mit vorhandenem Realm-Team/Development-Profil signiert, Signatur geprüft,
Gerät im Profil bestätigt und alle 53 Webdateien bytegleich in Ausgabe, Quellbundle
und App. Installation als Update über Build 6 und normaler Start per `devicectl`
erfolgreich; separate Geräteabfrage bestätigt Build 7. iPhone 17 Pro Max läuft
inzwischen mit iOS 27.3 Beta. Kein Löschen der App oder Auslesen privater
Kalendereinträge. Profil-/Favoritenerhalt ist inzwischen von Hannes bestätigt.
Der erste Buildversuch scheiterte am manuell gewählten Signiermodus für ein
Xcode-verwaltetes Profil; mit automatischer Signierung und unverändert vorhandenem
Profil bestand der Build. Keine neue Signierungsidentität eingerichtet.

**Review und Grenzen:** Der diesmal erfolgreich abgeschlossene unabhängige
Astra-Review von `aca4ff48..c5455503` enthält keine Befunde. ICS-/Exporttransporttests
und `git diff --check` wurden dabei erneut bestanden. Der vorherige Review-Ausfall
ist damit behoben. Die fünf CI-Jobs auf Kalendercode `c5455503` sind grün
([Lauf 46930525655](https://github.com/hhGrotDev95/Realm/actions/runs/46930525655)).
Luna hat den TestFlight-Leitfaden vorbereitet; Integration und Geräteoperationen
beim Hauptagenten. Hannes bestätigt Einzelact-Systemmenü, stillen Abbruch und
Wiederöffnung. Unter den Zielen findet er nur „In Dateien sichern“ oder anderes
Teilen, kein Kalender/Hinzufügen. Die Dateiübergabe ist damit teilweise geprüft,
aber kein direkter Import verfügbar. Planexport, Offline und tatsächlicher Import
bleiben offen. Installation/Start schließen A2b/B4 nicht ab.

**Status und nächste Schritte:** Auf `codex/realm-calendar-prep`/offenem
[PR #60](https://github.com/hhGrotDev95/Realm/pull/60); Dokumentationsnachtrag zur Veröffentlichung im bestehenden PR vorbereitet.
Keine Zusammenführung, kein Staging-/Portal-Deploy oder Store-Upload.
Releaseplan, Kalender-/iPhone-Leitfaden und Portalzusammenfassung aktualisiert;
Portal-Build, alle 15 Portaltests und `git diff --check` bestanden. Weitere
App-Suites nach diesem reinen Dokumentationsnachtrag nicht erneut ausgeführt;
weiterhin 3/17 vollständige Gates. Als nächster Codeschritt einen direkten nativen
Importweg prüfen und ergänzen; anschließend kontrollierter Import in einen
Testkalender sowie Planexport und Offline-Prüfung.
App-Record und signiertes Release-Archiv für interne TestFlight-Verteilung sind
separate nächste Schritte; Development-Build 7 belegt keinen TestFlight-Upload.


## Nativer Kalendereditor und TestFlight-Vorbereitung (02.12.2026, Codex)

- Nutzerauftrag: Weiterentwicklung mit Astra-Orchestrator, virtuelle Xcode-Tests und künftige Geräteverteilung über App Store Connect/TestFlight; kein weiterer USB-Gerätebuild. Der anschließende interne Upload einschließlich Distributionssignierung wurde ausdrücklich freigegeben.
- Ergänzt: zusätzlicher Einzelact-Editor über EventKitUI ab iOS 17, gemeinsamer UTC/Zeitresolver mit ICS, strikte native Payloadgrenzen, stille Abbrüche, bestätigtes Speichern, Fehler-/Wiederholungsweg und gemeinsame native Präsentationssperre. Deutscher/englischer Button und Hinweis; Dateiexport bleibt verfügbar. Planweitergabe bleibt eine Datei, spätere Änderungen werden nicht synchronisiert.
- Buildnummer 8, App-Privacy-Manifest für den belegten FileTimestamp-Grund C617.1, in Xcode-Ressourcen eingebunden. Keine Kalender-Leseberechtigung angefordert. Simulator-Kompilierung mit Xcode 27.2 erfolgreich; gebautes Bundle Version 1.0/8, Deployment-Target 16.4, Manifest vorhanden, keine Kalender-Berechtigungskeys.
- Sauberer Implementierungscommit `805a7eb8`; native Assets erneut daraus gebaut und synchronisiert. Release-Archiv mit vorhandenem automatisch ausgewähltem Development-Profil bestanden, `codesign --verify --deep --strict` erfolgreich und alle 53 Webdateien identisch. Der erste Archivversuch mit manuell ausgewähltem Xcode-Profil wurde von Xcode abgewiesen; automatische Auswahl des bestehenden Profils löste dies ohne Geräteänderung.
- App Store Connect: Realm-App-Eintrag angelegt (iOS, Deutsch, vorhandene Bundle-ID, SKU realm-ios). Version 1.0 in Vorbereitung. Nach ausdrücklicher Nutzerfreigabe automatische Distributionssignierung und Upload mit `testFlightInternalTestingOnly=true` erfolgreich: Xcode meldet „Uploaded package is processing“ und „EXPORT SUCCEEDED“. Keine neue Vereinbarung, keine externe Testverteilung, keine öffentliche Einreichung und kein Backend-Deploy. Die Browser-Bedienungsschnittstelle lief wiederholt in Timeouts. Hannes meldete zunächst fehlende Export-Compliance und nach Beantwortung der Verschlüsselungsfrage „Bereit zum Testen“. Hannes bestätigte danach „Build 8 installiert“ über TestFlight und „Alles klappt, Daten erhalten“ für Profil/Favoriten, Titel/Datum/Uhrzeit im Einzelact-Editor, Abbrechen und Wiederöffnung ohne Fehler. Speichern war ausdrücklich nicht Teil dieses Tests. Die fokussierte technische Inventur fand nur System-HTTPS/Keychain, SHA-256 über Web Crypto/Apple CommonCrypto und Zufallsfunktionen; keine zusätzliche Kryptobibliothek.
- Aktuelle Prüfungen bestanden: TypeScript/Webbuild, `test:native` einschließlich neuer Payload-/Editorfälle, ICS-Tests, 603 Übersetzungen, native Asset-Build/Sync, 17 Kalender-Browserfälle mit simulierter Bridge in Chromium, 18 Chromium-Smoke-Abläufe, Owner-Build und 15 Owner-Tests, `git diff --check`. Browser-Tests belegen weder EventKitUI noch tatsächlich gespeicherte Termine.
- Firefox/WebKit bleiben für diesen Commit offen: passende lokale Playwright-Browser fehlten, offizieller Download kam bei der Extraktion nicht zuverlässig zum Ende; ein WebKit-Versuch scheiterte bereits am Preview-Start. Nicht als Produktfehler oder grüner Test ausweisen. Die fünf grünen Jobs des Vorgänger-Commits `c5455503` ersetzen keinen CI-Nachweis für `805a7eb8`; für diesen wurde bislang kein neuer GitHub-Lauf beobachtet.
- Native Laufzeit: offizielle iOS-27.2-Laufzeit (24B8117) installiert, eigene QA-Instanz erstellt und Build 8 installiert. App-Start scheiterte am Simulatordienst mit `NSMachErrorDomain -308 (ipc/mig) server died`; ein isolierter XCUITest-Harness kompiliert, sein erster Start scheiterte ebenfalls vor den UI-Assertions. Nach gezieltem Neustart startete der App-Prozess direkt, anschließend auch der XCUITest-Runner. Der UI-Test hing jedoch beim App-Start vor der ersten abgeschlossenen Assertion. Nach begrenzter Wartefrist wurde nur dieser Testlauf beendet und die QA-Instanz heruntergefahren; beide XCResult-Verzeichnisse sind unvollständig, kein Simulator-UI-Test gilt als bestanden. Die getrennte Nutzerrückmeldung bestätigt Editor/Abbruch/Wiederöffnung auf dem echten iPhone. Speichern und der iOS16.4-Runtimepfad bleiben offen. Kein privater Kalender wurde gelesen oder beschrieben.
- Delegation: zwei Worker für Swift und Payload/Tests, Recherche zu Apple/Privacy, unabhängiger Review, getrennte Browser-/Simulator-Tester und lokale Builddiagnose. Review ohne Implementierungsbefund; ein neuer Missing-Bridge-Browsertest wartete auf einen nie aufgerufenen nativen Handler und wurde korrigiert. Lokale langsame Abhängigkeitsreads wurden gezielt aufgewärmt; keine Paketversion geändert.
- Nach erfolgreicher manuell bestätigter Export-Compliance ist `ITSAppUsesNonExemptEncryption=false` für künftige Builds vorbereitet; der hochgeladene Build 8 stammt unverändert aus `805a7eb8`. Der nächste Upload muss eine höhere Buildnummer verwenden und bei neuen SDKs/Kryptofunktionen die Einstufung erneut prüfen.
- Umfang: Kalender-TS/Swift, Act-Ansicht und Übersetzungen, fokussierte Tests, Xcode-Ressource/Buildnummer, Kalender-/Simulator-/Connect-Dokumentation und Portalstatus. Branch `codex/realm-calendar-prep`, Basis `origin/main` `aca4ff48`, ungemergte Vorgänger erhalten. Code `805a7eb8` in offenem Entwurfs-PR #60, kein Merge/Deploy. Native Quell-/Archivbelege und das Archiv selbst privat außerhalb des öffentlichen Repositorys aufbewahrt. Build 8 ist damit der bestätigte iPhone-Stand über TestFlight.
- Nächste Schritte: nach dem bestätigten TestFlight-Einstieg tatsächliches Kalenderspeichern in einem bewusst gewählten Testkalender, Plan-Datei und Offline testen; Universal Links und native Erinnerungen folgen. A1/A2b/B4/B5 und Store-Gates bleiben offen; 3/17 Freigabepunkte unverändert.

## Kalender-Nachprüfung und aktueller CI-Nachweis (02.12.2026, Codex)

- **Neue CI-Evidenz für Quellcommit `ec62a60a24c8e76a2351df6cba9f995c58b6f595` (Kalenderänderung `805a7eb8`):** Push-Lauf [46952889816](https://github.com/hhGrotDev95/Realm/actions/runs/46952889816) und PR-Lauf [46952173982](https://github.com/hhGrotDev95/Realm/actions/runs/46952173982) bestanden. Alle fünf PR-Jobs sind grün: Web, API, Browser Firefox, Browser WebKit und Live. Kalenderfälle bestanden in allen drei Browserengines (Chromium, Firefox, WebKit), außerdem Smoke-, Chat- und Sharing-Prüfungen. Owner-PR-Lauf [46952173968](https://github.com/hhGrotDev95/Realm/actions/runs/46952173968) bestand Build, Tests, UI und Bundle; Deploy wurde übersprungen.
- Diese Browserläufe prüfen die Web-/Bridge-Fälle und belegen keine native EventKit-Oberfläche oder gespeicherten Termine. Lokale Firefox-/WebKit-Diagnosen kamen wegen fehlender Playwright-Executables nicht bis zu Assertions; daraus ist kein Produktfehler ableitbar; es gab keinen Downloadversuch. Der frühere Simulatorstart-/UI-Ausfall bleibt bestehen; Simulator-UI und iOS-16.4-Laufzeit bleiben unbestätigt.
- Hannes bestätigte Build 8 über TestFlight installiert, Profildaten/Favoriten erhalten sowie Kalendereditor mit Angaben, Abbruch und Wiederöffnung. Anschließend bestätigt er nach Speichern und Kontrolle in Apple Kalender „Termin gespeichert, Angaben stimmen“ (Titel, Datum und Uhrzeit). Damit ist das tatsächliche Einzelact-Speichern als Nutzerbefund belegt; keine automatisierte Auslesung. Nach Flugmodus/WLAN aus und App-Neuöffnung bestätigt er außerdem „Beides klappt, Netz wieder an“ für einen zweiten gespeicherten Test-Act und den Plan-Dateiexport über „In Dateien sichern“ als `.ics`; Netzwerk wiederhergestellt. Das Kalender-Teilpaket ist damit als Nutzerbefund abgeschlossen, nicht jedoch Alarmzustellung oder Mehrfachimport/Abgleich der Plan-Datei. A1/A2b/B4/B5 und Store-Gates bleiben offen; kein Gate-Wechsel, weiterhin 3/17.
- Releaseplan, App-Store-Connect-, Kalenderexport-, iPhone-Integrations- und Statusdokumente nachgeführt. Branch `codex/realm-calendar-prep`; aktueller `main` bleibt `aca4ff48`, PR #60 ist weiterhin offen und als Entwurf markiert. Nur Dokumentation geändert; kein Merge, Deploy, neuer Build oder Upload. `npm run build:owner`, alle 15 Tests mit `npm run test:owner` und `git diff --check` bestanden nach dem Speichernachtrag. Unabhängiger Dokumentationsreview fand einen veralteten TestFlight-Satz im November-Meilenstein und nach den Rückmeldungen zwei überholte Kalenderstatusfelder; korrigiert, der verpasste Termin bleibt korrekt bestehen.
- **Nächster Schritt:** Universal Links mit festem Host, Domain-Zuordnung und Einstieg in das richtige Festival vorbereiten; Crew-Beitritt bleibt eine bewusste Aktion. Keine Testergebnisse aus Browser-Bridge-CI als native Geräteabnahme werten.


## Native Einladungslinks und Festivalwechsel (02.12.2026, Codex)

- **Umfang:** Universal-Link-Einstieg für bestehende Crew-HTTPS-Links auf dem Staging-Host. Swift prüft Domain, Pfad, Festival und Code; ein flüchtiger Posteingang verarbeitet Cold-/Warm-Start einmalig. TypeScript prüft erneut, lädt das richtige Festival und öffnet die Crew-Einladung. Beitreten bleibt ausdrücklich nutzerbestätigt; bestehende Crews werden nicht automatisch verlassen. Vor Festivalwechsel werden die bisherigen Daten samt Outbox im bisherigen Mandanten gespeichert. Offline-Einladungen bleiben erhalten; unbekannte/nicht gecachte Festivals bieten Wiederholung und Rückkehr. Details: [UNIVERSAL_LINKS.md](docs/UNIVERSAL_LINKS.md).
- **Apple-Zuordnung:** Associated-Domains-Entitlement, native Origin und Buildnummer 9 ergänzt. Build-Guard verhindert abweichende öffentliche Link-Hosts. AASA-GET/HEAD wird vor dem SPA-Fallback als JSON ausgeliefert; nur Staging konfiguriert den am signierten Build-8-Archiv geprüften öffentlichen App-Identifier. Kein neues SDK. Ein zusätzlicher Pipeline-Check liest nach einem künftigen Staging-Deploy den öffentlichen Endpunkt.
- **Review:** Unabhängiger Review fand drei Randfälle bei neuen Links während Bootfehler, Namenseingabe und laufender Beitrittsanfrage. Alle korrigiert: Fehlerbildschirme nehmen neue Links an, alte Zustimmungsaktionen werden verworfen, alte Antworten behalten neuere Einladungen. Nachprüfung ohne verbleibenden Implementierungsblocker. Native/Web-/Hosting-Implementierung, Apple-Recherche und Browsertests wurden getrennt delegiert.
- **Prüfstand:** TypeScript, gesamte Unit-/Import-Suite einschließlich nativer Verträge, 609 Übersetzungen, tatsächlicher Swift-Foundation-Validator/Posteingang, 45 Worker-API-Tests und Migrationstests bestanden. Lokale Staging-Assets-Konfiguration liefert AASA-JSON für GET/HEAD ohne Redirect vor dem SPA-Fallback. Web-Build, native Assets/Sync und unsignierter Simulatorbuild bestanden; bestehende Sitzungs-Browserprüfungen, 18 Smoke-Abläufe, alle neuen Einladungsfälle einschließlich der drei Review-Regressionsfälle in Chrome sowie Owner-Build/15 Tests ebenfalls. Der finale Mehrbenutzerlauf ist noch in Prüfung. Der erste Mehrbenutzerlauf endete während lokaler Dateiaktualisierungen mit React-DOM-Fehlern; der unveränderte Quellstand wird separat erneut geprüft. Lokale Firefox-/WebKit-Engines fehlen; deren Prüfung übernimmt die PR-CI.
- **Zusätzlicher Regressionsbefund:** Der vollständige Live-Lauf erreichte die Veranstalter-Chatmoderation und scheiterte beim Neuladen: Die Konsole hatte ihre Festivalwahl zuvor nur indirekt durch die Besuchervorschau gespeichert. Seit Auswahl erst nach erfolgreichem Besucher-Boot gespeichert wird, konnte der Reload auf das Standardfestival zurückfallen. Die Konsole schreibt ihre bestätigte Auswahl jetzt selbst in `?f=…`, erhält den Hash und ignoriert überholte Bundle-Antworten. Der bestehende Live-Test prüft die URL vor dem Reload. Unabhängige Nachprüfung ohne Befund; erneuter vollständiger Lauf noch offen.
- **Arbeitsstand:** `origin/main` vor Beginn abgerufen (`aca4ff48`). Eigener Branch `codex/realm-universal-links` enthält PR #60 (`3e2e6b24`) unverändert als Voraussetzung; keine fremden Arbeiten ersetzt. Ein lokaler Git-Dateisystemfehler unterbrach den Fast-forward und hinterließ eine leere Swift-Datei; alle betroffenen Inhalte wurden gegen Ausgangs-/Zielcommit geprüft, die leere Datei gesichert und ausschließlich aus dem vorhandenen Commit wiederhergestellt. Vor Implementierung war der Quellbaum exakt `3e2e6b24` und sauber. Umsetzung `c7f6e257` in [Entwurfs-PR #61](https://github.com/hhGrotDev95/Realm/pull/61), auf PR #60 gestapelt. Kein Merge/Deploy, kein signierter Build 9 oder Upload.
- **Grenzen und nächster Schritt:** Build 8 bleibt der bestätigte iPhone-Stand. Mac-Foundation-Tests, Bridge-Mocks und Simulator-Kompilierung belegen keine echte iOS-Link-Aktivierung. Nach finalen Prüfungen und Veröffentlichung sind passendes Signierungsprofil/Capability, öffentliches AASA, TestFlight-Build 9 und Cold-/Warm-Linktests am iPhone nötig. Native Erinnerungen folgen danach. A1/A2b/B4/B5 bleiben offen; 3/17 Gates unverändert.


## Build 9 hochgeladen und Einladungslinks integriert (03.12.2026, Codex)

- **Ergebnis:** PR #60 (Kalender) und [PR #61](https://github.com/hhGrotDev95/Realm/pull/61) (Einladungslinks) sind integriert. Gemeinsamer Stand `728f8f2d9c60cfb21dbbf927125c40c9673353bf`; sein Quellbaum ist identisch mit dem geprüften `859e269a`. Hannes hat die Übernahme beider PRs und Staging-Veröffentlichung nach vollständig grüner CI ausdrücklich freigegeben. [Main-CI 46988921658](https://github.com/hhGrotDev95/Realm/actions/runs/46988921658) hat alle fünf Jobs bestanden. Der Staging-Folgelauf hat den erwarteten Quellstand veröffentlicht; öffentlicher Nachweis und verbliebener Apple-CDN-Befund stehen unten.
- **Abschließende Codeprüfung:** [CI 46987131113](https://github.com/hhGrotDev95/Realm/actions/runs/46987131113) für `859e269a` vollständig bestanden: Web, API, Firefox, WebKit und Live. Einladungs-, Kalender-, Teilen- und Tastaturfälle bestehen in allen drei Browserengines. [Owner-PR-CI 46987131123](https://github.com/hhGrotDev95/Realm/actions/runs/46987131123) bestanden; Deploy dort übersprungen. PR #60 bestand ebenfalls vollständige CI auf `3e2e6b24` ([46982081090](https://github.com/hhGrotDev95/Realm/actions/runs/46982081090)).
- **Korrigierte Befunde:** Der vollständige lokale Mehrbenutzerlauf besteht jetzt einschließlich Veranstalterkonsole, Neuladen, Wiederherstellung und mandantenübergreifendem Löschen. Die Konsole schreibt ihre bestätigte Festivalwahl in die URL. Der erste Firefox-/WebKit-Start der neuen Einladungs-Suite verwendete fälschlich Chromium; der Test nutzt jetzt den gemeinsamen Browserlauncher. `859e269a` ändert ausschließlich diese Testdatei gegenüber dem App-Quellstand `4369a5af`. Unabhängiger Code-Review und Nachprüfungen ohne verbleibenden Befund. Keine Änderung der Paketversionen.
- **Native Auslieferung:** Version 1.0/Build 9 aus sauberem `4369a5afa282e1de2d354df1695d20a048e9ac13` erfolgreich als Release-Archiv erstellt. Strenge Signaturprüfung bestanden, alle 53 Webdateien bytegleich. Das signierte App-Entitlement enthält den Staging-Host; das Profil gestattet Associated Domains. Automatischer Distributionsexport geprüft (`get-task-allow=false`, `testFlightInternalTestingOnly=true`), anschließend erfolgreicher interner Upload: „Uploaded package is processing“, „Upload succeeded“ und „EXPORT SUCCEEDED“. Archiv, Paket und Prüfnachweise privat gesichert. Kein USB-Update und keine öffentliche Store-Einreichung.
- **Gerätestand:** Hannes meldet Build 9 noch in Verarbeitung oder nicht sichtbar; Installation und Cold-/Warm-Linktests sind unbestätigt. Build 8 bleibt der bestätigte iPhone-Stand. Erst die öffentlich geprüfte Domain-Zuordnung bereitstellen, dann Build 9 per TestFlight installieren; keine App zur Cache-Erneuerung löschen. Browser-Mocks, Foundation-Tests und Signaturprüfung ersetzen den Gerätebefund nicht.
- **Statuspflege:** Native Leitfäden, Winterplan, Portalstatus und private DOKU nachgeführt. Keine Gate-Änderung, weiterhin 3/17. Nach öffentlichem Staging-/AASA-Nachweis folgt der iPhone-Linktest; native Erinnerungen danach. Der tatsächliche Web-Commit bleibt unter `/development` und `/build-info.json` separat prüfbar.

- **Staging-Nachweis:** [Lauf 46990462188](https://github.com/hhGrotDev95/Realm/actions/runs/46990462188) bestand Build, Migrationen und Upload, scheiterte danach aber beim Asset-Check: Sein Manifestabruf verwies auf eine JavaScript-Datei, die als HTML beantwortet wurde. Der spätere vollständige öffentliche `check:staging` bestand mit sauberem Quellcommit `728f8f2d` und dem aktuellen Assetmanifest. Damit ist der aktuelle öffentliche Stand geprüft, der ursprüngliche Workflow-Lauf bleibt fehlgeschlagen. Der Owner-main-Lauf [46988921624](https://github.com/hhGrotDev95/Realm/actions/runs/46988921624) bestand einschließlich privater Portalveröffentlichung.
- **Apple-Zuordnung:** Der öffentliche AASA-GET/HEAD-Check besteht: HTTP 200, JSON, korrekter App-Identifier und Einladungsscope, keine Weiterleitung. Auch Apples Bot-User-Agent erhält das gleiche JSON. Apples CDN liefert noch HTTP 404 mit `SWCERR00401 Bad JSON content`; dessen Cache-Antwort stammt nach den Zeit-/Age-Headern aus der Zeit vor dem AASA-Deployment. Eine normale Revalidierungsanfrage änderte den Befund nicht. Direkte Domain-Auslieferung ist damit belegt, Aktualisierung des Apple-CDN und iPhone-Aktivierung bleiben offen. Ein lokaler `swcutil verify` kam mangels Administratorrechten nicht zur Prüfung; kein Passwort angefordert. Erst nach gültiger Apple-CDN-Zuordnung zur TestFlight-Installation übergehen.


## Build 9 Universal-Link-Geräteprüfung (03.12.2026, Codex)

- **Installationsstand:** Hannes bestätigt Build 9 über TestFlight installiert. Kein Neuinstallieren, App-Löschen oder neuer Build. Der Erhalt von Profil/Favoriten nach dem Build-9-Update wurde nicht berichtet; Build-8-Kalender-/Offline-Belege bleiben davon getrennte historische Ergebnisse.
- **Gerätebefund:** Kalter Start aus einer Nordlicht-Einladung und warmer Link mit Ziel Realm Open Air öffnen beide im Browser; der warme Linkversuch belegt nicht, dass Realm Open Air zuvor geöffnet war. Langdruck bietet keine Realm-Option. Die aus Notizen kopierte Adresse wurde geprüft und ist exakt `https://realm-staging.heidlhannes95.workers.dev/?f=nordlicht&join=ABCD-EFGH` — dieselbe kanonische synthetische Nordlicht-URL wie zuvor. Developer Diagnostics meldet ausdrücklich „Opens Installed Application“ / URL Universal Link für `WWD3BX28GT.app.realm.festival`, dennoch öffnet auch dieser Link den Browser. Eine frische URL als Rohtext in einer neuen Notiz führt ebenfalls in den Browser. Es gibt keinen erfolgreichen nativen Link-Einstieg.
- **CDN-Nachprüfung:** Apple-CDN-Anfragen lieferten am 03.12.2026 (Europe/Berlin) öffentlich HTTP 200 mit korrektem AASA-Inhalt um 00:43; um 00:45 kam noch 404. Um 00:46 sowie in drei getrennten Verbindungen an unterschiedliche CDN-Kanten um 00:47:38 kam jeweils HTTP 200 mit identischem korrektem Inhalt. Das belegt erfolgreiche CDN-Abrufe an diesen Zeitpunkten, nicht die Aktualisierung aller Caches oder die Aktivierung auf diesem Gerät.
- **Einordnung:** Kein konkreter AASA-, Entitlement- oder nativer Routingfehler ist mit diesen Befunden festgestellt; die Diskrepanz zwischen Diagnostics und tatsächlich browseröffnenden Links bleibt zu isolieren. A2b bleibt offen. Build-8-Profil-/Favoritenerhalt ist historisch belegt, Build-9-Erhalt unberichtet. Native Erinnerungen folgen nach Klärung des Link-Einstiegs; die Gesamtfreigabe bleibt 3/17.
- **Folgetest:** Hannes hat das iPhone vollständig neu gestartet, Realm einmal über das App-Symbol geöffnet und anschließend den Nordlicht-Link aus Notizen angetippt; er öffnete weiterhin den Browser. Das ist ein beobachteter Routingbefund, keine AASA-Cache-Invalidierung.
- **Nächster Schritt:** Gezielte lokale iOS-Zuordnungsinformationen untersuchen, um Nutzerfreigabe und Site-/Frameworkfreigabe zu unterscheiden. Die benötigten Anweisungen werden vorbereitet; Diagnoseprotokolle sind noch nicht erfasst. Bislang gab es keinen neuen Build, keine App-Löschung und keine Neuinstallation. Weitere Schritte richten sich nach dem Befund; Profildaten und Outbox erhalten. Erst mit tatsächlichem App-Einstieg den Einladungsfluss und bewussten Crew-Beitritt prüfen.
- **Quell-/Veröffentlichungsstand:** PR #60/#61 gemergt; `main` `728f8f2d`, Main-CI `46988921658` grün; Staging `46990462188` bereitgestellt, erster Asset-Check fehlgeschlagen, spätere vollständige öffentliche Prüfung bestanden. Dieses Dokumentationsupdate ist für den offenen PR #63 auf `codex/realm-invitation-handoff` vorbereitet; kein App-Code, Build oder Deploy geändert. `npm run build:owner`, `npm run test:owner` (15 Tests) und `git diff --check` bestanden.


## iOS-Zuordnungsstatus nachgeprüft (03.12.2026, Codex)

Der lokale `swcutil_show.txt`-Ausschnitt für die Realm-App und Domain zeigt Nutzerfreigabe und Site-/Frameworkfreigabe jeweils als unspecified. `LastChecked` ist 02.12.2026 23:46:11 Europe/Berlin — derselbe Zeitpunkt wie der bekannten gecachten 404-Antwort vor dem AASA-Deployment. Das ist eine plausible Erklärung für den Browser-Fallback, kein belegter Grund. `NextCheck` ist im iPhone-Eintrag gespeicherter nächster Prüfzeitpunkt 03.12.2026 03:05:03 Europe/Berlin, keine Garantie für Ausführung oder Erfolg. Aus dem lokalen Diagnosearchiv wurde nur `swcutil_show.txt` verarbeitet; ausgegeben wurden nur Realm-/Domainfelder. Keine weiteren Archivdateien wurden ausgewertet und keine Rohprotokolle veröffentlicht.

Am 03.12.2026 01:15:03 Europe/Berlin lieferten drei separate Apple-CDN-Abrufe an mindestens zwei Kanten jeweils HTTP 200 mit identischem korrektem AASA-JSON. Das belegt nur diese Abrufe, nicht die Erneuerung aller Caches oder die Geräteaktivierung. Build 9 bleibt installiert; keine App-Löschung, Neuinstallation oder neuer Build. Build-9-Profil-/Favoritenerhalt ist weiterhin unberichtet. A2b bleibt offen, weiterhin 3/17.

**Nächster Schritt:** iPhone online lassen und den Notizen-Nordlicht-Link nach 03:05 am 03.12.2026 oder später am Morgen erneut antippen. Der im iPhone-Eintrag gespeicherte nächste Prüfzeitpunkt garantiert keine Ausführung oder erfolgreiche Aktivierung. Profildaten und Outbox erhalten; weitere Schritte nach dem Ergebnis wählen.

**Statuspflege:** Aktualisierte Handoff-Dokumente für den offenen PR #63 auf `codex/realm-invitation-handoff`; kein App-Code, Build oder Deploy geändert. `npm run build:owner`, `npm run test:owner` (15 Tests) und `git diff --check` bestanden.

## Admin-Bedienung und sichere Bearbeitungsabläufe (03.12.2026, Codex)

- **Auftrag und Isolation:** Eigenständiges Admin-Bedienpaket in einer neuen
  Arbeitskopie auf `codex/realm-admin-editing`, Basis `origin/main` `728f8f2d`.
  Die bestehende iPhone-Arbeitskopie, Signierung, TestFlight, Backend und
  Staging-Daten wurden nicht verändert. Kein Merge oder Deploy dieses Pakets.
- **Ergebnis:** Übersicht mit vorhandenen Datenprüfungen und Audit-Vorgängen;
  zentrale Entwurfsanzeige und Verwerfbestätigung bei Navigation, Festival- und
  Datensatzwechseln sowie Abmelden; Browser-Unload-Warnung. Laufende Schreib- und
  Importprüfvorgänge sperren Eingaben und Navigation. Fehler erhalten Texte;
  auch bei einer inzwischen entfernten Meldung bleibt der Entwurf zum Kopieren.
  Teilweises Speichern der Rechtstexte erhält den jeweils anderen Entwurf.
  Importtextänderungen verlangen eine erneute Prüfung. Keine neue API oder Migration.
- **Prüfstand vor PR-Veröffentlichung:** Web-Typprüfung und Build sowie die gesamte
  `test:import`-Kette bestanden. Zehn neue Admin-Browserszenarien in lokalem Chrome
  bestanden, einschließlich 320 px und ohne schwere/kritische axe-Befunde.
  Alle 18 bestehenden Smoke-Szenarien bestanden auf eigenem Port. Owner-Build,
  alle 15 Owner-Tests und `git diff --check` bestanden. Der umfassende
  lokale Live-Lauf wurde nach Anpassung an die bewusste Entwurfsbestätigung neu
  gestartet; sein vollständiges Ergebnis und Firefox/WebKit bleiben bis zum
  Abschluss der aktuellen Läufe offen. CI enthält die neue Suite in drei Engines.
- **Review und Grenzen:** Integrationsreview durch den Hauptagenten. In dieser
  Seitenkonversation sind Subagenten ausgeschlossen; kein unabhängiger Agentenreview
  behauptet. Keine dauerhafte Entwurfssicherung, keine Wiederanmeldung im offenen
  Editor und kein Mehrbenutzer-Versionsabgleich. Ein unbekanntes Schreibergebnis
  nach Netzabbruch wird nicht automatisch wiederholt. Browser-Unload-Schutz ist
  keine Absicherung gegen mobile Prozessbeendigung.
- **Status und Übernahme:** Quellpaket wird als separater PR-Entwurf bereitgestellt.
  Gemeinsame Status-/Übergabedokumente bei der späteren Integration mit den offenen
  Dokumentationsnachträgen #62/#63 abgleichen, ohne deren iPhone-/Deploybefunde zu
  überschreiben. Releaseplan und 3/17 Freigabepunkte bleiben unverändert. Keine
  Betreiberentscheidung erforderlich für diese lokale Umsetzung. Nach erfolgreicher
  CI und Review folgt die bewusste Übernahme; Details und nächste Teilpakete in
  [ADMIN_EDITING.md](docs/ADMIN_EDITING.md).

## Festivalposition und Wegeplanung im Adminportal (03.12.2026, Codex)

- **Auftrag und Isolation:** Standort, Kartenunterlage, Geländeumriss, Sperren,
  verbundene Wegpunkte und Stand-Symbole; Besucher-GPS ausdrücklich zurückgestellt.
  Eigene Arbeitskopie realm-admin, Branch codex/realm-admin-map auf dem
  ungemergten Admin-Paket PR #64 (b0d905b7), Ausgangs-main 728f8f2d.
  iPhone-Arbeitskopie, Signierung, TestFlight und Staging wurden nicht verändert.
- **Ergebnis:** OpenStreetMap nach bewusster Aktivierung, Koordinaten-/Kartenlink-
  Eingabe und Maßstab; Polygonumriss, Wände/Sperren, explizite Wegverbindungen und
  Ortszugänge, Sperren einzelner Verbindungen, 16 Symboloptionen mit Farben,
  Zoom/Verschieben, Suchliste, numerische/Tastaturpositionierung und Undo/Redo.
  Entwurfsspeicherung und bewusste Wegefreigabe. Ein Wegpunkt-Klick kann nach einer
  Neuzeichnung kein zusätzliches Hintergrundelement mehr erzeugen.
- **Daten und Sicherheit:** Additive Migration 0022, optionales versioniertes
  mapPlan; gleiche bestehende Pin-Koordinaten und Kategorien. Schema-/Mengenprüfung
  auch für Entwürfe. Freigaben nur mit vollständigen Orts-/Bühnenpositionen in
  derselben atomaren Schreiboperation. Offene Segmente und Ortszugänge dürfen keine
  Sperre berühren und das Gelände auch bei konkaven Umrissen nicht verlassen.
  Die Besucherkarten-Anbindung zeigt nur geprüfte Netze; fehlende Verbindungen
  ergeben einen Hinweis statt einer Luftlinienroute. Ältere Karten-Schreibvorgänge,
  Bühnenpflege, Import und Wiederherstellung entziehen die Freigabe.
- **Lokale Prüfungen:** Web-/Worker-Typprüfung und Build bestanden; vollständige
  Unit-/Import-/Native-Mock-/Sitzungskette bestanden. Neue Geometrie- und
  Kacheltests prüfen Mauerumwege, gesperrte/getrennte Netze, Ortszugänge, konkave
  Grenzen, Schema und geografische Ausrichtung. 46 API-Tests und Migration über
  vier alte plus 18 neue Migrationen bestanden, Altdaten erhalten. Zehn vorhandene
  Admin-Fälle und zwei neue vollständige Kartenabläufe bestanden, einschließlich
  Speicherausfall, erneutes Laden, Undo/Redo, Kartenladefehler, Tastatur und 320 px
  ohne schwere/kritische axe-Befunde. 18 Smoke-Szenarien und alle 30 Live-Szenarien bestanden. Owner-Build und 15
  Owner-Tests bestanden. PR-CI 46999201113 bestätigt die Admin-/Kartenfälle in
  Chromium, Firefox und WebKit sowie die API. Firefox scheiterte danach an einem
  bereits vorhandenen Einladungstest: Er wartete nur auf Einladung B, nicht auf
  die noch laufende Beitrittsantwort A. Die Wartebedingung prüft jetzt beide
  Ergebnisse; Produktlogik unverändert. Abschließende CI nach dieser Testkorrektur
  ist offen. Portalprüfung 46999201277 grün. Der Folgelauf 46999980073
  bestätigt Firefox vollständig; WebKit fand beim schnellen Werkzeugwechsel
  einen Kontrastfehler während der Hintergrundanimation. Kartenwerkzeuge wechseln
  Schrift- und Hintergrundfarbe jetzt gleichzeitig. Kein Daten-/Routingwechsel.
- **Review und Grenzen:** Eigener Integrationsreview; keine Subagenten in dieser
  Seitenkonversation, kein unabhängiger Review behauptet. Keine dauerhaften
  Entwürfe, Mehrbenutzer-Konfliktlösung, Adresssuche, Besucher-GPS, Indoor-Ebenen,
  Hinderniserkennung oder Offline-Kacheln. OSM-Standarddienst ohne SLA;
  Kartenanbieter/Datenschutzhinweise vor größerem Einsatz prüfen. Echte Position,
  Sperren und Wege müssen aus freigegebenen Geländedaten übernommen und vor Ort
  geprüft werden. Keine Winter-Gelände- oder native Geräteabnahme dadurch belegt.
- **Bereitstellung und nächste Schritte:** [Entwurfs-PR #65](https://github.com/hhGrotDev95/Realm/pull/65) auf PR #64, Implementierungscommit bc4a2b7b;
  noch kein Merge/Deploy. Erst Review und Browser-CI abschließen, dann Migration,
  Worker und Web gemeinsam übernehmen. Für iOS ist später ein eigener Build
  nötig. Statusnachträge #62/#63 bei Integration erhalten. Releaseplan und 3/17
  Gates unverändert. Bedienung, Datenfluss und technische Grenzen in
  [MAP_PLANNING.md](docs/MAP_PLANNING.md). Das Vorpaket #64 hat inzwischen alle
  fünf CI-Jobs sowie den lokalen vollständigen Live-Lauf bestanden.

## Freigegebene Veröffentlichung der Admin-Pakete (03.12.2026, Codex)

- Hannes hat nach der Empfehlung zur Online-Übernahme ausdrücklich „dann los“
  bestätigt. Autorisiert sind PR #64/#65 und die Veröffentlichung auf dem
  bestehenden Realm-Staging. Keine öffentliche App-Store-Einreichung, neue
  TestFlight-Version oder Änderung an der parallelen iPhone-Arbeitskopie.
- Vor Übernahme main erneut abgerufen: 728f8f2d. PR #64 und #65 sind mergebar.
  Alle fünf CI-Jobs für 58331608 bestanden im Lauf 47000749683; Portalprüfung
  47000750160 grün, Deploy dort übersprungen. PR #64 ebenfalls vollständig grün.
  Die Produktquellen dieses Integrationsnachtrags sind unverändert.
- Aktuellen öffentlichen Native-Status aus PR #63 (ab5cda93) in Releaseplan und
  Statusübersicht erhalten: Build 9 installiert; Linköffnung am Gerät weiterhin
  ungeklärt, kein neuer Gerätebeleg aus dieser Admin-Veröffentlichung. PR #62/#63
  werden dabei nicht gemergt und ihre Arbeitskopien bleiben unverändert.
- Owner-Build, 15 Owner-Tests und Diff-Prüfung für diesen reinen
  Dokumentationsabgleich bestanden. 3/17 Freigabepunkte bleiben unverändert.
- Veröffentlichung erfolgt über die main-Pipeline: additive Migration 0022 vor
  kompatiblem Worker und Web-Assets. Danach Quellcommit, öffentliche API,
  Festivaldaten, native CORS-Origin und AASA prüfen. Keine echten Wege oder
  Festivalpositionen werden ohne verlässliche Daten eingetragen. Das finale
  Auslieferungsergebnis wird im PR und in der lokalen Übergabe protokolliert.

## Satellitenansicht als externer Kartenlink (03.12.2026, Codex)

- Wunsch: Satellitenoption im Adminpanel. Anbieterwahl nach Rückfrage noch offen;
  Hannes fragt nach kostenloser Google-Nutzung. Zunächst externer offizieller
  Maps-URL-Link mit Satellitenansicht, Mittelpunkt und Zoom des sichtbaren
  Ausschnitts vorbereitet. Kein eingebetteter Google-Layer zugesagt.
- Getrennte Arbeitskopie realm-admin, codex/realm-admin-satellite auf dem frisch
  abgerufenen origin/main 198ec16. Offene PRs #62/#63 geprüft und unverändert.
  Die vorherigen Adminpakete #64/#65 sind veröffentlicht: Main-CI 47075186738,
  Staging 47076977179 und direkter Daten-/Quellvergleich erfolgreich.
- Ohne Festivalposition deaktiviert; Google wird erst beim Klick in einem
  getrennten Tab geöffnet. Formulardaten und Wegefreigabe bleiben erhalten.
  Kein neuer Dienst, API-Key, Backend, Datenbankschema oder nativer Build.
- Lokale Web-Typprüfung und Build bestanden; alle zwölf Admin-Browserfälle
  einschließlich Standort, Zoom/Pan-Link, isoliertem Tab, unveränderter Freigabe,
  fehlenden Schreibaufrufen und 320-px/axe haben ihre Assertions bestanden.
  Der lokale Prozess hängt anschließend beim Aufräumen; kein vollständiger
  erfolgreicher Prozessabschluss dieses Laufs behauptet. PR-CI ist separat offen. Owner-Build und alle 15 Owner-Tests bestanden.
- Integrationsprüfung selbst durchgeführt, keine Subagenten in dieser
  Seitenkonversation. Dateien: MapEditor.tsx, vorhandene Admin-Browserprüfung,
  MAP_PLANNING.md, PROJECT_STATUS.json und diese Übergabe. Veröffentlichung als
  separater Entwurfs-PR vorgesehen; kein Merge/Deploy dieses Folgepakets.
- Anbieterfrage für direkte Satellitenunterlage bleibt offen. Google-Preise und
  EEA-Bedingungen geprüft: kostenloser externer Link; Dynamic-Maps-Freikontingent
  erfordert Abrechnung. Ableiten eigener Straßen-/Gebäudegeometrie aus Google-
  Satellitenbildern ist nach 3.3.2(c) ausgeschlossen. Für Zeichenunterlage geeignete
  Rechte und Datenquelle wählen. Keine Änderung der nativen Freigaben (3/17).

## Geländeplan-Editor mit Luftbildhilfe und Flächengestaltung (03.12.2026, Codex)

- Auftrag: aus Luftbildumrissen eigene farbige Festivalpläne wie in den gezeigten
  Referenzen erstellen; Arbeitsunterlage muss in der Besucheransicht nicht
  erscheinen. Die Screenshots dienen nur als Gestaltungsvorbild, nicht als
  importierte Gelände-/Markendaten. Keine echten Festivalpositionen geändert.
- Umsetzung auf codex/realm-map-design in der eigenen Arbeitskopie realm-admin,
  Basis origin/main 198ec16. Vorbereiteter externer Satellitenlink aus dem lokalen
  Vorpaket erhalten. Keine Änderung der parallelen iPhone-Arbeitskopie.
- Amtliches ČÚZK-Orthofoto für Tschechien als bewusst geladene, transparente
  Zeichenhilfe; öffentliches WMS/EPSG:3857 geprüft (200/image/jpeg), CC BY 4.0
  mit dauerhaftem Quellenhinweis bei abgeleiteter Geometrie. Eigene lokale
  Bildvorlage möglich. Keine Anbieteranmeldung oder Abrechnung nötig.
- Freie Polygone/Rechtecke, acht Flächentypen, Farben, Textposition/-winkel,
  Höhen, Ebenenfolge, Duplizieren, Eckpunkte ändern/einfügen/entfernen, Undo/Redo.
  Arbeitsunterlagen bleiben aus der Besucherkarte; der gesonderte vorhandene
  öffentliche Bildplan ist weiterhin möglich. Drehbare schematische 2,5D-Vorschau
  in Admin und Besucher-Webkarte, keine Terrainvermessung oder Photogrammetrie.
- Gesperrte Flächen wirken auch auf Routen und Ortszugänge. API prüft Designschema
  und Polygongeometrie; alte Editor-Schreibvorgänge erhalten neue Flächen und
  entziehen die Freigabe. MapPlan v1 additiv, keine neue Migration.
- Lokale Web-/Worker-Typprüfung, vollständige Unit-/Import-/Native-Mockkette und
  Webbuild bestanden. 46 API-Assertions bestanden, separat alle 22 Migrationen
  mit Altdatenerhalt bestanden. Ein früherer API-Lauf scheiterte einmal im
  unveränderten Meldungstest; frische Wiederholung bestand alle Assertions.
  13 Admin-Browserfälle einschließlich Gestaltung, Fehlererhalt, 320-px/axe und
  externer Satellitenansicht bestanden. Zusätzlicher Polygon-Zeichenablauf,
  Eckpunkte einfügen/entfernen und mobile 3D-Prüfung mit axe bestanden. Flache
  Grundflächen werden in 3D vor erhöhten Objekten gezeichnet; visuell geprüft
  und gegen Überdecken beim Drehen abgesichert. Besucher-Smoke-Tests bestanden.
  API-, Smoke-, Admin- und Polygon-Läufe inzwischen mit Exit 0 beendet; der
  verzögerte lokale Prozessnachlauf war kein dauerhafter Hänger. Installierter
  Playwright-Chromium ist unvollständig (Framework fehlt), System-Chrome verwendet.
  Staging-Webbuild und Karten-Typ-/Unitprüfung nach letzter Korrektur bestanden.
- Vollständiger lokaler Live-Lauf und CI-Abschluss bei Vorbereitung des PR noch
  offen. Ein vorheriger Live-Lauf fand einen durch die längere Werkzeugleiste
  außerhalb des Viewports liegenden Testklick; explizites Scrollen des Testcanvas
  ergänzt. Erneuter vollständiger Live-Lauf gestartet. Integrationsreview
  durch den Hauptagenten, keine Subagenten/kein unabhängiger Review behauptet.
  Dateien: MapEditor/AreaInspector, DesignLayers/reference/plan, MapScreen/Ground,
  Styles und Übersetzungen; API, passende Unit-/API-/Admin-/Live-Tests sowie
  Kartenanleitung, Statusübersicht und diese Übergabe.
- Paket für separaten Entwurfs-PR fertiggestellt; noch kein Merge/Deploy oder neuer
  nativer Build. Standorte und Wege brauchen bestätigte Betreiber-/Vor-Ort-Daten.
  Freigaben unverändert 3/17. Nächster Schritt: letzte Browser-/CI-Prüfung, danach
  bewusste Übernahme; anschließend eigenen Geländeplan einzeichnen und prüfen.

## Stage-Vorlagen und skalierbare Grundrisse (03.12.2026, Codex)

- Ergänzung auf Nutzerwunsch innerhalb PR #66: sechs generische Stage-Vorlagen,
  Skaliergriff, Breite/Tiefe nach Kartenmaßstab, proportionale Größenänderung und
  Drehung um den Mittelpunkt. Vorlagen bleiben editierbare eigene Polygone.
- 2D bleibt Standard; 3D öffnet nur auf ausdrückliche Auswahl. In Admin und
  Besucher-Test abgesichert. Keine automatische Umschaltung und kein neuer
  nativer/TestFlight-Build; parallele iPhone-Arbeitskopie unberührt.
- Optionales rotation-Feld im bestehenden Designblock speichert Bearbeitungsachsen.
  Schema prüft endliche Winkel; Transformationsprüfung erhält Mittelpunkt,
  Beschriftung, Proportionen und Kartengrenzen. Geometrieänderungen entziehen
  Wegefreigabe. Vorlagen für Bühnen sind zunächst für Wege gesperrt.
- Stand vor dieser Ergänzung: Commit 52dbc589, alle fünf CI-Jobs erfolgreich
  (Run 47092414391), Owner-Prüfung erfolgreich, alle 30 lokalen Live-Fälle mit
  Exit 0 bestanden. Dieser Nachweis gilt für das vorangehende Kartenpaket.
- Für die Ergänzung: Web-/Worker-Typprüfung und Kartentests mit sechs Vorlagen,
  sieben Drehwinkeln, Größen-Rundreisen, Grenzen und Beschriftungspositionen
  bestanden. 46 API-Fälle mit Drehungs-Persistenz sowie alle 22 Migrationen
  bestanden. 14 Admin-Fälle einschließlich Maus-Skalierung, Größenfeldern,
  Drehung, Undo, Speichern/Neuladen, optionalem 3D und 320-px/axe bestanden.
  Abschließende Wiederholung nach verbesserter Standard-Beschriftung ebenfalls
  mit Exit 0 bestanden; neuer CI-Nachweis wird im PR ergänzt. Staging-Webbuild,
  Owner-Build und alle 15 Owner-Tests erneut bestanden.
- Dateien: neue map/shapes und admin/StageTemplates, AreaInspector/MapEditor,
  Planparser, Styles, passende Karten-/Admin-/API-/Live-Tests, Kartenanleitung,
  Owner-Status und diese Übergabe. Arbeit nur in realm-admin auf
  codex/realm-map-design, main weiterhin 198ec16. Kein Merge oder Deploy;
  echte Festivaldaten nicht verändert. Release-Gates unverändert 3/17.
- Nächster Schritt: CI des ergänzten PR abschließen; anschließend bewusste
  Übernahme und reale Stage-/Geländedaten mit dem Betreiber einzeichnen.

## Freigegebene Veröffentlichung des Geländeplan-Editors (03.12.2026, Codex)

- Hannes hat die Veröffentlichung von PR #66 im bestehenden Adminportal ausdrücklich
  beauftragt. Die parallele iPhone-Entwicklung soll ungestört bleiben.
- Freigegebener Funktionsstand 06576904: alle fünf CI-Jobs erfolgreich (Run
  47094552856: Web/Chromium, Firefox, WebKit, API und vollständiger Live-Endtest).
  Owner-Prüfung 47094552727 ebenfalls erfolgreich. Lokale Karten-/API-/Admin-/
  Build-Prüfungen sind im vorangehenden Eintrag dokumentiert.
- Dieser Nachtrag ändert ausschließlich Übergabe und Owner-Status. Kein weiterer
  Produktcode. Sechs skalierbare Stage-Grundformen, amtliche ČR-Luftbildhilfe und
  optionales 3D sind freigegeben; 2D bleibt Standard. Keine echte Festivalgeometrie
  eingetragen, keine Besucher-GPS-Funktion, kein nativer/TestFlight-Build.
- Auslieferung über Merge von PR #66, erfolgreiche Push-CI auf main und den
  vorhandenen expliziten Staging-Workflow. Keine neue Migration in diesem Paket.
  Bereits bestehende Migrationen werden durch den Workflow idempotent geprüft.
  PRs #62/#63 und die iPhone-Arbeitskopie bleiben außerhalb des Pakets.
- Veröffentlichung erst nach erfolgreichem Deployment und öffentlichem Abgleich
  von /build-info.json mit dem neuen main-Commit als erfolgt melden. Zusätzlich
  App-Shell, Assets, API, iPhone-CORS und AASA kontrollieren; öffentliche Festival-
  dokumente mit dem Vorherstand vergleichen. Keine echten Testdaten schreiben.
- Owner-Status auf den nun freigegebenen Editor und dessen Erprobung ausgerichtet;
  Freigaben unverändert 3/17. Endgültige Auslieferungsbelege folgen im PR und in
  der privaten DOKU. Der öffentlich abrufbare tatsächliche Stand steht unter
  https://realm-staging.heidlhannes95.workers.dev/development.
- Nächster Schritt: main-Pipeline und Auslieferung bestätigen; danach im
  Adminportal unter Karte eigene Stageformen, Maße und Geländewege pflegen.


## Einladungslinks nach TestFlight bestätigt (03.12.2026, Codex)

Hannes wählte zunächst in Notizen „In Realm öffnen“ für den Nordlicht-Link; Realm öffnete Nordlicht Sessions mit der Einladung. „Beitreten“ wurde nicht angetippt. Bei den danach normalen Notizen-Tipps öffnete der Realm-Open-Air-Link bei weiterlaufender App das richtige Festival Realm Open Air; nach vollständigem Schließen von Realm öffnete der Nordlicht-Link das richtige Festival Nordlicht Sessions, jeweils mit Einladung und ohne Browser-Fallback. Damit ist der Kernpfad für laufende App, Kaltstart und Festivalwechsel auf Build 9 als Nutzerbeobachtung bestätigt.

Kein tatsächlicher Crew-Beitritt, Offline-/Fehlerpfad oder Erhalt von Profil/Favoriten nach Build 9 ist damit belegt. Keine Neuinstallation, App-Löschung oder neuer Build. A2b bleibt offen, weiterhin 3/17; native Erinnerungen folgen als nächster iPhone-Schritt.

**Webstatus:** Öffentlicher `/build-info.json`-Check bestätigt `198ec16d73fdb9de5644fbc448c4d1a0abad14db`, `dirty=false`, erstellt 03.12.2026 10:32:39 Europe/Berlin (09:32:39 UTC). AASA lieferte HTTP 200 mit korrektem JSON für Realm- und Apple-Bot-User-Agents. Das ist keine vollständige Admin-Smoke-Abnahme. Der Web-Stand enthält Admin- und Kartenänderungen; ein Web-Deploy aktualisiert die installierte iPhone-App nicht.

**Statuspflege:** PR #63 Handoff auf `codex/realm-invitation-handoff`, aktueller main `d82babd`. Admin-/Kartenhistorie und neue Statuslinks einschließlich des inzwischen integrierten Editorpakets #66 aus main erhalten. Owner-Build, 15 Owner-Tests und `git diff --check` bestanden. Keine App-Code-, Build- oder Deploymentänderung in diesem Handoff.

## Kartenworkflow mit freier Kamera und Polygon-Lasso (03.12.2026, Codex)

- Folgepaket auf `codex/realm-map-workflow`, aus aktuellem `origin/main` 9ea7bd3
  in der getrennten Arbeitskopie realm-admin. Keine Änderung an der parallelen
  iPhone-Arbeitskopie, kein nativer/TestFlight-Build und keine echten Festivaldaten.
- Ungefähre Koordinaten oder vollständiger Kartenlink bewegen zunächst nur die
  Kamera. Mausrad/Trackpad zoomen um den Zeiger, Ziehen im Hand-/Auswahlmodus oder
  mit mittlerer Maustaste verschiebt frei über den bisherigen Plan hinaus.
  Navigation erzeugt keinen ungespeicherten Inhalt und entzieht keine Wegefreigabe.
- Vier Punkte um das Gelände werden zunächst als geschützter Entwurf gehalten.
  Erst „Gelände übernehmen“ setzt die Außenlinie und den geografischen Arbeits-
  bereich. Bestehende geografisch verankerte Stages, Orte, Wege, Sperren, Flächen
  und Labels behalten ihre realen Positionen; der Arbeitsbereich umfasst diese
  Objekte und bleibt auf 10 km begrenzt. Freigabe zurücksetzen, Undo/Redo und
  atomare bestehende Speicherung bleiben erhalten. Ein bereits geografisch
  verankerter öffentlicher Bildplan muss vorher bewusst entfernt werden.
- Polygon-Lasso für Festivalgelände, Zeltplatz, See und Parkplatz; Schließen am
  Startpunkt oder per Enter, letzter Punkt per Backspace, Abbruch per Escape.
  Vorläufige Namen erlauben späteres Benennen. Offene Zeichnungen blockieren
  Speichern und Undo/Redo, können zum Verschieben pausiert werden und bleiben beim
  Werkzeugwechsel erhalten. Nach erstmaliger Standortsuche ist Zeichnen erst
  nach Bestätigung des Geländeankers möglich. Stage-Vorlagen und optionales 3D
  bleiben verfügbar; 2D bleibt Standard.
- ČÚZK-Ortofoto ČR als direkte Luftbild-Zeichenhilfe für Tschechien, nach 250 ms
  Kameraruhe nachgeladen. Voriges Bild bleibt dabei an den ursprünglichen
  Koordinaten. OSM für andere Standorte; höchstens 64 sichtbare Kacheln, kein
  Bulk-/Offline-Download. Offene Lassos und Geländepunkt-Entwürfe behalten die
  Quellenkennzeichnung auch nach Ausblenden der Luftbildhilfe. Google bleibt
  ein ausdrücklich geöffneter externer
  Orientierungslink; keine Google-Ableitung eigener Geometrie, kein Konto/Key/Abo.
  Anbieterquellen und Bediengrenzen stehen in docs/MAP_PLANNING.md.
- Karten-Unitprüfungen einschließlich global begrenzter Kamera/Kacheln,
  geografischer Positions-Erhaltung, Erstverankerung, ungültiger Vierpunkt-
  Auswahl und Bildplan-/Größenschutz bestanden. Typecheck und Staging-Webbuild
  bestanden. 15 isolierte Admin-Browserfälle mit System-Chrome bestanden,
  einschließlich vollständigem neuen Ablauf, Entwurfsschutz, Speichern/Neuladen,
  späterem Namen, 320-px-Layout und axe. Keine echten Provider-/Admin-Schreibzugriffe
  in den Tests; Browserbilder sind Fixture-Darstellungen. Kein neuer API-Vertrag,
  keine Migration. Providerintegration war im vorangehenden Paket real gelesen
  worden; diese Erweiterung testet Kameraführung und Geometrie mit Fixtures.
- Selbstprüfung in dieser ausdrücklich agentenfreien Nebenunterhaltung; keine
  unabhängige Agentenabnahme behauptet. Owner-Status inhaltlich angepasst, Build-9-
  Einladungsevidenz aus PR #63 und native Erinnerungen als nächster iPhone-Schritt
  erhalten; Gates unverändert 3/17. Owner-Build/15 Owner-Tests separat kontrolliert.
- Öffentlicher Lesecheck: /build-info.json liefert sauberen 9ea7bd3, erstellt
  03.12.2026 13:01:31 Europe/Berlin. Das enthält den zuvor ausgelieferten Editor
  #66, aber noch nicht dieses Folgepaket. Veröffentlichung dieses Pakets als
  separater Review-PR; kein Merge/Deploy im vorliegenden Arbeitsschritt.
- Geänderte Bereiche: MapEditor, neue MapReference/workspace-Helfer, begrenzte
  Tile-Auswahl mit freier Admin-Kamera, Styles, Karten-/Admin-Tests, Kartenanleitung,
  Owner-Status und diese Übergabe. Nächster Schritt: PR-CI/Review abschließen,
  anschließend das neue Paket gezielt im Adminportal ausliefern und mit dem
  Betreiber echte bestätigte Geländeumrisse nachzeichnen.

## Freigegebene Veröffentlichung des Kartenworkflows (03.12.2026, Codex)

- Hannes beauftragt ausdrücklich die Live-Übernahme von PR #68 ins bestehende
  Adminportal. Umsetzung ausschließlich in realm-admin; die iPhone-Arbeitskopie,
  native Builds und TestFlight-Verteilung bleiben außerhalb dieses Pakets.
- Produktstand 014de042c43f788d33c3b97ff20e0c210cef09cc: alle fünf CI-Jobs
  (47105024992) und Owner-Prüfung (47105024949) bestanden. Die neue Kamera,
  Vierpunkt-Abgrenzung, Lasso und Quellenhinweise sind in Chromium, Firefox,
  WebKit sowie API-/Live-Integration geprüft. Lokale Nachweise siehe vorheriger
  Übergabe. PR ist gegen main 9ea7bd3 konfliktfrei; keine neue Migration.
- Dieser Freigabenachtrag ändert nur Fortschritts- und Owner-Dokumentation.
  Funktionscode entspricht dem bereits geprüften Commit. Owner-Build und alle
  15 Owner-Tests bestanden für den Nachtrag erneut. Die main-Push-CI und
  der vorhandene explizite Staging-Workflow liefern den freigegebenen Stand aus.
- Vorher/Nachher öffentliche Festivaldokumente vergleichen; App/Assets/API,
  AASA GET/HEAD und native/Web-CORS kontrollieren. Den neuen Kartenablauf auf
  ausgelieferten Assets mit isolierten API-Fixtures prüfen, ohne reale Festival-
  daten zu schreiben. Erfolg erst bei sauberer, übereinstimmender öffentlicher
  Buildinfo und bestandenen Nachprüfungen melden. Belege folgen im PR und privat.
- Owner-Status auf den nun freigegebenen Ablauf und dessen Erprobung ausgerichtet.
  Build-9-Einladungsevidenz und native Erinnerungen als paralleler iPhone-Schritt
  bleiben erhalten, Release-Gates unverändert 3/17. Andere PRs nicht übernehmen.
- Nächster Schritt: Freigabenachtrag veröffentlichen, PR #68 zusammenführen,
  main-/Staging-Pipeline und öffentliche Auslieferung bestätigen. Danach kann
  Hannes unter Karte den Standort-/Gelände-/Lasso-Ablauf ausprobieren.


## Thüringen-Luftbilder für den Karteneditor (03.12.2026, Codex)

- Folgepaket auf `codex/realm-thueringen-aerial`, aus `origin/main` d135628 in
  der getrennten Arbeitskopie realm-admin. Heidewitzka liegt auf der Langen Heide
  bei Hildburghausen; es wurden keine echten Festivalorte oder Umrisse angelegt.
- Automatische Luftbildwahl für Thüringen (GDI-Th/TLBG DOP20, Farblayer th_dop)
  und Tschechien (ČÚZK), manuelle Quellenwahl und OSM-Fallback. Ungefähre
  Dienst-Ausdehnungen dienen der Auswahl; keine Garantie für Bilddaten an
  Landesrändern. Auswahl, Verschieben und Zoomen verändern keine Festivaldaten.
- Dieselbe geografische Transformation für Bild und Geometrie, 250-ms-Nachladen
  bei Kameraruhe, unveränderte Vierpunkt-Abgrenzung und Polygon-Lasso. 2D bleibt
  Standard, 3D optional. Quellenwahl auf 320 px korrigiert und geprüft.
- Quellenkennzeichnung own/cuzk/tlbg/cuzk-tlbg im bestehenden optionalen Design-
  block, keine Migration. Offene Zeichnungen behalten ihre Quellen auch beim
  Ausblenden bzw. Wechseln der Unterlage. Normale API-Speichervorgänge vereinigen
  vorhandene und neue Quellen, damit ältere Editoren keine Herkunft entfernen.
  Quellen-/Lizenzlinks und „bearbeitet“ bleiben in der bildlosen Besucherkarte
  und 3D-Vorschau sichtbar; Bilder selbst werden nicht gespeichert oder offline
  geladen. Zum Anzeigen neuer Quellen ist der aktualisierte Webclient nötig;
  alte native Builds erhalten ihre neue Kartendarstellung erst per App-Update.
- Reale öffentliche Providerprüfung: GetCapabilities HTTP 200, DOP20/Farblayer
  th_dop mit EPSG:3857 und CC BY 4.0; einzelner GetMap-Abruf bei Hildburghausen
  HTTP 200/image/jpeg, 241876 Bytes, visuell kontrolliert. AGNB vom 14.09.2026:
  © GDI-Th / CC-BY 4.0 mit beiden Links. Kein Konto, API-Key oder Abo eingerichtet.
- Karten-Unitprüfungen einschließlich Bild-Ecken/Innenpunkten nach Pan/Zoom,
  Quellenkombinationen und geografischer Erhaltung bestanden. Web-/Worker-
  Typprüfung und finaler Staging-Webbuild bestanden. 17 isolierte Admin-
  Browserfälle mit System-Chrome bestanden, darunter beide Anbieter mit
  Speichern/Neuladen, versteckter Quelle, Fehlersimulation, Besucher-/3D-Credit,
  320-px-Layout und axe. UI-Bilder sind Test-Fixtures; der reale Providerabruf
  ist gesonderte Evidenz, keine Bestätigung tatsächlicher Festivalgrenzen.
- API-Gesamtlauf: 46 Tests sowie Migrationserhalt für 4 alte + 18 neue
  Migrationen bestanden. Erster Lauf bestand die Kartentests, scheiterte später
  an einer einzelnen 500-Antwort im unveränderten 300-Anmeldungen-Lasttest;
  vollständiger frischer Wiederholungslauf erfolgreich. Kein Lasttest-Fix behauptet.
- Selbstprüfung ohne Unteragenten gemäß Nebenunterhaltungsgrenze. Owner-Status
  inhaltlich angepasst, Build-9-Einladungsevidenz und native Erinnerungen als
  paralleler iPhone-Schritt erhalten; Gates unverändert 3/17. Owner-Build und
  15 Owner-Tests bestanden; `git diff --check` ist ohne Befund.
- Geänderte Bereiche: Provider/MapReference, MapEditor, Design-Credit/MapScreen,
  Planparser/API-Quellenerhalt, Styles, Karten-/Admin-/API-Tests und Anleitung.
  Veröffentlichung als separater Review-PR; kein Merge oder Live-Deploy in diesem
  Arbeitsschritt. Kein Zugriff auf die iPhone-Arbeitskopie, kein nativer Build,
  keine TestFlight-Verteilung und keine echten Festival-Schreibzugriffe.
- Nächster Schritt: PR-CI abschließen und dieses Paket gezielt zur Übernahme
  freigeben. Danach Heidewitzka im Adminportal anhand bestätigter Geländedaten
  bearbeiten. Luftbildauflösung ersetzt keine Vermessung oder Vor-Ort-Wegeprüfung.


## Freigegebene Veröffentlichung der Thüringen-Luftbilder (03.12.2026, Codex)

- Hannes beauftragt ausdrücklich die Live-Übernahme von PR #69 ins bestehende
  Adminportal. Umsetzung ausschließlich in realm-admin; iPhone-Arbeitskopie,
  native Builds und TestFlight-Verteilung bleiben außerhalb dieses Pakets.
- Produktstand 506f7ef472544faf64cde85de9d046b3fba0ca86: alle fünf CI-Jobs
  (47136054831) und Owner-Prüfung (47136054849) bestanden. Thüringen- und ČR-
  Unterlagen, Quellenwahl, Lasso und Quellenhinweise wurden in Chromium,
  Firefox und WebKit geprüft; API und vollständige Live-Integration grün.
  Ein zusätzlicher echter Browserabruf des Thüringer DOP20-Luftbildes mit
  isolierter Festival-API lieferte HTTP 200/JPEG und keine Festival-Schreibanfrage.
- Dieser Freigabenachtrag ändert nur Fortschritts- und Owner-Dokumentation;
  Produktcode entspricht exakt dem geprüften Commit. Owner-Build, 15 Owner-
  Tests und `git diff --check` bestanden für diesen Nachtrag. Kein neues Kartendokument,
  keine Besucher-GPS-Funktion und keine neue Datenbankmigration. Die vorhandene
  Pipeline prüft Migrationen idempotent im expliziten Staging-Environment.
- Vorher/Nachher öffentliche Festivaldokumente vergleichen; App/Assets/API,
  AASA GET/HEAD und native/Web-CORS kontrollieren. Auf den ausgelieferten Assets
  den Thüringen-Ablauf mit isolierten API-Fixtures prüfen, ohne reale Festival-
  daten zu schreiben. Erfolg erst bei sauberer, übereinstimmender öffentlicher
  Buildinfo und bestandenen Nachprüfungen melden. Belege folgen im PR und privat.
- Owner-Status auf die nun freigegebene Thüringen-Unterlage und deren Erprobung
  ausgerichtet. Build-9-Einladungsevidenz und native Erinnerungen als paralleler
  iPhone-Schritt bleiben erhalten; Release-Gates unverändert 3/17.
- Nächster Schritt: Freigabenachtrag prüfen, PR #69 zusammenführen und main-/
  Staging-Pipeline sowie öffentliche Auslieferung bestätigen. Danach im
  Adminportal unter Karte Heidewitzka anhand bestätigter Geländedaten bearbeiten.

## Native Erinnerungen und Abschluss PR #63 (03.12.2026, Codex)

Auf ausdrücklichen Auftrag wurde PR #63 nach erfolgreicher CI übernommen: Merge `9ea7bd3cc887dd85e7b7fd3221098d030c1fc09e`. Main-CI [47099562322](https://github.com/hhGrotDev95/Realm/actions/runs/47099562322), Owner-Portal [47099562043](https://github.com/hhGrotDev95/Realm/actions/runs/47099562043) und Staging [47101206098](https://github.com/hhGrotDev95/Realm/actions/runs/47101206098) sind erfolgreich. Beim ersten Staging-Versuch stimmten unmittelbar nach dem erfolgreichen Upload `/development` und `/build-info.json` noch nicht überein; direkte Nachprüfung und Wiederholung bestanden einschließlich Apple-Domain-Zuordnung. Keine Migration war anzuwenden.

Auf `codex/realm-native-reminders` wird die Glocke mit lokalen iOS-Mitteilungen verbunden: feste Festivalzeit, explizite Berechtigung, tatsächlicher Planstatus, Grenze 50 über alle Festivals, serielles Neuplanen/Entfernen und Kalt-/Warmstart zum passenden Act. Profilwechsel/Abmelden bereinigen den aktuellen Festivalplan, vollständiges Löschen sämtliche Realm-Mitteilungen. Die Website behält ihre Timer. Änderungen am Timetable werden erst nach dem nächsten Datenladen berücksichtigt; kein Hintergrund-Pushdienst. [Vertrag und Geräteablauf](docs/NATIVE_REMINDERS.md).

**Prüfstand:** Unabhängiger Review abgeschlossen, keine offenen Befunde. Gefundene Reihenfolge-/Queue- und Zeitgrenzenfehler sind korrigiert: Entfernen erfolgt vor Berechtigungs-/Kapazitäts-/Add-Fehlern; während der Übergabe abgelaufene Einträge blockieren das Entfernen nicht. Swift-Kerntests einschließlich verzögerter Serialisierung und Fehlerpfaden, vollständiger iOS-SDK-Debug-Build, `test:import`, Typecheck, Web-Build, 641 Übersetzungstexte, Chrome-Smoke und Einladungs-/Kalender-/Sitzungsregression bestehen. Neue Chrome-Erinnerungsfälle bestätigen Erlaubnis/Ablehnung, >24,8 Tage, Entfernen, Planungsfehler ohne falsche Erfolgsmeldung, Demo-Sperre, Kalt-/Warmstart samt Festivalwechsel, Erhalt eines unmittelbar geänderten Plans und Abmelden. Owner-Build/15 Tests sowie Diff-Prüfung bestanden. Browser und Swift-Fakes sind keine iPhone-Zustellung. Projekt-Buildnummer 10 wurde anschließend intern hochgeladen (Nachweis unten). Der geprüfte Kandidat `e6315acf` wurde vor dem Upload wegen des folgenden Upgrade-Falls ersetzt; zu diesem früheren Kandidatenstand waren weder Build-10-Installation noch Zustellung belegt.

**Grenzen und nächster Schritt:** Zum damaligen Prüfstand standen TestFlight-Verfügbarkeit, Installation und Profil-/Favoritenerhalt noch aus; der spätere Nutzerbefund steht im Nachtrag unten. Damals war auch die tatsächliche Erinnerungszustellung noch unbestätigt; die inzwischen bestätigte einzelne Zustellung und der Kaltstart stehen im Nachtrag unten. Vollständige A2b/B4/B5-Abnahme bleibt offen. Kein Merge des neuen Erinnerungspakets, keine öffentliche Store-Einreichung.

**Vor dem internen Upload ergänzt:** Bereits in Build 9 ausgewählte Erinnerungen erhalten bei noch nicht angefragter Berechtigung den bewussten Einstieg „Mitteilungen erlauben“. Kein Start-Prompt; Auswahl bleibt bei Erlaubnis und Ablehnung erhalten. Native Planung wird erst nach Zustimmung bestätigt. Die beiden neuen Browserfälle und unabhängiger Review bestehen. Der WebKit-Einladungstest wartet jetzt auf Ziel-URL und neue Einladung statt bereits vorhandener Seed-Daten; Gesamt-CI [47104354064](https://github.com/hhGrotDev95/Realm/actions/runs/47104354064) und Portalprüfung für `6cf65f59` bestanden. Auch die danach ergänzte Upgrade-Oberfläche ist im endgültigen Quellstand `78ff4faa` gebaut und geprüft. [PR #67](https://github.com/hhGrotDev95/Realm/pull/67) bleibt ungemergt.

**Endgültiger Build 10:** Quellstand `78ff4faad6706b63385922f74d2318e5efbf367e`; alle fünf PR-CI-Jobs [47106496729](https://github.com/hhGrotDev95/Realm/actions/runs/47106496729) und Owner-Portalprüfung [47106496737](https://github.com/hhGrotDev95/Realm/actions/runs/47106496737) grün. Sauberes iOS-Bundle, signiertes Release-Archiv und interner Distributions-Export geprüft; 53 Webdateien bytegleich, korrekte App-/Domain-Berechtigung, Distributionsprofil ohne Debug-Berechtigung. Upload als **TestFlight Internal Only** am 03.12.2026 um 12:45:06 UTC / 13:45:06 Europe/Berlin erfolgreich; Xcode meldet „Uploaded package is processing“, „Upload succeeded“ und „EXPORT SUCCEEDED“. Zum Uploadzeitpunkt waren iPhone-Installation und Alarmzustellung noch nicht belegt; der spätere Installationsbefund steht im Nachtrag unten. Der frühere e6315acf-Kandidat blieb unveröffentlicht. Private Artefakte und Uploadprotokolle verbleiben außerhalb des Repositories.

**Übergabestatus:** PR #67 ist ungemergt. Die gemeinsamen Dokumente sind mit dem Main-Fortschritt aus PR #68 abgeglichen; beide Funktionshistorien bleiben erhalten. Der saubere Arbeitsstand `0f16d647` enthält Main `d135628`; Reconciliation-CI [47132933413](https://github.com/hhGrotDev95/Realm/actions/runs/47132933413) ist noch nicht vollständig erfolgreich, daher wird kein All-green behauptet. PR #63 wurde historisch mit Veröffentlichung am Stand `9ea7bd3` bestätigt; die öffentliche Buildinfo bestätigt den sauberen Staging-Stand `d135628`. Keine öffentliche Store-Einreichung. Dieser Nachtrag ergänzt Prüf-, Verteil- und Gerätebelege. Vollständige A2b-/B4-/B5-Abnahme weiterhin offen.

**Geräte-Nachtrag nach Installation (03.12.2026):** Hannes bestätigt Build 10 über TestFlight installiert und den Erhalt des bisherigen Profils und der Favoriten. Für den Geräteversuch wurde ein isoliertes, archiviertes synthetisches Staging-Festival angelegt, das nicht im öffentlichen Festivalauswähler erscheint. Drei synthetische Acts wurden auf API, Datum und Uhrzeit geprüft; Crew-Funktion und alle optionalen Module sind ausgeschaltet. Bestehende Festivaldaten wurden nicht geändert. Laut Hannes erschien am 03.12.2026 um 14:00 Europe/Berlin eine lokale Mitteilung mit unveränderter Uhr. Nach vollständigem Beenden und Sperren des iPhones öffnete ihr Antippen Realm Test A im richtigen Testfestival. Im späteren Lauf mit automatischer Uhr wurde Act B im Flugmodus um 16:00 zugestellt und öffnete nach Antippen den richtigen Act. Act C war deaktiviert und zeigte um 16:02 erwartungsgemäß keine Mitteilung; die Verbindung wurde nach 16:03 wiederhergestellt. Hannes bestätigte diese drei Fälle anschließend. Ein früherer manueller Uhrversuch bleibt ausgeschlossen. Dies bestätigt die Zustellung und den Kaltstart für A, einen Offline-Zustell-/Öffnungspfad für B und die erwartete Abwesenheit für den deaktivierten Act C, aber keine allgemeine Offline- oder Stornierungsabnahme. Berechtigungs-/Settings- und Neuplanungsfälle bleiben offen. Das Ausschalten der Test-Erinnerungen, Rückkehr zum üblichen Festival und Datenbestätigung stehen noch aus. PR #67 bleibt ungemergt, 3/17 Gates unverändert; keine öffentliche Store-Einreichung.

**Abgleich mit main:** Die Kartenänderungen und beide Karten-Übergaben aus PR #68 (`d135628`) sind im Erinnerungsbranch erhalten; die gemeinsame Statusdatei verbindet beide Pakete. Öffentliche Buildinfo bestätigt `d135628796ff3e97c4b42edcbab48ae4560fe7a7`, `dirty=false`, Buildzeit 03.12.2026 12:54:49 UTC. Kein neuer nativer Build, keine zusätzliche vollständige Admin-Abnahme und kein Merge von PR #67. Die installierte App und alle Gerätebefunde bleiben an `78ff4faa`/Build 10 gebunden.

**Prüfung des abgeglichenen Arbeitsstands:** Alle aus main übernommenen Produktdateien stimmen bytegleich mit `d135628` überein; die nativen Produktdateien sind gegenüber `33997cc7` unverändert. Typecheck, Import-/Unit-Suite, Web-Build, Owner-Build und 15 Owner-Tests bestanden. Unabhängiger Integrationsreview prüft zusätzlich die gemeinsame Statusdokumentation. Neue Remote-CI und Übernahme von PR #67 sind damit nicht vorweggenommen.

## Automatische Plan-Erinnerungen mit 15/30 Minuten (03.12.2026, Codex)

Hannes hat automatische Erinnerungen für alle Acts im Mein-Plan mit wählbarem Vorlauf von 15 oder 30 Minuten ausdrücklich freigegeben. Die Line-up-Einstellung gilt für das aktuelle Festival und Gerät. Bis zum Wechsel auf Automatik bleibt die bisherige manuelle Auswahl mit 15 Minuten Standard erhalten. Beim Ein- oder Ausschalten von Automatik werden frühere Einzel-Auswahlen zurückgesetzt; ein reiner Wechsel des Vorlaufs bewahrt individuelle Stummschaltungen. Automatik folgt ausschließlich dem Mein-Plan; Favoritenzugang und -entfernung aktualisieren die Auswahl. Auch ein leerer Plan kann ausdrücklich für kommende Favoriten auf Automatik gestellt werden. Native Berechtigung gibt es nur nach einer bewussten Auswahl oder Aktion. Bestehende Grenze 50 und 3/17 Release-Gates bleiben unverändert; PR #67 ist nicht gemergt.

**Build-10-Gerätebefunde und Aufräumen:** Die bestätigten Fälle A, B und C bleiben an Build 10 (`78ff4faa`) gebunden: A mit unveränderter Uhr um 14:00 inklusive Öffnung des richtigen Acts nach vollständigem Beenden und Sperren; B/C mit automatischer Uhr, B im Flugmodus zugestellt und zum richtigen Act geöffnet, C deaktiviert und ohne Mitteilung. Die frühere manuelle Uhrprobe wird nicht gewertet. Hannes bestätigt jetzt, dass alle Test-Glocken ausgeschaltet sind und wieder das übliche Festival mit den erhaltenen Profil-/Favoritendaten aktiv ist. Genau sechs eigene synthetische Zeilen wurden aus dem isolierten Testfestival entfernt; der Endpunkt lieferte danach 404. Andere Festivalinhalte blieben unverändert. Berechtigungs-/Settings- und Neuplanungsfälle sind nicht belegt.

**Prüf- und Verteilstand:** Build 11 wurde aus dem sauberen Quellstand `4fe85aca3c474434fbe4fec04d5c1ad1e0c8af06` erstellt. Alle fünf [CI-Jobs 47141059514](https://github.com/hhGrotDev95/Realm/actions/runs/47141059514) bestehen, einschließlich Chrome, Firefox, WebKit und Live-Integration. Lokal bestehen Import-/Unit-Suite, 655 übersetzte UI-Texte, Web-Build, Owner-Build/15 Tests, Chrome-Smoke-/Sitzungsregression und die neuen Erinnerungsabläufe in Chrome/WebKit. Unabhängiger Quell-, Integrations- und Testreview ohne offene Befunde. Die neuen Fälle prüfen exakte 15→30→15-Neuplanung, Favoritenänderungen, Ausnahmen, Ausschalten mit ausstehendem Hinweis, Neustart, Ablehnung, Kapazitätsfehler, Speicherung vor Wiederholungsplanung und ausbleibende Neuaktivierung nach Abmelden. Die frühere `0f16d647`-WebKit-Zeitüberschreitung bleibt historisch ohne belegte Ursache; der aktuelle vollständige Lauf ist erfolgreich.

**Build 11 intern hochgeladen:** Signiertes Release-Archiv und Distributionspaket geprüft, 53 Webdateien bytegleich, korrekte App-/Domain-Berechtigung, Distributionsprofil ohne Debug-Berechtigung. Upload ausschließlich als TestFlight Internal Only am 03.12.2026 um 15:53:05 UTC / 16:53:05 Europe/Berlin erfolgreich; Xcode bestätigt „Uploaded package is processing“, „Upload succeeded“ und „EXPORT SUCCEEDED“. Hannes bestätigt inzwischen die TestFlight-Installation von Build 11, erhaltenes Profil/Favoriten und die sichtbare Auswahl Aus/15/30 unter Mein Plan. Geplanter Status nach Vorlaufwechsel und Erhalt nach App-Neustart sind noch offen. Build-10-Gerätebefunde gelten weiterhin nur für Build 10. Kein neues Testfestival angelegt, PR #67 ungemergt, keine öffentliche Store-Einreichung. Nächster Schritt: 15→30 am iPhone wählen, den geplanten Act-Status und den Erhalt der Auswahl nach vollständigem App-Neustart prüfen; Uhrzeit automatisch lassen.

**Aktueller Main-Abgleich:** Der Arbeitsstand enthält zusätzlich Main `1222366` (PR #69, Thüringen-Luftbilder). Alle zwölf betroffenen Produkt-/Test-/Anleitungsdateien stimmen bytegleich mit main überein; gemeinsame Fortschritts- und Statusdokumente erhalten beide Pakete. Unabhängiger Review bestätigt den Abgleich und den Erinnerungscode. Import-/Unit-Suite, Web-Build, Owner-Build und 15 Owner-Tests bestehen nach diesem Abgleich.

## Kompakte Erinnerungen über Glocken-Icon (03.12.2026, Codex)

Hannes lehnte die große dauerhafte Karte ab und bevorzugt das Glocken-Icon. Build 11 (`4fe85aca`) ist installiert; Profil/Favoriten und Auswahl Aus/15/30 sind erhalten. Die grauen Vorlaufoptionen im Screenshot kamen vom in Realm gespeicherten Demo-Uhrmodus, nicht von Geräteuhr oder Berechtigung. Der bestehende Weg zu Echtzeit wurde erklärt: Profil → Uhrzeit & Festivalphase → Echtzeit.

Die permanente Karte entfällt; das Glocken-Icon in der Line-up-Leiste öffnet den bestehenden barrierefreien Dialog. Information bleibt eingeklappt, Fehler/Aktionen sichtbar, „Echtzeit verwenden“ wechselt direkt aus der Demo-Uhr in Echtzeit; die Formulierung für ausgeschaltete Automatik bleibt erhalten. Lokale Screenshots belegen die 40-px-Leiste ohne Überlauf in Deutsch/Englisch bei 320/390 px. Typecheck, Web-Build und 659 Texte bestehen.

Build-10-Zustellbelege bleiben Build 10 zugeordnet. Auf Build 11 bleiben geplante Act-Bestätigung nach Wechsel auf 30 Minuten und Neustarterhalt offen. Es wurde kein Testfestival angelegt; PR #67 ist ungemergt, Main `1222366` erhalten, 3/17 Gates unverändert.

**Vorheriger Prüflauf:** Die CI für `35a89fec` ist in allen fünf Jobs grün. Neuerer Lauf [47147250205](https://github.com/hhGrotDev95/Realm/actions/runs/47147250205): Web, API, Firefox und Live-Integration bestanden; WebKit scheiterte beim ersten Wartezustand nach Glockenklick im manuellen Ablehnungsfall. Drei gezielte lokale WebKit-Repros bestanden, damit ist keine Produktursache belegt. Ein Test-only-Fix wartet auf sichtbares Sheet im Viewport und ergänzt begrenzte passive Diagnose; Reviewer fand keine offenen Befunde. Die vollständige Reminder-Browsersuite nach diesem Fix besteht lokal in Chrome und WebKit, Chrome-Smoke und DE/EN-Screenshots bestanden bereits zuvor. Build 12 wurde aus `4c155ec8` archiviert/exportiert (53 saubere Webdateien, geprüfte Signatur/Distribution), aber wegen roter CI nicht hochgeladen. Dieser Kandidat blieb unveröffentlicht; der erfolgreiche Neubau und aktuelle Verteilstand folgen im Nachtrag.

**Build 12 intern hochgeladen:** Build 12 aus dem sauberen Quellstand `51ce5aca` ist am 03.12.2026 um 17:41:04 Europe/Berlin als TestFlight Internal Only hochgeladen. Alle fünf [CI-Jobs 47150590232](https://github.com/hhGrotDev95/Realm/actions/runs/47150590232) bestehen, einschließlich WebKit und Live-Integration. Archiv und Distribution sind signiert und geprüft; 53 Webdateien stimmen bytegleich mit dem sauberen Quellstand überein, die Distribution enthält keine Debug-Berechtigung. Installation und Bedienprüfung von Build 12 sind noch offen. Lokale Reminder-Suiten in Chrome/WebKit, Chrome-Smoke, Typprüfung, Web-Build, 659 Übersetzungstexte, Owner-Build/15 Tests und unabhängiger Review bestehen. Screenshots zeigen die 40-px-Leiste ohne Überlauf in Deutsch/Englisch bei 320/390 px. Der vorherige Kandidat `4c155ec8` wurde nach WebKit-CI-Zeitüberschreitung nicht hochgeladen. Eine reine Testkorrektur wartet vor dem normalen Klick auf das Sheet im sichtbaren Bereich und ergänzt begrenzte passive Diagnosen; die damalige Ursache bleibt unbelegt. Build 11 ist laut Hannes installiert, Profil/Favoriten und Auswahl sind erhalten. Geplanter Act-Status nach Wechsel auf 30 Minuten und Erhalt nach vollständigem Neustart bleiben am iPhone offen. Die Zustellbelege A/B/C gelten weiterhin ausschließlich für Build 10. Kein neues Testfestival, PR #67 ungemergt, Main `1222366` erhalten, 3/17 Freigabepunkte unverändert; keine öffentliche Store-Einreichung. Nächster Schritt: Build 12 über TestFlight installieren, Datenerhalt und Glocken-Dialog prüfen, auf Echtzeit wechseln und 30-Minuten-Planstatus samt Erhalt nach vollständigem App-Neustart bestätigen.

## Geführter PC-Karteneditor und frei begehbare Flächen (03.12.2026, Codex)

- Hannes ersetzt die überladene Kartenbedienung durch einen geführten Ablauf:
  Standort, Gelände, Stages, Durchgänge, Wege, Sperren, Stände und abschließendes
  Prüfen/Speichern. Schwerpunkt ausdrücklich PC mit Maus/Tastatur. Umsetzung nur
  in realm-admin auf codex/realm-guided-map ab main 1222366; native Arbeitskopie,
  Xcode und TestFlight nicht angefasst. PR #67 bleibt das parallele iPhone-Paket.
- Eine zentrale Symbolleiste wählt die Werkzeuge, die rechte Spalte zeigt
  passende Einstellungen. Unterlage, Stageformen und weitere Optionen sind
  zunächst eingeklappt. Bestehende Pläne öffnen mit direkt anwählbaren Schritten;
  offene Lassos/Abgrenzungen müssen vor einem Schrittwechsel abgeschlossen werden.
  3D bleibt optional. Zusätzliche Flächen/Parkplätze sind jederzeit ergänzbar.
- Durchgänge sind version-1-kompatible gateN-Wegpunkte. Gezeichnete Wege rasten
  an nahen Punkten ein; ein Durchgang auf einer vorhandenen offenen Kante teilt
  sie. Ein Stage-/Ortsklick beim Wegezeichnen setzt den ausdrücklichen Zugang.
  Ungültige Verbindungen werden atomar verworfen, ohne den gültigen Plan zu ändern.
- Auf Nutzerkorrektur unterstützen explizit frei begehbare Flächen die Strecke
  Campingwiese → Straße → Eingang → freie Fläche. Gesperrte Flächen, Zäune,
  Geländegrenzen und Lücken bleiben wirksam. Ein Durchgangsmarker allein öffnet
  keine Wand. Dekorationsflächen bestehender Pläne werden nicht automatisch frei.
  Die API erhält fehlende Freiflächenflags bei älteren Editoren, respektiert aber
  ausdrückliches Abschalten/Sperren und nimmt ungesicherte Freigaben zurück.
- Tatsächlich geprüft: Karten-/Routing-Units, Web- und Worker-Typprüfung,
  Staging-Build, Owner-Build/15 Owner-Tests, 624 übersetzte UI-Texte,
  18 isolierte Chrome-Admin-Browserfälle,
  46 API-Fälle sowie Migrationserhalt (4 alte + 18 neue). Der neue geführte Ablauf
  wurde in der Desktopansicht einschließlich axe, Speichern und Weiterbearbeiten
  geprüft; bestehende responsive Regressionen bleiben Teil der bisherigen Suite.
  Browserprüfung nutzt ausschließlich API-/Luftbild-Fixtures. Desktopansicht
  visuell geprüft. Eigene Implementierungsprüfung, keine Unteragenten in diesem
  Seitengespräch und daher kein behaupteter unabhängiger Review.
- Bei der Bedienprüfung wurden verdeckte Kartenbereiche, zu kleine anklickbare
  Durchgangslabels und kurzzeitig kontrastarme aktivierte Buttons korrigiert.
  Die alten Kartenprüfungen öffnen die nun eingeklappten Einstellungen bewusst.
  Die abschließende komplette Browser-Suite bestand nach diesen Korrekturen.
- Grenzen: kein GPS, Straßenroutinganbieter/-import, neuer Schlüssel oder
  Bezahldienst; keine Migration und keine echten Festival-Schreibzugriffe.
  Freiflächenrouting ist schematisch und auf 700 Sichtbarkeitspunkte begrenzt;
  komplexe Pläne oder sehr enge Durchlässe können ohne Route bleiben. Keine
  ungeprüfte Luftlinien-Ausweichroute. Neue native Berechnung braucht später
  einen eigenen iPhone-Build. Reale Wegefreigabe bleibt Veranstalteraufgabe.
- Geänderte Bereiche: MapEditor/MapWorkflow, AreaInspector, admin/mapNetwork,
  gemeinsame Planprüfung/freeRouting, Besucher-Routentext/Übersetzung, Styles,
  API-Altclient-Erhalt, Tests sowie Karten-/Owner-/Fortschrittsdokumentation.
  Paket lokal geprüft; separater Review-PR #70 veröffentlicht. Kein
  Merge oder Live-Deploy dieses neuen Pakets. Native Nachweise und 3/17 Gates
  bleiben unverändert. Nächster Schritt: PR/CI prüfen, danach PC-Ablauf erproben.
- Erste PR-CI: Web/Chromium, Firefox, WebKit, API und Owner-Prüfung bestanden.
  Die Backend-Integration wartete im alten Bildplan-Szenario auf nun eingeklappte
  Einstellungen. Der Test öffnet sie jetzt ausdrücklich beim Einstieg sowie nach
  dem Speichern; seine Upload-, Positions- und Persistenzprüfungen bleiben erhalten.
  Die vollständige Integration und PR-CI werden für diesen Testnachtrag erneut
  ausgeführt; Abschlussbelege folgen im PR und in der privaten Dokumentation.

## Freigegebene Veröffentlichung des PC-Karteneditors (03.12.2026, Codex)

- Hannes beauftragt ausdrücklich die Live-Übernahme von PR #70 ins bestehende
  Adminportal, damit der neue Karteneditor am PC erprobt werden kann. Umsetzung
  ausschließlich in realm-admin; native Arbeitskopie, Xcode, TestFlight und der
  parallele Erinnerungs-PR #67 bleiben unberührt. Keine echte Festivalbearbeitung.
- Geprüfter Quellstand d362ccc28b1871addfa8b88a7714bba760f42529: alle fünf
  CI-Jobs (47198909388) und Owner-Prüfung (47198909295) bestanden. Vollständige
  lokale Backend-Integration nach Anpassung des alten Bildplan-Tests bestanden.
  Neuer Desktopablauf und bestehende Kartenfälle sind in Chromium, Firefox
  und WebKit geprüft; der vorangehende Implementierungseintrag enthält Details.
- Dieser Freigabenachtrag ändert nur Fortschritts- und Owner-Dokumentation.
  Produktcode entspricht exakt dem geprüften Commit. Die Dokumentation wird mit
  Owner-Build, 15 Owner-Tests und Diff-Prüfung validiert. Keine neue Migration;
  die bestehende Pipeline prüft Migrationen im expliziten Staging-Environment.
- Vorher/Nachher öffentliche Festivaldokumente vergleichen; App/Assets/API,
  AASA GET/HEAD und native/Web-CORS nach der Auslieferung kontrollieren. Auf den
  tatsächlich ausgelieferten Assets den geführten Desktopablauf mit isolierten
  API-Fixtures einschließlich Speichern/Neuladen prüfen. Keine echten
  Festival-Schreibanfragen. Erfolg erst bei übereinstimmender sauberer Buildinfo
  und bestandenen Nachprüfungen melden; Abschlussbelege folgen im PR und privat.
- Owner-Status auf die freigegebene Veröffentlichung und anschließende PC-
  Erprobung ausgerichtet. Native Nachweise und 3/17 Release-Gates unverändert.
  Nächster Schritt: Freigabenachtrag prüfen, PR #70 zusammenführen, main-/
  Staging-Pipeline und öffentliche Auslieferung bestätigen. Danach kann Hannes
  den neuen Ablauf am PC mit bestätigten Veranstalterdaten ausprobieren.

## Glocke und PC-Karteneditor gemeinsam geprüft (15.12.2026, Codex)

- Auf `codex/realm-native-reminders` den Stand von `origin/main` (`6be954c7`,
  einschließlich PR #70) lokal zusammengeführt. Konflikte in `src/styles.css`,
  dieser Übergabe und `docs/PROJECT_STATUS.json` aufgelöst. Die Staging-Buildinfo
  bestätigt genau diesen sauberen main-Stand. Die fünf grünen Jobs in Lauf
  47153733631 gehören zum bisherigen PR #67 (`109b13e0`), nicht zur lokalen Integration.
- `tests/reminder-browser.mjs` prüft die einzeilige Leiste bei 320 und 390 px
  auf Deutsch und Englisch, das Öffnen und Schließen der Glocke ohne dauerhafte
  Auswahl im Plan sowie beide Vorlaufzeiten nach dem Wechsel aus dem Demomodus.
  Web-Build, Importtests, native Swift-Erinnerungstests und WebKit-Erinnerungstest
  bestanden. Chrome meldete Erfolg für Erinnerungen und Admin-Karteneditor;
  unter Node 26 und 22 hing anschließend die Prozessbereinigung. Beide Chrome-
  Läufe nach den Erfolgsmeldungen manuell beendet, kein regulärer Exit belegt.
  WebKit unter Node 22 mit Exit 0. Unabhängige Prüfung ohne Befund.
  `docs/WINTER_RELEASE_PLAN.md` und Owner-Status aktualisiert; Owner-Build,
  alle 15 Owner-Tests und Diff-Prüfung bestanden.
- Lokale Integration noch ohne Merge-Commit oder Push; keine Veröffentlichung.
  Build 12 bleibt der interne Upload vom 03.12. aus `51ce5aca`. Am iPhone
  Profil/Favoriten und Glocke prüfen, ggf. „Echtzeit verwenden“, 15 → 30 Minuten
  wählen und bei einem Favoriten mit ausreichend Vorlauf nach Neustart den
  Planstatus prüfen. Danach PR #67 aktualisieren und neue CI abwarten. 3/17.

## Build 12 am iPhone bestätigt und Nachtprogramm geprüft (15.12.2026, Codex)

- Hannes bestätigt auf dem iPhone die Installation des internen Build 12
  (`51ce5aca`), Erhalt von Profil und Favoriten, Glocke und Wechsel 15 → 30
  Minuten. Nach vollständigem Neustart sind 30 Minuten und „Auf dem iPhone
  geplant“ für einen Favoriten mit genügend Vorlauf weiterhin sichtbar. Das
  belegt noch keine automatische Zustellung. Die Einzeltests bleiben Build 10
  zugeordnet; A2b/B4 und die externe Beta bleiben offen, 3/17 Freigabepunkte.
- Der Abgleich mit `main` (`6be954c7`, PR #70) ist auf
  `codex/realm-native-reminders` als `cc4defc8` in PR #67. Die Git-Bäume des
  lokalen und veröffentlichten Abgleichs sind identisch. GitHub meldete den
  PR als konfliktfrei. Keine Übernahme in main, kein Deployment oder neuer
  TestFlight-Upload und keine Änderung echter Festivaldaten.
- `tests/reminder-browser.mjs`: simulierter Prager Winterplan, Gerät in New
  York. Die reguläre Minutenabfrage verlegt im laufenden Betrieb einen Act
  auf 00:10 am 24.01.; Alarm um 23:40 am 23.01., passender Mitteilungstext,
  Absage und Rücknahme ohne Duplikate geprüft. Der zweite Favorit bleibt
  unverändert. Browser mit simulierter nativer Schnittstelle, kein Gerätebeleg.
  WebKit und Chromium sowie der Chromium-Karteneditor liefen unter Node 22 mit
  den passenden Playwright-Browsern erfolgreich bis zum regulären Prozessende.
- Geräteprotokoll, Erinnerungsdokumentation, Winterplan und Projektstatus
  aktualisiert. Owner-Build, 15/15 Owner-Tests und Diff-Prüfung bestanden;
  unabhängige Prüfung ohne wesentlichen Befund. Der Nachtrag für PR #67
  ändert nur Nachweise und Tests. CI
  jeweils am neuen PR-Stand prüfen. Nächster Gerätenachweis: echte automatische
  Zustellung und Entfernen eines Favoriten, anschließend Verlegung/Absage mit
  getrennten Testdaten und automatischer Uhr.

## PR #67 mit automatischen Erinnerungen übernommen (15.12.2026, Codex)

- PR #67 ist als `937a04c1` in `main` integriert. Der Git-Baum stimmt mit dem
  geprüften PR-Stand `38a692e8` überein. Alle fünf Jobs der [PR-CI](https://github.com/hhGrotDev95/Realm/actions/runs/49548382706)
  und [Branch-CI](https://github.com/hhGrotDev95/Realm/actions/runs/49548369307)
  sowie die [Portalprüfung](https://github.com/hhGrotDev95/Realm/actions/runs/49548382642)
  sind bestanden. Keine offenen Review-Threads beim Merge.
- Der Nachtrag auf `codex/realm-reminders-release-status` aktualisiert nur
  diese Übergabe, den Winterplan und die Projektübersicht. Owner-Build,
  15/15 Owner-Tests, Diff-Prüfung und unabhängige Durchsicht ohne Befund.
  Für die Auslieferung
  sind die [main-CI](https://github.com/hhGrotDev95/Realm/actions/runs/49551885999),
  die nachgelagerte Staging-Prüfung mit exaktem Commit und der
  [öffentliche Web-Stand](https://realm-staging.heidlhannes95.workers.dev/development)
  maßgeblich. Das Portal hat einen [eigenen Lauf](https://github.com/hhGrotDev95/Realm/actions/runs/49551886119).
- Kein neuer iPhone-Build. Build 12 bestätigt die Auswahl und den Planstatus
  nach Neustart. Nächster Schritt: tatsächliche automatische Zustellung nach
  Favoritenwechsel, Verlegung und Absage mit getrennten Testdaten prüfen.
  Zielgeräteprüfung und externe Beta bleiben offen, weiterhin 3/17.

## Punkte korrigieren und Karte beim Zeichnen verschieben (15.12.2026, Codex)

- PR #70 ist auf Staging. Lokale Folgearbeit in `realm-admin` auf `codex/realm-guided-map` (Ausgangsbaum identisch mit abgerufenem `origin/main`): `src/admin/MapEditor.tsx`, `tests/admin-editing-browser.mjs`, `docs/PROJECT_STATUS.json` und dieses Protokoll. Kein Commit oder Deploy, keine Änderung am iPhone-Checkout oder an Festivaldaten.
- Klick setzt eine Ecke, Ziehen verschiebt die Ansicht. Offene Gelände- und Flächenzeichnungen haben einen eigenen Punktverlauf mit Rückgängig/Wiederholen. Neue Punkte ersetzen den verworfenen Verlauf. Eingabefelder behalten ihre Tastenkürzel.
- TypeScript und die vollständige Chrome-Adminreihe mit lokaler Fixture-API bestanden, einschließlich Speichern und Neuladen. Keine neue Geräteabnahme, 3/17 Gates unverändert. Nächster Schritt: Wiederaufnahme unterbrochener Skizzen mit Festival- und Versionsprüfung. Dauerhafte Entwürfe und Bearbeitungskonflikte bleiben offen.

## Persönliche Kartenentwürfe und Versionsschutz (15.12.2026, Codex)

- Lokal in der getrennten Arbeitskopie `realm-admin` auf `codex/realm-guided-map`.
  Abgerufenes `origin/main` und öffentliche Staging-Buildinfo: `6be954c` (PR #70).
  Keine neue Veröffentlichung, kein Commit, keine Remote-Migration, kein Eingriff in
  das separate iPhone-Projekt oder in echte Festivaldaten. 3/17 Gates unverändert.
- Karteneditor und neue Module `MapDraftStatus`, `useMapDraft`, `mapSketch`,
  Übersicht, Styles, API und Festivalmodell: Nach kurzer Pause oder „Jetzt sichern“
  entsteht pro persönlichem Konto und Festival ein privater Zwischenstand.
  Offene Gelände- und Flächenzeichnungen lassen sich wieder aufnehmen. Schlägt
  die Sicherung fehl, bleibt der Verlassensschutz aktiv. Bei einer neueren
  Karte gibt es eine JSON-Kopie statt eines automatischen Überschreibens.
- Worker, Fehlerstatus und additive Migration `0023_map_drafts.sql`: 30 Tage
  Aufbewahrung, Versionsprüfung für Entwurf und Karte, getrennte private Daten,
  bedingte D1-Schreibvorgänge für Plan, Bild, Bühnen und Orte im selben Batch.
  Vor einer späteren Auslieferung Migration anwenden und Backend/Web gemeinsam
  aktualisieren. Ältere Kartenclients müssen neu laden. Keine neue Speicherung in
  localStorage. Details in `docs/ADMIN_EDITING.md`, `docs/MAP_PLANNING.md`,
  `docs/DATA_RETENTION.md` und `docs/PROJECT_STATUS.json`.
- Tests: Worker- und Web-Typprüfung, Web-Build, acht Kartengruppen, App-Links,
  47 API-Tests und Migration über alle 23 SQL-Dateien bestanden. Ein früher
  500-Fehler im vorhandenen Meldungstest trat in zwei weiteren Läufen nicht
  mehr auf; Ursache offen. Alle 30 lokalen Chrome-Integrationsabläufe mit
  Test-D1 bestanden, einschließlich privater Wiederaufnahme und Besucheransicht.
  Zusätzlicher Zwei-Tab-Test in der simulierten Admin-API bestanden; der
  fokussierte Lauf musste nach der Erfolgsmeldung bei der Nachbereitung
  beendet werden. Der anschließende vollständige Chrome-Adminlauf bestand
  alle 21 Fälle und endete regulär (Exit 0). Owner-Build, 15 Owner-Tests und
  Diff-Prüfung bestanden. Kein erneuter Firefox-, WebKit- oder Gerätetest.
  Testdateien: `tests/admin-editing-browser.mjs`, `tests/live.mjs`,
  `worker/test/api.test.mjs`, `worker/test/migration.test.mjs`.
- Offen: keine Zusammenführung konkurrierender Skizzen und kein Import der
  Sicherungsdatei. Versionsschutz betrifft den Karteneditor. Nächster Schritt:
  am PC Flächen, Bühnen und Stände leichter ausrichten und Wege visuell prüfen.

## Kartenpaket zur Veröffentlichung auf Staging freigegeben (15.12.2026, Codex)

- Auftrag: Mausbedienung, private Zwischenstände und Versionsschutz gemeinsam
  auf Staging ausliefern. Branch `codex/realm-map-drafts` baut auf dem neueren
  Hauptstand `7138da0` mit PR #67 und #71 auf. Die Ergebnisse für Build 12 bleiben
  erhalten. Keine Änderung an der separaten iPhone-Arbeitskopie.
- Vor dem Merge PR-Prüfungen abwarten. Die Pipeline wendet Migration 0023 vor
  dem Worker-Update an. Danach Buildinfo, Besucherantworten und Kartenablauf
  prüfen. Dieser Eintrag dokumentiert die Freigabe, nicht den Abschluss der
  Pipeline. Kein neuer iPhone-Build, Freigabestand weiterhin 3/17.

## Kartenentwürfe auf Staging und Freigabe der Platzierungswerkzeuge (15.12.2026, Codex)

- [PR #72](https://github.com/hhGrotDev95/Realm/pull/72) wurde als
  `dda45965` in `main` übernommen. Alle fünf [PR-Prüfungen](https://github.com/hhGrotDev95/Realm/actions/runs/49555305347),
  die [main-CI](https://github.com/hhGrotDev95/Realm/actions/runs/49557758904)
  und beide Portalprüfungen sind bestanden. Der [Staging-Lauf](https://github.com/hhGrotDev95/Realm/actions/runs/49560357857)
  hat Migration 0023 angewendet und die Version ausgeliefert. Direkt danach
  meldete der automatische Versionsabgleich noch den Vorgänger `7138da0`.
  Der erste Versuch schlug fehl. Der zweite Durchlauf war erfolgreich.
- Nachgeholt und bestanden mit sauberer Buildinfo `dda45965`: Staging-Check,
  App-Link-Prüfung, zwölf Origin-Tests, Anmeldungspflicht der privaten Entwürfe
  und Kartenversion. Die vier öffentlichen Festivaldokumente blieben laut
  SHA-256 unverändert. Drei Wiederaufnahme-/Konfliktfälle und der geführte
  Kartenablauf liefen nach einem ersten Lade-Timeout in Chrome erfolgreich mit
  den ausgelieferten Dateien und isolierten API-Antworten. Keine Live-Schreibprobe.
- Der Auftrag umfasst jetzt auch die Veröffentlichung von `codex/realm-map-placement`
  auf Staging. Die getrennte Arbeitskopie `realm-admin` baut auf dem geprüften
  Merge auf. `MapEditor`, `mapPlacement`, `StageTemplates` und die Styles ergänzen
  Platzierung per Klick, Zentrieren, Hilfslinien mit Alt-Ausnahme und ein
  zweispaltiges Vorlagenraster in der Seitenleiste. Die Karte bleibt beim Ziehen
  auch ohne automatische Scrollkorrektur unter dem Zeiger.
- `mapNetwork`, `LinePreview` und `RouteOverlay` zeigen die nächste Strecke mit
  Länge, blockierte Verbindungen und den Testweg zwischen A und B. Die erste
  Unterbrechung kann gezielt angesteuert werden. Die Besucher-Routenlogik,
  API, Datenbank, native Quellen und TestFlight bleiben in diesem Paket unverändert.
- Lokal bestanden: Build, neun Gruppen in `tests/map-plan.test.mts`, 22 Fälle
  in `tests/admin-editing-browser.mjs` mit Chrome und isolierten Daten sowie
  Diff-Prüfung. Bedienhinweise in `docs/MAP_PLANNING.md` und `docs/ADMIN_EDITING.md`.
  Nächster Schritt ist der Abgleich der CI und der ausgelieferten Version dieser
  Werkzeuge. Die Freigabe echter Wege erfordert weiterhin eine Vor-Ort-Prüfung
  oder einen bestätigten Aufbauplan. Keine neue Geräteabnahme, 3/17 Gates.

## Versionsprüfung auf Staging, Kartenwerkzeuge und Build 13 (15.12.2026, Codex)

- [PR #72](https://github.com/hhGrotDev95/Realm/pull/72) wurde als `dda45965`
  zusammengeführt. [Fünf CI-Prüfungen](https://github.com/hhGrotDev95/Realm/actions/runs/49557758904)
  bestanden. Die erste Versionsabfrage im [Staging-Lauf](https://github.com/hhGrotDev95/Realm/actions/runs/49560357857)
  sah noch den Vorgänger. Die direkte Nachprüfung und der zweite Lauf
  bestätigten den erwarteten Commit, App, API und Apple-Domainzuordnung.
- Apple nahm Realm 1.0 (13) aus diesem Stand für internes TestFlight an.
  Signaturen, Profile und die 53 gebündelten Webdateien wurden geprüft.
  Die Verarbeitung begann. Die letzte bestätigte Installation ist Build 12.
- Mit den exportierten App-Dateien, lokaler Testdatenbank und simulierter
  iOS-Schnittstelle zeigten Chromium und WebKit vier geplante Erinnerungen,
  nach Entfernen eines Favoriten drei und nach der Verlegung und Absage zwei.
  Beide Zeiten blieben beim Neuladen ohne API erhalten. Nach dem Ausschalten
  war die Liste leer. Der lokale Testplan wurde entfernt und lieferte HTTP 404.
- Auf `codex/realm-staging-version-check` prüft `scripts/check-staging.mjs`
  bei gültigen, abweichenden Versionsdaten den erwarteten Commit bis zu
  fünfmal. Die neuen Tests in `tests/staging-version.test.mjs` decken
  verzögerte und dauerhaft falsche Daten sowie sofortige Abbrüche ab.
  15 Tests und der öffentliche Lesecheck für `dda45965` bestanden lokal.
  Ablauf und Grenzen stehen in `docs/STAGING.md`, der Gerätestand in
  `docs/WINTER_RELEASE_PLAN.md` und `docs/PROJECT_STATUS.json`.
  Die neue Prüfung wird mit [PR #74](https://github.com/hhGrotDev95/Realm/pull/74) ausgeliefert.
- [PR #73](https://github.com/hhGrotDev95/Realm/pull/73) ist als `ec389251`
  in `main` enthalten. Die Platzierungswerkzeuge und der Versionsabgleich
  werden gemeinsam geprüft. Die produktive Geländefreigabe bleibt offen.
- Beim ersten WebKit-Lauf für `ec389251` lief die Abmeldebestätigung ins
  Zeitlimit, beim Branch (e277a591) die Geländeübernahme. Beide Fälle
  bestanden lokal auch vor der Anpassung. Der Test in
  `tests/reminder-browser.mjs` wartet jetzt vor dem Abmelden auf das sichtbare
  Profilfenster. `tests/admin-editing-browser.mjs` klickt relativ zur Karte
  und prüft nach jedem Setzen, Rückgängig und Wiederholen die Punktzahl.
  Beide Testsuiten bestanden danach in Chromium und WebKit. Keine
  abgeschwächten Prüfungen. Die GitHub-Prüfungen des neuen Stands folgen.
- Das Kartenpaket ändert auch die gebündelte Web-App. Für Build 14 aus
  `ec389251` wurden Archiv, lokale Distribution, 53 Dateien, Signaturen,
  App-Links, Kartenlogik und native Erinnerungen geprüft. Die lokale
  Simulation mit diesem Paket ergab dieselben Zeiten und Löschungen wie
  Build 13. Erst nach grüner CI und verifiziertem Staging intern hochladen.
  PR #74 selbst ändert keine App-Dateien.
- Nächster Gerätenachweis ist das Update auf Build 13 mit Profil und
  Favoriten sowie der Empfang der automatischen Erinnerungen bei unveränderter
  Uhr. Keine externe Beta oder Store-Einreichung. Weiterhin 3/17.
