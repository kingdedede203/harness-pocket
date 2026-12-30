import SwiftUI
import WebKit
import Security
import PDFKit
import UniformTypeIdentifiers

@main struct LearnHarnessApp: App {
    var body: some Scene {
        WindowGroup {
            LocalTutor()
                .ignoresSafeArea(.all, edges: .all)
                .statusBarHidden(true)
                .persistentSystemOverlays(.hidden)
        }
    }
}

private struct Failure: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

// Keep the provider URL and key in a single, device-only Keychain record.
// The page cannot request a key back or attach it to an arbitrary URL.
private enum Provider {
    static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "LearnHarness.direct",
        kSecAttrAccount as String: "provider"
    ]
    static func read() -> [String:String] {
        var q = query
        q[kSecReturnData as String] = true
        var record: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &record) == errSecSuccess,
              let data = record as? Data else { return [:] }
        return (try? JSONDecoder().decode([String:String].self, from: data)) ?? [:]
    }
    static func save(_ b: [String:String]) throws {
        guard let base = b["base"], let url = URL(string: base), url.scheme == "https",
              url.host != nil, url.user == nil, url.password == nil, url.fragment == nil, url.query == nil,
              let provider = b["provider"] else { throw Failure("Use an HTTPS API endpoint.") }
        let old = read()
        var key = b["key"] ?? ""
        if key.isEmpty && old["base"] == base && old["provider"] == provider { key = old["key"] ?? "" }
        if provider != "custom" && key.isEmpty { throw Failure("Enter your API key.") }
        let value = try JSONEncoder().encode(["base":base,"key":key,"provider":provider])
        let fields: [String:Any] = [kSecValueData as String:value,
                                    kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        var status = SecItemUpdate(query as CFDictionary, fields as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(query.merging(fields) { _,new in new } as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw Failure("Could not save this key on the device.") }
    }
    static func request(_ b: [String:String]) async throws -> String {
        let cfg = read()
        let anthropic = cfg["provider"] == "anthropic"
        guard let base = cfg["base"], let key = cfg["key"], let body = b["body"],
              let target = b["url"], target == base + (anthropic ? "/messages" : "/chat/completions"),
              let url = URL(string:target), url.scheme == "https" else { throw Failure("Save your provider and API key first.") }
        var request = URLRequest(url:url, timeoutInterval:180)
        request.httpMethod = "POST"
        request.httpBody = Data(body.utf8)
        request.setValue("application/json",forHTTPHeaderField:"Content-Type")
        if anthropic {
            request.setValue(key,forHTTPHeaderField:"x-api-key")
            request.setValue("2023-06-01",forHTTPHeaderField:"anthropic-version")
        } else if !key.isEmpty { request.setValue("Bearer "+key,forHTTPHeaderField:"Authorization") }
        let session = URLSession(configuration:.ephemeral,delegate:NoRedirect(),delegateQueue:nil)
        defer { session.finishTasksAndInvalidate() }
        let (data,response) = try await session.data(for:request)
        guard let http = response as? HTTPURLResponse else { throw Failure("Invalid provider response.") }
        guard (200...299).contains(http.statusCode) else {
            throw Failure("Provider returned HTTP \(http.statusCode). Verify your model, key, and tool support.")
        }
        return String(decoding:data,as:UTF8.self)
    }
}
final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private enum Records {
    static let defaultsKey = "private-sync-folder"
    static let pattern = #"^(?:lhv-[a-f0-9]{32}-)?(lh1-[a-f0-9]{32}-chat_[A-Za-z0-9_-]{1,120}|lhg1-[a-f0-9]{32})\.json$"#
    static func access(_ b:[String:String]) throws -> String {
        let fm = FileManager.default
        let operation = b["action"] ?? ""
        if operation == "pdf" {
            guard let base64=b["value"],let data=Data(base64Encoded:base64),
                  let document=PDFDocument(data:data), !document.isLocked else {
                throw Failure("Choose an unlocked PDF.")
            }
            var text = ""
            for index in 0..<document.pageCount {
                if let page=document.page(at:index)?.string {
                    text.append(page + "\n")
                    if text.utf8.count > 480000 { throw Failure("Choose a shorter PDF excerpt.") }
                }
            }
            return text
        }
        if operation == "write" || operation == "read" {
            guard let key=b["key"],key.range(of:#"^(device|settings|provider|plugins|pluginprefs|note_chat_[A-Za-z0-9_-]{1,120}|knowledge|graphsync|ids|graphpositions|graphrender-settings|chat_[A-Za-z0-9_-]{1,120})$"#,options:.regularExpression) != nil else { throw Failure("Invalid storage key.") }
            let dir = URL.applicationSupportDirectory.appending(path:"Independent",directoryHint:.isDirectory)
            try fm.createDirectory(at:dir,withIntermediateDirectories:true)
            let file=dir.appending(path:key+".json")
            if operation == "read" {
                return fm.fileExists(atPath:file.path) ? try String(contentsOf:file,encoding:.utf8) : ""
            }
            try Data((b["value"] ?? "").utf8).write(to:file,options:[.atomic,.completeFileProtection])
            return ""
        }
        guard let data=UserDefaults.standard.data(forKey:defaultsKey) else { throw Failure("Select a private sync folder.") }
        var stale=false
        let dir=try URL(resolvingBookmarkData:data,options:[],relativeTo:nil,bookmarkDataIsStale:&stale)
        guard dir.startAccessingSecurityScopedResource() else { throw Failure("Reselect your sync folder in Files.") }
        defer { dir.stopAccessingSecurityScopedResource() }
        if stale { UserDefaults.standard.set(try dir.bookmarkData(options:.minimalBookmark),forKey:defaultsKey) }
        let coordinator=NSFileCoordinator()
        var problem:NSError?
        var result:Result<String,Error> = .failure(Failure("Unable to coordinate with Files."))
        if operation == "list" {
            coordinator.coordinate(readingItemAt:dir,options:[],error:&problem){ url in
                result=Result {
                    let names=try fm.contentsOfDirectory(at:url,includingPropertiesForKeys:nil)
                        .map(\.lastPathComponent).filter { $0.range(of:pattern,options:.regularExpression) != nil }
                    return String(decoding:try JSONEncoder().encode(names),as:UTF8.self)
                }
            }
        } else {
            guard let name=b["name"],name.range(of:pattern,options:.regularExpression) != nil else { throw Failure("Invalid filename.") }
            let file=dir.appending(path:name,directoryHint:.notDirectory)
            if operation == "publish" {
                coordinator.coordinate(writingItemAt:file,options:.forReplacing,error:&problem){ url in
                    result=Result {
                        try Data((b["value"] ?? "").utf8).write(to:url,options:.atomic)
                        return ""
                    }
                }
            } else if operation == "download" {
                coordinator.coordinate(readingItemAt:file,options:[],error:&problem){ url in
                    result=Result {
                        var url=url
                        url.removeAllCachedResourceValues()
                        let values=try url.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey])
                        guard values.isRegularFile == true, values.isSymbolicLink != true else { throw Failure("Unsupported sync file.") }
                        return try String(contentsOf:url,encoding:.utf8)
                    }
                }
            }
        }
        if let problem { throw problem }
        return try result.get()
    }
}

