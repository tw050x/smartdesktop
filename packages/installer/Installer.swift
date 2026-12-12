// The installer each app's website offers ("Install SmartDoc", the user's choice, 2026-11-26): one
// small native app, built for each app by build.sh, which reads which app it's for from its
// Info.plist (Openp41geApp, Openp41geAppName). It downloads that app, and openp41ge if it
// isn't installed (the windows and the AI chat every app opens in), from the family's latest GitHub
// release (every app released together at one version, tagged v…: each app's files named for it); checks each against its release's SHA256SUMS.txt and that it's
// signed by the installer's own developer team; installs it in /Applications (or ~/Applications),
// an old copy to the Bin; and opens the app. As @openp41ge/ui's install-desktop.js does for an
// app that finds openp41ge gone.
//
// Every app of the family installed is brought up to date with it (the user's choice, 2026-12-01:
// whatever's installed is the same release), whichever app's installer it is: a copy older than the
// latest release is replaced in its own folder (one that's open quit first, and opened again after),
// one that's current skipped ("Up to date"); the Introduction says which will be updated.
//
// Older copies of the family's apps (the user's choice, 2026-11-29): those released before the family's
// repo (before 0.26.0, or updating from an app's own old repo, tw050x/smartdoc…) can't update to the
// family's releases, so the installer finds them (`findCopies`) and offers each a choice: replaced
// by the new version or removed (to the Bin); none is kept (the user's choice: an installer run to
// its end leaves no old copy). The app being installed and openp41ge are
// always replaced, as the new app needs the new openp41ge. An old copy that's open is quit first.
// Their data is in the user's Library, not the app, so it carries over.
//
// `--headless` installs with no window, saying each step (for checking it), old copies replaced.
// For testing, the environment can move things: INSTALL_APP_RELEASES and INSTALL_DESKTOP_RELEASES
// (`owner/repo:tag prefix`), INSTALL_DIR, INSTALL_TEAM (an unsigned build has no team of its own),
// INSTALL_OPEN=0 (don't open the app after), INSTALL_DESKTOP=1 (openp41ge too, even if it's
// installed), INSTALL_LOOK_IN (folders, `:` between, to look for old copies in instead of the
// Applications folders and Launch Services) and INSTALL_OLD (replace or remove: what
// --headless does with old copies of the other apps).
import AppKit
import CryptoKit
import Foundation
import SwiftUI

struct InstallFailure: LocalizedError {
  let errorDescription: String?
  init(_ message: String) { errorDescription = message }
}

struct Source {
  let repo: String
  let prefix: String
  // `owner/repo:prefix` from the environment, else the family's repo with `fallback` as prefix.
  static func from(_ variable: String, fallback: String) -> Source {
    if let given = ProcessInfo.processInfo.environment[variable], let colon = given.firstIndex(of: ":") {
      return Source(repo: String(given[..<colon]), prefix: String(given[given.index(after: colon)...]))
    }
    return Source(repo: "openp41ge/apps", prefix: fallback)
  }
}

struct Release: Decodable {
  struct Asset: Decodable {
    let name: String
    let browser_download_url: URL
    let size: Int
  }
  let tag_name: String
  let draft: Bool
  let prerelease: Bool
  let published_at: String
  let assets: [Asset]
}

// The family's apps, by id and name (each bundle id com.tw050x.<id>).
let FAMILY: [(id: String, name: String)] = [
  ("smartdoc", "SmartDoc"), ("smartspec", "SmartSpec"), ("smartplan", "SmartPlan"), ("smartprep", "SmartPrep"),
  ("smartad", "SmartAd"), ("smartstudio", "SmartStudio"), ("openp41ge", "openp41ge"),
]

// Apps of the family's under names they had before: openp41ge was SmartDesktop until 2026-12-12.
// A copy of one is always old, and removed (its new copy installed under the new name).
let FORMER: [(id: String, name: String)] = [("smartdesktop", "SmartDesktop")]
let FORMER_IDS = Set(FORMER.map(\.id))

// The repos the family's releases have come from (tw050x/smartdesktop until the move to openp41ge/apps).
let FAMILY_REPOS: Set<String> = ["openp41ge/apps", "tw050x/smartdesktop"]

