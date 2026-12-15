import Foundation

func expect(_ condition: @autoclosure () -> Bool, _ message: String) {
    guard condition() else { fatalError(message) }
}

let now = Date(timeIntervalSince1970: 2_000_000_000)
expect(RealmReminderCore.validFestival("let-it-roll-2026"), "festival slug should be accepted")
expect(!RealmReminderCore.validFestival("A festival"), "invalid slug should be rejected")
expect(!RealmReminderCore.validFestival("x"), "too-short slug should be rejected")

let valid: [[String: Any]] = [["actId": "ž act", "fireAt": (now.timeIntervalSince1970 + 60) * 1000, "title": "Set starts", "body": "In one hour"]]
let reminder = try RealmReminderCore.validate(valid).first!
expect(reminder.actId == "ž act", "Unicode act IDs should be retained")
let elapsed = try RealmReminderCore.validate([["actId": "elapsed", "fireAt": (now.timeIntervalSince1970 - 1) * 1000, "title": "", "body": ""]]).first!
expect(RealmReminderCore.stillFuture([elapsed, reminder], now: now) == [reminder], "reminders that expire while queued are omitted while reconciliation can still cancel obsolete ones")
expect(RealmReminderCore.identifier(festival: "let-it-roll-2026", actId: "abc") == "realm.reminder.v1.let-it-roll-2026.ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "IDs should use stable SHA-256")
expect(RealmReminderCore.festival(from: RealmReminderCore.identifier(festival: "let-it-roll-2026", actId: "abc")) == "let-it-roll-2026", "owned identifiers should decode festival")
expect(RealmReminderCore.festival(from: "foreign.notification") == nil, "foreign identifiers should stay outside Realm scope")
expect(RealmReminderCore.festival(from: "realm.reminder.v1.let-it-roll-2026.hash") == nil, "malformed owned identifiers should stay outside Realm scope")
let otherFestivalIds = (0..<49).map { RealmReminderCore.identifier(festival: "other-festival", actId: "\($0)") }
try RealmReminderCore.validateCapacity(existingIdentifiers: otherFestivalIds, replacing: "let-it-roll-2026", reminderCount: 1)
do {
    try RealmReminderCore.validateCapacity(existingIdentifiers: otherFestivalIds + [RealmReminderCore.identifier(festival: "let-it-roll-2026", actId: "same")], replacing: "let-it-roll-2026", reminderCount: 2)
    fatalError("over-limit plan accepted")
} catch RealmReminderError.limit { }
let keptId = RealmReminderCore.identifier(festival: "let-it-roll-2026", actId: "kept")
let removedId = RealmReminderCore.identifier(festival: "let-it-roll-2026", actId: "removed")
let plan = RealmReminderCore.reconciliationPlan(
    existingIdentifiers: [keptId, removedId, RealmReminderCore.identifier(festival: "other-festival", actId: "foreign")],
    festival: "let-it-roll-2026",
    reminders: [try RealmReminderCore.validate([["actId": "kept", "fireAt": (now.timeIntervalSince1970 + 1) * 1000, "title": "", "body": ""]])[0],
                try RealmReminderCore.validate([["actId": "new", "fireAt": (now.timeIntervalSince1970 + 1) * 1000, "title": "", "body": ""]])[0]]
)
expect(plan.removeIdentifiers == [removedId], "reconciliation removes only obsolete IDs for the target festival")
expect(plan.scheduleIdentifiers == [keptId, RealmReminderCore.identifier(festival: "let-it-roll-2026", actId: "new")], "reconciliation creates a stable desired schedule")

for invalid in [
    [["actId": " padded ", "fireAt": (now.timeIntervalSince1970 + 1) * 1000, "title": "", "body": ""]],
    [["actId": "bad\nname", "fireAt": (now.timeIntervalSince1970 + 1) * 1000, "title": "", "body": ""]],
    [["actId": "nan", "fireAt": Double.nan, "title": "", "body": ""]],
    [["actId": "title", "fireAt": (now.timeIntervalSince1970 + 1) * 1000, "title": String(repeating: "x", count: 161), "body": ""]]
] {
    do { _ = try RealmReminderCore.validate(invalid); fatalError("malformed reminder accepted") }
    catch is RealmReminderError { }
}

let identifier = RealmReminderCore.identifier(festival: "let-it-roll-2026", actId: "abc")
let date = Date(timeIntervalSince1970: 2_000_000_123)
let payload: [AnyHashable: Any] = ["festival": "let-it-roll-2026", "actId": "abc"]
RealmReminderActionInbox.receive(identifier: identifier, date: date, userInfo: payload)
RealmReminderActionInbox.receive(identifier: identifier, date: date, userInfo: payload)
RealmReminderActionInbox.receive(identifier: RealmReminderCore.identifier(festival: "let-it-roll-2026", actId: "other"), date: date, userInfo: payload)
expect(RealmReminderActionInbox.consume()? ["actId"] == "abc", "tap action should be available")
expect(RealmReminderActionInbox.consume() == nil, "tap action should be consumed once")

var failureOrder: [String] = []
var failure: Error?
RealmReminderReconciliation.run(
    reminders: [reminder],
    removeObsolete: { done in failureOrder.append("remove-obsolete"); done(nil) },
    validateCapacity: { done in failureOrder.append("check-capacity"); done(nil) },
    isAuthorized: { done in failureOrder.append("check-permission"); done(false) },
    schedule: { _, done in failureOrder.append("schedule"); done(nil) },
    completion: { failure = $0 }
)
expect(failureOrder == ["remove-obsolete", "check-capacity", "check-permission"], "deselected reminders are removed before permission checks stop adds")
if let error = failure as? RealmReminderError, case .unauthorized = error { } else { fatalError("revoked permission should reject nonempty replacement") }

failureOrder = []
failure = nil
RealmReminderReconciliation.run(
    reminders: [reminder],
    removeObsolete: { done in failureOrder.append("remove-obsolete"); done(nil) },
    validateCapacity: { done in failureOrder.append("check-capacity"); done(nil) },
    isAuthorized: { done in failureOrder.append("check-permission"); done(true) },
    schedule: { _, done in failureOrder.append("schedule"); done(NSError(domain: "test", code: 1)) },
    completion: { failure = $0 }
)
expect(failureOrder == ["remove-obsolete", "check-capacity", "check-permission", "schedule"], "obsolete reminders are removed before a failed add")
expect(failure != nil, "schedule failure should reach the caller")

failureOrder = []
failure = nil
RealmReminderReconciliation.run(
    reminders: [reminder],
    removeObsolete: { done in failureOrder.append("remove-obsolete"); done(nil) },
    validateCapacity: { done in failureOrder.append("check-capacity"); done(RealmReminderError.limit) },
    isAuthorized: { done in failureOrder.append("check-permission"); done(true) },
    schedule: { _, done in failureOrder.append("schedule"); done(nil) },
    completion: { failure = $0 }
)
expect(failureOrder == ["remove-obsolete", "check-capacity"], "over-cap existing state cannot block deselection and is rejected before adds")
if let error = failure as? RealmReminderError, case .limit = error { } else { fatalError("over-cap plan should reject with limit") }

let serialQueue = RealmReminderOperationQueue()
let firstStarted = DispatchSemaphore(value: 0)
let secondStarted = DispatchSemaphore(value: 0)
serialQueue.enqueue {
    firstStarted.signal()
    DispatchQueue.global().asyncAfter(deadline: .now() + 0.1) { serialQueue.finishCurrent() }
}
serialQueue.enqueue {
    secondStarted.signal()
    serialQueue.finishCurrent()
}
expect(firstStarted.wait(timeout: .now() + 2) == .success, "first serialized operation should start")
expect(secondStarted.wait(timeout: .now() + 0.02) == .timedOut, "queued cancellation or replacement must wait for prior async work")
expect(secondStarted.wait(timeout: .now() + 2) == .success, "next operation should run after prior completion")
print("native reminder core tests passed")
