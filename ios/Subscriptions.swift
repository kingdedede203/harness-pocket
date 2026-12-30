import Foundation
import UIKit
import Security
import WebKit
import Network
import SafariServices

private struct SignInError: LocalizedError {
    let reason: String
    init(_ reason: String) { self.reason = reason }
    var errorDescription: String? { reason }
}

private enum AccountStorage {
    static func access(_ fields: [String:String]) throws -> String {
        guard let name = fields["provider"], ["host","chatgpt","github-copilot-subscription","xai-subscription"].contains(name) else {
            throw SignInError("Unknown connection.")
        }
        let query: [String:Any] = [
            kSecClass as String:kSecClassGenericPassword,
            kSecAttrService as String:"LearnHarness.subscriptions",
            kSecAttrAccount as String:name
        ]
        var status: OSStatus
        switch fields["action"] {
        case "get":
            var q = query
            q[kSecReturnData as String] = true
            var out: CFTypeRef?
            status = SecItemCopyMatching(q as CFDictionary,&out)
            if status == errSecItemNotFound { return "" }
            if status == errSecSuccess, let data = out as? Data { return String(decoding:data,as:UTF8.self) }
        case "erase":
            status = SecItemDelete(query as CFDictionary)
            if status == errSecItemNotFound { return "" }
        case "put":
            guard let value = fields["value"] else { throw SignInError("Empty connection.") }
            let update: [String:Any] = [kSecValueData as String:Data(value.utf8),
                kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
            status = SecItemUpdate(query as CFDictionary, update as CFDictionary)
            if status == errSecItemNotFound {
                status = SecItemAdd(query.merging(update){_,new in new} as CFDictionary,nil)
            }
        default: throw SignInError("Unsupported keychain action.")
        }
        guard status == errSecSuccess else { throw SignInError("Unlock the iPad to access your account.") }
        return ""
    }
}

private enum PlanHTTP {
    static func allowed(_ host:String, _ path:String, _ method:String) -> Bool {
        let route = method+" "+path
        switch host {
        case "auth.openai.com": return ["GET /.well-known/jwks.json","POST /api/accounts/oauth/token"].contains(route)
        case "api.openai.com": return ["GET /v1/models","POST /v1/responses"].contains(route)
        case "auth.x.ai": return ["POST /oauth2/device/code","POST /oauth2/token"].contains(route)
        case "api.x.ai": return route == "POST /v1/responses"
        case "github.com": return ["POST /login/device/code","POST /login/oauth/access_token"].contains(route)
        case "api.github.com": return route == "GET /copilot_internal/v2/token"
        default:
            return host.hasPrefix("api.") && host.hasSuffix(".githubcopilot.com") &&
                ["GET /models","POST /responses","POST /chat/completions","POST /v1/messages"].contains(route)
        }
    }
    static func send(_ b:[String:String]) async throws -> String {
        guard let raw=b["url"],let url=URL(string:raw),let host=url.host,url.scheme=="https",
              url.user==nil,url.password==nil,url.port==nil,url.fragment==nil,
              let method=b["method"],allowed(host,url.path,method),
              let fields=b["headers"] else { throw SignInError("Unsupported provider URL.") }
        var request=URLRequest(url:url,timeoutInterval:180)
        request.httpMethod=method
        let headers=try JSONDecoder().decode([String:String].self,from:Data(fields.utf8))
        for (name,value) in headers where !["host","content-length","cookie","connection","accept-encoding","transfer-encoding"].contains(name.lowercased()) {
            request.setValue(value,forHTTPHeaderField:name)
        }
        if method=="POST" { request.httpBody=Data((b["body"] ?? "").utf8) }
        let config=URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies=false
        config.urlCredentialStorage=nil
        let session=URLSession(configuration:config,delegate:NoRedirect(),delegateQueue:nil)
        defer { session.finishTasksAndInvalidate() }
        let (data,response)=try await session.data(for:request)
        guard let http=response as? HTTPURLResponse else {throw SignInError("Invalid provider response.")}
        let safe=["content-type":http.value(forHTTPHeaderField:"Content-Type") ?? "application/json",
                  "retry-after":http.value(forHTTPHeaderField:"Retry-After") ?? ""]
        let result:[String:Any]=["headers":safe,"status":http.statusCode,"body":String(decoding:data,as:UTF8.self)]
        return String(decoding:try JSONSerialization.data(withJSONObject:result),as:UTF8.self)
    }
}

// Only the isolated account script can call this handler. Login takes place in
// the system browser sheet. The page receives model IDs and finished answers.
@MainActor final class SubscriptionBridge: NSObject, WKScriptMessageHandlerWithReply, @preconcurrency SFSafariViewControllerDelegate {
    let world=WKContentWorld.world(name:"LearnHarnessAccounts")
    weak var view:WKWebView?
    private var browser:SFSafariViewController?
    private var prompt:UIAlertController?
    private var listener:NWListener?
    private var pending:((Any?,String?)->Void)?
    private var timeout:Task<Void,Never>?
    private var current:UUID?
    private var callback=""
    private var expected=""
    func install(_ controller:WKUserContentController,bundle:Bundle) {
        guard let file=bundle.url(forResource:"subscriptions",withExtension:"js",subdirectory:"Offline"),
              let script=try? String(contentsOf:file,encoding:.utf8) else { return }
        controller.addScriptMessageHandler(self,contentWorld:world,name:"credentials")
        controller.addUserScript(WKUserScript(source:script,injectionTime:.atDocumentStart,forMainFrameOnly:true,in:world))
    }
    func run(_ data:[String:String], reply:@escaping(Any?,String?)->Void) {
        guard let web=view,web.url?.isFileURL==true else {reply(nil,"Local app required.");return}
        web.callAsyncJavaScript("return await globalThis.learnHarnessAccount(command)",arguments:["command":data],in:nil,in:world){ result in
            switch result {
            case .success(let value): reply(value,nil)
            case .failure: reply(nil,"Account service unavailable. Reopen Harness Pocket.")
            }
        }
    }
    private func close(_ result:String?=nil){
        timeout?.cancel();timeout=nil
        listener?.cancel();listener=nil;current=nil
        browser?.dismiss(animated:true);browser=nil
        prompt?.dismiss(animated:true);prompt=nil
        let done=pending;pending=nil
        done?(result,result==nil ? "Sign-in cancelled or timed out." : nil)
    }
    private func cancel(){
        close()
        run(["op":"cancel"]){_,_ in }
    }
    func webProcessEnded(){ close() }
    func safariViewControllerDidFinish(_ controller:SFSafariViewController){
        if controller === browser { cancel() }
    }
    private func display(_ url:URL){
        guard let vc=view?.window?.rootViewController else {cancel();return}
        let safari=SFSafariViewController(url:url)
        browser=safari;safari.delegate=self
        vc.present(safari,animated:true)
    }
    private func show(_ b:[String:String]) throws {
        guard let raw=b["url"],let url=URL(string:raw),url.scheme=="https",url.port==nil,
              url.user==nil,url.password==nil,let host=url.host,let code=b["code"],
              let vc=view?.window?.rootViewController,vc.presentedViewController==nil else { throw SignInError("Could not open verification.") }
        let github=b["provider"]=="github-copilot-subscription"
        guard github ? host=="github.com" : ["auth.x.ai","accounts.x.ai","x.ai","grok.com","www.grok.com"].contains(host) else {
            throw SignInError("Unexpected verification site.")
        }
        let alert=UIAlertController(title:github ? "Sign in to GitHub Copilot" : "Sign in to Grok",
            message:"Enter this code at \(host) and review the requested permissions.\n\n\(code)",preferredStyle:.alert)
        prompt=alert
        alert.addAction(UIAlertAction(title:"Cancel",style:.cancel){[weak self] _ in self?.cancel()})
        alert.addAction(UIAlertAction(title:"Copy code and continue",style:.default){[weak self] _ in
            UIPasteboard.general.setItems([["public.utf8-plain-text":code]],options:[.localOnly:true,.expirationDate:Date().addingTimeInterval(300)])
            guard let self, let prompt=self.prompt else {return}
            prompt.dismiss(animated:true){ [weak self] in
                guard let self, self.prompt === prompt else {return}
                self.prompt=nil
                self.display(url)
            }
        })
        vc.present(alert,animated:true)
    }
    private func authorize(_ b:[String:String],_ reply:@escaping(Any?,String?)->Void) throws {
        guard let state=b["state"],!state.isEmpty,let query=b["query"],pending==nil,
              view?.window?.rootViewController?.presentedViewController==nil else {throw SignInError("Another login is active.")}
        let params=NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host:"127.0.0.1",port:.any)
        let socket=try NWListener(using:params)
        let id=UUID()
        pending=reply;expected=state;current=id;listener=socket
        socket.stateUpdateHandler={ [weak self] status in
            Task { @MainActor in
                guard let self,self.current==id else{return}
                switch status {
                case .ready:
                    guard let port=self.listener?.port else {self.close();return}
                    self.callback="http://127.0.0.1:\(port.rawValue)/auth/callback"
                    var components=URLComponents(string:"https://auth.openai.com/api/accounts/authorize")!
                    components.percentEncodedQuery=query+"&redirect_uri="+self.callback.addingPercentEncoding(withAllowedCharacters:.alphanumerics)!
                    guard let url=components.url else {self.close();return}
                    self.display(url)
                case .failed: self.close()
                default: break
                }
            }
        }
        socket.newConnectionHandler={ [weak self] client in
            Task { @MainActor in
                guard let self,self.current==id else {client.cancel();return}
                client.start(queue:.main)
                self.read(client,id,Data())
            }
        }
        socket.start(queue:.main)
        timeout=Task { [weak self] in
            try? await Task.sleep(nanoseconds:300_000_000_000)
            if !Task.isCancelled,self?.current==id {self?.close()}
        }
    }
    private func read(_ client:NWConnection,_ id:UUID,_ buffer:Data){
        client.receive(minimumIncompleteLength:1,maximumLength:8192){[weak self] data,_,done,error in
            Task { @MainActor in
                guard let self,self.current==id,let data,error==nil,buffer.count+data.count<=32768 else {client.cancel();return}
                let bytes=buffer+data
                let request=String(decoding:bytes,as:UTF8.self)
                if !request.contains("\r\n\r\n") {
                    if done {client.cancel()} else {self.read(client,id,bytes)}
                    return
                }
                let lines=request.components(separatedBy:"\r\n")
                let first=lines[0].split(separator:" ")
                guard first.count==3,first[0]=="GET",first[1].hasPrefix("/auth/callback?"),
                      let host=URL(string:self.callback)?.port,
                      lines.contains(where:{$0.lowercased()=="host: 127.0.0.1:\(host)"}),
                      let parts=URLComponents(string:String(first[1])),let items=parts.queryItems else {client.cancel();return}
                var result=["redirect":self.callback]
                for item in items where ["state","code","error","client_id"].contains(item.name) {
                    guard result[item.name]==nil else {client.cancel();return}
                    result[item.name]=item.value
                }
                guard result["state"]==self.expected,let reply=try? JSONEncoder().encode(result) else {client.cancel();return}
                let text="HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nCache-Control: no-store\r\nConnection: close\r\n\r\nReturn to Harness Pocket."
                client.send(content:Data(text.utf8),completion:.contentProcessed{_ in client.cancel()})
                self.close(String(decoding:reply,as:UTF8.self))
            }
        }
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping(Any?,String?)->Void){
        guard message.frameInfo.isMainFrame,view?.url?.isFileURL==true,let fields=message.body as? [String:String] else {
            replyHandler(nil,"Invalid sign-in request.");return
        }
        Task {
            do {
                switch fields["action"] {
                case "authorize": try authorize(fields,replyHandler)
                case "show": try show(fields);replyHandler("",nil)
                case "close": close();replyHandler("",nil)
                case "http": replyHandler(try await PlanHTTP.send(fields),nil)
                default: replyHandler(try AccountStorage.access(fields),nil)
                }
            } catch {replyHandler(nil,"Account action failed.")}
        }
    }
}