// The first version released from the family's repo: anything older updates from somewhere else.
let FIRST_FAMILY_VERSION = [0, 26, 0]

// A copy of one of the family's apps from before its releases moved, found on this Mac.
struct OldCopy: Identifiable {
  enum Choice: Hashable { case replace, remove }
  var id: String { url.path }
  let app: String
  let name: String
  let version: String
  let url: URL
  var choice: Choice = .replace
  // From before the family's releases (findCopies also gives current ones, for the Introduction).
  var old = true
  // The app being installed and openp41ge are always replaced.
  var fixed = false
  var running: Bool { !NSRunningApplication.runningApplications(withBundleIdentifier: "com.tw050x.\(app)").filter { $0.bundleURL?.standardizedFileURL.path == url.standardizedFileURL.path }.isEmpty }
}

// A version's numbers ("0.27.1" → [0, 27, 1]), for comparing.
func versionParts(_ version: String) -> [Int] {
  Array((version.split(separator: ".").map { Int($0.prefix(while: \.isNumber)) ?? 0 } + [0, 0, 0]).prefix(3))
}

// Whether version `a` is older than `b`.
func isOlder(_ a: String, than b: String) -> Bool { versionParts(a).lexicographicallyPrecedes(versionParts(b)) }

// Whether an installed app (its bundle) is from before the family's releases: older than 0.26.0, or
// updating from a repo other than the family's (its app-update.yml, electron-updater's).
func isOld(_ bundle: URL) -> (old: Bool, version: String) {
  let info = NSDictionary(contentsOf: bundle.appendingPathComponent("Contents/Info.plist")) as? [String: Any] ?? [:]
  let version = info["CFBundleShortVersionString"] as? String ?? "?"
  let older = versionParts(version).lexicographicallyPrecedes(FIRST_FAMILY_VERSION)
  var elsewhere = false
  if let feed = try? String(contentsOf: bundle.appendingPathComponent("Contents/Resources/app-update.yml"), encoding: .utf8) {
    let value = { (key: String) in feed.split(separator: "\n").first { $0.hasPrefix("\(key):") }.map { $0.dropFirst(key.count + 1).trimmingCharacters(in: .whitespaces) } }
    if let owner = value("owner"), let repo = value("repo") { elsewhere = !FAMILY_REPOS.contains("\(owner)/\(repo)") }
  }
  return (older || elsewhere, version)
}

// Every copy of the family's apps on this Mac, old or not: in the Applications folders, and wherever Launch
// Services knows of one (not in the Bin or on a disk image). INSTALL_LOOK_IN replaces both, for testing.
func findCopies() -> [OldCopy] {
  let manager = FileManager.default
  let home = manager.homeDirectoryForCurrentUser
  let given = ProcessInfo.processInfo.environment["INSTALL_LOOK_IN"]?.split(separator: ":").map { URL(fileURLWithPath: String($0)) }
  var found: [OldCopy] = []
  var seen = Set<String>()
  for (id, name) in FAMILY + FORMER {
    var places = (given ?? [URL(fileURLWithPath: "/Applications"), home.appendingPathComponent("Applications")]).map { $0.appendingPathComponent("\(name).app") }
    if given == nil { places += NSWorkspace.shared.urlsForApplications(withBundleIdentifier: "com.tw050x.\(id)") }
    for place in places {
      let path = place.standardizedFileURL.resolvingSymlinksInPath().path
      if seen.contains(path) || path.contains("/.Trash/") || path.hasPrefix("/Volumes/") || !manager.fileExists(atPath: path) { continue }
      seen.insert(path)
      let (old, version) = isOld(URL(fileURLWithPath: path))
      found.append(OldCopy(app: id, name: name, version: version, url: URL(fileURLWithPath: path), old: old || FORMER_IDS.contains(id)))
    }
  }
  return found
}

// The installing: what's happening, as the window shows it.
// One app being installed, as the Installation step lists it.
struct Item: Identifiable {
  enum State: Equatable { case waiting, working(String), installed, skipped(String), failed }
  let id: String // its id: smartdoc, openp41ge
  let name: String
  var state: State = .waiting
  var fraction: Double?
}

