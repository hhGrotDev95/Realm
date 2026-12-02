# iOS-Tests mit Xcode

Realm kann ohne angeschlossenes iPhone im iOS-Simulator laufen. Die App verwendet
dabei dieselbe Capacitor-Hülle und dieselben Swift-Plugins wie der Gerätebuild.
Der Simulator braucht eine zu Xcode passende iOS-Laufzeit; ein installiertes SDK
allein reicht nicht. Laufzeiten stehen in Xcode unter Settings → Components bereit.

## Wiederholbarer Ablauf

1. `npm run ios:sync` erzeugt die gebündelten Staging-Assets und synchronisiert sie
   nach `ios/App/App/public`. `dist-ios/native-build.json` nennt Commit und Dirty-Status.
2. `npm run ios:open` öffnet das Xcode-Projekt. Scheme **App** und einen verfügbaren
   iPhone-Simulator auswählen; mit **Run** bauen und starten. Für den Simulator wird
   keine Apple-Distribution-Signatur benötigt.
3. Eine eigene Simulator-Instanz für Realm verwenden. Dort keine persönliche
   Apple-ID anmelden; nur synthetische Profile und Kalendertermine testen.
4. Bei einem neuen Build dieselbe Instanz verwenden, damit auch Zustandserhalt und
   Updates geprüft werden. Einen leeren Erststart separat auf einer neuen Instanz
   prüfen; nicht dafür den vorhandenen Teststand löschen.

Für eine reine Kompilierung ohne laufenden Simulator:

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App \
  -configuration Debug -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath /private/tmp/realm-ios-simulator \
  CODE_SIGNING_ALLOWED=NO build
```

## Kalenderprüfung ab Build 8

- Einen nicht abgesagten zukünftigen Test-Act öffnen. Auf iOS 17+ erscheint
  **Zum Kalender hinzufügen** zusätzlich zum Dateiexport.
- Titel, Ort, Start/Ende, Festivalzeitzone und 15-Minuten-Erinnerung im echten
  Systemeditor prüfen. Das Öffnen darf keine Kalender-Leseberechtigung anfordern.
- Abbrechen, erneut öffnen und interaktiv schließen. Kein Erfolgs-/Fehlertoast,
  keine hängende Aktionssperre. Nachfolgender Dateiexport muss weiterhin öffnen.
- Einen synthetischen Termin im Simulator speichern. Nur danach darf Realm die
  Speicherung melden. Wiederholtes Speichern kann einen weiteren Termin erzeugen.
- Nach vorherigem Datendownload offline wiederholen. Festival-Nachtzeiten und
  andere Gerätezeitzonen zusätzlich mit eindeutig benannten Testdaten prüfen.
- Auf iOS 16.4 bleibt nur der Dateiexport verfügbar. Ein Test auf einer neueren
  Laufzeit belegt diesen älteren Laufzeitpfad nicht.

## Welche Nachweise getrennt bleiben

`npm run test:native` prüft die JavaScript-Verträge; `npm run test:calendar` prüft
die Oberfläche mit einer simulierten Capacitor-Bridge. Beide führen keinen
Swift-Systemdialog aus. Ein Xcode-Build belegt die Kompilierung, erst der
Simulatorlauf die dort beobachtete native Bedienung.

Der Simulator ersetzt keine TestFlight-Installation, Distributionsprüfung,
Geräteperformance, reale Sensoren, Push-Zustellung oder längere Hintergrundtests.
Die abschließenden iPhone-Tests erfolgen über TestFlight. Ein Simulator-Ergebnis
allein schließt A2b/B4 oder die Store-Gates nicht ab.

[Apple: Auf simulierten oder physischen Geräten ausführen](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices)

## Lokaler Nachweis vom 02.12.2026

Xcode 27.2 kompiliert Build 8 aus sauberem `805a7eb8` erfolgreich. Die offizielle
arm64-Laufzeit iOS 27.2 (24B8117) ist installiert; eine separate QA-Instanz wurde
angelegt und die App installiert. Der anschließende Start scheiterte mit
`NSMachErrorDomain -308 (ipc/mig) server died`. Ein isoliertes XCUITest-Projekt
kompiliert; der erste Testlauf scheiterte an demselben Launcherfehler vor Ausführung
der UI-Assertions. Nach gezieltem Neustart startete der App-Prozess direkt; der
XCUITest-Runner begann anschließend einen Test, blieb aber vor der ersten
abgeschlossenen Assertion beim App-Start hängen. Der isolierte Lauf wurde nach
begrenzter Wartefrist beendet, nur die QA-Instanz heruntergefahren. Beide XCResult-
Verzeichnisse sind unvollständig und kein Simulator-UI-Funktionstest ist bestanden.

Die Browserbedienungs-Schnittstelle für DeviceHub/Safari war in dieser Sitzung
zusätzlich wiederholt nicht erreichbar. Unabhängig davon bestätigt Hannes Build 8
über TestFlight auf seinem iPhone: Profil/Favoriten erhalten, Editorangaben geprüft,
Abbrechen und Wiederöffnung erfolgreich. Tatsächliches Speichern und weitere
Offline-Fälle bleiben offen.
