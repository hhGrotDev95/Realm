# Native Erinnerungen

**Aktuell · Kompakte Erinnerungen über Glocken-Icon · 03.12.2026:** Build 12 aus dem sauberen Quellstand `51ce5aca` ist am 03.12.2026 um 17:41:04 Europe/Berlin als TestFlight Internal Only hochgeladen. Alle fünf [CI-Jobs 47150590232](https://github.com/hhGrotDev95/Realm/actions/runs/47150590232) bestehen, einschließlich WebKit und Live-Integration. Archiv und Distribution sind signiert und geprüft; 53 Webdateien stimmen bytegleich mit dem sauberen Quellstand überein, die Distribution enthält keine Debug-Berechtigung. Installation und Bedienprüfung von Build 12 sind noch offen. Die permanente Erinnerungskarte entfällt. Eine Glocke in der Line-up-Leiste öffnet den bestehenden Dialog mit Fokusführung; Erklärungen sind eingeklappt, Status und nötige Aktionen bleiben sichtbar. Die grauen Optionen in Build 11 kamen vom gespeicherten Realm-Demo-Uhrmodus. „Echtzeit verwenden“ wechselt direkt in Echtzeit, ohne allein dadurch Mitteilungsberechtigung anzufordern; danach sind 15/30 Minuten wählbar. Build 11 ist laut Hannes installiert, Profil/Favoriten und Auswahl sind erhalten. Geplanter Act-Status nach Wechsel auf 30 Minuten und Erhalt nach vollständigem Neustart bleiben am iPhone offen. Die Zustellbelege A/B/C gelten weiterhin ausschließlich für Build 10. Kein neues Testfestival, PR #67 ungemergt, Main `1222366` erhalten, 3/17 Freigabepunkte unverändert; keine öffentliche Store-Einreichung. Nächster Schritt: Build 12 über TestFlight installieren, Datenerhalt und Glocken-Dialog prüfen, auf Echtzeit wechseln und 30-Minuten-Planstatus samt Erhalt nach vollständigem App-Neustart bestätigen.

**Build 10 · bestätigter Zustellnachweis · 03.12.2026:** PR #63 wurde am historischen Stand `9ea7bd3` integriert; der Erinnerungsbranch enthält Main `1222366` einschließlich PR #68/#69; der letzte separat bestätigte öffentliche Staging-Stand war `d135628`. Build 10 (`78ff4faa`) wurde intern über TestFlight installiert; Profil/Favoriten blieben erhalten. Hannes bestätigt A mit unveränderter Uhr um 14:00 einschließlich Öffnung des richtigen Acts nach vollständigem Beenden und Sperren. B/C liefen mit automatischer Uhr: B wurde im Flugmodus zugestellt und öffnete den richtigen Act; C war deaktiviert und blieb ohne Mitteilung. Die frühere manuelle Uhrprobe wird nicht gewertet. Alle Test-Glocken sind ausgeschaltet, das übliche Festival mit erhaltenen Profil-/Favoritendaten ist wieder aktiv. Sechs eigene synthetische Zeilen wurden aus dem Testfestival entfernt; der Endpunkt lieferte anschließend 404. Weitere Berechtigungs-/Settings- und Neuplanungsfälle bleiben offen.

Die iPhone-App plant gewählte Act-Erinnerungen als lokale iOS-Mitteilungen
15 oder 30 Minuten vor Beginn. iOS verwaltet die gespeicherten Termine auch bei
beendeter App und ohne Netz. Fokus, Mitteilungsübersicht und Geräteeinstellungen
können die sichtbare Zustellung beeinflussen. Eine pünktliche Anzeige ist keine
Garantie. Die Website behält ihre bisherigen Timer bei geöffneter App.

## Verhalten und Grenzen

- Die Auswahl Aus/15/30 Minuten liegt beim Mein-Plan-Tab hinter einem
  Glocken-Icon in der Line-up-Leiste. Es öffnet denselben barrierefreien
  Einstellungsdialog; eine große dauerhafte Karte gibt es dort nicht. Hilfetext
  ist eingeklappt, Fehler und benötigte Aktionen bleiben sichtbar. Ein Hinweis
  führt direkt zur Echtzeit-Einstellung des Profils.
- Wenn 15/30 in der App grau erscheinen, prüfe Realm → Profil → Uhrzeit &
  Festivalphase → Echtzeit. Gespeicherter Demo-Modus sperrt die Auswahl; dies
  betrifft nicht die tatsächliche iPhone-Uhr und ist kein Berechtigungsfehler.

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

Build 12 aus dem sauberen Quellstand `51ce5aca` ist am 03.12.2026 um 17:41:04 Europe/Berlin als TestFlight Internal Only hochgeladen. Alle fünf [CI-Jobs 47150590232](https://github.com/hhGrotDev95/Realm/actions/runs/47150590232) bestehen, einschließlich WebKit und Live-Integration. Archiv und Distribution sind signiert und geprüft; 53 Webdateien stimmen bytegleich mit dem sauberen Quellstand überein, die Distribution enthält keine Debug-Berechtigung. Installation und Bedienprüfung von Build 12 sind noch offen. Lokale Reminder-Suiten in Chrome/WebKit, Chrome-Smoke, Typprüfung, Web-Build, 659 Übersetzungstexte, Owner-Build/15 Tests und unabhängiger Review bestehen. Screenshots zeigen die 40-px-Leiste ohne Überlauf in Deutsch/Englisch bei 320/390 px. Der vorherige Kandidat `4c155ec8` wurde nach WebKit-CI-Zeitüberschreitung nicht hochgeladen. Eine reine Testkorrektur wartet vor dem normalen Klick auf das Sheet im sichtbaren Bereich und ergänzt begrenzte passive Diagnosen; die damalige Ursache bleibt unbelegt. Build 11 ist laut Hannes installiert, Profil/Favoriten und Auswahl sind erhalten. Geplanter Act-Status nach Wechsel auf 30 Minuten und Erhalt nach vollständigem Neustart bleiben am iPhone offen. Die Zustellbelege A/B/C gelten weiterhin ausschließlich für Build 10. Kein neues Testfestival, PR #67 ungemergt, Main `1222366` erhalten, 3/17 Freigabepunkte unverändert; keine öffentliche Store-Einreichung. Nächster Schritt: Build 12 über TestFlight installieren, Datenerhalt und Glocken-Dialog prüfen, auf Echtzeit wechseln und 30-Minuten-Planstatus samt Erhalt nach vollständigem App-Neustart bestätigen.

## Primärquellen

- [Apple: lokale Mitteilungen planen und entfernen](https://developer.apple.com/documentation/usernotifications/scheduling-a-notification-locally-from-your-app)
- [Apple: Berechtigung im Kontext anfragen](https://developer.apple.com/documentation/usernotifications/asking-permission-to-use-notifications)
- [Apple: Mitteilungsantwort beim Scene-Start](https://developer.apple.com/documentation/uikit/uiscene/connectionoptions/notificationresponse)
- [Capacitor: eigene iOS-Plugins](https://capacitorjs.com/docs/v8/plugins/ios)
