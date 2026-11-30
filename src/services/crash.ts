/**
 * Crash reports (Firebase Crashlytics, @capacitor-firebase/crashlytics; game-studio-pipeline 08): the same players as
 * Analytics. The manifest ships collection off; crash reports made while it is off wait on the phone.
 * - Measured (analyticsPlan not off): collection on, waiting reports go out.
 * - Not measured by the player's own answer (under 18, or「数据统计」switched off): collection off and waiting reports
 *   deleted, so nothing from that time is ever sent.
 * - Not decided yet (age not answered; region or EEA consent not known or not given): off, reports keep waiting and go
 *   out only if the player later becomes measured (Firebase's opt-in pattern).
 * Page script errors go up as non-fatal reports while on: one per distinct error per launch, at most 20. No custom
 * keys or logs with personal data; no user ID.
 */
export interface CrashPlugin {
  setEnabled(options: { enabled: boolean }): Promise<void>;
  deleteUnsentReports(): Promise<void>;
  recordException(options: { message: string; stacktrace?: { fileName?: string; functionName?: string; lineNumber?: number }[] }): Promise<void>;
  crash(options: { message: string }): Promise<void>;
}

export type CrashPlan = { on: boolean; discard: boolean };
/**
 * The crash plan from the age band, the Analytics mode (src/services/analytics.ts analyticsPlan) and the「数据统计」
 * setting: on exactly when Analytics is; waiting reports deleted once the player's own answer rules them out (under 18,
 * or the setting off); kept while the age, region or EEA consent is still open.
 */
export function crashPlan(band: 'under13' | 'teen' | 'adult' | null, analytics: 'off' | 'on' | 'consent', setting: boolean): CrashPlan {
  const on = band === 'adult' && setting && analytics !== 'off';
  return { on, discard: !on && band !== null && (band !== 'adult' || !setting) };
}
export const MAX_SCRIPT_ERRORS = 20;

export interface CrashReports {
  sync(): void;
  /** A page script error (non-fatal); dropped while off. */
  recordError(error: unknown): void;
  /** QA builds only: a real native crash, to see the first report arrive. */
  testCrash(): void;
  enabled(): boolean | null;
}

/** Frames from a JS stack ("at fn (file:line:col)" or "fn@file:line:col"), file names cut to the last path part. */
export function stackFrames(stack: string | undefined): { fileName?: string; functionName?: string; lineNumber?: number }[] {
  if (!stack) return [];
  const frames: { fileName?: string; functionName?: string; lineNumber?: number }[] = [];
  for (const line of stack.split('\n')) {
    const m = /^\s*at (?:(.+?) \()?(.+?):(\d+):\d+\)?\s*$/.exec(line) ?? /^\s*(.*?)@(.+?):(\d+):\d+\s*$/.exec(line);
    if (!m) continue;
    frames.push({ functionName: m[1] || '(anonymous)', fileName: m[2].split(/[\\/]/).pop()?.slice(0, 100), lineNumber: Number(m[3]) });
    if (frames.length >= 30) break;
  }
  return frames;
}

/** Message and frames of any thrown value; the key that makes two reports "the same error". */
export function describeError(error: unknown): { message: string; frames: ReturnType<typeof stackFrames>; key: string } {
  const e = error as { name?: unknown; message?: unknown; stack?: unknown } | null;
  const message = (e && typeof e === 'object' && typeof e.message === 'string' ? `${typeof e.name === 'string' ? e.name : 'Error'}: ${e.message}` : String(error)).slice(0, 300);
  const frames = stackFrames(e && typeof e === 'object' && typeof e.stack === 'string' ? e.stack : undefined);
  const top = frames[0];
  return { message, frames, key: `${message}|${top ? `${top.fileName}:${top.lineNumber}` : ''}` };
}

export function createCrashReports(plugin: CrashPlugin, plan: () => CrashPlan): CrashReports {
  let enabled: boolean | null = null, discarded = false, count = 0;
  const seen = new Set<string>();
  const quiet = (call: () => Promise<unknown> | undefined) => { try { void call()?.catch(() => undefined); } catch { /* Crash reports never affect play. */ } };
  const sync = () => {
    let next: CrashPlan = { on: false, discard: false };
    try { next = plan(); } catch { next = { on: false, discard: false }; }
    if (next.on) {
      discarded = false;
      if (enabled !== true) { enabled = true; quiet(() => plugin.setEnabled({ enabled: true })); }
      return;
    }
    if (enabled !== false) { enabled = false; quiet(() => plugin.setEnabled({ enabled: false })); }
    if (next.discard && !discarded) { discarded = true; quiet(() => plugin.deleteUnsentReports()); }
  };
  sync();
  return {
    sync,
    enabled: () => enabled,
    recordError(error) {
      if (!enabled || count >= MAX_SCRIPT_ERRORS) return;
      const { message, frames, key } = describeError(error);
      if (seen.has(key)) return;
      seen.add(key); count++;
      quiet(() => plugin.recordException(frames.length ? { message, stacktrace: frames } : { message }));
    },
    testCrash() { quiet(() => plugin.crash({ message: 'QA test crash' })); },
  };
}

/** The store app's Crashlytics plugin, when it is in the app. */
export function nativeCrashPlugin(): CrashPlugin | null {
  const cap = (globalThis as any).Capacitor;
  return cap?.isNativePlatform?.() ? cap.Plugins?.FirebaseCrashlytics ?? null : null;
}
