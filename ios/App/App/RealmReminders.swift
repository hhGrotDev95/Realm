import Capacitor
import UIKit
import UserNotifications

@objc(RealmRemindersPlugin)
public final class RealmRemindersPlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    public let identifier = "RealmRemindersPlugin"
    public let jsName = "RealmReminders"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "replace", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumeAction", returnType: CAPPluginReturnPromise)
    ]

    private let operationQueue = RealmReminderOperationQueue()
    private var observers: [NSObjectProtocol] = []
    private let center = UNUserNotificationCenter.current()

    public override func load() {
        bridge?.notificationRouter.localNotificationHandler = self
        observers.append(NotificationCenter.default.addObserver(forName: RealmReminderActionInbox.actionAvailable, object: nil, queue: .main) { [weak self] _ in
            self?.notifyListeners("actionAvailable", data: [:])
        })
        observers.append(NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.notifyListeners("statusChanged", data: [:])
        })
    }

    deinit { observers.forEach(NotificationCenter.default.removeObserver) }

    @objc public func getStatus(_ call: CAPPluginCall) {
        guard let festival = call.getString("festival"), RealmReminderCore.validFestival(festival) else {
            call.reject("Invalid festival", "INVALID_REQUEST"); return
        }
        enqueue { [weak self] in
            guard let self else { return }
            self.readStatus(festival: festival) { call.resolve($0); self.finishOperation() }
        }
    }

    @objc public func requestPermission(_ call: CAPPluginCall) {
        guard let festival = call.getString("festival"), RealmReminderCore.validFestival(festival) else {
            call.reject("Invalid festival", "INVALID_REQUEST"); return
        }
        enqueue { [weak self] in
            guard let self else { return }
            self.center.requestAuthorization(options: [.alert, .sound]) { _, _ in
                self.statusValue(festival: festival) { call.resolve($0); self.finishOperation() }
            }
        }
    }

    @objc public func replace(_ call: CAPPluginCall) {
        guard let festival = call.getString("festival"), RealmReminderCore.validFestival(festival),
              let raw = call.getArray("reminders") as? [[String: Any]] else {
            call.reject("Invalid reminder request", "INVALID_REQUEST"); return
        }
        let reminders: [RealmReminder]
        do { reminders = try RealmReminderCore.validate(raw) }
        catch { call.reject("Invalid reminder request", "INVALID_REQUEST"); return }

        enqueue { [weak self] in
            guard let self else { return }
            self.center.getPendingNotificationRequests { pending in
                let activeReminders = RealmReminderCore.stillFuture(reminders)
                let owned = pending.filter { RealmReminderCore.festival(from: $0.identifier) != nil }
                self.reconcile(festival: festival, reminders: activeReminders, old: owned) { error in
                    if let error {
                        if let reminderError = error as? RealmReminderError, case .unauthorized = reminderError {
                            call.reject("Notification permission is not authorized", "NOT_AUTHORIZED")
                        } else if let reminderError = error as? RealmReminderError, case .limit = reminderError {
                            call.reject("Reminder limit exceeded", "LIMIT")
                        } else {
                            call.reject("A reminder could not be scheduled", "SCHEDULE_FAILED", error)
                        }
                        self.finishOperation()
                    } else {
                        self.readStatus(festival: festival) { status in
                            guard Self.confirms(status: status, reminders: activeReminders) else {
                                call.reject("Scheduled reminders could not be confirmed", "SCHEDULE_FAILED")
                                self.finishOperation()
                                return
                            }
                            call.resolve(status)
                            self.finishOperation()
                        }
                    }
                }
            }
        }
    }

    @objc public func cancel(_ call: CAPPluginCall) {
        let festival = call.getString("festival")
        if let festival, !RealmReminderCore.validFestival(festival) {
            call.reject("Invalid festival", "INVALID_REQUEST"); return
        }
        enqueue { [weak self] in
            guard let self else { return }
            self.center.getPendingNotificationRequests { pending in
                let ids = pending.filter { request in
                    guard RealmReminderCore.festival(from: request.identifier) != nil else { return false }
                    return festival == nil || RealmReminderCore.festival(from: request.identifier) == festival
                }.map(\.identifier)
                self.center.removePendingNotificationRequests(withIdentifiers: ids)
                self.center.getDeliveredNotifications { delivered in
                    let deliveredIds = delivered.filter { notification in
                        guard RealmReminderCore.festival(from: notification.request.identifier) != nil else { return false }
                        return festival == nil || RealmReminderCore.festival(from: notification.request.identifier) == festival
                    }.map { $0.request.identifier }
                    self.center.removeDeliveredNotifications(withIdentifiers: deliveredIds)
                    self.center.getPendingNotificationRequests { remaining in
                        let stillScheduled = remaining.contains { request in
                            guard RealmReminderCore.festival(from: request.identifier) != nil else { return false }
                            return festival == nil || RealmReminderCore.festival(from: request.identifier) == festival
                        }
                        guard !stillScheduled else {
                            call.reject("Reminders could not be cancelled", "CANCEL_FAILED")
                            self.finishOperation()
                            return
                        }
                        self.statusValue(festival: festival) { call.resolve($0); self.finishOperation() }
                    }
                }
            }
        }
    }

    @objc public func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString) else { call.resolve(); return }
            UIApplication.shared.open(url, options: [:]) { _ in call.resolve() }
        }
    }

    @objc public func consumeAction(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let action = RealmReminderActionInbox.consume()
            call.resolve(["action": action as Any? ?? NSNull()])
        }
    }

    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        guard RealmReminderCore.festival(from: notification.request.identifier) != nil else { return [] }
        return [.banner, .list, .sound]
    }

    public func didReceive(response: UNNotificationResponse) {
        guard response.actionIdentifier == UNNotificationDefaultActionIdentifier else { return }
        let request = response.notification.request
        DispatchQueue.main.async {
            RealmReminderActionInbox.receive(identifier: request.identifier, date: response.notification.date, userInfo: request.content.userInfo)
        }
    }

    private func enqueue(_ operation: @escaping () -> Void) {
        operationQueue.enqueue(operation)
    }

    private func finishOperation() { operationQueue.finishCurrent() }

    private func reconcile(festival: String, reminders: [RealmReminder], old: [UNNotificationRequest], completion: @escaping (Error?) -> Void) {
        let plan = RealmReminderCore.reconciliationPlan(existingIdentifiers: old.map(\.identifier), festival: festival, reminders: reminders)
        RealmReminderReconciliation.run(
            reminders: reminders,
            removeObsolete: { done in
                self.center.removePendingNotificationRequests(withIdentifiers: plan.removeIdentifiers)
                self.center.getDeliveredNotifications { delivered in
                    let desired = Set(plan.scheduleIdentifiers)
                    let deliveredObsolete = delivered.filter {
                        RealmReminderCore.festival(from: $0.request.identifier) == festival && !desired.contains($0.request.identifier)
                    }.map { $0.request.identifier }
                    self.center.removeDeliveredNotifications(withIdentifiers: deliveredObsolete)
                    self.center.getPendingNotificationRequests { pending in
                        let obsoleteRemain = pending.contains { plan.removeIdentifiers.contains($0.identifier) }
                        if obsoleteRemain {
                            done(NSError(domain: "RealmReminders", code: 1, userInfo: [NSLocalizedDescriptionKey: "Obsolete reminders could not be removed"]))
                        } else { done(nil) }
                    }
                }
            },
            validateCapacity: { done in
                self.center.getPendingNotificationRequests { pending in
                    let owned = pending.filter { RealmReminderCore.festival(from: $0.identifier) != nil }
                    do {
                        try RealmReminderCore.validateCapacity(existingIdentifiers: owned.map(\.identifier), replacing: festival, reminderCount: reminders.count)
                        done(nil)
                    } catch { done(error) }
                }
            },
            isAuthorized: { done in
                self.center.getNotificationSettings { settings in done(Self.isAuthorized(settings.authorizationStatus)) }
            },
            schedule: { reminder, done in self.center.add(self.makeRequest(festival: festival, reminder: reminder), withCompletionHandler: done) },
            completion: completion
        )
    }

    private func makeRequest(festival: String, reminder: RealmReminder) -> UNNotificationRequest {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        var components = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second, .nanosecond], from: reminder.fireAt)
        components.calendar = calendar
        components.timeZone = calendar.timeZone
        let content = UNMutableNotificationContent()
        content.title = reminder.title
        content.body = reminder.body
        content.sound = .default
        content.userInfo = ["festival": festival, "actId": reminder.actId]
        return UNNotificationRequest(identifier: RealmReminderCore.identifier(festival: festival, actId: reminder.actId), content: content,
                                     trigger: UNCalendarNotificationTrigger(dateMatching: components, repeats: false))
    }

    private func readStatus(festival: String, completion: @escaping ([String: Any]) -> Void) {
        center.getNotificationSettings { settings in
            self.center.getPendingNotificationRequests { requests in
                let scheduled = requests.compactMap { request -> [String: Any]? in
                    guard RealmReminderCore.festival(from: request.identifier) == festival,
                          let actId = request.content.userInfo["actId"] as? String,
                          request.identifier == RealmReminderCore.identifier(festival: festival, actId: actId),
                          let trigger = request.trigger as? UNCalendarNotificationTrigger,
                          let fireAt = trigger.nextTriggerDate() else { return nil }
                    return ["actId": actId, "fireAt": fireAt.timeIntervalSince1970 * 1000]
                }.sorted { ($0["fireAt"] as? Double ?? 0) < ($1["fireAt"] as? Double ?? 0) }
                let total = requests.filter { RealmReminderCore.festival(from: $0.identifier) != nil }.count
                completion(Self.status(settings: settings, scheduled: scheduled, total: total))
            }
        }
    }

    private func statusValue(festival: String?, completion: @escaping ([String: Any]) -> Void) {
        center.getNotificationSettings { settings in
            self.center.getPendingNotificationRequests { requests in
                let scheduled = requests.compactMap { request -> [String: Any]? in
                    guard let festival, RealmReminderCore.festival(from: request.identifier) == festival,
                          let actId = request.content.userInfo["actId"] as? String,
                          request.identifier == RealmReminderCore.identifier(festival: festival, actId: actId),
                          let trigger = request.trigger as? UNCalendarNotificationTrigger,
                          let fireAt = trigger.nextTriggerDate() else { return nil }
                    return ["actId": actId, "fireAt": fireAt.timeIntervalSince1970 * 1000]
                }.sorted { ($0["fireAt"] as? Double ?? 0) < ($1["fireAt"] as? Double ?? 0) }
                let total = requests.filter { RealmReminderCore.festival(from: $0.identifier) != nil }.count
                completion(Self.status(settings: settings, scheduled: scheduled, total: total))
            }
        }
    }

    private static func status(settings: UNNotificationSettings, scheduled: [[String: Any]], total: Int) -> [String: Any] {
        let authorization: String
        switch settings.authorizationStatus {
        case .notDetermined: authorization = "notDetermined"
        case .denied: authorization = "denied"
        case .authorized: authorization = "authorized"
        case .provisional: authorization = "provisional"
        case .ephemeral: authorization = "ephemeral"
        @unknown default: authorization = "unknown"
        }
        return ["authorization": authorization, "alerts": settings.alertSetting == .enabled,
                "sounds": settings.soundSetting == .enabled, "scheduled": scheduled,
                "total": total, "limit": RealmReminderCore.limit]
    }

    private static func confirms(status: [String: Any], reminders: [RealmReminder]) -> Bool {
        guard let scheduled = status["scheduled"] as? [[String: Any]], scheduled.count == reminders.count else { return false }
        let actual = Dictionary(uniqueKeysWithValues: scheduled.compactMap { entry -> (String, Double)? in
            guard let actId = entry["actId"] as? String, let fireAt = entry["fireAt"] as? Double else { return nil }
            return (actId, fireAt)
        })
        return reminders.allSatisfy { reminder in
            guard let actualFireAt = actual[reminder.actId] else { return false }
            return abs(actualFireAt - reminder.fireAt.timeIntervalSince1970 * 1000) <= 1
        }
    }

    private static func isAuthorized(_ status: UNAuthorizationStatus) -> Bool {
        status == .authorized || status == .provisional || status == .ephemeral
    }
}
