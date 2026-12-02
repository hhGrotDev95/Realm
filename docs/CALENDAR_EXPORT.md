# Kalenderexport

## Vertrag und Grenzen

„Plan als Kalenderdatei“ exportiert die ausgewählten, nicht abgesagten Acts.
„Kalenderdatei exportieren“ im Act-Detail exportiert den einzelnen Auftritt.
Die Datei ist eine Momentaufnahme. Änderungen oder Absagen werden nicht nachträglich
in einen fremden Kalender übertragen. Stabile Ereignis-IDs unterstützen die
Zuordnung; ob erneuter Import aktualisiert oder Duplikate erzeugt, entscheidet die
Kalender-App. Die enthaltene 15-Minuten-Erinnerung ist keine native Realm-Erinnerung
und garantiert weder Übernahme noch Benachrichtigung.

Die Veranstaltungszeit wird mit `FESTIVAL.timezone` in einen festen UTC-Zeitpunkt
umgerechnet (`DTSTART`/`DTEND` mit `Z`). Ein Set um 01:30 Uhr nach dem Festivalabend
23. Januar in Prag liegt am 24. Januar um 00:30 UTC. Eine Kalender-App darf es in
der eingestellten lokalen Zeitzone anzeigen; der Zeitpunkt bleibt gleich.
Ungültige, fehlende oder nicht eindeutig exportierbare Zeitdaten sollen keine
irreführende Kalenderdatei erzeugen. Sonderzeichen und Zeilenumbrüche sind nach
RFC 5545 maskiert, Zeilen werden nach UTF-8-Bytes gefaltet.

Im Browser wird eine `.ics`-Datei heruntergeladen. Die Meldung bestätigt nur den
Start des Downloads. In der iPhone-Hülle stellt `RealmCalendarExport` eine echte
temporäre Datei dem iOS-Systemmenü zur Verfügung. Erst dessen Ergebnis beendet
die wartende Aktion. Abbrechen bleibt still; Fehler erzeugen eine übersetzte
Fehlermeldung. Es gibt keinen automatischen zweiten Download nach Abbruch/Fehler.
Der Dateiexport fordert keinen Kalenderzugriff an und schreibt keine Kalendereinträge.
Ein erfolgreich abgeschlossenes Systemmenü belegt eine Übergabe, keinen Import.

Der native Code begrenzt Größe und Dateinamen, hält die Datei bis zum Dialogende
vor und räumt sie danach auf. Nach Prozessabbruch verbliebene Dateien im eigenen
temporären Exportordner werden bei einem späteren Aufruf nach 24 Stunden entfernt.
Die Datei enthält Festival-/Act-Daten, keine Profil-, Recovery- oder Crew-Daten.

## Stand vom 2. Dezember 2026

Codevorbereitung auf `codex/realm-calendar-prep`, Basis `aca4ff48`, veröffentlicht
als PR #60 mit Quellstand `c5455503`. Nach dem zunächst reinen Codeauftrag wurde
das iPhone angeschlossen: Realm 1.0 Build 7 ist mit vorhandenem Geräteprofil
signiert, über Build 6 installiert und normal gestartet. Quellmetadaten nennen
den sauberen Commit `c5455503`; alle 53 Webdateien stimmen mit der App überein.
Unabhängiger Code-Review ohne Befunde. Die Installation belegt noch keine
Kalenderabnahme. Hannes bestätigt Profil/Favoriten, Einzelact-Systemmenü, stillen
Abbruch und Wiederöffnung. Unter den Zielen erscheint nur „In Dateien sichern“
oder anderes Teilen, kein Kalender/Hinzufügen. Ein direkter Import aus diesem
Systemmenü ist damit auf diesem Gerät nicht verfügbar; tatsächlicher Import,
Planexport und Offline-Ablauf bleiben offen.
Prüfergebnisse und Veröffentlichungsstand stehen in der jüngsten Übergabe in
`REALM_PROGRESS.md`. Browser-Tests simulieren die native Bridge und ersetzen weder
die Systemoberfläche noch den tatsächlichen Import. A2b/B4 bleiben offen.

## Erster Prüfstand: Build 8

