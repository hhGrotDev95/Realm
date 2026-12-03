# Native Erinnerungen

**Stand 03.12.2026:** PR #67 ist ungemergt. PR #63 wurde zuvor am historischen Stand `9ea7bd3` integriert; Der Erinnerungsbranch enthält danach Main `1222366` einschließlich PR #68/#69; der letzte hier separat bestätigte öffentliche Staging-Stand war `d135628`. Build 10 (`78ff4faa`) wurde intern über TestFlight installiert; bisheriges Profil und Favoriten blieben erhalten. Hannes bestätigt A mit unveränderter Uhr um 14:00 einschließlich Öffnung des richtigen Acts nach vollständigem Beenden und Sperren. B/C liefen mit automatischer Uhr: B wurde im Flugmodus zugestellt und öffnete den richtigen Act; C war deaktiviert und blieb ohne Mitteilung. Die frühere manuelle Uhrprobe wird nicht gewertet. Alle Test-Glocken sind ausgeschaltet, das übliche Festival mit den erhaltenen Profil-/Favoritendaten ist wieder aktiv. Sechs eigene synthetische Zeilen wurden aus dem isolierten Testfestival entfernt; der Endpunkt lieferte anschließend 404. Berechtigungs-/Settings- und Neuplanungsfälle bleiben offen. Die aktuellen Prüfungen und Build-11-Grenzen stehen in der jüngsten Übergabe in `REALM_PROGRESS.md`.

Die iPhone-App plant gewählte Act-Erinnerungen als lokale iOS-Mitteilungen
15 oder 30 Minuten vor Beginn. iOS verwaltet die gespeicherten Termine auch bei
beendeter App und ohne Netz. Fokus, Mitteilungsübersicht und Geräteeinstellungen
können die sichtbare Zustellung beeinflussen. Eine pünktliche Anzeige ist keine
Garantie. Die Website behält ihre bisherigen Timer bei geöffneter App.

## Verhalten und Grenzen

- In Line-up > Mein Plan kann Automatik ausgeschaltet oder mit 15/30 Minuten
  Vorlauf eingeschaltet werden. Automatik gilt für das aktuelle Festival und
  Gerät und erinnert ausschließlich Acts im Mein-Plan. Neue Favoriten werden
  aufgenommen; entfernte Acts werden abgewählt. Auch ein leerer Plan lässt sich
  ausdrücklich für künftige Favoriten aktivieren.
- Bis zum Wechsel auf Automatik bleibt die frühere manuelle Act-Auswahl mit
  15 Minuten Standard bestehen. Beim Ein- oder Ausschalten von Automatik werden
  einzelne manuelle Auswahlzustände zurückgesetzt; der Wechsel zwischen 15 und
  30 Minuten erhält per Act gespeicherte Stummschaltungen. Einzelne Acts lassen
  sich in ihren Details ausnehmen.
- Die Auswahl der Automatik ist eine bewusste Nutzeraktion. Sie löst auf iOS bei
  Bedarf die Berechtigungsanfrage aus; beim Start gibt es keinen Prompt. Im Web
  gelten weiterhin die offenen Browser-Timer, die eine geöffnete App benötigen.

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
- Zeiten sind absolute Zeitpunkte 15 oder 30 Minuten vor dem Act, berechnet aus
  Datum und Zeitzone des Festivals, einschließlich Nachtstunden und Sommerzeit.
  Das Gerät kann in einer anderen Zeitzone sein. Die Browser-Timergrenze von
  etwa 24,8 Tagen gilt hier nicht.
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

**Geräteversuch auf Build 10 (03.12.2026):** In Staging wurde ein isoliertes,
archiviertes synthetisches Festival angelegt, das nicht im öffentlichen
Festivalauswähler erscheint. Drei synthetische Acts und ihre API-, Datums- und
Uhrzeitangaben wurden geprüft. Für diesen Versuch sind die Crew-Funktion und
alle optionalen Module ausgeschaltet; bestehende Festivaldaten wurden nicht
geändert. Laut Hannes wurde Test A am 03.12.2026 um 14:00 Europe/Berlin als
lokale Mitteilung bei unveränderter Uhr zugestellt. Nach vollständigem Beenden
und Sperren öffnete Antippen Realm im richtigen Testfestival direkt bei Test A.
Im späteren Lauf mit automatischer Uhr erhielt Hannes Act B im Flugmodus um
16:00; Antippen öffnete den richtigen Act. Act C
war deaktiviert und blieb um 16:02 ohne Mitteilung; Netz kam nach 16:03 zurück.
Diese drei Fälle hat Hannes bestätigt. Die frühere manuelle Uhrprobe wird nicht
gewertet. Dies bestätigt die konkrete Offline-Zustellung/-Öffnung für B und
das Ausbleiben einer Mitteilung für den deaktivierten Act C, aber keine
allgemeine Offline- oder Stornierungsabnahme. Hannes bestätigt inzwischen, dass
alle Test-Glocken aus sind und das übliche Festival mit erhaltenem Profil und
Favoriten wieder aktiv ist. Genau sechs eigene synthetische Zeilen wurden
gelöscht; der Endpunkt lieferte anschließend 404. Berechtigungs-/Settings- und
Neuplanungsfälle sind nicht als bestanden belegt.

Browser-, Swift- und SDK-Tests beweisen keine iPhone-Zustellung. Für die
restliche zeitgebundene Geräteabnahme bei Bedarf ein frisches, isoliertes
Testfestival anlegen; die früheren synthetischen Acts sind gelöscht. Offen sind:
Erstzustimmung, verweigerte Berechtigung/Settings, Vordergrund, Flugmodus,
Entfernen, neue Zeit/Absage und weitere Kalt-/Warmstarts zum richtigen
Act/Festival. Profil-/Favoritenerhalt nach TestFlight-Update ist bestätigt.
Uhrzeit nicht verändern; keine echten Festivaltermine für Tests umschreiben.

Build 11 (`4fe85aca`) wurde nach vollständig grüner CI intern zu TestFlight
hochgeladen (03.12.2026, 15:53:05 UTC). Signatur, Distribution ohne Debug-
Berechtigung und 53 identische gebündelte Webdateien sind geprüft. Die neuen
Automatikfälle bestehen in Chrome, Firefox und WebKit, einschließlich exakter
15→30→15-Neuplanung, Ausnahmen, Ausschalten, Favoritenänderungen und Fehlerpfaden.
Lokale Prüfungen belegen Speicherung vor nativer Planung auch nach einem Retry
sowie keine Neuaktivierung nach Abmelden. Hannes bestätigt die TestFlight-Installation, erhaltene Profil-/Favoritendaten
und die neue Auswahl Aus/15/30. Geplanter Status nach Vorlaufwechsel und Erhalt
nach App-Neustart bleiben offen. Die oben beschriebenen Zustellbefunde bleiben
an Build 10 gebunden. PR #67 ist ungemergt. A2b/B4 bleiben bis
zur jeweiligen Geräteabnahme offen. Aktuelle Übergabe: `REALM_PROGRESS.md`.

## Primärquellen

- [Apple: lokale Mitteilungen planen und entfernen](https://developer.apple.com/documentation/usernotifications/scheduling-a-notification-locally-from-your-app)
- [Apple: Berechtigung im Kontext anfragen](https://developer.apple.com/documentation/usernotifications/asking-permission-to-use-notifications)
- [Apple: Mitteilungsantwort beim Scene-Start](https://developer.apple.com/documentation/uikit/uiscene/connectionoptions/notificationresponse)
- [Capacitor: eigene iOS-Plugins](https://capacitorjs.com/docs/v8/plugins/ios)
