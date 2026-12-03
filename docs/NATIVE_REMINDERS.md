# Native Erinnerungen

**Stand 03.12.2026:** PR #67 ist ungemergt. Die gemeinsamen Dokumente sind mit dem Main-Fortschritt aus PR #68 abgeglichen; beide Funktionshistorien bleiben erhalten. Der saubere App-Quellstand `78ff4faa` besteht alle fünf CI-Jobs; Realm 1.0 (10) wurde als TestFlight Internal Only hochgeladen und laut Hannes installiert. Das bisherige Profil und die Favoriten sind erhalten. Hannes bestätigt eine lokale Mitteilung am 03.12.2026 um 14:00 Europe/Berlin; nach vollständigem Beenden und Sperren öffnete Antippen Realm Test A im richtigen Testfestival. Der neuere Branch-Stand `33997cc7` besteht ebenfalls alle fünf Push-CI-Jobs; `build:owner` und `test:owner` liefen für diesen Stand lokal, ein Owner-Remote-Lauf dazu fehlt. Für PR #63 ist `9ea7bd3` der historisch zuletzt bestätigte Staging-/Portalstand; die öffentliche Buildinfo bestätigt inzwischen den sauberen Main-/Staging-Stand `d135628` aus PR #68. Weitere Gerätepfade bleiben offen.

Die iPhone-App plant gewählte Act-Erinnerungen als lokale iOS-Mitteilungen
15 Minuten vor Beginn. iOS verwaltet die gespeicherten Termine auch bei
beendeter App und ohne Netz. Fokus, Mitteilungsübersicht und Geräteeinstellungen
können die sichtbare Zustellung beeinflussen. Eine pünktliche Anzeige ist keine
Garantie. Die Website behält ihre bisherigen Timer bei geöffneter App.

## Verhalten und Grenzen

- Die Glocke fragt beim ersten bewussten Einschalten nach der Berechtigung.
  Beim Start oder Festivalwechsel gibt es keine ungefragte Systemabfrage.
  Bereits in Build 9 ausgewählte Erinnerungen bleiben erhalten; bei noch nicht
  angefragter Berechtigung startet „Mitteilungen erlauben“ die ausdrückliche
  Freigabe und anschließende Planung, ohne die Auswahl aus-/einschalten zu müssen.
- Auswahl und tatsächlich von iOS bestätigte Planung sind getrennt. Fehler
  bleiben sichtbar; „Auf dem iPhone geplant“ erscheint nur für den passenden
  Act und Zeitpunkt im zurückgelesenen iOS-Plan.
- Die lokale Auswahl wird zuerst gespeichert. Bei Speicherfehlern wird keine
  neue Auswahl übernommen; automatische Planung wird gestoppt und auf den
  Speicherfehler hingewiesen.
- Zeiten sind absolute Zeitpunkte aus Datum und Zeitzone des Festivals,
  einschließlich Nachtstunden und Sommerzeit. Das Gerät kann in einer anderen
  Zeitzone sein. Die Browser-Timergrenze von etwa 24,8 Tagen gilt hier nicht.
- Absagen, neue Zeiten und entfernte Acts werden beim nächsten Laden neuer
  Festivaldaten berücksichtigt. Eine geschlossene/offline App empfängt keine
  neuen Timetable-Daten; bereits geplante Hinweise können dann veraltet sein.
- Das Produkt erlaubt insgesamt höchstens 50 gleichzeitig geplante
  Realm-Erinnerungen über alle Festivals. Das ist unsere Grenze, keine Aussage
  über eine garantierte Apple-Systemkapazität. iOS-Fehler werden zurückgegeben.
- Der Demo-Modus plant keine iPhone-Mitteilungen. Festivalwechsel erhalten die
  Erinnerungen anderer Festivals. Abmelden und Wechsel zu einem anderen Profil
  räumen den aktuellen Festivalplan auf; vollständiges Entfernen der Gerätedaten
  räumt alle Realm-Erinnerungen auf. Fremde Mitteilungen werden nicht gelöscht.
- Tippen auf einen Hinweis startet oder öffnet Realm im richtigen Festival und
  Act. Nicht mehr vorhandene Acts zeigen einen verständlichen Hinweis. Der
  Weg benutzt ausschließlich validierte Festival-/Act-Kennungen; kein Profil,
  Sitzungstoken, Recovery-Code oder Crew-Inhalt liegt im Mitteilungspayload.

