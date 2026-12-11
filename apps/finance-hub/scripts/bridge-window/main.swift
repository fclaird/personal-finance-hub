import Cocoa
import Security
import WebKit

/// One fullscreen Financial Bridge window.
/// Dock click while it is open quits this process and opens a fresh one.
/// target=_blank never creates a second window. This process does not signal
/// Chrome, node, or launchd. Link rules match scripts/bridgeWindow.mjs.

private let windowBundleId = "com.chris.financialbridge.window"
private let defaultOrigin = "https://127.0.0.1:3000"

private func canvasColor() -> NSColor {
  NSColor(srgbRed: 10.0 / 255.0, green: 10.0 / 255.0, blue: 10.0 / 255.0, alpha: 1)
}

private func isLoopback(_ host: String?) -> Bool {
  let name = (host ?? "").lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
  return name == "127.0.0.1" || name == "localhost" || name == "::1"
}

private func sameLoopbackPort(_ url: URL, _ origin: URL) -> Bool {
  guard isLoopback(url.host), isLoopback(origin.host) else { return false }
  return url.port == origin.port
}

/// New-window / target=_blank action. "load" stays in this window, "external"
/// goes to the default browser, "ignore" does nothing.
private func newWindowAction(_ url: URL, origin: URL) -> String {
  let protocolName = url.scheme?.lowercased() ?? ""
  if protocolName == "javascript" || protocolName == "about" { return "ignore" }
  if protocolName == "blob" || protocolName == "data" { return "load" }
  if protocolName != "http" && protocolName != "https" { return "external" }
  if url.scheme == origin.scheme && url.host?.lowercased() == origin.host?.lowercased() && url.port == origin.port {
    return "load"
  }
  if sameLoopbackPort(url, origin) { return "load" }
  return "external"
}

