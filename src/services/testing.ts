declare const __STORE_BUILD__: boolean | undefined;
/**
 * The store app (Capacitor Android/iOS, docs/MOBILE.md) is built with __STORE_BUILD__ = true. It loads from
 * https://localhost, so the localhost checks below would otherwise switch test tools and free grants on.
 */
export const STORE_BUILD = typeof __STORE_BUILD__ !== 'undefined' && __STORE_BUILD__ === true;

/** Test-only access does not write completion records or change release unlock rules. */
export function isBrowserTestUnlock(hostname: unknown, search: string, store = STORE_BUILD): boolean {
  return !store && (hostname === 'localhost' || hostname === '127.0.0.1') && new URLSearchParams(search).get('unlock') === 'all';
}

/** Local previews skip advertising and coin charges unless exercising real flows. */
export function isBrowserTestConvenience(hostname: unknown, search: string, store = STORE_BUILD): boolean {
  return !store && (hostname === 'localhost' || hostname === '127.0.0.1') && new URLSearchParams(search).get('test') !== 'off';
}

export function isWechatTestUnlock(wxApi: any): boolean {
  try {
    const version = wxApi?.getAccountInfoSync?.()?.miniProgram?.envVersion;
    return version === 'develop' || version === 'trial';
  } catch { return false; }
}
