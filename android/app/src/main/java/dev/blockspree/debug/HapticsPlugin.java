package dev.blockspree.debug;

import android.content.Context;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Phone vibration for the game (user 2026-11-28: "the game has no vibration"). The WebView's navigator.vibrate gave
 * only 10-25 ms buzzes at the default strength, too short to feel on many phones; this drives the vibrator directly
 * with a length and a strength per kind. The settings switch is honoured in the page, which simply stops calling.
 */
@CapacitorPlugin(name = "GameHaptics")
public class HapticsPlugin extends Plugin {
    private Vibrator vibrator;

    @Override
    public void load() {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= 31) {
            VibratorManager manager = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            vibrator = manager == null ? null : manager.getDefaultVibrator();
        } else {
            vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
        }
    }

    /** { kind: tick | place | clear | big | win }. */
    @PluginMethod
    public void play(PluginCall call) {
        String kind = call.getString("kind", "place");
        if (vibrator == null || !vibrator.hasVibrator()) { call.resolve(); return; }
        try {
            // Without amplitude control (the Redmi's plain motor, user 2026-11-29: "no vibration") every buzz runs at the
            // one fixed strength, and a 12-35 ms pulse ends before such a motor spins up: the phone logged them, nobody felt
            // them. Those phones get pulses long enough to feel, kept apart by length.
            // hasAmplitudeControl is API 26; Android 7.x (API 24/25, our minSdk) throws NoSuchMethodError on it (Codex review 12-01).
            boolean plain = Build.VERSION.SDK_INT < 26 || !vibrator.hasAmplitudeControl();
            if ("win".equals(kind)) wave(plain ? new long[] { 0, 70, 80, 120 } : new long[] { 0, 60, 70, 90 }, new int[] { 0, 210, 0, 255 });
            else if ("big".equals(kind)) once(plain ? 90 : 70, 255);
            else if ("clear".equals(kind)) once(plain ? 60 : 45, 230);
            else if ("tick".equals(kind)) once(plain ? 20 : 15, 120);
            else once(plain ? 40 : 30, 180);
        } catch (RuntimeException e) {
            // Vibration is optional; a phone that refuses it just stays still.
        }
        call.resolve();
    }

    private void once(long ms, int strength) {
        if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createOneShot(ms, vibrator.hasAmplitudeControl() ? strength : VibrationEffect.DEFAULT_AMPLITUDE));
        else vibrator.vibrate(ms);
    }

    private void wave(long[] times, int[] strengths) {
        if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(vibrator.hasAmplitudeControl() ? VibrationEffect.createWaveform(times, strengths, -1) : VibrationEffect.createWaveform(times, -1));
        else vibrator.vibrate(times, -1);
    }
}
