import WebKit
import CryptoKit

/* Serves the web app at alexhq://app/... out of the newest copy on the phone:
   the one WebUpdater downloaded from the live site, or else the one built
   into the app.

   Why not just open index.html as a file? Browsers refuse to load ES modules
   from file:// (the app is built from modules), and a file origin keeps no
   stable storage. A custom scheme behaves like a normal website address:
   modules load, and localStorage / IndexedDB persist under alexhq://app.

   The address never changes, whichever copy is served, so the saved data
   (localStorage, IndexedDB under alexhq://app) carries across updates. One page
   load is served from one copy: the copy is chosen when index.html is asked
   for and kept until the next page load, so a download that lands mid-session
   never mixes two versions' files. The service worker is not needed (and is
   skipped by the page, which only registers it on https). */
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "alexhq"
    static let startURL = URL(string: "alexhq://app/index.html")!

    static let bundleRoot: URL = (Bundle.main.resourceURL ?? Bundle.main.bundleURL).standardizedFileURL
    private var pinned: URL?

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        if path == "/index.html" || pinned == nil {
            pinned = (WebUpdater.shared.root() ?? Self.bundleRoot).standardizedFileURL
        }
        let root = pinned ?? Self.bundleRoot
        var file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        // A file missing from a downloaded copy falls back to the built-in one.
        if !FileManager.default.fileExists(atPath: file.path) {
            let built = Self.bundleRoot.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
            if built.path.hasPrefix(Self.bundleRoot.path) { file = built }
        }

        // Never serve anything from outside the folder it comes from.
        guard file.path.hasPrefix(root.path) || file.path.hasPrefix(Self.bundleRoot.path) else {
            respond(urlSchemeTask, url: url, status: 403, type: "text/plain", body: Data("Forbidden".utf8))
            return
        }
        guard let data = try? Data(contentsOf: file) else {
            respond(urlSchemeTask, url: url, status: 404, type: "text/plain", body: Data("Not found".utf8))
            return
        }
        respond(urlSchemeTask, url: url, status: 200, type: mimeType(for: file), body: data)
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private func respond(_ task: WKURLSchemeTask, url: URL, status: Int, type: String, body: Data) {
        let headers = [
            "Content-Type": type,
            "Content-Length": String(body.count),
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache",
        ]
        guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else {
            task.didFailWithError(URLError(.cannotParseResponse))
            return
        }
        task.didReceive(response)
        task.didReceive(body)
        task.didFinish()
    }

    /* Module scripts are only run if they are served as JavaScript, so this
       list matters. Anything unknown is sent as plain bytes. */
    private func mimeType(for file: URL) -> String {
        switch file.pathExtension.lowercased() {
        case "html", "htm":     return "text/html; charset=utf-8"
        case "js", "mjs":       return "text/javascript; charset=utf-8"
        case "css":             return "text/css; charset=utf-8"
        case "json":            return "application/json; charset=utf-8"
        case "webmanifest":     return "application/manifest+json; charset=utf-8"
        case "png":             return "image/png"
        case "jpg", "jpeg":     return "image/jpeg"
        case "svg":             return "image/svg+xml"
        case "ico":             return "image/x-icon"
        case "woff2":           return "font/woff2"
        case "woff":            return "font/woff"
        case "ttf":             return "font/ttf"
        default:                return "application/octet-stream"
        }
    }
}


/* ============================================================
   Live updates.

   The app is built once in Xcode, but the web app inside it keeps changing.
   So the app checks the live site (GitHub Pages) when it opens and when it
   comes back to the front, at most every 15 minutes. The site publishes
   app-files.json: the version and every file with its SHA-256. A new version
   is put together in a folder of its own: files that have not changed are
   copied from the copy already on the phone (or the built-in one), the rest
   are downloaded, and every file is checked against its hash. Only a complete,
   checked copy is switched to, and it is used from the next time the app
   comes to the front (the page reloads once). Any failure leaves the current
   copy in place and is tried again later.

   A copy built into the app that is as new or newer (a fresh build from Xcode)
   always wins over a download.
   ============================================================ */
final class WebUpdater {
    static let shared = WebUpdater()
    static let site = URL(string: "https://smartaleex.github.io/Claude/")!
    private static let every: TimeInterval = 15 * 60

    private let fm = FileManager.default
    private let defaults = UserDefaults.standard
    private var checking = false
    private(set) var pendingReload = false

    private struct Manifest: Codable {
        struct Entry: Codable { let p: String; let h: String }
        let version: String
        let files: [Entry]
    }

    private static var appBuild: String {
        let info = Bundle.main.infoDictionary
        return "\(info?["CFBundleShortVersionString"] as? String ?? "0")/\(info?["CFBundleVersion"] as? String ?? "0")"
    }
    private var home: URL {
        fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("WebApp", isDirectory: true)
    }
    private func folder(_ version: String) -> URL { home.appendingPathComponent(version, isDirectory: true) }

