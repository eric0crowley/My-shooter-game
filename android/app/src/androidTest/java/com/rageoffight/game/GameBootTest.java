package com.rageoffight.game;

import static org.junit.Assert.*;
import android.os.SystemClock;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Test the packaged app, including the real system WebView and Android Back handler. */
@RunWith(AndroidJUnit4.class)
public class GameBootTest {
    private String evaluate(ActivityScenario<MainActivity> app, String expression) throws Exception {
        ArrayBlockingQueue<String> result = new ArrayBlockingQueue<>(1);
        app.onActivity(activity -> activity.getBridge().getWebView().evaluateJavascript(expression, result::offer));
        String value = result.poll(15, TimeUnit.SECONDS);
        assertNotNull("No WebView response: " + expression, value);
        return value;
    }

    private void await(ActivityScenario<MainActivity> app, String condition) throws Exception {
        android.util.Log.i("GameQA", "Waiting for " + condition);
        long deadline = SystemClock.elapsedRealtime() + 120000;
        while (SystemClock.elapsedRealtime() < deadline) {
            String result = evaluate(app, "(()=>{const e=document.getElementById('error');" +
                "if(e && e.offsetWidth && e.textContent.trim())return e.textContent;" +
                "return !!(" + condition + ");})()");
            if ("true".equals(result)) return;
            if (result.startsWith("\"")) fail("Game reported: " + result);
            SystemClock.sleep(300);
        }
        fail("Timed out: " + condition);
    }

    @Test public void packagedWebGLMatchAndBack() throws Exception {
        assertEquals("com.rageoffight.game", InstrumentationRegistry.getInstrumentation().getTargetContext().getPackageName());
        android.util.Log.i("GameQA", "Launching MainActivity");
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            await(app, "document.body?.dataset.graphicsTier && document.querySelector('#start-training-btn:enabled') && !document.querySelector('#loading-screen:not(.done)')");
            evaluate(app, "location.search='?map=yard&autostart=training&touch&fastload&nohdri'");
            await(app, "document.body?.matches('.playing') && document.querySelector('#touch-fire')?.offsetWidth && window.__rofHandleBack");
            assertEquals("true", evaluate(app, "(()=>{const gl=document.querySelector('#game').getContext('webgl2');return !!gl && !gl.isContextLost() && gl.drawingBufferWidth>0;})()"));
            app.onActivity(activity -> activity.getOnBackPressedDispatcher().onBackPressed());
            await(app, "document.getElementById('resume-btn')?.offsetWidth");
            evaluate(app, "document.getElementById('resume-btn').click()");
            await(app, "document.body.matches('.playing') && !document.getElementById('resume-btn').offsetWidth");
        }
    }
}
