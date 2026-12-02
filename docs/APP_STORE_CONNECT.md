# App Store Connect und TestFlight

**Stand: 02.12.2026**

## Geprüfter Status

- Der App-Eintrag **Realm** wurde in App Store Connect angelegt: iOS, Primärsprache Deutsch, Bundle-ID `app.realm.festival`, SKU `realm-ios`, Version 1.0 „In Vorbereitung zur Übermittlung“. Keine neue Vereinbarung akzeptiert; noch kein Build hochgeladen.
- In der App-Liste wird ein offener Händlerstatus für eine EU-Einreichung angezeigt.
- Lokal ist eine gültige Apple-Development-Signierungsidentität vorhanden. Eine lokale Apple-Distribution-Identität wurde nicht gefunden. Das blockiert Cloud-Signing nicht allein und belegt keine Distributionsbereitschaft.
- Development-Build 7 ist signiert, über Build 6 installiert und normal gestartet. Das bisherige Geräteprofil wurde wiederverwendet; alle 53 Webdateien stimmen mit der gebauten App überein. Hannes bestätigt erhaltenes Profil/Favoriten und das Einzelact-Systemmenü samt stillem Abbruch und Wiederöffnung. iOS bietet darin keinen Kalenderimport an; der direkte Importweg bleibt offen.
- Native Version `1.0`; Bundle-ID `app.realm.festival`; natives Staging-Backend: <https://realm-staging.heidlhannes95.workers.dev>.
- PR 60 mit Kalendercode `c5455503` ist offen; CI: 5 Checks grün. Unabhängiger Reviewer am 02.12.2026 ohne Befunde.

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
Signatur und Privacy-Manifest prüfen. Die lokale Development-Identität allein
belegt noch keine erfolgreiche App-Store-Distribution.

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
