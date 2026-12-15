# Festivalposition und Wegeplanung

Die Festivalverwaltung gehört zum Web-Build. Der tatsächliche Auslieferungsstand
ist unter [Entwicklungsstand](https://realm-staging.heidlhannes95.workers.dev/development)
nachprüfbar. Die lokale Arbeit an der Kartenbedienung kann diesem Stand voraus sein.
Die bestehende iPhone-Arbeitskopie und TestFlight-Verteilung bleiben unabhängig.

## Geführter PC-Editor

Im Zeichenmodus setzt ein Klick einen Eckpunkt, Ziehen verschiebt die Karte.
Rückgängig/Wiederholen wirken auf die offenen Punkte, danach auf die Karte
(Strg+Z, Strg+Y, ⌘Z, ⇧⌘Z). [Persönliche Zwischenstände](ADMIN_EDITING.md)
werden getrennt von der Festivalkarte gesichert.

Die privaten Zwischenstände erfordern vor dem Worker-Update die additive D1-Migration
`0023_map_drafts.sql`. Die normale Besucherantwort bleibt gleich. Die Konsole
liest `?editor=map` mit `festival.mapRevision` und schickt sie als `baseRevision`
beim Karten-PUT mit. Fehlende Version: 428; Konflikt: 409. Das D1-Batch prüft
die Version für jede Änderung und erhöht sie zuletzt. Auch Bühnenpflege,
Import und Snapshot-Wiederherstellung erhöhen sie. Das persönliche
`map-draft` nutzt eine eigene Revisionskennung, sodass eine veraltete
Tab-Kopie keinen anderen Entwurf ändern oder löschen kann.

Der Editor ist für die Arbeit am PC mit Maus und Tastatur ausgelegt. Eine
Werkzeugleiste direkt an der Karte wählt Auswahl, Verschieben, Gelände, Stages,
Durchgänge, Wege, Sperren, Orte und Flächen. Rechts stehen die Einstellungen zum
aktiven Schritt oder ausgewählten Objekt. Kartenunterlagen, Stageformen und
weitere Einstellungen sind zunächst eingeklappt. **Alle Einstellungen anzeigen**
öffnet bei Bedarf die vollständigen bisherigen Bearbeitungsmöglichkeiten.

1. **Standort:** Koordinaten oder einen vollständigen Kartenlink eintragen und
   **Standort mit Luftbild anzeigen** wählen. Thüringen nutzt GDI-Th, Tschechien
   ČÚZK, andere Orte OSM. Die Suche verändert keine bestehenden Ortspositionen.
2. **Gelände:** Vier Punkte setzen und **Gelände übernehmen**. Zoomen und Ziehen
   bleiben möglich. Zusätzliche Camping-, Festival-, See- oder Parkplatzflächen
   lassen sich mit dem Polygon-Lasso zeichnen und nach dem Schließen benennen.
3. **Stages:** Vorhandene Stage-Symbole an ihren Platz ziehen. Formvorlagen,
   Größe und Drehung stehen rechts bereit; neue Line-up-Stages werden weiterhin
   unter **Bühnen** angelegt. Formen und Line-up-Stages bleiben getrennte Objekte.
4. **Durchgänge:** Tore und Übergänge anklicken. Ein Durchgang auf einem vorhandenen
   Weg teilt diesen und bleibt verbunden. Ein Marker allein öffnet keine Wand.
5. **Wege:** Start-Stage anklicken, Wegpunkte setzen, Ziel-Stage anklicken. Die
   Ortszugänge werden dabei mitgespeichert. Bestehende Punkte/Durchgänge innerhalb
   von 14 Bildschirm-Pixeln rasten ein; Punkte nahe der gezeichneten Linie werden
   eingebunden. Ein Klick nahe einer bestehenden offenen Kante setzt einen
   verbundenen Abzweig. Bloßes Kreuzen zweier Linien ohne Verbindungspunkt verbindet
   sie nicht. Unzulässige Verbindungen werden ohne Teiländerung zurückgewiesen.
6. **Sperren:** Wände und Zäune als Linien zeichnen. **Neue Linie beginnen** trennt
   Sperren. An Durchgängen eine tatsächliche Lücke lassen; eine durchgehende Wand
   verhindert die Route auch bei vorhandenem Durchgangsmarker.
7. **Stände:** Standtyp auswählen, auf die Karte klicken und Name, Symbol/Farbe
   oder Details rechts bearbeiten. Weitere Parkplätze und Flächen bleiben über
   **Weitere Flächen** jederzeit ergänzbar.
8. **Prüfen & speichern:** Start/Ziel testen, tatsächliche Begehbarkeit prüfen und
   speichern. Unvollständige Pläne dürfen als Entwurf gespeichert werden. Nach
   erneutem Öffnen eines verankerten Plans sind alle Schritte direkt erreichbar.

Beim Anlegen führen **Zurück** und **Weiter** durch die Schritte; spätere Werkzeuge
werden erst im Verlauf freigeschaltet. Eine offene Lasso-/Geländezeichnung zuerst
abschließen oder verwerfen. Ein Speichern zwischendurch ist möglich. Der Schritt
selbst ist keine veröffentlichte Festivalinformation und keine Wegefreigabe.

Auswahl/Positionierung funktioniert per Maus, numerischen X/Y-Feldern und
Pfeiltasten (Umschalt: größerer Schritt). Zoom, Verschieben und bis zu 30 Schritte
Rückgängig/Wiederholen unterstützen die Pflege. Fehler lassen Eingaben erhalten.
3D ist eine optionale Vorschau. Persönliche Zwischenstände liegen auf dem
Server. Bei konkurrierenden Änderungen verhindert die Versionsprüfung das
Überschreiben. Eine automatische Zusammenführung ist weiterhin offen.

### Objekte platzieren und Wege prüfen

- **Auswahl zeigen** holt einen ausgewählten Stand, eine Bühne oder eine
  Fläche in die Ansicht. Zum Verschieben das Objekt direkt ziehen oder
  **Auf Karte platzieren** wählen und die neue Position anklicken. Eine
  Fläche behält ihre Form und ihren Beschriftungsabstand. Am Rand stoppt
  die gesamte Form. Mit der Escape-Taste lässt sich die Platzierung abbrechen.
- **An Hilfslinien einrasten** richtet neue Stände und verschobene Objekte
  an den Symbolen und Beschriftungspunkten anderer sichtbarer Flächen aus.
  Die beiden Achsen rasten unabhängig ein. Mit gedrückter Alt-Taste lässt
  sich ein Punkt frei platzieren. Die Hilfslinien ändern keine Wegverbindungen.
- Beim Zeichnen eines Wegs oder einer Wand zeigt eine gestrichelte Linie
  den nächsten Abschnitt. Die Meterangabe setzt einen eingestellten Maßstab
  voraus. Die Wegvorschau berücksichtigt nahe Durchgänge und bestehende
  Kreuzungen. Ein Klick bestätigt den Abschnitt.
- **Route testen** öffnet die Auswahl von A und B direkt auf der Karte.
  Die gelbe Linie zeigt den berechneten Gehweg. **Ganzen Weg zeigen** passt
  den Ausschnitt an. Bei einer Bearbeitung bleibt die Strecke zur Kontrolle
  sichtbar und wird neu berechnet. Rot gestrichelte Linien zeigen ungültige
  Verbindungen oder Zugänge. **Problemstelle zeigen** springt zur ersten
  Unterbrechung der gewählten Verbindung. Der Routentest erteilt keine
  Wegefreigabe. Prüfe das Gelände vor der Freigabe anhand des aktuellen Aufbaus.

### Bestehende Pläne neu abgrenzen

Beim erneuten Setzen der vier Geländepunkte werden bereits geografisch verankerte
Stages, Orte, Wege, Sperren, Flächen und Labels in den neuen Arbeitsbereich
umgerechnet. Ihre geografischen Positionen bleiben erhalten. Vorhandene Objekte
vergrößern bei Bedarf den Arbeitsbereich, werden aber nicht automatisch in die
neue Geländegrenze verschoben. Grenzen und Zugänge deshalb erneut prüfen; die
Wegefreigabe wird zurückgesetzt. Der Arbeitsbereich bleibt auf 10 km begrenzt.
Beim ersten Verankern eines alten Plans ohne Koordinaten bleibt dessen relatives
Layout erhalten und muss auf der Luftbildunterlage positioniert werden.

Ein bereits veröffentlichter Bildplan mit geografischem Anker verhindert die
automatische Neuabgrenzung: zuerst bewusst entfernen, da seine Ausrichtung nicht
verlustfrei umgerechnet werden kann. Eine lokale Bild-Zeichenhilfe wird beim
Übernehmen des neuen Bereichs ausgeblendet. Offene Lassos und vier-Punkte-Entwürfe
blockieren Speichern sowie Undo/Redo, bis sie übernommen oder verworfen wurden.
Nach der ersten Standortsuche muss der Geländeanker bestätigt werden, bevor neue
Flächen auf der Unterlage gezeichnet werden können.

## Freie Flächen und feste Wege

**Frei begehbare Fläche** ist eine ausdrückliche Eigenschaft der Kartenfläche.
Neue Camping-, Bereichs- und Grünflächen erhalten sie zunächst; bestehende
Dekorationsflächen werden nicht automatisch freigeschaltet. Gesperrte Flächen
können nicht gleichzeitig frei begehbar sein. Ein Wechsel zu Gebäude, Stage,
Wasser oder Sperrfläche schaltet freie Begehbarkeit aus und setzt die Wegefreigabe
zurück. Auch sonstige Geometrieänderungen benötigen eine erneute Prüfung.

Innerhalb freigegebener Freiflächen berechnet die Karte sichtbare, freie
Verbindungen und Umwege um eingetragene Hindernisse. Explizite Wege verbinden
getrennte Flächen. Dadurch ist **Campingwiese → Straße → Eingang → freie
Festivalfläche** möglich, ohne ein künstliches Wegenetz durch die ganze Wiese zu
zeichnen. Orte innerhalb einer solchen Fläche brauchen keinen separaten
Zugangs-Wegpunkt; außerhalb brauchen sie weiterhin einen ausdrücklichen Zugang.
Die Linienprüfung berücksichtigt die gesamte Strecke, auch konkave Grenzen,
Lücken zwischen Flächen, Seen, Gebäude und Zäune. Gesperrte Wegkanten sind für
freie Verbindungen ebenfalls Hindernisse. Eine fehlende Route wird niemals durch
eine ungeprüfte Luftlinie ersetzt.

Die Berechnung nutzt einen begrenzten Sichtbarkeitsgraphen (höchstens 700 Punkte),
mit kleinen Versätzen um Hindernisecken. Sehr komplexe Pläne oder schmale Spalten
können deshalb ohne Route bleiben; kein Anspruch auf den mathematisch kürzesten
oder barrierefreien Weg. Der Plan ist schematisch und muss anhand freigegebener
Veranstalterdaten bzw. vor Ort geprüft werden. Dies ist kein Rettungsleitsystem.

Das optionale `walkable`-Feld ergänzt das bestehende Version-1-Dokument, ohne
Datenbankmigration. Durchgänge sind gewöhnliche Knoten mit `gateN`-Kennung.
Ältere Editoren dürfen Begehbarkeitsangaben gleichnamiger Flächen nicht still
löschen; die API erhält sie bei fehlendem Feld und nimmt die Freigabe zurück.
Explizites `false` oder eine Sperrung wird respektiert. Alte native App-Builds
berechnen diese neue Freiflächenroute noch nicht; ein Web-Deploy aktualisiert
keinen installierten iPhone-Build.

GPS liefert nur die Position. Straßenrouting benötigt zusätzlich die Wege- und
Zugangsdaten des Anbieters; temporäre Zäune und Festivaldurchgänge sind damit nicht
als bekannt vorauszusetzen. Auch Google nennt mögliche Lücken bei Fußwegen in
seiner [Routes-Dokumentation](https://developers.google.com/maps/documentation/routes/route-opt).
Dieses Paket fügt keinen GPS-Zugriff, Straßenimport, Routinganbieter, API-Key oder
Bezahldienst hinzu. Außerhalb des gepflegten Plans gibt es keine neue Navigation.

## Kartenanbieter und Datenfluss

OSM-Rasterkacheln werden nach bewusster Aktivierung direkt von
`https://tile.openstreetmap.org` geladen, mit sichtbarer Attribution und normalem
Browsercache. IP-Adresse, Browserdaten, Referer und der angefragte Kartenausschnitt
gehen dabei an den Kartenanbieter. Keine Besucher-GPS-Daten, Adresssuche, API-Keys,
neue Bibliothek, Vorabdownloads oder Offline-Kachelpakete. Automatisierte Tests
fangen sämtliche Kachelanfragen ab und verwenden Fixtures.

Die freie Admin-Kamera fordert höchstens 64 sichtbare Kacheln pro Ausschnitt an;
die Besucherkarte bleibt auf ihren Arbeitsbereich begrenzt.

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
- Nach erfolgter Übernahme in `main` prüft die CI den gemeinsamen Stand. Bei
  erfolgreicher Prüfung liefert die Staging-Pipeline den aktuellen Hauptstand aus.
- PR #72 ergänzt die Migration `0023_map_drafts.sql`. Private Skizzen werden bei
  persönlicher Anmeldung automatisch gesichert. Nur **Karte speichern** ändert die
  gemeinsame Festivalkarte.

## Prüfungen

`npm run test:map` prüft Schema, Mauerumweg, Sperren, getrennte Netze, explizite
Zugänge, konkave Umrisse und geografische Umrechnung. `npm run test:admin` enthält
zusätzlich den vollständigen Zeichen-/Speicherablauf, Wegvorschau, Rückgängig,
Fehlerspeicherung, offline Kartenunterlage, Tastaturpositionierung und 320-px/axe.
API-Tests prüfen Persistenz, atomare Zurückweisung, Mandantentrennung und alte
Schreibwege. Die Migrationstests prüfen den Erhalt der Altdaten.
Zusätzliche Workflow-Prüfungen decken den freien Kamerazoom, Welt-Kachelgrenzen,
das verlustfreie Neuabgrenzen, Lasso-Schließen, vorläufige Namen und die
Trennung von Navigation und ungespeicherten Inhalten ab. Aktuelle Ergebnisse
stehen in `REALM_PROGRESS.md` und im PR.

## Gestaltete Flächen und räumliche Vorschau

Das Folgepaket auf codex/realm-map-design erweitert den Editor um eigene
Vektorflächen, getrennte Zeichenhilfen und eine räumliche Vorschau.

1. Festivalposition und Maßstab übernehmen. Für Standorte in Thüringen oder Tschechien lässt
   **Luftbild Thüringen laden** bzw. **Luftbild ČR laden** amtliche
   Orthofotos nach bewusster Aktivierung laden.
   Für andere Standorte bleiben OpenStreetMap und **Zeichenhilfe hochladen**.
2. Die Deckkraft der Zeichenhilfe einstellen. Die hochgeladene Zeichenhilfe ist
   lokal und wird beim Verlassen des Editors verworfen; sie ist kein öffentlicher
   Bildplan. **Bildplan veröffentlichen** bleibt die getrennte vorhandene Funktion.
3. Unter **Neue Fläche** Bereich, Bühnenfläche, Gebäude, Camping, Gastronomie,
   Grün-, Wasser- oder Sperrfläche wählen. **Fläche zeichnen** setzt Eckpunkte;
   **Fläche abschließen**, der Startpunkt oder Enter erzeugt das Polygon. **Rechteck setzen** ist der schnelle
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
sichtbaren Ausschnitt nach 250 ms Kameraruhe über WMS 1.1.1 in EPSG:3857 an; keine Verwechslung mit dem
nationalen EPSG:5514-Kachelraster. Während des Verschiebens bleibt das zuletzt
geladene Bild an seinen ursprünglichen geografischen Koordinaten. Ein öffentlicher GetMap-Abruf bei Most wurde
mit HTTP 200/image/jpeg geprüft. Kein Konto, API-Key, Abo oder kostenpflichtiger
Dienst wurde eingerichtet. Die ungefähr geprüfte Länderbox dient nur der
Bedienhilfe; sie garantiert nicht für jeden Ausschnitt verfügbare Bilddaten.

Die Unterlage wird nur online und nach Aktivierung direkt von ags.cuzk.gov.cz
bzw. www.geoproxy.geoportal-th.de bezogen. Der Dienst erhält IP/Browserdaten und den Kartenausschnitt. Keine
Besucher-GPS-Daten, Hintergrunddownloads oder Service-Worker-Kachelpakete.
Bei einem Fehler bleiben eigene Geometrien editierbar. Der Provider und CC BY 4.0
sind sichtbar verlinkt; Geometrieänderungen bei aktiver amtlicher Unterlage markieren
den gespeicherten Plan als daraus bearbeitet. Beide Quellen bleiben bei einem
Anbieterwechsel kumulativ erhalten; auch ältere Editoren können gespeicherte
Quellenangaben nicht durch einen normalen Speichervorgang entfernen. Bei offenen Lassos und
Geländepunkt-Entwürfen bleibt diese Herkunft auch dann erhalten, wenn die
Unterlage vor dem Abschließen ausgeblendet wird. Dieser Quellenhinweis bleibt auch
in der bildlosen Besucher- und 3D-Ansicht erhalten. Eigene Bildvorlagen brauchen
passende Nutzungsrechte und einen zum Maßstab passenden, nordorientierten Ausschnitt.

**Thüringen / Heidewitzka:** Der frei zugängliche TLBG-Dienst **DOP20** liefert
Farbluftbilder über den Layer `th_dop` (20 cm Bodenauflösung), WMS 1.1.1 und
EPSG:3857. GetCapabilities und ein echter JPEG-Abruf bei Hildburghausen wurden
am 03.12.2026 geprüft. Die Quellenangabe lautet nach AGNB vom 14.09.2026
**© GDI-Th / CC-BY 4.0**, mit getrennten Links auf GDI-Th und die Lizenz.
Abgeleitete Geometrie trägt zusätzlich „bearbeitet“ auch ohne sichtbares Luftbild.
Diese Luftbildintegration benötigt keine Google-Kartenabrufe oder Google-Abrechnung. Die Auswahl
verwendet ungefähre Dienst-Ausdehnungen, keine exakten Landesgrenzen; an Rändern
können leere Bildbereiche vorkommen. Manuelle Quellenwahl und OSM bleiben verfügbar.
Die Bilder werden weder in Festivaldokumente noch in den Offline-Cache übernommen.

**Koordinaten kontrollieren:** Ungefähre Startkoordinaten positionieren nur die
Kamera. Straßen, erkennbare Gebäude und Zufahrten mit dem Veranstalterplan
abgleichen, bevor die vier Geländepunkte übernommen werden. Die Unterlage ist
bereits georeferenziert; Bildausschnitt und Geometrie verwenden dieselbe
Mercator-Transformation. Automatisierte Tests prüfen Bild-Ecken und Innenpunkte
nach Zoomen und Verschieben sowie die geografische Erhaltung beim Neuabgrenzen.
20 cm bezeichnet die Bodenauflösung des Bildes, keine Zusage einer 20-cm-genauen
Einzeichnung oder Vermessung. Die tatsächliche Geländezuordnung und temporäre
Aufbauten sind damit nicht automatisch bestätigt.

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
- https://www.geoproxy.geoportal-th.de/geoproxy/services/DOP20?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetCapabilities
- https://tlbg-onlineshop.thueringen.de/fileadmin/user_upload/UEbersichten/agnb-tlbg.pdf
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
