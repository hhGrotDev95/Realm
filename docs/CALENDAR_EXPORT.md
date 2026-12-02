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

Codevorbereitung auf `codex/realm-calendar-prep`, Basis `aca4ff48`.
Es gibt keinen neuen signierten/auf dem iPhone installierten Build und keinen
neuen Gerätenachweis. Build 6 bleibt der letzte installierte Stand. Automatische
Prüfergebnisse und Veröffentlichungsstand stehen in der jüngsten Übergabe in
`REALM_PROGRESS.md`. Browser-Tests simulieren die native Bridge und ersetzen weder
die Systemoberfläche noch den tatsächlichen Import. A2b/B4 bleiben offen.

## Nächster Gerätetermin

1. Einen neuen Testbuild mit gleicher App-/Signierungsidentität erstellen und
   datenerhaltend installieren; Buildnummer, Quellstand und Artefakt festhalten.
2. Mit ausdrücklich als Testdaten bezeichneten Acts Plan und Einzelact exportieren.
   Systemmenü, vollständigen Dateinamen und Rückkehr zur App prüfen. Abbrechen darf
   keine Erfolgs-/Fehlermeldung oder zweite Übergabe auslösen.
3. Ein verfügbares Importziel prüfen. **Die Anwesenheit von Apple Kalender oder
   ein direktes Hinzufügen ist noch nicht belegt.** Falls kein brauchbarer Import
   möglich ist, bleibt der Teilumfang offen; dann einen gezielten Importweg planen.
4. Einen separaten Testkalender verwenden. Titel, Bühne, Datum, Nachtwechsel und
   Beginn/Ende vergleichen; enthaltene Erinnerung und Verhalten bei erneutem Import
   festhalten. Keine privaten Kalendereinträge auslesen oder dokumentieren.
5. Nach vorherigem Datendownload offline wiederholen. Zeitzone bei Bedarf bewusst
   ändern und danach zurückstellen. Auch Fehlermeldung, erneuten Versuch und
   Bedienbarkeit nach Hintergrundwechsel prüfen.
6. Nur selbst erzeugte Testtermine nach Rücksprache bereinigen. Beobachtungen mit
   Gerät/OS/Build festhalten; kein Gate allein durch Build oder Browsermock abhaken.

## Referenzen

- [RFC 5545: iCalendar](https://www.rfc-editor.org/rfc/rfc5545.html) – Datum/Zeit,
  Textmaskierung, UID und Zeilenfaltung.
- [Apple: UIActivityViewController](https://developer.apple.com/documentation/uikit/uiactivityviewcontroller)
  – vom Benutzer gewählte Dateiübergabe; verfügbare Ziele sind plattformabhängig.
- [Capacitor: eigene iOS-Plugins](https://capacitorjs.com/docs/plugins/ios)
  – Registrierung und Promise-Grenze der lokalen Bridge.
