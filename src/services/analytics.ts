/**
 * Play analytics (store app, docs/MOBILE.md): a handful of named events so launch decisions rest on data —
 * retention, level funnel, ad views per player, purchases. Sent through @capacitor-firebase/analytics when that
 * plugin and the Firebase config are in the app; otherwise nothing is sent. Events never carry personal data.
 */
export type AnalyticsParams = Record<string, string | number>;
export interface AnalyticsGateway { log(name: string, params?: AnalyticsParams): void }

export function nativeAnalytics(): AnalyticsGateway | null {
  const cap = (globalThis as any).Capacitor;
  const plugin = cap?.isNativePlatform?.() ? cap.Plugins?.FirebaseAnalytics : null;
  if (!plugin) return null;
  return { log(name, params) { try { void plugin.logEvent({ name, params }).catch(() => undefined); } catch { /* Analytics never affects play. */ } } };
}
