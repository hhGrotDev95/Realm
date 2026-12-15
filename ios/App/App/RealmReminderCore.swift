import Foundation
import CryptoKit

enum RealmReminderError: Error {
    case invalidRequest
    case unauthorized
    case limit
}

struct RealmReminder: Equatable {
    let actId: String
    let fireAt: Date
    let title: String
    let body: String
}

struct RealmReminderReconciliationPlan: Equatable {
    let removeIdentifiers: [String]
    let scheduleIdentifiers: [String]
}

final class RealmReminderOperationQueue {
    private let queue = DispatchQueue(label: "app.realm.reminders.operations")
    private var operations: [() -> Void] = []
    private var running = false

    func enqueue(_ operation: @escaping () -> Void) {
        queue.async {
            self.operations.append(operation)
            self.runNext()
        }
    }

    func finishCurrent() {
        queue.async {
            self.running = false
            self.runNext()
        }
    }

    private func runNext() {
        dispatchPrecondition(condition: .onQueue(queue))
        guard !running, !operations.isEmpty else { return }
        running = true
        operations.removeFirst()()
    }
}

enum RealmReminderReconciliation {
    static func run(
        reminders: [RealmReminder],
        removeObsolete: @escaping (@escaping (Error?) -> Void) -> Void,
        validateCapacity: @escaping (@escaping (Error?) -> Void) -> Void,
        isAuthorized: @escaping (@escaping (Bool) -> Void) -> Void,
        schedule: @escaping (RealmReminder, @escaping (Error?) -> Void) -> Void,
        completion: @escaping (Error?) -> Void
    ) {
        removeObsolete { removalError in
            if let removalError { completion(removalError); return }
            validateCapacity { capacityError in
                if let capacityError { completion(capacityError); return }
                isAuthorized { authorized in
                    guard reminders.isEmpty || authorized else { completion(RealmReminderError.unauthorized); return }
                    scheduleNext(reminders, index: 0, schedule: schedule, completion: completion)
                }
            }
        }
    }

    private static func scheduleNext(
        _ reminders: [RealmReminder], index: Int,
        schedule: @escaping (RealmReminder, @escaping (Error?) -> Void) -> Void,
        completion: @escaping (Error?) -> Void
    ) {
        guard index < reminders.count else { completion(nil); return }
        schedule(reminders[index]) { error in
            if let error { completion(error) }
            else { scheduleNext(reminders, index: index + 1, schedule: schedule, completion: completion) }
        }
    }
}

enum RealmReminderCore {
    static let limit = 50
    static let identifierPrefix = "realm.reminder.v1."

    static func validFestival(_ value: String) -> Bool {
        value.range(of: #"\A[a-z0-9-]{2,40}\z"#, options: .regularExpression) != nil
    }

    static func validate(_ values: [[String: Any]]) throws -> [RealmReminder] {
        var result: [RealmReminder] = []
        var actIds = Set<String>()
        for value in values {
            guard let actId = value["actId"] as? String,
                  !actId.isEmpty, actId.utf8.count <= 256,
                  actId == actId.trimmingCharacters(in: .whitespacesAndNewlines),
                  !actId.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }),
                  actIds.insert(actId).inserted,
                  let fireAt = value["fireAt"] as? NSNumber,
                  CFGetTypeID(fireAt) != CFBooleanGetTypeID(),
                  fireAt.doubleValue.isFinite,
                  let title = value["title"] as? String, title.count <= 160,
                  let body = value["body"] as? String, body.count <= 500 else {
                throw RealmReminderError.invalidRequest
            }
            result.append(RealmReminder(actId: actId, fireAt: Date(timeIntervalSince1970: fireAt.doubleValue / 1000), title: title, body: body))
        }
        return result
    }

    static func validateCapacity(existingIdentifiers: [String], replacing festival: String, reminderCount: Int) throws {
        guard validFestival(festival), reminderCount >= 0 else { throw RealmReminderError.invalidRequest }
        let otherFestivalCount = existingIdentifiers.filter { identifier in
            guard let existingFestival = self.festival(from: identifier) else { return false }
            return existingFestival != festival
        }.count
        guard otherFestivalCount + reminderCount <= limit else { throw RealmReminderError.limit }
    }

    static func stillFuture(_ reminders: [RealmReminder], now: Date = Date()) -> [RealmReminder] {
        reminders.filter { $0.fireAt > now }
    }

    static func reconciliationPlan(existingIdentifiers: [String], festival: String, reminders: [RealmReminder]) -> RealmReminderReconciliationPlan {
        let desired = reminders.map { identifier(festival: festival, actId: $0.actId) }
        let desiredSet = Set(desired)
        let removals = existingIdentifiers.filter {
            self.festival(from: $0) == festival && !desiredSet.contains($0)
        }
        return RealmReminderReconciliationPlan(removeIdentifiers: removals, scheduleIdentifiers: desired)
    }

    static func identifier(festival: String, actId: String) -> String {
        let digest = SHA256.hash(data: Data(actId.utf8)).map { String(format: "%02x", $0) }.joined()
        return identifierPrefix + festival + "." + digest
    }

    static func festival(from identifier: String) -> String? {
        guard identifier.hasPrefix(identifierPrefix) else { return nil }
        let tail = identifier.dropFirst(identifierPrefix.count)
        guard let separator = tail.lastIndex(of: ".") else { return nil }
        let festival = String(tail[..<separator])
        let digest = tail[tail.index(after: separator)...]
        guard validFestival(festival), digest.range(of: #"\A[0-9a-f]{64}\z"#, options: .regularExpression) != nil else { return nil }
        return festival
    }

    static func notificationPayload(_ userInfo: [AnyHashable: Any]) -> (festival: String, actId: String)? {
        guard let festival = userInfo["festival"] as? String, validFestival(festival),
              let actId = userInfo["actId"] as? String, !actId.isEmpty, actId.utf8.count <= 256,
              actId == actId.trimmingCharacters(in: .whitespacesAndNewlines),
              !actId.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else { return nil }
        return (festival, actId)
    }
}

final class RealmReminderActionInbox {
    static let actionAvailable = Notification.Name("RealmReminderActionAvailable")
    private(set) static var pending: [String: String]?
    private static var seen = Set<String>()
    private static var order: [String] = []

    static func receive(identifier: String, date: Date, userInfo: [AnyHashable: Any]) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard RealmReminderCore.festival(from: identifier) != nil,
              let action = RealmReminderCore.notificationPayload(userInfo) else { return }
        guard identifier == RealmReminderCore.identifier(festival: action.festival, actId: action.actId) else { return }
        let dedupeKey = identifier + "|" + String(date.timeIntervalSince1970.bitPattern)
        guard seen.insert(dedupeKey).inserted else { return }
        order.append(dedupeKey)
        if order.count > 128 { seen.remove(order.removeFirst()) }
        pending = ["festival": action.festival, "actId": action.actId]
        NotificationCenter.default.post(name: actionAvailable, object: nil)
    }

    static func consume() -> [String: String]? {
        dispatchPrecondition(condition: .onQueue(.main))
        defer { pending = nil }
        return pending
    }
}
