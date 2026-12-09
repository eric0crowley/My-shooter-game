package com.rageoffight.game;

import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LanMultiplayerPlugin.class);
        super.onCreate(savedInstanceState);
        // v1.1.1: a shooter needs the whole screen — keep it awake and hide the
        // status / navigation bars (swipe from the edge shows them briefly).
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemBars();
        // v1.6.1: ignore the phone's system font size — a large Android font scale blew up every menu
        // label (map badge clipped, names under the arrows). The game draws its own sizes.
        try { getBridge().getWebView().getSettings().setTextZoom(100); } catch (Exception ignored) {}

        // v1.9.31: route Android hardware/gesture Back through JS so dialogs close and matches pause
        // cleanly instead of exiting the app mid-round.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript("(function(){try{return !!(window.__rofHandleBack&&window.__rofHandleBack());}catch(e){return false;}})()", result -> {
                    if (!"true".equals(result)) {
                        finish();
                    }
                });
            }
        });
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    public void onResume() {
        super.onResume();
        hideSystemBars();
    }

    private void hideSystemBars() {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller == null) return;
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }
}
