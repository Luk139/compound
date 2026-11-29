import Foundation
import Capacitor
import WidgetKit

/// Bridge between the web app and the iPhone widgets (same API as the Android plugin).
///   update({ json })   - the app's latest "today" snapshot; stored in the shared App Group and widgets reloaded.
///   consumeActions()   - habit ticks made on a widget since the app last asked (JSON array), then cleared.
/// Goes into the App target. See www/js/widgetBridge.js for the other side.
@objc(WidgetBridgePlugin)
public class WidgetBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetBridgePlugin"
    public let jsName = "WidgetBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumeActions", returnType: CAPPluginReturnPromise)
    ]

    static let appGroup: String = (Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String])?.first ?? "group.com.lukasfey.compound"

    @objc func update(_ call: CAPPluginCall) {
        guard let json = call.getString("json") else {
            call.reject("json missing")
            return
        }
        UserDefaults(suiteName: Self.appGroup)?.set(json, forKey: "snapshot")
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }

    @objc func consumeActions(_ call: CAPPluginCall) {
        let defaults = UserDefaults(suiteName: Self.appGroup)
        let raw = defaults?.string(forKey: "actions") ?? "[]"
        defaults?.set("[]", forKey: "actions")
        call.resolve(["json": raw])
    }
}
