package com.ironlog.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.ironlog.app.widgets.WidgetBridgePlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Local plugin (not from npm): lets the web app hand data to the home-screen widgets.
        registerPlugin(WidgetBridgePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
