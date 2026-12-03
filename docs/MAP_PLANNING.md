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

## Gestaltete Flächen und räumliche Vorschau

Das Folgepaket auf codex/realm-map-design erweitert den Editor um eigene
Vektorflächen, getrennte Zeichenhilfen und eine räumliche Vorschau.

1. Festivalposition und Maßstab übernehmen. Für Standorte in Tschechien lässt
   **Luftbild ČR laden** amtliche ČÚZK-Orthofotos nach bewusster Aktivierung laden.
   Für andere Standorte bleiben OpenStreetMap und **Zeichenhilfe hochladen**.
2. Die Deckkraft der Zeichenhilfe einstellen. Die hochgeladene Zeichenhilfe ist
   lokal und wird beim Verlassen des Editors verworfen; sie ist kein öffentlicher
   Bildplan. **Bildplan veröffentlichen** bleibt die getrennte vorhandene Funktion.
3. Unter **Neue Fläche** Bereich, Bühnenfläche, Gebäude, Camping, Gastronomie,
   Grün-, Wasser- oder Sperrfläche wählen. **Fläche zeichnen** setzt Eckpunkte;
   **Fläche abschließen** erzeugt das Polygon. **Rechteck setzen** ist der schnelle
   Einstieg. Noch offene Zeichnungen verhindern Speichern und lösen den
   vorhandenen Schutz vor versehentlichem Verlassen aus.
4. Name, Farbe, Schriftgröße, Textwinkel und Höhe einstellen; Beschriftung oder
   ganze Fläche verschieben. Eckpunkte lassen sich ziehen, numerisch bearbeiten,
   per Pfeiltasten bewegen sowie einfügen/entfernen. Duplizieren, Löschen,
   Rückgängig/Wiederholen und Ebenenreihenfolge sind enthalten. Flächen und
   Beschriftungen können zum Nachzeichnen vorübergehend ausgeblendet werden.
5. Gebäude, Wasser und Sperrflächen starten als gesperrte Flächen. Der Schalter
   **Fläche für Wege sperren** bestimmt die tatsächliche Routing-Sperre. Offene
   Segmente und Ortszugänge dürfen deren Umrisse weder kreuzen noch berühren.
   Farbe und Höhe allein bestimmen keine Begehbarkeit.
6. Die **3D-Vorschau** zeigt den gestalteten Plan ohne Arbeitsluftbild. Sie ist
   eine dreh- und zoombare schematische Extrusion der Polygone (2,5D), keine
   Photogrammetrie oder vermessene Geländetopografie. Höhen sind zur Lesbarkeit
   überhöht; Labels und Punkte bleiben sichtbar. Die Besucher-Webkarte zeigt die
   Flächen in 2D; unter **Ebenen → 3D-Vorschau** steht dieselbe Vorschau bereit.

Der optionale design-Block im vorhandenen MapPlan v1 enthält höchstens 60 Flächen
mit je 60 Punkten, Farben, Textposition/-winkel, Höhen 0–60 m, Sperrstatus,
Hintergrundfarbe und Quellenkennzeichnung. Er wird mit dem Plan gespeichert;
keine neue Datenbankmigration. Auch Entwürfe müssen kreuzungsfreie, gültige
Flächen enthalten. Die API erhält den unbekannten Designblock bei Schreibzugriffen
älterer Editoren und entzieht dabei deren Wegefreigabe. Alte native Builds zeigen
weiterhin ihre bisherige Karte; neue Darstellung benötigt später ein App-Update.

### Amtliche Luftbilder und Quellenangabe

ČÚZK stellt Ortofoto ČR kostenfrei unter CC BY 4.0 bereit. Der Editor fordert einen
sichtbaren Ausschnitt über WMS 1.1.1 in EPSG:3857 an; keine Verwechslung mit dem
nationalen EPSG:5514-Kachelraster. Ein öffentlicher GetMap-Abruf bei Most wurde
mit HTTP 200/image/jpeg geprüft. Kein Konto, API-Key, Abo oder kostenpflichtiger
Dienst wurde eingerichtet. Die ungefähr geprüfte Länderbox dient nur der
Bedienhilfe; sie garantiert nicht für jeden Ausschnitt verfügbare Bilddaten.

