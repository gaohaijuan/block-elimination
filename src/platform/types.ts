export type Rect = { x: number; y: number; w: number; h: number };
export type Metrics = {
  width: number;
  height: number;
  dpr: number;
  safeTop: number;
  safeBottom: number;
  /** WeChat menu button ("capsule") in logical px; nothing interactive may sit under or beside it. */
  capsule: Rect | null;
};
export type Haptic = 'light' | 'medium' | 'heavy';
export type Canvas2D = {
  width: number;
  height: number;
  getContext(type: '2d'): CanvasRenderingContext2D;
};

export interface Platform {
  kind: 'browser' | 'wechat';
  canvas: Canvas2D;
  metrics(): Metrics;
  createCanvas(width: number, height: number): Canvas2D;
  storageGet(key: string): unknown;
  storageSet(key: string, value: unknown): void;
  vibrate(kind: Haptic): void;
  /** A Web Audio context, or null when audio is unavailable. */
  audioContext(): AudioContext | null;
  /** Resolves true only when a rewarded video was watched to the end. */
  showRewarded(slot: 'revive'): Promise<boolean>;
  /** Development / trial builds: ads are skipped and labelled as such. */
  testMode: boolean;
  /** Browser preview draws a stand-in capsule so the reserved corner is visible. */
  drawsFakeCapsule: boolean;
  raf(cb: (t: number) => void): void;
}
