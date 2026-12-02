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
Die App fordert keinen Kalenderzugriff an und schreibt keine Kalendereinträge.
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

## Nächster Gerätetermin

1. Build 7 ist als Update installiert; Profil/Favoriten sind laut Hannes erhalten.
   Einzelact-Systemmenü, Abbruch und Wiederöffnung sind bestätigt.
2. Mit ausdrücklich als Testdaten bezeichneten Acts Plan und Einzelact exportieren.
   Systemmenü, vollständigen Dateinamen und Rückkehr zur App prüfen. Abbrechen darf
   keine Erfolgs-/Fehlermeldung oder zweite Übergabe auslösen.
3. **Auf dem geprüften iPhone fehlt Kalender/Hinzufügen im Systemmenü.**
   Der Import-Teilumfang bleibt offen. Als nächsten Codeschritt einen gezielten
   nativen Importweg prüfen; die vorhandene Dateiübergabe allein erfüllt ihn nicht.
4. Einen separaten Testkalender verwenden. Titel, Bühne, Datum, Nachtwechsel und
   Beginn/Ende vergleichen; enthaltene Erinnerung und Verhalten bei erneutem Import
   festhalten. Keine privaten Kalendereinträge auslesen oder dokumentieren.
5. Nach vorherigem Datendownload offline wiederholen. Zeitzone bei Bedarf bewusst
   ändern und danach zurückstellen. Auch Fehlermeldung, erneuten Versuch und
   Bedienbarkeit nach Hintergrundwechsel prüfen.
6. Nur selbst erzeugte Testtermine nach Rücksprache bereinigen. Beobachtungen mit
   Gerät/OS/Build festhalten; kein Gate allein durch Build oder Browsermock abhaken.

## Geplanter direkter Import

Der nächste enge Schritt ist ein zusätzlicher Einzelact-Editor mit
`EKEventEditViewController` auf iOS 17 und neuer. Apple erlaubt damit das
nutzerbestätigte Hinzufügen ohne Kalender-Leseberechtigung. Nur das Delegate-Ergebnis
`saved` darf als gespeichert gelten; Abbrechen bleibt still. Auf iOS 16.4 bleibt
der Dateiexport verfügbar. Diese Erweiterung ist noch nicht implementiert.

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
