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
import com.google.android.gms.games.snapshot.SnapshotContents;
import com.google.android.gms.games.snapshot.SnapshotMetadataChange;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * Cloud save through Google Play Games Services (docs/MOBILE.md「云存档」): one saved game holding the game's progress
 * saves as text. It works only in a build that carries a Play Games project id (store-release.json playGamesProjectId,
 * release builds only) for a player signed in to Play Games; otherwise every call says so and the game keeps its local
 * save. Conflicts between devices go to the game with both copies and are settled with what it chooses (read(), resolve()),
 * never by Play's progress-only policy (Codex retests of 0.9.4 and 0.9.6, review 12-01 #3).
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

    /**
     * A conflict read() handed to the game, until the game settles it with resolve(). Only the latest is kept; one
     * from before the app restarted is gone and simply comes back at the next read (Play keeps it until resolved).
     */
    private volatile SnapshotsClient.SnapshotConflict pending = null;

    /**
     * The saved game: { data: "" when there is none yet, progress, modified (ms) }. Conflicts are never left to Play's
     * automatic policy (which keeps the higher progress and drops the other phone's wallet), nor settled here: when two
     * phones committed from the same copy, both copies come back unresolved as { conflict: true, conflictId, data,
     * other }, and the game (src/services/cloud-save.ts settleConflict) chooses or merges them, wallets and orders
     * included, then calls resolve() with what the cloud keeps (Codex review 12-01, #3: a third phone lost one phone's
     * paid order because this plugin had already kept the other copy by progress).
     */
    @PluginMethod
    public void read(PluginCall call) {
        if (!ready || getActivity() == null) { call.reject("unavailable"); return; }
        SnapshotsClient snapshots = PlayGames.getSnapshotsClient(getActivity());
        snapshots.open(NAME, true, SnapshotsClient.RESOLUTION_POLICY_MANUAL).addOnCompleteListener(task -> {
            if (!task.isSuccessful()) { call.reject(message(task.getException())); return; }
            SnapshotsClient.DataOrConflict<Snapshot> result = task.getResult();
            try {
                JSObject out = new JSObject();
                if (result.isConflict()) {
                    SnapshotsClient.SnapshotConflict conflict = result.getConflict();
                    Snapshot a = conflict.getSnapshot(), b = conflict.getConflictingSnapshot();
                    out.put("data", text(a));
                    out.put("other", text(b));
                    out.put("conflict", true);
                    out.put("conflictId", conflict.getConflictId());
                    out.put("progress", a.getMetadata().getProgressValue());
                    out.put("modified", a.getMetadata().getLastModifiedTimestamp());
                    pending = conflict;
                } else {
                    Snapshot snapshot = result.getData();
                    try {
                        out.put("data", text(snapshot));
                        out.put("progress", snapshot.getMetadata().getProgressValue());
                        out.put("modified", snapshot.getMetadata().getLastModifiedTimestamp());
                    } finally { snapshots.discardAndClose(snapshot); }
                }
                call.resolve(out);
            } catch (IOException e) {
                call.reject(message(e));
            }
        });
    }

    /**
     * Settles the conflict read() returned: { conflictId, data, progress, description } becomes the one saved game.
     * Rejected "stale" when that conflict is no longer the one held (the game reads again), "conflict" when a newer one
     * arrived meanwhile (left for the next read).
     */
    @PluginMethod
    public void resolve(PluginCall call) {
        String id = call.getString("conflictId"), data = call.getString("data");
        Long progress = call.getLong("progress");
        if (!ready || getActivity() == null) { call.reject("unavailable"); return; }
        SnapshotsClient.SnapshotConflict conflict = pending;
        if (conflict == null || id == null || data == null || !id.equals(conflict.getConflictId())) { call.reject("stale"); return; }
        pending = null;
        SnapshotsClient snapshots = PlayGames.getSnapshotsClient(getActivity());
        SnapshotContents contents = conflict.getResolutionSnapshotContents();
        contents.writeBytes(data.getBytes(StandardCharsets.UTF_8));
        SnapshotMetadataChange change = new SnapshotMetadataChange.Builder()
            .setDescription(call.getString("description", "Block Spree"))
            .setProgressValue(progress == null ? 0 : progress)
            .build();
        snapshots.resolveConflict(id, conflict.getSnapshot().getMetadata().getSnapshotId(), change, contents).addOnCompleteListener(done -> {
            if (!done.isSuccessful()) { call.reject(message(done.getException())); return; }
            SnapshotsClient.DataOrConflict<Snapshot> settled = done.getResult();
            if (settled == null || settled.isConflict()) { call.reject("conflict"); return; }
            snapshots.discardAndClose(settled.getData());
            call.resolve();
        });
    }

    private static String text(Snapshot snapshot) throws IOException {
        byte[] bytes = snapshot.getSnapshotContents().readFully();
        return bytes == null ? "" : new String(bytes, StandardCharsets.UTF_8);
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
        snapshots.open(NAME, true, SnapshotsClient.RESOLUTION_POLICY_MANUAL).addOnCompleteListener(task -> {
            if (!task.isSuccessful()) { call.reject(message(task.getException())); return; }
            SnapshotsClient.DataOrConflict<Snapshot> result = task.getResult();
            // Two copies in the cloud: left for read() to settle (it keeps the other phone's copy and the game compares).
            if (result.isConflict()) { call.reject("conflict"); return; }
            Snapshot snapshot = result.getData();
            if (expected != null) {
                String current;
                try {
                    current = text(snapshot);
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
}
