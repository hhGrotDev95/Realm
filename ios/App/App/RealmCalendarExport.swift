import Capacitor
import EventKit
import EventKitUI
import UIKit
import CoreFoundation

@objc(RealmCalendarExportPlugin)
public class RealmCalendarExportPlugin: CAPPlugin, CAPBridgedPlugin, EKEventEditViewDelegate, UIAdaptivePresentationControllerDelegate {
    public let identifier = "RealmCalendarExportPlugin"
    public let jsName = "RealmCalendarExport"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "exportFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getCapabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "addEvent", returnType: CAPPluginReturnPromise)
    ]

    private static let exportRootName = "realm-calendar-exports"
    private static let maximumContentBytes = 2_000_000
    private static let staleAge: TimeInterval = 24 * 60 * 60
    private static let activeDirectoriesLock = NSLock()
    private static var activeDirectories = Set<String>()

    private var isPresenting = false
    private var activeEditor: EKEventEditViewController?
    private var activeEventStore: EKEventStore?
    private var activeEventCall: CAPPluginCall?
    private var isFinishingEventEditor = false

    @objc func getCapabilities(_ call: CAPPluginCall) {
        call.resolve(["canAddEvent": Self.supportsNativeEventEditor])
    }

    @objc func addEvent(_ call: CAPPluginCall) {
        guard Self.supportsNativeEventEditor else {
            call.reject("Native calendar editing requires iOS 17 or later", "CALENDAR_EDITOR_UNAVAILABLE")
            return
        }
        guard let details = eventDetails(from: call) else {
            call.reject("Invalid calendar event details", "INVALID_CALENDAR_EVENT")
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self else {
                call.reject("Calendar editor is unavailable", "CALENDAR_EDITOR_UNAVAILABLE")
                return
            }
            guard !self.isPresenting else {
                call.reject("Another calendar export is already open", "CALENDAR_EXPORT_BUSY")
                return
            }
            guard let presenter = self.bridge?.viewController,
                  presenter.viewIfLoaded?.window != nil,
                  presenter.view.window?.windowScene?.activationState == .foregroundActive,
                  !presenter.isBeingDismissed, !presenter.isBeingPresented,
                  presenter.presentedViewController == nil else {
                call.reject("Calendar editor is unavailable right now", "CALENDAR_PRESENTER_UNAVAILABLE")
                return
            }

            let eventStore = EKEventStore()
            let event = EKEvent(eventStore: eventStore)
            event.title = details.title
            event.location = details.location
            event.notes = details.notes
            event.startDate = details.startDate
            event.endDate = details.endDate
            event.timeZone = details.timeZone
            event.addAlarm(EKAlarm(relativeOffset: -15 * 60))

            let editor = EKEventEditViewController()
            editor.eventStore = eventStore
            editor.event = event
            editor.editViewDelegate = self

            self.isPresenting = true
            self.activeEditor = editor
            self.activeEventStore = eventStore
            self.activeEventCall = call
            self.isFinishingEventEditor = false
            presenter.present(editor, animated: true) { [weak self, weak editor] in
                guard let self, let editor, self.activeEditor === editor else { return }
                editor.presentationController?.delegate = self
            }
        }
    }

    private static var supportsNativeEventEditor: Bool {
        if #available(iOS 17.0, *) { return true }
        return false
    }

    private struct EventDetails {
        let title: String
        let location: String
        let notes: String
        let startDate: Date
        let endDate: Date
        let timeZone: TimeZone
    }

    private func eventDetails(from call: CAPPluginCall) -> EventDetails? {
        guard let title = call.getString("title"),
              !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              title.utf16.count <= 300,
              let location = call.getString("location"), location.utf16.count <= 500,
              let notes = call.getString("notes"), notes.utf16.count <= 2_000,
              let startMs = finiteEpochMilliseconds(call.options["startMs"]),
              let endMs = finiteEpochMilliseconds(call.options["endMs"]),
              endMs > startMs,
              let timeZoneIdentifier = call.getString("timeZone"),
              timeZoneIdentifier.utf16.count <= 128,
              let timeZone = TimeZone(identifier: timeZoneIdentifier) else { return nil }

        return EventDetails(
            title: title,
            location: location,
            notes: notes,
            startDate: Date(timeIntervalSince1970: startMs / 1_000),
            endDate: Date(timeIntervalSince1970: endMs / 1_000),
            timeZone: timeZone
        )
    }

    private func finiteEpochMilliseconds(_ value: Any?) -> Double? {
        guard let number = value as? NSNumber,
              CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let milliseconds = number.doubleValue
        guard milliseconds.isFinite,
              milliseconds >= -59_011_459_200_000,
              milliseconds <= 253_402_300_799_999 else { return nil }
        return milliseconds
    }

    public func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
        finishEventEditor(status: action == .saved ? "saved" : "cancelled", dismissEditor: true)
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        guard presentationController.presentedViewController === activeEditor else { return }
        finishEventEditor(status: "cancelled", dismissEditor: false)
    }

    private func finishEventEditor(status: String, dismissEditor: Bool) {
        guard !isFinishingEventEditor, let editor = activeEditor, let call = activeEventCall else { return }
        isFinishingEventEditor = true

        let complete = { [weak self] in
            guard let self, self.activeEditor === editor else { return }
            self.activeEditor = nil
            self.activeEventStore = nil
            self.activeEventCall = nil
            self.isFinishingEventEditor = false
            self.isPresenting = false
            call.resolve(["status": status])
        }
        if dismissEditor, editor.presentingViewController != nil {
            editor.dismiss(animated: true, completion: complete)
        } else {
            complete()
        }
    }

    @objc func exportFile(_ call: CAPPluginCall) {
        guard let content = call.getString("content"),
              let contentData = content.data(using: .utf8),
              !contentData.isEmpty,
              contentData.count <= Self.maximumContentBytes else {
            call.reject("Invalid calendar content", "INVALID_CALENDAR_CONTENT")
            return
        }
        guard let filename = sanitizedFilename(call.getString("filename")) else {
            call.reject("Invalid calendar filename", "INVALID_CALENDAR_FILENAME")
            return
        }

        let fileManager = FileManager.default
        let root = fileManager.temporaryDirectory.appendingPathComponent(Self.exportRootName, isDirectory: true)
        cleanupStaleDirectories(in: root, fileManager: fileManager)

        let directory = root.appendingPathComponent("export-\(UUID().uuidString)", isDirectory: true)
        let fileURL = directory.appendingPathComponent(filename, isDirectory: false)
        do {
            try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
            try contentData.write(to: fileURL, options: .atomic)
        } catch {
            try? fileManager.removeItem(at: directory)
            call.reject("Calendar file could not be prepared", "CALENDAR_FILE_FAILED", error)
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self else {
                try? fileManager.removeItem(at: directory)
                call.reject("Calendar export is unavailable", "CALENDAR_EXPORT_UNAVAILABLE")
                return
            }
            guard !self.isPresenting else {
                try? fileManager.removeItem(at: directory)
                call.reject("Another calendar export is already open", "CALENDAR_EXPORT_BUSY")
                return
            }
            guard let presenter = self.bridge?.viewController,
                  presenter.viewIfLoaded?.window != nil,
                  presenter.view.window?.windowScene?.activationState == .foregroundActive,
                  !presenter.isBeingDismissed, !presenter.isBeingPresented,
                  presenter.presentedViewController == nil else {
                try? fileManager.removeItem(at: directory)
                call.reject("Calendar export is unavailable right now", "CALENDAR_PRESENTER_UNAVAILABLE")
                return
            }

            self.isPresenting = true
            Self.setDirectory(directory, active: true)
            let activity = UIActivityViewController(activityItems: [fileURL], applicationActivities: nil)
            if let popover = activity.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(x: presenter.view.bounds.midX,
                                            y: presenter.view.bounds.midY,
                                            width: 0,
                                            height: 0)
            }
            activity.completionWithItemsHandler = { [weak self] _, completed, _, error in
                DispatchQueue.main.async {
                    try? fileManager.removeItem(at: directory)
                    Self.setDirectory(directory, active: false)
                    self?.isPresenting = false
                    if let error {
                        call.reject("Calendar export failed", "CALENDAR_EXPORT_FAILED", error)
                    } else {
                        call.resolve(["status": completed ? "shared" : "cancelled"])
                    }
                }
            }
            presenter.present(activity, animated: true)
        }
    }

    private func sanitizedFilename(_ filename: String?) -> String? {
        guard let filename, !filename.isEmpty, filename.count <= 128,
              !filename.contains("/"), !filename.contains("\\"),
              filename.lowercased().hasSuffix(".ics") else { return nil }

        let stem = String(filename.dropLast(4))
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-")
        let sanitized = String(stem.unicodeScalars.map {
            allowed.contains($0) ? Character($0) : Character("_")
        }.prefix(80))
        guard !sanitized.isEmpty, sanitized != ".", sanitized != ".." else { return nil }
        return "\(sanitized).ics"
    }

    private func cleanupStaleDirectories(in root: URL, fileManager: FileManager) {
        guard let entries = try? fileManager.contentsOfDirectory(
            at: root,
            includingPropertiesForKeys: [.isDirectoryKey, .contentModificationDateKey],
            options: [.skipsHiddenFiles]
        ) else { return }

        let now = Date()
        for entry in entries where entry.lastPathComponent.hasPrefix("export-") {
            guard !Self.isDirectoryActive(entry),
                  let values = try? entry.resourceValues(forKeys: [.isDirectoryKey, .contentModificationDateKey]),
                  values.isDirectory == true,
                  let modified = values.contentModificationDate,
                  now.timeIntervalSince(modified) > Self.staleAge else { continue }
            try? fileManager.removeItem(at: entry)
        }
    }

    private static func setDirectory(_ directory: URL, active: Bool) {
        activeDirectoriesLock.lock()
        defer { activeDirectoriesLock.unlock() }
        if active {
            activeDirectories.insert(directory.path)
        } else {
            activeDirectories.remove(directory.path)
        }
    }

    private static func isDirectoryActive(_ directory: URL) -> Bool {
        activeDirectoriesLock.lock()
        defer { activeDirectoriesLock.unlock() }
        return activeDirectories.contains(directory.path)
    }
}
