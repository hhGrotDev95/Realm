# Admin-Bedienung und Bearbeitungsschutz

Die Konsole unter `/#admin` bleibt Teil des Web-Builds. Der Kartenentwurf benötigt
zusätzlich Worker und D1-Migration 0023. Die Entwicklung erfolgt in einer eigenen
Arbeitskopie, unabhängig von der laufenden iPhone-Arbeitskopie.
Eine spätere Veröffentlichung muss mit dem gemeinsamen Web-Release abgestimmt
werden. Ein eigener Admin-Deploy ist noch nicht eingerichtet.

## Bedienung

- Veröffentlichte Festivals starten mit einer Übersicht: Festivalstatus,
  vorhandene Datenprüfungen, Schnellzugriffe und letzte protokollierte Vorgänge.
  Fehlgeschlagene Abrufe bleiben sichtbar und lassen sich wiederholen. Entwürfe
  starten weiterhin im Einrichtungsassistenten.
- Ungespeicherte Inhalte werden angezeigt. Bereichs-, Festival- und relevante
  Datensatzwechsel sowie Abmelden verlangen eine bewusste Verwerfbestätigung.
  Abbrechen behält die Eingaben. Browser-Neuladen/Schließen erhält einen
  `beforeunload`-Schutz, soweit der Browser diesen unterstützt.
- Während Speichern, Importprüfung oder Datei-Einlesen sind die Konsole und ihre
  Navigation gesperrt. Die Bearbeitung wird nach Abschluss wieder freigegeben.
- Server-, Verbindungs- und Sitzungsfehler lassen Formularinhalte stehen.
  Eine zwischenzeitlich entfernte Meldung behält den Text zum Kopieren.
- Festival- und Plattform-Rechtstexte werden getrennt gespeichert. Das Speichern
  eines Formulars verwirft den anderen Entwurf nicht.
- Geänderter eingefügter Timetable-Text verwirft die alte Importprüfung. Er muss
  vor dem Import neu geprüft werden. Der Audit-Endpunkt unterscheidet einen
  Import-Testlauf nicht vom eigentlichen Import; die Übersicht behauptet deshalb
  aus einem solchen Protokolleintrag allein keinen erfolgreichen Datenimport.

Der Schutz umfasst Meldungen, Auftritte, FAQ, Branding, Module, Bühnen, Karte,
Rechtstexte, Festivalanlage, Import, Zeitzone/Freigabebestätigungen und
Moderationsbegründungen. Anmelde- und Zugangsdatenformulare sind kein
Entwurfsspeicher.

## Persönliche Kartenentwürfe

Ein persönliches, angemeldetes Admin-Konto erhält je Festival einen eigenen
Zwischenstand. Nach 1,8 Sekunden ohne inhaltliche Änderung oder mit **Jetzt
sichern** speichert Realm im Hintergrund. Erst die Bestätigung „Privater
Zwischenstand gesichert“ bedeutet, dass der Server die Änderungen angenommen hat.
Das ändert weder die gemeinsame Karte noch den Freigabestatus. In der Übersicht
ist die Sicherung als eigener Vorgang erkennbar. Beim Plattform-Schlüssel ist
die automatische Sicherung aus.

Beim erneuten Öffnen lässt sich der Zwischenstand fortsetzen, herunterladen
oder nach Bestätigung löschen. **Gespeicherte Karte öffnen** behält den
Zwischenstand und deaktiviert die automatische Sicherung für diese Ansicht.
Die JSON-Datei dient als Kopie; ein Datei-Import ist nicht eingebaut.
Der Zwischenstand enthält auch offene Gelände- und Flächenzeichnungen, den
Arbeitsschritt, Kartenausschnitt, gewählte Luftbildquelle und ggf. das hochgeladene
Besucherbild. Lokale Zeichenhilfen, Luftbildkacheln, ungeprüfte Kartenlinks,
Anmeldedaten und der Rückgängig-Verlauf sind nicht enthalten.

**Karte speichern** übernimmt die geprüften Daten in die Festivalkarte. Bei
veröffentlichten Festivals ist das eine Änderung für Besucher. Der Worker prüft
die Kartenversion und entfernt nur die exakt zugehörige persönliche Sicherung.
Ist eine andere Karte bereits neuer, bleibt sie erhalten. Der ältere Entwurf
kann als Datei heruntergeladen, aber nicht über die neuere Karte gelegt werden.
Eine ältere Browser-Version ohne Versionsnummer muss vor dem Speichern neu laden.

## Grenzen und nächste Schritte

Andere Entwürfe bleiben im Arbeitsspeicher dieses Tabs, ohne neue Kopie in localStorage
oder sessionStorage. Browser-/Prozessabsturz, mobile Prozessbeendigung oder bewusst
bestätigtes Verlassen können sie weiterhin verlieren. Eine abgelaufene Sitzung
behält Eingaben, bietet aber noch keine erneute Anmeldung innerhalb des Editors.
Bei einem Verbindungsabbruch kann ein Schreibauftrag auf dem Server bereits
angekommen sein; das Paket führt keine automatische Wiederholung oder
Idempotenzschlüssel ein.

Der Versionsvergleich gilt für den Karteneditor. Weitere Formulare, eine
Wiederanmeldung direkt im Editor und ein separater Admin-Deploy bleiben offen.
Die Datenprüfungen ersetzen weder Veranstalterfreigabe noch rechtliche Prüfung.

## Prüfungen

`npm run test:admin` verwendet ausschließlich simulierte API-Antworten auf einem
eigenen lokalen Port. 22 Szenarien prüfen unter anderem die Platzierung per
Maus, Hilfslinien, blockierte Wegvorschauen, die Wiederaufnahme einer Skizze,
konkurrierende Zwischenstände, den geführten Editor, Teilfehler der Übersicht, die
320-px-Ansicht und axe, Verwerfen/Abbrechen, Festival-/Datensatzwechsel, gesperrte
laufende Vorgänge, Fehler/Wiederholung, Sitzungsablauf, entfernte Meldungen,
getrennte Rechtstexte und Importprüfung. Die Suite läuft in der vorhandenen
Chromium-/Firefox-/WebKit-CI.

`npm run test:live` prüft die bestehende Konsole gegen einen lokalen Worker und
lokale D1. Der Wechsel mit erhaltenem Meldungsentwurf bestätigt jetzt ausdrücklich
den Warnhinweis. `SMOKE_PORT=4349 npm run test:e2e` erlaubt einen eigenen Port,
wenn eine andere Arbeitskopie den Standardport bereits nutzt.

Der datierte Eintrag in `REALM_PROGRESS.md` und der PR nennen die tatsächlichen
Prüfergebnisse. Browsertests sind keine native iPhone-Abnahme.
