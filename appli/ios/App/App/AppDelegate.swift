import UIKit
import Capacitor
import WebKit
import AuthenticationServices
import CryptoKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        JeuxSansServiceWorker.effacer()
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
/// L'appli est rangée dans l'iPhone (Julien, 2026-12-14, relecture d'Apple, règle 4.2) : Capacitor sert le paquet
/// de l'appli (appli/outils/embarquer.py) sous capacitor://localhost, au lieu d'afficher ludiworld.app comme Android
/// (`server.url`, gardé dans capacitor.config.json pour Android). Les nouvelles versions arrivent par la mise à jour
/// en direct (docs/site/paquet.js, module LiveUpdate). Les jeux, eux, restent chargés d'internet.
///
/// Règle 4.7.2 d'Apple : les mini-jeux (chargés dans un cadre, depuis pikifou.github.io) ne doivent pas
/// pouvoir appeler les fonctions de l'appli. WebKit donne le canal « bridge » de Capacitor à tous les cadres
/// de la page ; on ne laisse passer que les messages de la page principale de Ludiworld.
class LudiworldViewController: CAPBridgeViewController {
    /// Une page de ludiworld.app demandée par un lien universel avant que l'appli soit chargée.
    var lienEnAttente: URL?
    private var pret = false

    /// Ouvre une page de ludiworld.app dans l'appli (lien universel), tout de suite ou dès qu'elle est chargée :
    /// la même page, rangée dans l'appli.
    func ouvrir(_ page: URL) {
        guard pret, let vue = webView, let racine = bridge?.config.serverURL else { lienEnAttente = page; return }
        lienEnAttente = nil
        vue.load(URLRequest(url: PageRangee.pour(page, racine: racine) ?? page))
    }

    /// Pas de `server.url` sur l'iPhone : Capacitor sert le paquet rangé dans l'appli (ou celui de la mise à jour en direct).
    /// Pas de page d'erreur non plus (`server.errorPath`, hors-ligne.html, celle d'Android quand internet manque) :
    /// rangée, l'appli n'en a pas besoin, et une navigation interrompue (le passage à un paquet, le retour en arrière)
    /// ouvrait cette page absente, puis encore, sans fin, sur un écran vide (construction de test du 15 décembre 2026).
    override func instanceDescriptor() -> InstanceDescriptor {
        let descripteur = super.instanceDescriptor()
        descripteur.serverURL = nil
        descripteur.errorPath = nil
        return descripteur
    }

    /// Chaque dossier du paquet a sa page (app/, compte/, confidentialite/).
    override func router() -> Router {
        return RouteurLudiworld()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        pret = true
        if let page = lienEnAttente {
            // La première page de l'appli a commencé à charger : on la remplace sans l'interrompre en pleine navigation.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in self?.ouvrir(page) }
        }
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(SortiePlugin())
        bridge?.registerPluginInstance(GooglePlugin())
        bridge?.registerPluginInstance(ApplePlugin())
        guard let capacitor = bridge as? CapacitorBridge else { return }
        let canal = capacitor.webViewDelegationHandler.contentController
        canal.removeScriptMessageHandler(forName: "bridge")
        canal.add(CanalFiltre(vers: capacitor.webViewDelegationHandler), name: "bridge")
        SansTraceDeSite.installer(dans: canal, vue: webView)
        JeuxSansServiceWorker.installer(dans: canal)
        #if DEBUG
        EssaiCadre.installer(dans: canal)
        #endif
    }
}

/// Sur le site, chaque jeu pose un « service worker » pour marcher hors ligne. Dans l'appli iPhone (page sous
/// capacitor://localhost), un jeu déjà ouvert une fois ne se chargeait parfois plus au lancement suivant : son cadre
/// restait vide (deux constructions de test sur trois, le 15 décembre 2026 ; le service worker est le suspect, pas
/// prouvé). Sans lui, le jeu se charge tout de suite. Dans l'appli, les jeux viennent toujours d'internet : on efface
/// à chaque lancement ce que les jeux ont posé (service workers et leurs copies), et un jeu ne peut plus en poser.
/// Le reste (les données de l'appli, ses réglages) ne bouge pas. Le site et Android ne changent pas.
enum JeuxSansServiceWorker {
    static let types: Set<String> = [WKWebsiteDataTypeServiceWorkerRegistrations, WKWebsiteDataTypeFetchCache]

    /// Le banc d'essai garde l'ancien comportement avec LUDI_GARDER_SW=1, pour montrer le défaut à côté de sa correction.
    static var garder: Bool {
        #if DEBUG
        return ProcessInfo.processInfo.environment["LUDI_GARDER_SW"] == "1"
        #else
        return false
        #endif
    }

    static func effacer() {
        let magasin = WKWebsiteDataStore.default()
        magasin.fetchDataRecords(ofTypes: types) { traces in
            #if DEBUG
            NSLog("Ludiworld essai : au lancement, service workers et copies des jeux : %@ ; %@",
                  traces.isEmpty ? "aucun" : traces.map { $0.displayName }.joined(separator: ", "),
                  garder ? "gardés (LUDI_GARDER_SW)" : "effacés")
            #endif
            guard !garder, !traces.isEmpty else { return }
            magasin.removeData(ofTypes: types, for: traces) {}
        }
    }

