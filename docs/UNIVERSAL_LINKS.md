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
erfolgreich. Build 9 wurde verarbeitet und ist laut Hannes über TestFlight
installiert. Build 8 enthält diese Funktion nicht.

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
PR #60/#61 sind integriert; Main-CI und spätere öffentliche Staging-Nachprüfung
bestanden. Apple-CDN-Anfragen lieferten am 03.12.2026 (Europe/Berlin) um 00:43
HTTP 200 mit korrektem Inhalt, um 00:45 noch 404 und um 00:46 sowie über drei
getrennte Verbindungen/an unterschiedliche Kanten um 00:47:38 jeweils HTTP 200
mit identischem korrektem Inhalt. Das belegt erfolgreiche CDN-Abrufe an diesen Zeitpunkten, nicht
die Aktualisierung aller Caches oder Geräteaktivierung.

Hannes bestätigt Build 9 über TestFlight installiert. Kalter Nordlicht- und warmer
Link mit Ziel Realm Open Air öffnen auf dem Gerät den Browser; der warme Linkversuch
belegt nicht, dass Realm Open Air zuvor geöffnet war. Langdruck bietet keine
Realm-Option. Die kopierte URL ist exakt die kanonische synthetische Nordlicht-
Adresse `https://realm-staging.heidlhannes95.workers.dev/?f=nordlicht&join=ABCD-EFGH`.
Developer Diagnostics meldet „Opens Installed Application“ / URL Universal Link
für `WWD3BX28GT.app.realm.festival`, trotzdem erscheint der Browser; auch ein
frischer Rohtext-Link in einer neuen Notiz führt dorthin. Ein nativer Link-Erfolg
ist nicht belegt. Ein konkreter AASA-, Entitlement- oder Routingfehler ist nicht
festgestellt; die lokale Diskrepanz bleibt zu untersuchen. Profil-/Favoritenerhalt
auf Build 9 wurde nicht berichtet.

Nach vollständigem iPhone-Neustart hat Hannes Realm über das App-Symbol geöffnet
und danach den Nordlicht-Link aus Notizen angetippt; er öffnete weiterhin den
Browser. Das ist ein beobachteter Routingbefund, keine AASA-Cache-Invalidierung.
Bislang gab es keinen neuen Build, keine App-Löschung und keine Neuinstallation.
Der gefilterte lokale `swcutil_show.txt`-Ausschnitt für Realm-App und Domain zeigt
Nutzerfreigabe und Site-/Frameworkfreigabe beide als unspecified. `LastChecked`
ist 02.12.2026 23:46:11 Europe/Berlin und stimmt zeitlich mit der bekannten
gecachten 404-Antwort vor dem AASA-Deployment überein. Das ist eine plausible
Erklärung, kein belegter Grund. `NextCheck` ist im iPhone-Eintrag gespeicherter
nächster Prüfzeitpunkt 03.12.2026 03:05:03 Europe/Berlin; keine Garantie für
Ausführung oder Erfolg.
Am 03.12.2026 01:15:03 Europe/Berlin lieferten drei separate Apple-CDN-Abrufe an
mindestens zwei Kanten HTTP 200 mit identischem korrektem JSON. Das sagt nichts über alle
Caches oder die Geräteaktivierung aus. Aus dem lokalen Diagnosearchiv wurde nur `swcutil_show.txt` verarbeitet;
ausgegeben wurden nur Realm-/Domainfelder. Keine weiteren Archivdateien wurden
ausgewertet und keine Rohprotokolle veröffentlicht.

Als Nächstes iPhone online lassen und den Notizen-Nordlicht-Link nach 03:05 am
03.12.2026 oder später am Morgen erneut öffnen. Der gespeicherte Prüfzeitpunkt garantiert keine
Ausführung oder erfolgreiche Aktivierung. Bislang keine App-Löschung, Neuinstallation oder
neuer Build. Profildaten und Outbox erhalten; weitere Schritte nach dem Befund.
Native Erinnerungen folgen nach Klärung des Link-Einstiegs.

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

Am iPhone: Einladung aus Nachrichten/Notizen öffnen. Build-9-Geräteversuch am
03.12.2026: kalter Nordlicht- und warmer Link mit Ziel Realm Open Air landeten im
Browser; der warme Versuch belegt nicht, dass Realm Open Air zuvor geöffnet war.
Auch Diagnostics meldete für den synthetischen Nordlicht-Link „Opens Installed
Application“. Vollständiger iPhone-Neustart, App-Symbolstart und erneuter
Notizen-Link landeten ebenfalls im Browser. Gefilterter lokaler iOS-Status zeigt
Nutzer- und Site-/Frameworkfreigabe als unspecified; `LastChecked` fällt zeitlich
mit der bekannten Vor-Deployment-404 zusammen, plausible Erklärung, kein Beweis.
Der gespeicherte `NextCheck`-Zeitpunkt ist 03.12.2026 03:05:03 Europe/Berlin;
keine Garantie der Ausführung oder Aktivierung. Drei Apple-CDN-Anfragen um
01:15:03 Berlin-Zeit lieferten HTTP 200 mit korrektem JSON. iPhone online lassen
und Nordlicht-Link nach 03:05 am 03.12.2026 oder später am Morgen erneut öffnen. Cold-/Warm-App-Einstieg, anderes Festival,
vorhandene Crew, Offline-Cache und unbekanntes Festival bleiben zu prüfen. Vor
„Beitreten“ darf keine Anfrage erfolgen. Browser-Fallback und Rückkehr nach Abbruch
ebenfalls kontrollieren.

## Primärquellen

- [Apple: Associated Domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains)
- [Apple: AASA-Komponenten](https://developer.apple.com/documentation/bundleresources/applinks/details-swift.dictionary/components-swift.dictionary)
- [Apple: Universal Links diagnostizieren](https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links)
- Capacitor 8.5.3: installierte `CAPSceneDelegateProxy.swift`, `JSExport.swift`
  und `CAPPlugin.m` für Scene-Weitergabe und Listener-Lebenszyklus.
