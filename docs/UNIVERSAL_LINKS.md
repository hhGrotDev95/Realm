# Einladungslinks in der iPhone-App

## Verhalten

Crew-Einladungen behalten das vorhandene HTTPS-Format
`/?f=<festival>&join=<code>`. Bei eingerichteter Apple-Domain-Zuordnung öffnet iOS
diesen Link in Realm; ohne installierte App bleibt die Website das Ziel.
Der App-Start wählt das verlinkte Festival vor dem Laden des Profils dieser
Festivalansicht. Eine bereits geöffnete App nimmt die Einladung ebenfalls an.
Innerhalb desselben Festivals bleibt die App geöffnet, beim Festivalwechsel
lädt sie die gebündelte Oberfläche mit dem neuen Festival neu.

Die Crew-Ansicht zeigt die Einladung. **Erst „Beitreten“ sendet eine Anfrage.**
Ein bestehender Crew-Beitritt wird nicht automatisch verlassen oder ersetzt.
Die Einladung bleibt sichtbar, bis sie angenommen oder ignoriert wird; eine
vorhandene Crew muss vor einem anderen Beitritt bewusst verlassen werden.
Ist das Crew-Modul abgeschaltet, zeigt die App einen entsprechenden Hinweis.

Ein bereits gespeichertes Festival lässt sich offline öffnen. Die Einladung
bleibt gespeichert; zum Beitreten ist Netz erforderlich. Ein unbekanntes oder
noch nicht gespeichertes Festival zeigt den bestehenden Fehlerzustand mit
Wiederholung und Rückkehr zum zuletzt erfolgreich geladenen Festival.
Auch dort kann ein neuer gültiger Einladungslink geöffnet werden.

## Eingabe- und Sitzungsgrenzen

- Native Links sind auf `https://realm-staging.heidlhannes95.workers.dev/`
  begrenzt. Es werden genau `f` und `join` erwartet, ohne Benutzerinfo,
  fremden Port, Fragment, Admin-Pfad oder zusätzliche Parameter.
- Festival-Slugs enthalten 2–40 Kleinbuchstaben, Ziffern oder Bindestriche;
  Crew-Codes haben zwei Vierergruppen aus dem vorhandenen Code-Alphabet.
  Swift und TypeScript prüfen die Eingabe separat. Kein Linktext wird ausgeführt
  und keine entfernte URL in die native WebView geladen.
- Der native Posteingang hält nur die neueste nicht behandelte Einladung im
  Arbeitsspeicher. Cold-Start-Aktivitäten werden vor Aufbau der WebView erfasst.
  Die Bridge meldet Verfügbarkeit; `consumeLink` entnimmt die URL einmalig.
  Ein WebView-Neuladen ersetzt alte Listener und spielt konsumierte Links nicht ab.
- Vor einem Festivalwechsel werden die bisherigen Profildaten und die Outbox
  unter ihrem bisherigen Festival gespeichert. Schlägt das Speichern fehl,
  bleibt die App dort und zeigt den Fehler. Sitzungsgeheimnisse bleiben in der
  bestehenden Keychain-Ablage. Während eines Sitzungswechsels wartet der Link.
- Eine neue Einladung beendet die noch ausstehende Namens-/Beitrittsaktion der
  vorherigen Einladung. Eine bereits abgesendete Anfrage wird dadurch nicht
  zurückgenommen; ihre Antwort entfernt jedoch keine neuere Einladung.

## Apple- und Hosting-Konfiguration

Das iOS-Target enthält `App.entitlements` mit
`applinks:realm-staging.heidlhannes95.workers.dev`. `RealmUniversalLinkOrigin`
in der Info.plist und `VITE_PUBLIC_APP_URL` müssen dazu passen; der native
Asset-Build bricht bei Abweichung ab. Build 9 (Version 1.0) ist als sauberes
Release-Archiv erstellt und mit `codesign --verify --deep --strict` geprüft.
Die 53 gebündelten Webdateien waren bytegleich. Das signierte App-Entitlement
enthält exakt die oben genannte Domain; das Provisionierungsprofil enthält
Associated Domains. Der automatische
Distributionsexport wurde als `TestFlight Internal Only` geprüft, einschließlich
`testFlightInternalTestingOnly=true` und `get-task-allow=false`; der Upload war
erfolgreich. Apples Verarbeitung wurde nach dem Upload begonnen; Verfügbarkeit und
Installation auf dem iPhone sind noch nicht bestätigt. Build 8 bleibt der bestätigte Gerätestand und enthält diese Funktion
noch nicht.