## Implementierung

`RealmRemindersPlugin` verwendet `UNUserNotificationCenter` und Capacitors
vorhandenen `notificationRouter.localNotificationHandler`. Die globale
Notification-Center-Delegate wird nicht ersetzt. `SceneDelegate` nimmt den
Kaltstart-Hinweis vor dem Erstellen der WebView auf; der native Posteingang
unterdrückt doppelte Übergaben. Die JS-Listener werden vor dem ersten Auslesen
registriert. Erlaubnis-/Statusänderungen werden bei Vordergrundrückkehr erneut
geprüft, ohne eine Berechtigung automatisch anzufordern.

Identifikatoren bestehen aus einem Realm-Präfix, Festival und SHA-256 des
Act-Schlüssels. Native Änderungen werden seriell ausgeführt, auch über einen
WebView-Neustart hinweg. Entfernen überholter Hinweise erfolgt vor falliblen
Neuanlagen; anschließend wird der tatsächliche iOS-Plan gelesen und geprüft.
Es kommen kein Push-Dienst, Backend-Job, SDK-Abonnement oder zusätzliche
Hintergrund-/Standortberechtigung hinzu.

## Prüfungen und Geräteabnahme

- `npm run test:native`: Planung, Zeit-/Query-Grenzen, Übergabe und Posteingang.
- `npm run test:native:reminders`: Swift-Kern und native Ablaufsteuerung mit
  kontrollierten Abhängigkeiten; benötigt Swift/CryptoKit auf macOS.
- `npm run test:reminders`: Browser mit nachgebildeter Capacitor-Schnittstelle;
  Berechtigung, Fehler, Entfernen und Öffnen des Act-Details.
- `npm run ios:sync` und Xcode-SDK-Build prüfen das wirkliche iOS-Ziel.

**Vorbereiteter Geräteversuch (03.12.2026):** In Staging wurde ein isoliertes,
archiviertes synthetisches Festival angelegt, das nicht im öffentlichen
Festivalauswähler erscheint. Drei synthetische Acts und ihre API-, Datums- und
Uhrzeitangaben wurden geprüft. Für diesen Versuch sind die Crew-Funktion und
alle optionalen Module ausgeschaltet; bestehende Festivaldaten wurden nicht
geändert. Laut Hannes wurde Test A am 03.12.2026 um 14:00 Europe/Berlin als
lokale Mitteilung zugestellt. Nach vollständigem Beenden und Sperren öffnete
Antippen Realm im richtigen Testfestival direkt bei Test A. Test A lief mit unveränderter Uhr. Die erste B/C-Rückmeldung entstand mit manuell vorgestellter Uhr; die automatische Zeit ist wiederhergestellt. Der reguläre Offline-/Ausschaltversuch wird wiederholt und gilt noch nicht als abgenommen. Keine weiteren
Zustellungs-, Offline-, Entfernen-, Berechtigungs-/Settings- oder
Neuplanungsfälle sind als bestanden belegt.

Browser-, Swift- und SDK-Tests beweisen keine iPhone-Zustellung. Für die
restliche Geräteabnahme die vorbereiteten synthetischen Acts verwenden:
Erstzustimmung, verweigerte Berechtigung/Settings, Vordergrund, Flugmodus,
Entfernen, neue Zeit/Absage und weitere Kalt-/Warmstarts zum richtigen
Act/Festival. Profil-/Favoritenerhalt nach TestFlight-Update ist bestätigt.
Uhrzeit nicht verändern; keine echten Festivaltermine für Tests umschreiben.

Der tatsächliche Build-, Prüf- und Verteilstand steht in der jüngsten Übergabe
in `REALM_PROGRESS.md`. A2b/B4 bleiben bis zur jeweiligen Geräteabnahme offen.

## Primärquellen

- [Apple: lokale Mitteilungen planen und entfernen](https://developer.apple.com/documentation/usernotifications/scheduling-a-notification-locally-from-your-app)
- [Apple: Berechtigung im Kontext anfragen](https://developer.apple.com/documentation/usernotifications/asking-permission-to-use-notifications)
- [Apple: Mitteilungsantwort beim Scene-Start](https://developer.apple.com/documentation/uikit/uiscene/connectionoptions/notificationresponse)
- [Capacitor: eigene iOS-Plugins](https://capacitorjs.com/docs/v8/plugins/ios)
