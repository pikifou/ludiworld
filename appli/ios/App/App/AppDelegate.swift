import UIKit
import Capacitor
import WebKit
import AuthenticationServices
import CryptoKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

/// L'écran de l'appli : celui de Capacitor, avec le canal vers l'appli fermé aux jeux, et le module des sorties.
///
/// Règle 4.7.2 d'Apple : les mini-jeux (chargés dans un cadre, depuis pikifou.github.io) ne doivent pas
/// pouvoir appeler les fonctions de l'appli. WebKit donne le canal « bridge » de Capacitor à tous les cadres
/// de la page ; on ne laisse passer que les messages de la page principale de Ludiworld.
class LudiworldViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(SortiePlugin())
        bridge?.registerPluginInstance(GooglePlugin())
        bridge?.registerPluginInstance(ApplePlugin())
        guard let capacitor = bridge as? CapacitorBridge else { return }
        let canal = capacitor.webViewDelegationHandler.contentController
        canal.removeScriptMessageHandler(forName: "bridge")
        canal.add(CanalFiltre(vers: capacitor.webViewDelegationHandler), name: "bridge")
        #if DEBUG
        if ProcessInfo.processInfo.environment["LUDI_DIAG"] == "1" { diagnostic() }
        #endif
    }

    #if DEBUG
    /// Essai sur le simulateur seulement : ouvre la page de connexion et écrit ce que la page voit de l'appli.
    func diagnostic() {
        setvbuf(stdout, nil, _IONBF, 0)
        DispatchQueue.main.asyncAfter(deadline: .now() + 16) { [weak self] in
            self?.webView?.evaluateJavaScript("location.href + ' ' + document.title") { r, e in NSLog("LUDIDIAG depart %@ %@", String(describing: r), String(describing: e)) }
        }
        let js = "JSON.stringify({u: location.href, c: !!window.Capacitor, p: window.Capacitor && Capacitor.getPlatform && Capacitor.getPlatform(), n: window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform(), g: window.Capacitor && Capacitor.isPluginAvailable && Capacitor.isPluginAvailable('LudiGoogle'), a: window.Capacitor && Capacitor.isPluginAvailable && Capacitor.isPluginAvailable('LudiApple'), k: window.Capacitor && Object.keys(Capacitor.Plugins||{}), h: window.Capacitor && (Capacitor.PluginHeaders||[]).map(function(x){return x.name}), bg: document.querySelectorAll('.btn-google').length, ba: Array.prototype.map.call(document.querySelectorAll('.btn-apple'), function(b){return b.hidden})})"
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
            self?.webView?.evaluateJavaScript("location.href = 'https://ludiworld.app/compte/#connexion'", completionHandler: nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 15) {
                self?.webView?.evaluateJavaScript(js) { r, e in
                    NSLog("LUDIDIAG etat %@ %@", String(describing: r), String(describing: e))
                    self?.webView?.evaluateJavaScript("var b = document.querySelector('#f-connexion .btn-google'); if (b) b.click(); 'clic ' + !!b") { r2, e2 in
                        NSLog("LUDIDIAG clic %@ %@", String(describing: r2), String(describing: e2))
                    }
                }
            }
        }
    }
    #endif
}

/// Ne transmet à Capacitor que les messages de la page principale, venue de ludiworld.app
/// (ou de la page « pas d'internet » embarquée dans l'appli).
final class CanalFiltre: NSObject, WKScriptMessageHandler {
    private weak var suite: WKScriptMessageHandler?
    static let origines: Set<String> = ["ludiworld.app", "localhost"]

    init(vers suite: WKScriptMessageHandler) { self.suite = suite }

    func userContentController(_ controleur: WKUserContentController, didReceive message: WKScriptMessage) {
        let origine = message.frameInfo.securityOrigin.host
        guard message.frameInfo.isMainFrame, CanalFiltre.origines.contains(origine) else {
            print("Ludiworld : message refusé d'un cadre (\(origine))")
            return
        }
        suite?.userContentController(controleur, didReceive: message)
    }
}

