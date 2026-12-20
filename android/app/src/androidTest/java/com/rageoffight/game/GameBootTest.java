package com.rageoffight.game;

import static org.junit.Assert.*;
import android.os.SystemClock;
import android.os.Handler;
import android.os.Looper;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import java.util.concurrent.FutureTask;
import java.util.function.Consumer;
import android.content.Context;
import android.content.Intent;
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
        assertTrue("MainActivity not resumed", dispatchIfResumed(action));
    }

    private boolean dispatchIfResumed(Consumer<MainActivity> action) throws Exception {
        FutureTask<Boolean> task = new FutureTask<>(() -> {
            for (android.app.Activity activity : ActivityLifecycleMonitorRegistry.getInstance()
                    .getActivitiesInStage(Stage.RESUMED)) {
                if (activity instanceof MainActivity) {
                    action.accept((MainActivity) activity);
                    return true;
                }
            }
            return false;
        });
        assertTrue(new Handler(Looper.getMainLooper()).post(task));
        try { return task.get(15, TimeUnit.SECONDS); }
        finally { task.cancel(false); }
    }

    private String evaluate(String expression) throws Exception {
        ArrayBlockingQueue<String> result = new ArrayBlockingQueue<>(1);
        onGameThread(activity -> activity.getBridge().getWebView().evaluateJavascript(expression, value -> result.offer(value == null ? "null" : value)));
        // The WebView main thread compiles the match shaders on a SwiftShader
        // emulator, and a callback can sit behind that work. Measured first
        // world render is ~15.3 s (ROF_BOOT first-world-render-enter 15291), so
        // a 15 s poll turned a busy renderer into a false red build. The outer
        // await() deadline still bounds a genuinely hung page.
        String value = result.poll(40, TimeUnit.SECONDS);
        assertNotNull("No WebView response after 40s: " + expression, value);
        return value;
    }

    private void await(String condition) throws Exception {
        android.util.Log.i("GameQA", "Waiting for " + condition);
        final long started = SystemClock.elapsedRealtime();
        long deadline = started + 120000;
        long nextLog = 0;
        while (SystemClock.elapsedRealtime() < deadline) {
            String result = evaluate("(()=>{const e=document.getElementById('error');" +
                "if(e && e.offsetWidth && e.textContent.trim())return e.textContent;" +
                "return !!(" + condition + ");})()");
            if ("true".equals(result)) return;
            if (result.startsWith("\"")) fail("Game reported: " + result);
            if (SystemClock.elapsedRealtime() >= nextLog) {
                android.util.Log.i("GameQA", "Still waiting: " + (SystemClock.elapsedRealtime() - started) / 1000 + "s elapsed");
                android.util.Log.i("GameQA", evaluate("({ready:document.readyState," +
                    "stage:window.__rofBootDiagnostics?.()?.lastStage," +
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
        // ActivityScenario.launch can wait indefinitely for an idle queue on
        // a continuously rendering WebView. Observe the actual RESUMED event
        // without waiting for idle, and keep the same WebGL and Back gates.
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        context.startActivity(new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        long deadline = SystemClock.elapsedRealtime() + 45000;
        while (!dispatchIfResumed(activity -> {})) {
            if (SystemClock.elapsedRealtime() >= deadline) fail("MainActivity did not reach RESUMED");
            SystemClock.sleep(200);
        }
        android.util.Log.i("GameQA", "MainActivity resumed");
        try {
            // The menu must also have cleared its boot sentinel (a rendered first
            // frame). Navigating before that made the next boot report "previous
            // map load did not finish" and quarantine the run to the range map.
            await("document.body?.dataset.graphicsTier && document.querySelector('#start-training-btn:enabled') && !document.querySelector('#loading-screen:not(.done)') && !localStorage.getItem('rof-boot-sentinel-v1')");
            evaluate("location.search='?map=yard&autostart=training&touch&fastload&nohdri&boottrace'");
            await("document.body?.matches('.playing') && document.querySelector('#touch-fire')?.offsetWidth && window.__rofHandleBack");
            assertEquals("true", evaluate("(()=>{const gl=document.querySelector('#game').getContext('webgl2');return !!gl && !gl.isContextLost() && gl.drawingBufferWidth>0;})()"));
            onGameThread(activity -> activity.getOnBackPressedDispatcher().onBackPressed());
            await("document.getElementById('resume-btn')?.offsetWidth");
            evaluate("document.getElementById('resume-btn').click()");
            await("document.body.matches('.playing') && !document.getElementById('resume-btn').offsetWidth");
        } finally {
            dispatchIfResumed(MainActivity::finish);
        }
    }
}