    static func installer(dans canal: WKUserContentController) {
        guard !garder else { return }
        let js = """
        (function () {
          if (window.top === window || !window.ServiceWorkerContainer) return;
          ServiceWorkerContainer.prototype.register = function () {
            return Promise.reject(new Error('Pas de service worker pour les jeux dans l\\'appli Ludiworld'));
          };
        })();
        """
        canal.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: false))
    }
}

/// Dans l'appli iPhone, rien ne rappelle une page web (relecture d'Apple, règle 4.2) : pas de rebond qui montre le fond,
/// pas de zoom à deux doigts ni au double toucher, pas de texte qui se sélectionne (sauf dans les champs), pas de menu
/// ni d'aperçu à l'appui long, pas d'écran blanc avant la première page. Seulement ici : le site et Android ne changent pas.
/// Les styles vont aussi dans les cadres des jeux (appui long sur une image) ; le zoom ne se règle que sur la page de l'appli.
enum SansTraceDeSite {
    static let styles = """
    html { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
    input, textarea, select, [contenteditable], [contenteditable] * { -webkit-user-select: text; user-select: text; -webkit-touch-callout: default; }
    img, a { -webkit-user-drag: none; }
    """

    static func installer(dans canal: WKUserContentController, vue: WKWebView?) {
        let texte = String(data: try! JSONEncoder().encode(styles), encoding: .utf8)!
        let js = """
        (function () {
          var s = document.createElement('style');
          s.setAttribute('data-ludi', 'sans-trace');
          s.textContent = \(texte);
          (document.head || document.documentElement).appendChild(s);
          if (window.top !== window) return;
          var m = document.querySelector('meta[name=viewport]');
          if (!m) { m = document.createElement('meta'); m.name = 'viewport'; (document.head || document.documentElement).appendChild(m); }
          m.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
        })();
        """
        canal.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentEnd, forMainFrameOnly: false))
        guard let vue = vue else { return }
        vue.allowsLinkPreview = false
        vue.isOpaque = false  // le fond bleu de l'appli (backgroundColor) se voit avant la première page, pas du blanc
        vue.scrollView.bounces = false
        vue.scrollView.alwaysBounceVertical = false
        vue.scrollView.alwaysBounceHorizontal = false
        #if DEBUG
        NSLog("Ludiworld essai : sans trace de site : rebond=%@ ; aperçu des liens=%@ ; opaque=%@",
              vue.scrollView.bounces ? "oui" : "non", vue.allowsLinkPreview ? "oui" : "non", vue.isOpaque ? "oui" : "non")
        #endif
    }
}

#if DEBUG
/// Banc d'essai du Mac de GitHub seulement (construction Debug, lancée avec LUDI_ESSAI_CADRE=1 ; jamais dans l'appli
/// envoyée à Apple) : ce qu'un jeu voit de l'appli rangée dans l'iPhone, depuis son cadre (l'origine de la page
/// parente, le referrer), et si ses messages arrivent à l'appli. Le kit des jeux s'en sert pour reconnaître l'appli.
final class EssaiCadre: NSObject, WKScriptMessageHandler {
    static let jeu = "https://jeux.ludiworld.app/simon-des-monstres/"

