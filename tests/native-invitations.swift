import Foundation

@main
enum NativeInvitationTests {
    static let origin = "https://realm-staging.heidlhannes95.workers.dev"
    static let host = "realm-staging.heidlhannes95.workers.dev"
    static let slug = "crew-42"
    static let code = "ABCD-2345"

    static func main() {
        let valid = link(slug: slug, code: code)
        expect(valid != nil, "accepts valid generated link")
        expect(link(slug: slug, code: code, host: "example.com") == nil, "rejects foreign host")
        expect(parse("https://user:pass@\(host)/?f=\(slug)&join=\(code)") == nil, "rejects credentials")
        expect(parse("https://\(host):8443/?f=\(slug)&join=\(code)") == nil, "rejects non-443 port")
        expect(parse("https://\(host)/admin?f=\(slug)&join=\(code)") == nil, "rejects non-root path")
        expect(parse("https://\(host)/?f=\(slug)&join=\(code)#") == nil, "rejects empty fragment")
        expect(parse("https://\(host)/?f=\(slug)&f=\(slug)&join=\(code)") == nil, "rejects duplicate query key")
        expect(parse("https://\(host)/?f=\(slug)&join=\(code)&other=x") == nil, "rejects unknown query key")
        expect(parse("https://\(host)/?f=crew%0A&join=\(code)") == nil, "rejects encoded trailing newline")
        expect(parse("https://\(host)/?f=\(slug)&join=AAAA-AAA0") == nil, "rejects invalid code alphabet")

        let first = link(slug: "first", code: code)!
        let newest = link(slug: "newest", code: code)!
        RealmAppLinkInbox.receive(first, origin: origin)
        RealmAppLinkInbox.receive(newest, origin: origin)
        expect(RealmAppLinkInbox.consume() == newest.absoluteString, "keeps newest pending URL")
        expect(RealmAppLinkInbox.consume() == nil, "consumes pending URL once")

        print("Native invitation Foundation checks passed")
    }

    static func link(slug: String, code: String, host: String? = nil) -> URL? {
        parse("https://\(host ?? Self.host)/?f=\(slug)&join=\(code)")
    }

    static func parse(_ value: String) -> URL? {
        guard let url = URL(string: value) else { return nil }
        return RealmAppLinkInbox.validatedLink(url, origin: origin).flatMap(URL.init(string:))
    }

    static func expect(_ condition: @autoclosure () -> Bool, _ message: String) {
        guard condition() else {
            fputs("FAIL: \(message)\n", stderr)
            exit(1)
        }
    }
}