@MainActor
final class Installation: ObservableObject {
  @Published var step = ""
  @Published var fraction: Double?
  @Published var problem: String?
  @Published var running = false
  @Published var finished = false
  @Published var items: [Item] = []
  // Older copies found, each with what's to be done with it.
  @Published var oldCopies: [OldCopy] = []
  // Every copy of the family's apps found on this Mac, for the Introduction.
  var installed: [OldCopy] = []
  @Published var removed: [String] = [] // the names of those removed, for the Summary
  // The latest release's version, once known (the Introduction says which apps it updates).
  @Published var latest: String?
  var releases: [String: Release] = [:] // by source, fetched once
  // Apps that were open when they were updated, opened again at the end (not the app being installed:
  // the Summary opens that).
  var reopen: [URL] = []
  // Where it goes: /Applications, for everyone on this Mac, or ~/Applications, just for this user.
  @Published var forEveryone = FileManager.default.isWritableFile(atPath: "/Applications")
  var installedApp: URL?

  let app: String // its id: smartdoc
  let name: String // its name: SmartDoc
  let environment = ProcessInfo.processInfo.environment
  var say: (String) -> Void = { _ in }

  init() {
    let info = Bundle.main.infoDictionary ?? [:]
    app = environment["INSTALL_APP"] ?? (info["Openp41geApp"] as? String) ?? "smartdoc"
    name = environment["INSTALL_APP_NAME"] ?? (info["Openp41geAppName"] as? String) ?? "SmartDoc"
    let headlessChoice: OldCopy.Choice = environment["INSTALL_OLD"] == "remove" ? .remove : .replace
    installed = findCopies()
    oldCopies = installed.filter(\.old).map { copy in
      var copy = copy
      copy.fixed = copy.app == app || copy.app == "openp41ge" || FORMER_IDS.contains(copy.app)
      if FORMER_IDS.contains(copy.app) { copy.choice = .remove } else if !copy.fixed { copy.choice = headlessChoice }
      return copy
    }
    plan()
    Task { latest = try? await release(Source.from("INSTALL_APP_RELEASES", fallback: "v")).version }
  }

  // What's installed, from the choices made: the app, the old copies being replaced, the family's
  // other apps installed (brought up to date, or skipped if they are), and openp41ge. (Before
  // installing only: a row once installed stays.)
  func plan() {
    if running || finished { return }
    var ids = [app]
    for copy in oldCopies where copy.choice == .replace && copy.app != "openp41ge" && !ids.contains(copy.app) { ids.append(copy.app) }
    for copy in installed where !copy.old && copy.app != "openp41ge" && !ids.contains(copy.app) { ids.append(copy.app) }
    ids.append("openp41ge")
    items = ids.map { id in
      items.first { $0.id == id } ?? Item(id: id, name: FAMILY.first { $0.id == id }?.name ?? (id == app ? name : id))
    }
  }

  func choose(_ choice: OldCopy.Choice, for copy: OldCopy) {
    guard let index = oldCopies.firstIndex(where: { $0.id == copy.id }), !oldCopies[index].fixed else { return }
    oldCopies[index].choice = choice
    plan()
  }

  // Quits an old copy if it's open, then puts it in the Bin.
  func takeAway(_ copy: OldCopy) async throws {
    let open = NSRunningApplication.runningApplications(withBundleIdentifier: "com.tw050x.\(copy.app)").filter { $0.bundleURL?.standardizedFileURL.path == copy.url.standardizedFileURL.path }
    if !open.isEmpty {
      show("Quitting the old \(copy.name)")
      open.forEach { $0.terminate() }
      for _ in 0..<100 where open.contains(where: { !$0.isTerminated }) { try await Task.sleep(nanoseconds: 100_000_000) }
      if open.contains(where: { !$0.isTerminated }) { throw InstallFailure("The old \(copy.name) didn’t quit: quit it, then try again") }
    }
    if FileManager.default.fileExists(atPath: copy.url.path) { try FileManager.default.trashItem(at: copy.url, resultingItemURL: nil) }
    say("Moved the old \(copy.name) (\(copy.version)) at \(copy.url.path) to the Bin")
  }

  var canInstallForEveryone: Bool { FileManager.default.isWritableFile(atPath: "/Applications") }