// Keep the shared directory presented while the app is active. Polling a
// non-presented folder can repeatedly return a file provider's old listing.
private final class FolderObserver:NSObject,NSFilePresenter {
    let presentedItemURL:URL?
    let presentedItemOperationQueue=OperationQueue.main
    let changed:()->Void
    init(url:URL,changed:@escaping ()->Void){
        presentedItemURL=url
        self.changed=changed
    }
    func presentedItemDidChange(){changed()}
    func presentedSubitemDidAppear(at url:URL){changed()}
    func presentedSubitemDidChange(at url:URL){changed()}
    func presentedSubitem(at oldURL:URL,didMoveTo newURL:URL){changed()}
}

struct LocalTutor: UIViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }
    func makeUIView(context: Context) -> UIView {
        let config=WKWebViewConfiguration()
        #if SWIFT_PACKAGE
        let resources=Bundle.module
        #else
        let resources=Bundle.main
        #endif
        context.coordinator.accounts.install(config.userContentController,bundle:resources)
        config.userContentController.addScriptMessageHandler(context.coordinator,contentWorld:.page,name:"mobile")
        let view=WKWebView(frame:.zero,configuration:config)
        view.uiDelegate=context.coordinator
        view.navigationDelegate=context.coordinator
        context.coordinator.view=view
        context.coordinator.observeFolder()
        context.coordinator.accounts.view=view
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.scrollView.automaticallyAdjustsScrollIndicatorInsets = false
        view.scrollView.showsHorizontalScrollIndicator = false
        view.scrollView.showsVerticalScrollIndicator = false
        // Inner web panels scroll independently. Prevent the root scroll view
        // from panning the entire shell to reveal the focused composer.
        view.scrollView.isScrollEnabled = false
        view.scrollView.bounces = false
        view.scrollView.bouncesZoom = false
        view.scrollView.pinchGestureRecognizer?.isEnabled = false
        if let index=resources.url(forResource:"index",withExtension:"html",subdirectory:"Offline") {
            context.coordinator.index=index
            view.loadFileURL(index,allowingReadAccessTo:index.deletingLastPathComponent())
        } else {
            view.loadHTMLString("<h2>Harness Pocket could not find its offline files. Install a complete build.</h2>",baseURL:nil)
        }
        let container=UIView()
        // Only UIKit adjusts the height for a docked keyboard. The entire
        // web layout then receives one new viewport with the same origin.
        let guide=container.keyboardLayoutGuide
        guide.usesBottomSafeArea = false
        guide.followsUndockedKeyboard = false
        view.translatesAutoresizingMaskIntoConstraints=false
        container.addSubview(view)
        NSLayoutConstraint.activate([
            view.topAnchor.constraint(equalTo:container.topAnchor),
            view.leadingAnchor.constraint(equalTo:container.leadingAnchor),
            view.trailingAnchor.constraint(equalTo:container.trailingAnchor),
            view.bottomAnchor.constraint(equalTo:guide.topAnchor)
        ])
        return container
    }
    func updateUIView(_ container: UIView,context:Context) {}
    static func dismantleUIView(_ container: UIView,coordinator:Bridge) {
        coordinator.stopFolder()
        NotificationCenter.default.removeObserver(coordinator)
        guard let view=coordinator.view else {return}
        view.configuration.userContentController.removeScriptMessageHandler(forName:"credentials",contentWorld:coordinator.accounts.world)
        view.configuration.userContentController.removeScriptMessageHandler(forName:"mobile",contentWorld:.page)
    }
    @MainActor final class Bridge:NSObject,WKScriptMessageHandlerWithReply,WKUIDelegate,WKNavigationDelegate,UIDocumentPickerDelegate {
        let accounts=SubscriptionBridge()
        weak var view:WKWebView?
        var index:URL?
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            accounts.webProcessEnded()
            guard let index else {return}
            webView.loadFileURL(index,allowingReadAccessTo:index.deletingLastPathComponent())
        }
        private var folderObserver:FolderObserver?
        private var scheduledCheck:Task<Void,Never>?
        func observeFolder(){
            let center=NotificationCenter.default
            center.addObserver(self,selector:#selector(startFolder),name:UIApplication.didBecomeActiveNotification,object:nil)
            center.addObserver(self,selector:#selector(stopFolder),name:UIApplication.didEnterBackgroundNotification,object:nil)
            startFolder()
        }
        @objc func stopFolder(){
            scheduledCheck?.cancel()
            guard let observer=folderObserver else {return}
            NSFileCoordinator.removeFilePresenter(observer)
            observer.presentedItemURL?.stopAccessingSecurityScopedResource()
            folderObserver=nil
        }
        @objc func startFolder(){
            guard folderObserver == nil, UIApplication.shared.applicationState == .active,
                  let data=UserDefaults.standard.data(forKey:Records.defaultsKey) else {return}
            var stale=false
            guard let url=try? URL(resolvingBookmarkData:data,options:[],relativeTo:nil,bookmarkDataIsStale:&stale),
                  url.startAccessingSecurityScopedResource() else {return}
            let observer=FolderObserver(url:url){ [weak self] in
                self?.scheduleCheck()
            }
            folderObserver=observer
            NSFileCoordinator.addFilePresenter(observer)
            scheduleCheck()
        }
        private func scheduleCheck(){
            scheduledCheck?.cancel()
            scheduledCheck=Task { [weak self] in
                try? await Task.sleep(for:.milliseconds(450))
                guard !Task.isCancelled, let self, self.folderObserver != nil else {return}
                self.view?.evaluateJavaScript("window.dispatchEvent(new Event('lh:folder-change'))",completionHandler:nil)
            }
        }
        var temporaryExport: URL?
        var selection:((Any?,String?)->Void)?
        func webView(_ webView: WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void) {
            if let url=action.request.url,url.isFileURL,action.targetFrame?.isMainFrame==true,
               url.standardizedFileURL.path == index?.standardizedFileURL.path { decisionHandler(.allow);return }
            if index == nil,action.request.url?.absoluteString=="about:blank" {decisionHandler(.allow);return}
            if action.navigationType == .linkActivated,let url=action.request.url,url.scheme=="https" { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
        }
        func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage text:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void) {
            guard let vc=webView.window?.rootViewController,vc.presentedViewController==nil else {completionHandler(false);return}
            let dialog=UIAlertController(title:"Harness Pocket",message:text,preferredStyle:.alert)
            dialog.addAction(UIAlertAction(title:"Cancel",style:.cancel){_ in completionHandler(false)})
            dialog.addAction(UIAlertAction(title:"Continue",style:.default){_ in completionHandler(true)})
            vc.present(dialog,animated:true)
        }
        private func finishExport() -> Bool {
            guard let url=temporaryExport else {return false}
            try? FileManager.default.removeItem(at:url)
            temporaryExport=nil
            selection?("",nil)
            selection=nil
            return true
        }
        func documentPickerWasCancelled(_ controller:UIDocumentPickerViewController){
            if finishExport() {return}
            selection?(nil,"No folder selected.");selection=nil
        }
        func documentPicker(_ controller:UIDocumentPickerViewController,didPickDocumentsAt urls:[URL]){
            if finishExport() {return}
            defer { selection=nil }
            guard let url=urls.first,url.startAccessingSecurityScopedResource() else {selection?(nil,"Folder permission unavailable.");return}
            defer { url.stopAccessingSecurityScopedResource() }
            do {
                let data=try url.bookmarkData(options:.minimalBookmark)
                UserDefaults.standard.set(data,forKey:Records.defaultsKey)
                stopFolder();startFolder()
                selection?(true,nil)
            } catch {selection?(nil,error.localizedDescription)}
        }
        func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping(Any?,String?)->Void) {
            guard message.frameInfo.isMainFrame,view?.url?.isFileURL==true,
                  let b=message.body as? [String:String],let action=b["action"] else {replyHandler(nil,"Invalid request.");return}
            let prefs=UserDefaults.standard
            switch action {
            case "subscription":accounts.run(b,reply:replyHandler)
            case "forget":
                let status=SecItemDelete(Provider.query as CFDictionary)
                if status == errSecSuccess || status == errSecItemNotFound { replyHandler("",nil) }
                else { replyHandler(nil,"Could not remove the saved key.") }
            case "connected":replyHandler(prefs.data(forKey:Records.defaultsKey) != nil,nil)
            case "disconnect":stopFolder();prefs.removeObject(forKey:Records.defaultsKey);replyHandler("",nil)
            case "export":
                guard selection == nil,let vc=view?.window?.rootViewController,vc.presentedViewController==nil,
                      let value=b["value"] else {replyHandler(nil,"Files unavailable.");return}
                let file=FileManager.default.temporaryDirectory.appending(path:"Harness Pocket.md")
                do {
                    try Data(value.utf8).write(to:file,options:[.atomic,.completeFileProtection])
                    temporaryExport=file
                    selection=replyHandler
                    let picker=UIDocumentPickerViewController(forExporting:[file],asCopy:true)
                    picker.delegate=self
                    vc.present(picker,animated:true)
                } catch {replyHandler(nil,error.localizedDescription)}
            case "choose":
                guard selection == nil,let vc=view?.window?.rootViewController,vc.presentedViewController==nil else {replyHandler(nil,"Folder picker unavailable.");return}
                selection=replyHandler
                let picker=UIDocumentPickerViewController(forOpeningContentTypes:[.folder],asCopy:false)
                picker.delegate=self
                vc.present(picker,animated:true)
            default:
                Task {
                    do {
                        if action=="configure" {try Provider.save(b);replyHandler("",nil)}
                        else if action=="complete" {replyHandler(try await Provider.request(b),nil)}
                        else {
                            let value=try await Task.detached {try Records.access(b)}.value
                            replyHandler(value,nil)
                        }
                    } catch {replyHandler(nil,error.localizedDescription)}
                }
            }
        }
    }
}