    static func installer(dans canal: WKUserContentController) {
        guard ProcessInfo.processInfo.environment["LUDI_ESSAI_CADRE"] == "1" else { return }
        canal.add(EssaiCadre(), name: "ludiEssai")
        let js = """
        (function () {
          var dire = function (t) { try { webkit.messageHandlers.ludiEssai.postMessage(String(t)); } catch (e) {} };
          if (window.top === window) {
            window.addEventListener('message', function (e) {
              if (e.data && e.data.ludiEssai) dire('la page a reçu un message de ' + e.origin + ' (cible ' + e.data.cible + ')');
              if (e.data && typeof e.data.type === 'string' && e.data.type.indexOf('ludi:') === 0)
                dire('le kit du jeu parle à l\\'appli : ' + e.data.type + ' (jeu ' + e.data.game + ', kit ' + (e.data.kit || '?') + ') depuis ' + e.origin);
            });
            window.addEventListener('load', function () {
              dire('page ' + location.href + ' ; origine ' + location.origin);
              var vu = '', t0 = Date.now();
              var suivi = setInterval(function () {
                var d = window.LudiPaquet && LudiPaquet.dernier ? LudiPaquet.dernier() : '';
                if (d && d !== vu) { vu = d; dire('mise à jour en direct : ' + d); }
                if (Date.now() - t0 > 90000) clearInterval(suivi);
              }, 1000);
              var vp = document.querySelector('meta[name=viewport]');
              dire('sans trace de site : sélection du texte=' + getComputedStyle(document.documentElement).webkitUserSelect
                + ' ; appui long=' + getComputedStyle(document.documentElement).webkitTouchCallout
                + ' ; zoom=' + (vp ? vp.content : 'pas de viewport'));
              setTimeout(function () {
                dire('mise à jour en direct active : ' + !!(window.LudiPaquet && window.LudiPaquet.actif));
                fetch('/paquet.json').then(function (r) { return r.json(); }).then(function (p) {
                  var lu = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.LiveUpdate;
                  var dit = function (b) { dire('version en service : ' + p.version + ' ; paquet : ' + (b || 'celui rangé dans l\\'appli')); };
                  if (lu) lu.getCurrentBundle().then(function (r) { dit(r && r.bundleId); }, function (e) { dire('getCurrentBundle : ' + e); });
                  else dit(null);
                }, function (e) { dire('paquet.json illisible : ' + e); });
                var f = document.createElement('iframe'), t1 = Date.now();
                f.onload = function () { dire('le cadre du jeu est chargé après ' + Math.round((Date.now() - t1) / 1000) + ' s'); };
                f.onerror = function () { dire('le cadre du jeu ne se charge pas'); };
                f.src = '\(jeu)';
                f.style.cssText = 'position:fixed;left:0;bottom:0;width:20px;height:20px;opacity:0.01;border:0';
                document.body.appendChild(f);
                dire('cadre du jeu posé (en ligne : ' + navigator.onLine + ')');
              }, 3000);
            });
          } else {
            var ao = location.ancestorOrigins ? Array.prototype.slice.call(location.ancestorOrigins) : 'absent';
            var ro = null;
            try { ro = document.referrer ? new URL(document.referrer).origin : ''; } catch (e) { ro = 'erreur'; }
            dire('le cadre ' + location.origin + location.pathname + ' (service worker : ' + (navigator.serviceWorker && navigator.serviceWorker.controller ? 'oui' : 'non') + ') voit ancestorOrigins=' + JSON.stringify(ao) + ' referrer=' + JSON.stringify(document.referrer) + ' origine du referrer=' + JSON.stringify(ro));
            try { parent.postMessage({ ludiEssai: true, cible: 'capacitor://localhost' }, 'capacitor://localhost'); } catch (e) { dire('postMessage vers capacitor://localhost : ' + e); }
            try { parent.postMessage({ ludiEssai: true, cible: '*' }, '*'); } catch (e) { dire('postMessage vers * : ' + e); }
          }
        })();
        """
        canal.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentEnd, forMainFrameOnly: false))
    }

    func userContentController(_ controleur: WKUserContentController, didReceive message: WKScriptMessage) {
        // NSLog et non print : il part tout de suite dans le journal gardé par le banc (print attend, mis en tampon).
        NSLog("Ludiworld essai : %@ [cadre principal : %@]", "\(message.body)", message.frameInfo.isMainFrame ? "oui" : "non")
    }
}
#endif

/// Capacitor sert la page de la racine pour toute adresse sans extension (une appli d'une seule page).
/// Ludiworld en a plusieurs : `compte/` sert `compte/index.html` ; un dossier qui n'est pas dans le paquet
/// sert la page de la racine, qui mène à l'appli (app/).
struct RouteurLudiworld: Router {
    var basePath: String = ""

    func route(for path: String) -> String {
        guard URL(fileURLWithPath: path).pathExtension.isEmpty else { return basePath + path }
        let page = basePath + (path.hasSuffix("/") ? path : path + "/") + "index.html"
        return FileManager.default.fileExists(atPath: page) ? page : basePath + "/index.html"
    }
}

/// Une adresse de ludiworld.app, dans l'appli : la même page rangée dans le paquet (capacitor://localhost/compte/…),
/// ou l'appli (app/) pour une page du site qui n'y est pas. Rien ne charge le site en ligne dans l'appli.
enum PageRangee {
    static let dossiers: Set<String> = ["app", "compte", "confidentialite"]

    static func pour(_ adresse: URL, racine: URL) -> URL? {
        let schema = (adresse.scheme ?? "").lowercased()
        guard schema == "https" || schema == "http", (adresse.host ?? "").lowercased() == SortiePlugin.domaine,
              var c = URLComponents(url: racine, resolvingAgainstBaseURL: false) else { return nil }
        let dossier = adresse.pathComponents.dropFirst().first ?? ""
        if dossiers.contains(dossier) {
            c.path = "/" + dossier + "/"
            c.percentEncodedQuery = URLComponents(url: adresse, resolvingAgainstBaseURL: false)?.percentEncodedQuery
            c.percentEncodedFragment = URLComponents(url: adresse, resolvingAgainstBaseURL: false)?.percentEncodedFragment
        } else {
            c.path = "/app/"
        }
        return c.url
    }
}

/// Ne transmet à Capacitor que les messages de la page principale, venue de ludiworld.app
/// (ou de l'appli rangée dans l'iPhone, servie sous capacitor://localhost).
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
        guard principale, let adresse = navigationAction.request.url else { return nil }
        // Une page de ludiworld.app : la même, rangée dans l'appli (jamais le site en ligne).
        if let racine = bridge?.config.serverURL, let rangee = PageRangee.pour(adresse, racine: racine) {
            DispatchQueue.main.async { [weak self] in _ = self?.bridge?.webView?.load(URLRequest(url: rangee)) }
            return true
        }
        guard SortiePlugin.bloquer(adresse) else { return nil }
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