  var arch: String {
    var info = utsname()
    uname(&info)
    let machine = withUnsafePointer(to: &info.machine) { $0.withMemoryRebound(to: CChar.self, capacity: 256) { String(cString: $0) } }
    return machine.hasPrefix("arm64") ? "arm64" : "x64"
  }

  var installDir: URL {
    if let given = environment["INSTALL_DIR"] { return URL(fileURLWithPath: given) }
    return forEveryone && canInstallForEveryone ? URL(fileURLWithPath: "/Applications") : FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications")
  }

  // The latest release of `source`, fetched once.
  func release(_ source: Source) async throws -> (version: String, release: Release) {
    let key = "\(source.repo):\(source.prefix)"
    if let known = releases[key] { return (String(known.tag_name.dropFirst(source.prefix.count)), known) }
    var request = URLRequest(url: URL(string: "https://api.github.com/repos/\(source.repo)/releases?per_page=50")!)
    request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
    let (listing, response) = try await URLSession.shared.data(for: request)
    guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw InstallFailure("GitHub didn’t list the releases") }
    let found = try JSONDecoder().decode([Release].self, from: listing)
      .filter { !$0.draft && !$0.prerelease && $0.tag_name.hasPrefix(source.prefix) }
      .sorted { $0.published_at > $1.published_at }
    guard let newest = found.first else { throw InstallFailure("There’s no release yet") }
    releases[key] = newest
    return (String(newest.tag_name.dropFirst(source.prefix.count)), newest)
  }

  // The current (not old) copy of an app installed, if there is one.
  func currentCopy(of id: String) -> OldCopy? { installed.first { !$0.old && $0.app == id } }

  // Installs each item in turn (those already installed left as they are, and those up to date
  // skipped), each one's progress on its row; then opens again the apps that were open. Opening the
  // app is the Summary's (openApp), or the end of --headless.
  func install() async {
    running = true
    problem = nil
    var current = 0
    do {
      let team = try expectedTeam()
      for index in items.indices where items[index].state != .installed {
        current = index
        let item = items[index]
        let source = item.id == "openp41ge" ? Source.from("INSTALL_DESKTOP_RELEASES", fallback: "v") : Source.from("INSTALL_APP_RELEASES", fallback: "v")
        let (version, release) = try await self.release(source)
        // One installed and up to date is left as it is; one older is replaced where it is.
        let copy = currentCopy(of: item.id)
        if let copy, !isOlder(copy.version, than: version), environment["INSTALL_DESKTOP"] != "1" || item.id != "openp41ge" {
          items[index].state = .skipped("Up to date")
          say("\(item.name) \(copy.version) is up to date")
          if item.id == app { installedApp = copy.url }
          continue
        }
        let path = try await installLatest(release, appId: item.id, appName: item.name, team: team, into: copy?.url.deletingLastPathComponent())
        items[index].state = .installed
        items[index].fraction = nil
        if item.id == app { installedApp = path }
      }
      // The old copies to remove, once everything's in (an old openp41ge beside a current one too).
      for copy in oldCopies where (copy.choice == .remove || (copy.choice == .replace && !items.contains { $0.id == copy.app })) && FileManager.default.fileExists(atPath: copy.url.path) {
        try await takeAway(copy)
        removed.append(copy.name)
      }
      if environment["INSTALL_OPEN"] != "0" {
        for url in reopen {
          let configuration = NSWorkspace.OpenConfiguration()
          configuration.activates = false
          _ = try? await NSWorkspace.shared.openApplication(at: url, configuration: configuration)
          say("Opened \(url.deletingPathExtension().lastPathComponent) again")
        }
      }
      reopen = []
      finished = true
    } catch {
      problem = error.localizedDescription
      if items.indices.contains(current) { items[current].state = .failed }
      say("Couldn’t install: \(error.localizedDescription)")
    }
    running = false
  }

  func openApp() async {
    guard let installedApp, environment["INSTALL_OPEN"] != "0" else { return }
    _ = try? await NSWorkspace.shared.openApplication(at: installedApp, configuration: NSWorkspace.OpenConfiguration())
  }

  // What's happening now, on the row of the item being installed.
  func show(_ text: String, _ part: Double? = nil) {
    step = text
    fraction = part
    if let index = items.firstIndex(where: { if case .installed = $0.state { return false }; return text.hasSuffix($0.name) || text.contains("\($0.name)’s") }) {
      items[index].state = .working(text)
      items[index].fraction = part
    }
    say(part.map { "\(text) \(Int(($0 * 100).rounded()))%" } ?? text)
  }

  // The team the downloads must be signed by: the installer's own (INSTALL_TEAM for an unsigned build).
  func expectedTeam() throws -> String {
    if let given = environment["INSTALL_TEAM"], !given.isEmpty { return given }
    if let own = try? teamOf(Bundle.main.bundleURL) { return own }
    throw InstallFailure("This installer isn’t signed, so there’s no team to check the apps against")
  }

  func run(_ tool: String, _ arguments: [String]) throws -> (status: Int32, output: String) {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: tool)
    process.arguments = arguments
    let pipe = Pipe()
    process.standardOutput = pipe
    process.standardError = pipe
    try process.run()
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    return (process.terminationStatus, String(decoding: data, as: UTF8.self))
  }

  // The developer team an app is signed by, after checking its signature holds.
  func teamOf(_ app: URL) throws -> String {
    let verified = try run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app.path])
    if verified.status != 0 { throw InstallFailure("\(app.lastPathComponent)’s signature doesn’t hold") }
    let details = try run("/usr/bin/codesign", ["-dv", "--verbose=2", app.path]).output
    guard let line = details.split(separator: "\n").first(where: { $0.hasPrefix("TeamIdentifier=") }) else { throw InstallFailure("\(app.lastPathComponent) isn’t signed by a team") }
    return String(line.dropFirst("TeamIdentifier=".count))
  }

  // Quits the app open from `url`, if it is, and waits for it to go: true if it was open.
  func quitIfOpen(_ url: URL, name: String, id: String) async throws -> Bool {
    let open = NSRunningApplication.runningApplications(withBundleIdentifier: "com.tw050x.\(id)").filter { $0.bundleURL?.standardizedFileURL.path == url.standardizedFileURL.path }
    if open.isEmpty { return false }
    show("Quitting \(name)")
    open.forEach { $0.terminate() }
    for _ in 0..<200 where open.contains(where: { !$0.isTerminated }) { try await Task.sleep(nanoseconds: 100_000_000) }
    if open.contains(where: { !$0.isTerminated }) { throw InstallFailure("\(name) didn’t quit: quit it, then try again") }
    return true
  }

  // Downloads, checks and installs an app (`appId`, called `appName`) from `release`: its zip for this
  // Mac, <appId>-<version>-mac-<arch>.zip; into `into` (where its current copy is), else the
  // destination chosen. A copy there that's open is quit first, and opened again at the end.
  func installLatest(_ release: Release, appId: String, appName: String, team: String, into: URL? = nil) async throws -> URL {
    show("Finding the latest \(appName)")
    guard let zip = release.assets.first(where: { $0.name.hasPrefix("\(appId)-") && $0.name.hasSuffix("-mac-\(arch).zip") }) else { throw InstallFailure("\(appName)’s release has nothing for this Mac") }
    guard let sums = release.assets.first(where: { $0.name == "SHA256SUMS.txt" }) else { throw InstallFailure("\(appName)’s release has no SHA256SUMS.txt to check it against") }
    let (sumsData, _) = try await URLSession.shared.data(from: sums.browser_download_url)
    let expected = String(decoding: sumsData, as: UTF8.self).split(separator: "\n").compactMap { line -> String? in
      let parts = line.split(whereSeparator: { $0 == " " || $0 == "*" })
      return parts.count >= 2 && parts.last.map(String.init) == zip.name ? parts.first.map { $0.lowercased() } : nil
    }.first
    guard let expected else { throw InstallFailure("SHA256SUMS.txt doesn’t list \(zip.name)") }

    let work = FileManager.default.temporaryDirectory.appendingPathComponent("install-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: work) }
    let file = work.appendingPathComponent(zip.name)
    try await download(zip.browser_download_url, to: file, size: zip.size, label: "Downloading \(appName)")

    show("Checking \(appName)")
    guard try sha256(of: file) == expected else { throw InstallFailure("\(appName)’s download doesn’t match its checksum, so it wasn’t installed") }
    let unpacked = work.appendingPathComponent("unpacked")
    if try run("/usr/bin/ditto", ["-x", "-k", file.path, unpacked.path]).status != 0 { throw InstallFailure("\(appName)’s download couldn’t be unpacked") }
    let bundle = unpacked.appendingPathComponent("\(appName).app")
    guard FileManager.default.fileExists(atPath: bundle.path) else { throw InstallFailure("The download has no \(appName).app") }
    let theirs = try teamOf(bundle)
    guard theirs == team else { throw InstallFailure("\(appName) is signed by \(theirs), not \(team), so it wasn’t installed") }

    // Its old copies go now the new one's ready, wherever they are.
    for copy in oldCopies where copy.app == appId && copy.choice == .replace { try await takeAway(copy) }
    let dir = into ?? installDir
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let target = dir.appendingPathComponent("\(appName).app")
    if try await quitIfOpen(target, name: appName, id: appId), appId != app { reopen.append(target) }
    show("Installing \(appName)")
    if FileManager.default.fileExists(atPath: target.path) { try FileManager.default.trashItem(at: target, resultingItemURL: nil) }
    try FileManager.default.moveItem(at: bundle, to: target)
    return target
  }

  func sha256(of file: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: file)
    defer { try? handle.close() }
    var hash = SHA256()
    while let chunk = try handle.read(upToCount: 1 << 20), !chunk.isEmpty { hash.update(data: chunk) }
    return hash.finalize().map { String(format: "%02x", $0) }.joined()
  }

  func download(_ url: URL, to file: URL, size: Int, label: String) async throws {
    show(label, 0)
    let watcher = DownloadProgress(to: file) { [weak self] received, total in
      let whole = total > 0 ? total : Int64(size)
      Task { @MainActor in self?.show(label, whole > 0 ? Double(received) / Double(whole) : nil) }
    }
    // A session of its own, whose delegate hears the bytes arrive (the async download call doesn't
    // pass progress on).
    let session = URLSession(configuration: .default, delegate: watcher, delegateQueue: nil)
    defer { session.finishTasksAndInvalidate() }
    try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
      watcher.done = { done.resume(with: $0) }
      session.downloadTask(with: url).resume()
    }
  }
}

