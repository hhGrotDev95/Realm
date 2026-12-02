# App Store Connect und TestFlight

**Stand: 02.12.2026**

## Geprüfter Status

- Der App-Eintrag **Realm** wurde in App Store Connect angelegt: iOS, Primärsprache Deutsch, Bundle-ID `app.realm.festival`, SKU `realm-ios`, Version 1.0 „In Vorbereitung zur Übermittlung“. Keine neue Vereinbarung akzeptiert. Nach ausdrücklicher Nutzerfreigabe wurde Build 8 erfolgreich als **TestFlight Internal Only** hochgeladen; Xcode bestätigt „Uploaded package is processing“ und „EXPORT SUCCEEDED“. Hannes bestätigt inzwischen die Installation von Build 8 über TestFlight sowie erhaltene Profildaten/Favoriten und Kalendereditor/Abbruch/Wiederöffnung.
- In der App-Liste wird ein offener Händlerstatus für eine EU-Einreichung angezeigt.
- Die Vorprüfung fand lokal die vorhandene Apple-Development-Identität. Xcodes anschließende automatische Distributionssignierung und der erfolgreiche interne Upload belegen den tatsächlich verwendbaren Apple-Verteilweg.
- Historischer Ausgangspunkt: Development-Build 7 erhielt die Profildaten und öffnete die Kalenderdatei im Systemmenü, dort erschien jedoch kein Kalenderziel. Dies war der Anlass für den direkten Einzelact-Editor in Build 8.
- Native Version `1.0`; Bundle-ID `app.realm.festival`; natives Staging-Backend: <https://realm-staging.heidlhannes95.workers.dev>.
- PR #60 enthält jetzt den direkten Kalendereditor im Commit `805a7eb8`. Der frühere Datei-Code `c5455503` hatte fünf grüne CI-Jobs; für `805a7eb8` wurde bislang kein neuer GitHub-Lauf beobachtet. Aktuelle lokale Nachweise: Xcode-Simulatorbuild, signiertes Release-Archiv, Kalender-/ICS-/Transporttests, 17 Chromium-Kalenderfälle, 18 Chromium-Smoke-Abläufe, 603 Übersetzungen und 15 Portaltests. Firefox/WebKit blieben wegen lokaler Browserinstallation offen. Unabhängiger Review ohne Implementierungsbefund; ein Browsertest-Wartefehler wurde korrigiert.

## Ablauf

1. Der einmalige App-Eintrag ist angelegt: `Realm`, Deutsch, `app.realm.festival`, `realm-ios`. Diesen bestehenden Eintrag für sämtliche weiteren Realm-Builds verwenden.
2. Für TestFlight einen signierten Release-Archiv-Build erstellen, validieren und zu App Store Connect hochladen. Nach der Verarbeitung den Build einer internen TestFlight-Gruppe zuweisen. Erst danach kann er von den eingeladenen internen Testern in TestFlight installiert werden.
3. Für Updates denselben App-Eintrag weiterverwenden und jeweils eine höhere Buildnummer hochladen. Kein neues App-Record pro Update.
4. Eine öffentliche App-Store-Einreichung ist ein eigener, späterer Freigabeschritt. Dafür müssen unter anderem Store-Metadaten, Datenschutzangaben, Altersfreigabe und Supportinformationen bereitstehen; Betreiber- und EU-Händlerstatus sind ebenfalls zu klären. Der derzeit offene Händlerstatus ist noch kein Nachweis der Einreichungsbereitschaft.

TestFlight verteilt App-Builds zum Testen; es deployt das Backend nicht. Der angegebene Build nutzt Staging, dessen Bereitstellung ist separat zu behandeln. Der lokale Development-Profilstatus ersetzt weder ein signiertes Release-Archiv noch dessen Validierung und Upload.

## Technische Vorbereitung für Build 8

Die Projekt-Buildnummer ist auf 8 erhöht; die Marketingversion bleibt 1.0. Der
neue Einzelact-Kalendereditor benötigt iOS 17+, die übrige App weiterhin mindestens
16.4. Das gebündelte App-Privacy-Manifest deklariert die belegte Nutzung von
Datei-Zeitstempeln im eigenen temporären Exportordner (`C617.1`). Es ersetzt nicht
die gesonderten Angaben zur App-Datenerhebung im Store.

