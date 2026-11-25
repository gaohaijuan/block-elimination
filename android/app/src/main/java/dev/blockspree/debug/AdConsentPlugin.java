package dev.blockspree.debug;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.ump.ConsentDebugSettings;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.FormError;
import com.google.android.ump.UserMessagingPlatform;
import java.math.BigInteger;
import java.security.MessageDigest;

/**
 * Google UMP for the game (docs/MOBILE.md「广告同意」). Unlike the AdMob plugin's consent calls, every method resolves
 * with the SDK's own state, including after a failed update or form, so the game can fall back to the eligibility the
 * SDK has stored (canRequestAds) and never to a guess. Debug overrides (test region, reset) work only in a debuggable
 * build; a release ignores them. Nothing here returns or logs a device or ad ID.
 */
@CapacitorPlugin(name = "AdConsent")
public class AdConsentPlugin extends Plugin {

    private ConsentInformation info() {
        return UserMessagingPlatform.getConsentInformation(getContext());
    }

    private boolean debuggable() {
        return (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    private JSObject state(boolean ok, FormError error) {
        ConsentInformation info = info();
        JSObject out = new JSObject();
        out.put("ok", ok);
        if (error != null) out.put("error", error.getErrorCode());
        out.put("status", status(info.getConsentStatus()));
        out.put("canRequestAds", info.canRequestAds());
        out.put("privacyOptions", info.getPrivacyOptionsRequirementStatus() == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED);
        return out;
    }

    private static String status(int value) {
        switch (value) {
            case ConsentInformation.ConsentStatus.REQUIRED: return "REQUIRED";
            case ConsentInformation.ConsentStatus.NOT_REQUIRED: return "NOT_REQUIRED";
            case ConsentInformation.ConsentStatus.OBTAINED: return "OBTAINED";
            default: return "UNKNOWN";
        }
    }

    /** UMP's own test-device hash (MD5 of ANDROID_ID, upper-case hex); used only to mark this debug device, never output. */
    private String testDevice() {
        try {
            String id = Settings.Secure.getString(getContext().getContentResolver(), Settings.Secure.ANDROID_ID);
            MessageDigest md5 = MessageDigest.getInstance("MD5");
            md5.update((id == null ? "emulator" : id).getBytes());
            return String.format("%032X", new BigInteger(1, md5.digest()));
        } catch (Exception e) {
            return null;
        }
    }

    /** The stored state, with no network request. */
    @PluginMethod
    public void cached(PluginCall call) {
        call.resolve(state(true, null));
    }

    /** Updates consent information; resolves with ok=false and the stored state when the update fails. */
    @PluginMethod
    public void update(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) { call.resolve(state(false, null)); return; }
        ConsentRequestParameters.Builder params = new ConsentRequestParameters.Builder();
        String region = call.getString("debugGeography", "");
        if (debuggable() && !region.isEmpty()) {
            ConsentDebugSettings.Builder debug = new ConsentDebugSettings.Builder(getContext());
            switch (region) {
                case "eea": debug.setDebugGeography(ConsentDebugSettings.DebugGeography.DEBUG_GEOGRAPHY_EEA); break;
                case "us_state": debug.setDebugGeography(ConsentDebugSettings.DebugGeography.DEBUG_GEOGRAPHY_REGULATED_US_STATE); break;
                case "other": debug.setDebugGeography(ConsentDebugSettings.DebugGeography.DEBUG_GEOGRAPHY_OTHER); break;
                default: break;
            }
            String device = testDevice();
            if (device != null) debug.addTestDeviceHashedId(device);
            params.setConsentDebugSettings(debug.build());
        }
        info().requestConsentInfoUpdate(activity, params.build(), () -> call.resolve(state(true, null)), error -> call.resolve(state(false, error)));
    }

    /** Shows the consent form only when UMP says it is required; resolves with ok=false when it cannot load or show. */
    @PluginMethod
    public void showIfRequired(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) { call.resolve(state(false, null)); return; }
        activity.runOnUiThread(() -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity, error -> call.resolve(state(error == null, error))));
    }

    /** Reopens the privacy options form (offered in settings when the state says privacyOptions). */
    @PluginMethod
    public void showPrivacyOptions(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) { call.resolve(state(false, null)); return; }
        activity.runOnUiThread(() -> UserMessagingPlatform.showPrivacyOptionsForm(activity, error -> call.resolve(state(error == null, error))));
    }

    /** Debug builds only: forget the stored choice so a test can start over. */
    @PluginMethod
    public void reset(PluginCall call) {
        if (debuggable()) info().reset();
        call.resolve(state(debuggable(), null));
    }
}