// A download: its progress as the bytes arrive (a whole percent at a time), the file put at `file`
// once it's in, and `done` once it's over.
final class DownloadProgress: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
  let file: URL
  let changed: (Int64, Int64) -> Void
  var done: (Result<Void, Error>) -> Void = { _ in }
  var shown = -1
  var failure: Error?
  init(to file: URL, _ changed: @escaping (Int64, Int64) -> Void) {
    self.file = file
    self.changed = changed
  }
  func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData written: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
    let percent = totalBytesExpectedToWrite > 0 ? Int(totalBytesWritten * 100 / totalBytesExpectedToWrite) : -1
    if percent == shown { return }
    shown = percent
    changed(totalBytesWritten, totalBytesExpectedToWrite)
  }
  // (macOS removes `location` once this returns, so the file is moved now.)
  func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
    guard (downloadTask.response as? HTTPURLResponse)?.statusCode == 200 else {
      failure = InstallFailure("The download failed")
      return
    }
    do { try FileManager.default.moveItem(at: location, to: file) } catch { failure = error }
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    if let error = error ?? failure { done(.failure(error)) } else { done(.success(())) }
  }
}

// A wizard, as a Mac installer is (the user's choice): its steps listed down the left, the current
// one marked; each step's page on the right; Go Back and Continue along the bottom.
enum Step: Int, CaseIterable {
  case introduction, older, destination, installation, summary
  var title: String { ["Introduction", "Older Versions", "Destination", "Installation", "Summary"][rawValue] }
}

