import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        let ecran = LudiworldViewController() // notre écran : canal filtré, sorties, Google, Apple
        // Ouverte par un lien de ludiworld.app (liens universels) : la page du lien s'ouvre une fois l'appli chargée.
        ecran.lienEnAttente = connectionOptions.userActivities.compactMap { LienUniversel.page(pour: $0) }.first
        window?.rootViewController = ecran
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        if let page = LienUniversel.page(pour: userActivity), let ecran = window?.rootViewController as? LudiworldViewController {
            ecran.ouvrir(page)
            return
        }
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/// Les adresses de ludiworld.app qui ouvrent l'appli (fichier `.well-known/apple-app-site-association` du site).
/// Seulement l'invitation d'un autre parent : `https://ludiworld.app/rejoindre/#K7P2QM` devient la page du compte,
/// qui garde le code et mène à « Ce qui va se passer » (Julien, 2026-12-06).
enum LienUniversel {
    static func page(pour activite: NSUserActivity) -> URL? {
        guard activite.activityType == NSUserActivityTypeBrowsingWeb, let url = activite.webpageURL else { return nil }
        return page(pour: url)
    }

    static func page(pour url: URL) -> URL? {
        guard url.scheme == "https", url.host == "ludiworld.app", url.path.hasPrefix("/rejoindre") else { return nil }
        let code = (url.fragment ?? "").filter { $0.isLetter || $0.isNumber }
        guard !code.isEmpty, code.count <= 32 else { return URL(string: "https://ludiworld.app/compte/#rejoindre") }
        return URL(string: "https://ludiworld.app/compte/#rejoindre=\(code)")
    }
}
