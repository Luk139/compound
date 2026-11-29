import UIKit
import Capacitor

/// Registers the local WidgetBridge plugin. In Main.storyboard, set the view controller's
/// class to MainViewController (instead of CAPBridgeViewController).
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(WidgetBridgePlugin())
    }
}