Der Worker ist so implementiert, dass `/.well-known/apple-app-site-association`
vor dem SPA-Fallback als öffentliches JSON für GET/HEAD ohne Login, Weiterleitung
oder Datenbankzugriff bedient wird.
`APP_LINKS_APP_ID` ist nur in `env.staging` gesetzt. Der Wert
`WWD3BX28GT.app.realm.festival` wurde am signierten Build-8-Archiv als
`application-identifier` geprüft. Ohne gültige Konfiguration antwortet der Worker
mit 404. Die AASA-Regeln beschränken den App-Einstieg auf Root-Links mit Festival
und Einladungscode; nichtleere Fragmente werden ausgeschlossen. Die genauere
Validierung verbleibt zusätzlich in der App. Die Datei enthält keine Passkeys-
oder `webcredentials`-Freigabe.

Der signierte Build 9 und sein Profil enthalten den Associated-Domains-Anspruch.
PR #60/#61 sind integriert; main-CI und öffentliche Staging-Nachprüfung bestanden.
Der AASA-Endpunkt liefert das benötigte JSON für GET/HEAD und Apples Bot.
Apples CDN hält bei der Nachprüfung noch eine ältere 404-Fehlerantwort aus der
Zeit vor dem Deployment. Daher sind CDN-Aktualisierung und tatsächliche
App-Aktivierung weiterhin offen. Erst nach gültiger CDN-Zuordnung Build 9 über
TestFlight installieren und die Linköffnung am Gerät prüfen.
Apples CDN und die Geräte halten Zuordnungen im Cache; verzögerte Aktivierung ist
getrennt von App-Routingfehlern zu diagnostizieren. Keine bestehende App löschen,
nur um den Cache neu zu laden; Profildaten und Outbox müssen erhalten bleiben.

## Prüfungen

```sh
npm run test:native
npm run test:native:links
npm run test:invitations
npm test --prefix worker
node scripts/check-app-links.mjs https://realm-staging.heidlhannes95.workers.dev WWD3BX28GT.app.realm.festival
```

`test:native:links` benötigt lokal Swift und prüft den tatsächlichen Foundation-
Validator/Posteingang. `test:invitations` nutzt zwei synthetische Festivals und eine
simulierte Bridge; diese Browserfälle belegen keine iOS-Entitlement-Auflösung.
Der letzte Befehl liest ausschließlich den veröffentlichten AASA-Endpunkt.
Aktuelle Ergebnisse, Quellcommit und Veröffentlichungsstand stehen in der jüngsten
Übergabe in `REALM_PROGRESS.md`.

Am iPhone: Einladung aus Nachrichten/Notizen öffnen (Safari kann Navigation
innerhalb derselben Domain bewusst im Browser halten). Geschlossene und bereits
geöffnete App, anderes Festival, vorhandene Crew, Offline-Cache und unbekanntes
Festival getrennt prüfen. Vor „Beitreten“ darf keine Anfrage erfolgen. Browser-
Fallback ohne App sowie Rückkehr nach Abbruch ebenfalls kontrollieren.

## Primärquellen

- [Apple: Associated Domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains)
- [Apple: AASA-Komponenten](https://developer.apple.com/documentation/bundleresources/applinks/details-swift.dictionary/components-swift.dictionary)
- [Apple: Universal Links diagnostizieren](https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links)
- Capacitor 8.5.3: installierte `CAPSceneDelegateProxy.swift`, `JSExport.swift`
  und `CAPPlugin.m` für Scene-Weitergabe und Listener-Lebenszyklus.
