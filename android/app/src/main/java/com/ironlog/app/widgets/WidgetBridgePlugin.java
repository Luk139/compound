package com.ironlog.app.widgets;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Bridge between the web app and the home-screen widgets.
 *   update({ json })   - the app's latest "today" snapshot; stored and all widgets redrawn.
 *   consumeActions()   - habit ticks made on a widget since the app last asked (JSON array), then cleared.
 * See www/js/widgetBridge.js for the other side.
 */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    @PluginMethod
    public void update(PluginCall call) {
        String json = call.getString("json");
        if (json == null) {
            call.reject("json missing");
            return;
        }
        WidgetData.saveSnapshot(getContext(), json);
        WidgetUpdater.updateAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void consumeActions(PluginCall call) {
        JSObject result = new JSObject();
        result.put("json", WidgetData.consumeActions(getContext()));
        call.resolve(result);
    }
}
