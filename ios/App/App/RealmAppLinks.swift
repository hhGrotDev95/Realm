import Capacitor
import Foundation

@objc(RealmAppLinksPlugin)
public class RealmAppLinksPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RealmAppLinksPlugin"
    public let jsName = "RealmAppLinks"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "consumeLink", returnType: CAPPluginReturnPromise)
    ]

    private var linkObserver: NSObjectProtocol?

    override public func load() {
        linkObserver = NotificationCenter.default.addObserver(
            forName: RealmAppLinkInbox.linkAvailable,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.notifyListeners("linkAvailable", data: [:], retainUntilConsumed: true)
        }
    }

    @objc func consumeLink(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let url = RealmAppLinkInbox.consume()
            call.resolve(["url": url as Any? ?? NSNull()])
        }
    }

    deinit {
        if let linkObserver {
            NotificationCenter.default.removeObserver(linkObserver)
        }
    }
}