/// Aucune sortie de l'appli sans la porte parentale (pret-testeurs/sortie-native), comme SortiePlugin.java sur Android.
///
/// Sans ce module, Capacitor ouvre tout seul dans Safari, ou dans l'appli d'e-mails, toute page principale
/// qui n'est pas sur ludiworld.app. Ici, elle est bloquée et la page est prévenue (événement « sortie », { url }) ;
/// la page ouvre ensuite l'adresse dehors avec ouvrir({ url }), seulement après le code parent.
/// Les cadres des jeux (pikifou.github.io) ne sont pas concernés : ils restent dans la page, comme avant.
@objc(SortiePlugin)
public class SortiePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SortiePlugin"
    public let jsName = "LudiSortie"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "ouvrir", returnType: CAPPluginReturnPromise)
    ]

    static let domaine = "ludiworld.app"

    /// Ce que le moteur web charge lui-même, sans quitter l'appli (et la page « pas d'internet » embarquée).
    static func interne(_ schema: String) -> Bool {
        return ["data", "blob", "about", "javascript", "capacitor"].contains(schema)
    }

    static func chezLudiworld(_ schema: String, _ hote: String) -> Bool {
        guard schema == "https" || schema == "http" else { return false }
        return hote == domaine || hote.hasSuffix("." + domaine) || hote == "localhost"
    }

    static func bloquer(_ adresse: URL) -> Bool {
        let schema = (adresse.scheme ?? "").lowercased()
        if interne(schema) { return false }
        return !chezLudiworld(schema, (adresse.host ?? "").lowercased())
    }

    static func ouvrable(_ adresse: URL) -> Bool {
        return ["https", "http", "mailto"].contains((adresse.scheme ?? "").lowercased())
    }

    @objc override public func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        // Seulement la page principale (ou une nouvelle fenêtre) : un cadre de jeu reste un cadre de jeu.
        let principale = navigationAction.targetFrame == nil || navigationAction.targetFrame?.isMainFrame == true
        guard principale, let adresse = navigationAction.request.url, SortiePlugin.bloquer(adresse) else { return nil }
        notifyListeners("sortie", data: ["url": adresse.absoluteString])
        return true // bloquée : ni Safari, ni l'appli d'e-mails, rien
    }

    /// Ouvre l'adresse hors de l'appli. La page ne l'appelle qu'après la porte parentale.
    @objc func ouvrir(_ call: CAPPluginCall) {
        guard let texte = call.getString("url"), let adresse = URL(string: texte) else {
            call.reject("adresse manquante", "adresse"); return
        }
        guard SortiePlugin.ouvrable(adresse) else { call.reject("adresse refusée", "refusee"); return }
        DispatchQueue.main.async {
            UIApplication.shared.open(adresse, options: [:]) { ok in
                if ok { call.resolve() } else { call.reject("aucune appli pour l'ouvrir", "introuvable") }
            }
        }
    }
}