Commit `805a7eb8` enthält den direkten Editor. Xcode-Simulatorbuild, signiertes
Release-Archiv, Payload-/Transportprüfungen und 17 Chromium-Kalenderfälle sind
bestanden. Das App-Store-Connect-Paket ist als TestFlight Internal Only erfolgreich
hochgeladen und von Apple zur Verarbeitung angenommen. Hannes bestätigt die
TestFlight-Installation und erhaltene Profildaten/Favoriten sowie Titel/Datum/Uhrzeit
im Editor, stillen Abbruch und Wiederöffnung. Tatsächliches Speichern sowie
Plan-/Offline-Fälle bleiben offen.

Die neue Simulator-Instanz installierte die App, ihr Start meldete jedoch einen
Systemdienstfehler (`-308`). Dieser Simulatorlauf belegt daher keinen nativen Editorablauf;
die getrennte iPhone-Rückmeldung bestätigt Editor/Abbruch, aber noch kein Speichern.
Bridge-Mocks und Kompilierung ersetzen diese Nachweise nicht.

## CI-Nachprüfung · 02.12.2026

Push-CI für Quellcommit `ec62a60a24c8e76a2351df6cba9f995c58b6f595`
[46952889816](https://github.com/hhGrotDev95/Realm/actions/runs/46952889816)
und PR-CI [46952173982](https://github.com/hhGrotDev95/Realm/actions/runs/46952173982)
bestanden. Alle fünf PR-Jobs sind grün: Web, API, Browser Firefox, Browser WebKit
und Live. Kalenderfälle bestanden zusätzlich in Chromium; Smoke-, Chat- und
Sharing-Prüfungen bestanden ebenfalls. Owner-PR-Lauf
[46952173968](https://github.com/hhGrotDev95/Realm/actions/runs/46952173968)
bestand Build, Tests, UI und Bundle; Deploy wurde übersprungen. Diese automatisierten
Browser-Bridge-Fälle belegen keine native EventKit-UI oder gespeicherten Termine.
Hannes bestätigt zusätzlich das tatsächliche Speichern in Build 8: Nach Kontrolle
in Apple Kalender lautet die Rückmeldung „Termin gespeichert, Angaben stimmen“
(Titel, Datum und Uhrzeit). Das ist ein Nutzerbefund am iPhone, keine automatische
Kalenderauslesung. Anschließend bestätigt er „Beides klappt, Netz wieder an“
für das Speichern eines zweiten Test-Acts nach Flugmodus/WLAN aus und App-Neuöffnung
sowie den Plan-Dateiexport über „In Dateien sichern“ als `.ics`. Der Nutzer hat
das Netz wiederhergestellt. Ein Mehrfachimport der Plan-Datei, Duplikatverhalten
der Ziel-App, Alarmzustellung, Simulator-UI und iOS-16.4-Laufzeit bleiben unbestätigt.
Weitere Details und verbleibende Schritte stehen in `IOS_SIMULATOR.md` und der
jüngsten Übergabe in `REALM_PROGRESS.md`.

## Ablauf der Kalender-Geräteprüfung

1. Aktueller Prüfstand ist Build 8 über TestFlight. Profil/Favoriten, Einzelact-
   Editor mit Speichern, Abbruch/Wiederöffnung, Offline-Speichern und Plan-Datei
   sind laut Hannes bestätigt; die Schritte unten beschreiben den Prüfablauf.
2. Mit ausdrücklich als Testdaten bezeichneten Acts Plan und Einzelact exportieren.
   Systemmenü, vollständigen Dateinamen und Rückkehr zur App prüfen. Abbrechen darf
   keine Erfolgs-/Fehlermeldung oder zweite Übergabe auslösen.
3. Ab Build 8 den separaten Button „Zum Kalender hinzufügen“ prüfen: vorausgefüllter
   Editor, Speichern, stiller Abbruch, interaktives Schließen und Wiederöffnung.
   Build 7 hat diesen Button noch nicht; die Dateiübergabe bleibt separat.
4. Einen separaten Testkalender verwenden. Titel, Bühne, Datum, Nachtwechsel und
   Beginn/Ende vergleichen; enthaltene Erinnerung und Verhalten bei erneutem Import
   festhalten. Keine privaten Kalendereinträge auslesen oder dokumentieren.
5. Nach vorherigem Datendownload offline wiederholen. Zeitzone bei Bedarf bewusst
   ändern und danach zurückstellen. Auch Fehlermeldung, erneuten Versuch und
   Bedienbarkeit nach Hintergrundwechsel prüfen.
6. Nur selbst erzeugte Testtermine nach Rücksprache bereinigen. Beobachtungen mit
   Gerät/OS/Build festhalten; kein Gate allein durch Build oder Browsermock abhaken.

## Direkter Einzelact-Editor

Auf iOS 17 und neuer erscheint im Act-Detail zusätzlich „Zum Kalender hinzufügen“.
`getCapabilities` prüft die Unterstützung; bei fehlender Bridge, Fehler oder älterem
iOS bleibt nur der Dateiexport. `addEvent` öffnet `EKEventEditViewController` mit
Titel, Bühne/Ort, Genre/Festival, Start/Ende, Festivalzeitzone und einer editierbaren
15-Minuten-Erinnerung. ICS und Editor verwenden denselben Zeitresolver.

Der Systemeditor übernimmt das nutzerbestätigte Hinzufügen ohne Kalender-Lesezugriff
und ohne angeforderte Kalenderberechtigung. Realm liest keine bestehenden Termine
oder Kalender aus. Erst das Delegate-Ergebnis `saved` erzeugt „Termin im Kalender
gespeichert.“; Abbrechen, einschließlich interaktivem Schließen, bleibt still.
Fehler erlauben einen neuen Versuch, ohne automatischen Datei-Download. Dateiübergabe
und Editor teilen eine native Präsentationssperre. Beide Aktionen sind während einer
laufenden Aktion im Act-Detail deaktiviert. Alle neuen Texte sind deutsch/englisch.

Jeder erneute bestätigte Editoraufruf kann einen weiteren Termin anlegen; Realm führt
keine Duplikatprüfung oder spätere Synchronisierung aus. Der Hinweis an der Aktion
benennt den einzelnen Termin und die fehlende Aktualisierung. Auf iOS 16.4 bleibt
nur der Dateiexport verfügbar.

Die Bereinigung alter temporärer Exportdateien liest deren Änderungszeit ausschließlich
im App-Container. Das App-Manifest deklariert dafür
`NSPrivacyAccessedAPICategoryFileTimestamp` mit Grund `C617.1`. Es ersetzt keine
Datenschutzangaben zur gesamten App in App Store Connect.

Ein Plan mit mehreren Acts braucht eine eigene Entscheidung: direktes Schreiben
über EventKit verlangt eine Schreibberechtigung und eine verständliche Behandlung
von Teilergebnissen und wiederholtem Import. Deshalb bleibt der Plan zunächst
Dateiexport. Weder Editor noch Datei sind ein automatischer Abgleich mit späteren
Timetable-Änderungen. Bereits vorhandene private Termine werden nicht ausgelesen.

## Quellen

- [RFC 5545: iCalendar](https://www.rfc-editor.org/rfc/rfc5545.html) – Datum/Zeit,
  Textmaskierung, UID und Zeilenfaltung.
- [Apple: UIActivityViewController](https://developer.apple.com/documentation/uikit/uiactivityviewcontroller)
  – vom Benutzer gewählte Dateiübergabe; verfügbare Ziele sind plattformabhängig.
- [Capacitor: eigene iOS-Plugins](https://capacitorjs.com/docs/plugins/ios)
  – Registrierung und Promise-Grenze der lokalen Bridge.
- [Apple: EventKit und EventKitUI](https://developer.apple.com/documentation/eventkit/accessing-calendar-using-eventkit-and-eventkitui)
  – Kalendereditor ohne Kalenderzugriff ab iOS 17 und Grenzen direkter Schreibzugriffe.
- [Apple: Editor-Delegate](https://developer.apple.com/documentation/eventkitui/ekeventeditviewdelegate)
  – Ergebnis des nutzerbedienten Editors.