private final class BridgeDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
  private var window: NSWindow?
  private var webView: WKWebView?
  private var acceptsReopen = false
  private var relaunching = false
  private var swapping = false
  private var showingOffline = false
  private var recentExternal: [String: Date] = [:]
  private let origin: URL

  override init() {
    let raw = Bundle.main.object(forInfoDictionaryKey: "BridgeOrigin") as? String ?? defaultOrigin
    origin = URL(string: raw) ?? URL(string: defaultOrigin)!
    super.init()
  }

  private var startURL: URL {
    let base = origin.absoluteString
    if base.hasSuffix("/") { return origin }
    return URL(string: base + "/") ?? origin
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    if yieldToNewerInstance() { return }
    terminateOlderInstances()
    installKeyMonitor()
    openFreshWindow()
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [weak self] in
      self?.acceptsReopen = true
    }
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
    if acceptsReopen { relaunchFresh() }
    return false
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    !swapping && !relaunching
  }

  private func yieldToNewerInstance() -> Bool {
    let mine = ProcessInfo.processInfo.processIdentifier
    let newer = NSRunningApplication.runningApplications(withBundleIdentifier: windowBundleId)
      .contains { $0.processIdentifier != mine && $0.processIdentifier > mine }
    if newer {
      relaunching = true
      NSApp.terminate(nil)
      return true
    }
    return false
  }

  private func terminateOlderInstances() {
    let mine = ProcessInfo.processInfo.processIdentifier
    let older = NSRunningApplication.runningApplications(withBundleIdentifier: windowBundleId)
      .filter { $0.processIdentifier != mine && $0.processIdentifier < mine }
    guard !older.isEmpty else { return }
    for app in older { app.terminate() }
    let deadline = Date().addingTimeInterval(2)
    while Date() < deadline && older.contains(where: { !$0.isTerminated }) {
      RunLoop.current.run(until: Date().addingTimeInterval(0.05))
    }
    for app in older where !app.isTerminated { app.forceTerminate() }
  }

  /// Quit only this window process, then open one new instance of this bundle.
  private func relaunchFresh() {
    if relaunching { return }
    relaunching = true
    let bundlePath = Bundle.main.bundlePath
    let pid = String(ProcessInfo.processInfo.processIdentifier)
    // Direct argv so the bundle path is not parsed by a shell. nohup ignores
    // SIGHUP, and this process exits without waiting, so the helper survives.
    let script = #"while kill -0 "$1" 2>/dev/null; do sleep 0.05; done; exec /usr/bin/open -n -- "$2""#
    let task = Process()
    task.executableURL = URL(fileURLWithPath: "/usr/bin/nohup")
    task.arguments = ["/bin/zsh", "-c", script, "_", pid, bundlePath]
    task.standardInput = FileHandle.nullDevice
    task.standardOutput = FileHandle.nullDevice
    task.standardError = FileHandle.nullDevice
    do {
      try task.run()
    } catch {
      relaunching = false
      openFreshWindow()
      return
    }
    Thread.sleep(forTimeInterval: 0.25)
    NSApp.terminate(nil)
  }

  private func openFreshWindow() {
    showingOffline = false
    webView?.stopLoading()
    let previous = window
    let config = WKWebViewConfiguration()
    config.preferences.javaScriptCanOpenWindowsAutomatically = true
    let web = WKWebView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    web.uiDelegate = self
    let canvas = canvasColor()
    web.underPageBackgroundColor = canvas
    web.allowsBackForwardNavigationGestures = true

    let screen = NSScreen.main ?? NSScreen.screens.first
    let frame = screen?.frame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    let win = NSWindow(
      contentRect: frame,
      styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
      backing: .buffered,
      defer: false
    )
    win.title = "Financial Bridge"
    win.appearance = NSAppearance(named: .darkAqua)
    win.backgroundColor = canvas
    win.titlebarAppearsTransparent = true
    win.titleVisibility = .hidden
    win.tabbingMode = .disallowed
    win.collectionBehavior = [.fullScreenPrimary]
    win.isReleasedWhenClosed = false
    win.contentView = web
    win.delegate = self
    win.setFrame(frame, display: true)
    swapping = true
    window = win
    webView = web
    win.makeKeyAndOrderFront(nil)
    previous?.close()
    swapping = false
    _ = NSApp.activate()
    web.load(URLRequest(url: startURL))
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak win] in
      guard let win, !win.styleMask.contains(.fullScreen) else { return }
      win.toggleFullScreen(nil)
    }
  }

  private func installKeyMonitor() {
    NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
      let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
      let key = event.charactersIgnoringModifiers?.lowercased()
      if flags.contains(.command) && (key == "t" || key == "n") { return nil }
      return event
    }
  }

  private func openExternal(_ url: URL) {
    let key = url.absoluteString
    if let at = recentExternal[key], Date().timeIntervalSince(at) < 1 { return }
    recentExternal[key] = Date()
    NSWorkspace.shared.open(url)
  }

  private func routeNewWindow(_ url: URL, in webView: WKWebView) {
    guard let originURL = URL(string: origin.absoluteString) else { return }
    switch newWindowAction(url, origin: originURL) {
    case "load":
      webView.load(URLRequest(url: url))
    case "external":
      openExternal(url)
    default:
      break
    }
  }

  func webView(
    _ webView: WKWebView,
    createWebViewWith configuration: WKWebViewConfiguration,
    for navigationAction: WKNavigationAction,
    windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let url = navigationAction.request.url { routeNewWindow(url, in: webView) }
    return nil
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let url = navigationAction.request.url else {
      decisionHandler(.allow)
      return
    }
    let newWindow = navigationAction.targetFrame == nil
      || (navigationAction.navigationType == .linkActivated && navigationAction.modifierFlags.contains(.command))
    if newWindow {
      routeNewWindow(url, in: webView)
      decisionHandler(.cancel)
      return
    }
    let scheme = url.scheme?.lowercased() ?? ""
    if scheme == "javascript" || scheme == "about" {
      decisionHandler(scheme == "about" ? .allow : .cancel)
      return
    }
    if scheme != "http" && scheme != "https" && scheme != "blob" && scheme != "data" {
      openExternal(url)
      decisionHandler(.cancel)
      return
    }
    decisionHandler(.allow)
  }

  func webView(
    _ webView: WKWebView,
    didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    let space = challenge.protectionSpace
    if space.authenticationMethod == NSURLAuthenticationMethodServerTrust,
       let trust = space.serverTrust,
       isLoopback(space.host) {
      completionHandler(.useCredential, URLCredential(trust: trust))
      return
    }
    completionHandler(.performDefaultHandling, nil)
  }

  func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    let scheme = webView.url?.scheme?.lowercased()
    if scheme == "http" || scheme == "https" { showingOffline = false }
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    showOffline(webView, error)
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    showOffline(webView, error)
  }

  private func showOffline(_ webView: WKWebView, _ error: Error) {
    let ns = error as NSError
    if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
    if showingOffline { return }
    showingOffline = true
    let originText = origin.absoluteString
      .replacingOccurrences(of: "&", with: "&amp;")
      .replacingOccurrences(of: "<", with: "&lt;")
      .replacingOccurrences(of: ">", with: "&gt;")
    let html = """
    <!doctype html><meta name="color-scheme" content="dark">
    <body style="margin:0;background:#0a0a0a;color:#e4e4e7;font:16px -apple-system,BlinkMacSystemFont,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center">
      <div style="max-width:28rem;padding:24px">
        <p style="margin:0 0 8px;font-size:20px;letter-spacing:-0.01em">Financial Bridge is not answering</p>
        <p style="margin:0;color:#d4d4d8;line-height:1.45">Nothing is responding at \(originText). This window does not start the server.</p>
      </div>
    </body>
    """
    webView.loadHTMLString(html, baseURL: nil)
  }

  func windowWillClose(_ notification: Notification) {
    if (notification.object as? NSWindow) === window {
      window = nil
      webView = nil
    }
  }
}

private func installMenu() {
  let main = NSMenu()

  let appItem = NSMenuItem()
  main.addItem(appItem)
  let appMenu = NSMenu()
  appItem.submenu = appMenu
  appMenu.addItem(withTitle: "Quit Financial Bridge", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

  let editItem = NSMenuItem()
  main.addItem(editItem)
  let edit = NSMenu(title: "Edit")
  editItem.submenu = edit
  edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
  let redo = edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
  redo.keyEquivalentModifierMask = [.command, .shift]
  edit.addItem(.separator())
  edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
  edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
  edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
  edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")

  let windowItem = NSMenuItem()
  main.addItem(windowItem)
  let windowMenu = NSMenu(title: "Window")
  windowItem.submenu = windowMenu
  windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.miniaturize(_:)), keyEquivalent: "m")
  windowMenu.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
  let fullscreen = windowMenu.addItem(
    withTitle: "Enter Full Screen",
    action: #selector(NSWindow.toggleFullScreen(_:)),
    keyEquivalent: "f"
  )
  fullscreen.keyEquivalentModifierMask = [.command, .control]

  NSApp.mainMenu = main
  NSApp.windowsMenu = windowMenu
}

private let bridgeDelegate = BridgeDelegate()

private func start() {
  let app = NSApplication.shared
  app.delegate = bridgeDelegate
  app.setActivationPolicy(.regular)
  app.appearance = NSAppearance(named: .darkAqua)
  NSWindow.allowsAutomaticWindowTabbing = false
  installMenu()
  app.run()
}

start()
