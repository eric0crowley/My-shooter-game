package com.rageoffight.game;

import static org.junit.Assert.*;
import android.os.SystemClock;
import android.os.Handler;
import android.os.Looper;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import java.util.concurrent.FutureTask;
import java.util.function.Consumer;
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
    // ActivityScenario.onActivity waits for an idle main queue. A game that
    // continuously invalidates its WebView may never become idle. Post directly
    // and bound both the UI dispatch and the separate renderer callback.
    private void onGameThread(Consumer<MainActivity> action) throws Exception {
        FutureTask<Void> task = new FutureTask<>(() -> {
            for (android.app.Activity activity : ActivityLifecycleMonitorRegistry.getInstance()
                    .getActivitiesInStage(Stage.RESUMED)) {
                if (activity instanceof MainActivity) {
                    action.accept((MainActivity) activity);
                    return null;
                }
            }
            throw new AssertionError("MainActivity not resumed");
        });
        assertTrue(new Handler(Looper.getMainLooper()).post(task));
        try { task.get(15, TimeUnit.SECONDS); }
        finally { task.cancel(false); }
    }

    private String evaluate(String expression) throws Exception {
        ArrayBlockingQueue<String> result = new ArrayBlockingQueue<>(1);
        onGameThread(activity -> activity.getBridge().getWebView().evaluateJavascript(expression, value -> result.offer(value == null ? "null" : value)));
        String value = result.poll(15, TimeUnit.SECONDS);
        assertNotNull("No WebView response: " + expression, value);
        return value;
    }

    private void await(String condition) throws Exception {
        android.util.Log.i("GameQA", "Waiting for " + condition);
        long deadline = SystemClock.elapsedRealtime() + 90000;
        long nextLog = 0;
        while (SystemClock.elapsedRealtime() < deadline) {
            String result = evaluate("(()=>{const e=document.getElementById('error');" +
                "if(e && e.offsetWidth && e.textContent.trim())return e.textContent;" +
                "return !!(" + condition + ");})()");
            if ("true".equals(result)) return;
            if (result.startsWith("\"")) fail("Game reported: " + result);
            if (SystemClock.elapsedRealtime() >= nextLog) {
                android.util.Log.i("GameQA", evaluate("({ready:document.readyState," +
                    "tier:document.body?.dataset.graphicsTier,body:document.body?.className," +
                    "loading:document.getElementById('loading-screen')?.className," +
                    "trainingRoute:location.search.includes('autostart=training')," +
                    "fireWidth:document.querySelector('#touch-fire')?.offsetWidth,back:typeof window.__rofHandleBack," +
                    "training:!!document.querySelector('#start-training-btn:enabled')})"));
                nextLog = SystemClock.elapsedRealtime() + 10000;
            }
            SystemClock.sleep(500);
        }
        fail("Timed out: " + condition);
    }

    @Test public void packagedWebGLMatchAndBack() throws Exception {
        assertEquals("com.rageoffight.game", InstrumentationRegistry.getInstrumentation().getTargetContext().getPackageName());
        android.util.Log.i("GameQA", "Launching MainActivity");
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            await("document.body?.dataset.graphicsTier && document.querySelector('#start-training-btn:enabled') && !document.querySelector('#loading-screen:not(.done)')");
            evaluate("location.search='?map=yard&autostart=training&touch&fastload&nohdri'");
            await("document.body?.matches('.playing') && document.querySelector('#touch-fire')?.offsetWidth && window.__rofHandleBack");
            assertEquals("true", evaluate("(()=>{const gl=document.querySelector('#game').getContext('webgl2');return !!gl && !gl.isContextLost() && gl.drawingBufferWidth>0;})()"));
            onGameThread(activity -> activity.getOnBackPressedDispatcher().onBackPressed());
            await("document.getElementById('resume-btn')?.offsetWidth");
            evaluate("document.getElementById('resume-btn').click()");
            await("document.body.matches('.playing') && !document.getElementById('resume-btn').offsetWidth");
        }
    }
}
