import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = RootViewController()
        window.makeKeyAndVisible()
        self.window = window
    }

    /* Resigning active also happens for the app switcher and for system
       sheets, so it only hides the screen; backgrounding is what locks. */
    func sceneWillResignActive(_ scene: UIScene) {
        RootViewController.current?.sceneWillResignActive()
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        RootViewController.current?.sceneDidBecomeActive()
        WebHost.shared.tellPage("native-active")
        WebUpdater.shared.check()          // a new version of the web app, if the site has one
    }

    /* A new version downloaded while the app was open goes live here, as the app
       comes back: the page reloads once into it (its data was saved on the way out). */
    func sceneWillEnterForeground(_ scene: UIScene) {
        if WebUpdater.shared.takePendingReload() { WebHost.shared.webView.reload() }
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        RootViewController.current?.sceneDidEnterBackground()
    }
}
