import Capacitor
import UIKit

@objc(RealmCalendarExportPlugin)
public class RealmCalendarExportPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RealmCalendarExportPlugin"
    public let jsName = "RealmCalendarExport"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "exportFile", returnType: CAPPluginReturnPromise)
    ]

    private static let exportRootName = "realm-calendar-exports"
    private static let maximumContentBytes = 2_000_000
    private static let staleAge: TimeInterval = 24 * 60 * 60
    private static let activeDirectoriesLock = NSLock()
    private static var activeDirectories = Set<String>()

    private var isPresenting = false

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