Die eigentlichen Runtime-Tests können im [Xcode-Simulator](IOS_SIMULATOR.md)
stattfinden. Sie benötigen kein USB-iPhone. Nach Prüfung des Quellstands folgt
`npm run ios:sync`, dann in Xcode **Product → Archive** mit dem iOS-Geräteziel.
Das Archiv vor Distribution auf Version/Build, Quellmetadaten, eingebettete Assets,
Signatur und Privacy-Manifest prüfen. Das Release-Archiv aus sauberem `805a7eb8` wurde mit der vorhandenen Development-Identität
gebaut und seine Signatur geprüft. Alle 53 Webdateien stimmen mit Ausgabe und Archiv
überein. Für den ausdrücklich freigegebenen Upload hat Xcode die automatische
Distributionssignierung erfolgreich durchgeführt. Version 1.0/Build 8 ist intern
hochgeladen; Hannes hat anschließend die erfolgreiche TestFlight-Installation bestätigt.

Für diesen Staging-Build wurde nach ausdrücklicher Nutzerfreigabe **TestFlight Internal Only**
gewählt. Er kann nicht für externe Tests oder eine öffentliche Store-Einreichung
verwendet werden. Ein späterer Release benötigt einen neuen passenden Build.

Im Organizer führt **TestFlight & App Store** zur normalen Distribution.
**TestFlight Internal Only** ist eine gesonderte Auswahl für ausschließlich interne
Builds, die später nicht für externe Tests oder eine Store-Einreichung verwendet
werden können. Die Auswahl bewusst treffen. Keine externe Testergruppe und keine
öffentliche Store-Einreichung als Nebenwirkung der internen Vorbereitung starten.

Nach Upload/Apple-Verarbeitung müssen gegebenenfalls Export-Compliance-Angaben
beantwortet werden; keine unbelegte Verschlüsselungseinstufung setzen. Anschließend
Build und Testhinweise einer internen Gruppe zuweisen. Das iPhone installiert den
Build über Apples TestFlight-App. Backend-Deployments bleiben separat.

## Apple-Hilfe

- [App-Eintrag erstellen](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/)
- [Builds hochladen](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds)
- [TestFlight-Überblick](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/)

Die abschließende Gruppen-/Testerzuweisung konnte in dieser Sitzung nicht verifiziert werden: Die Bedienungsschnittstelle für Safari und den Ersatzbrowser lief wiederholt in Timeouts. Kein Uploadfehler; Apple hat das Paket angenommen. Beim nächsten Zugang denselben App-Eintrag und Build 8 prüfen, nicht erneut mit derselben Buildnummer hochladen.

### Rückmeldung zur Verarbeitung

Nach „Export-Compliance fehlt“ beantwortete Hannes die Verschlüsselungsfrage und
meldete anschließend **„Bereit zum Testen“**. Dies ist eine Nutzerbestätigung,
keine zusätzlich durch Browserautomation beobachtete Statusansicht. Die technische
Bestandsprüfung fand System-HTTPS/Keychain, SHA-256 über Web Crypto bzw. Apple
CommonCrypto und Zufallsfunktionen; eingebettet sind nur Capacitor/Cordova, keine
zusätzliche Verschlüsselungsbibliothek wurde gefunden. Es handelt sich um eine
gezielte Bestandsprüfung, nicht um vollständiges Reverse Engineering.

[Apple: Verschlüsselung ausschließlich im Betriebssystem](https://developer.apple.com/help/app-store-connect/reference/app-information/export-compliance-documentation-for-encryption)

Nach Bestandsprüfung und Eigentümerbestätigung ist
`ITSAppUsesNonExemptEncryption=false` für künftige Builds in der Quell-Info.plist
hinterlegt. Der bereits hochgeladene Build 8 enthält diesen Schlüssel noch nicht;
dessen Angabe wurde in App Store Connect beantwortet. Neue SDKs oder
Verschlüsselungsfunktionen erfordern eine neue Prüfung. Der nächste Upload muss
eine höhere Buildnummer als 8 verwenden.

### TestFlight-Gerätebestätigung

Hannes bestätigt **Build 8 installiert** und anschließend **Alles klappt, Daten
 erhalten** für Profil/Favoriten, Einzelact-Editor mit Titel/Datum/Uhrzeit, Abbrechen
und Wiederöffnung ohne Fehler. Es wurde ausdrücklich noch kein Termin im privaten
Kalender gespeichert. Tatsächliches Speichern und weitere Plan-/Offline-Fälle
bleiben offen. Die fehlgeschlagene Browsersteuerung verhindert keinen erfolgreichen
Verteilnachweis: Upload ist technisch belegt, Installation und Bedienung sind als
Nutzerrückmeldung dokumentiert.