Die Unterlage wird nur online und nach Aktivierung direkt von ags.cuzk.gov.cz
bezogen. Der Dienst erhält IP/Browserdaten und den Kartenausschnitt. Keine
Besucher-GPS-Daten, Hintergrunddownloads oder Service-Worker-Kachelpakete.
Bei einem Fehler bleiben eigene Geometrien editierbar. Der Provider und CC BY 4.0
sind sichtbar verlinkt; Geometrieänderungen bei aktiver ČÚZK-Unterlage markieren
den gespeicherten Plan als daraus bearbeitet. Dieser Quellenhinweis bleibt auch
in der bildlosen Besucher- und 3D-Ansicht erhalten. Eigene Bildvorlagen brauchen
passende Nutzungsrechte und einen zum Maßstab passenden, nordorientierten Ausschnitt.

Bilder können älter sein als der Festivalaufbau. Türen, Zäune, temporäre Sperren,
Wege und freigegebene Ortszugänge müssen weiterhin vor Ort geprüft werden.
Luftbilder werden nicht automatisch in vermessene Geometrie umgewandelt.

**Satellit bei Google Maps** bleibt eine zusätzliche externe Ansicht mit Mittelpunkt
und ungefähr passendem Zoom des Editor-Ausschnitts. Sie lädt vor dem Klick nichts
von Google und überträgt keine eigenen Zeichnungen. Sie wird nicht als Quelle
zum Ableiten eigener Straßen-/Gebäudeumrisse angeboten.

Quellen, geprüft am 03.12.2026:
- https://geoportal.cuzk.gov.cz/Default.aspx?lng=CZ&mode=TextMeta&metadataID=CZ-CUZK-ORTOFOTO-R&side=ortofoto
- https://ags.cuzk.gov.cz/arcgis1/services/ORTOFOTO/MapServer/WMSServer?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetCapabilities
- https://creativecommons.org/licenses/by/4.0/
- https://developers.google.com/maps/documentation/urls/get-started
- https://cloud.google.com/terms/maps-platform/eea

### Stage-Vorlagen und Größe

Sechs eigene, generische Vorlagen stehen zur Verfügung: klassische Stage,
Seitenflügel, Türme, Zelt-Grundriss, Rundbühne und Halbrund. Ein Klick setzt eine
neue Bühnenfläche in die Mitte des sichtbaren Ausschnitts. Die Vorlagen erzeugen
keine Line-up-Bühnen und kopieren keine Marken-/Festivalmodelle. Sie sind anfangs
für Wege gesperrt; nach tatsächlicher Geländekontrolle kann das angepasst werden.

Der quadratische Griff außerhalb der ausgewählten Fläche skaliert den ganzen
Grundriss. Auch Pfeiltasten sind möglich. Breite und Tiefe sind mit gesetztem
Kartenmaßstab in Metern einstellbar, sonst in Planeinheiten. „Proportionen
beibehalten“ koppelt beide Maße. „Flächendrehung (°)“ dreht um den Mittelpunkt.
Die Maße folgen den eigenen Achsen der gedrehten Fläche. Beschriftung und
Geometrie bewegen sich gemeinsam; zu große oder außerhalb liegende Ergebnisse
werden abgewiesen. Freigabe zurücksetzen und Rückgängig funktionieren wie bei
anderen Geometrieänderungen. Eckpunkte bleiben individuell editierbar.

Die optionale `rotation` pro Fläche erhält deren Bearbeitungsachsen beim erneuten
Öffnen; die eigentliche Form bleibt weiterhin in `points` gespeichert. Kein
Schemawechsel und keine neue Migration. 2D bleibt immer der Einstieg in die
Karte. 3D wird ausschließlich ausdrücklich über „3D-Vorschau“ geöffnet; Schließen
oder Escape führt zurück zur 2D-Ansicht.
