# Festivalposition und Wegeplanung

Das Kartenpaket baut auf dem getrennten Admin-Bedienpaket (PR #64) auf. Umsetzung
auf `codex/realm-admin-map`. Hannes hat die Online-Übernahme am 03.12.2026
freigegeben. Der tatsächliche Auslieferungsstand ist unter /development
nachprüfbar; PR-/Build-Prüfungen allein belegen keine Veröffentlichung.
Die bestehende iPhone-Arbeitskopie und TestFlight-Verteilung bleiben unabhängig.

## Bedienung

1. Im Adminportal das Festival und **Karte** auswählen. Mittelpunkt als
   Breitengrad/Längengrad oder vollständigen Kartenlink mit Koordinaten eintragen.
   Google-Maps-Links mit `@lat,lng` und OpenStreetMap-Links mit `map=zoom/lat/lng`
   werden lokal ausgelesen; Kurzlinks und Adresssuche werden nicht aufgelöst.
2. Breite des Kartenausschnitts in Metern festlegen und **Standort übernehmen**.
   Damit wird die OpenStreetMap-Unterlage geladen. Sie lässt sich ausblenden;
   alternativ bleibt ein eigener PNG/JPEG/WebP-Geländeplan möglich.
3. **Gelände umranden** setzt die Eckpunkte der geschlossenen Außenlinie.
   **Wand / Sperre zeichnen** setzt offene Linien für Wände und Zäune;
   **Neue Linie beginnen** trennt mehrere Sperren.
4. **Wegpunkte verbinden** zeichnet ausdrücklich begehbare Verbindungen.
   Vorhandene Punkte lassen sich verbinden, Verbindungen sperren oder entfernen.
   Ein zeichnerisches Kreuzen zweier Linien erzeugt keine neue Verbindung.
5. Orte und Stände setzen, verschieben und mit Symbol/Farbe kennzeichnen.
   Jeder erreichbare Ort braucht einen ausdrücklich gewählten **Zugang über
   Wegpunkt**. Auch diese gelbe Verbindung muss frei begehbar sein.
6. Start und Ziel wählen und den Testweg ansehen. Erst nach tatsächlicher
   Geländekontrolle bzw. Prüfung anhand eines freigegebenen Plans die Wegefreigabe
   bestätigen und **Karte speichern**. Unvollständige Geometrie kann als Entwurf
   gespeichert werden. Es werden keine echten Festivaldaten erfunden.

Auswahl/Positionierung funktioniert per Maus, numerischen X/Y-Feldern und
Pfeiltasten (Umschalt: größerer Schritt). Zoom, Verschieben des Ausschnitts,
Ortssuche sowie bis zu 30 Schritte Rückgängig/Wiederholen unterstützen die Pflege.
Ungespeicherte Eingaben bleiben bei API-Fehlern erhalten. Es gibt weiterhin keine
persistente Entwurfssicherung oder Versionskonfliktauflösung zwischen mehreren
Admins; parallele Änderungen müssen organisatorisch abgestimmt werden.

## Wegprüfung und Grenzen

Die gemeinsame Prüfung kontrolliert den Geländeumriss, alle offenen Wegsegmente
und ausdrücklich zugeordneten Ortszugänge. Segmente außerhalb auch konkaver
Umrisse oder mit Berührung/Kreuzung einer Sperre verhindern die Freigabe.
Dijkstra findet Wege nur im eingetragenen Netz; gesperrte Kanten werden ausgelassen.
Nicht angeschlossene Orte und getrennte Teilnetze erzeugen keine Route.

Die Besucherkarten-Anbindung zeichnet nur gültige freigegebene Wege und ersetzt
fehlende Strecken durch einen Hinweis auf die Beschilderung. Es gibt keine
automatische Luftlinienverbindung. Keine GPS-Ortung, Turn-by-turn-Navigation,
Erkennung unbekannter Mauern, Ebenen-/Indoor-Modellierung oder Garantie für reale
Begehbarkeit. Alle Sperren und Zugänge müssen vor Ort gepflegt werden; diese Karte
ist kein Evakuierungs- oder Rettungsleitsystem. Andere vorhandene Planungsansichten
können weiterhin grobe Gehzeitschätzungen anzeigen; sie sind keine Wegfreigabe.

## Kartenanbieter und Datenfluss

OSM-Rasterkacheln werden nach bewusster Aktivierung direkt von
`https://tile.openstreetmap.org` geladen, mit sichtbarer Attribution und normalem
Browsercache. IP-Adresse, Browserdaten, Referer und der angefragte Kartenausschnitt
gehen dabei an den Kartenanbieter. Keine Besucher-GPS-Daten, Adresssuche, API-Keys,
neue Bibliothek, Vorabdownloads oder Offline-Kachelpakete. Automatisierte Tests
fangen sämtliche Kachelanfragen ab und verwenden Fixtures.

Die Kacheln sind eine Online-Unterlage. Bei Ladefehlern bleiben eigene Punkte,
Sperren und Wege sichtbar. Der Service Worker speichert keine externen Kacheln.
[OSM-Kachelnutzungsrichtlinie](https://operations.osmfoundation.org/policies/tiles/)
beachten: Standarddienst ohne Verfügbarkeitszusage. Vor einem größeren Live-Einsatz
Anbieter/Kapazität und Betreiber-Datenschutzhinweise prüfen; alternativ einen
geeigneten eigenen bzw. vertraglichen Kartendienst integrieren. Es wurde kein
kostenpflichtiger Dienst eingerichtet.

## Speicherung und Veröffentlichung

- Additive Migration `worker/migrations/0022_map_plan.sql`: nullable `map_plan`
  im Festival. Alte Datensätze bleiben ohne Standort und Wegenetz.
- Optionales versioniertes `festival.mapPlan` im Bundle; bestehende Kategorien und
  1000 × 940 Pin-Koordinaten bleiben erhalten. Symbole sind zusätzliche Metadaten.
- API validiert auch Entwürfe auf Schema, endliche Werte, Grenzen und Mengen.
  Freigegebene Pläne müssen mit vollständigen Bühnen-/Ortspositionen in derselben
  atomaren Datenbankoperation geschrieben werden. Normale Admin-/Mandantenrechte
  gelten unverändert.
- Geometrieänderungen, ältere Karten-Schreibvorgänge ohne `mapPlan`, Bühnenpflege,
  Timetable-Import und Snapshot-Wiederherstellung setzen die Freigabe zurück.
- Veröffentlichung erst nach Review: Migration, kompatiblen Worker und Frontend
  gemeinsam übernehmen. Alte iOS-Builds ignorieren neue Felder; die neue
  Wegdarstellung erfordert später einen eigenen App-Build und Geräteprüfung.
- Die freigegebene Übernahme erfolgt über PR #64/#65 und die main-Pipeline. Gemeinsame
  Statusdokumente bei Integration mit den parallelen Nachträgen #62/#63 abgleichen.

## Prüfungen

`npm run test:map` prüft Schema, Mauerumweg, Sperren, getrennte Netze, explizite
Zugänge, konkave Umrisse und geografische Umrechnung. `npm run test:admin` enthält
zusätzlich den vollständigen Zeichen-/Speicherablauf, Wegvorschau, Rückgängig,
Fehlerspeicherung, offline Kartenunterlage, Tastaturpositionierung und 320-px/axe.
API-Tests prüfen Persistenz, atomare Zurückweisung, Mandantentrennung und alte
Schreibwege. Die Migrationstests prüfen den Erhalt der Altdaten.
Aktuelle Ergebnisse stehen in `REALM_PROGRESS.md` und im PR.