/// « Continuer avec Google » dans l'appli iPhone (pret-testeurs/google-iphone), comme GooglePlugin.java sur Android.
///
/// Google refuse sa page de connexion dans la vue web de l'appli. Ici, la page de Google s'ouvre dans la fenêtre
/// de connexion du système (ASWebAuthenticationSession), avec le client « Ludiworld iPhone » de Google Cloud
/// (LudiGoogleClient dans Info.plist, pas un secret) ; elle revient à l'appli par l'adresse inversée du client.
/// L'appli échange le code contre la preuve d'identité (id_token, avec le nonce haché que la page a donné),
/// et la page l'envoie à Supabase comme au retour de Google sur le site. Supabase connaît ce client (Client IDs).
@objc(GooglePlugin)
public class GooglePlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "GooglePlugin"
    public let jsName = "LudiGoogle"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "connecter", returnType: CAPPluginReturnPromise)
    ]
    private var session: ASWebAuthenticationSession?

    static func base64url(_ d: Data) -> String {
        return d.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    /// connecter({ nonce }) -> { jeton } ; le « client » envoyé par la page (celui du site) ne sert pas ici.
    @objc func connecter(_ call: CAPPluginCall) {
        guard let client = Bundle.main.object(forInfoDictionaryKey: "LudiGoogleClient") as? String, !client.isEmpty else {
            call.reject("client Google manquant", "config"); return
        }
        let prefixe = client.replacingOccurrences(of: ".apps.googleusercontent.com", with: "")
        let schema = "com.googleusercontent.apps." + prefixe
        let retour = schema + ":/oauth2redirect"
        var octets = [UInt8](repeating: 0, count: 48)
        guard SecRandomCopyBytes(kSecRandomDefault, octets.count, &octets) == errSecSuccess else {
            call.reject("hasard indisponible", "google"); return
        }
        let verifieur = GooglePlugin.base64url(Data(octets))
        let defi = GooglePlugin.base64url(Data(SHA256.hash(data: Data(verifieur.utf8))))
        var u = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        var q = [
            URLQueryItem(name: "client_id", value: client),
            URLQueryItem(name: "redirect_uri", value: retour),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: "openid email profile"),
            URLQueryItem(name: "code_challenge", value: defi),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "prompt", value: "select_account")
        ]
        if let nonce = call.getString("nonce"), !nonce.isEmpty { q.append(URLQueryItem(name: "nonce", value: nonce)) }
        u.queryItems = q
        DispatchQueue.main.async {
            let s = ASWebAuthenticationSession(url: u.url!, callbackURLScheme: schema) { [weak self] adresse, erreur in
                self?.session = nil
                if let e = erreur as? ASWebAuthenticationSessionError, e.code == .canceledLogin {
                    call.reject("annulé", "annule"); return
                }
                guard let adresse = adresse,
                      let code = URLComponents(url: adresse, resolvingAgainstBaseURL: false)?
                        .queryItems?.first(where: { $0.name == "code" })?.value else {
                    call.reject("pas de réponse de Google", "google"); return
                }
                GooglePlugin.echanger(code: code, client: client, retour: retour, verifieur: verifieur, call: call)
            }
            s.presentationContextProvider = self
            self.session = s
            if !s.start() { self.session = nil; call.reject("fenêtre de connexion indisponible", "google") }
        }
    }

    static func echanger(code: String, client: String, retour: String, verifieur: String, call: CAPPluginCall) {
        var r = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        r.httpMethod = "POST"
        r.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        var corps = URLComponents()
        corps.queryItems = [
            URLQueryItem(name: "code", value: code),
            URLQueryItem(name: "client_id", value: client),
            URLQueryItem(name: "redirect_uri", value: retour),
            URLQueryItem(name: "grant_type", value: "authorization_code"),
            URLQueryItem(name: "code_verifier", value: verifieur)
        ]
        r.httpBody = corps.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B").data(using: .utf8)
        URLSession.shared.dataTask(with: r) { donnees, _, _ in
            guard let donnees = donnees,
                  let o = try? JSONSerialization.jsonObject(with: donnees) as? [String: Any],
                  let jeton = o["id_token"] as? String else {
                call.reject("réponse de Google illisible", "google"); return
            }
            call.resolve(["jeton": jeton])
        }.resume()
    }
}

/// « Continuer avec Apple » dans l'appli iPhone (règle 4.8 d'Apple : une appli qui propose Google doit proposer Apple).
///
/// La fenêtre du système (ASAuthorizationController) demande Face ID ou le code de l'iPhone, puis rend la preuve
/// d'identité d'Apple (identityToken), signée pour app.ludiworld, avec le nonce haché que la page a donné.
/// La page l'envoie à Supabase comme la preuve de Google (fournisseur « apple », Client IDs : app.ludiworld).
/// Il faut le droit « Sign in with Apple » (App.entitlements) et l'identifiant app.ludiworld qui l'a, chez Apple.
@objc(ApplePlugin)
public class ApplePlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate,
                          ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "ApplePlugin"
    public let jsName = "LudiApple"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "connecter", returnType: CAPPluginReturnPromise)
    ]
    private var appel: CAPPluginCall?

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    /// connecter({ nonce }) -> { jeton } ; nonce : déjà haché (SHA-256, en hexadécimal) par la page.
    @objc func connecter(_ call: CAPPluginCall) {
        let demande = ASAuthorizationAppleIDProvider().createRequest()
        demande.requestedScopes = [.email]
        if let nonce = call.getString("nonce"), !nonce.isEmpty { demande.nonce = nonce }
        DispatchQueue.main.async {
            if let ancien = self.appel { ancien.reject("remplacé", "annule") }
            self.appel = call
            let c = ASAuthorizationController(authorizationRequests: [demande])
            c.delegate = self
            c.presentationContextProvider = self
            c.performRequests()
        }
    }

    public func authorizationController(controller: ASAuthorizationController,
                                        didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = appel else { return }
        appel = nil
        guard let cle = authorization.credential as? ASAuthorizationAppleIDCredential,
              let donnees = cle.identityToken, let jeton = String(data: donnees, encoding: .utf8) else {
            call.reject("pas de réponse d'Apple", "apple"); return
        }
        call.resolve(["jeton": jeton])
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = appel else { return }
        appel = nil
        if let e = error as? ASAuthorizationError, e.code == .canceled {
            call.reject("annulé", "annule"); return
        }
        call.reject("connexion Apple impossible", "apple")
    }
}
