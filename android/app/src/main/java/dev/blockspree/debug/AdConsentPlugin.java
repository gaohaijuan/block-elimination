package dev.blockspree.debug;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.ads.AgeRestrictedTreatment;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.RequestConfiguration;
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
 * Also the age side of ads (docs/ADS_AGE.md): the SDK's request setting by age only (under 18: CHILD treatment and
 * content rating G in every region; adults: rating T), applied before any ad request. No country is read.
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
        // The TCF keys UMP writes to the app's default preferences (IAB TCF v2.2): whether GDPR applies (EEA, UK,
        // Switzerland; -1 = not stored) and purpose 1, "store and/or access information on a device". Analytics follows
        // them there (studio rule 08 §2, src/services/analytics.ts). Only these two values, never the consent string.
        int gdpr = -1;
        boolean storage = false;
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(getContext().getPackageName() + "_preferences", Context.MODE_PRIVATE);
            Object applies = prefs.getAll().get("IABTCF_gdprApplies");
            if (applies instanceof Integer) gdpr = (Integer) applies;
            else if (applies instanceof String) gdpr = "1".equals(applies) ? 1 : "0".equals(applies) ? 0 : -1;
            Object purposes = prefs.getAll().get("IABTCF_PurposeConsents");
            storage = purposes instanceof String && ((String) purposes).startsWith("1");
        } catch (RuntimeException e) {
            gdpr = -1;
            storage = false;
        }
        out.put("gdprApplies", gdpr);
        out.put("storageConsent", storage);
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
        // Under 18 (the game's age answer, studio rule 2026-11-29): tagged under the age of consent, so UMP asks
        // nothing and shows no form. The ads SDK's own CHILD setting is made by configure(), UMP does not pass this on.
        params.setTagForUnderAgeOfConsent(Boolean.TRUE.equals(call.getBoolean("underAgeOfConsent", false)));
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

    /**
     * { treatment: "child" | "adult" }: a player under 18 is treated as a child (CHILD treatment, content rating G: no
     * personalised ads, no advertising ID, no third-party ad services; studio rule, user 2026-11-29), an adult gets rating T and
     * no treatment; everything else the SDK holds stays. Answers what the SDK now holds.
     */
    @PluginMethod
    public void configure(PluginCall call) {
        call.resolve(apply(call.getString("treatment", "child")));
    }

    /**
     * The same setting, then the SDK starts with it in place, in one call: the AdMob plugin's own initialize replaces the
     * whole request setting with a new one before MobileAds.initialize (no CHILD treatment), so it is not used (Codex
     * review 12-01, #6). Answers what the SDK holds once initialize has been called.
     */
    @PluginMethod
    public void initialize(PluginCall call) {
        JSObject set = apply(call.getString("treatment", "child"));
        if (!set.getBool("ok")) { call.resolve(set); return; }
        try {
            MobileAds.initialize(getContext(), status -> { });
        } catch (RuntimeException e) {
            set.put("ok", false);
            call.resolve(set);
            return;
        }
        call.resolve(held(true));
    }

    private JSObject apply(String treatment) {
        boolean child = !"adult".equals(treatment);
        try {
            RequestConfiguration next = MobileAds.getRequestConfiguration().toBuilder()
                .setMaxAdContentRating(child ? RequestConfiguration.MAX_AD_CONTENT_RATING_G : RequestConfiguration.MAX_AD_CONTENT_RATING_T)
                .setAgeRestrictedTreatment(child ? AgeRestrictedTreatment.CHILD : AgeRestrictedTreatment.UNSPECIFIED)
                .build();
            MobileAds.setRequestConfiguration(next);
            return held(true);
        } catch (RuntimeException e) {
            return held(false);
        }
    }

    /** What the SDK holds now: { ok, rating, treatment }. */
    private static JSObject held(boolean ok) {
        JSObject out = new JSObject();
        if (!ok) { out.put("ok", false); out.put("rating", ""); out.put("treatment", ""); return out; }
        RequestConfiguration now = MobileAds.getRequestConfiguration();
        out.put("ok", true);
        out.put("rating", now.getMaxAdContentRating());
        out.put("treatment", now.getAgeRestrictedTreatment() == null ? "" : now.getAgeRestrictedTreatment().name());
        return out;
    }

    /** Debug builds only: forget the stored choice so a test can start over. */
    @PluginMethod
    public void reset(PluginCall call) {
        if (debuggable()) info().reset();
        call.resolve(state(debuggable(), null));
    }
}
