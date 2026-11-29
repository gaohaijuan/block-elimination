package dev.blockspree.debug;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.PlayGamesSdk;
import com.google.android.gms.games.SnapshotsClient;
import com.google.android.gms.games.snapshot.Snapshot;
import com.google.android.gms.games.snapshot.SnapshotMetadataChange;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * Cloud save through Google Play Games Services (docs/MOBILE.md「云存档」): one saved game holding the game's progress
 * saves as text. It works only in a build that carries a Play Games project id (store-release.json playGamesProjectId,
 * release builds only) for a player signed in to Play Games; otherwise every call says so and the game keeps its local
 * save. Between devices the saved game with the higher progress wins (the game sets it from levels, stars and best).
 */
@CapacitorPlugin(name = "CloudSave")
public class CloudSavePlugin extends Plugin {
    private static final String NAME = "block-spree-progress";
    private boolean ready = false;

    @Override
    public void load() {
        if (projectId().isEmpty()) return;
        try {
            PlayGamesSdk.initialize(getContext());
            ready = true;
        } catch (RuntimeException e) {
            ready = false;
        }
    }

    private String projectId() {
        int id = getContext().getResources().getIdentifier("game_services_project_id", "string", getContext().getPackageName());
        return id == 0 ? "" : getContext().getString(id).trim();
    }

    private static String message(Exception e) {
        return e == null || e.getMessage() == null ? "failed" : e.getMessage();
    }

    /** available: the build can use Play Games; signedIn: the player is signed in (Play Games signs in by itself at launch). */
    @PluginMethod
    public void status(PluginCall call) {
        JSObject out = new JSObject();
        out.put("available", ready);
        if (!ready || getActivity() == null) { out.put("signedIn", false); call.resolve(out); return; }
        PlayGames.getGamesSignInClient(getActivity()).isAuthenticated().addOnCompleteListener(task -> {
            out.put("signedIn", task.isSuccessful() && task.getResult().isAuthenticated());
            call.resolve(out);
        });
    }

    /** Play Games' own sign-in screen (the player taps the settings row). */
    @PluginMethod
    public void signIn(PluginCall call) {
        JSObject out = new JSObject();
        if (!ready || getActivity() == null) { out.put("signedIn", false); call.resolve(out); return; }
        PlayGames.getGamesSignInClient(getActivity()).signIn().addOnCompleteListener(task -> {
            out.put("signedIn", task.isSuccessful() && task.getResult().isAuthenticated());
            call.resolve(out);
        });
    }

    /** The saved game: { data: "" when there is none yet, progress, modified (ms) }. */
    @PluginMethod
    public void read(PluginCall call) {
        if (!ready || getActivity() == null) { call.reject("unavailable"); return; }
        SnapshotsClient snapshots = PlayGames.getSnapshotsClient(getActivity());
        snapshots.open(NAME, true, SnapshotsClient.RESOLUTION_POLICY_HIGHEST_PROGRESS).addOnCompleteListener(task -> {
            if (!task.isSuccessful()) { call.reject(message(task.getException())); return; }
            SnapshotsClient.DataOrConflict<Snapshot> result = task.getResult();
            Snapshot snapshot = result.isConflict() ? higher(result.getConflict().getSnapshot(), result.getConflict().getConflictingSnapshot()) : result.getData();
            if (result.isConflict()) snapshots.resolveConflict(result.getConflict().getConflictId(), snapshot);
            try {
                byte[] bytes = snapshot.getSnapshotContents().readFully();
                JSObject out = new JSObject();
                out.put("data", new String(bytes, StandardCharsets.UTF_8));
                out.put("progress", snapshot.getMetadata().getProgressValue());
                out.put("modified", snapshot.getMetadata().getLastModifiedTimestamp());
                if (!result.isConflict()) snapshots.discardAndClose(snapshot);
                call.resolve(out);
            } catch (IOException e) {
                if (!result.isConflict()) snapshots.discardAndClose(snapshot);
                call.reject(message(e));
            }
        });
    }

    /**
     * Writes { data, progress, description } over the saved game. With `expected` (the saved game's text as the game last
     * read or wrote it, "" for none) the write happens only if the saved game still holds exactly that; otherwise it is
     * rejected "changed" (another phone wrote meanwhile) and the game reads and compares again (src/services/cloud-save.ts).
     */
    @PluginMethod
    public void write(PluginCall call) {
        String data = call.getString("data");
        String expected = call.getString("expected");
        Long progress = call.getLong("progress");
        if (!ready || getActivity() == null) { call.reject("unavailable"); return; }
        if (data == null) { call.reject("no data"); return; }
        SnapshotsClient snapshots = PlayGames.getSnapshotsClient(getActivity());
        snapshots.open(NAME, true, SnapshotsClient.RESOLUTION_POLICY_HIGHEST_PROGRESS).addOnCompleteListener(task -> {
            if (!task.isSuccessful()) { call.reject(message(task.getException())); return; }
            SnapshotsClient.DataOrConflict<Snapshot> result = task.getResult();
            if (result.isConflict()) {
                Snapshot pick = higher(result.getConflict().getSnapshot(), result.getConflict().getConflictingSnapshot());
                snapshots.resolveConflict(result.getConflict().getConflictId(), pick);
                call.reject("conflict");
                return;
            }
            Snapshot snapshot = result.getData();
            if (expected != null) {
                String current;
                try {
                    byte[] bytes = snapshot.getSnapshotContents().readFully();
                    current = bytes == null ? "" : new String(bytes, StandardCharsets.UTF_8);
                } catch (IOException e) {
                    snapshots.discardAndClose(snapshot);
                    call.reject(message(e));
                    return;
                }
                if (!expected.equals(current)) {
                    snapshots.discardAndClose(snapshot);
                    call.reject("changed");
                    return;
                }
            }
            snapshot.getSnapshotContents().writeBytes(data.getBytes(StandardCharsets.UTF_8));
            SnapshotMetadataChange change = new SnapshotMetadataChange.Builder()
                .setDescription(call.getString("description", "Block Spree"))
                .setProgressValue(progress == null ? 0 : progress)
                .build();
            snapshots.commitAndClose(snapshot, change).addOnCompleteListener(done -> {
                if (done.isSuccessful()) call.resolve(); else call.reject(message(done.getException()));
            });
        });
    }

    private static Snapshot higher(Snapshot a, Snapshot b) {
        return b.getMetadata().getProgressValue() > a.getMetadata().getProgressValue() ? b : a;
    }
}