    /// The number in a version name such as "alexhq-v60".
    private static func number(_ v: String?) -> Int {
        guard let v, let r = v.range(of: #"v(\d+)"#, options: .regularExpression) else { return 0 }
        return Int(v[r].dropFirst()) ?? 0
    }
    /// The version built into the app, read from its own assets/js/core/version.js.
    private static let builtIn: String? = {
        let f = BundleSchemeHandler.bundleRoot.appendingPathComponent("assets/js/core/version.js")
        guard let text = try? String(contentsOf: f, encoding: .utf8),
              let r = text.range(of: #"alexhq-v\d+"#, options: .regularExpression) else { return nil }
        return String(text[r])
    }()

    /// The downloaded version in use: a complete one, newer than the one built into the app.
    var installed: String? {
        guard let v = defaults.string(forKey: "web.version"),
              Self.number(v) > Self.number(Self.builtIn) || (Self.builtIn == nil && defaults.string(forKey: "web.build") == Self.appBuild),
              fm.fileExists(atPath: folder(v).appendingPathComponent("index.html").path),
              fm.fileExists(atPath: folder(v).appendingPathComponent("app-files.json").path) else { return nil }
        return v
    }

    /// The folder to serve from, or nil for the copy built into the app.
    func root() -> URL? { installed.map(folder) }

    /// Look for a new version, unless one was looked for in the last 15 minutes.
    func check(force: Bool = false) {
        guard !checking else { return }
        let last = defaults.double(forKey: "web.checkedAt")
        if !force && Date().timeIntervalSince1970 - last < Self.every { return }
        checking = true
        Task.detached(priority: .utility) { [weak self] in
            guard let self else { return }
            let ok = await self.update()
            await MainActor.run {
                self.checking = false
                if ok { self.pendingReload = true }
            }
        }
    }

    /// Called as the app comes back to the front: true if the page should reload into a new version.
    func takePendingReload() -> Bool {
        defer { pendingReload = false }
        return pendingReload
    }

    private func sha(_ d: Data) -> String { SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined() }

    private func safe(_ p: String) -> Bool {
        !p.isEmpty && !p.hasPrefix("/") && !p.contains("..") && !p.contains("\\")
    }

    private func fetch(_ path: String, version: String) async throws -> Data {
        var parts = URLComponents(url: Self.site.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        parts.queryItems = [URLQueryItem(name: "v", value: version)]     // past any cache in between
        let req = URLRequest(url: parts.url!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard (resp as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return data
    }

    /// Returns true when a new version is ready to use.
    private func update() async -> Bool {
        let stamp = String(Int(Date().timeIntervalSince1970))
        guard let raw = try? await fetch("app-files.json", version: stamp),
              let m = try? JSONDecoder().decode(Manifest.self, from: raw),
              !m.files.isEmpty, safe(m.version) else { return false }
        defaults.set(Date().timeIntervalSince1970, forKey: "web.checkedAt")
        let current = installed
        // Nothing to do if the phone already has it, downloaded or built in.
        guard m.version != current, Self.number(m.version) > Self.number(current ?? Self.builtIn) else { return false }

        // What the copy on the phone already has, by path and hash.
        var have: [String: String] = [:]
        if let cur = current,
           let d = try? Data(contentsOf: folder(cur).appendingPathComponent("app-files.json")),
           let old = try? JSONDecoder().decode(Manifest.self, from: d) {
            for e in old.files { have[e.p] = e.h }
        }
        let staging = home.appendingPathComponent(".staging-\(UUID().uuidString)", isDirectory: true)
        do {
            try fm.createDirectory(at: staging, withIntermediateDirectories: true)
            for e in m.files {
                guard safe(e.p) else { throw URLError(.badURL) }
                let dest = staging.appendingPathComponent(e.p)
                try fm.createDirectory(at: dest.deletingLastPathComponent(), withIntermediateDirectories: true)
                if let cur = current, have[e.p] == e.h,
                   (try? fm.copyItem(at: folder(cur).appendingPathComponent(e.p), to: dest)) != nil { continue }
                if let d = try? Data(contentsOf: BundleSchemeHandler.bundleRoot.appendingPathComponent(e.p)), sha(d) == e.h {
                    try d.write(to: dest); continue
                }
                let d = try await fetch(e.p, version: m.version)
                guard sha(d) == e.h else { throw URLError(.cannotDecodeContentData) }   // half-deployed: try later
                try d.write(to: dest)
            }
            try raw.write(to: staging.appendingPathComponent("app-files.json"))
            let target = folder(m.version)
            if fm.fileExists(atPath: target.path) { try fm.removeItem(at: target) }
            try fm.moveItem(at: staging, to: target)
        } catch {
            try? fm.removeItem(at: staging)
            return false
        }
        await MainActor.run {
            self.defaults.set(m.version, forKey: "web.version")
            self.defaults.set(Self.appBuild, forKey: "web.build")
        }
        // Keep the new copy and the one in use now; anything older goes.
        let keep = Set([m.version, current].compactMap { $0 })
        if let names = try? fm.contentsOfDirectory(atPath: home.path) {
            for n in names where !keep.contains(n) && !n.hasPrefix(".staging") {
                try? fm.removeItem(at: home.appendingPathComponent(n))
            }
        }
        return true
    }
}
