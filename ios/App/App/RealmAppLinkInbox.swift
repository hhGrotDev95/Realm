import Foundation

enum RealmAppLinkInbox {
    static let linkAvailable = Notification.Name("RealmAppLinkAvailable")
    private static var pendingURL: String?

    static func receive(_ url: URL, origin: String? = nil) {
        dispatchPrecondition(condition: .onQueue(.main))
        let trustedOrigin = origin ?? Bundle.main.object(forInfoDictionaryKey: "RealmUniversalLinkOrigin") as? String
        guard let trustedOrigin, let validatedURL = validatedLink(url, origin: trustedOrigin) else { return }
        pendingURL = validatedURL
        NotificationCenter.default.post(name: linkAvailable, object: nil)
    }

    static func consume() -> String? {
        dispatchPrecondition(condition: .onQueue(.main))
        defer { pendingURL = nil }
        return pendingURL
    }

    static func validatedLink(_ url: URL, origin: String) -> String? {
        let value = url.absoluteString
        guard value.utf8.count <= 2048,
              !value.contains("#"),
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              components.scheme?.lowercased() == "https",
              components.user == nil, components.password == nil,
              components.port == nil || components.port == 443,
              components.percentEncodedPath == "/",
              components.fragment == nil,
              let originComponents = URLComponents(string: origin),
              originComponents.scheme?.lowercased() == "https",
              originComponents.user == nil, originComponents.password == nil,
              originComponents.port == nil || originComponents.port == 443,
              originComponents.path.isEmpty || originComponents.path == "/",
              originComponents.query == nil, originComponents.fragment == nil,
              let expectedHost = originComponents.host?.lowercased(),
              components.host?.lowercased() == expectedHost,
              let queryItems = components.queryItems, queryItems.count == 2 else {
            return nil
        }

        let values = Dictionary(grouping: queryItems, by: \.name)
        guard Set(values.keys) == Set(["f", "join"]),
              values["f"]?.count == 1, values["join"]?.count == 1,
              let slug = values["f"]?.first?.value,
              slug.range(of: #"\A[a-z0-9-]{2,40}\z"#, options: .regularExpression) != nil,
              let code = values["join"]?.first?.value,
              code.range(of: #"\A[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}\z"#, options: .regularExpression) != nil else {
            return nil
        }

        return value
    }
}
