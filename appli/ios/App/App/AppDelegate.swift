import UIKit
import Capacitor
import WebKit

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
        guard let capacitor = bridge as? CapacitorBridge else { return }
        let canal = capacitor.webViewDelegationHandler.contentController
        canal.removeScriptMessageHandler(forName: "bridge")
        canal.add(CanalFiltre(vers: capacitor.webViewDelegationHandler), name: "bridge")
    }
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