struct InstallerView: View {
  @ObservedObject var installation: Installation
  @State private var step = Step.introduction

  var body: some View {
    VStack(spacing: 0) {
      HStack(alignment: .top, spacing: 0) {
        // The steps.
        VStack(alignment: .leading, spacing: 10) {
          ForEach(steps, id: \.self) { one in
            HStack(spacing: 8) {
              Circle()
                .fill(one == step ? Color.accentColor : one.rawValue < step.rawValue ? Color.secondary : Color.secondary.opacity(0.3))
                .frame(width: 8, height: 8)
              Text(one.title)
                .fontWeight(one == step ? .semibold : .regular)
                .foregroundStyle(one.rawValue <= step.rawValue ? .primary : .secondary)
            }
          }
          Spacer()
        }
        .padding(20)
        .frame(width: 170, alignment: .leading)
        .frame(maxHeight: .infinity)
        .background(.quaternary.opacity(0.5))
        Divider()
        // The step's page, with no scrolling (the user's choice): each is short enough to fit.
        VStack(alignment: .leading, spacing: 14) {
          page
          Spacer(minLength: 0)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }
      Divider()
      buttons.padding(.horizontal, 20).padding(.vertical, 14)
    }
    .frame(width: 640, height: 460)
  }

  // The steps there are: Older Versions only when there are old copies.
  var steps: [Step] { Step.allCases.filter { $0 != .older || !installation.oldCopies.isEmpty } }

  func stepped(_ by: Int) -> Step {
    let index = steps.firstIndex(of: step) ?? 0
    return steps[max(0, min(steps.count - 1, index + by))]
  }

  @ViewBuilder var page: some View {
    switch step {
    case .older:
      Text("Older versions").font(.title2).fontWeight(.semibold)
      Text("These can’t update themselves any more, so each is replaced with the new version or removed. Your documents and settings are kept.")
        .foregroundStyle(.secondary)
        .fixedSize(horizontal: false, vertical: true)
      VStack(alignment: .leading, spacing: 8) {
        ForEach(installation.oldCopies) { copy in older(copy) }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .introduction:
      Text("Welcome to \(installation.name)").font(.title2).fontWeight(.semibold)
      Text("\(installation.name) opens in openp41ge, which holds the windows and the AI chat for all your apps.")
        .fixedSize(horizontal: false, vertical: true)
      Text("Applications already installed").fontWeight(.medium).padding(.top, 4)
      if installation.installed.isEmpty {
        Text("None of the apps are on this Mac yet.").foregroundStyle(.secondary)
      } else {
        VStack(alignment: .leading, spacing: 6) {
          ForEach(installation.installed) { copy in
            // An old one's mark at the right, a dotted line leading to it (the user's choice).
            HStack(alignment: .firstTextBaseline, spacing: 8) {
              Label("\(copy.name) \(copy.version)", systemImage: "app.badge").labelStyle(.titleAndIcon).fixedSize()
              if copy.old {
                Dots().frame(height: 1).alignmentGuide(.firstTextBaseline) { _ in 0.5 } // (its line on the baseline)
                Text("Older version").font(.caption).foregroundStyle(.orange).fixedSize()
              } else if let latest = installation.latest, isOlder(copy.version, than: latest) {
                Dots().frame(height: 1).alignmentGuide(.firstTextBaseline) { _ in 0.5 }
                Text("Updates to \(latest)").font(.caption).foregroundStyle(.blue).fixedSize()
              }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
          }
        }
      }
    case .destination:
      Text("Where to install").font(.title2).fontWeight(.semibold)
      Picker("", selection: $installation.forEveryone) {
        Text("For everyone on this Mac (Applications)").tag(true)
        Text("Just for me (Applications in your home folder)").tag(false)
      }
      .pickerStyle(.radioGroup)
      .labelsHidden()
      .disabled(!installation.canInstallForEveryone)
      if !installation.canInstallForEveryone {
        Text("You can’t add apps to Applications for everyone on this Mac, so they go in your own.").foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
      }
    case .installation:
      Text(installation.finished ? "Installed" : installation.running ? "Installing…" : "Ready to install").font(.title2).fontWeight(.semibold)
      VStack(alignment: .leading, spacing: 14) {
        ForEach(installation.items) { item in row(item) }
      }
      if let problem = installation.problem {
        Text("Couldn’t install: \(problem)").foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
      }
    case .summary:
      Text("\(installation.name) is installed").font(.title2).fontWeight(.semibold)
      Text("Open it to start. It opens in openp41ge, with your AI chat beside it.")
        .fixedSize(horizontal: false, vertical: true)
      let others = installation.items.filter { $0.id != installation.app && $0.state == .installed }.map(\.name)
      if !others.isEmpty {
        Text("Also installed or brought up to date: \(others.joined(separator: ", ")).").foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
      }
      if !installation.removed.isEmpty {
        Text("Moved to the Bin: the old \(installation.removed.joined(separator: ", ")).").foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
      }
    }
  }

  // An old copy's row: its name and version, and what's to be done with it.
  func older(_ copy: OldCopy) -> some View {
    // (One line each, so seven fit with no scrolling.)
    HStack(alignment: .firstTextBaseline, spacing: 8) {
      Text("\(copy.name) \(copy.version)").fontWeight(.medium).fixedSize()
      if copy.running { Text("Open: it’s quit first").font(.caption).foregroundStyle(.secondary) }
      Spacer(minLength: 8)
      // (The app being installed and openp41ge: Replace, in the same menu, which can't be changed.)
      Picker("", selection: Binding(get: { copy.choice }, set: { installation.choose($0, for: copy) })) {
        Text("Replace").tag(OldCopy.Choice.replace)
        Text("Remove").tag(OldCopy.Choice.remove)
      }
      .labelsHidden()
      .fixedSize()
      .disabled(copy.fixed || installation.running || installation.finished)
    }
  }

  func row(_ item: Item) -> some View {
    VStack(alignment: .leading, spacing: 5) {
      HStack {
        Text(item.name).fontWeight(.medium)
        Spacer()
        switch item.state {
        case .installed: Label("Installed", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
        case .failed: Label("Not installed", systemImage: "xmark.circle.fill").foregroundStyle(.red)
        case .skipped(let why): Text(why).foregroundStyle(.secondary)
        case .waiting: Text("Waiting").foregroundStyle(.secondary)
        case .working(let what): Text(what).foregroundStyle(.secondary)
        }
      }
      if case .working = item.state {
        if let part = item.fraction { ProgressView(value: part) } else { ProgressView().progressViewStyle(.linear) }
      }
    }
  }

  @ViewBuilder var buttons: some View {
    HStack {
      if step == .summary {
        Spacer()
        Button("Close") { NSApp.terminate(nil) }.keyboardShortcut(.cancelAction)
        Button("Open \(installation.name)") {
          Task {
            await installation.openApp()
            NSApp.terminate(nil)
          }
        }.keyboardShortcut(.defaultAction)
      } else {
        Button("Cancel") { NSApp.terminate(nil) }.keyboardShortcut(.cancelAction).disabled(installation.running)
        Spacer()
        Button("Go Back") { step = stepped(-1) }
          .disabled(step == .introduction || installation.running || installation.finished)
        Button(continueLabel) { advance() }
          .keyboardShortcut(.defaultAction)
          .disabled(installation.running)
      }
    }
  }

  var continueLabel: String {
    switch step {
    case .destination: return "Install"
    case .installation: return installation.finished ? "Continue" : installation.problem == nil ? "Install" : "Try Again"
    default: return "Continue"
    }
  }

  func advance() {
    switch step {
    case .introduction, .older: step = stepped(1)
    case .destination:
      step = .installation
      Task { await installation.install() }
    case .installation:
      if installation.finished { step = .summary } else { Task { await installation.install() } }
    case .summary: break
    }
  }
}

// A dotted line across the room it's given, in the text's colour, faint (white in dark mode).
struct Dots: View {
  var body: some View {
    GeometryReader { box in
      Path { line in
        line.move(to: CGPoint(x: 0, y: 0.5))
        line.addLine(to: CGPoint(x: box.size.width, y: 0.5))
      }
      .stroke(Color.primary.opacity(0.45), style: StrokeStyle(lineWidth: 1, lineCap: .round, dash: [1, 4]))
    }
  }
}

struct InstallerApp: App {
  @StateObject private var installation = Installation()
  var body: some Scene {
    Window("Install \(installation.name)", id: "install") { InstallerView(installation: installation) }
      .windowResizability(.contentSize)
  }
}

@main
enum Main {
  static func main() async {
    if CommandLine.arguments.contains("--headless") {
      let installation = await MainActor.run { () -> Installation in
        let made = Installation()
        made.say = { print($0) }
        return made
      }
      await installation.install()
      let failed = await MainActor.run { installation.problem != nil }
      if !failed { await installation.openApp() }
      exit(failed ? 1 : 0)
    }
    InstallerApp.main()
  }
}
