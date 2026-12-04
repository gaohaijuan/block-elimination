import { advanceLevelTime, applyBomb, findHint, applyBulldozer, canPlacePiece, createGame, createLevel, getLevelGoals, getLevelTimeRemaining, isLevelExpired, getPieceBounds, hasMove, hasPlacement, placePiece, refreshPieces, requestHint, reviveGame, rotatePiece, unlockExtraSlot, TUTORIAL_MOVE, findLevel, STEEL, CRATE, CRATE_CRACKED, STONE, TIMER_START, type Cell, type Destruction, type GameState, type Hint, type Piece } from '../core/game';
import { LEVELS } from '../core/levels';
import { applyLevelVersion, judgeVersion, levelTarget, levelVersions, shippedVersion } from '../core/level-tuning';
import { casualMove, CheckTally, startCheckGame, stepCheckGame, type BotKind, type CheckGame, type CheckResult } from '../core/bots';
import { changedLevels, pickVersion, resolveVersion, sanitizeTuner, setPreset, TUNER_PRESETS, type TunerState } from '../tuner/model';
import { drawTuner, drawTunerGrid, type TunerTheme, type TunerVerdict } from '../tuner/panel';
import type { LevelDefinition, LevelGoalKind } from '../core/level-types';
import type { RewardedGateway, RewardPlacement, RewardResult } from '../services/rewarded';
import { clearLosses, easeFor, getNextLevelIndex, isLevelUnlocked, isProtectedLevel, lossesOn, markGifted, markLessonSeen, markLevelComplete, markSwapTaught, markUnlocked, recordLoss, sanitizeCampaign, SWAP_LESSON_LEVEL, TOOL_UNLOCKS, type CampaignProgress } from '../services/campaign';
import { completeLevel, rateLevelStars, consumeInventory, doubleReward, grantInventory, purchaseInventory, sanitizeEconomy, TOOL_PRICES, type CompletionReward, type EconomyState, type InventoryKind } from '../services/economy';
import type { AgeBand } from '../services/ad-eligibility';
import { levelName, type AnalyticsGateway, type AnalyticsParams } from '../services/analytics';
import { claimTask, recordTask, sanitizeTasks, taskOrder, tasksBadge, tasksFor, TASK_COINS, TASK_VIDEO_TIMES, type TaskKind } from '../services/tasks';
import type { CloudState } from '../services/cloud-save';
import { checkNoAds, closePurchase, coinBonus, COIN_PACKS, grantPurchase, hasPurchase, onSale, reopenPurchase, restoreNoAds, productDef, PRODUCTS, superPackLeft, type BillingGateway, type ProductId, type Purchase, type StorePrice } from '../services/purchases';
import type { AdDiagnostics, ConsentDebug } from '../services/admob';
import { sanitizeRun, type SavedRun } from '../services/run';
import { createUnavailableLeaderboard, type LeaderboardGateway, type LeaderboardResult, type LeaderboardScope } from '../services/leaderboard';
import { COLOR_NAMES, TILE_IDS, STAR_TILE_IDS } from '../core/colors';
import { UiAssets } from './assets';
import { WIN, clamp01, drawWinFx, easeOutBack, easeOutBounce, easeOutQuad, makeWinFx, type WinFx } from './win-fx';
import { isLevelUntimed } from '../core/game';
import { Sound } from './sound';
import { PraiseArt, digitSprites, wordSprite } from './praise';
import { PageArt } from './page-art';
import { cheapestEmpty, emptyYard } from '../services/yard';
import { YARD_HOME } from '../config/yard';
import { YardPage, type YardHost } from './yard-page';
import { SpriteCache, StillLayer, type LayerFactory } from './bake';
import { SUBPACKAGES, PRAISE_PACK, type ArtPack } from './packs';
import type { PageSprite } from './pages-data';
import {
  CHECKIN_REWARDS, FREE_COINS, PACK_CONTENTS, PACK_PRICE, STAMINA_MAX, STAMINA_REFILL_PRICE, addStamina, buyPack, checkinStatus,
  applyReward, claimCheckin, claimFreeCoins, dayKey, freeCoinsLeft, refillStamina, regenStamina, sanitizeMeta, staminaWaitMs, useStamina,
  type MetaState, type Reward,
} from '../services/meta';
import type { PraiseSprite } from './praise-data';
import { policyPageFor } from '../config/policy-page';
import { t as tx, N, LOCALES, getLocale, setLocale, isLocale, fontStack, hasBundledFont, type Locale } from '../i18n';

type Rect = { x: number; y: number; w: number; h: number };
type Drag = { index: number; startX: number; startY: number; x: number; y: number; touch: boolean; moved: boolean; liftAt: number; lineKey: string };
/** `shard`: a broken-off corner of that colour's clay tile, `crop` = [u, v, size] of the tile picture (0–1). */
type Particle = { x: number; y: number; vx: number; vy: number; size: number; color: string; born: number; life: number; star?: boolean; dust?: boolean; chip?: PageSprite; shard?: number; crop?: [number, number, number] };
type FloatText = { text: string; x: number; y: number; at: number; color: string; size: number; dur: number; sprites?: PraiseSprite[] };
type ColorCell = Cell & { tone: number };
type ClearFx = { at: number; cells: ColorCell[]; rows: number[]; columns: number[]; combo: number; tone: number; cx: number; cy: number };
type ReturnFx = { at: number; index: number; piece: Piece; x: number; y: number };
type DestructivePower = 'bomb' | 'bulldozer';
/** Reward placements that belong to in-game tools (the rest are home-screen rewards). */
type PowerPlacement = Exclude<RewardPlacement, 'stamina' | 'checkinDouble' | 'freeCoins' | 'extraSlot' | 'taskTriple'>;
type Options = {
  canvas: any; width: number; height: number; pixelRatio: number; safeTop?: number; safeBottom?: number; headerCenterY?: number;
  requestFrame: (callback: (time: number) => void) => number; cancelFrame: (id: number) => void;
  onFeedback?: (kind: FeedbackKind) => void; onStatus?: (text: string) => void;
  /** Loading screen finished (art loaded or timed out); `ms` since the app was created. */
  onBooted?: (ms: number) => void;
  audioFactory?: () => AudioContext | null; /** A recorded sound's bytes (assets/audio/<name>.wav); none: synthesised tones (src/ui/sound.ts). */ audioLoad?: (name: string) => Promise<ArrayBuffer>; initialSound?: boolean; onSoundChange?: (on: boolean) => void; version?: string;
  /** Language (src/i18n): the saved choice, else the system language. Absent = Simplified Chinese. */
  locale?: string; onLocaleChange?: (locale: Locale) => void;
  /** Stamina / check-in / shop limits (docs/SYSTEMS.md). */
  initialMeta?: unknown; onMetaChange?: (meta: MetaState) => void;
  /** Difficulty tuner choices (test builds only, docs/TUNER.md). */
  initialTuner?: unknown; onTunerChange?: (state: TunerState) => void;
  /** 'home' (default) or 'game'; first-time players always start in the endless tutorial. */
  startScreen?: 'home' | 'game';
  /** Test entry only: levels do not consume stamina. */
  staminaFree?: boolean;
  onShare?: () => void;
  rewarded?: RewardedGateway;
  /** Real-money store (src/services/purchases.ts); absent = coins-only shop (WeChat, plain web). */
  billing?: BillingGateway;
  /**
   * The free preview of the paid items (Play reviewers, anyone; docs/SYSTEMS.md §5): enter() sets the real save aside
   * and every product is then granted without paying into a temporary copy; exit() or closing the app brings the real
   * save back. `ended` marks the launch right after one ended.
   */
  paidPreview?: { active(): boolean; enter(): void; exit(): void; ended?: boolean };
  /**
   * Store app: the cloud save (src/services/cloud-save.ts, Google Play Games): a settings row signs in or syncs, and a
   * sheet on the home page offers a cloud save that got further than this phone. `restored` marks the launch right
   * after the cloud save replaced this phone's.
   */
  cloudSave?: { state(): CloudState; signIn(): Promise<boolean>; syncNow(): Promise<boolean>; acceptOffer(): void; declineOffer(): Promise<boolean>; restored?: boolean };
  /**
   * Store app (docs/ADS_AGE.md): the neutral birth-month question, asked once on the home screen and skippable; who
   * may see ads follows the answer (src/services/ad-eligibility.ts). A skipped question can be answered in settings.
   */
  ageGate?: { state(): 'ask' | 'answered'; answer(band: AgeBand): void };
  /** When owned purchases are asked again after a purchase that was not delivered (ms after it); PURCHASE_CHECKS_MS. */
  purchaseChecksMs?: readonly number[];
  /** Store app: play events (src/services/analytics.ts). */
  analytics?: AnalyticsGateway;
  /** Store app: Google UMP privacy options (a settings entry appears when the region requires it). */
  privacy?: { required(): boolean; show(): Promise<void> };
  /** Settings「数据统计」(studio rule 08 §2): shown to players who answered 18 or over; on by default, off stops collection. */
  analyticsSetting?: { visible(): boolean; on(): boolean; set(on: boolean): void };
  /** Store app: the public privacy policy page (a settings row once it is set), opened outside the game by openUrl. */
  privacyPolicyUrl?: string;
  /** The Chinese page, opened instead when the game is in Chinese (zh-*). */
  privacyPolicyUrlZh?: string;
  openUrl?: (url: string) => void;
  /** Store test builds only: the consent and ad diagnostics page (src/services/admob.ts). */
  adDiagnostics?: AdDiagnostics;
  /** Cloud ad switch (src/services/remote-ads.ts); false hides every ad entry. Absent = shown (previews). */
  adsAvailable?: () => boolean;
  initialBest?: number; onBest?: (score: number) => void;
  tutorialSeen?: boolean; onTutorialSeen?: () => void;
  initialCampaign?: unknown; onCampaignChange?: (progress: CampaignProgress) => void;
  /** Throws when the wallet could not be stored (a store order then stays unfinished, src/ui/game.ts deliver). */
  initialEconomy?: unknown; onEconomyChange?: (economy: EconomyState) => void;
  leaderboard?: LeaderboardGateway;
  testUnlockAll?: boolean;
  testConvenience?: boolean;
  imageFactory?: () => any;
  assetBasePath?: string;
  /** Mini game subpackages (src/ui/packs.ts). Without it every image loads from assetBasePath at once. */
  assetPacks?: AssetPacks;
  /** Vibration switch (settings); absent = on. */
  initialVibration?: boolean; onVibrationChange?: (on: boolean) => void;
  /** The campaign level under way (src/services/run.ts): restored at start, saved after moves and in the background. */
  initialRun?: unknown; onRunChange?: (run: SavedRun | null) => void;
  /** Off-screen canvases for still layers and soft shadows (src/ui/bake.ts); absent = everything drawn each frame. */
  createLayer?: LayerFactory;
  /**
   * Test builds only: frame meter (docs/PERFORMANCE.md). Each move, from the touch to the end of its effects, is timed
   * frame by frame; the result shows under the tools and goes to `onFrames` (the console, so `adb logcat` sees it).
   */
  frameMeter?: boolean; onFrames?: (line: string) => void;
};
export type AssetPacks = {
  /** Downloads one subpackage; resolves false on failure. `onProgress` gets 0–1. */
  load(name: Exclude<ArtPack, 'main'>, onProgress: (progress: number) => void): Promise<boolean>;
  /** Folder holding that subpackage's files, e.g. 'art/'. */
  base(name: Exclude<ArtPack, 'main'>): string;
};
const LEAVE_SHEET_H = 200;
const SETTINGS_SHEET_H = 348;
/** How far the result ribbon rises above its panel. */
const RESULT_RIBBON = 40;
/** The loading screen gives up waiting after this long and opens the game with whatever has arrived. */
const BOOT_TIMEOUT_MS = 12000;
/** Follow-up checks of owned purchases after a purchase that was not delivered (ms after it): about 2½ minutes. */
const PURCHASE_CHECKS_MS = [0, 2_000, 5_000, 10_000, 20_000, 40_000, 80_000];
/** B soft-clay text colours: dark cocoa ink on cream and apricot, cream on terracotta, orange and moss buttons. */
const C = { ink: '#5a3322', muted: '#8d634d', cream: '#fff3e2', good: '#4f8a35', warn: '#c2452c', rule: '#d9b59b' };
/**
 * Clay buttons by meaning (B pages): terracotta the main action, mint secondary, burnt orange watches a video,
 * cream pays coins, moss pays real money, grey cannot be pressed. Light buttons take cocoa words, dark ones cream.
 */
type ButtonArt = 'btn_terracotta' | 'btn_mint' | 'btn_orange' | 'btn_cream' | 'btn_moss' | 'btn_disabled';
/** One part of a label row (GameApp.row): an icon in a w × h box, or lines of words. */
type RowPart = { icon: PageSprite; w: number; h: number } | { lines: { text: string; size: number; color: string }[] };
/** A column of rows (row(), rowColumn()): the lead slot's width and the words' width every row shares. */
type RowColumn = { lead: number; words: number; ink: number; scale: number };
const BUTTON_INK: Record<ButtonArt, string> = { btn_terracotta: C.cream, btn_orange: C.cream, btn_moss: C.cream, btn_mint: C.ink, btn_cream: C.ink, btn_disabled: '#8f7d71' };
/** Clay too saturated for small cream words to stand out (contrast under 4.5:1): their words are large (pageButton). */
const SATURATED: ReadonlySet<ButtonArt> = new Set(['btn_terracotta', 'btn_orange']);
/** Large words by WCAG: 14 pt bold (18.66 px) or more, which need only 3:1. */
const LARGE_WORDS = 19;
const BUTTON_FILL: Record<ButtonArt, string> = { btn_terracotta: '#c8583f', btn_orange: '#e3701f', btn_moss: '#41674e', btn_mint: '#a9cfac', btn_cream: '#f6dcc0', btn_disabled: '#c9bab0' };
const TONES = [
  { light: '#ffaaa2', base: '#f75e58', dark: '#b83132', edge: '#ffddd4' },
  { light: '#ffe58c', base: '#fdc321', dark: '#bd8615', edge: '#fff2b4' },
  { light: '#b3ee77', base: '#75d239', dark: '#438d24', edge: '#e2ffba' },
  { light: '#86c5ff', base: '#2d86ef', dark: '#1455a7', edge: '#d9edff' },
  { light: '#e4a0ff', base: '#b857e9', dark: '#73339d', edge: '#f4dbff' },
];
/** Font stack for the current language (src/i18n); reset when the language changes. */
let FONT = fontStack();
/** Runs of Latin (with Vietnamese and punctuation) and of every other script; each gets its own bold check. */
const SCRIPT_RUNS = /[\u0000-\u036f\u1e00-\u1eff\u2000-\u206f]+|[^\u0000-\u036f\u1e00-\u1eff\u2000-\u206f]+/g;
const LATIN_RUN = /^[\u0000-\u036f\u1e00-\u1eff\u2000-\u206f]/;
const BOLD_SAMPLE: Partial<Record<Locale, string>> = { 'zh-Hant': '國', ko: '한', th: 'ก', ru: 'Ж' };
/** Stroke that stands in for a missing bold face, as a share of the font size (half of it lands outside the glyph). */
const FAUX_BOLD = .055;
// Difficulty tuner (docs/TUNER.md): names for curve roles and verdicts, and the live check's games per bot.
const ROLE_NAMES: Record<string, string> = { learn: '学习', easy: '简单', normal: '普通', hard: '困难', boss: 'Boss' };
const VERDICT_NAMES: Record<TunerVerdict, string> = { ok: '达标', easy: '偏易', hard: '偏难' };
const LIVE_CHECK_RUNS: Record<BotKind, number> = { expert: 8, casual: 40 };
const DOCK_KINDS: readonly InventoryKind[] = ['hint', 'rotate', 'refresh', 'bomb', 'bulldozer'];
/** The order a won level's sheet buttons pop in, by button index (next, retry, map, double, …). */
const WIN_BUTTON_ORDER = [0, 2, 3, 1, 4];
const TOOL_NAMES: Record<InventoryKind, string> = { hint: N('提示'), rotate: N('旋转'), refresh: N('换块'), bomb: N('炸弹'), bulldozer: N('推土机') };
const TOOL_DETAILS: Record<InventoryKind, string> = { hint: N('标出一块方块和它的可放位置'), rotate: N('试转候选方块，放入后消耗一次'), refresh: N('将剩余候选变成容易放入的单格'), bomb: N('清除一片 3×3 区域，腾出新空间'), bulldozer: N('清空底部三排，让棋盘重新舒展') };
let appSequence = 0;
/** Feel tuning: lift, landing, clear stagger and shake. Times in ms, distances in cells. */
/** The light behind three stars: half-width and half-height in logical units (see starGlow). */
const STAR_GLOW = { rx: 150, ry: 50 };
/** How hard a clear knocks the tray: one line a little, each more line and each combo step harder. */
export const shakePower = (lines: number, combo: number) => lines <= 0 ? 0 : Math.min(10, 2.6 + (lines - 1) * 2 + Math.max(0, combo - 1) * .8);
/** Phone vibration kinds: a drag tick, a block set down, a clear, a big clear (2+ lines, combo 3+, a blast), a win. */
export type FeedbackKind = 'tick' | 'place' | 'clear' | 'big' | 'win';
/** How long the home page's yard hint shows on each visit before it fades (docs/YARD.md §8.3). */
const YARD_HINT_MS = 6000;
/** The fingertip of tutorial_hand drawn at 34 x 44, from its centre (the sprite is 100 x 128 with the tip at 32, 4). */
const HAND_TIP = { x: -6, y: -21 };
/** How long the +1-slot hand shows once a candidate stops fitting (baseline 62). */
const SLOT_HINT_MS = 5000;
/** The yard hint's finger: 70° right of straight up, so it comes from the lower left over the platform. */
const HAND_DIR = 70 * Math.PI / 180;
const FEEL = { liftMs: 110, touchLift: 1.25, mouseLift: .35, snapReach2: .72, landMs: 260, nudgeMs: 170, clearDelay: 40, clearStagger: 22, clearFlash: 70, clearShrink: 260, shakeMs: 300 };
const PRAISE = ['', N('漂亮!'), N('太棒了!'), N('完美!'), N('无敌了!')];
/**
 * Endless shows score / best / combo in the header and floats "+N" over each clear
 * (user decision 2026-11-17). Campaign levels still keep score and balances off the play screen.
 */
const SHOW_SCORE = true;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
/**
 * Level map (B P02): a garden path climbs a seamless grass tile; levels alternate left and right of the middle,
 * one row apart, joined by clay path pieces; hard and boss levels are bigger and sit on clouds.
 */
// The path art is drawn for rows 120 apart with levels ±95 from the middle; the map shows it at 3/4 so about
// seven levels fit on a phone (P02 shows nodes about 70 wide).
const MAP_K = .75, MAP_STEP = 120 * MAP_K, MAP_BASE = 150, MAP_TOP = 100, MAP_SIDE = 95 * MAP_K, MAP_TILE_H = 480;
/**
 * Where the clay disc sits in each node picture (measured from the art): its centre's height as a share of the
 * picture's height, then its horizontal and vertical radius as shares of the picture's width.
 */
const NODE_DISC: Partial<Record<PageSprite, readonly [number, number, number]>> = {
  node_done: [.448, .474, .5], node_current: [.492, .435, .442], node_locked: [.471, .474, .498],
  node_hard: [.439, .451, .476], node_hard_locked: [.475, .475, .504], node_boss: [.455, .479, .505], node_boss_locked: [.444, .479, .523],
};
/** Hard and boss discs are multiplied by these so they read apart from ordinary levels (user 2026-11-27). */
const NODE_TINT = { hard: '#f7a07c', boss: '#c39be6' } as const;
type MapNode = { index: number; side: -1 | 1; wy: number; kind: 'normal' | 'hard' | 'boss' };
/** Chain bombs go off one after another, this many ms apart. */
const BLAST_STAGGER = 120;
const GUIDE_IDLE_MS = 4000;
const GUIDE_ANIMATION_MS = 6500;
const within = (p: { x: number; y: number }, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/** All visible game UI is drawn here. No DOM or WeChat globals. */
export class GameApp {
  state: GameState;
  private options: Options;
  private ctx: CanvasRenderingContext2D;
  private assets: UiAssets;
  private sprites: SpriteCache;
  private stillScene: StillLayer;
  private stillBg: StillLayer;
  private stillBoard: StillLayer;
  /** This frame's still scene already holds the board tray (drawBoard skips it). */
  private trayInScene = false;
  /** Frame meter (test builds): timestamps of the move being timed, and the last move's result. */
  private meter: { stamps: number[]; until: number; lines: number } | null = null;
  private meterText = '';
  private prebakeTimer: ReturnType<typeof setTimeout> | null = null;
  /** A level run is in storage (so leaving the campaign clears it once). */
  private runSaved = false;
  private width = 390;
  private height = 844;
  private ratio = 1;
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  private logicalH = 844;
  private safeTop = 20;
  private safeBottom = 12;
  private headerScale = 1;
  private nativeHeader = false;
  private resizeMetrics: { safeTop: number; safeBottom: number; headerCenterY?: number } = { safeTop: 20, safeBottom: 12 };
  private board: Rect = { x: 22, y: 188, w: 346, h: 346 };
  private slots: Rect[] = [];
  private tray = { y: 0, h: 94 };
  private powerButtons: Rect[] = [];
  private dock: Rect[] = [];
  private feedbackEnabled = true;
  private acquireKind: InventoryKind | null = null;
  private acquireMessage = '';
  private acquiredAt = 0;
  private acquiredKind: InventoryKind | null = null;
  private goalPulseAt = 0;
  private earnedStarAt = 0;
  private powerUses = { refresh: 0, rotate: 0, revive: 0 };
  private powerGrants = { refresh: 3, rotate: 3 };
  private rewardBusy = false;
  /** Store prices by product; a product without one can't be bought. 'failed' retries on the next shop visit. */
  private storePrices: Partial<Record<ProductId, StorePrice>> = {};
  private storeStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private buying = false;
  private reconciling = false;
  private reconcileAgain = false;
  private purchaseChecks: ReturnType<typeof setTimeout>[] = [];
  /** This run already counted toward the "play N games" task. */
  private taskRunNoted = false;
  private sessionVersion = 0;
  private rotationMode = false;
  private rotationOriginals: (Piece | null)[] | null = null;
  private rotationGuideAt = 0;
  private powerMessage = '';
  private frame: number | null = null;
  private paused = false;
  private disposed = false;
  /** Settings sheet is showing the "leave this level?" confirmation instead of its menu. */
  private leaveConfirm = false;
  /** Loading screen: true until the subpackages and their images have arrived (or BOOT_TIMEOUT_MS). */
  private booting = false;
  private bootAt = 0;
  private bootTimer: ReturnType<typeof setTimeout> | null = null;
  private packProgress = new Map<string, number>();
  private selected = -1;
  private ghost: Hint | null = null;
  private hint: Hint | null = null;
  private drag: Drag | null = null;
  private pendingButton = -1;
  private pendingBoard = false;
  private particles: Particle[] = [];
  private flash: Cell[] = [];
  private flashAt = 0;
  private clearFx: ClearFx | null = null;
  /** Lab bombs: blast centres in chain order, each offset by BLAST_STAGGER. */
  private blastFx: { at: number; centers: Cell[] } | null = null;
  private destructionFx: { kind: DestructivePower; at: number; area: Cell[] } | null = null;
  private pendingDestruction: { kind: DestructivePower; at: number; impactMs: number; before: GameState; currentBoard: number[][]; column: number; charged: boolean; effect: Destruction; version: number } | null = null;
  private levelClockAt: number | null = null;
  private levelClockTimer: ReturnType<typeof setTimeout> | null = null;
  private levelClockStarted = false;
  private placeFx: { at: number; cells: ColorCell[] } | null = null;
  private gainFx: { at: number; x: number; y: number; tone: number; star?: boolean; goalIndex?: number } | null = null;
  private returnFx: ReturnFx | null = null;
  private rejected = { index: -1, at: 0 };
  private scoreAt = 0;
  private bestScore = 0;
  private pop: { text: string; at: number; detail?: string; combo?: number } = { text: '', at: 0 };
  private toast = { text: '', at: 0 };
  private overlay: 'levels' | 'lesson' | 'swapLesson' | 'leaderboard' | 'settings' | 'acquire' | 'checkin' | 'stamina' | 'shop' | 'tasks' | 'homeSettings' | 'language' | 'tuner' | 'adDiag' | 'yard' | null = null;
  /** Decorate-the-yard (docs/YARD.md): a test-build preview over pretend data in 1.1.3. */
  private yardPage = new YardPage();
  /** The home page's picture of the yard (its own copy, so drawing home never touches the open page). */
  private homeYard = new YardPage();
  /** The yard's first-steps hint on the home page (docs/YARD.md §8.3): when this visit's showing began (0 = not yet),
   * how many times it has shown since start-up, and whether the yard was opened since start-up. */
  private yardHintFrom = 0;
  /** Baseline 62: when a candidate no longer fits, a hand taps the locked +1 slot for SLOT_HINT_MS (once a run). */
  private slotHintFrom = 0;
  /** Baseline 61: the Swap the lesson hands over is free (it does not take the stocked one). */
  private freeSwap = false;
  private swapLessonAt = 0;
  slotHintGeo: { tip: { x: number; y: number }; slot: { x: number; y: number; w: number; h: number } } | null = null;
  private yardHintShows = 0;
  /** Where the yard hint's fingertip and hand were drawn last (the smoke checks the tip is on the icon). */
  yardHintGeo: { tip: { x: number; y: number }; corners: { x: number; y: number }[]; centre: { x: number; y: number }; chip: { x: number; y: number; w: number; h: number } } | null = null;
  private yardOpened = false;
  /** The yard is in the app and web builds; the mini game does not carry its art yet (docs/YARD.md). */
  private get yardOn() { return !this.artPacks; }
  private yardArtAsked = false;
  /** The shop was opened from the yard (not enough coins): it opens on the coins and closes back to the yard. */
  private shopFromYard = false;
  private pagesBase = 'assets/pages/';
  private artPacks = false;
  /** Difficulty tuner (test builds): chosen versions, the level on screen and a running bot demo. */
  private tuner: TunerState = { preset: 'standard', picks: {} };
  private tunerLevel = 0;
  private diagTimer: ReturnType<typeof setTimeout> | 0 = 0;
  private autoplay: { kind: 'expert' | 'casual'; random: () => number; timer: ReturnType<typeof setTimeout> | null } | null = null;
  private tunerView: 'level' | 'grid' = 'level';
  /** Live check on the tuner page: the first games of the audit's list (src/core/bots.ts), played a slice per frame. */
  private liveCheck: { key: string; queue: { kind: BotKind; run: number }[]; total: number; game: CheckGame | null; tally: CheckTally;
    timer: ReturnType<typeof setTimeout> | null; result: CheckResult | null } | null = null;
  private screen: 'home' | 'game' = 'game';
  private pageArt: PageArt;
  private meta: MetaState;
  /** Tap targets registered while drawing the home screen and the new overlays; `hitsFloor` hides those under a dialog. */
  private hits: { id: string; rect: Rect }[] = [];
  private hitsFloor = 0;
  private pressedHit: string | null = null;
  private homeTimer: ReturnType<typeof setTimeout> | null = null;
  private campaignProgress: CampaignProgress;
  private testUnlockAll = false;
  private economy: EconomyState;
  private settlement: CompletionReward | null = null;
  /** The birth-month question while it is open: what is picked so far (a decade, then a year, then a month). */
  /** The age question is up (asked once, no skip: studio rule 2026-11-29). */
  private ageAsk = false;
  /** Coins the doubling added to this win (shown in the reward card). */
  private doubledBonus = 0;
  private levelRunId = '';
  private leaderboard: LeaderboardGateway;
  private rankingScope: LeaderboardScope = 'users';
  private rankingResult: LeaderboardResult | null = null;
  private rankingLoading = false;
  private rankingVersion = 0;
  private rankingReturn: 'levels' | null = null;
  private rankingLevelId: string | undefined;
  private runPrefix = '';
  /** Tree map scroll: world px above the bottom of the map viewport; drag state while a finger moves it. */
  private mapScroll = 0;
  private mapDrag: { y: number; scroll: number; moved: boolean; at: number; v: number } | null = null;
  private mapFling: { v: number; at: number } | null = null;
  /** Shop (Q03, B_shop): which tab shows, how far its list is scrolled, and the list's height from the last frame. */
  private shopTab: 'boosters' | 'coins' = 'boosters';
  /** The free preview's explanation sheet is open over the shop. */
  private previewAsk = false;
  private shopScroll = 0;
  private shopHeight = 0;
  private pageDrag: { y: number; scroll: number; moved: boolean } | null = null;
  private mapNodesCache: MapNode[] | null = null;
  private suspendedEndless: { state: GameState; uses: Record<'refresh' | 'rotate' | 'revive', number>; grants: Record<'refresh' | 'rotate', number> } | null = null;
  private resultAt = 0;
  /** The win celebration (src/ui/win-fx.ts) and the sounds of the win sequence already played for this result. */
  private winFx: WinFx | null = null;
  private winCues = { at: 0, played: new Set<string>() };
  private keyboardCell = { x: 0, y: 0 };
  private guideAt: number | null = null;
  private guideTimer: ReturnType<typeof setTimeout> | null = null;
  private sound: Sound;
  private praiseArt: PraiseArt;
  private floats: FloatText[] = [];
  private shake = { at: 0, power: 0 };
  private displayScore = 0;
  private bestAtRun = 0;
  private newBestShown = false;
  private lastStatus: GameState['status'] = 'playing';

  constructor(options: Options) {
    this.options = options;
    // Never answered (a new install, or a save from before the question): asked once on the home screen.
    if (this.ageState === 'ask') this.ageAsk = true;
    this.testUnlockAll = options.testUnlockAll === true;
    this.campaignProgress = sanitizeCampaign(options.initialCampaign);
    this.economy = sanitizeEconomy(options.initialEconomy);
    this.leaderboard = options.leaderboard ?? createUnavailableLeaderboard();
    this.state = createGame('endless', !options.tutorialSeen);
    this.runPrefix = `${Date.now().toString(36)}-${this.state.seed.toString(36)}-${++appSequence}`;
    // The tutorial counts as seen once its piece is placed (commit), not when it opens: a player who leaves at the age
    // question gets it next time (Codex review 12-01, #15).
    if (this.state.tutorial && !this.ageFirst) this.track('tutorial_begin');
    this.bestScore = Number.isFinite(options.initialBest) ? Math.max(0, Math.floor(options.initialBest!)) : 0;
    this.bestAtRun = this.bestScore;
    this.sound = new Sound(options.audioFactory ?? (() => null), options.audioLoad);
    setLocale(isLocale(options.locale) ? options.locale : 'zh-Hans'); FONT = fontStack();
    const packs = options.imageFactory ? options.assetPacks : undefined;
    const arrived = () => { this.checkBoot(); this.invalidate(); };
    this.praiseArt = new PraiseArt(options.imageFactory, (options.assetBasePath ?? 'assets/ui/').replace(/ui\/?$/, 'praise/'), arrived, Boolean(packs));
    this.pagesBase = (options.assetBasePath ?? 'assets/ui/').replace(/ui\/?$/, 'pages/'); this.artPacks = Boolean(packs);
    this.pageArt = new PageArt(options.imageFactory, this.pagesBase, arrived, packs ? ['main'] : undefined);
    this.praiseArt.setLocale(getLocale()); this.pageArt.setLocale(getLocale());
    this.booting = Boolean(options.imageFactory); this.bootAt = Date.now();
    if (this.booting) this.bootTimer = setTimeout(() => { this.bootTimer = null; if (this.booting) { this.booting = false; this.invalidate(); } }, BOOT_TIMEOUT_MS);
    if (packs) for (const name of SUBPACKAGES) {
      this.packProgress.set(name, 0);
      packs.load(name, progress => { this.packProgress.set(name, Math.min(.99, progress)); this.invalidate(); }).catch(() => false).then(() => {
        this.packProgress.set(name, 1);
        if (this.disposed) return;
        this.pageArt.load(packs.base(name) + 'pages/', [name]);
        if (name === PRAISE_PACK) this.praiseArt.load(packs.base(name) + 'praise/');
        arrived();
      });
    }
    this.meta = regenStamina(sanitizeMeta(options.initialMeta, Date.now()), Date.now());
    // A first launch stamps firstSeenAt; save it now so a reload doesn't restart the new-player offer.
    if (!(options.initialMeta as { firstSeenAt?: unknown } | null)?.firstSeenAt) void Promise.resolve().then(() => { if (!this.disposed) this.saveMeta(this.meta); });
    if (this.testTools) {
      let raw = options.initialTuner;
      try { if (typeof raw === 'string') raw = JSON.parse(raw); } catch { raw = null; }
      this.tuner = sanitizeTuner(raw, id => levelVersions(id).length);
      this.applyTuner();
    }
    this.sound.enabled = options.initialSound !== false;
    this.feedbackEnabled = options.initialVibration !== false;
    this.ctx = options.canvas.getContext('2d');
    this.sprites = new SpriteCache(options.createLayer); this.stillScene = new StillLayer(options.createLayer, true); this.stillBg = new StillLayer(options.createLayer, true); this.stillBoard = new StillLayer(options.createLayer);
    this.assets = new UiAssets(options.imageFactory, options.assetBasePath, arrived);
    this.checkBoot();
    this.resize(options.width, options.height, options.pixelRatio, options.safeTop, options.safeBottom, options.headerCenterY);
    // A level left running when the app was closed continues from its board: its stamina was already paid.
    const run = this.state.tutorial ? null : sanitizeRun(options.initialRun);
    if (run) {
      this.reset(run.state);
      this.powerUses = { ...run.uses }; this.powerGrants = { ...run.grants }; this.levelRunId = run.runId;
      this.saveRun();
    } else if (options.initialRun) this.runSaved = true;
    this.announce(this.state.tutorial ? tx('无限挑战。从三块中选出能填满空位的一块，学会消除后继续挑战最高分。') : tx('无限挑战。从空棋盘开始，填满整行或整列消除。'));
    if (!this.state.tutorial && options.startScreen !== 'game') this.goHome();
    this.refreshStore();
    if (options.paidPreview?.ended) this.notify(tx('已退出预览，原来的进度已恢复'));
    if (options.cloudSave?.restored) this.notify(tx('已从云存档恢复进度'));
  }

  resize(width: number, height: number, pixelRatio: number, safeTop = 20, safeBottom = 12, headerCenterY?: number) {
    if (this.disposed || width <= 0 || height <= 0) return;
    this.pointerCancel();
    this.width = width; this.height = height; this.ratio = Math.min(3, Math.max(1, pixelRatio));
    this.resizeMetrics = { safeTop, safeBottom, headerCenterY };
    // Fit landscape and compact screens without clipping controls or safe areas.
    this.scale = Math.min(width / 390, height / 670);
    this.logicalH = height / this.scale;
    this.offsetX = (width - 390 * this.scale) / 2; this.offsetY = 0;
    this.nativeHeader = typeof headerCenterY === 'number' && Number.isFinite(headerCenterY);
    this.safeTop = this.nativeHeader ? Math.max((safeTop - 8) / this.scale, headerCenterY! / this.scale - 18) : Math.max(28, safeTop / this.scale + 18);
    this.safeBottom = Math.max(14, safeBottom / this.scale);
    const available = this.logicalH - this.safeTop - this.safeBottom;
    const compact = available < 700;
    this.headerScale = compact ? .8 : 1;
    const headerHeight = compact ? 114 : 128;
    const slotHeight = compact ? 72 : 94;
    const trayGap = compact ? 20 : 36, toolGap = compact ? 20 : 30, toolHeight = compact ? 82 : 94;
    const budget = headerHeight + toolGap + toolHeight + trayGap + slotHeight;
    // 340 leaves room for the clay tray's rim (trayBox) inside the 390 page.
    const size = Math.min(340, Math.max(170, available - budget));
    const extra = Math.max(0, available - size - budget);
    this.board = { x: (390 - size) / 2, y: this.safeTop + headerHeight, w: size, h: size };
    const trayY = this.board.y + size + trayGap + extra * .34;
    this.tray = { y: trayY, h: slotHeight };
    this.layoutSlots();
    const toolY = this.logicalH - this.safeBottom - toolHeight;
    this.dock = DOCK_KINDS.map((_, i) => ({ x: 17 + i * 73, y: toolY, w: 64, h: toolHeight }));
    this.powerButtons = [this.dock[1], this.dock[2]];
    this.options.canvas.width = Math.round(width * this.ratio);
    this.options.canvas.height = Math.round(height * this.ratio);
    this.sprites.clear();
    this.invalidate();
  }

  private point(x: number, y: number) { return { x: (x - this.offsetX) / this.scale, y: (y - this.offsetY) / this.scale }; }
  private invalidate() {
    if (this.paused || this.disposed || this.frame !== null) return;
    this.frame = this.options.requestFrame(() => {
      this.frame = null;
      if (this.paused || this.disposed) return;
      this.draw();
      const now = Date.now();
      if ((this.state.level?.timers?.some(timer => timer.left <= 1) && !this.overlay) || (this.rotationMode && !this.overlay && this.state.status === 'playing') || (this.overlay === 'leaderboard' && this.rankingResult?.presentation === 'open-data') || (this.guideVisible() && now - this.guideAt! < GUIDE_ANIMATION_MS) || this.particles.length || now - this.flashAt < 320 || now - this.pop.at < 1000 || now - this.toast.at < 2300 || now - this.scoreAt < 420 || now - this.goalPulseAt < 700 || now - this.earnedStarAt < 850 || now - this.acquiredAt < 700 || now - this.rejected.at < 280 || (this.clearFx && now - this.clearFx.at < 1400) || (this.destructionFx && now - this.destructionFx.at < 1200) || (this.blastFx && now - this.blastFx.at < 700 + this.blastFx.centers.length * BLAST_STAGGER) || (this.placeFx && now - this.placeFx.at < FEEL.landMs) || (this.gainFx && now - this.gainFx.at < 780) || (this.returnFx && now - this.returnFx.at < 230) || (this.state.status !== 'playing' && now - this.resultAt < (this.state.status === 'won' ? WIN.endMs : 1300)) || (this.winFx && now - this.winFx.at < WIN.endMs) || this.floats.length || now - this.shake.at < FEEL.shakeMs || Math.round(this.displayScore) !== this.state.score || (this.drag?.moved && now - this.drag.liftAt < FEEL.liftMs + 30) || (this.overlay === 'levels' && this.mapFling) || (this.overlay === 'yard' && this.yardPage.animating(now)) || (this.screen === 'home' && !this.overlay && this.yardHintFrom > 0 && now - this.yardHintFrom < YARD_HINT_MS + 400) || (this.slotHintFrom > 0 && now - this.slotHintFrom < SLOT_HINT_MS + 400) || this.overlay === 'swapLesson') this.invalidate();
      else {
        // The stamina dialog's countdown shows whole seconds: one frame at the next second, not every frame (Codex
        // review #18: 66 draws a second on a still dialog).
        if (this.overlay === 'stamina' && this.meta.stamina < STAMINA_MAX) this.redrawAtNextSecond(now);
        this.prebakeSoon();
      }
    });
  }
  private secondTimer: ReturnType<typeof setTimeout> | null = null;
  private redrawAtNextSecond(now: number) {
    if (this.secondTimer !== null) return;
    this.secondTimer = setTimeout(() => { this.secondTimer = null; this.invalidate(); }, 1000 - now % 1000 + 5);
  }
  /**
   * Android back key: closes the top dialog or page, opens the pause menu during play, and returns false on the home
   * screen so the host can leave the app.
   */
  back(): boolean {
    if (this.disposed) return false;
    if (this.booting || this.rewardBusy || this.buying) return true;
    // The birth-month question on top: back skips it (as its own skip button), not the page under it.
    // The age question on top cannot be skipped: back does nothing until a band is picked.
    if (this.ageAsk && (this.screen === 'home' && this.overlay !== 'levels' || this.ageFirst)) return true;
    const o = this.overlay;
    this.pointerCancel();
    if (o === 'shop' && this.previewAsk) this.previewAsk = false;
    else if (o === 'language') this.overlay = 'homeSettings';
    else if (o === 'shop' && this.shopFromYard) this.closeShopToYard();
    else if (o === 'checkin' || o === 'stamina' || o === 'shop' || o === 'homeSettings' || o === 'tuner') this.overlay = null;
    else if (o === 'adDiag') this.overlay = 'homeSettings';
    else if (o === 'yard') { if (this.yardPage.back()) this.overlay = null; }
    else if (o === 'leaderboard') { this.closeRanking(); return true; }
    else if (o === 'levels') { if (this.screen === 'home') this.overlay = null; else this.returnToEndless(); }
    else if (o === 'acquire') { void this.acquireAction(2); return true; }
    else if (o === 'settings') { this.leaveAction(0); return true; }
    else if (o === 'lesson') { this.dismissLesson(); return true; }
    else if (o === 'swapLesson') { this.endSwapLesson(false); return true; }
    else if (this.screen === 'home') return false;
    else if (this.state.status === 'playing') { this.openSettings(); return true; }
    else return true; // A result screen keeps its own buttons.
    this.invalidate();
    return true;
  }
  pause() {
    this.sound.suspend();
    // A bomb or bulldozer still animating: its whole effect lands now, with the item taken, before the save, so a cold
    // start never finds the item gone and only the first columns swept (Codex review 12-01, #10).
    if (this.pendingDestruction && !this.disposed) this.advanceDestruction(this.pendingDestruction.at + 60_000, true);
    this.updateLevelClock(); if (!this.disposed) this.saveRun(); this.paused = true; this.stopLevelClock(); this.pointerCancel(); if (this.frame !== null) this.options.cancelFrame(this.frame); this.frame = null; }
  /**
   * Store app (Android Activity resumed / paused). Play's purchase screen is see-through, so the page never turns
   * hidden and resume() does not run when it closes; owned purchases are checked here instead.
   */
  foreground(active: boolean) {
    if (this.disposed) return;
    try { this.options.billing?.foreground?.(active); } catch { /* Optional. */ }
    if (active) void this.reconcilePurchases();
  }
  /** The cloud save's state moved (signed in, synced, an offer): the settings row and the offer redraw. */
  cloudChanged() { if (!this.disposed) this.invalidate(); }
  /** The age answer or the country changed who may see ads: entries show or hide. */
  ageChanged() { if (!this.disposed) { this.ageAsk = this.ageAsk || this.ageState === 'ask'; this.adsChanged(); } }
  private get ageState() { try { return this.options.ageGate?.state() ?? 'answered'; } catch { return 'answered'; } }
  /** A font arrived (the bundled bold face for this language): words are drawn again with it. */
  fontsChanged() {
    if (this.disposed) return;
    FONT = fontStack(); this.boldCheck = null;
    this.sprites.clear(); this.stillScene.clear(); this.stillBg.clear(); this.stillBoard.clear();
    this.invalidate();
  }
  resume() { if (this.disposed) return; this.sound.resume(); this.paused = false; this.levelClockAt = null; this.postponeGuide(); this.refreshStore(); this.announceResume(); this.invalidate(); }
  destroy() { if (this.secondTimer !== null) clearTimeout(this.secondTimer); this.secondTimer = null; this.purchaseChecks.forEach(clearTimeout); this.purchaseChecks = []; this.stopAutoplay(); this.stopLiveCheck(); if (this.diagTimer) clearTimeout(this.diagTimer); if (this.prebakeTimer !== null) clearTimeout(this.prebakeTimer); if (this.homeTimer !== null) clearTimeout(this.homeTimer); this.homeTimer = null; if (this.bootTimer !== null) clearTimeout(this.bootTimer); this.bootTimer = null; this.pause(); this.disposed = true; this.pendingDestruction = null; this.assets.dispose(); this.sessionVersion++; this.rankingVersion++; this.options.rewarded?.dispose(); this.leaderboard.dispose?.(); this.particles = []; this.clearFx = null; this.destructionFx = null; this.placeFx = null; this.gainFx = null; this.returnFx = null; this.sprites.clear(); this.stillScene.clear(); this.stillBg.clear(); this.stillBoard.clear(); }
  private stopLevelClock() {
    if (this.levelClockTimer !== null) clearTimeout(this.levelClockTimer);
    this.levelClockTimer = null; this.levelClockAt = null;
  }
  private updateLevelClock(now = Date.now()) {
    const running = !this.disposed && !this.paused && !this.overlay && !this.rewardBusy &&
      this.levelClockStarted && !this.pendingDestruction && this.state.status === 'playing' && Number.isFinite(getLevelTimeRemaining(this.state));
    if (!running) { this.stopLevelClock(); return; }
    if (this.levelClockAt !== null && now > this.levelClockAt) this.state = advanceLevelTime(this.state, now - this.levelClockAt);
    this.levelClockAt = now;
    if (this.levelClockTimer !== null) clearTimeout(this.levelClockTimer);
    this.levelClockTimer = null;
    if (isLevelExpired(this.state)) {
      this.stopLevelClock(); this.stopRotation(); this.pointerCancel(); this.selected = -1; this.ghost = null; this.hint = null;
      this.resultAt = now; this.announce(tx('本关时间用尽，可以免费重试。')); this.invalidate(); return;
    }
    const remaining = getLevelTimeRemaining(this.state);
    this.levelClockTimer = setTimeout(() => { this.levelClockTimer = null; this.updateLevelClock(); this.invalidate(); },
      Math.max(20, Math.min(1000, remaining % 1000 || 1000)));
  }
  private beginLevelClock() {
    if (this.levelClockStarted || this.state.mode !== 'level' || this.state.status !== 'playing' || !Number.isFinite(getLevelTimeRemaining(this.state))) return;
    this.levelClockStarted = true; this.levelClockAt = Date.now(); this.updateLevelClock();
  }
  private announce(text: string) { this.options.onStatus?.(text); }
  /** Spoken progress: the level's goals, or the endless score and lines. */
  private progressSummary() {
    return this.levelDefinition ? tx('第 {0} 关：{1}', this.levelDefinition.number, getLevelGoals(this.state).map(goal => `${this.goalName(goal.kind, goal.color)} ${Math.min(goal.current, goal.target)}/${goal.target}`).join(tx('，'))) + tx('。')
      : tx('{0}分，已消除{1}条线。', this.state.score, this.state.lines);
  }
  /** Back on the board (pause menu closed, app back from the background): the screen reader hears where play stands. */
  private announceResume() {
    if (this.screen === 'home' && !this.overlay) this.announce(tx('主页。可以闯关、无尽挑战、签到、进入商城和排行榜。'));
    else if (this.screen === 'game' && !this.overlay && this.state.status === 'playing') this.announce(`${tx('继续游戏')} · ${this.progressSummary()}`);
  }
  /** Saves the campaign level under way (src/services/run.ts), or clears the save once there is none. */
  private saveRun() {
    const state = this.originalState();
    const run: SavedRun | null = state.mode === 'level' && state.status === 'playing' && !state.tutorial && !this.autoplay
      ? { v: 1, state, uses: { ...this.powerUses }, grants: { ...this.powerGrants }, runId: this.levelRunId } : null;
    if (!run && !this.runSaved) return;
    this.runSaved = !!run;
    try { this.options.onRunChange?.(run); } catch { /* Storage must not interrupt play. */ }
  }
  private notify(text: string) { this.toast = { text, at: Date.now() }; this.announce(text); this.invalidate(); }
  private feedback(kind: FeedbackKind) { if (this.feedbackEnabled) this.options.onFeedback?.(kind); }
  private blocked(index: number) { const piece = this.state.pieces[index]; return !!piece && !this.state.tutorial && !hasPlacement(this.state.board, piece); }
  private rejectPiece(index: number) {
    this.rejected = { index, at: Date.now() }; this.selected = -1; this.ghost = null;
    this.sound.drop();
    this.notify(tx('这块暂时放不下，先试试亮着的木块'));
  }
  private get levelDefinition() { return findLevel(this.state.level?.id); }
  /** Test tools (difficulty tuner) exist in test builds only. */
  private get testTools() { return this.testConvenience || this.testUnlockAll; }
  private levelUnlocked(index: number) { return this.testUnlockAll || isLevelUnlocked(this.campaignProgress, index); }
  private difficultyLabel(level = this.levelDefinition) { return level ? `${level.learning ? tx('学习') : level.difficulty >= 8 ? tx('超难') : level.difficulty >= 7 ? tx('困难') : tx('普通')} · ${level.difficulty}/10` : ''; }
  private saveCampaign(progress: CampaignProgress) {
    this.campaignProgress = progress;
    try { this.options.onCampaignChange?.(progress); } catch { /* Storage failure leaves this session playable. */ }
  }
  /** False when storage refused it; the wallet in play keeps it either way (rewards and tools stay usable). */
  private saveEconomy(economy: EconomyState) {
    this.economy = economy;
    try { this.options.onEconomyChange?.(economy); return true; } catch { return false; }
  }
  private lessonKey() { return this.levelDefinition?.id ?? ''; }
  /** The first level of each mechanic (its learning level) explains it once. */
  private needsLesson() {
    return !!this.levelDefinition && this.levelDefinition.learning && !this.campaignProgress.lessonsSeen.includes(this.lessonKey());
  }
  private track(name: string, params?: AnalyticsParams) { try { this.options.analytics?.log(name, params); } catch { /* Never blocks play. */ } }
  /** A rewarded entry's reward has actually been paid (rewarded_ad_complete only says the video was watched); source ad,
   * ad_skip (No Ads: paid with no video) or test. */
  private rewardGranted(placement: RewardPlacement) { this.track('reward_granted', { placement, source: this.noAds ? 'ad_skip' : this.testConvenience ? 'test' : 'ad' }); }
  /** Today's tasks (a stored set from an earlier day reads as a fresh one). */
  private tasksToday() { const today = dayKey(Date.now()); return this.meta.tasks.date === today ? this.meta.tasks : sanitizeTasks(null, today); }
  /** Daily-task progress; a new day starts a fresh set. Tutorial moves never count (the check-in is not a move). */
  private noteTask(kind: TaskKind, amount = 1) {
    if (this.state.tutorial && kind !== 'checkin') return;
    const day = this.tasksToday(), next = recordTask(day, kind, amount);
    if (next !== this.meta.tasks) this.saveMeta({ ...this.meta, tasks: next });
  }
  /** A run just ended (won or lost; a revived run that ends again counts as the same game). */
  private noteResultTasks() {
    if (this.state.tutorial) return;
    if (!this.taskRunNoted) {
      this.taskRunNoted = true; this.noteTask('games');
      // Baseline 61: a run's loss counts once (a revived run that ends again is the same loss); a win ends the streak.
      if (this.levelDefinition && this.state.status === 'lost') this.saveCampaign(recordLoss(this.campaignProgress, this.levelDefinition.id));
    }
    if (this.levelDefinition && this.state.status === 'won' && this.campaignProgress.losses?.id === this.levelDefinition.id) this.saveCampaign(clearLosses(this.campaignProgress, this.levelDefinition.id));
    if (this.state.status === 'won' && this.levelDefinition) {
      this.noteTask('wins');
      if (rateLevelStars(this.levelDefinition.id, this.state.score) >= 3) this.noteTask('stars3');
    }
    if (this.state.status === 'lost' && this.state.mode === 'endless') this.noteTask('endless', this.state.score);
    if (this.levelDefinition) this.track('level_end', { level: this.levelDefinition.number, level_name: levelName(this.levelDefinition.number), success: this.state.status === 'won' ? 1 : 0, result: this.state.status, score: this.state.score,
      stars: this.state.status === 'won' ? rateLevelStars(this.levelDefinition.id, this.state.score) : 0 });
    else this.track('post_score', { score: this.state.score, level: 'endless', lines: this.state.lines });
  }
  private finishCampaignVictory() {
    if (!this.levelDefinition || this.state.status !== 'won') return;
    this.saveCampaign(markLevelComplete(this.campaignProgress, this.levelDefinition.id, undefined, this.testUnlockAll));
    if (this.settlement?.runId === this.levelRunId) return;
    const reward = completeLevel(this.economy, this.levelDefinition.id, this.state.score, this.levelRunId);
    if (reward) { this.settlement = reward; this.doubledBonus = 0; this.saveEconomy(reward.state); }
    try { void this.leaderboard.submit({ levelId: this.levelDefinition.id, score: this.state.score, stars: reward?.stars ?? 1 }).catch(() => {}); } catch { /* Cloud availability never blocks settlement. */ }
  }
  private modeButton(): Rect { return { x: -1000, y: -1000, w: 0, h: 0 }; }
  private hintButton(): Rect { return this.dock[0]; }
  private dockButtons(): Rect[] { return this.dock; }
  private settingsButton(): Rect { return { x: 12, y: this.safeTop - 2, w: 40, h: 40 }; }
  private sheetRect(height: number): Rect {
    const h = Math.min(height, this.logicalH - this.safeTop - this.safeBottom - 28);
    const shift = this.overlay === 'settings' || this.overlay === 'acquire' ? -12 : 0;
    return { x: 28, y: this.safeTop + (this.logicalH - this.safeTop - this.safeBottom - h) / 2 + shift, w: 334, h };
  }
  /** [0] both switch rows (sound on top, vibration below), [1] continue, [2] restart, [3] home, [4] close.
   *  While the leave confirmation shows: [0] keep playing, [1] go home, [2] close (back to settings). */
  private settingsButtons(): Rect[] {
    // P10: the pause sheet has two switch rows, continue across the sheet and restart and home side by side under it
    // (three in a row left 94 px each: French, Portuguese, Thai… shrank; text audit 2026-11-27); leaving asks with two.
    if (this.leaveConfirm) {
      const b = this.sheetRect(LEAVE_SHEET_H), w = (b.w - 54) / 2;
      return [{ x: b.x + 20, y: b.y + b.h - 70, w, h: 52 }, { x: b.x + 34 + w, y: b.y + b.h - 70, w, h: 52 }, { x: b.x + b.w - 40, y: b.y - 18, w: 48, h: 48 }];
    }
    const b = this.sheetRect(SETTINGS_SHEET_H), half = (b.w - 48) / 2;
    return [{ x: b.x + 20, y: b.y + 50, w: b.w - 40, h: 130 },
      { x: b.x + 20, y: b.y + b.h - 134, w: b.w - 40, h: 56 },
      { x: b.x + 20, y: b.y + b.h - 70, w: half, h: 52 }, { x: b.x + 28 + half, y: b.y + b.h - 70, w: half, h: 52 },
      { x: b.x + b.w - 40, y: b.y - 18, w: 48, h: 48 }];
  }
  private acquireButtons(): Rect[] {
    const b = this.sheetRect(374), ads = this.adsOn;
    // With ads off there is no video button (an empty hit box) and the coin purchase moves up into its place.
    return [
      ads ? { x: b.x + 24, y: b.y + 214, w: b.w - 48, h: 56 } : { x: 0, y: 0, w: 0, h: 0 },
      { x: b.x + 24, y: b.y + (ads ? 296 : 222), w: b.w - 48, h: 54 },
      { x: b.x + b.w - 40, y: b.y - 18, w: 48, h: 48 },
    ];
  }
  private openSettings() {
    this.stopRotation(); this.pointerCancel(); this.overlay = 'settings'; this.leaveConfirm = false; this.toast.at = 0;
    this.postponeGuide(); this.announce(tx('游戏设置。可调整音效和震动、继续游戏、重新开始或返回主页。')); this.invalidate();
  }
  private settingsAction(index: number) {
    if (index === 0) { this.toggleVibration(); this.announce(this.feedbackEnabled ? tx('震动反馈已开启') : tx('震动反馈已关闭')); }
    else if (index === 2) this.reset();
    else if (index === 3) {
      // A campaign level already cost stamina, so leaving it asks first.
      if (this.state.mode === 'level' && this.state.status === 'playing') { this.leaveConfirm = true; this.announce(tx('返回主页？本关进度会保留，可回来继续。')); }
      else { this.goHome(); return; }
    }
    else { this.overlay = null; this.postponeGuide(); this.announceResume(); }
    this.invalidate();
  }
  /** Leave confirmation: [0] keep playing closes the menu, [1] goes home (the level stays resumable), [2] returns to settings. */
  private leaveAction(index: number) {
    this.leaveConfirm = false;
    if (index === 1) { this.goHome(); return; }
    if (index === 0) { this.overlay = null; this.postponeGuide(); this.announceResume(); }
    this.invalidate();
  }
  private openAcquire(kind: InventoryKind) {
    this.acquireKind = kind; this.acquireMessage = ''; this.overlay = 'acquire'; this.toast.at = 0;
    this.pointerCancel(); this.postponeGuide();
    this.announce(this.testConvenience ? tx('测试模式：{0}可点击广告或金币入口直接领取，不播放广告、不扣金币。', tx(TOOL_NAMES[kind])) : tx('{0}已用完，可观看完整广告获得一个，或用{1}金币购买一个。当前{2}金币。', tx(TOOL_NAMES[kind]), TOOL_PRICES[kind], this.economy.coins));
    this.invalidate();
  }
  private async acquireAction(index: number) {
    const kind = this.acquireKind;
    if (!kind || this.rewardBusy || this.overlay !== 'acquire') return;
    if (index === 2) { this.overlay = null; this.acquireKind = null; this.postponeGuide(); this.invalidate(); return; }
    if (index === 1) {
      const purchased = this.testConvenience ? grantInventory(this.economy, kind) : purchaseInventory(this.economy, kind);
      if (!purchased) { this.acquireMessage = tx('金币不足，闯关获得星星可领取金币'); this.announce(this.acquireMessage); this.invalidate(); return; }
      this.saveEconomy(purchased);
    } else if (index === 0) {
      const version = this.sessionVersion;
      this.rewardBusy = true; this.acquireMessage = tx('正在打开视频…'); this.invalidate();
      let result: RewardResult;
      try { result = await this.requestReward(kind); }
      catch { result = 'error'; }
      if (this.disposed || version !== this.sessionVersion) return;
      this.rewardBusy = false;
      if (this.overlay !== 'acquire' || this.acquireKind !== kind) return;
      if (result !== 'completed') {
        this.acquireMessage = result === 'cancelled' ? tx('视频未看完，道具和金币均未变化') : result === 'busy' ? tx('视频正在播放，请稍后再试') : tx('广告暂不可用，可稍后重试或使用金币');
        this.announce(this.acquireMessage); this.invalidate(); return;
      }
      this.saveEconomy(grantInventory(this.economy, kind)); this.rewardGranted(kind);
    } else return;
    this.acquiredKind = kind; this.acquiredAt = Date.now(); this.acquireKind = null; this.overlay = null;
    this.postponeGuide(); this.notify(tx('{0} +1，点击道具即可使用', tx(TOOL_NAMES[kind])));
  }
  private destructiveButtons(): Rect[] {
    if (this.state.mode !== 'level' || this.state.status !== 'lost') return [];
    return this.modalButtons().slice(3, 5);
  }
  private rankButton(): Rect { return { x: -1000, y: -1000, w: 0, h: 0 }; }
  private openRanking() {
    this.rankingReturn = this.overlay === 'levels' ? 'levels' : null;
    this.stopRotation(); this.pointerCancel(); this.overlay = 'leaderboard';
    this.rankingLevelId = this.levelDefinition?.id; void this.loadRanking(); this.invalidate();
  }
  private async loadRanking() {
    const version = ++this.rankingVersion; this.rankingLoading = true; this.rankingResult = null; this.invalidate();
    let result: LeaderboardResult;
    try { result = await this.leaderboard.load(this.rankingScope, this.rankingLevelId); }
    catch { result = { status: 'error', entries: [], message: tx('排行榜暂时无法加载，请稍后重试') }; }
    if (this.disposed || this.overlay !== 'leaderboard' || version !== this.rankingVersion) return;
    this.rankingLoading = false; this.rankingResult = result; this.invalidate();
  }
  private closeRanking() {
    this.rankingVersion++; this.leaderboard.hideFriends?.(); this.overlay = this.rankingReturn; this.postponeGuide(); this.invalidate();
  }
  private openLevels() {
    this.stopRotation(); this.pointerCancel(); this.overlay = 'levels'; this.toast.at = 0; this.postponeGuide(); this.invalidate();
    const current = this.state.status === 'playing' ? LEVELS.findIndex(level => level.id === this.state.level?.id) : -1;
    this.mapDrag = null; this.mapFling = null;
    this.scrollMapTo(current >= 0 ? current : getNextLevelIndex(this.campaignProgress));
    this.announce(tx('闯关模式，共{0}关，已完成{1}关。炸弹、木箱、星星、铁块、颜色与连消轮流登场再混合，完成前关解锁下一关。', LEVELS.length, this.campaignProgress.completed.length));
  }
  private startLevel(id: string) {
    const index = LEVELS.findIndex(level => level.id === id);
    if (index < 0 || !this.levelUnlocked(index)) { this.notify(tx('先完成前面的关卡，就能解锁这里')); return; }
    // The level under way (left for the home page, or restored after the app was closed) continues: its stamina was paid.
    if (this.state.mode === 'level' && this.state.status === 'playing' && this.state.level?.id === id) { this.resumeLevel(); return; }
    // Baseline 61: the first levels cost no stamina, so losing or leaving them costs nothing.
    if (!isProtectedLevel(LEVELS[index].number) && !this.spendStamina()) return;
    this.track('level_start', { level: LEVELS[index].number, level_name: levelName(LEVELS[index].number) });
    this.screen = 'game';
    if (this.state.mode !== 'level') this.suspendedEndless = { state: this.originalState(), uses: { ...this.powerUses }, grants: { ...this.powerGrants } };
    this.reset(this.freshLevel(id));
    this.announce(this.levelSummary());
  }
  private continueCampaign() {
    if (this.state.mode === 'level' && this.state.status === 'playing') { this.resumeLevel(); return; }
    this.startLevel(LEVELS[getNextLevelIndex(this.campaignProgress)].id);
  }
  /** Back into the level under way (no stamina): the screen reader hears its goals, not the map's words. */
  private resumeLevel() {
    this.screen = 'game'; this.overlay = null; this.announceResume(); this.invalidate();
  }
  private dismissLesson() {
    if (this.overlay !== 'lesson' || !this.levelDefinition) return;
    this.saveCampaign(markLessonSeen(markLessonSeen(this.campaignProgress, this.levelDefinition.id), this.lessonKey()));
    this.overlay = null; this.announce(this.levelSummary()); this.invalidate();
  }
  private returnToEndless() {
    if (this.state.mode !== 'level') { this.overlay = null; this.postponeGuide(); this.invalidate(); return; }
    const session = this.suspendedEndless;
    this.reset(session?.state ?? createGame('endless', false));
    if (session) { this.powerUses = { ...session.uses }; this.powerGrants = { ...session.grants }; }
    this.suspendedEndless = null;
    this.announce(tx('已返回无限挑战，保留进入闯关前的进度。')); this.invalidate();
  }
  private guideVisible() { return this.state.tutorial && this.guideAt !== null && !this.drag && !this.overlay && !this.paused && !this.disposed; }
  private postponeGuide() {
    const hadGuide = this.guideAt !== null;
    this.guideAt = null;
    if (this.guideTimer !== null) clearTimeout(this.guideTimer);
    this.guideTimer = null;
    if (hadGuide) this.invalidate();
    if (!this.state.tutorial || this.paused || this.disposed || this.drag || this.overlay) return;
    this.guideTimer = setTimeout(() => {
      this.guideTimer = null;
      if (!this.state.tutorial || this.paused || this.disposed || this.drag || this.overlay) return;
      this.guideAt = Date.now(); this.invalidate();
    }, GUIDE_IDLE_MS);
  }

  pointerDown(x: number, y: number, isTouch = false) {
    if (this.booting) return;
    // A touch takes the board back from a tuner demo.
    if (this.autoplay) { this.stopAutoplay(); this.notify(tx('已停止演示，可以接着自己玩')); return; }
    this.sound.unlock();
    this.pendingButton = -1;
    this.pointerDownInner(x, y, isTouch);
    if (this.pendingButton >= 0) this.sound.button();
  }
  private pointerDownInner(x: number, y: number, isTouch: boolean) {
    this.updateLevelClock();
    if (this.disposed || this.paused || this.drag || this.rewardBusy) return;
    if (this.pageMode) { this.pageDown(this.point(x, y)); return; }
    this.postponeGuide();
    this.returnFx = null;
    const p = this.point(x, y);
    if (this.overlay === 'settings' || this.overlay === 'acquire') {
      this.pendingButton = (this.overlay === 'settings' ? this.settingsButtons() : this.acquireButtons()).findIndex(r => within(p, r)); return;
    }
    if (this.overlay === 'leaderboard') { this.pendingButton = [...this.rankingTabs(), ...this.rankingButtons()].findIndex(r => within(p, r)); return; }
    if (this.overlay === 'lesson') { this.pendingButton = within(p, this.lessonButton()) ? 0 : -1; return; }
    // The Swap lesson leaves only the Swap button live (baseline 61).
    if (this.overlay === 'swapLesson') { this.pendingButton = within(p, this.swapButton()) ? 0 : -1; return; }
    if (this.overlay === 'levels') {
      if (within(p, this.rankButton())) { this.pendingButton = 50; return; }
      const cards = this.levelButtons(), menu = this.levelMenuButtons().findIndex(r => within(p, r));
      if (menu >= 0) { this.pendingButton = cards.length + menu; return; }
      // Anywhere on the map a press may become a drag (scroll); it only opens a level, in view, if the finger barely moves.
      this.mapFling = null;
      this.mapDrag = { y: p.y, scroll: this.mapScroll, moved: false, at: Date.now(), v: 0 };
      this.pendingButton = within(p, this.mapView()) ? cards.findIndex(r => within(p, r)) : -1;
      return;
    }
    if (this.overlay || this.state.status !== 'playing') {
      this.pendingButton = this.modalButtons().findIndex(r => within(p, r));
      return;
    }
    if (within(p, this.settingsButton())) { this.pendingButton = 60; return; }
    if (within(p, this.modeButton())) { this.pendingButton = 10; return; }
    if (within(p, this.rankButton())) { this.pendingButton = 50; return; }
    const hint = this.hintButton();
    if (hint && within(p, hint)) { this.pendingButton = 30; return; }
    const destructive = this.destructiveButtons().findIndex(r => within(p, r));
    if (destructive >= 0) { this.pendingButton = 20 + destructive; return; }
    const power = this.powerButtons.findIndex(r => within(p, r));
    if (power >= 0) { this.pendingButton = power; this.invalidate(); return; }
    const dock = this.dockButtons().findIndex(r => within(p, r));
    if (dock >= 0) { this.pendingButton = 70 + dock; this.invalidate(); return; }
    if (this.extraLocked() && within(p, this.slots[3])) { this.pendingButton = 65; this.invalidate(); return; }
    const index = this.slots.findIndex((r, i) => this.state.pieces[i] && within(p, r));
    if (index >= 0) {
      if (this.blocked(index) && !this.rotationMode) { this.rejectPiece(index); return; }
      this.beginLevelClock();
      this.selected = index; this.ghost = null;
      this.drag = { index, startX: p.x, startY: p.y, x: p.x, y: p.y, touch: isTouch, moved: false, liftAt: 0, lineKey: '' };
      this.startMeter();
      this.invalidate(); return;
    }
    if (within(p, this.board) && this.selected >= 0) {
      this.pendingBoard = true;
      this.ghost = { index: this.selected, x: Math.floor((p.x - this.board.x) / this.cell), y: Math.floor((p.y - this.board.y) / this.cell) };
      this.invalidate();
    }
  }
  pointerMove(x: number, y: number) {
    if (this.booting) return;
    if (this.pageDrag && this.overlay === 'shop' && !this.disposed && !this.paused) {
      const p = this.point(x, y), drag = this.pageDrag;
      if (!drag.moved && Math.abs(p.y - drag.y) > 8) { drag.moved = true; this.pressedHit = null; this.pendingButton = -1; }
      if (drag.moved) { this.shopScroll = this.clampShopScroll(drag.scroll - (p.y - drag.y)); this.invalidate(); }
      return;
    }
    if (this.mapDrag && this.overlay === 'levels' && !this.disposed && !this.paused) {
      const p = this.point(x, y), drag = this.mapDrag, now = Date.now();
      if (!drag.moved && Math.abs(p.y - drag.y) > 8) { drag.moved = true; this.pendingButton = -1; }
      if (drag.moved) {
        const before = this.mapScroll;
        this.mapScroll = this.clampMapScroll(drag.scroll + (p.y - drag.y));
        const dt = Math.max(1, now - drag.at);
        drag.v = drag.v * .5 + (this.mapScroll - before) / dt * .5; drag.at = now;
        this.invalidate();
      }
      return;
    }
    if (this.disposed || this.paused || this.overlay || this.state.status !== 'playing' || this.rewardBusy) return;
    const p = this.point(x, y);
    if (this.drag) {
      this.postponeGuide();
      this.drag.x = p.x; this.drag.y = p.y;
      if (!this.drag.moved && Math.hypot(p.x - this.drag.startX, p.y - this.drag.startY) > 6) { this.drag.moved = true; this.drag.liftAt = Date.now(); this.sound.pick(); }
      if (this.drag.moved) this.updateGhost();
      this.invalidate();
    } else if (this.selected >= 0 && within(p, this.board)) {
      this.postponeGuide();
      this.ghost = { index: this.selected, x: Math.floor((p.x - this.board.x) / this.cell), y: Math.floor((p.y - this.board.y) / this.cell) }; this.invalidate();
    }
  }
  pointerUp(x: number, y: number) {
    if (this.booting) return;
    if (this.disposed || this.paused || this.rewardBusy) return;
    if (this.pageMode) { this.pageUp(this.point(x, y)); return; }
    this.postponeGuide();
    const p = this.point(x, y);
    if (this.overlay === 'settings' || this.overlay === 'acquire') {
      const index = (this.overlay === 'settings' ? this.settingsButtons() : this.acquireButtons()).findIndex(r => within(p, r));
      const active = this.overlay; const pending = this.pendingButton; this.pendingButton = -1;
      if (index >= 0 && index === pending) {
        if (active === 'settings' && this.leaveConfirm) this.leaveAction(index);
        else if (active === 'settings' && index === 0 && p.y < this.settingsButtons()[0].y + this.settingsButtons()[0].h / 2) this.toggleSound();
        else if (active === 'settings') this.settingsAction(index); else void this.acquireAction(index);
      }
      return;
    }
    if (this.overlay === 'leaderboard') {
      const index = [...this.rankingTabs(), ...this.rankingButtons()].findIndex(r => within(p, r));
      if (index >= 0 && index === this.pendingButton) {
        if (index < 2) { this.rankingScope = index === 0 ? 'users' : 'friends'; void this.loadRanking(); }
        else if (index === 2 || index === 4) this.closeRanking();
        else if (index === 5) { this.rankingLevelId = undefined; void this.loadRanking(); }
        else if (index === 6) { this.rankingLevelId = this.levelDefinition?.id ?? LEVELS[getNextLevelIndex(this.campaignProgress)].id; void this.loadRanking(); }
        else if (index === 7) { try { this.options.onShare?.(); } catch { /* Sharing is optional. */ } }
        else { this.rankingLevelId = this.rankingLevelId ? undefined : this.levelDefinition?.id ?? LEVELS[getNextLevelIndex(this.campaignProgress)].id; void this.loadRanking(); }
      }
      this.pendingButton = -1; return;
    }
    if (this.pendingButton === 50) { this.pendingButton = -1; if (within(p, this.rankButton())) this.openRanking(); return; }
    if (this.overlay === 'lesson') {
      if (this.pendingButton === 0 && within(p, this.lessonButton())) this.dismissLesson();
      this.pendingButton = -1; return;
    }
    if (this.overlay === 'swapLesson') {
      const hit = this.pendingButton === 0 && within(p, this.swapButton());
      this.pendingButton = -1; if (hit) this.endSwapLesson(true); return;
    }
    if (this.overlay === 'levels') {
      const drag = this.mapDrag; this.mapDrag = null;
      if (drag?.moved) {
        // Let a quick swipe coast to a stop.
        if (Math.abs(drag.v) > .25) { this.mapFling = { v: drag.v, at: Date.now() }; this.invalidate(); }
        this.pendingButton = -1; return;
      }
      // Fixed buttons first; a level node counts only inside the visible map (off-screen nodes keep their rects).
      const cards = this.levelButtons(), menu = this.levelMenuButtons().findIndex(r => within(p, r));
      const index = menu >= 0 ? cards.length + menu : within(p, this.mapView()) ? cards.findIndex(r => within(p, r)) : -1;
      if (index >= 0 && index === this.pendingButton) {
        if (index < cards.length) this.startLevel(LEVELS[index].id);
        else if (index === cards.length) this.continueCampaign();
        else if (this.screen === 'home') { this.overlay = null; this.invalidate(); }
        else this.returnToEndless();
      }
      this.pendingButton = -1; return;
    }
    if (this.overlay || this.state.status !== 'playing') {
      const index = this.modalButtons().findIndex(r => within(p, r));
      if (index >= 0 && index === this.pendingButton) this.modalAction(index);
      this.pendingButton = -1; return;
    }
    if (this.pendingButton >= 0) {
      const index = this.pendingButton; this.pendingButton = -1;
      if (index === 60) { if (within(p, this.settingsButton())) this.openSettings(); return; }
      if (index === 65) { if (within(p, this.slots[3])) void this.unlockExtra(); return; }
      if (index >= 70) { const i = index - 70; if (this.dock[i] && within(p, this.dock[i])) this.openPower(DOCK_KINDS[i]); return; }
      if (index === 10) { if (within(p, this.modeButton())) this.openLevels(); return; }
      if (index === 30) { const hint = this.hintButton(); if (hint && within(p, hint)) this.openPower('hint'); return; }
      if (index >= 20) {
        const button = this.destructiveButtons()[index - 20];
        if (button && within(p, button)) this.openPower(index === 20 ? 'bomb' : 'bulldozer');
        return;
      }
      if (within(p, this.powerButtons[index])) this.openPower((['rotate', 'refresh'] as const)[index]);
      this.invalidate(); return;
    }
    if (this.drag) {
      const moved = this.drag.moved, index = this.drag.index;
      this.drag.x = p.x; this.drag.y = p.y;
      if (moved) {
        this.updateGhost(); const target = this.ghost, position = this.dragPosition(), piece = this.state.pieces[index]!; this.drag = null;
        if (target && this.commit(target)) return;
        this.returnFx = { at: Date.now(), index, piece, ...position }; this.sound.drop(); this.stopMeter(0);
        this.notify(this.state.tutorial ? target?.index === TUTORIAL_MOVE.index ? tx('对齐虚线空位再试试') : tx('这块放不下，换个形状试试') : tx('这里放不下，换个位置试试')); this.ghost = null; this.selected = -1;
      } else {
        this.drag = null; this.stopMeter(0);
        if (this.rotationMode && within(p, this.slots[index])) this.tryRotation(index);
        if (this.state.tutorial && index !== TUTORIAL_MOVE.index) this.notify(tx('这块放不下，换个形状试试'));
      }
      this.postponeGuide();
      this.invalidate(); return;
    }
    if (this.pendingBoard) {
      this.pendingBoard = false;
      if (within(p, this.board) && this.ghost) {
        if (!this.commit(this.ghost)) this.notify(tx('需要把整块放进空格中'));
      }
      this.invalidate();
    }
  }
  /** Frame meter: a frame callback of its own records every frame until the move's effects are over. */
  private startMeter() {
    if (!this.options.frameMeter) return;
    const meter = this.meter = { stamps: [] as number[], until: Infinity, lines: 0 };
    const tick = (time?: number) => {
      if (this.meter !== meter || this.disposed) return;
      // The frame's own timestamp (when given) is steadier than reading the clock inside the callback.
      const now = typeof time === 'number' && time > 0 ? time : typeof performance === 'object' ? performance.now() : Date.now();
      meter.stamps.push(now);
      if (now < meter.until) { this.options.requestFrame(tick); return; }
      const gaps = meter.stamps.slice(1).map((t, i) => t - meter.stamps[i]);
      const janky = gaps.filter(g => g > 1000 / 60 * 1.2).length, longest = Math.round(Math.max(0, ...gaps));
      // Test builds only, so the words stay Chinese like the other test pages.
      this.meterText = `${meter.lines ? `消${meter.lines}行` : '落子'} · ${gaps.length}帧 · 卡顿${janky} · 最长${longest}ms`;
      try { this.options.onFrames?.(`move lines=${meter.lines} frames=${gaps.length} janky=${janky} longest=${longest}ms`); } catch { /* Reporting is optional. */ }
      this.meter = null; this.invalidate();
    };
    this.options.requestFrame(tick);
  }
  /** Ends the timed move 1.4 s from now (its effects last that long); `lines` it cleared. */
  private stopMeter(lines: number) {
    if (!this.meter || this.meter.until !== Infinity) return;
    this.meter.until = (typeof performance === 'object' ? performance.now() : Date.now()) + 1400; this.meter.lines = lines;
  }
  pointerCancel() { if (this.meter?.until === Infinity) this.meter = null; this.drag = null; this.pendingBoard = false; this.pendingButton = -1; this.ghost = null; this.returnFx = null; this.postponeGuide(); this.invalidate(); }
  private get cell() { return this.board.w / 8; }
  private dragPosition() {
    const d = this.drag!; const bounds = getPieceBounds(this.state.pieces[d.index]!);
    // Touch: the piece's bottom edge floats 1.25 cells above the finger so the finger never hides it.
    const lift = d.touch ? bounds.height * this.cell / 2 + this.cell * FEEL.touchLift : this.cell * FEEL.mouseLift;
    return { x: d.x - bounds.width * this.cell / 2, y: d.y - lift - bounds.height * this.cell / 2 };
  }
  /**
   * Tray-resting position and cell size of a piece (shared by tray, lift and return animations). In a clay tray (P03)
   * the piece stays inside the pressed well, clear of the rim and its rounded corners; floating (endless) it uses the slot.
   */
  private trayPlacement(index: number, piece: Piece) {
    const slot = this.slots[index], bounds = getPieceBounds(piece), well = this.slots.length === 4 ? this.trayWell(slot) : null;
    if (!well) {
      const size = Math.min(30, (slot.w - 14) / bounds.width, (slot.h - 6) / bounds.height);
      return { x: slot.x + (slot.w - bounds.width * size) / 2, y: slot.y + (slot.h - bounds.height * size) / 2 - 1, size };
    }
    const at = (size: number) => ({ x: well.x + (well.w - bounds.width * size) / 2, y: well.y + (well.h - bounds.height * size) / 2, size });
    let size = Math.min(30, (well.w - 8) / bounds.width, (well.h - 8) / bounds.height);
    // A block in a corner of the piece keeps clear of the well's rounded corner (tile art: 4% margin, corners rounded 17%).
    const cornered = piece.cells.some(p => (p.x === 0 || p.x === bounds.width - 1) && (p.y === 0 || p.y === bounds.height - 1));
    for (; cornered && size > 8; size -= .5) {
      const p = at(size), round = size * .17, inset = size * .04 + round;
      const cx = well.r - (p.x - well.x + inset), cy = well.r - (p.y - well.y + inset);
      if (cx <= 0 || cy <= 0 || Math.hypot(cx, cy) + round <= well.r - 2) break;
    }
    return at(size);
  }
  /** The pressed well of a slot's clay tray (slot_tray.png, 251 px: rim 30 px at the sides, 33 top, 32 bottom; corner radius 41). */
  private trayWell(slot: Rect) {
    const k = this.pageArt.nineScale('slot_tray', slot.w, slot.h + 8);
    return k ? { x: slot.x + 30 * k, y: slot.y - 4 + 33 * k, w: slot.w - 60 * k, h: slot.h + 8 - 65 * k, r: 41 * k } : null;
  }
  private updateGhost() {
    if (!this.drag) return;
    const p = this.dragPosition(), index = this.drag.index;
    const gx = (p.x - this.board.x) / this.cell, gy = (p.y - this.board.y) / this.cell;
    // Snap to the nearest legal origin within reach, so near misses still land.
    let best: Hint | null = null, bestDistance = FEEL.snapReach2;
    for (const x of [Math.floor(gx), Math.ceil(gx)]) for (const y of [Math.floor(gy), Math.ceil(gy)]) {
      const distance = (x - gx) ** 2 + (y - gy) ** 2;
      if (distance < bestDistance && canPlacePiece(this.state, index, x, y)) { best = { index, x, y }; bestDistance = distance; }
    }
    this.ghost = best ?? { index, x: Math.round(gx), y: Math.round(gy) };
    const lines = best ? this.completedLines(best) : { rows: [], columns: [] };
    const key = lines.rows.length + lines.columns.length ? `${best!.x},${best!.y}` : '';
    if (key && key !== this.drag.lineKey) this.feedback('tick');
    this.drag.lineKey = key;
  }
  /** Rows and columns a legal placement would complete. */
  private completedLines(hint: Hint) {
    const piece = this.state.pieces[hint.index], rows: number[] = [], columns: number[] = [];
    if (!piece) return { rows, columns };
    const occupied = (x: number, y: number) => !!this.state.board[y][x] || piece.cells.some(p => p.x + hint.x === x && p.y + hint.y === y);
    for (let i = 0; i < 8; i++) {
      if (Array.from({ length: 8 }, (_, x) => occupied(x, i)).every(Boolean)) rows.push(i);
      if (Array.from({ length: 8 }, (_, y) => occupied(i, y)).every(Boolean)) columns.push(i);
    }
    return { rows, columns };
  }
  /** Flips the vibration switch and saves it, like the sound switch. */
  private toggleVibration() {
    this.feedbackEnabled = !this.feedbackEnabled;
    try { this.options.onVibrationChange?.(this.feedbackEnabled); } catch { /* Storage must not block settings. */ }
  }
  private toggleSound() {
    this.sound.enabled = !this.sound.enabled;
    try { this.options.onSoundChange?.(this.sound.enabled); } catch { /* Storage must not block settings. */ }
    if (this.sound.enabled) this.sound.button();
    this.announce(this.sound.enabled ? tx('音效已开启') : tx('音效已关闭'));
  }
  private originalState(): GameState {
    if (!this.rotationOriginals) return this.state;
    return { ...this.state, pieces: this.state.pieces.map((piece, i) => piece && this.rotationOriginals?.[i]?.id === piece.id ? this.rotationOriginals[i] : piece) };
  }
  private stopRotation() {
    this.state = this.originalState(); this.rotationMode = false; this.rotationOriginals = null;
    this.rotationGuideAt = 0;
    this.selected = -1; this.ghost = null;
    if (!this.state.tutorial && this.state.status !== 'won' && !(this.levelDefinition && (this.levelDefinition.timeLimitSeconds ? isLevelExpired(this.state) : !isLevelUntimed(this.state) && this.state.moves >= this.levelDefinition.maxMoves))) {
      this.state = { ...this.state, status: hasMove(this.state.board, this.state.pieces) ? 'playing' : 'lost' };
      if (this.state.status === 'lost') this.resultAt = Date.now();
    }
    this.invalidate();
  }
  private tryRotation(index: number) {
    if (!this.rotationMode || this.needsVideo('rotate')) return;
    const rotated = rotatePiece(this.state, index, true);
    if (!rotated) { this.notify(tx('这块旋转后没有变化，不消耗次数')); return; }
    this.state = rotated; this.selected = index; this.ghost = null; this.hint = null;
    this.notify(tx('可以继续点选试转，放入棋盘后扣 1 次'));
  }
  private commit(hint: Hint) {
    this.updateLevelClock();
    const wasTutorial = this.state.tutorial;
    const previousGoals = getLevelGoals(this.state);
    const signature = (piece?: Piece | null) => piece?.cells.map(c => `${c.x},${c.y}`).sort().join(';');
    const rotated = this.rotationMode && signature(this.state.pieces[hint.index]) !== signature(this.rotationOriginals?.[hint.index]);
    if (rotated && this.needsVideo('rotate')) return false;
    const result = placePiece(this.state, hint.index, hint.x, hint.y);
    if (!result) return false;
    this.beginLevelClock();
    const tone = this.state.pieces[hint.index]?.color ?? 0;
    // Broken crates burst in a wood-like yellow; everything else keeps its own colour.
    const cleared = result.cleared.map(p => ({ ...p, tone: this.state.board[p.y][p.x] > TILE_IDS.length ? 1 : (this.state.board[p.y][p.x] || tone + 1) - 1 }));
    if (rotated) {
      const next = consumeInventory(this.economy, 'rotate'); if (!next) return false; this.saveEconomy(next); this.noteTask('booster');
      this.powerUses.rotate++;
    }
    this.state = result.state;
    if (getLevelGoals(this.state).some((goal, i) => goal.current > previousGoals[i].current)) this.goalPulseAt = Date.now();
    if (this.starScores().some(score => this.state.score >= score && this.state.score - result.gained < score)) this.earnedStarAt = Date.now();
    this.powerMessage = '';
    if (this.rotationMode) {
      this.rotationOriginals = this.state.pieces.map((piece, i) => piece && this.rotationOriginals?.[i]?.id === piece.id ? this.rotationOriginals[i] : piece);
      if (this.needsVideo('rotate') || this.state.status !== 'playing') this.stopRotation();
    }
    this.toast.at = 0;
    this.scoreAt = Date.now();
    if (this.state.mode === 'endless' && this.state.score > this.bestScore) { this.bestScore = this.state.score; try { this.options.onBest?.(this.bestScore); } catch { /* Storage must not interrupt a move. */ } }
    this.postponeGuide();
    this.selected = -1; this.ghost = null; this.hint = null; this.drag = null; this.pendingBoard = false;
    this.flash = result.cleared.length ? result.cleared : result.placed;
    this.flashAt = Date.now();
    const lines = result.rows.length + result.columns.length;
    if (!wasTutorial) { this.noteTask('place'); if (result.gained > 0) this.noteTask('score', result.gained); }
    // "Score N in one Endless run" counts once the run reaches N, not only when it ends (leaving early still counts).
    if (!wasTutorial && this.state.mode === 'endless') this.noteTask('endless', this.state.score);
    if (lines && !wasTutorial) { this.noteTask('lines', lines); if (lines >= 2) this.noteTask('double'); if (this.state.combo > 1) this.noteTask('combo'); }
    const now = Date.now();
    const cx = result.placed.reduce((sum, p) => sum + p.x, 0) / result.placed.length;
    const cy = result.placed.reduce((sum, p) => sum + p.y, 0) / result.placed.length;
    this.placeFx = { at: now, cells: result.placed.map(p => ({ ...p, tone })) };
    this.dust(result.placed);
    this.sound.place(result.placed.length);
    if (lines) {
      this.clearFx = { at: now, cells: cleared, rows: result.rows, columns: result.columns, combo: this.state.combo, tone, cx, cy };
      this.sound.clear(lines, this.state.combo);
      // Every clear knocks the tray: one line a little, more lines and a longer combo harder (user 2026-11-28: no shake).
      this.shake = { at: now, power: shakePower(lines, this.state.combo) };
      const mx = cleared.reduce((sum, p) => sum + p.x, 0) / cleared.length, my = cleared.reduce((sum, p) => sum + p.y, 0) / cleared.length;
      // "+N" rises from the cleared lines, but steps below the praise words when they would overlap.
      const praiseY = this.board.y + this.board.h * .45;
      let gainY = this.board.y + (my + .5) * this.cell;
      if (gainY > praiseY - 40 && gainY < praiseY + 75) gainY = praiseY + 78;
      if (SHOW_SCORE && this.state.mode === 'endless') this.floats.push({ text: `+${result.gained}`, x: this.board.x + (mx + .5) * this.cell, y: gainY, at: now + 140, color: '#fff3b0', size: 22 + Math.min(10, lines * 2), dur: 820, sprites: ['glyph_plus', ...digitSprites(result.gained)] });
    }
    this.gainFx = lines ? { at: Date.now(), x: this.board.x + (hint.x + 1) * this.cell, y: this.board.y + (hint.y + 1) * this.cell, tone } : null;
    const perfect = lines > 0 && this.state.board.every(row => row.every(v => !v));
    this.pop = { text: lines ? wasTutorial ? N('两行消除！') : perfect ? N('清屏!') : PRAISE[Math.min(4, lines)] : '', at: now };
    const collected = getLevelGoals(this.state).map((goal, i) => ({ ...goal, delta: goal.current - previousGoals[i].current })).filter(goal => goal.kind !== 'lines' && goal.delta > 0);
    // "连消 ×N" is drawn as word art when it has loaded; text stays as the fallback.
    const comboArt = lines > 0 && this.state.combo > 1 && this.praiseArt.has('combo_label', 'glyph_x', ...digitSprites(this.state.combo));
    if (comboArt) this.pop.combo = this.state.combo;
    const details = [...(lines && this.state.combo > 1 && !comboArt ? [`${tx('连消')} ×${this.state.combo}`] : []),
      ...collected.filter(goal => goal.kind !== 'combo').map(goal => `${goal.kind === 'gems' ? tx('星星') : goal.kind === 'color' ? tx(COLOR_NAMES[goal.color ?? 0])
        : goal.kind === 'crates' ? tx('木箱') : goal.kind === 'bombs' ? tx('炸弹') : goal.kind === 'timers' ? tx('定时炸弹') : tx('薄冰')} +${goal.delta}`)];
    if (details.length) this.pop.detail = details.join(' · ');
    if (SHOW_SCORE && this.state.mode === 'endless' && !this.newBestShown && this.bestAtRun > 0 && this.state.score > this.bestAtRun) {
      this.newBestShown = true;
      this.goalPulseAt = now;
      this.floats.push({ text: N('新纪录!'), x: 195, y: this.board.y + this.cell * 1.1, at: now + 350, color: '#ffd477', size: 26, dur: 1500, sprites: ['new_record'] });
    }
    const starGoal = getLevelGoals(this.state).findIndex((goal, i) => goal.kind === 'gems' && goal.current > previousGoals[i].current);
    if (starGoal >= 0 && this.gainFx) this.gainFx = { ...this.gainFx, star: true, goalIndex: starGoal };
    if (lines) this.burst(cleared, this.state.combo, cx, cy);
    if (result.hits?.length) { this.dust(result.hits); this.chips(result.hits); }
    if (result.defused?.length) this.defuseFx(result.defused);
    if (result.fizzles?.length) {
      this.fizzleFx(result.fizzles.flatMap(f => f.stones.length ? f.stones : [f.center]));
      this.shake = { at: now, power: 5 };
      this.notify(tx('定时炸弹哑火了，周围变成了石块'));
    }
    if (!lines && this.state.combo > 0 && this.state.level?.comboMisses) this.notify(tx('连消保护：×{0} 没断，下一步要消哦', this.state.combo));
    if (result.blasts?.length) {
      this.blastFx = { at: now, centers: result.blasts };
      this.sound.boom();
      this.shake = { at: now, power: Math.min(12, 6 + result.blasts.length * 1.5) };
    }
    this.feedback(result.blasts?.length || lines >= 2 || this.state.combo >= 3 ? 'big' : lines ? 'clear' : 'place');
    this.stopMeter(lines);
    const ending = this.state.status === 'won' ? tx('挑战成功！') : this.state.status !== 'lost' ? '' : this.levelDefinition ? tx('挑战结束，可以重试本关或选择其他玩法。') : tx('没有可放位置，可看广告复活或重新挑战。');
    this.announce(this.progressSummary() + ending);
    if (wasTutorial) { try { this.options.onTutorialSeen?.(); } catch { /* Local storage must not block play. */ } this.notify(tx('学会啦！填满整行或整列，就会消除')); this.track('tutorial_complete'); }
    if (this.state.status !== 'playing') {
      this.resultAt = Date.now();
      if (this.state.status === 'won') {
        if (this.levelDefinition) this.finishCampaignVictory();
        this.feedback('win'); this.celebrate();
      }
    }
    this.saveRun();
    this.invalidate(); return true;
  }
  /** Campaign levels show a 4th (ad-unlocked) slot while ads are on; endless and the tutorial keep three. */
  private layoutSlots() {
    const four = this.state.mode === 'level' && !this.state.tutorial && (this.adsOn || this.state.extraSlot !== undefined), w = four ? 90.5 : 122, step = four ? 94.5 : 126;
    this.slots = Array.from({ length: four ? 4 : 3 }, (_, i) => ({ x: 8 + i * step, y: this.tray.y, w, h: this.tray.h }));
  }
  private extraLocked() { return this.slots.length > 3 && this.state.extraSlot === undefined; }
  private async unlockExtra() {
    if (this.rewardBusy || !this.extraLocked() || this.state.status !== 'playing') return;
    this.rewardBusy = true; this.invalidate();
    const version = this.sessionVersion, result = await this.requestReward('extraSlot');
    this.rewardBusy = false;
    if (version !== this.sessionVersion) return;
    if (result !== 'completed') { this.notify(result === 'unavailable' ? tx('视频暂不可用') : tx('视频未看完，没有开启额外格')); return; }
    const next = unlockExtraSlot(this.state);
    if (!next) return;
    // Saved at once: a watched video's slot survives the app being closed before the next move.
    this.state = next; this.saveRun(); this.sound.button(); this.rewardGranted('extraSlot');
    this.notify(tx('额外格已开启：每次一根随机直条，本关有效，可用可不用'));
  }
  /** A campaign level from its start, eased after repeated losses there (baseline 61, docs/CAMPAIGN.md). */
  private freshLevel(id: string) { return createLevel(id, easeFor(this.campaignProgress, id)); }
  /** Baseline 61: back in a protected level after losing it, one Swap is given (once per level). Swap turns the tray
   * into single cells, the direct answer to the only way a level is lost here (no room for the tray). */
  private retryGift() {
    const level = this.levelDefinition;
    if (!level || !isProtectedLevel(level.number) || this.state.tutorial || !lossesOn(this.campaignProgress, level.id) || this.campaignProgress.gifted?.includes(level.id)) return;
    if (!this.saveEconomy(grantInventory(this.economy, 'refresh'))) return;
    this.saveCampaign(markGifted(this.campaignProgress, level.id));
    this.acquiredKind = 'refresh'; this.acquiredAt = Date.now();
    this.notify(tx('{0} +1，点击道具即可使用', tx(TOOL_NAMES.refresh)));
  }
  /** Baseline 61: a new install has no tools; the first time a tool's level is played (TOOL_UNLOCKS) one is given. */
  private unlockGift() {
    const level = this.levelDefinition, unlock = level && TOOL_UNLOCKS.find(u => u.level === level.number);
    if (!level || !unlock || this.state.tutorial || this.campaignProgress.completed.includes(level.id) || this.campaignProgress.unlocked?.includes(unlock.kind)) return;
    if (!this.saveEconomy(grantInventory(this.economy, unlock.kind))) return;
    this.saveCampaign(markUnlocked(this.campaignProgress, unlock.kind));
    this.acquiredKind = unlock.kind; this.acquiredAt = Date.now();
    this.notify(tx('{0} +1，点击道具即可使用', tx(TOOL_NAMES[unlock.kind])));
  }
  private swapButton(): Rect { return this.dock[DOCK_KINDS.indexOf('refresh')] ?? { x: -1000, y: -1000, w: 0, h: 0 }; }
  /** The first time a candidate does not fit (from level 3 on), the screen dims and only Swap stays live; that Swap is
   * free. Never twice (campaign save `swapTaught`). */
  private swapLessonDue(blocked: boolean) {
    const level = this.levelDefinition;
    return blocked && !!level && level.number >= SWAP_LESSON_LEVEL && !this.campaignProgress.swapTaught && !this.overlay && !this.state.tutorial &&
      this.state.status === 'playing' && !this.rewardBusy && !this.drag && !this.rotationMode && !this.pendingDestruction && !!refreshPieces(this.state);
  }
  private endSwapLesson(take: boolean) {
    if (this.overlay !== 'swapLesson') return;
    this.overlay = null; this.saveCampaign(markSwapTaught(this.campaignProgress));
    if (take) { this.freeSwap = true; this.openPower('refresh'); this.freeSwap = false; }
    this.invalidate();
  }
  private drawSwapLesson(now: number) {
    const c = this.ctx, r = this.swapButton(), cx = r.x + r.w / 2, cy = r.y + 32;
    // Dim everything but a round window over the Swap button.
    c.save(); c.fillStyle = 'rgba(30,18,10,.62)'; c.beginPath(); c.rect(0, 0, 390, this.logicalH); c.arc(cx, cy + 4, 44, 0, Math.PI * 2, true); c.fill('evenodd');
    c.strokeStyle = '#ffe49a'; c.lineWidth = 3; c.globalAlpha = .7 + .3 * Math.sin(now / 220); c.beginPath(); c.arc(cx, cy + 4, 44, 0, Math.PI * 2); c.stroke(); c.restore();
    const line1 = tx('放不下了？点「{0}」', tx(TOOL_NAMES.refresh)), line2 = tx('剩下的块变成单格，这次免费');
    const w = Math.min(350, Math.max(this.noteWidth(line1, 19), this.noteWidth(line2, 15)) + 40), n = { x: 195 - w / 2, y: r.y - 112, w, h: 76 };
    this.panel(n, '#fff4df', 20, '#d9b59b');
    this.text(line1, 195, n.y + 27, 19, C.ink, 'center', 800, n.w - 24);
    this.text(line2, 195, n.y + 54, 15, C.ink, 'center', 800, n.w - 24);
    // A hand from the lower right, finger up and to the left, tapping the icon (user 2026-11-30: never pointing down).
    const age = now - this.swapLessonAt, phase = (age % 1100) / 1100, push = Math.sin(Math.min(1, phase / .6) * Math.PI) * 8;
    const dir = -40 * Math.PI / 180, dx = Math.sin(dir), dy = -Math.cos(dir), reach = 18 - push;
    const tip = { x: cx - dx * reach, y: cy - 2 - dy * reach }, len = Math.hypot(HAND_TIP.x, HAND_TIP.y);
    const hx = tip.x - dx * len, hy = tip.y - dy * len, turn = dir - Math.atan2(HAND_TIP.x, -HAND_TIP.y);
    this.swapLessonGeo = { tip, button: { x: r.x, y: r.y, w: r.w, h: r.h } };
    c.save(); c.translate(hx, hy); c.rotate(turn); this.icon('tutorial_hand', 0, 0, 34, 44); c.restore();
  }
  swapLessonGeo: { tip: { x: number; y: number }; button: { x: number; y: number; w: number; h: number } } | null = null;
  private reset(nextState = this.state.level ? this.freshLevel(this.state.level.id) : createGame('endless', false)) {
    this.stopLevelClock(); this.levelClockStarted = false; this.pendingDestruction = null;
    this.rotationGuideAt = 0;
    this.sessionVersion++; this.powerUses = { refresh: 0, rotate: 0, revive: 0 }; this.powerGrants = { refresh: 3, rotate: 3 }; this.rewardBusy = false; this.powerMessage = ''; this.rotationMode = false; this.rotationOriginals = null;
    this.levelRunId = `${this.runPrefix}-${this.sessionVersion}`; this.settlement = null; this.doubledBonus = 0; this.taskRunNoted = false; this.slotHintFrom = 0; this.slotHintGeo = null; this.freeSwap = false;
    this.state = nextState; this.layoutSlots(); this.selected = -1; this.ghost = null; this.hint = null; this.drag = null; this.overlay = null; this.acquireKind = null; this.acquireMessage = ''; this.particles = []; this.floats = []; this.winFx = null; this.shake = { at: 0, power: 0 }; this.newBestShown = false; this.bestAtRun = this.bestScore; this.displayScore = nextState.score; this.lastStatus = nextState.status; this.flash = []; this.clearFx = null; this.blastFx = null; this.destructionFx = null; this.placeFx = null; this.gainFx = null; this.returnFx = null; this.rejected.at = 0; this.flashAt = 0; this.pop.at = 0; this.toast.at = 0; this.resultAt = 0; this.keyboardCell = { x: 0, y: 0 }; this.pendingButton = -1; this.pendingBoard = false; this.postponeGuide();
    this.resize(this.width, this.height, this.ratio, this.resizeMetrics.safeTop, this.resizeMetrics.safeBottom, this.resizeMetrics.headerCenterY);
    if (this.needsLesson()) this.overlay = 'lesson';
    this.announce(this.levelDefinition ? `${this.levelSummary()} · ${this.difficultyLabel()}` : tx('已从空棋盘重新开始无限挑战。'));
    this.retryGift();
    this.unlockGift();
    this.saveRun(); this.invalidate();
  }
  keyDown(key: string): boolean {
    this.updateLevelClock();
    if (this.disposed || this.paused) return false;
    if (this.rewardBusy) return true;
    this.postponeGuide();
    if (this.pageMode) { if (key === 'Escape' && this.overlay) { this.overlay = null; this.invalidate(); } return true; }
    if (this.overlay === 'settings' || this.overlay === 'acquire') {
      if (key === 'Escape' && this.leaveConfirm) { this.leaveConfirm = false; this.invalidate(); }
      else if (key === 'Escape') { this.overlay = null; this.acquireKind = null; this.postponeGuide(); this.invalidate(); }
      return true;
    }
    if (this.overlay === 'leaderboard') { if (key === 'Escape') this.closeRanking(); return true; }
    if (this.overlay === 'lesson') {
      if (key === 'Escape' || key === 'Enter' || key === ' ') this.dismissLesson();
      return true;
    }
    if (this.overlay === 'swapLesson') {
      if (key === 'Enter' || key === ' ') this.endSwapLesson(true); else if (key === 'Escape') this.endSwapLesson(false);
      return true;
    }
    if (key === 'Escape') { this.overlay = null; this.stopRotation(); this.pointerCancel(); this.invalidate(); return true; }
    if (this.overlay === 'levels') {
      if (key === 'ArrowUp' || key === 'ArrowDown') { this.mapScroll = this.clampMapScroll(this.mapScroll + (key === 'ArrowUp' ? MAP_STEP : -MAP_STEP)); this.invalidate(); }
      else if (key === 'Enter') this.continueCampaign();
      return true;
    }
    if (key.toLowerCase() === 'l') { this.openLevels(); return true; }
    if (key.toLowerCase() === 'v') { this.openPower('revive'); return true; }
    if (this.state.status === 'won' && key === 'Enter') { this.modalAction(0); return true; }
    if (this.state.status === 'lost' && key === 'Enter') { this.modalAction(this.levelDefinition ? 1 : 0); return true; }
    if (this.state.status !== 'playing') return false;
    if (key.toLowerCase() === 'x') { this.openPower('refresh'); return true; }
    if (key.toLowerCase() === 't') { this.openPower('rotate'); return true; }
    if (/^[1-6]$/.test(key)) {
      const index = Number(key) - 1;
      if (this.rotationMode) { if (this.state.pieces[index]) this.beginLevelClock(); this.tryRotation(index); return true; }
      if (this.blocked(index)) { this.rejectPiece(index); return true; }
      if (this.state.pieces[index]) { this.beginLevelClock(); this.selected = index; this.ghost = { index, ...this.keyboardCell }; this.invalidate(); }
      return true;
    }
    if (key.startsWith('Arrow') && this.selected >= 0) {
      const point = this.ghost || this.keyboardCell;
      this.keyboardCell = { x: Math.max(0, Math.min(7, point.x + (key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0))), y: Math.max(0, Math.min(7, point.y + (key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0))) };
      this.ghost = { index: this.selected, ...this.keyboardCell }; this.invalidate(); return true;
    }
    if (key === 'Enter' && this.ghost) { if (!this.commit(this.ghost!)) this.notify(tx('这个位置放不下')); return true; }
    return false;
  }

  private get testConvenience() { return this.options.testConvenience === true; }
  /** Ad entries show only while the cloud switch is on (no switch = preview: shown; test builds then simulate the ad). */
  private get adsOn() { if (this.noAds) return true; try { return this.options.adsAvailable?.() ?? true; } catch { return false; } }
  /** Bought "No Ads": every rewarded entry pays out at once. */
  private get noAds() { return this.economy.purchases.noAds; }
  /** The run's one revive needs no video: No Ads, or a protected level's first loss (baseline 61). */
  private get freeRevive() { return this.noAds || isProtectedLevel(this.levelDefinition?.number); }
  private get privacyRequired() { try { return this.options.privacy?.required() === true; } catch { return false; } }
  /** The cloud switch changed: ad entries (and the campaign's ad-unlocked 4th slot) follow at once. */
  adsChanged() { if (this.disposed) return; this.layoutSlots(); this.invalidate(); }
  private requestReward(kind: RewardPlacement): Promise<RewardResult> {
    if (!this.adsOn) return Promise.resolve('unavailable');
    if (this.testConvenience || this.noAds) return Promise.resolve('completed');
    if (!this.options.rewarded) return Promise.resolve('unavailable');
    return this.options.rewarded.request(kind).then(result => {
      // Studio event names (08 §5): watched to the end / closed early; no ad to show is ad_load_fail (busy: a video is
      // already open, nothing to record).
      if (result === 'completed') this.track('rewarded_ad_complete', { placement: kind });
      else if (result === 'cancelled') this.track('rewarded_ad_skipped', { placement: kind });
      else if (result !== 'busy') this.track('ad_load_fail', { format: 'rewarded', placement: kind, reason: result });
      return result;
    });
  }
  private needsVideo(kind: PowerPlacement) {
    if (kind === 'refresh' && this.freeSwap) return false;
    return kind === 'revive' || kind === 'doubleCoins' || this.economy.inventory[kind] <= 0;
  }
  private powerEffect(kind: 'refresh' | 'revive' | DestructivePower): { state: GameState; cleared: Cell[]; area?: Cell[] } | null {
    if (kind === 'revive') return reviveGame(this.state);
    if (kind === 'bomb') return applyBomb(this.state, 0);
    if (kind === 'bulldozer') return applyBulldozer(this.state);
    const state = refreshPieces(this.state);
    return state ? { state, cleared: [] } : null;
  }
  private openPower(kind: PowerPlacement) {
    if (this.disposed || this.rewardBusy || this.overlay) return;
    if ((kind === 'doubleCoins' || (kind === 'revive' && !this.freeRevive)) && !this.adsOn) return;
    if (kind === 'doubleCoins') { void this.doubleCoins(); return; }
    if (this.state.tutorial) return this.notify(tx('先完成这一步，就能使用道具啦'));
    if (kind !== 'revive' && this.needsVideo(kind)) { this.stopRotation(); this.openAcquire(kind); return; }
    if (kind === 'hint') {
      if (this.state.status !== 'playing') return;
      if (!requestHint(this.state)) return this.notify(tx('当前没有可提示的落点'));
      this.stopRotation(); this.pointerCancel(); void this.confirmPower(kind); return;
    }
    if (kind === 'bomb' || kind === 'bulldozer') {
      if (this.state.status !== 'lost' && this.state.status !== 'playing') return;
      this.stopRotation();
      if (!this.powerEffect(kind)) { this.powerMessage = isLevelExpired(this.state) ? tx('时间已用尽，可以免费重试本关') : kind === 'bomb' ? tx('没有可清除区域，可以免费重试') : tx('底部三排已经清空，无需使用'); this.notify(this.powerMessage); return; }
      this.pointerCancel(); this.powerMessage = ''; void this.confirmPower(kind); return;
    }
    if (kind === 'revive') {
      if (this.powerUses.revive >= 1) return this.notify(tx('本局的复活机会已用完，可以免费重来'));
      if (this.state.status !== 'lost') return this.notify(tx('没有位置可放时，可以用复活继续挑战'));
      if (this.levelDefinition && !this.powerEffect('revive')) return this.notify(tx('本关已无法复活，可以免费重试'));
      this.powerMessage = ''; void this.confirmPower(kind); return;
    } else if (this.state.status !== 'playing') return;
    if (kind === 'rotate') {
      if (this.rotationMode) { this.stopRotation(); this.notify(tx('已退出旋转，未放置的木块恢复原方向')); return; }
      if (!this.state.pieces.some((_, i) => rotatePiece(this.state, i, true))) return this.notify(tx('这一组旋转后没有变化，不消耗次数'));
    } else {
      this.stopRotation();
      if (this.state.status !== 'playing') return;
      if (!this.powerEffect(kind)) return this.notify(tx('剩余木块已经是单格，不消耗次数'));
    }
    this.pointerCancel(); this.powerMessage = ''; void this.confirmPower(kind);
  }
  private async confirmPower(kind: PowerPlacement) {
    if (kind === 'doubleCoins') { await this.doubleCoins(); return; }
    const destructivePower = kind === 'bomb' || kind === 'bulldozer';
    if (this.rewardBusy || this.disposed || this.overlay || this.state.tutorial || (kind === 'revive' ? this.state.status !== 'lost' : destructivePower ? this.state.status !== 'lost' && this.state.status !== 'playing' : this.state.status !== 'playing')) return;
    if (kind === 'revive' && this.powerUses.revive >= 1) return;
    const effect = kind === 'rotate' || kind === 'hint' ? null : this.powerEffect(kind);
    if (kind !== 'rotate' && kind !== 'hint' && !effect) return;
    const state = this.state, version = this.sessionVersion;
    if (kind !== 'revive' && this.needsVideo(kind)) { this.openAcquire(kind); return; }
    // A protected level's revive is free and plays no ad (baseline 61/62); No Ads passes through requestReward.
    if (kind === 'revive' && !(this.freeRevive && !this.noAds)) {
      this.rewardBusy = true; this.powerMessage = tx('正在打开广告，请稍候'); this.notify(this.powerMessage);
      let result: RewardResult;
      try { result = await this.requestReward(kind); }
      catch { result = 'error'; }
      if (this.disposed || version !== this.sessionVersion) return;
      this.rewardBusy = false;
      if (this.state !== state) { this.powerMessage = tx('游戏进度已变化，请重新选择道具'); this.invalidate(); return; }
      if (result !== 'completed') {
        this.powerMessage = result === 'cancelled' ? tx('未看完广告，次数未扣除') : result === 'busy' ? tx('广告正在播放，请稍后再试') : tx('广告暂不可用，请稍后再试');
        this.notify(this.powerMessage); return;
      }
    }
    if (this.disposed || this.state !== state || version !== this.sessionVersion) return;
    if (kind === 'hint') {
      const hint = requestHint(this.state), next = consumeInventory(this.economy, 'hint');
      if (!hint || !next) return;
      this.saveEconomy(next); this.noteTask('booster'); this.hint = hint; this.selected = -1; this.ghost = null;
      this.notify(tx('已标出第 {0} 块方块的落点，拖入即可', hint.index + 1)); return;
    }
    if (kind === 'rotate') {
      this.rotationMode = true; this.rotationOriginals = this.state.pieces.slice(); this.powerMessage = '';
      this.rotationGuideAt = Date.now();
      this.notify(tx('点木块试转，再拖入棋盘；点旋转按钮退出')); return;
    }
    if (kind === 'bomb' || kind === 'bulldozer') {
      this.stopRotation();
      const destructive = kind === 'bomb' ? applyBomb(this.state) : applyBulldozer(this.state);
      if (!destructive) return;
      // Only checked here: the item is taken at impact from the wallet as it is then (coins or items that arrive during
      // the animation, a purchase among them, stay).
      if (!consumeInventory(this.economy, kind)) return;
      this.noteTask('booster');
      const at = Date.now();
      this.pendingDestruction = { kind, at, impactMs: kind === 'bomb' ? 460 : 650,
        before: this.state, currentBoard: this.state.board, column: -1, charged: false,
        effect: destructive, version: this.sessionVersion };
      this.rewardBusy = true; this.stopLevelClock(); this.pointerCancel();
      this.selected = -1; this.hint = null; this.clearFx = null; this.placeFx = null; this.gainFx = null; this.returnFx = null;
      this.destructionFx = { kind, at, area: destructive.area };
      this.resultAt = at + 2000; this.pop.at = 0; this.powerMessage = '';
      this.invalidate(); return;
    }
    if (kind === 'refresh' && this.freeSwap) { this.freeSwap = false; this.noteTask('booster'); }
    else if (kind === 'refresh') {
      const next = consumeInventory(this.economy, 'refresh'); if (!next) return; this.saveEconomy(next); this.noteTask('booster');
    }
    this.state = effect!.state; this.powerUses[kind]++; this.rotationMode = false; this.rotationOriginals = null;
    // Saved at once, like the extra slot: a revive paid for with a video (and a refresh's item) survives the app being
    // closed before the next move (Codex review 12-01, #11).
    this.saveRun();
    if (kind === 'revive' && !(this.freeRevive && !this.noAds)) this.rewardGranted('revive');
    this.pointerCancel(); this.selected = -1; this.hint = null; this.overlay = null; this.powerMessage = ''; this.resultAt = 0; this.pop.at = 0;
    this.flash = effect!.cleared; this.flashAt = Date.now();
    if (effect!.cleared.length) this.burst(effect!.cleared);
    this.feedback(kind === 'revive' ? 'clear' : 'place');
    this.notify(kind === 'revive' ? tx('空间腾好啦，保留分数继续挑战') : tx('剩余木块变为单格，找个空位放进去'));
    this.invalidate();
  }
  private async doubleCoins() {
    const reward = this.settlement;
    if (this.rewardBusy || this.disposed || this.overlay || this.state.status !== 'won' || !reward?.canDouble) return;
    const state = this.state, version = this.sessionVersion;
    this.rewardBusy = true; this.invalidate();
    let result: RewardResult;
    try { result = await this.requestReward('doubleCoins'); } catch { result = 'error'; }
    if (this.disposed || version !== this.sessionVersion) return;
    this.rewardBusy = false;
    if (this.state !== state || this.settlement?.runId !== reward.runId) return;
    // What happened is a toast over the sheet (a line under the reward card ran into the next-level button).
    if (result !== 'completed') { this.notify(result === 'cancelled' ? tx('未看完广告，金币未变化') : tx('广告暂不可用，金币未变化')); return; }
    const doubled = doubleReward(this.economy, reward.runId);
    if (doubled) { this.saveEconomy(doubled.state); this.rewardGranted('doubleCoins'); this.settlement = { ...reward, canDouble: false }; this.doubledBonus = doubled.coinsGranted; this.notify(tx('双倍已领取，额外 +{0} 金币', doubled.coinsGranted)); }
    this.invalidate();
  }

  /** `quiet`: finishing it at once on the way to the background (no sound, shake, vibration or particles). */
  private advanceDestruction(now: number, quiet = false) {
    const pending = this.pendingDestruction;
    if (!pending) return;
    if (this.disposed || pending.version !== this.sessionVersion || this.state.mode !== pending.before.mode ||
      this.state.level?.id !== pending.before.level?.id || this.state.board !== pending.currentBoard || isLevelExpired(this.state)) {
      this.pendingDestruction = null; this.rewardBusy = false; this.destructionFx = null; return;
    }
    const age = now - pending.at;
    let effect: Destruction | null = null, cleared: Cell[] = [];
    if (pending.kind === 'bulldozer') {
      // The blade is .41 model-width in front of its center. Match its visible
      // position in drawDestruction, clearing each contacted column immediately.
      const progress = Math.min(1, Math.max(0, age / 1100 * 1.5));
      const column = Math.max(-1, Math.min(7, Math.floor(-1.5 + progress * 11 + 1.23)));
      if (column > pending.column) {
        const previous = pending.column; pending.column = column;
        effect = applyBulldozer(pending.before, column);
        if (effect) cleared = effect.cleared.filter(cell => cell.x > previous);
      }
    } else {
      if (age < pending.impactMs) return;
      effect = pending.effect; cleared = effect.cleared;
    }
    if (effect) {
      if (!quiet && (pending.kind === 'bomb' || cleared.length)) { this.sound.boom(); this.shake = { at: now, power: pending.kind === 'bomb' ? 8 : 4 }; this.feedback(pending.kind === 'bomb' ? 'big' : 'clear'); }
      const remaining = this.state.level?.timeRemainingMs;
      this.state = effect.state;
      if (this.state.level && remaining !== undefined) this.state = { ...this.state, level: { ...this.state.level, timeRemainingMs: remaining } };
      pending.currentBoard = this.state.board;
      if (!pending.charged) { const next = consumeInventory(this.economy, pending.kind); if (next) this.saveEconomy(next); pending.charged = true; }
      if (cleared.length && !quiet) {
        this.flash = cleared; this.flashAt = now; this.goalPulseAt = now;
        this.burst(cleared.map(cell => ({ ...cell, tone: Math.max(0, pending.before.board[cell.y][cell.x] - 1) })), 2);
        this.feedback('clear');
      }
    }
    if (pending.kind === 'bulldozer' && age < 740) return;
    this.pendingDestruction = null; this.rewardBusy = false; this.levelClockAt = null;
    this.resultAt = this.state.status === 'playing' ? 0 : now;
    this.notify(pending.kind === 'bomb' ? tx('炸弹已清除一片 3×3 区域') : tx('推土机已清除底部三排'));
    if (quiet) this.destructionFx = null;
    if (this.state.status === 'won') { this.finishCampaignVictory(); if (!quiet) { this.feedback('win'); this.celebrate(); } }
  }
  /**
   * A lifted piece with its soft shadow as one baked image (a blurred shadow per tile per frame made drags stutter),
   * drawn at (x, y) w×h. Without arguments it only bakes the image, so the first drag of a new piece does not pay for it.
   */
  private lifted(piece: Piece, x = 0, y = 0, w = 0, h = 0) {
    const bounds = getPieceBounds(piece), cell = this.cell, shape = piece.cells.map(p => `${p.x}${p.y}`).join('');
    const key = `lift|${piece.color ?? 0}|${piece.star ? 1 : 0}|${piece.bomb ? 1 : 0}|${shape}`, pad = this.px(30) + 1;
    const paint = () => { const g = this.ctx; g.shadowColor = '#02081f88'; g.shadowBlur = 18; g.shadowOffsetY = 12; this.piece(piece, 0, 0, cell, .96); };
    if (w) this.baked(key, x, y, bounds.width * cell, bounds.height * cell, pad, paint, w, h);
    else this.sprites.get(`${key}|${this.pageArt.progress.done}`, bounds.width * cell, bounds.height * cell, pad, this.scale * this.ratio, ctx => this.paintOn(ctx, paint));
  }
  /** Once the screen is idle, bakes the lifted images of the pieces waiting in the tray. */
  private prebakeSoon() {
    if (!this.sprites.enabled || this.prebakeTimer !== null || this.screen !== 'game') return;
    this.prebakeTimer = setTimeout(() => {
      this.prebakeTimer = null;
      if (this.disposed || this.paused || this.drag || this.screen !== 'game' || this.frame !== null) return;
      for (const piece of this.state.pieces) if (piece) this.lifted(piece);
    }, 150);
  }
  /** Runs `paint` (which draws on this.ctx) against another context: an off-screen copy (src/ui/bake.ts). */
  private paintOn(ctx: CanvasRenderingContext2D, paint: () => void) {
    const main = this.ctx; this.ctx = ctx;
    try { paint(); } finally { this.ctx = main; }
  }
  /** Logical units for `n` device pixels (shadow blur and offsets are in device pixels). */
  private px(n: number) { return n / (this.scale * this.ratio); }
  /**
   * Draws `paint` — the w×h box at the origin, its soft shadow reaching `pad` beyond — at (x, y), scaled to dw×dh.
   * Painted once into the sprite cache and reused while `key` (plus the box and resolution) holds: a blurred shadow
   * or a filter drawn every frame costs phone GPUs an extra off-screen pass. Without off-screen canvases it draws directly.
   * `still` drawings (page words, plates) keep their exact sub-pixel place; moving ones share one image.
   */
  private baked(key: string, x: number, y: number, w: number, h: number, pad: number, paint: () => void, dw = w, dh = h, still = false) {
    // Art still arriving changes the key, so nothing baked before its image loaded is kept.
    const c = this.ctx, k = this.scale * this.ratio, fx = dw / w, fy = dh / h, key2 = `${key}|${this.pageArt.progress.done}`;
    const m = this.sprites.enabled ? c.getTransform() : null, paintOn = (ctx: CanvasRenderingContext2D) => this.paintOn(ctx, paint);
    // Unscaled and unrotated (plates, page words): blit on whole device pixels with the sub-pixel offset painted in, so it stays sharp.
    if (still && m && fx === 1 && fy === 1 && !m.b && !m.c && Math.abs(m.a - k) < 1e-6 && Math.abs(m.d - k) < 1e-6) {
      const X = m.a * x + m.e, Y = m.d * y + m.f, ix = Math.floor(X), iy = Math.floor(Y);
      const sprite = this.sprites.get(key2, w, h, pad, k, paintOn, Math.round((X - ix) * 8) / 8, Math.round((Y - iy) * 8) / 8);
      if (sprite) { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(sprite.canvas, ix - sprite.origin, iy - sprite.origin); c.restore(); return; }
    }
    const sprite = m && this.sprites.get(key2, w, h, pad, k, paintOn);
    if (!sprite) { c.save(); c.translate(x, y); c.scale(fx, fy); paint(); c.restore(); return; }
    const o = sprite.origin / k;
    c.drawImage(sprite.canvas, x - o * fx, y - o * fy, sprite.canvas.width / k * fx, sprite.canvas.height / k * fy);
  }
  /**
   * Strokes the current path with a soft halo of `glow` about `blur` device pixels wide (three wider, fainter strokes
   * instead of shadowBlur), then the `core` line of `width` on top when given.
   */
  private softStroke(glow: string, blur: number, core?: string, width = 1) {
    const c = this.ctx, alpha = c.globalAlpha, spread = this.px(blur);
    c.save(); c.strokeStyle = glow;
    for (const [reach, strength] of [[1, .12], [.62, .2], [.3, .3]]) { c.globalAlpha = alpha * strength; c.lineWidth = width + spread * reach * 2; c.stroke(); }
    c.restore();
    if (core) { c.strokeStyle = core; c.lineWidth = width; c.stroke(); }
  }
  /** A small star with a soft glow (sizes rounded to half units so the sprites are shared). */
  private spark(x: number, y: number, r: number, color: string, glow = color, blur = 6) {
    r = Math.max(.5, Math.round(r * 2) / 2);
    this.baked(`spark|${color}|${glow}|${blur}`, x - r, y - r, r * 2, r * 2, this.px(blur) + 1, () => {
      const c = this.ctx; c.shadowColor = glow; c.shadowBlur = blur; this.star(r, r, r, color);
    });
  }
  /** Nine-slice plate with a coloured glow of `blur` device pixels around it. */
  private glowPlate(name: PageSprite, r: Rect, glow: string, blur: number) {
    this.baked(`glow|${name}|${glow}|${blur}`, r.x, r.y, r.w, r.h, this.px(blur) + 1, () => {
      const c = this.ctx; c.shadowColor = glow; c.shadowBlur = blur; this.pageArt.nine(c, name, 0, 0, r.w, r.h);
    }, r.w, r.h, true);
  }
  /**
   * Centred words with a soft shadow, painted once per text: `fill` is a colour (ink-centred like text()) or makes a
   * gradient for the words' box, top to bottom.
   */
  private shadowText(text: string, x: number, y: number, size: number, weight: number, fill: string | ((c: CanvasRenderingContext2D, top: number, bottom: number) => CanvasGradient),
    shadow: { color: string; blur: number; offsetY?: number }, maxWidth = 360) {
    const c = this.ctx; this.fitFont(text, weight, size, x, 'center', maxWidth);
    const w = Math.min(maxWidth, typeof c.measureText === 'function' ? c.measureText(text).width : text.length * size) + 4, h = size * 1.6;
    const pad = this.px(shadow.blur + (shadow.offsetY ?? 0)) + 1;
    this.baked(`text|${text}|${size}|${weight}|${typeof fill === 'string' ? fill : 'gradient'}|${shadow.color}|${shadow.blur}|${shadow.offsetY ?? 0}|${FONT}`, x - w / 2, y - h / 2, w, h, pad, () => {
      const g = this.ctx; g.shadowColor = shadow.color; g.shadowBlur = shadow.blur; g.shadowOffsetY = shadow.offsetY ?? 0;
      if (typeof fill === 'string') { this.text(text, w / 2, h / 2, size, fill, 'center', weight, maxWidth); return; }
      g.font = `${weight} ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = fill(g, h / 2 - size / 2, h / 2 + size / 2); this.fillWords(g, text, w / 2, h / 2, maxWidth, weight, size);
    });
  }
  private rounded(x: number, y: number, w: number, h: number, r: number) {
    const c = this.ctx; r = Math.min(r, w / 2, h / 2);
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  private panel(r: Rect, fill: string, radius = 12, stroke?: string) {
    this.rounded(r.x, r.y, r.w, r.h, radius); this.ctx.fillStyle = fill; this.ctx.fill(); if (stroke) { this.ctx.strokeStyle = stroke; this.ctx.lineWidth = 1; this.ctx.stroke(); }
  }
  private skin(r: Rect, id = 'ui_modal_panel') {
    if (!this.assets.draw(this.ctx, id, r.x, r.y, r.w, r.h, true)) this.panel(r, '#174184', 15, '#5b9bdd');
  }
  private icon(id: string, cx: number, cy: number, w: number, h = w) {
    this.assets.fit(this.ctx, id, cx - w / 2, cy - h / 2, w, h);
  }
  private drawRotateGlyph(x: number, y: number, size: number, now: number, shadow?: { color: string; blur: number }) {
    const angle = Math.max(0, now - this.rotationGuideAt) / 1200 * Math.PI * 2;
    this.ctx.save(); this.ctx.translate(x, y); this.ctx.rotate(angle);
    // Same glyph as the dock's rotate tool, so the spinning hint reads as that tool; a shadowed one spins as a baked image.
    const glyph = (cx: number, cy: number) => { if (this.pageArt.has('tool_rotate')) this.pageArt.fit(this.ctx, 'tool_rotate', cx, cy, size, size); else this.icon('icon_rotate', cx, cy, size); };
    if (shadow) this.baked(`rotate|${shadow.color}|${shadow.blur}|${this.pageArt.has('tool_rotate')}`, -size / 2, -size / 2, size, size, this.px(shadow.blur) + 1, () => {
      const g = this.ctx; g.shadowColor = shadow.color; g.shadowBlur = shadow.blur; glyph(size / 2, size / 2);
    });
    else glyph(0, 0);
    this.ctx.restore();
  }
  private button(r: Rect, label: string, style: 'primary' | 'secondary' | 'gold' = 'primary', enabled = true, textSize = 14) {
    this.skin(r, 'ui_button_' + (enabled ? style : 'disabled'));
    this.text(label, r.x + r.w / 2, r.y + r.h / 2 - .5, textSize,
      !enabled ? '#a3bbdb' : style === 'primary' ? '#073f3d' : style === 'gold' ? '#5c3809' : '#f2f7ff', 'center', 800, r.w - 16);
  }
  /**
   * Sets the font; in languages other than Simplified Chinese (whose layout the sizes were made for) a label wider
   * than `maxWidth` — by default the room to the page edge — shrinks, to 62% at most. Returns the width left to squeeze into.
   */
  /** How wide `text` is in bold at `size` (a guess where the canvas cannot measure). */
  private noteWidth(text: string, size: number) {
    const c = this.ctx; c.font = `800 ${size}px ${FONT}`;
    return typeof c.measureText === 'function' ? c.measureText(text).width : text.length * size;
  }
  private fitFont(text: string, weight: number, size: number, x: number, align: CanvasTextAlign, maxWidth?: number) {
    const c = this.ctx;
    c.font = `${weight} ${size}px ${FONT}`;
    if (getLocale() === 'zh-Hans' || typeof c.measureText !== 'function') return maxWidth;
    const edge = align === 'center' ? 2 * Math.min(x, 390 - x) : align === 'right' || align === 'end' ? x : 390 - x;
    const room = maxWidth ?? (x > 0 && x < 390 ? Math.max(40, edge - 12) : 360);
    const width = c.measureText(text).width;
    if (width > room) c.font = `${weight} ${Math.max(size * .62, Math.floor(size * room / width * 10) / 10)}px ${FONT}`;
    return room;
  }
  /**
   * Breaks `text` into lines no wider than `maxWidth`, between the language's words (Intl.Segmenter: spaces, Chinese and
   * Thai words alike; a space inside Chinese used to break the sentence there), never starting a line with closing
   * punctuation, and evens the lines out. Without a segmenter: at spaces, else between characters.
   */
  private wrapLines(text: string, maxWidth: number, size: number, weight: number) {
    const c = this.ctx;
    c.font = `${weight} ${size}px ${FONT}`;
    const width = (s: string) => typeof c.measureText === 'function' ? c.measureText(s).width : s.length * size;
    const Segmenter = (Intl as { Segmenter?: new (locale: string, options: { granularity: 'word' }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
    const pieces = Segmenter ? [...new Segmenter(getLocale(), { granularity: 'word' }).segment(text)].map(part => part.segment) : text.includes(' ') ? text.split(/(?<= )/) : [...text];
    const wrap = (limit: number) => {
      const lines: string[] = [];
      let line = '';
      for (const piece of pieces) {
        if (line.trim() && width(line + piece) > limit && !/^[，。、；：！？）》」』,.;:!?)%]/.test(piece)) { lines.push(line.trimEnd()); line = piece.trimStart(); } else line += piece;
      }
      if (line) lines.push(line.trimEnd());
      return lines;
    };
    const lines = wrap(maxWidth);
    if (lines.length < 2) return lines;
    // Even lines: the narrowest width that keeps the same number of lines, so no word is left alone on the last one
    // ("无尽挑战一局得 1500 / 分", text audit 2026-11-27).
    let lo = maxWidth * .4, hi = maxWidth;
    for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (wrap(mid).length === lines.length) hi = mid; else lo = mid; }
    return wrap(hi);
  }
  private text(text: string, x: number, y: number, size = 14, color = C.ink, align: CanvasTextAlign = 'left', weight = 800, maxWidth?: number) {
    const c = this.ctx, room = this.fitFont(text, weight, size, x, align, maxWidth);
    c.textAlign = align; c.fillStyle = color;
    this.fillWords(c, text, this.inkX(text, x, align, room), this.inkY(text, y), room, weight, size);
  }
  /**
   * Centred words are centred by their ink, not their advance: a full-width "？" or "，" has its blank on one side and
   * pulled "返回主页？" 6 px left on its plaque (text audit, 2026-11-27). Others are left as they are.
   */
  private inkX(text: string, x: number, align: CanvasTextAlign, room?: number) {
    const c = this.ctx;
    if (align !== 'center' || typeof c.measureText !== 'function') return x;
    const m = c.measureText(text);
    if (!Number.isFinite(m.actualBoundingBoxLeft) || !Number.isFinite(m.actualBoundingBoxRight)) return x;
    const squeeze = room && m.width > room ? room / m.width : 1;
    return x + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2 * squeeze;
  }
  /** Words in the house style: cream ones (on clay buttons) with their soft warm shadow, others plain. */
  private words(text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center', maxWidth?: number) {
    if (color === C.cream) this.outlined(text, x, y, size, color, align, maxWidth); else this.text(text, x, y, size, color, align, 800, maxWidth);
  }
  /**
   * A row of icons and words as one group centred on (cx, cy), `gap` apart, every part level with the row's middle; a
   * part of several lines stacks them centred on each other. Icons take their picture's own width. Words shrink to keep
   * the row within maxWidth. User 2026-11-22/27: an icon pinned to a frame's end with the words centred in what was
   * left sat far from them and pulled the whole label off centre.
   */
  private row(cx: number, cy: number, parts: RowPart[], maxWidth: number, gap = 8, column?: RowColumn) {
    const c = this.ctx, sized = this.rowSizes(parts, maxWidth, gap);
    // In a column the first part takes the shared lead slot and the words its shared width, read from the left.
    const lead = column && sized.length > 1 ? column.lead : 0;
    const total = column ? column.lead + gap + column.ink : sized.reduce((sum, p) => sum + p.w, 0) + gap * (sized.length - 1);
    let x = cx - total / 2;
    sized.forEach((p, i) => {
      const slot = i === 0 && lead ? lead : p.w, left = !!column && i > 0;
      if ('icon' in p.part) this.pageArt.fit(c, p.part.icon, x + slot / 2, cy, p.w, p.h);
      else {
        const lines = p.part.lines;
        // A column's words share one scale and one width, so the titles stay the same size whatever the language.
        const scaled = left ? lines.map(line => ({ ...line, size: line.size * column!.scale })) : lines;
        const heights = scaled.map(line => line.size * 1.2), block = heights.reduce((a, b) => a + b, 0);
        // Lines stacked by their line height, then the stack moved so its ink (each line's own strokes) sits on cy:
        // a big title over a small line left the ink 1 px low (studio gate, 2 px at 1080, 2026-11-29).
        let y = cy - block / 2;
        const mids = heights.map(h => { const m = y + h / 2; y += h; return m; });
        const half = scaled.map(line => { c.font = `800 ${line.size}px ${FONT}`; const m = typeof c.measureText === 'function' ? c.measureText(line.text) : null; const h = m ? m.actualBoundingBoxAscent + m.actualBoundingBoxDescent : NaN; return Number.isFinite(h) && h > 0 ? h / 2 : line.size * .4; });
        const top = Math.min(...mids.map((m, k) => m - half[k])), bottom = Math.max(...mids.map((m, k) => m + half[k])), shift = cy - (top + bottom) / 2;
        // Words held to their advance (what fitFont measures), not their ink, or fitFont shrinks them and the group's
        // ink drifts off its middle (Thai, full-width "＆": 1 px).
        // Read from the left, each line's ink (not its advance) starts at x.
        const start = (line: { text: string; size: number }) => { c.font = `800 ${line.size}px ${FONT}`; c.textAlign = 'left'; const m = typeof c.measureText === 'function' ? c.measureText(line.text) : null; return m && Number.isFinite(m.actualBoundingBoxLeft) ? x + m.actualBoundingBoxLeft : x; };
        scaled.forEach((line, k) => this.words(line.text, left ? start(line) : x + slot / 2, mids[k] + shift, line.size, line.color, left ? 'left' : 'center', left ? column!.words + 1 : p.adv ?? p.w));
      }
      x += slot + gap;
    });
  }
  /** Each part's width as row() draws it: icons by their picture, words by their ink, squeezed to fit maxWidth. */
  private rowSizes(parts: RowPart[], maxWidth: number, gap = 8) {
    const c = this.ctx;
    const sized = parts.map(part => {
      if ('icon' in part) {
        const s = this.pageArt.size(part.icon);
        let k = Math.min(part.w / s.w, part.h / s.h);
        // At least a little taller than the words beside it (studio text gate): Thai stacked marks make a line's ink
        // taller than its size, and the icon sized from the size alone came out shorter than the words.
        const words = parts.find(other => 'lines' in other) as Extract<RowPart, { lines: unknown }> | undefined;
        if (words && typeof c.measureText === 'function') {
          const ink = Math.max(...words.lines.map(line => { c.font = `800 ${line.size}px ${FONT}`; const m = c.measureText(line.text); const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent; return Number.isFinite(h) ? h : 0; }));
          if (s.h * k < ink * 1.12) k = Math.min(k * 1.3, ink * 1.12 / s.h);
        }
        return { part, w: s.w * k, h: s.h * k, adv: undefined as number | undefined };
      }
      // Words by the width of their ink (Thai marks and full-width punctuation leave blank inside the advance).
      const widths = part.lines.map(line => {
        c.font = `800 ${line.size}px ${FONT}`;
        if (typeof c.measureText !== 'function') return line.text.length * line.size;
        const m = c.measureText(line.text), ink = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
        return Number.isFinite(ink) && ink > 0 ? ink : m.width;
      });
      const advances = part.lines.map(line => { c.font = `800 ${line.size}px ${FONT}`; return typeof c.measureText === 'function' ? c.measureText(line.text).width : line.text.length * line.size; });
      return { part, w: Math.max(0, ...widths), h: 0, adv: Math.max(0, ...advances) as number | undefined };
    });
    const icons = sized.filter(p => 'icon' in p.part).reduce((sum, p) => sum + p.w, 0) + gap * (parts.length - 1);
    const words = sized.filter(p => !('icon' in p.part)).reduce((sum, p) => sum + p.w, 0);
    const squeeze = words > 0 ? Math.min(1, Math.max(0, maxWidth - icons) / words) : 1;
    for (const p of sized) if (!('icon' in p.part)) { p.w *= squeeze; if (p.adv !== undefined) p.adv *= squeeze; }
    return sized;
  }
  /**
   * Rows stacked as one column (user 2026-11-29: the Play triangle and the Endless ∞ out of line): the widest lead
   * part sets a slot every row's lead centres in, and the widest words a width they all start at. The column as a
   * whole sits on the middle, so a short label is no longer centred by itself.
   */
  private rowColumn(rows: { parts: RowPart[]; maxWidth: number }[], gap = 8): RowColumn {
    const c = this.ctx;
    const lead = Math.max(...rows.map(r => r.parts.length > 1 ? this.rowSizes(r.parts.slice(0, 1), r.maxWidth, gap)[0].w : 0));
    // The words by their advance (what fitFont measures), so drawing them in the shared width never shrinks one more.
    const advance = (part: RowPart) => 'icon' in part ? 0 : Math.max(0, ...part.lines.map(line => {
      c.font = `800 ${line.size}px ${FONT}`;
      return typeof c.measureText === 'function' ? c.measureText(line.text).width : line.text.length * line.size;
    }));
    const natural = rows.map(r => r.parts.slice(1).reduce((sum, part) => sum + advance(part), 0) + gap * Math.max(0, r.parts.length - 2));
    const scale = Math.min(1, ...rows.map((r, i) => natural[i] > 0 ? Math.max(0, r.maxWidth - lead - gap) / natural[i] : 1));
    // The words' ink at that scale (centring), beside their advance (fitting).
    const ink = (part: RowPart) => 'icon' in part ? 0 : Math.max(0, ...part.lines.map(line => {
      c.font = `800 ${line.size * scale}px ${FONT}`;
      const m = typeof c.measureText === 'function' ? c.measureText(line.text) : null, w = m ? m.actualBoundingBoxLeft + m.actualBoundingBoxRight : NaN;
      return Number.isFinite(w) && w > 0 ? w : line.text.length * line.size * scale;
    }));
    return { lead, words: Math.max(...natural) * scale, ink: Math.max(...rows.map(r => r.parts.slice(1).reduce((sum, part) => sum + ink(part), 0) + gap * Math.max(0, r.parts.length - 2))), scale };
  }

  /**
   * Redmi (2026-11-26): its Chinese font has no bold face, so weight 800 drew regular Chinese beside bold digits and every
   * page looked thin. Checked once per font stack by drawing a sample at 400 and 800: a script whose bold adds no ink
   * is thickened with a stroke of the words' own colour (not an outline).
   */
  private boldCheck: { font: string; latin: boolean; other: boolean } | null = null;
  private boldMissing() {
    if (this.boldCheck?.font === FONT) return this.boldCheck;
    const check = { font: FONT, latin: false, other: false };
    // A bundled bold face (Chinese, Japanese, Korean; it holds Latin too) answers every weight with its bold: never thin.
    if (hasBundledFont()) return (this.boldCheck = check);
    try {
      const g = this.options.createLayer?.(120, 60)?.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | null | undefined;
      if (g && typeof g.getImageData === 'function') {
        const ink = (weight: number, sample: string) => {
          g.clearRect(0, 0, 120, 60); g.font = `${weight} 40px ${FONT}`; g.textBaseline = 'middle'; g.fillStyle = '#000'; g.fillText(sample, 4, 30);
          const data = g.getImageData(0, 0, 120, 60).data;
          let sum = 0; for (let i = 3; i < data.length; i += 4) sum += data[i];
          return sum;
        };
        let unsure = false;
        const thin = (sample: string) => { const regular = ink(400, sample); if (!regular) unsure = true; return regular > 0 && ink(800, sample) < regular * 1.08; };
        check.latin = thin('Hg'); check.other = thin(BOLD_SAMPLE[getLocale()] ?? '国');
        // Nothing drawn yet (the font not ready): ask again next time rather than keep a wrong answer.
        if (unsure) return check;
      }
    } catch { /* No layer to measure on: draw as the font gives it. */ }
    return (this.boldCheck = check);
  }
  /** fillText, then for bold words in a script without a real bold (boldMissing) a stroke over just those runs. */
  private fillWords(c: CanvasRenderingContext2D, text: string, x: number, y: number, room: number | undefined, weight: number, size: number) {
    if (room) c.fillText(text, x, y, room); else c.fillText(text, x, y);
    if (weight < 600 || !text || typeof c.strokeText !== 'function' || typeof c.measureText !== 'function') return;
    const missing = this.boldMissing();
    if (!missing.latin && !missing.other) return;
    const runs = [...text.matchAll(SCRIPT_RUNS)], thin = runs.filter(run => LATIN_RUN.test(run[0]) ? missing.latin : missing.other);
    if (!thin.length) return;
    c.save();
    c.shadowColor = 'rgba(0,0,0,0)'; c.lineJoin = 'round'; c.strokeStyle = c.fillStyle; c.lineWidth = size * FAUX_BOLD;
    if (thin.length === runs.length) { if (room) c.strokeText(text, x, y, room); else c.strokeText(text, x, y); }
    else {
      // Each run where the whole line puts it, squeezed alike when the line is held to `room`.
      const full = c.measureText(text).width, k = room && full > room ? room / full : 1, align = c.textAlign;
      const left = align === 'center' ? x - full * k / 2 : align === 'right' || align === 'end' ? x - full * k : x;
      c.textAlign = 'left';
      for (const run of thin) {
        const at = left + c.measureText(text.slice(0, run.index)).width * k;
        if (k < 1) c.strokeText(run[0], at, y, c.measureText(run[0]).width * k); else c.strokeText(run[0], at, y);
      }
    }
    c.restore();
  }
  /**
   * Sets the baseline so the glyphs' ink is vertically centred on y. Canvas 'middle' centres the font's em box instead,
   * which Windows fonts (Microsoft YaHei) place high, so labels looked lifted inside buttons. Falls back to 'middle'.
   */
  private inkY(text: string, y: number) {
    const c = this.ctx;
    c.textBaseline = 'alphabetic';
    const m = typeof c.measureText === 'function' ? c.measureText(text) : null;
    if (m && Number.isFinite(m.actualBoundingBoxAscent) && Number.isFinite(m.actualBoundingBoxDescent) && m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > 0)
      return y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    c.textBaseline = 'middle';
    return y;
  }
  private line(x1: number, y1: number, x2: number, y2: number, color: string, width = 1) {
    const c = this.ctx; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.strokeStyle = color; c.lineWidth = width; c.stroke();
  }
  private tile(x: number, y: number, size: number, tone = 0, muted = false) {
    const c = this.ctx, color = ((tone % TILE_IDS.length) + TILE_IDS.length) % TILE_IDS.length;
    c.save();
    if (muted && this.sprites.enabled && this.pageArt.has(TILE_IDS[color])) {
      c.globalAlpha *= .42;
      this.baked(`grey|${TILE_IDS[color]}`, x, y, size, size, 0, () => { const g = this.ctx; g.filter = 'grayscale(1)'; this.pageArt.draw(g, TILE_IDS[color], 0, 0, size, size); });
      c.restore(); return;
    }
    if (muted) { c.globalAlpha *= .42; if ('filter' in c) c.filter = 'grayscale(1)'; }
    if (!this.pageArt.draw(c, TILE_IDS[color], x, y, size, size) && !this.assets.draw(c, TILE_IDS[color], x, y, size, size))
      this.panel({ x: x + 1, y: y + 1, w: size - 2, h: size - 2 }, muted ? '#b9a497' : TONES[color].base, size * .1);
    c.restore();
  }
  /** Lab cells: tone 5 steel, 6 crate, 7 cracked crate. Code drawing is the fallback until the art loads. */
  private special(x: number, y: number, size: number, tone: number) {
    if (tone === STONE - 1) { this.stoneTile(x, y, size); return; }
    const art: PageSprite = tone === STEEL - 1 ? 'tile_steel' : tone === CRATE_CRACKED - 1 ? 'tile_crate_cracked' : 'tile_crate';
    if (this.pageArt.draw(this.ctx, art, x, y, size, size)) return;
    const c = this.ctx, r = { x: x + 1.5, y: y + 1.5, w: size - 3, h: size - 3 }, lw = Math.max(1, size * .05);
    c.save();
    if (tone === STEEL - 1) {
      this.panel(r, '#8d9cb4', size * .12, '#d9e3f2');
      this.panel({ x: r.x + size * .12, y: r.y + size * .12, w: r.w - size * .24, h: r.h - size * .24 }, '#a9b7cc', size * .08);
      for (const [dx, dy] of [[.22, .22], [.78, .22], [.22, .78], [.78, .78]]) {
        c.beginPath(); c.arc(x + size * dx, y + size * dy, size * .06, 0, Math.PI * 2); c.fillStyle = '#5d6b82'; c.fill();
      }
    } else {
      const cracked = tone === CRATE_CRACKED - 1;
      this.panel(r, cracked ? '#b27434' : '#cf8d43', size * .1, '#f2c27e');
      this.line(r.x + size * .1, r.y + r.h * .34, r.x + r.w - size * .1, r.y + r.h * .34, '#7a4718', lw);
      this.line(r.x + size * .1, r.y + r.h * .66, r.x + r.w - size * .1, r.y + r.h * .66, '#7a4718', lw);
      this.line(r.x + size * .14, r.y + r.h * .86, r.x + r.w - size * .14, r.y + r.h * .14, '#8a5420', lw * 1.4);
      if (cracked) {
        const w = Math.max(1.5, size * .07);
        this.line(r.x + r.w * .3, r.y, r.x + r.w * .46, r.y + r.h * .4, '#3b1d05', w);
        this.line(r.x + r.w * .46, r.y + r.h * .4, r.x + r.w * .36, r.y + r.h * .62, '#3b1d05', w);
        this.line(r.x + r.w * .36, r.y + r.h * .62, r.x + r.w * .58, r.y + r.h, '#3b1d05', w);
        this.line(r.x + r.w * .46, r.y + r.h * .4, r.x + r.w * .8, r.y + r.h * .3, '#3b1d05', w * .8);
      }
    }
    c.restore();
  }
  /** Stone left by a timed bomb (1.3.0, art B: four brown river stones); the code drawing is the fallback until it loads. */
  private stoneTile(x: number, y: number, size: number) {
    const r = { x: x + 1.5, y: y + 1.5, w: size - 3, h: size - 3 }, w = Math.max(1.5, size * .07);
    if (this.pageArt.draw(this.ctx, 'tile_stone', x, y, size, size)) return;
    this.panel(r, '#c9a77c', size * .14, '#ead2ad');
    this.line(r.x + r.w * .18, r.y + r.h * .08, r.x + r.w * .42, r.y + r.h * .44, '#6b4a2b', w);
    this.line(r.x + r.w * .42, r.y + r.h * .44, r.x + r.w * .3, r.y + r.h * .7, '#6b4a2b', w);
    this.line(r.x + r.w * .42, r.y + r.h * .44, r.x + r.w * .84, r.y + r.h * .58, '#6b4a2b', w * .85);
  }
  /**
   * A timed bomb (1.3.0, art C): the stopwatch tile, its red ring shortened to the placements left and a bold digit.
   * On its last placement the tile shakes and the digit grows and flashes red, so the player sees it in time.
   */
  private timerMark(x: number, y: number, size: number, left: number, start: number, now: number) {
    const c = this.ctx, last = left <= 1, beat = (Math.sin(now / 90) + 1) / 2;
    c.save();
    if (last) c.translate(Math.sin(now / 37) * size * .035, Math.cos(now / 53) * size * .02);
    const crown = size * 121 / 1007;
    if (!this.pageArt.draw(c, 'tile_timer', x, y - crown, size, size + crown)) {
      this.panel({ x: x + 1.5, y: y + 1.5, w: size - 3, h: size - 3 }, '#e0452f', size * .14, '#ffd24a');
      c.beginPath(); c.arc(x + size / 2, y + size / 2, size * .3, 0, Math.PI * 2); c.fillStyle = '#f8e2c6'; c.fill();
    }
    // Cover the art's printed three-quarter arc with the cream face colour, then draw the live arc.
    const cx = x + size * .5, cy = y + size * .5, ring = size * .315, lw = size * .075;
    c.lineCap = 'round';
    c.beginPath(); c.arc(cx, cy, ring, 0, Math.PI * 2); c.strokeStyle = '#f2c94c'; c.lineWidth = lw * 1.15; c.stroke();
    const share = Math.max(0, Math.min(1, left / Math.max(1, start)));
    c.beginPath(); c.arc(cx, cy, ring, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * share); c.strokeStyle = last ? (beat > .5 ? '#ff2a1a' : '#c4231b') : '#e2412b'; c.lineWidth = lw; c.stroke();
    const fs = size * (last ? .5 + beat * .1 : .46);
    this.text(String(left), cx, cy, fs, last && beat > .5 ? '#ff2a1a' : '#a3170f', 'center', 900);
    c.restore();
  }
  private bombMark(cx: number, cy: number, size: number) {
    if (this.pageArt.has('mark_bomb')) { this.pageArt.fit(this.ctx, 'mark_bomb', cx, cy, size * .72, size * .72); return; }
    const c = this.ctx; c.save(); c.shadowColor = '#ff7a3a'; c.shadowBlur = size * .2;
    this.icon('icon_bomb', cx, cy, size * .74); c.restore();
  }
  private piece(piece: Piece, x: number, y: number, size: number, opacity = 1, muted = false) {
    this.ctx.save(); this.ctx.globalAlpha = opacity;
    for (const cell of piece.cells) this.tile(x + cell.x * size, y + cell.y * size, size, piece.color ?? 0, muted);
    const bomb = piece.bomb && piece.cells[0];
    if (bomb) this.bombMark(x + (bomb.x + .5) * size, y + (bomb.y + .5) * size, size);
    const timer = piece.timer && piece.cells[0];
    if (timer) this.timerMark(x + timer.x * size, y + timer.y * size, size, piece.timer!, piece.timer!, 0);
    const star = piece.star && piece.cells[0];
    if (star) {
      const sx = x + (star.x + .5) * size, sy = y + (star.y + .5) * size;
      this.ctx.save();
      if (muted && this.sprites.enabled) {
        this.ctx.globalAlpha *= .42;
        this.baked(`greyStar|${piece.color ?? 0}`, sx - size / 2, sy - size / 2, size, size, 0, () => { this.ctx.filter = 'grayscale(1)'; this.collectibleStar(size / 2, size / 2, size, piece.color ?? 0); });
      } else {
        if (muted) { this.ctx.globalAlpha *= .42; if ('filter' in this.ctx) this.ctx.filter = 'grayscale(1)'; }
        this.collectibleStar(sx, sy, size, piece.color ?? 0);
      }
      this.ctx.restore();
    }
    this.ctx.restore();
  }
  private preview(hint: Hint, isHint: boolean) {
    const piece = this.state.pieces[hint.index]; if (!piece) return;
    const valid = canPlacePiece(this.state, hint.index, hint.x, hint.y); const c = this.ctx;
    if (!valid) return;
    const color = TONES[piece.color ?? 0].light;
    for (const cell of piece.cells) {
      const x = hint.x + cell.x, y = hint.y + cell.y;
      if (x < 0 || y < 0 || x >= 8 || y >= 8) continue;
      if (!isHint) { c.save(); c.globalAlpha = .55; this.tile(this.board.x + x * this.cell, this.board.y + y * this.cell, this.cell, piece.color ?? 0); c.restore(); }
      else this.panel({ x: this.board.x + x * this.cell + 2, y: this.board.y + y * this.cell + 2, w: this.cell - 4, h: this.cell - 4 }, this.levelDefinition ? `${TONES[piece.color ?? 0].base}44` : '#76d9ff44', 4);
      c.save(); c.setLineDash(isHint ? [4, 3] : []); c.lineWidth = 1.5; c.strokeStyle = isHint && !this.levelDefinition ? '#b2f7ff' : color; this.rounded(this.board.x + x * this.cell + 3, this.board.y + y * this.cell + 3, this.cell - 6, this.cell - 6, 4); c.stroke(); c.restore();
    }
    if (piece.bomb && piece.cells[0]) this.bombMark(this.board.x + (hint.x + piece.cells[0].x + .5) * this.cell, this.board.y + (hint.y + piece.cells[0].y + .5) * this.cell, this.cell);
    const star = piece.star && piece.cells[0];
    if (star) {
      c.save(); c.globalAlpha = isHint ? .8 : .55;
      this.collectibleStar(this.board.x + (hint.x + star.x + .5) * this.cell,
        this.board.y + (hint.y + star.y + .5) * this.cell, this.cell, piece.color ?? 0);
      c.restore();
    }
    if (valid && !isHint) {
      // Blocks in lines this move would complete take the held piece's color and pulse, so the clear is visible before release.
      const { rows, columns } = this.completedLines(hint);
      if (rows.length || columns.length) {
        const pulse = .5 + .5 * Math.sin(Date.now() / 110);
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
          if (!rows.includes(y) && !columns.includes(x) || !this.state.board[y][x] || this.state.board[y][x] > TILE_IDS.length) continue;
          this.tile(this.board.x + x * this.cell, this.board.y + y * this.cell, this.cell, piece.color ?? 0);
        }
        c.save(); c.globalAlpha = .05 + .09 * pulse;
        const bands = [...rows.map(y => ({ x: this.board.x, y: this.board.y + y * this.cell, w: this.board.w, h: this.cell })), ...columns.map(x => ({ x: this.board.x + x * this.cell, y: this.board.y, w: this.cell, h: this.board.h }))];
        for (const r of bands) { this.panel(r, '#ffffff', 4); this.softStroke(color, 14); }
        c.restore();
      }
    }
  }
  private draw() {
    const c = this.ctx; const now = Date.now();
    this.advanceDestruction(now); this.updateLevelClock(now);
    c.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    const game = this.screen === 'game' && !this.booting;
    // The game page's still background covers every pixel itself.
    if (!game || !this.stillBg.enabled || !this.pageArt.has('bg_game')) { c.fillStyle = '#ebc5af'; c.fillRect(0, 0, this.width, this.height); }
    c.translate(this.offsetX, this.offsetY); c.scale(this.scale, this.scale);
    if (game) this.gameBg(now);
    if (this.booting) { this.drawLoading(now); return; }
    if (this.state.status !== this.lastStatus) {
      if (this.state.status === 'lost') this.sound.over(); else if (this.state.status === 'won') this.sound.win();
      if (this.state.status !== 'playing') this.noteResultTasks();
      this.lastStatus = this.state.status;
    }
    this.playWinCues(now);
    this.displayScore += (this.state.score - this.displayScore) * .22;
    if (Math.abs(this.state.score - this.displayScore) < .6) this.displayScore = this.state.score;
    this.hits = []; this.hitsFloor = 0;
    if (this.screen === 'home') {
      this.drawHome(now);
      if (!this.overlay) this.drawPageToast(now);
    } else this.drawGame(c, now);
    if (this.overlay === 'settings') this.drawSettings();
    else if (this.overlay === 'acquire') this.drawAcquire();
    else if (this.overlay === 'levels') this.drawLevelMenu();
    else if (this.overlay === 'lesson') this.drawLesson();
    else if (this.overlay === 'swapLesson') this.drawSwapLesson(now);
    else if (this.overlay === 'leaderboard') this.drawRanking();
    else if (this.overlay === 'checkin') this.drawCheckin(now);
    else if (this.overlay === 'stamina') this.drawStamina(now);
    else if (this.overlay === 'shop') this.drawShop(now);
    else if (this.overlay === 'tasks') this.drawTasks(now);
    else if (this.overlay === 'homeSettings') this.drawHomeSettings();
    else if (this.overlay === 'language') this.drawLanguage();
    else if (this.overlay === 'tuner') { if (this.tunerView === 'grid') this.drawTunerGrid(); else this.drawTunerPage(); }
    else if (this.overlay === 'adDiag') this.drawAdDiagnostics();
    else if (this.overlay === 'yard') this.drawYard(now);
    else if (this.screen === 'game' && this.state.status !== 'playing' && now - this.resultAt > (this.state.status === 'won' ? WIN.sheetMs : 520)) {
      this.drawModal();
      // A win's toasts (doubling the coins) sit at the top, over the dimmed board, clear of the sheet.
      if (this.state.status === 'won') this.drawPageToast(now, true);
    }
    if (this.overlay === 'checkin' || this.overlay === 'stamina' || this.overlay === 'shop' || this.overlay === 'tasks' || this.overlay === 'homeSettings' || this.overlay === 'language' || this.overlay === 'tuner' || this.overlay === 'adDiag' || this.overlay === 'yard') this.drawPageToast(now);
    // A cloud save further along comes first on the home screen, over the daily pages that open there by themselves.
    if (this.screen === 'home' && this.overlay !== 'levels' && this.cloudOffer) this.drawCloudOffer();
    // The birth-month question comes before anything else on the home screen (asked once; it may be skipped).
    if ((this.screen === 'home' && this.overlay !== 'levels' || this.ageFirst) && this.ageAsk) this.drawAgeAsk();
  }
  /** Ends the loading screen once everything requested has loaded or failed (art callbacks, not frames, drive this). */
  private checkBoot() {
    // Art can report in synchronously while the constructor is still creating the loaders.
    if (!this.booting || !this.pageArt || !this.praiseArt || !this.assets || this.bootProgress(Date.now()) < 1) return;
    this.booting = false;
    if (this.bootTimer !== null) clearTimeout(this.bootTimer);
    this.bootTimer = null;
    try { this.options.onBooted?.(Date.now() - this.bootAt); } catch { /* Reporting never blocks play. */ }
  }
  /** 0–1; 1 also once BOOT_TIMEOUT_MS has passed, so a failed download never blocks play. */
  private bootProgress(now: number) {
    if (now - this.bootAt > BOOT_TIMEOUT_MS) return 1;
    const packs = [...this.packProgress.values()];
    const images = [this.pageArt.progress, this.praiseArt.progress].reduce((sum, p) => ({ done: sum.done + p.done, total: sum.total + p.total }), { done: 0, total: 0 });
    if (packs.every(p => p >= 1) && !this.pageArt.pending && !this.praiseArt.pending && this.assets.settled) return 1;
    const download = packs.length ? packs.reduce((a, b) => a + b, 0) / packs.length : 1;
    const decoded = images.total ? images.done / images.total : 0;
    return Math.min(.99, packs.length ? download * .7 + decoded * .3 : decoded);
  }
  /** Start-up screen: page background, logo and a gold progress bar with "加载中 N%". */
  private drawLoading(now: number) {
    const c = this.ctx, progress = this.bootProgress(now), top = this.safeTop, bottom = this.logicalH - this.safeBottom;
    this.pageBg();
    const logoH = this.logoHeight();
    if (this.pageArt.has('title_logo_en')) this.pageArt.fit(c, 'title_logo_en', 195, top + 150, logoH * 2, logoH);
    else this.outlined('Block Spree', 195, top + 150, 44, C.warn);
    // Clay groove with a terracotta fill (P01); never narrower than the fill's rounded ends.
    const bar = { x: 60, y: bottom - 150, w: 270, h: 26 };
    if (!this.pageArt.nine(c, 'bar_track', bar.x, bar.y, bar.w, bar.h)) this.panel(bar, '#f1d7c4', 13, '#d9b59b');
    if (progress > 0 && !this.pageArt.nine(c, 'bar_fill', bar.x + 3, bar.y + 3, Math.max(26, (bar.w - 6) * progress), bar.h - 6))
      this.panel({ x: bar.x + 3, y: bar.y + 3, w: Math.max(20, (bar.w - 6) * progress), h: bar.h - 6 }, '#c8583f', 10);
    this.text(tx('加载中 {0}%', Math.floor(progress * 100)), 195, bar.y + 44, 17, C.ink, 'center', 800);
    this.text(tx('首次打开需要下载资源，请稍候'), 195, bar.y + 70, 12, C.muted, 'center', 800);
  }
  private drawGame(c: CanvasRenderingContext2D, now: number) {
    this.drawHeader(now); this.drawBoard(now); this.drawTray(now); this.drawPowers();
    if (this.guideVisible()) this.drawTutorialGuide(now);
    if (this.drag?.moved) {
      // Lift: grow from tray size to board size while flying up to the finger.
      const piece = this.state.pieces[this.drag.index]!, target = this.dragPosition(), from = this.trayPlacement(this.drag.index, piece);
      const k = easeOut(Math.min(1, (now - this.drag.liftAt) / FEEL.liftMs));
      const size = from.size + (this.cell - from.size) * k, bounds = getPieceBounds(piece);
      this.lifted(piece, from.x + (target.x - from.x) * k, from.y + (target.y - from.y) * k, bounds.width * size, bounds.height * size);
    }
    this.drawReturn(now);
    this.drawParticles(now);
    if (this.winFx && !drawWinFx(c, this.winFx, now, { x: -this.offsetX / this.scale, y: 0, w: this.width / this.scale, h: this.logicalH }, (x, y, r, color) => this.spark(x, y, r, color))) this.winFx = null;
    this.drawGain(now);
    this.drawPop(now);
    this.drawFloats(now);
    if (this.options.frameMeter && this.meterText) this.text(`帧追踪 ${this.meterText}`, 195, this.logicalH - Math.max(7, this.safeBottom / 2), 10, C.muted, 'center', 800);
    if (now - this.toast.at < 2300 && this.state.status === 'playing' && !this.overlay) {
      c.save(); c.globalAlpha = Math.min(1, (2300 - (now - this.toast.at)) / 220);
      const tw = Math.min(350, this.toast.text.length * 13 + 40); const ty = this.board.y + this.board.h - 44;
      const drawn = this.pageArt.nine(c, 'toast', (390 - tw) / 2, ty - 2, tw, 38);
      if (!drawn) this.panel({ x: (390 - tw) / 2, y: ty, w: tw, h: 34 }, '#fff1e2', 17, '#d9b59b');
      this.text(this.toast.text, 195, drawn ? this.pageArt.faceMiddle('toast', ty - 2, tw, 38) : ty + 17, 13, C.ink, 'center', 800, tw - 28); c.restore();
    }
  }
  private starScores(): [number, number, number] {
    return this.levelDefinition?.starScores ?? [300, 800, 1500];
  }
  private scoreProgress(): number {
    const bands = this.starScores();
    let previous = 0;
    for (let i = 0; i < 3; i++) {
      if (this.state.score < bands[i]) return (i + (this.state.score - previous) / Math.max(1, bands[i] - previous)) / 3;
      previous = bands[i];
    }
    return 1;
  }
  /** Goal plate under the level plate (B_game): one cell per goal, icon and count side by side. */
  private goalLayout() {
    const n = Math.max(1, getLevelGoals(this.state).length), compact = this.headerScale < 1;
    const w = n === 1 ? 200 : n === 2 ? 292 : 362, h = compact ? 52 : 58;
    const plate = { x: 195 - w / 2, y: this.safeTop + 46, w, h }, cell = (w - 36) / n;
    // Goals sit on the middle of the plate's face (above its lower lip).
    const cy = this.pageArt.has('plate_goal') ? this.pageArt.faceMiddle('plate_goal', plate.y, w, h) : plate.y + h / 2;
    return { plate, cells: Array.from({ length: n }, (_, i) => ({ x: plate.x + 18 + cell * i, w: cell, cy })) };
  }
  private drawHeader(now: number) {
    const c = this.ctx, top = this.safeTop, settings = this.settingsButton();
    if (!this.pageArt.fit(c, 'btn_pause', settings.x + settings.w / 2, settings.y + settings.h / 2, 42, 42).w || !this.pageArt.has('btn_pause')) {
      this.skin(settings, 'ui_icon_button'); this.icon('icon_settings', settings.x + settings.w / 2, settings.y + settings.h / 2, 32);
    }
    if (SHOW_SCORE && !this.levelDefinition && !this.state.tutorial) { this.drawEndlessHeader(top); return; }
    const title = this.state.tutorial ? tx('初次体验') : this.levelDefinition ? tx('第 {0} 关', this.levelDefinition.number) : tx('无限挑战');
    c.font = `800 24px ${FONT}`;
    const titleW = Math.min(230, Math.max(150, (typeof c.measureText === 'function' ? c.measureText(title).width : title.length * 20) + 60));
    const titleDrawn = this.pageArt.nine(c, 'plate_level', 195 - titleW / 2, top - 4, titleW, 44);
    this.text(title, 195, titleDrawn ? this.pageArt.faceMiddle('plate_level', top - 4, titleW, 44) : top + 18, 24, C.ink, 'center', 800, titleW - 34);
    const { plate, cells } = this.goalLayout();
    // A goal that just moved glows warm for a moment.
    const pulse = Math.max(0, 1 - (now - this.goalPulseAt) / 700);
    if (pulse > 0 && this.pageArt.has('plate_goal')) { c.save(); c.globalAlpha = pulse; this.glowPlate('plate_goal', plate, '#ffd56a', 14); c.restore(); }
    if (!this.pageArt.nine(c, 'plate_goal', plate.x, plate.y, plate.w, plate.h)) this.skin(plate, 'ui_task_strip');
    if (this.state.tutorial) { this.text(tx('填满整行或整列即可消除'), 195, cells[0].cy, 15, C.ink, 'center', 800, plate.w - 30); return; }
    const goals = getLevelGoals(this.state), countSize = this.headerScale < 1 ? 22 : 25;
    goals.forEach((goal, i) => {
      const cell = cells[i], done = goal.current >= goal.target;
      if (i) this.line(cell.x, plate.y + 11, cell.x, plate.y + plate.h - 11, '#d9b59b', 2);
      // Combo goals also show the live streak and whether the one free miss is still available.
      const comboLabel = goal.kind === 'combo' && this.state.combo > 0
        ? `${tx('当前×{0}', this.state.combo)} · ${this.state.level?.comboMisses ? tx('下一步要消') : tx('可空1步')}` : '';
      const cy = comboLabel ? cell.cy - 7 : cell.cy;
      const progress = goal.current + '/' + goal.target, iconWidth = 34, gap = 6;
      c.font = `800 ${countSize}px ${FONT}`;
      const progressWidth = done ? 26 : typeof c.measureText === 'function' ? c.measureText(progress).width : progress.length * countSize * .58;
      const left = cell.x + (cell.w - iconWidth - gap - progressWidth) / 2;
      this.goalIcon(goal.kind, left + iconWidth / 2, cy, goal.color);
      if (done) this.check(left + iconWidth + gap + progressWidth / 2, cy, C.good);
      else this.text(progress, left + iconWidth + gap, cy, countSize, C.ink, 'left', 800);
      if (comboLabel) {
        const shield = !this.state.level?.comboMisses && this.pageArt.has('icon_combo_shield');
        this.text(comboLabel, cell.x + cell.w / 2 + (shield ? 8 : 0), cell.cy + 17, 11, this.state.level?.comboMisses ? C.warn : C.muted, 'center', 800, cell.w - (shield ? 18 : 4));
        if (shield) {
          const labelWidth = Math.min(cell.w - 22, typeof c.measureText === 'function' ? c.measureText(comboLabel).width : comboLabel.length * 11);
          this.pageArt.fit(c, 'icon_combo_shield', cell.x + cell.w / 2 + 8 - labelWidth / 2 - 10, cell.cy + 17, 14, 15);
        }
      }
    });
  }
  /** Endless (P04): the score in a big plate centred like a level's title, the best score with a crown under it. */
  private drawEndlessHeader(top: number) {
    const c = this.ctx, shown = Math.round(this.displayScore), rolling = shown !== this.state.score;
    const score = { x: 122, y: top - 5, w: 146, h: 46 }, best = { x: 113, y: top + 50, w: 164, h: 40 };
    if (this.newBestShown && this.pageArt.has('plate_score_big')) this.glowPlate('plate_score_big', score, '#ffd56a', 10);
    else this.pageArt.nine(c, 'plate_score_big', score.x, score.y, score.w, score.h);
    const face = (name: PageSprite, r: Rect) => this.pageArt.has(name) ? this.pageArt.faceMiddle(name, r.y, r.w, r.h) : r.y + r.h / 2;
    this.text(String(shown), score.x + score.w / 2, face('plate_score_big', score), rolling ? 32 : 30, C.ink, 'center', 800, score.w - 28);
    this.pageArt.nine(c, 'plate_level', best.x, best.y, best.w, best.h);
    const label = this.newBestShown ? tx('新纪录!') : tx('最高分 {0}', Math.max(this.bestScore, this.state.score));
    this.row(best.x + best.w / 2, face('plate_level', best), [{ icon: 'crown_small', w: 30, h: 24 }, { lines: [{ text: label, size: 16, color: this.newBestShown ? C.warn : C.ink }] }], best.w - 20, 6);
  }
  private coinIcon(x: number, y: number, r: number) {
    this.icon('icon_coin', x, y, r * 2.5);
  }
  private check(x: number, y: number, _color: string) {
    this.icon('icon_check', x, y, 19);
  }
  private goalIcon(kind: LevelGoalKind, x: number, y: number, color = 0) {
    const art = this.pageArt, c = this.ctx;
    if (kind === 'color') { this.tile(x - 15, y - 15, 30, color); return; }
    if (kind === 'timers' && art.fit(c, 'tile_timer', x, y, 32, 34).w) return;
    const sprite: PageSprite = kind === 'gems' ? 'goal_star' : kind === 'lines' ? 'goal_lines' : kind === 'crates' ? 'goal_crate' : kind === 'bombs' ? 'goal_bomb' : kind === 'combo' ? 'goal_combo' : 'goal_star';
    if (art.has(sprite)) { art.fit(c, sprite, x, y, 34, 34); return; }
    if (kind === 'crates') this.special(x - 12, y - 12, 24, CRATE - 1);
    else if (kind === 'combo') this.text(tx('连'), x, y + 1, 19, C.warn, 'center', 900);
    else this.icon(kind === 'bombs' ? 'icon_bomb' : kind === 'lines' ? 'goal_lines' : 'goal_star_outline', x, y, 26);
  }
  /**
   * The soft gold light behind three stars (user 2026-11-28: light, not a fan of lines; clear of the level label above):
   * an oval radial glow across the three stars, faded in by k and breathing a little. Its top stays below the label.
   */
  private starGlow(cy: number, k: number) {
    const c = this.ctx;
    if (k <= 0 || typeof c.createRadialGradient !== 'function') return;
    const r = STAR_GLOW.rx * (1 + Math.sin(Date.now() / 520) * .03);
    c.save();
    c.globalAlpha = k;
    c.translate(195, cy); c.scale(1, STAR_GLOW.ry / STAR_GLOW.rx);
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, r);
    glow.addColorStop(0, 'rgba(255, 214, 84, 1)'); glow.addColorStop(.4, 'rgba(255, 200, 70, .7)'); glow.addColorStop(.75, 'rgba(255, 190, 70, .25)'); glow.addColorStop(1, 'rgba(255, 186, 70, 0)');
    c.fillStyle = glow; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
    c.restore();
  }
  /** Board shake after clears, plus the small downward nudge of a landing (logical units). */
  private boardShift(now: number) {
    const impact = now - this.shake.at;
    let x = 0, y = 0;
    if (impact < FEEL.shakeMs) {
      const power = this.shake.power * (1 - impact / FEEL.shakeMs) ** 2;
      x = Math.sin(impact * .11) * power; y = Math.cos(impact * .15) * power * .6;
    }
    // Landing: the whole board gives a tiny downward nudge, like a block knocked into a tray.
    const landed = this.placeFx ? now - this.placeFx.at : 1000;
    if (landed < FEEL.nudgeMs) y += Math.sin(landed / FEEL.nudgeMs * Math.PI) * 2.2;
    return { x, y };
  }
  /**
   * The cream clay tray (B_game); the lip is deeper at the bottom. board_frame.png draws its corners at half size: the
   * inner lip 17.5 page units in, rounded with radius 17, so wells 21 in clear the lip and the four corners.
   */
  private trayBox() { const b = this.board, rim = 21; return { x: b.x - rim, y: b.y - rim, w: b.w + rim * 2, h: b.h + rim * 2 + 4 }; }
  private paintTray() {
    const b = this.board, c = this.ctx, r = this.trayBox(), well = this.pageArt.has('cell_empty');
    if (!this.pageArt.nine(c, 'board_frame', r.x, r.y, r.w, r.h)) {
      this.skin({ x: b.x - 9, y: b.y - 9, w: b.w + 18, h: b.h + 18 }, 'ui_icon_button');
      this.panel({ x: b.x - 1, y: b.y - 1, w: b.w + 2, h: b.h + 2 }, '#071b45', 6);
    }
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      if (well) this.pageArt.draw(c, 'cell_empty', b.x + x * this.cell, b.y + y * this.cell, this.cell, this.cell);
      else this.assets.draw(c, 'ui_empty_cell', b.x + x * this.cell, b.y + y * this.cell, this.cell, this.cell);
    }
  }
  private drawBoard(now: number) {
    const b = this.board, c = this.ctx, shift = this.boardShift(now);
    c.save();
    // The tray and its 64 wells never change during play: part of the still scene at rest, a still layer while moving.
    if (!this.trayInScene) {
      const still = this.stillBoard.enabled && this.pageArt.has('cell_empty') && this.pageArt.has('board_frame')
        && this.stillBoard.draw(c, `board|${b.x}|${b.y}|${b.w}`, c.getTransform(), this.trayBox(), ctx => this.paintOn(ctx, () => this.paintTray()), shift.x, shift.y);
      c.translate(shift.x, shift.y);
      if (!still) this.paintTray();
    }
    const placing = this.placeFx && now - this.placeFx.at < FEEL.landMs ? this.placeFx : null;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const value = this.state.board[y][x];
      if (value > TILE_IDS.length) this.special(b.x + x * this.cell, b.y + y * this.cell, this.cell, value - 1);
      else if (value && !placing?.cells.some(p => p.x === x && p.y === y)) this.tile(b.x + x * this.cell, b.y + y * this.cell, this.cell, value - 1);
    }
    if (placing) {
      // Squash-and-settle: quick overshoot, then ease back to rest.
      const t = (now - placing.at) / FEEL.landMs, scale = 1 + Math.sin(Math.min(1, t * 1.6) * Math.PI) * .13 * (1 - t * .5);
      for (const p of placing.cells) if (this.state.board[p.y][p.x]) {
        const size = this.cell * scale, offset = (this.cell - size) / 2;
        this.tile(b.x + p.x * this.cell + offset, b.y + p.y * this.cell + offset, size, p.tone);
        if (t < .5) {
          c.save(); c.globalAlpha = (.5 - t) * .6;
          this.panel({ x: b.x + p.x * this.cell + 2, y: b.y + p.y * this.cell + 2, w: this.cell - 4, h: this.cell - 4 }, '#ffffff', 4); c.restore();
        }
      }
    } else this.placeFx = null;
    if (this.state.tutorial) {
      c.save(); c.globalAlpha = this.guideVisible() ? .8 + Math.sin((now - this.guideAt!) / 340) * .2 : .8;
      this.preview(TUTORIAL_MOVE, true); c.restore();
    }
    if (this.ghost) this.preview(this.ghost, false);
    if (this.hint && !this.drag && !this.rotationMode) this.preview(this.hint, true);
    if (this.state.level) this.drawObjectives();
    if (this.clearFx && now - this.clearFx.at < 1400) this.drawClear(now, this.clearFx);
    else {
      this.clearFx = null;
      if (now - this.flashAt < 300) {
        c.save(); c.globalAlpha = (1 - (now - this.flashAt) / 300) * .5;
        for (const p of this.flash) this.panel({ x: b.x + p.x * this.cell + 1, y: b.y + p.y * this.cell + 1, w: this.cell - 2, h: this.cell - 2 }, '#c4f4ff', 4);
        c.restore();
      }
    }
    if (this.destructionFx) this.drawDestruction(now);
    if (this.blastFx) this.drawBlasts(now);
    c.restore();
  }
  /** Lab bombs: a hot 3×3 flash, a shock ring and sparks per blast, chained one after another. */
  private drawBlasts(now: number) {
    const fx = this.blastFx!, c = this.ctx, size = this.cell;
    if (now - fx.at > 700 + fx.centers.length * BLAST_STAGGER) { this.blastFx = null; return; }
    fx.centers.forEach((p, i) => {
      const t = (now - fx.at - i * BLAST_STAGGER) / 600;
      if (t < 0 || t >= 1) return;
      const cx = this.board.x + (p.x + .5) * size, cy = this.board.y + (p.y + .5) * size;
      c.save();
      c.globalAlpha = Math.max(0, 1 - t * 1.6);
      if (this.pageArt.has('fx_blast')) {
        // Additive, so the fading fireball brightens the board instead of turning muddy over the dark cells.
        const d = size * 3.1 * (.55 + .5 * Math.min(1, t * 3));
        c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = t < .3 ? 1 : Math.max(0, 1 - (t - .3) / .5);
        this.pageArt.draw(c, 'fx_blast', cx - d / 2, cy - d / 2, d, d); c.restore();
      }
      else this.panel({ x: cx - size * 1.5, y: cy - size * 1.5, w: size * 3, h: size * 3 }, '#ffb347aa', size * .3);
      c.globalAlpha = 1 - t;
      c.beginPath(); c.arc(cx, cy, size * (.4 + 1.9 * Math.min(1, t * 1.8)), 0, Math.PI * 2);
      this.softStroke('#ff9a3c', 24, '#fff3c4', 5 * (1 - t) + 1);
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4 + i, d = size * (.6 + 2.2 * t);
        this.spark(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2 + (1 - t) * 5, k % 2 ? '#ffe6a6' : '#ffffff', '#ff9a3c', 24);
      }
      c.restore();
    });
  }
  private drawDestruction(now: number) {
    const fx = this.destructionFx!, age = now - fx.at, c = this.ctx;
    const minX = Math.min(...fx.area.map(p => p.x)), minY = Math.min(...fx.area.map(p => p.y));
    const maxX = Math.max(...fx.area.map(p => p.x)) + 1, maxY = Math.max(...fx.area.map(p => p.y)) + 1;
    const x = this.board.x + minX * this.cell, y = this.board.y + minY * this.cell;
    const w = (maxX - minX) * this.cell, h = (maxY - minY) * this.cell;
    if (fx.kind === 'bomb' && age < 460) {
      const t = Math.max(0, age / 460), dock = this.dock[3];
      const start = { x: dock.x + dock.w / 2, y: dock.y + 30 }, end = { x: x + w / 2, y: y + h / 2 };
      const bx = start.x + (end.x - start.x) * t;
      const by = start.y + (end.y - start.y) * t - 4 * Math.max(120, this.board.h * .42) * t * (1 - t);
      c.save();
      c.globalAlpha = .35; c.strokeStyle = '#ffdc87'; c.lineWidth = 1.5;
      this.rounded(x + 2, y + 2, w - 4, h - 4, 7); c.stroke();
      c.globalAlpha = 1; c.translate(bx, by); c.rotate(-.35 + t * 1.1);
      const d = 46 * (1 - t * .12), glowing = (size: number) => {
        const g = this.ctx; g.shadowColor = '#ffcb64'; g.shadowBlur = 12;
        if (!this.pageArt.has('tool_bomb')) this.icon('icon_bomb', 0, 0, size); else this.pageArt.fit(g, 'tool_bomb', 0, 0, size, size);
      };
      if (this.sprites.enabled) this.baked(`flyingBomb|${this.pageArt.has('tool_bomb')}`, -23, -23, 46, 46, this.px(12) + 1, () => { this.ctx.translate(23, 23); glowing(46); }, d, d);
      else glowing(d);
      c.restore();
      return;
    }
    const t = fx.kind === 'bomb' ? (age - 460) / 660 : age / 1100;
    if (t >= 1) { this.destructionFx = null; return; }
    c.save(); c.beginPath(); c.rect(this.board.x, this.board.y, this.board.w, this.board.h); c.clip();
    if (fx.kind === 'bomb') {
      c.globalAlpha = Math.max(0, 1 - t);
      this.panel({ x, y, w, h }, '#ffb65a55', 4);
      const radius = Math.max(2, w * .64 * Math.min(1, t * 2));
      c.beginPath(); c.arc(x + w / 2, y + h / 2, radius, 0, Math.PI * 2);
      this.softStroke('#ffad54', 24, '#fff0b4', 4 * (1 - t) + 1);
      for (let i = 0; i < 10; i++) {
        const angle = i * Math.PI / 5;
        this.spark(x + w / 2 + Math.cos(angle) * radius, y + h / 2 + Math.sin(angle) * radius, 2 + (1 - t) * 4, '#ffe6a6', '#ffad54', 24);
      }
    } else {
      const modelW = this.cell * 3, modelH = modelW * .9;
      const progress = Math.min(1, t * 1.5), sweep = x - modelW / 2 + progress * (w + modelW);
      c.globalAlpha = Math.min(1, (1 - t) * 5);
      this.panel({ x: x, y: y + 2, w: Math.max(0, sweep - x), h: h - 4 }, '#ffe29a22', 3);
      this.icon('icon_bulldozer', sweep, y + h / 2, modelW, modelH);
      c.beginPath(); c.moveTo(sweep + modelW * .41, y + 6); c.lineTo(sweep + modelW * .41, y + h - 6);
      this.softStroke('#ffe08e', 10, '#fff0b488', 3);
    }
    c.restore();
  }
  private goalName(kind: LevelGoalKind, color?: number) {
    return kind === 'lines' ? tx('消除行列') : kind === 'gems' ? tx('收集星星') : kind === 'color' ? tx('{0}方块', tx(COLOR_NAMES[color ?? 0]))
      : kind === 'crates' ? tx('打碎木箱') : kind === 'bombs' ? tx('引爆炸弹') : kind === 'combo' ? tx('打出连消') : kind === 'timers' ? tx('拆除定时炸弹') : tx('清除薄冰');
  }
  /** Spoken level summary: number and goals. */
  private levelSummary(level = this.levelDefinition!) {
    return tx('第 {0} 关：{1}', level.number, level.goals.map(goal => `${this.goalName(goal.kind, goal.color)} ${goal.target}`).join(tx('，')));
  }
  private inventoryName(kind: InventoryKind) { return tx(TOOL_NAMES[kind]); }
  private collectibleStar(x: number, y: number, size: number, tone?: number) {
    if (tone === undefined) { if (!this.pageArt.fit(this.ctx, 'goal_star', x, y, size * .78, size * .78).w) this.icon('goal_star_outline', x, y, size * .78); return; }
    const id = STAR_TILE_IDS[((tone % STAR_TILE_IDS.length) + STAR_TILE_IDS.length) % STAR_TILE_IDS.length];
    if (!this.pageArt.draw(this.ctx, id, x - size / 2, y - size / 2, size, size)) this.assets.draw(this.ctx, id, x - size / 2, y - size / 2, size, size);
  }
  private drawObjectives() {
    const c = this.ctx, size = this.cell, b = this.board;
    for (const p of this.state.level!.ice) {
      const x = b.x + p.x * size + 2, y = b.y + p.y * size + 2, side = size - 4;
      this.panel({ x, y, w: side, h: side }, '#8ee7ff55', 3, '#c6f7ff');
      this.line(x + side * .15, y + side * .12, x + side * .54, y + side * .46, '#f2fdff', Math.max(1, size * .035));
      this.line(x + side * .54, y + side * .46, x + side * .42, y + side * .84, '#effcff', Math.max(1, size * .035));
      this.line(x + side * .54, y + side * .46, x + side * .85, y + side * .39, '#f2fdff', Math.max(1, size * .035));
      c.save(); c.globalAlpha = .7; this.star(x + side * .8, y + side * .18, size * .055, '#ffffff'); c.restore();
    }
    for (const p of this.state.level!.bombs ?? []) this.bombMark(b.x + (p.x + .5) * size, b.y + (p.y + .5) * size, size);
    const start = Math.max(2, Math.round(this.levelDefinition?.timerStart ?? TIMER_START));
    for (const p of this.state.level!.timers ?? []) this.timerMark(b.x + p.x * size, b.y + p.y * size, size, p.left, Math.max(start, p.left), Date.now());
    for (const p of this.state.level!.gems) this.collectibleStar(b.x + (p.x + .5) * size, b.y + (p.y + .5) * size, size, Math.max(0, this.state.board[p.y][p.x] - 1));
  }
  private drawTray(now: number) {
    const c = this.ctx;
    if ((this.slots.length === 4) !== (this.state.mode === 'level' && !this.state.tutorial)) this.layoutSlots();
    const labelY = this.board.y + this.board.h + 14;
    const hasBlocked = this.state.pieces.some((_, i) => this.blocked(i));
    if (this.swapLessonDue(hasBlocked)) {
      this.overlay = 'swapLesson'; this.swapLessonAt = now; this.pointerCancel();
      this.announce(`${tx('放不下了？点「{0}」', tx(TOOL_NAMES.refresh))} ${tx('剩下的块变成单格，这次免费')}`);
    }
    const label = this.state.tutorial ? tx('选出能填满空位的一块') : this.rotationMode ? tx('点选试转 · 拖入放置') : hasBlocked ? tx('灰块暂不可放') : '';
    if (label) this.text(label, 195, labelY, 11, this.state.tutorial || this.rotationMode ? C.good : C.muted, 'center', 800);
    this.slots.forEach((originalSlot, i) => {
      const elapsed = now - this.rejected.at;
      const offset = this.rejected.index === i && elapsed < 280 ? Math.sin(elapsed / 23) * 3 * (1 - elapsed / 280) : 0;
      const slot = { ...originalSlot, x: originalSlot.x + offset };
      const piece = this.state.pieces[i];
      // Levels show each candidate in a pressed clay tray (P03); endless keeps them floating (B_game).
      if (this.slots.length === 4 && (i < 3 || piece)) this.pageArt.nine(c, 'slot_tray', slot.x, slot.y - 4, slot.w, slot.h + 8);
      if (i === 3) { this.drawExtraSlot(slot, !piece); if (!piece) this.drawSlotHint(slot, hasBlocked, now); }
      if (this.state.tutorial && !piece) return;
      const blocked = this.blocked(i);
      if (!piece) return;
      const bounds = getPieceBounds(piece), rest = this.trayPlacement(i, piece), size = rest.size;
      const returning = this.returnFx?.index === i && now - this.returnFx.at < 230;
      const pieceX = rest.x + offset, pieceY = rest.y;
      this.piece(piece, pieceX, pieceY, size, this.drag?.index === i && this.drag.moved || returning ? .2 : blocked ? .65 : 1, blocked);
      if (this.hint?.index === i && !this.drag) {
        c.save(); c.strokeStyle = TONES[piece.color ?? 0].dark; c.lineWidth = 2.5;
        this.rounded(pieceX - 5, pieceY - 5, bounds.width * size + 10, bounds.height * size + 10, 6); c.stroke(); c.restore();
        this.text(tx('提示方块'), slot.x + slot.w / 2, pieceY - 13, 11, TONES[piece.color ?? 0].dark, 'center', 800);
      }
      if (this.rotationMode && !(this.drag?.index === i && this.drag.moved)) {
        c.save(); c.globalAlpha = .5;
        this.drawRotateGlyph(slot.x + slot.w / 2, slot.y + slot.h / 2, 30, now, { color: '#5a332255', blur: 5 }); c.restore();
      }
    });
  }
  /** The 4th slot (P03): while locked, the clay tray with a burnt-orange video card and "+1格"; once open, a plain tray. */
  /** Baseline 62: the extra slot is the ad offer at the moment the player wants it, so when a candidate stops fitting
   * a hand from below taps the locked slot (once a run, SLOT_HINT_MS, then it fades). */
  private drawSlotHint(slot: Rect, stuck: boolean, now: number) {
    if (this.overlay === 'swapLesson' || !this.extraLocked() || this.noAds || !this.adsOn || this.state.status !== 'playing' || this.state.tutorial || this.overlay || this.rewardBusy) { if (this.slotHintFrom && now - this.slotHintFrom >= SLOT_HINT_MS + 400) this.slotHintGeo = null; return; }
    if (!this.slotHintFrom && stuck) this.slotHintFrom = now;
    const age = this.slotHintFrom ? now - this.slotHintFrom : Infinity;
    if (age >= SLOT_HINT_MS + 400) { this.slotHintGeo = null; return; }
    const c = this.ctx, alpha = Math.min(1, age / 250, (SLOT_HINT_MS + 400 - age) / 400);
    const phase = (age % 1100) / 1100, push = Math.sin(Math.min(1, phase / .6) * Math.PI) * 7;
    // The hand waits in the gap under the tray, finger up, and taps 7 px into the slot's bottom edge: the video card
    // and the "+1" label above stay uncovered.
    const tip = { x: slot.x + slot.w / 2, y: slot.y + slot.h + 6 - push };
    this.slotHintGeo = { tip, slot: { x: slot.x, y: slot.y, w: slot.w, h: slot.h } };
    c.save(); c.globalAlpha = alpha;
    this.icon('tutorial_hand', tip.x - HAND_TIP.x, tip.y - HAND_TIP.y, 34, 44);
    c.restore();
  }
  private drawExtraSlot(slot: Rect, locked: boolean) {
    const c = this.ctx, r = { x: slot.x, y: slot.y - 4, w: slot.w, h: slot.h + 8 };
    if (!locked) return;
    c.save();
    if (this.pendingButton === 65) { const cx = r.x + r.w / 2, cy = r.y + r.h / 2; c.translate(cx, cy); c.scale(.95, .95); c.translate(-cx, -cy); }
    if (!this.pageArt.draw(c, 'slot_extra', r.x, r.y, r.w, r.h)) this.panel(r, '#f3d9c4', 14, '#e2a777');
    // The art's video card sits in the upper half; the words go underneath. Without ads (bought no-ads) the card stays as a picture.
    const label = this.rewardBusy ? tx('加载中…') : tx('+1格');
    this.text(label, r.x + r.w / 2, r.y + r.h * .74, r.w < 96 ? 15 : 17, C.ink, 'center', 800, r.w - 14);
    c.restore();
  }
  private drawReturn(now: number) {
    const effect = this.returnFx;
    if (!effect) return;
    const elapsed = now - effect.at;
    if (elapsed >= 230 || !this.slots[effect.index]) { this.returnFx = null; return; }
    const { x, y, size: targetSize } = this.trayPlacement(effect.index, effect.piece);
    const t = 1 - Math.pow(1 - elapsed / 230, 3);
    this.piece(effect.piece, effect.x + (x - effect.x) * t, effect.y + (y - effect.y) * t, this.cell + (targetSize - this.cell) * t, .94);
  }
  private drawClear(now: number, effect: ClearFx) {
    const c = this.ctx, b = this.board, elapsed = now - effect.at;
    const multiple = effect.rows.length + effect.columns.length > 1 || effect.combo > 1;
    const duration = Math.max(multiple ? 940 : 780, ...effect.cells.map(p => this.clearDelay(effect, p) + FEEL.clearFlash + FEEL.clearShrink));
    if (elapsed >= duration) return;
    const tone = TONES[effect.tone % TONES.length], fade = Math.max(0, 1 - elapsed / duration);
    c.save();
    // Cells pop outward from where the piece landed: brighten, then shrink and spin away.
    for (const p of effect.cells) {
      if (this.state.board[p.y][p.x]) continue;
      const local = elapsed - this.clearDelay(effect, p);
      const x = b.x + p.x * this.cell, y = b.y + p.y * this.cell;
      if (local < 0) { this.tile(x, y, this.cell, p.tone); continue; }
      if (local < FEEL.clearFlash) {
        const k = local / FEEL.clearFlash, size = this.cell * (1 + .12 * k), offset = (this.cell - size) / 2;
        this.tile(x + offset, y + offset, size, p.tone);
        c.save(); c.globalAlpha = .55 * k; this.panel({ x: x + offset + 2, y: y + offset + 2, w: size - 4, h: size - 4 }, '#fff3d2', size * .14); c.restore();
        continue;
      }
      const k = (local - FEEL.clearFlash) / FEEL.clearShrink;
      if (k >= 1) continue;
      const size = this.cell * 1.12 * (1 - k * k);
      c.save(); c.globalAlpha = 1 - k * .5;
      c.translate(x + this.cell / 2, y + this.cell / 2); c.rotate(k * .7 * ((p.x + p.y) % 2 ? 1 : -1));
      this.tile(-size / 2, -size / 2, size, p.tone); c.restore();
    }
    // A plain rectangle clips cheaply (the wells' 4-unit corners sit under the tray's rim anyway).
    c.beginPath(); c.rect(b.x, b.y, b.w, b.h); c.clip();
    // A warm light band sweeps each cleared row or column (fx_line_clear, B P04); code light is the fallback.
    const flash = Math.max(0, 1 - elapsed / 120), travel = Math.min(1, Math.max(0, (elapsed - 35) / 430));
    c.globalAlpha = flash * .55;
    for (const row of effect.rows) this.panel({ x: b.x, y: b.y + row * this.cell, w: b.w, h: this.cell }, '#fff6d8', 3);
    for (const column of effect.columns) this.panel({ x: b.x + column * this.cell, y: b.y, w: this.cell, h: b.h }, '#fff6d8', 3);
    c.globalAlpha = fade * (multiple ? 1 : .9);
    const band = this.cell * (multiple ? 1.6 : 1.3), sweep = .55 + travel * .45;
    for (const row of effect.rows) {
      const y = b.y + (row + .5) * this.cell;
      if (!this.pageArt.draw(c, 'fx_line_clear', b.x + b.w * (1 - sweep) / 2, y - band / 2, b.w * sweep, band)) this.panel({ x: b.x, y: y - 4, w: b.w, h: 8 }, '#ffe7a3', 4);
    }
    for (const column of effect.columns) {
      const x = b.x + (column + .5) * this.cell;
      c.save(); c.translate(x, b.y + b.h / 2); c.rotate(Math.PI / 2);
      if (!this.pageArt.draw(c, 'fx_line_clear', -b.h * sweep / 2, -band / 2, b.h * sweep, band)) this.panel({ x: -b.h / 2, y: -4, w: b.h, h: 8 }, '#ffe7a3', 4);
      c.restore();
    }
    c.restore();
    if (multiple) {
      // Several lines or a combo: the clay tray glows in the cleared colour for a moment.
      c.save(); c.globalAlpha = Math.sin(Math.min(1, elapsed / duration) * Math.PI) * .7;
      this.rounded(b.x - 4, b.y - 4, b.w + 8, b.h + 8, 10);
      this.softStroke(tone.base, 20, tone.light, 3);
      c.restore();
    }
  }
  private drawGain(now: number) {
    const fx = this.gainFx;
    if (!fx) return;
    const t = (now - fx.at) / 780;
    if (t >= 1) { this.gainFx = null; return; }
    const c = this.ctx, tone = TONES[fx.tone % TONES.length];
    const goal = this.goalLayout().cells[fx.goalIndex ?? 0];
    const endX = this.levelDefinition && goal ? goal.x + goal.w / 2 - 20 : 135, endY = this.levelDefinition && goal ? goal.cy : this.safeTop + 18;
    c.save();
    const glow = this.px(12) + 1;
    for (let tail = 0; tail < 6; tail++) {
      const at = Math.max(0, t - tail * .035), eased = at * at * (3 - 2 * at);
      const x = fx.x + (endX - fx.x) * eased + Math.sin(eased * Math.PI) * 32;
      const y = fx.y + (endY - fx.y) * eased;
      c.globalAlpha = (1 - tail / 7) * Math.sin(Math.min(1, t * 2) * Math.PI / 2) * Math.min(1, (1 - t) * 5);
      // Each glowing dot is a baked image (shadowBlur per dot per frame cost phones a pass each).
      if (fx.star && !tail) this.baked(`gainStar|${fx.tone}`, x - 11, y - 11, 22, 22, glow, () => {
        const g = this.ctx; g.shadowColor = tone.base; g.shadowBlur = 12; if (!this.pageArt.fit(g, 'goal_star', 11, 11, 22, 22).w) this.icon('goal_star_outline', 11, 11, 19);
      });
      else {
        const r = Math.max(1, 3.4 - tail * .45), fill = tail ? tone.light : '#ffffff';
        this.baked(`gainDot|${fx.tone}|${fill}`, x - r, y - r, r * 2, r * 2, glow, () => {
          const g = this.ctx; g.shadowColor = tone.base; g.shadowBlur = 12; g.fillStyle = fill; g.beginPath(); g.arc(r, r, r, 0, Math.PI * 2); g.fill();
        });
      }
    }
    c.restore();
  }
  private drawPop(now: number) {
    const t = (now - this.pop.at) / 1000;
    if (!this.pop.text || t < 0 || t >= 1) return;
    const c = this.ctx, scoring = this.pop.text.startsWith('+');
    const enter = Math.min(1, t / .18), scale = enter < 1 ? .65 + Math.sin(enter * Math.PI * .7) * .55 : 1;
    c.save(); c.globalAlpha = Math.min(1, (1 - t) * 3.5);
    c.translate(195, this.board.y + this.board.h * .45 - t * 24); c.scale(scale, scale); c.rotate(-.035);
    const word = wordSprite(this.pop.text);
    if (word && this.praiseArt.drawRun(c, [word], 0, 0, word === 'praise_tutorial' ? 50 : 58)) {
      let below = 40;
      if (this.pop.combo) { this.praiseArt.drawRun(c, ['combo_label', 'glyph_x', ...digitSprites(this.pop.combo)], 0, below, 30, 2); below += 34; }
      if (this.pop.detail) this.shadowText(this.pop.detail, 0, below, Math.min(20, 330 / this.pop.detail.length), 800, C.ink, { color: '#fff3e2', blur: 6 });
      c.restore();
      return;
    }
    const label = tx(this.pop.text);
    let size = scoring ? 22 : label.length > 7 ? 25 : 32;
    c.font = `850 ${size}px ${FONT}`;
    const wide = typeof c.measureText === 'function' ? c.measureText(label).width : 0;
    if (wide > 300) { size = Math.max(16, Math.floor(size * 300 / wide)); c.font = `850 ${size}px ${FONT}`; }
    // Languages without word art: thick clay-coloured words with a soft warm shadow (no outline, user rule), baked once.
    this.shadowText(label, 0, 0, size, 850, (g, top, bottom) => {
      const fill = g.createLinearGradient(0, top, 0, bottom);
      fill.addColorStop(0, scoring ? '#ffd45c' : '#f07b3a'); fill.addColorStop(1, scoring ? '#e59a17' : '#c2452c');
      return fill;
    }, { color: '#5a332288', blur: 8, offsetY: 3 }, 300);
    if (this.pop.detail) this.shadowText(this.pop.detail, 0, 33, Math.min(20, 330 / this.pop.detail.length), 800, C.ink, { color: '#5a332288', blur: 6, offsetY: 3 });
    if (!scoring) { this.star(-88, -22, 5, '#ffcf4a'); this.star(91, 12, 4, '#f39a4a'); }
    c.restore();
  }
  private drawTutorialGuide(now: number) {
    const c = this.ctx, source = this.slots[TUTORIAL_MOVE.index];
    const start = { x: source.x + source.w / 2, y: source.y + source.h / 2 };
    const end = { x: this.board.x + (TUTORIAL_MOVE.x + 1) * this.cell, y: this.board.y + (TUTORIAL_MOVE.y + 1) * this.cell };
    c.save(); c.strokeStyle = '#f9df83aa'; c.lineWidth = 1.5; c.setLineDash([3, 5]);
    c.beginPath(); c.moveTo(start.x, start.y - 20); c.lineTo(end.x, end.y + 10); c.stroke(); c.setLineDash([]);
    const elapsed = now - this.guideAt!;
    const phase = elapsed < GUIDE_ANIMATION_MS ? (elapsed % 2100) / 2100 : 0;
    const progress = Math.min(1, phase / .72), t = progress * progress * (3 - 2 * progress);
    c.globalAlpha = phase > .84 ? Math.max(.15, (1 - phase) / .16) : .95;
    this.icon('tutorial_hand', start.x + (end.x - start.x) * t + 9, start.y + (end.y - start.y) * t + 15, 36, 44);
    c.restore();
  }
  private drawPowers() {
    const c = this.ctx, now = Date.now();
    if (!this.dock.length) return;
    this.dock.forEach((r, index) => {
      const kind = DOCK_KINDS[index], active = kind === 'rotate' && this.rotationMode || kind === 'hint' && !!this.hint;
      const cx = r.x + r.w / 2, elapsed = now - this.acquiredAt;
      const pop = this.acquiredKind === kind && elapsed < 700 ? Math.sin(elapsed / 700 * Math.PI) : 0;
      c.save(); c.globalAlpha = this.state.tutorial ? .44 : 1;
      c.save(); c.translate(cx, r.y + 30); c.scale(1 + pop * .12, 1 + pop * .12);
      if (this.pageArt.has('slot_tool') && this.pageArt.has(`tool_${kind}` as PageSprite)) {
        if (active) this.baked('toolGlow', -31, -29, 62, 62, this.px(14) + 1, () => { const g = this.ctx; g.shadowColor = '#ffcf5a'; g.shadowBlur = 14; this.pageArt.fit(g, 'slot_tool', 31, 31, 62, 62); });
        else this.pageArt.fit(c, 'slot_tool', 0, 2, 62, 62);
        this.pageArt.fit(c, `tool_${kind}` as PageSprite, 0, 2, kind === 'bulldozer' ? 50 : 42, 42);
      } else { this.skin({ x: -28, y: -25, w: 56, h: 56 }, 'ui_icon_button'); this.toolIcon(kind, 0, 2, 1.65); }
      c.restore();
      this.text(tx(TOOL_NAMES[kind]), cx, r.y + r.h - 12, 14, C.ink, 'center', 800, r.w + 6);
      // Count badge; at zero a terracotta "+" says the tool can be fetched (ad or coins).
      const count = this.economy.inventory[kind], bx = r.x + r.w - 6, by = r.y + 4;
      if (count > 0) {
        if (!this.pageArt.fit(c, 'badge_count', bx, by, 24, 24).w || !this.pageArt.has('badge_count')) this.icon('ui_count_badge', bx, by, 24);
        this.text(count > 99 ? '99+' : String(count), bx, by + .5, count > 99 ? 9 : 13, C.cream, 'center', 800);
      } else if (!this.state.tutorial) this.pageArt.fit(c, 'badge_plus', bx, by, 22, 22);
      c.restore();
    });
  }
  private toolIcon(kind: InventoryKind, x: number, y: number, scale = 1) {
    this.icon('icon_' + kind, x, y, 27 * scale, 28 * scale);
  }
  private drawSheet(rect: Rect) {
    const c = this.ctx;
    c.fillStyle = '#5d312066'; c.fillRect(-this.offsetX / this.scale, 0, this.width / this.scale, this.logicalH);
    if (!this.pageArt.nine(c, 'panel_dialog', rect.x, rect.y, rect.w, rect.h)) this.panel(rect, '#fbe7d4', 26, '#d9b59b');
  }
  private drawSettings() {
    if (this.leaveConfirm) { this.drawLeaveConfirm(); return; }
    const c = this.ctx, b = this.sheetRect(SETTINGS_SHEET_H), [rows, resume, restart, home, close] = this.settingsButtons();
    this.drawSheet(b);
    this.plaque(tx('暂停'), 195, b.y + 4, 200);
    this.closeButton(close);
    ([['icon_sound', tx('音效'), this.sound.enabled], ['icon_vibrate', tx('震动'), this.feedbackEnabled]] as const).forEach(([icon, label, on], i) => {
      const cy = rows.y + rows.h / 4 + i * rows.h / 2;
      this.pageArt.fit(c, icon, rows.x + 30, cy, 40, 34);
      this.line(rows.x + 62, cy - 18, rows.x + 62, cy + 18, C.rule, 2);
      this.text(label, rows.x + 78, cy, 21, C.ink, 'left', 800, rows.w - 170);
      if (!this.pageArt.fit(c, on ? 'toggle_on' : 'toggle_off', rows.x + rows.w - 40, cy, 70, 36).w) this.icon(on ? 'ui_toggle_on' : 'ui_toggle_off', rows.x + rows.w - 40, cy, 50, 27);
    });
    const pressed = (r: Rect, i: number) => { c.save(); if (this.pendingButton === i) { const x = r.x + r.w / 2, y = r.y + r.h / 2; c.translate(x, y); c.scale(.95, .95); c.translate(-x, -y); } };
    pressed(resume, 1); this.pageButton(null, 'btn_terracotta', resume, tx('继续'), 22); c.restore();
    pressed(restart, 2); this.pageButton(null, 'btn_mint', restart, tx('重来'), 19); c.restore();
    pressed(home, 3); this.pageButton(null, 'btn_cream', home, tx('主页'), 19); c.restore();
    if (this.options.version) this.text(tx('版本 {0}', this.options.version), 195, b.y + b.h + 16, 12, C.cream, 'center', 800);
  }
  private drawLeaveConfirm() {
    const c = this.ctx, b = this.sheetRect(LEAVE_SHEET_H), [stay, leave, close] = this.settingsButtons();
    this.drawSheet(b);
    this.plaque(tx('返回主页？'), 195, b.y + 4, 210);
    this.closeButton(close);
    // Protected levels cost no stamina (baseline 61), so there is nothing to warn about.
    if (!isProtectedLevel(this.levelDefinition?.number)) this.text(tx('这一关已经扣了 1 点体力'), 195, b.y + 60, 15, C.warn, 'center', 800, b.w - 40);
    this.text(tx('进度会保留，回主页点「继续」就能接着玩'), 195, b.y + 86, 13, C.ink, 'center', 800, b.w - 40);
    const pressed = (r: Rect, i: number) => { c.save(); if (this.pendingButton === i) { const x = r.x + r.w / 2, y = r.y + r.h / 2; c.translate(x, y); c.scale(.95, .95); c.translate(-x, -y); } };
    pressed(stay, 0); this.pageButton(null, 'btn_terracotta', stay, tx('继续游戏'), 19); c.restore();
    pressed(leave, 1); this.pageButton(null, 'btn_mint', leave, tx('返回主页'), 19); c.restore();
  }
  /** P11: get one tool by video (burnt orange) or coins (cream). */
  private drawAcquire() {
    const kind = this.acquireKind; if (!kind) return;
    const c = this.ctx, b = this.sheetRect(374); this.drawSheet(b);
    this.plaque(tx('获取{0}', tx(TOOL_NAMES[kind])), 195, b.y + 4, 230);
    const [ad, coin, close] = this.acquireButtons(), enough = this.testConvenience || this.economy.coins >= TOOL_PRICES[kind];
    c.save(); c.globalAlpha = this.rewardBusy ? .4 : 1; this.closeButton(close); c.restore();
    if (!this.pageArt.fit(c, `icon_${kind}` as PageSprite, 195, b.y + 92, 84, 76).w) this.icon(`icon_${kind}`, 195, b.y + 92, 76, 76);
    this.text(tx(TOOL_DETAILS[kind]), 195, b.y + 152, 14, C.ink, 'center', 800, b.w - 40);
    this.coinLine(tx('持有 {0} 金币', this.economy.coins), 195, b.y + 182);
    if (this.adsOn) {
      const label = this.rewardBusy ? tx('正在领取…') : this.testConvenience ? tx('测试领取 · 获得 1 个') : this.noAds ? tx('免费 · 获得 1 个') : tx('观看广告 · 获得 1 个');
      this.pageButton(null, this.rewardBusy ? 'btn_disabled' : 'btn_orange', ad, label, 18, this.rewardBusy || this.noAds ? undefined : 'icon_video');
      this.text(this.testConvenience ? tx('测试阶段，点击即可领取') : this.noAds ? tx('已去广告，直接领取') : tx('完整观看后领取'), 195, ad.y + ad.h + 13, 12, C.muted, 'center', 800);
    }
    this.pageButton(null, enough && !this.rewardBusy ? 'btn_cream' : 'btn_disabled', coin,
      this.testConvenience ? tx('测试领取 · 不扣金币') : tx('{0} 金币购买 1 个', TOOL_PRICES[kind]), 18, 'icon_coin');
    if (this.acquireMessage) {
      const parts = this.wrapLines(this.acquireMessage, b.w - 40, 12, 800);
      parts.slice(0, 2).forEach((part, i) => this.text(part, 195, coin.y + coin.h + 16 + i * 15, 12, C.warn, 'center', 800));
    }
  }
  /** "持有 1200 金币"-style line with the coin in front. */
  private coinLine(label: string, cx: number, cy: number, size = 14) {
    const c = this.ctx;
    c.font = `800 ${size}px ${FONT}`;
    const w = typeof c.measureText === 'function' ? c.measureText(label).width : label.length * size, icon = size * 1.5, left = cx - (icon + 5 + w) / 2;
    this.pageArt.fit(c, 'icon_coin', left + icon / 2, cy, icon, icon);
    this.text(label, left + icon + 5, cy, size, C.ink, 'left', 800);
  }
  /** Terracotta round close button on a dialog's top-right corner (Q01). */
  private closeButton(r: Rect) {
    if (!this.pageArt.fit(this.ctx, 'btn_close', r.x + r.w / 2, r.y + r.h / 2, 44, 44).w) { this.skin({ x: r.x + 5, y: r.y + 5, w: 34, h: 34 }, 'ui_icon_button'); this.icon('icon_close', r.x + r.w / 2, r.y + r.h / 2, 20); }
  }
  /** Mint (or terracotta) clay title plaque with a leaf tuft at each end (Q01), centred on (cx, cy). */
  private plaque(label: string, cx: number, cy: number, w: number, tone: 'mint' | 'terracotta' = 'mint', size = 24) {
    const c = this.ctx, h = 54;
    c.font = `800 ${size}px ${FONT}`;
    const width = Math.min(330, Math.max(w, (typeof c.measureText === 'function' ? c.measureText(label).width : label.length * size) + 70));
    this.pageArt.fit(c, 'plaque_leaf_l', cx - width / 2 - 8, cy + 3, 38, 40);
    this.pageArt.fit(c, 'plaque_leaf_r', cx + width / 2 + 8, cy + 3, 38, 40);
    const drawn = this.pageArt.nine(c, `plaque_${tone}`, cx - width / 2, cy - h / 2, width, h);
    if (!drawn) this.panel({ x: cx - width / 2, y: cy - h / 2, w: width, h }, tone === 'mint' ? '#a9cfac' : '#c8583f', h / 2);
    this.text(label, cx, drawn ? this.pageArt.faceMiddle(`plaque_${tone}`, cy - h / 2, width, h) : cy - 1, size, tone === 'mint' ? C.ink : C.cream, 'center', 800, width - 46);
  }
  private destructiveIcon(kind: DestructivePower, x: number, y: number) {
    this.icon('icon_' + kind, x, y, 25);
  }
  private powerIcon(kind: 'refresh' | 'rotate', x: number, y: number) {
    this.icon('icon_' + kind, x, y, 25);
  }
  private levelMenuRect(): Rect {
    const y = this.safeTop + 44;
    return { x: 14, y, w: 362, h: this.logicalH - this.safeBottom - y - 8 };
  }
  /** Path layout in world coordinates (y up from the bottom of the map): one level per row, alternating sides. */
  private mapNodes(): MapNode[] {
    if (this.mapNodesCache) return this.mapNodesCache;
    const nodes = LEVELS.map((level, index): MapNode => {
      const role = levelTarget(level.id)?.role;
      return { index, side: index % 2 ? 1 : -1, wy: MAP_BASE + index * MAP_STEP, kind: role === 'boss' ? 'boss' : role === 'hard' ? 'hard' : 'normal' };
    });
    return (this.mapNodesCache = nodes);
  }
  private mapHeight() { const nodes = this.mapNodes(); return nodes[nodes.length - 1].wy + MAP_TOP; }
  /** Where levels are fully in view: under the back button, above the continue button. */
  private mapView(): Rect {
    const b = this.levelMenuRect(), top = b.y, bottom = b.y + b.h - 70;
    return { x: -this.offsetX / this.scale, y: top, w: this.width / this.scale, h: bottom - top };
  }
  /** The map fills the whole screen; the back button and the continue button sit on it (as in Sweet Triple). */
  private mapScreen(): Rect { return { x: -this.offsetX / this.scale, y: 0, w: this.width / this.scale, h: this.logicalH }; }
  /**
   * Scroll that puts level `index` in the middle of the view (user 2026-11-27: the current level is the centre, the
   * map goes no further). The first levels sit lower, where the map starts, as before.
   */
  private mapScrollFor(index: number) { return this.mapNodes()[Math.max(0, Math.min(LEVELS.length - 1, index))].wy - this.mapView().h * .5; }
  /** The furthest level the player can play: the map scrolls no higher than where it shows it (Sweet Triple, 2026-11-15). */
  private mapFrontier() { return this.testUnlockAll ? LEVELS.length - 1 : getNextLevelIndex(this.campaignProgress); }
  private clampMapScroll(value: number) {
    const top = Math.min(Math.max(0, this.mapHeight() - this.mapView().h), this.mapScrollFor(this.mapFrontier()));
    return Math.max(0, Math.min(Math.max(0, top), value));
  }
  /** Shows level `index` in the middle (past levels below; the map never goes past the frontier). */
  scrollMapTo(index: number) {
    this.mapScroll = this.clampMapScroll(this.mapScrollFor(index));
    this.invalidate();
  }
  private mapY(wy: number) { const v = this.mapView(); return v.y + v.h - (wy - this.mapScroll); }
  private nodeSize(kind: MapNode['kind']) { const side = (kind === 'boss' ? 104 : kind === 'hard' ? 90 : 82) * MAP_K; return { w: side, h: side }; }
  /** Screen rect of every level node (all 100; off-screen ones fall outside the map view). */
  private levelButtons(): Rect[] {
    return this.mapNodes().map(node => {
      const { w, h } = this.nodeSize(node.kind), cx = 195 + node.side * MAP_SIDE, cy = this.mapY(node.wy);
      return { x: cx - w / 2, y: cy - h / 2, w, h };
    });
  }
  private levelMenuButtons(): Rect[] {
    const b = this.levelMenuRect(), back = { x: 10, y: this.safeTop - 2, w: 44, h: 44 };
    return [{ x: b.x + 30, y: b.y + b.h - 62, w: b.w - 60, h: 60 }, back, back];
  }
  private drawLevelMenu() {
    const c = this.ctx, now = Date.now();
    if (this.mapFling) {
      // Coast after a swipe: velocity decays over ~0.6 s; stops at either end.
      const dt = Math.min(48, now - this.mapFling.at); this.mapFling.at = now;
      const before = this.mapScroll;
      this.mapScroll = this.clampMapScroll(this.mapScroll + this.mapFling.v * dt);
      this.mapFling.v *= Math.pow(.994, dt);
      if (Math.abs(this.mapFling.v) < .03 || this.mapScroll === before) this.mapFling = null;
    }
    const view = this.mapScreen(), nodes = this.mapNodes(), rects = this.levelButtons();
    const next = getNextLevelIndex(this.campaignProgress), completed = this.campaignProgress.completed.length;
    const visible = (y: number, h: number) => y < view.y + view.h + 40 && y + h > view.y - 40;
    c.save(); c.beginPath(); c.rect(view.x, view.y, view.w, view.h); c.clip();
    // Grass under everything, then the grass tile (seamless vertically) scrolled with the path; wider screens scale it to
    // their width. Tiles stack up from the map's foot: start with the one that reaches below the screen's bottom edge, or
    // a strip of the page shows between it and the bottom (user 2026-11-26).
    c.fillStyle = '#cfc884'; c.fillRect(view.x, view.y, view.w, view.h);
    const tileH = MAP_TILE_H * view.w / 390, foot = this.mapY(0), bottom = view.y + view.h;
    if (this.pageArt.has('map_tile')) {
      for (let y = foot - Math.floor((foot - bottom) / tileH) * tileH; y > view.y; y -= tileH) this.pageArt.draw(c, 'map_tile', view.x, y - tileH, view.w, tileH);
    }
    // The garden at the start of the path.
    const baseY = this.mapY(MAP_BASE - 60);
    if (visible(baseY - 110, 220)) this.pageArt.fit(c, 'map_base', 195, baseY + 20, 390, 220);
    // Decorations at the outer edge of each row, opposite the level; now and then a waterfall.
    const decos: PageSprite[] = ['deco_bush', 'deco_flowers', 'deco_tree', 'deco_rock', 'deco_crates', 'deco_flowers'];
    nodes.forEach((node, i) => {
      const cy = this.mapY(node.wy);
      if (!visible(cy - 70, 140)) return;
      const x = node.side < 0 ? 330 : 60, sprite = i % 9 === 4 ? 'deco_waterfall' : decos[(i * 7 + 3) % decos.length];
      const size = sprite === 'deco_waterfall' ? { w: 60, h: 128 } : sprite === 'deco_tree' ? { w: 62, h: 76 } : { w: 54, h: 46 };
      if (i % 2 === 0 || sprite === 'deco_waterfall') this.pageArt.fit(c, sprite, x + (node.side < 0 ? 18 : -18), cy + (sprite === 'deco_waterfall' ? 8 : 16), size.w, size.h);
    });
    // Path pieces join each level to the next: lower-left to upper-right, or lower-right to upper-left.
    nodes.slice(0, -1).forEach((node, i) => {
      const y = this.mapY(node.wy + MAP_STEP / 2);
      if (!visible(y - 60, 120)) return;
      if (!this.pageArt.fit(c, node.side < 0 ? 'path_lr' : 'path_rl', 195, y, 260 * MAP_K, 150 * MAP_K).w) this.line(195 + node.side * MAP_SIDE, y + MAP_STEP / 2, 195 - node.side * MAP_SIDE, y - MAP_STEP / 2, '#e8c9a4', 14);
    });
    // Nodes: clay discs on stone stands, the number in the middle of the disc and big stars across its lower rim; hard
    // and boss discs tinted, on clouds, with a big tag on the stand below the disc; the current level glows (user
    // 2026-11-27: the little flag was easy to miss, the stars too small to see, hard levels looked like the rest).
    // The current level is the one under way, else the next to play: the same one "continue" opens.
    const playing = this.state.mode === 'level' && this.state.status === 'playing' ? LEVELS.findIndex(level => level.id === this.state.level?.id) : -1;
    const currentIndex = playing >= 0 ? playing : next;
    nodes.forEach((node, i) => {
      const r = rects[i];
      if (!visible(r.y, r.h)) return;
      const level = LEVELS[node.index], unlocked = this.levelUnlocked(node.index), done = this.campaignProgress.completed.includes(level.id);
      const current = node.index === currentIndex, tagged = node.kind !== 'normal';
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      if (tagged) this.pageArt.fit(c, node.kind === 'boss' ? 'cloud_big' : 'cloud_small', cx, r.y + r.h * .86, (node.kind === 'boss' ? 160 : 124) * MAP_K, (node.kind === 'boss' ? 66 : 52) * MAP_K);
      const sprite: PageSprite = node.kind === 'boss' ? (unlocked ? 'node_boss' : 'node_boss_locked') : node.kind === 'hard' ? (unlocked ? 'node_hard' : 'node_hard_locked')
        : !unlocked ? 'node_locked' : current ? 'node_current' : 'node_done';
      const grow = current && unlocked ? (node.kind === 'normal' ? 1.18 : 1.1) : 1, w = r.w * grow, h = r.h * grow;
      const disc = this.nodeDisc(sprite, cy, w, h);
      if (current && unlocked && typeof c.createRadialGradient === 'function') {
        const glow = c.createRadialGradient(cx, disc.y, disc.rx * .8, cx, disc.y, disc.rx * 1.85);
        glow.addColorStop(0, 'rgba(255, 222, 96, .95)'); glow.addColorStop(.45, 'rgba(255, 232, 140, .55)'); glow.addColorStop(1, 'rgba(255, 240, 180, 0)');
        c.fillStyle = glow; c.beginPath(); c.arc(cx, disc.y, disc.rx * 1.85, 0, Math.PI * 2); c.fill();
      }
      const drawn = node.kind === 'normal' ? this.pageArt.fit(c, sprite, cx, cy, w, h).w : this.tintedNode(sprite, NODE_TINT[node.kind], cx, cy, w, h);
      if (!drawn) this.panel(r, unlocked ? '#f6dcc0' : '#b8b0a8', r.w / 2, '#d9b59b');
      // A tagged disc keeps its lower part for the tag, so its number and stars sit higher.
      const size = node.kind === 'boss' ? 24 : node.kind === 'hard' ? 22 : 20;
      this.text(String(level.number), cx, done ? disc.y - disc.ry * (tagged ? .42 : .25) : disc.y, size, unlocked ? C.ink : '#5f5650', 'center', 800);
      if (!unlocked) this.pageArt.fit(c, 'lock_small', cx + disc.rx * (tagged ? .8 : .78), disc.y + disc.ry * (tagged ? .22 : .72), 16, 19);
      if (done) {
        // Earned from the left; the middle one larger and lower, the three spilling past the rim.
        const earned = this.economy.levels[level.id]?.stars ?? 0, side = disc.rx * (tagged ? .88 : .92), middle = disc.rx * (tagged ? 1.04 : 1.12);
        const sideY = disc.y + disc.ry * (tagged ? .12 : .62), middleY = disc.y + disc.ry * (tagged ? .2 : .8);
        this.mapStar(earned > 0, cx - disc.rx * .92, sideY, side);
        this.mapStar(earned > 2, cx + disc.rx * .92, sideY, side);
        this.mapStar(earned > 1, cx, middleY, middle);
      }
      if (tagged) {
        // The tag in the middle below the disc, on its stand (user 2026-11-27).
        const boss = node.kind === 'boss', tagW = boss ? 108 : 100, tagH = boss ? 35 : 31, tagY = disc.y + disc.ry * 1.12;
        const tagArt = boss ? 'tag_boss' : 'tag_hard', tag = this.pageArt.fit(c, tagArt, cx, tagY, tagW, tagH);
        this.text(boss ? tx('超难') : tx('困难'), cx, tag.h ? this.pageArt.faceMiddle(tagArt, tagY - tag.h / 2, tag.w, tag.h, true) : tagY, 17, boss ? C.ink : C.cream, 'center', 800, tagW - 24);
        if (boss) this.pageArt.fit(c, 'crown', cx, r.y - 2, 44, 30);
      }
    });
    c.restore();
    // Fixed chrome over the map: back button and continue (the progress sign went, user 2026-11-26).
    const back = this.levelMenuButtons()[1];
    this.pageArt.fit(c, 'btn_back', back.x + back.w / 2, back.y + back.h / 2, 44, 44);
    const resume = this.state.mode === 'level' && this.state.status === 'playing';
    this.pageButton(null, 'btn_terracotta', this.levelMenuButtons()[0],
      resume ? tx('继续 第{0}关', this.levelDefinition?.number ?? '') : completed === LEVELS.length ? tx('重玩 第{0}关', LEVELS.length) : tx('继续 第{0}关', next + 1), 24, 'icon_play');
    if (now - this.toast.at < 2300 && this.toast.text) this.drawPageToast(now);
  }
  /** The clay disc of a node picture fitted in maxW × maxH around height cy: its centre height and radii. */
  private nodeDisc(sprite: PageSprite, cy: number, maxW: number, maxH: number) {
    const s = this.pageArt.size(sprite), k = Math.min(maxW / s.w, maxH / s.h), w = s.w * k, h = s.h * k, [dy, rx, ry] = NODE_DISC[sprite] ?? [.47, .47, .5];
    return { y: cy - h / 2 + h * dy, rx: w * rx, ry: w * ry };
  }
  /** A node picture with its disc multiplied by `tint`, baked once per size; returns the drawn width (0 without the art). */
  private tintedNode(sprite: PageSprite, tint: string, cx: number, cy: number, maxW: number, maxH: number) {
    if (!this.pageArt.has(sprite)) return 0;
    const s = this.pageArt.size(sprite), k = Math.min(maxW / s.w, maxH / s.h), w = s.w * k, h = s.h * k, [dy, rx, ry] = NODE_DISC[sprite] ?? [.47, .47, .5];
    this.baked(`node|${sprite}|${tint}|${w.toFixed(2)}`, cx - w / 2, cy - h / 2, w, h, 1, () => {
      const g = this.ctx;
      this.pageArt.draw(g, sprite, 0, 0, w, h);
      if (typeof g.ellipse !== 'function') return;
      // Only inside the disc's outline, so the stone stand keeps its colour.
      g.save(); g.beginPath(); g.ellipse(w / 2, h * dy, w * rx, w * ry, 0, 0, Math.PI * 2); g.clip();
      g.globalCompositeOperation = 'multiply'; g.fillStyle = tint; g.fillRect(0, 0, w, h); g.restore();
    });
    return w;
  }
  /** A level's star on the map: the clay star, an earned one with a warm glow (baked once per size), or its empty socket. */
  private mapStar(on: boolean, x: number, y: number, size: number) {
    if (!on) { this.pageArt.fit(this.ctx, 'star_off', x, y, size, size); return; }
    const blur = 8;
    this.baked(`mapstar|${size.toFixed(2)}`, x - size / 2, y - size / 2, size, size, this.px(blur) + 1, () => {
      const g = this.ctx; g.shadowColor = 'rgba(255, 210, 60, .9)'; g.shadowBlur = blur;
      this.pageArt.fit(g, 'star_on', size / 2, size / 2, size, size);
    });
  }
  private lessonRect(): Rect { return this.sheetRect(420); }
  private lessonButton(): Rect { const b = this.lessonRect(); return { x: b.x + 50, y: b.y + b.h - 72, w: b.w - 100, h: 56 }; }
  /** New-mechanic popup: ribbon, mechanic name, one picture card and one line of text (user: less text). */
  private drawLesson() {
    const c = this.ctx, level = this.levelDefinition!, b = this.lessonRect();
    this.drawSheet(b);
    this.plaque(tx('新玩法'), 195, b.y + 4, 230);
    const names: Record<LevelDefinition['mechanic'], string> = { lines: tx('消线'), gems: tx('星星收集'), colors: tx('颜色消除'), ice: tx('破冰'), dual: tx('组合目标'),
      crates: tx('木箱'), bombs: tx('炸弹块'), steel: tx('铁块'), combo: tx('连消挑战'), timers: tx('定时炸弹'), mixed: tx('混合') };
    const lines: Record<LevelDefinition['mechanic'], string> = { lines: tx('填满一行或一列就能消除'), gems: tx('消除带星方块，收集星星'), colors: tx('消除指定颜色的方块'),
      ice: tx('铺满行列，清除薄冰'), dual: tx('同时完成所有目标'), crates: tx('木箱消两次才碎'), bombs: tx('消掉炸弹方块，炸开周围一圈'),
      steel: tx('铁块不会消失，能帮你凑满行列'), combo: tx('连着消除涨连消，空一步也不断'), timers: tx('倒数结束前消掉它，不然周围变石块'), mixed: tx('铁块、木箱和炸弹一起上') };
    // P05: the picture straight on the panel, then the mechanic's name and one line (user: less text).
    const art = `art_lesson_${level.mechanic}` as PageSprite, top = b.y + 40, bottom = b.y + b.h - 150;
    if (this.pageArt.has(art)) this.pageArt.fit(c, art, 195, (top + bottom) / 2, b.w - 50, bottom - top);
    else this.lessonPicture(level, (top + bottom) / 2);
    this.text(names[level.mechanic], 195, b.y + b.h - 128, 28, C.ink, 'center', 800, b.w - 40);
    const description = this.wrapLines(lines[level.mechanic], b.w - 50, 15, 800);
    description.slice(0, 2).forEach((line, i) => this.text(line, 195, b.y + b.h - 98 + i * 19 - (description.length > 1 ? 6 : 0), 15, C.ink, 'center', 800));
    const button = this.lessonButton();
    c.save(); if (this.pendingButton === 0) { const x = button.x + button.w / 2, y = button.y + button.h / 2; c.translate(x, y); c.scale(.95, .95); c.translate(-x, -y); }
    this.pageButton(null, 'btn_terracotta', button, tx('开始挑战'), 24); c.restore();
  }
  /** Code-drawn pictures for mechanics whose lesson art has not arrived yet. */
  private lessonPicture(level: LevelDefinition, cy: number) {
    const top = cy - 28;
    const color = level.goals.find(goal => goal.kind === 'color')?.color ?? 2;
    if (level.mechanic === 'crates' || level.mechanic === 'mixed') {
      this.special(195 - 70, top, 56, CRATE - 1); this.text('→', 195, cy, 26, C.ink, 'center', 800); this.special(195 + 14, top, 56, CRATE_CRACKED - 1);
    } else if (level.mechanic === 'bombs') {
      for (let i = 0; i < 9; i++) if (i !== 4) this.tile(195 - 42 + (i % 3) * 28, cy - 42 + Math.floor(i / 3) * 28, 28, i % 5);
      this.tile(195 - 14, cy - 14, 28, 3); this.bombMark(195, cy, 28);
    } else if (level.mechanic === 'timers') {
      // Lesson: a timed bomb on its last placement → stone if it is not cleared in time.
      this.timerMark(195 - 70, top, 56, 1, TIMER_START, Date.now()); this.text('→', 195, cy, 26, C.ink, 'center', 800); this.stoneTile(195 + 14, top, 56);
    } else if (level.mechanic === 'steel') [0, 1, 2].forEach(i => this.special(195 - 84 + i * 56, top, 56, STEEL - 1));
    else if (level.mechanic === 'combo') this.outlined(tx('连消 ×3'), 195, cy, 34, C.warn);
    else if (level.mechanic === 'ice') this.goalIcon('ice', 195, cy);
    else if (level.mechanic === 'colors') this.icon(TILE_IDS[color], 195, cy, 57);
    else [0, 1, 3].forEach((tone, i) => this.icon(TILE_IDS[tone], 146 + i * 49, cy, 47));
  }
  /** [0] = 全国榜 (users), [1] = 好友榜 (friends); friends sits on the left as in the approved art. */
  private rankingTabs(): Rect[] {
    const y = this.safeTop + 48;
    return [{ x: 195, y, w: 181, h: 44 }, { x: 14, y, w: 181, h: 44 }];
  }
  /** [0] back, [1] unused, [2] back, [3] 闯关总分, [4] 当前关, [5] 邀请好友. */
  private rankingButtons(): Rect[] {
    const back = { x: 12, y: this.safeTop - 4, w: 44, h: 44 }, y = this.safeTop + 102, bottom = this.logicalH - this.safeBottom;
    return [back, { x: -1000, y: -1000, w: 0, h: 0 }, back,
      { x: 42, y, w: 153, h: 38 }, { x: 195, y, w: 153, h: 38 }, { x: 266, y: bottom - 62, w: 104, h: 40 }];
  }
  private drawRanking() {
    const c = this.ctx, result = this.rankingResult, top = this.safeTop, bottom = this.logicalH - this.safeBottom;
    this.pageBg();
    const selected = LEVELS.find(level => level.id === this.rankingLevelId);
    const buttons = this.rankingButtons();
    this.pageArt.fit(c, 'btn_back', buttons[0].x + 22, buttons[0].y + 22, 42, 42);
    if (!this.pageArt.has('title_rank')) this.outlined(tx('排行榜'), 195, top + 18, 28);
    this.pageArt.fit(c, 'title_rank', 195, top + 16, 190, 62);
    this.rankingTabs().forEach((r, i) => {
      const active = this.rankingScope === (i === 0 ? 'users' : 'friends');
      if (!this.pageArt.nine(c, active ? 'tab_on' : 'tab_off', r.x, r.y, r.w, r.h)) this.panel(r, active ? '#2d86ef' : '#0b2a78', 20);
      this.outlined(i === 0 ? tx('全国榜') : tx('好友榜'), r.x + r.w / 2, r.y + r.h / 2 - 1, 21, active ? '#ffffff' : '#cfe0ff');
    });
    const seg = { x: 40, y: buttons[3].y - 2, w: 310, h: 42 };
    this.pageArt.nine(c, 'seg_off', seg.x, seg.y, seg.w, seg.h);
    const on = selected ? buttons[4] : buttons[3];
    this.pageArt.nine(c, 'seg_on', on.x + 2, on.y + 2, on.w - 4, on.h - 4);
    this.outlined(tx('闯关总分'), buttons[3].x + buttons[3].w / 2, buttons[3].y + buttons[3].h / 2, 17, selected ? '#cfe0ff' : '#ffffff');
    this.outlined(selected ? tx('第{0}关', selected.number) : tx('单关最高'), buttons[4].x + buttons[4].w / 2, buttons[4].y + buttons[4].h / 2, 17, selected ? '#ffffff' : '#cfe0ff');
    const body = { x: 10, y: top + 154, w: 370, h: bottom - 96 - (top + 154) };
    if (this.rankingLoading) {
      this.outlined(tx('正在读取排行榜…'), 195, body.y + body.h / 2, 18);
    } else if (result?.presentation === 'open-data') this.leaderboard.drawFriends?.(c, body);
    else if (result?.status === 'ready' && result.entries.length) {
      const rowH = 52, rows = result.entries.slice(0, Math.max(1, Math.floor((body.h + 8) / (rowH + 8))));
      rows.forEach((row, i) => {
        const r = { x: body.x, y: body.y + i * (rowH + 8), w: body.w, h: rowH }, cy = r.y + r.h / 2;
        this.pageArt.nine(c, row.rank <= 3 ? 'row_top3' : 'row_normal', r.x, r.y, r.w, r.h);
        if (row.rank <= 3) this.pageArt.fit(c, `medal_${row.rank}` as PageSprite, r.x + 40, cy, 42, 42);
        else this.outlined(String(row.rank), r.x + 40, cy, 22);
        this.pageArt.fit(c, 'avatar_frame', r.x + 98, cy, 46, 46);
        this.pageArt.fit(c, 'avatar_default', r.x + 98, cy, 38, 38);
        this.outlined(row.nickname.slice(0, 8), r.x + 132, cy, 19, row.isSelf ? '#ffe58a' : '#ffffff', 'left', 150);
        this.outlined(String(row.score), r.x + r.w - 22, cy, 22, '#ffffff', 'right');
      });
    } else {
      const title = result?.status === 'ready' ? tx('暂无成绩') : result?.status === 'error' ? tx('读取失败') : result?.status === 'unsupported' ? tx('暂不支持') : tx('暂未连接');
      const message = result?.message ? tx(result.message) : (result?.status === 'ready' ? tx('暂时还没有排名，通关后刷新最佳分数吧') : tx('排行榜尚未连接'));
      this.pageArt.fit(c, 'medal_1', 195, body.y + body.h / 2 - 60, 70, 70);
      this.outlined(title, 195, body.y + body.h / 2, 24);
      this.wrapLines(message, 300, 13, 800).slice(0, 3).forEach((part, i) => this.text(part, 195, body.y + body.h / 2 + 32 + i * 22, 13, '#cfe0ff', 'center', 800));
    }
    const localScore = selected ? this.economy.levels[selected.id]?.bestScore ?? 0 : Object.values(this.economy.levels).reduce((sum, level) => sum + level.bestScore, 0);
    const self = result?.status === 'ready' ? result.entries.find(row => row.isSelf) : undefined;
    const me = { x: 8, y: bottom - 86, w: 374, h: 80 };
    if (!this.pageArt.nine(c, 'row_me', me.x, me.y, me.w, me.h)) this.panel(me, '#0b2a78', 20, '#4fb4ff');
    this.text(self ? tx('我的名次') : tx('本机最佳'), me.x + 22, me.y + 18, 13, '#cfe0ff', 'left', 800);
    this.outlined(self ? String(self.rank) : '--', me.x + 40, me.y + 50, 24);
    this.pageArt.fit(c, 'avatar_frame', me.x + 92, me.y + 48, 40, 40);
    this.pageArt.fit(c, 'avatar_default', me.x + 92, me.y + 48, 33, 33);
    this.outlined(tx('我'), me.x + 120, me.y + 50, 20, '#ffffff', 'left');
    this.outlined(String(self?.score ?? localScore), me.x + 200, me.y + 50, 22, '#ffe58a', 'center');
    this.pageButton(null, 'btn_terracotta', buttons[5], tx('邀请好友'), 17);
  }
  /** Endless results; level results use resultLayout(). */
  private modalRect(): Rect {
    const h = Math.min(440, this.logicalH - this.safeTop - this.safeBottom - 24);
    return { x: 32, y: this.safeTop + (this.logicalH - this.safeTop - this.safeBottom - h) / 2, w: 326, h };
  }
  /**
   * Level results (block-result-art) are laid out at full size, one goal row each; `k` shrinks the whole sheet,
   * ribbon included, about its top centre so it fits between the capsule row and the bottom edge on short phones.
   */
  private resultLayout() {
    // A win lists no goals (user 2026-11-27: the HUD already ticks them), so its sheet is one height; a loss lists them.
    const goals = this.levelDefinition?.goals.length ?? 1;
    const h = this.state.status === 'won' ? 484 : 500 + (goals - 1) * 38;
    const top = this.safeTop + 40, room = this.logicalH - this.safeBottom - 12 - top, k = Math.min(1, room / (h + RESULT_RIBBON));
    return { b: { x: 32, y: top + (room - (h + RESULT_RIBBON) * k) / 2 + RESULT_RIBBON * k, w: 326, h }, k };
  }
  private resultButtons(b: Rect): Rect[] {
    const bottom = b.y + b.h;
    // P07: next (terracotta), double coins (burnt orange), then round retry and map buttons.
    if (this.state.status === 'won') return [
      { x: b.x + 24, y: bottom - 206, w: 278, h: 56 },
      { x: 195 - 74, y: bottom - 82, w: 62, h: 62 },
      { x: 195 + 12, y: bottom - 82, w: 62, h: 62 },
      { x: b.x + 24, y: bottom - 144, w: 278, h: 54 },
    ];
    // P08: revive (burnt orange), the two clearing tools, retry (terracotta) with the round map button beside it.
    return [
      { x: b.x + 22, y: bottom - 222, w: 282, h: 58 },
      { x: b.x + 22, y: bottom - 84, w: 206, h: 56 },
      { x: b.x + 240, y: bottom - 87, w: 62, h: 62 },
      { x: b.x + 16, y: bottom - 156, w: 143, h: 58 },
      { x: b.x + 167, y: bottom - 156, w: 143, h: 58 },
    ];
  }
  private modalButtons(): Rect[] {
    if (this.levelDefinition) {
      const { b, k } = this.resultLayout();
      return this.resultButtons(b).map(r => ({ x: 195 + (r.x - 195) * k, y: b.y + (r.y - b.y) * k, w: r.w * k, h: r.h * k }));
    }
    // P09: revive (burnt orange) or play again, a free restart (terracotta), the level map (mint).
    const b = this.modalRect();
    return [{ x: b.x + 30, y: b.y + b.h - 196, w: b.w - 60, h: 56 },
      { x: b.x + 30, y: b.y + b.h - 132, w: b.w - 60, h: 54 },
      { x: b.x + 30, y: b.y + b.h - 70, w: b.w - 60, h: 52 }];
  }
  private modalAction(index: number) {
    if (this.rewardBusy || this.disposed || !this.resultButtonReady(index)) return;
    if (index === 2) { void this.leaveResult(() => this.openLevels()); return; }
    if (this.levelDefinition) {
      if (index === 3 || index === 4) { this.openPower(this.state.status === 'won' ? 'doubleCoins' : index === 3 ? 'bomb' : 'bulldozer'); return; }
      if (index === 1) { void this.leaveResult(() => this.reset()); return; }
      if (index === 0 && this.state.status === 'won') {
        const next = LEVELS[LEVELS.findIndex(level => level.id === this.state.level!.id) + 1];
        void this.leaveResult(() => { if (next) this.startLevel(next.id); else this.openLevels(); });
      } else if (index === 0) this.openPower('revive');
      return;
    }
    if (this.state.status === 'won' || index === 1) void this.leaveResult(() => this.reset());
    else this.openPower('revive');
  }
  /** Leaving a result screen (user 2026-11-29: no interstitial ads; 0.5.0–1.1.0 could show one here). */
  private async leaveResult(action: () => void) { action(); }
  private drawModal() {
    const won = this.state.status === 'won';
    if (this.levelDefinition) { this.drawLevelResult(won); return; }
    const c = this.ctx, b = this.modalRect(); this.drawSheet(b);
    this.plaque(won ? tx('目标完成') : tx('本局挑战结束'), 195, b.y + 4, 230);
    this.text(won ? tx('再挑战一次，刷新最佳成绩') : tx('剩余方块都无处可放'), 195, b.y + 46, 14, C.ink, 'center', 800, b.w - 40);
    const plate = { x: b.x + 40, y: b.y + 68, w: b.w - 80, h: 74 };
    const plateDrawn = this.pageArt.nine(c, 'plate_score', plate.x, plate.y, plate.w, plate.h);
    if (!plateDrawn) this.panel(plate, '#fbe7d4', 30, '#d9b59b');
    this.text(String(this.state.score), 195, plateDrawn ? this.pageArt.faceMiddle('plate_score', plate.y, plate.w, plate.h) : plate.y + plate.h / 2, 44, C.ink, 'center', 800, plate.w - 40);
    if (this.newBestShown) {
      this.pageArt.fit(c, 'sticker_yellow', plate.x + plate.w - 4, plate.y + 2, 70, 54);
      this.text(tx('新纪录!'), plate.x + plate.w - 4, plate.y + 2, 12, C.ink, 'center', 800, 56);
    }
    this.text(`${tx('消除行列')} ${this.state.lines} · ${tx('历史最高 {0} 分', this.bestScore)}`, 195, plate.y + plate.h + 18, 14, C.ink, 'center', 800, b.w - 40);
    if (this.powerMessage) this.text(this.powerMessage, 195, plate.y + plate.h + 40, 12, C.warn, 'center', 800, b.w - 40);
    const buttons = this.modalButtons(), canRevive = this.powerUses.revive < 1 && !!this.powerEffect('revive');
    if (won) this.pageButton(null, this.rewardBusy ? 'btn_disabled' : 'btn_terracotta', buttons[0], tx('再玩一次'), 22);
    else if (this.adsOn) {
      const live = canRevive && !this.rewardBusy;
      this.pageButton(null, live ? 'btn_orange' : 'btn_disabled', buttons[0], this.rewardBusy ? tx('正在打开视频…') : this.powerUses.revive >= 1 ? tx('复活已用完') : this.freeRevive ? tx('免费复活') : tx('观看广告复活'), 21, live && !this.freeRevive ? 'icon_video' : undefined);
      this.text(tx('保留盘面继续 · 本局限1次'), 195, buttons[0].y - 10, 11, C.muted, 'center', 800);
    }
    this.pageButton(null, this.rewardBusy ? 'btn_disabled' : won ? 'btn_mint' : 'btn_terracotta', buttons[1], tx('免费重新挑战'), 20);
    this.pageButton(null, 'btn_mint', buttons[2], tx('关卡地图'), 19, 'icon_map');
  }
  /**
   * The failure picture: a 3×3 board with exactly two empty cells and a three-cell piece that cannot go in,
   * built from the real board tiles so the point reads at a glance.
   */
  private drawNoRoom(cy: number) {
    const c = this.ctx, cell = 30, gap = 14, arrowW = 44, pieceW = 2 * cell;
    const left = 195 - (3 * cell + gap + arrowW + gap + pieceW) / 2, top = cy - 1.5 * cell;
    if (!this.pageArt.nine(c, 'board_frame', left - 10, top - 10, 3 * cell + 20, 3 * cell + 22)) this.panel({ x: left - 6, y: top - 6, w: 3 * cell + 12, h: 3 * cell + 12 }, '#f6dcc4', 8, '#d9b59b');
    const tones = [[0, -1, -1], [2, 3, 1], [4, 1, 0]];
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
      if (!this.pageArt.draw(c, 'cell_empty', left + x * cell, top + y * cell, cell, cell)) this.assets.draw(c, 'ui_empty_cell', left + x * cell, top + y * cell, cell, cell);
      if (tones[y][x] >= 0) this.tile(left + x * cell, top + y * cell, cell, tones[y][x]);
    }
    const arrowX = left + 3 * cell + gap + arrowW / 2;
    if (this.pageArt.has('arrow_left')) this.pageArt.fit(c, 'arrow_left', arrowX, cy, 30, 30); else this.text('←', arrowX, cy, 26, C.warn, 'center', 800);
    const piece: Piece = { id: 'no-room', color: 4, cells: [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] };
    this.piece(piece, left + 3 * cell + gap + arrowW + gap, cy - cell, cell);
  }
  /** Campaign results (block-result-art): ribbon, then stars, score and reward card for a win or the goal rows for a loss, and candy pills. */
  private drawLevelResult(won: boolean) {
    const c = this.ctx, level = this.levelDefinition!, goals = getLevelGoals(this.state), { b, k } = this.resultLayout();
    const buttons = this.resultButtons(b), bottom = b.y + b.h;
    // A win's sheet pops in after the celebration (WIN timeline, src/ui/win-fx.ts); a loss's is there at once.
    const a = won ? this.winSheetAge() : 9, pop = clamp01(a / WIN.popS), grow = .7 + .3 * easeOutBack(pop);
    c.save(); c.globalAlpha = clamp01(a / .2);
    c.fillStyle = '#5d312077'; c.fillRect(-this.offsetX / this.scale, 0, this.width / this.scale, this.logicalH);
    c.globalAlpha = clamp01(a / .15);
    c.translate(195, b.y); c.scale(k, k); c.translate(-195, -b.y);
    if (pop < 1) { const mid = b.y + b.h / 2; c.translate(195, mid); c.scale(grow, grow); c.translate(-195, -mid); }
    this.drawLevelResultSheet(b, won, level, goals, buttons, bottom);
    c.restore();
  }
  /** Seconds since a win's sheet began to come in (WIN.sheetMs after the win). */
  private winSheetAge() { return (Date.now() - this.resultAt - WIN.sheetMs) / 1000; }
  /**
   * A won level's sheet button has popped in (drawLevelResultSheet): until then it is not on screen, so a tap or Enter on
   * where it will be does nothing (Codex review 12-01, #14: Next tapped 1 ms after the win started level 2 and took a
   * stamina during the fireworks). A loss's buttons are there at once.
   */
  private resultButtonReady(index: number) {
    if (!this.levelDefinition || this.state.status !== 'won') return true;
    return this.winSheetAge() >= WIN.buttonsAt + (WIN_BUTTON_ORDER[index] ?? 0) * WIN.buttonGap + WIN.buttonS;
  }
  private drawLevelResultSheet(b: Rect, won: boolean, level: LevelDefinition, goals: ReturnType<typeof getLevelGoals>, buttons: Rect[], bottom: number) {
    const c = this.ctx, a = won ? this.winSheetAge() : 9;
    if (!this.pageArt.nine(c, 'panel_dialog', b.x, b.y, b.w, b.h)) this.panel(b, '#fbe7d4', 26, '#d9b59b');
    // Terracotta ribbon for a win, mint for a loss (P07, P08); the words are written on them.
    // The words on the middle of the ribbon's raised band (a third of the way down the art, b.y - 15 here; at b.y - 8
    // they sat 6 px low, user 2026-11-27).
    // A win's ribbon drops in and bounces (its words with it).
    const drop = (1 - easeOutBounce(clamp01((a - WIN.ribbonAt) / WIN.ribbonS))) * 36;
    c.save(); if (drop) { c.translate(0, -drop); c.globalAlpha *= clamp01((a - WIN.ribbonAt) / .1); }
    const ribbonArt = won ? 'ribbon_win' : 'ribbon_lose', ribbon = this.pageArt.fit(c, ribbonArt, 195, b.y - 2, 300, 84);
    const ribbonY = ribbon.h ? this.pageArt.faceMiddle(ribbonArt, b.y - 2 - ribbon.h / 2, ribbon.w, ribbon.h, true) : b.y - 15;
    this.text(won ? tx('过关啦') : tx('挑战失败'), 195, ribbonY, 28, won ? C.cream : C.ink, 'center', 800, (ribbon.w || 300) * .62);
    c.restore();
    // A win's buttons pop in last, one after another (next, double, retry, map); a loss's are there.
    const buttonIn = (i: number) => won ? clamp01((a - WIN.buttonsAt - (WIN_BUTTON_ORDER[i] ?? 0) * WIN.buttonGap) / WIN.buttonS) : 1;
    const enter = (i: number, r: Rect) => {
      const t = buttonIn(i);
      if (t >= 1) return true;
      if (t <= 0) return false;
      const x = r.x + r.w / 2, y = r.y + r.h / 2, s = Math.max(.01, easeOutBack(t));
      c.globalAlpha *= Math.min(1, t * 3); c.translate(x, y); c.scale(s, s); c.translate(-x, -y);
      return true;
    };
    const pill = (i: number, sprite: ButtonArt, label: string, size: number, icon?: PageSprite, dim = false) => {
      const r = buttons[i]; c.save(); if (dim) c.globalAlpha *= .6;
      if (!enter(i, r)) { c.restore(); return; }
      if (this.pendingButton === i) { const x = r.x + r.w / 2, y = r.y + r.h / 2; c.translate(x, y); c.scale(.95, .95); c.translate(-x, -y); }
      this.pageButton(null, sprite, r, label, size, icon); c.restore();
    };
    const round = (i: number, icon: PageSprite, dim = false) => {
      const r = buttons[i]; c.save(); if (dim) c.globalAlpha *= .6;
      if (!enter(i, r)) { c.restore(); return; }
      if (this.pendingButton === i) { const x = r.x + r.w / 2, y = r.y + r.h / 2; c.translate(x, y); c.scale(.95, .95); c.translate(-x, -y); }
      this.pageArt.fit(c, 'btn_round_small', r.x + r.w / 2, r.y + r.h / 2, r.w, r.h);
      this.pageArt.fit(c, icon, r.x + r.w / 2, r.y + r.h / 2 - 1, r.w * .5, r.h * .5);
      c.restore();
    };
    // Goal rows (a loss only): icon, name and progress sit as one group in the middle of the row, not pushed to its
    // ends; the columns line up across rows (widest name and progress set the group).
    c.font = `800 16px ${FONT}`;
    const measure = (text: string) => typeof c.measureText === 'function' ? c.measureText(text).width : text.length * 16;
    const progressOf = (goal: ReturnType<typeof getLevelGoals>[number]) => `${Math.min(goal.current, goal.target)}/${goal.target}`;
    const iconW = 32;
    const nameW = Math.max(...goals.map(goal => measure(this.goalName(goal.kind, goal.color))));
    const progressW = Math.max(...goals.map(goal => measure(progressOf(goal))));
    const goalRow = (goal: ReturnType<typeof getLevelGoals>[number], r: Rect, done: boolean) => {
      if (!this.pageArt.nine(c, 'row_goal', r.x, r.y, r.w, r.h)) this.panel(r, '#f3dcc8', r.h / 2, '#d9b59b');
      const width = Math.min(r.w - 24, iconW + 10 + nameW + 24 + progressW), left = r.x + (r.w - width) / 2, cy = r.y + r.h / 2;
      this.goalIcon(goal.kind, left + iconW / 2, cy, goal.color);
      this.text(this.goalName(goal.kind, goal.color), left + iconW + 10, cy, 16, C.ink, 'left', 800, nameW);
      this.text(progressOf(goal), left + iconW + 10 + nameW + 24 + progressW, cy, 16, done ? C.good : C.ink, 'right', 800);
    };
    if (won) {
      const all = this.campaignProgress.completed.length === LEVELS.length, stars = this.settlement?.stars ?? 1;
      // Stars land one after another (each with its chime, playWinCues); a full house gets the gold burst behind them.
      const age = (a - WIN.starAt) * 1000;
      if (stars === 3) this.starGlow(b.y + 105, Math.max(0, Math.min(1, (age - 360) / 300)));
      this.text(all ? tx('{0} 关全部完成', LEVELS.length) : tx('第 {0} 关', level.number), 195, b.y + 46, 16, C.muted, 'center', 800);
      for (let i = 0; i < 3; i++) {
        const t = Math.max(0, Math.min(1, (age - i * WIN.starGap * 1000) / (WIN.starS * 1000))), pop = t < 1 ? 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2 : 1;
        if (pop <= 0) continue;
        const x = 120 + i * 75, y = b.y + (i === 1 ? 92 : 100), size = i === 1 ? 72 : 62;
        this.pageArt.fit(c, i < stars ? 'star_on' : 'star_off', x, y, size * pop, size * pop);
      }
      const plate = { x: 89, y: b.y + 141, w: 213, h: 48 };
      const plateDrawn = this.pageArt.nine(c, 'plate_score', plate.x, plate.y, plate.w, plate.h);
      if (!plateDrawn) this.panel(plate, '#fbe7d4', 24, '#d9b59b');
      // The score and the coins roll up from zero.
      const roll = (at: number, length: number, value: number) => Math.round(value * easeOutQuad(clamp01((a - at) / length)));
      this.text(tx('{0} 分', roll(WIN.scoreAt, WIN.scoreS, this.state.score)), 195, plateDrawn ? this.pageArt.faceMiddle('plate_score', plate.y, plate.w, plate.h) : plate.y + plate.h / 2, 26, C.ink, 'center', 800, plate.w - 30);
      // Mint reward pill (P07) right under the score: coins on top, the three-star chest below.
      const card = { x: b.x + 34, y: bottom - 280, w: 258, h: 66 }, coins = (this.settlement?.coinsGranted ?? 0) + this.doubledBonus, chest = this.settlement?.chest;
      if (!this.pageArt.nine(c, 'card_reward', card.x, card.y, card.w, card.h)) this.panel(card, '#bfdcbf', 24, '#8fbf94');
      this.pageArt.fit(c, 'icon_coin', card.x + 34, card.y + 22, 28, 28);
      this.text(coins ? tx('+{0} 金币', roll(WIN.coinsAt, WIN.coinsS, coins)) : tx('奖励已领取'), card.x + 56, card.y + 22, 19, C.ink, 'left', 800, card.w - 70);
      c.save(); if (!chest) c.globalAlpha = .55; this.pageArt.fit(c, 'icon_chest', card.x + 34, card.y + 47, 30, 24); c.restore();
      this.text(chest ? tx('三星宝箱：{0} ×{1}', this.inventoryName(chest.kind), chest.count) : stars === 3 ? tx('三星宝箱已领取') : tx('达到三星，可获得关卡宝箱'), card.x + 56, card.y + 47, 13, C.ink, 'left', 800, card.w - 70);
      const doubled = this.economy.doubledRuns.includes(this.settlement?.runId ?? ''), canDouble = !!this.settlement?.canDouble && !doubled;
      if (canDouble && !this.rewardBusy && this.adsOn) pill(3, 'btn_orange', this.noAds ? tx('免费 金币翻倍') : tx('看视频 金币翻倍'), 20, this.noAds ? undefined : 'icon_video');
      else if (this.adsOn || doubled) pill(3, 'btn_disabled', this.rewardBusy ? tx('正在领取…') : doubled ? tx('双倍已领取') : tx('本关奖励已领取'), 19);
      const last = LEVELS[LEVELS.length - 1].id === level.id;
      pill(0, 'btn_terracotta', last ? tx('查看通关地图') : tx('下一关'), 26, undefined, this.rewardBusy);
      round(1, 'icon_retry', this.rewardBusy);
      round(2, 'icon_map', this.rewardBusy);
      return;
    }
    this.drawNoRoom(b.y + 100);
    this.text(tx('剩余方块都没有可放位置'), 195, b.y + 168, 17, C.ink, 'center', 800, b.w - 30);
    goals.forEach((goal, i) => goalRow(goal, { x: b.x + 24, y: b.y + 190 + i * 40, w: 278, h: 36 }, goal.current >= goal.target));
    this.text(this.powerMessage || tx('腾出空间，继续本关'), 195, bottom - 238, 14, this.powerMessage ? C.warn : C.ink, 'center', 800, b.w - 30);
    const canRevive = this.powerUses.revive < 1 && !!this.powerEffect('revive');
    const reviveShown = this.adsOn || this.freeRevive;
    if (canRevive && !this.rewardBusy && reviveShown) pill(0, 'btn_orange', this.freeRevive ? tx('免费复活') : tx('看视频复活'), 24, this.freeRevive ? undefined : 'icon_video');
    else if (reviveShown) pill(0, 'btn_disabled', this.rewardBusy ? tx('正在打开视频…') : this.powerUses.revive >= 1 ? tx('复活已用完') : tx('本关无法复活'), 20);
    for (const [i, kind] of ['bomb', 'bulldozer'].entries()) {
      const tool = kind as DestructivePower, r = buttons[i + 3], stock = this.economy.inventory[tool];
      const enabled = !this.rewardBusy && !!this.powerEffect(tool);
      pill(i + 3, 'btn_cream', '', 16, undefined, !enabled);
      c.save(); if (!enabled) c.globalAlpha = .6;
      this.row(r.x + r.w / 2, this.pageArt.has('btn_cream') ? this.pageArt.faceMiddle('btn_cream', r.y, r.w, r.h) : r.y + r.h / 2,
        [{ icon: `icon_${tool}` as PageSprite, w: 40, h: 36 }, { lines: [{ text: tx(TOOL_NAMES[tool]), size: 15, color: C.ink }, { text: stock > 0 ? tx('使用 ×{0}', stock) : tx('获取'), size: 12, color: C.ink }] }], r.w - 14, 6);
      c.restore();
    }
    pill(1, 'btn_terracotta', tx('免费重试'), 22, undefined, this.rewardBusy);
    round(2, 'icon_map', this.rewardBusy);
  }
  // ---------- Home, check-in, stamina, shop (docs/SYSTEMS.md) ----------
  /**
   * A new install opens in the tutorial; when the birth month is still to be asked it is asked first, over the
   * tutorial board, and the tutorial starts once it is answered or skipped (user 2026-11-29: ask before the tutorial,
   * so ads and analytics follow the answer from the first move).
   */
  private get ageFirst() { return !!this.ageAsk && this.screen === 'game' && this.state.tutorial; }
  private get pageMode() {
    return this.ageFirst || this.overlay === 'checkin' || this.overlay === 'stamina' || this.overlay === 'shop' || this.overlay === 'tasks' || this.overlay === 'homeSettings' || this.overlay === 'language' || this.overlay === 'tuner' || this.overlay === 'adDiag' || this.overlay === 'yard' ||
      (this.screen === 'home' && !this.overlay);
  }
  private saveMeta(meta: MetaState) {
    this.meta = meta;
    try { this.options.onMetaChange?.(meta); } catch { /* Storage must not interrupt play. */ }
  }
  /** Stores the meta and says whether it could be (for writes that must not half happen). */
  private storeMeta(meta: MetaState) {
    this.meta = meta;
    try { this.options.onMetaChange?.(meta); return true; } catch { return false; }
  }
  /**
   * A reward or a coin spend that changes both the wallet and the meta (a claimed task or check-in, free coins, a
   * stamina refill, the starter pack): the wallet is stored first, and the meta (what was claimed or bought) only once it
   * is, so a wallet that storage refuses leaves both as they were and the reward can be claimed again (Codex review
   * 12-01, #12: a task stayed claimed on disk while its coins were lost).
   */
  private commitReward(meta: MetaState, economy: EconomyState) {
    const before = this.economy;
    if (!this.saveEconomy(economy)) { this.economy = before; this.notify(tx('暂时无法保存,请稍后再试')); this.feedback('tick'); return false; }
    this.saveMeta(meta);
    return true;
  }
  private refreshMeta() {
    const next = regenStamina(this.meta, Date.now());
    if (next !== this.meta) this.saveMeta(next);
  }
  /** Levels cost one stamina; at zero the stamina dialog opens instead. */
  private spendStamina() {
    if (this.options.staminaFree) return true;
    const next = useStamina(this.meta, Date.now());
    if (!next) { this.openPage('stamina'); this.notify(this.adsOn ? tx('体力不足,休息一下或看视频补充') : tx('体力不足,休息一下或用金币补满')); return false; }
    this.saveMeta(next);
    return true;
  }
  private goHome() {
    this.stopAutoplay();
    this.stopRotation(); this.pointerCancel(); this.postponeGuide();
    this.screen = 'home'; this.overlay = null; this.leaveConfirm = false; this.toast.at = 0;
    this.yardHintFrom = 0;
    this.saveRun();
    const today = dayKey(Date.now());
    if (this.meta.lastHomeDate !== today) {
      this.saveMeta({ ...this.meta, lastHomeDate: today });
      if (!checkinStatus(this.meta, Date.now()).claimedToday) this.overlay = 'checkin';
    }
    this.announce(tx('主页。可以闯关、无尽挑战、签到、进入商城和排行榜。'));
    this.invalidate();
  }
  /** `from`: where the shop was opened (shop_open source): the yard's 'not enough coins', else the home or game screen. */
  private openPage(overlay: 'checkin' | 'stamina' | 'shop' | 'tasks' | 'homeSettings' | 'language' | 'tuner' | 'adDiag', from?: string) {
    this.stopRotation(); this.pointerCancel(); this.overlay = overlay; this.toast.at = 0;
    if (overlay === 'shop') {
      this.refreshStore(); this.track('shop_open', { source: from ?? this.screen }); this.shopScroll = 0;
      // From the yard's 「前往」: straight to the coin packs, and back to the yard after (Codex QA 12-02).
      this.shopFromYard = from === 'yard';
      if (this.shopFromYard) this.shopTab = 'coins';
    }
    // Checked in today before the check-in task was counted (an update during the day): it counts now.
    if (overlay === 'tasks' && checkinStatus(this.meta, Date.now()).claimedToday) this.noteTask('checkin');
    this.invalidate();
  }
  /** Loads prices once (retrying after a failure) and grants anything paid but not yet delivered. */
  private refreshStore() {
    const billing = this.options.billing;
    if (!billing || this.disposed) return;
    if (this.storeStatus === 'idle' || this.storeStatus === 'failed') {
      this.storeStatus = 'loading';
      billing.prices().then(prices => { this.storePrices = prices; this.storeStatus = 'ready'; }, () => { this.storeStatus = 'failed'; })
        .finally(() => { if (!this.disposed) this.invalidate(); });
    }
    void this.reconcilePurchases();
  }
  private async reconcilePurchases() {
    const billing = this.options.billing;
    if (!billing || this.disposed) return;
    // Asked while a check runs (back in the app, a follow-up after a purchase): one more check follows, so each request
    // sees Play as it is after the request was made.
    if (this.reconciling) { this.reconcileAgain = true; return; }
    this.reconciling = true;
    try {
      do {
        this.reconcileAgain = false;
        let owned: Purchase[];
        try { owned = await billing.owned(); } catch { continue; /* Store unreachable: the next visit, return or follow-up asks again. */ }
        for (const purchase of owned) {
          if (purchase.state !== 'purchased' || this.disposed) continue;
          // Finish only after the grant is saved; a failure leaves it for the next check (the token guards a re-grant).
          if (this.deliver(purchase)) await this.finishPurchase(billing, purchase);
        }
        if (billing.authoritative && !this.disposed) this.checkNoAdsRefund(owned);
      } while (this.reconcileAgain && !this.disposed);
    } finally { this.reconciling = false; }
  }
  /** No Ads refunded or revoked in Play (purchases.ts checkNoAds): taken back once confirmed; rewarded videos return. */
  private checkNoAdsRefund(owned: Purchase[]) {
    const next = checkNoAds(this.economy, owned, Date.now());
    if (!next) return;
    const before = this.economy;
    if (!this.saveEconomy(next.economy)) { this.economy = before; return; }
    if (next.revoked) { this.track('purchase_revoked', { product_id: 'no_ads' }); this.invalidate(); }
  }
  /**
   * After a purchase that was not delivered, owned purchases are asked again for a while. Play 505 on a Redmi: paid,
   * then answered USER_CANCELED on the way back from Play's purchase-verification settings; Play listed the order
   * seconds later. A real cancel lists nothing and a pending payment is not granted, so these checks pay nothing then.
   */
  private checkPurchasesSoon() {
    this.purchaseChecks.forEach(clearTimeout);
    this.purchaseChecks = (this.options.purchaseChecksMs ?? PURCHASE_CHECKS_MS).map(ms => setTimeout(() => void this.reconcilePurchases(), ms));
  }
  /**
   * Grants a completed purchase and saves it. True when the order may be finished: its grant is on disk now, or was
   * before (the token is in the ledger). A grant storage refuses is taken back, so the order stays open in Play and
   * the next check of owned purchases grants it once (a consumed order with nothing saved would be lost).
   */
  private deliver(purchase: Purchase, buying = false) {
    const def = productDef(purchase.productId);
    if (!def || this.disposed || purchase.state !== 'purchased') return false;
    const granted = grantPurchase(this.economy, purchase);
    if (!granted) {
      if (!hasPurchase(this.economy, purchase.token)) return false;
      // Play lists No Ads as owned on an order the ledger knows (recorded before 1.0.3, or listed again after a revoke).
      const back = def.id === 'no_ads' ? restoreNoAds(this.economy) : null;
      if (back && !this.saveEconomy(back)) return false;
      // Granted before and still unfinished in Play: on record as open (saved) before it is finished, so a failed
      // finish can never let it age out of the ledger (orders granted by 0.9.1 or earlier were never marked open), and
      // with its product (granted before 1.0.3), so a restore of an older copy can still grant it (Codex review #4).
      const reopened = reopenPurchase(this.economy, purchase.token, def.id, def.consumable || !purchase.acknowledged);
      if (reopened) { const before = this.economy; if (!this.saveEconomy(reopened)) { this.economy = before; return false; } }
      return true;
    }
    const before = this.economy;
    if (!this.saveEconomy(granted)) {
      this.economy = before;
      if (buying) this.notify(tx('暂时无法保存,购买稍后自动到账'));
      return false;
    }
    // No Ads Play hands back again after its order aged out of the ledger: recorded quietly.
    if (def.id === 'no_ads' && before.purchases.noAds) return true;
    // Saved: nothing after this may keep the order from being finished.
    try {
      this.track('purchase_granted', { product_id: def.id });
      this.sound.win(); this.feedback('win');
      this.notify(def.id === 'no_ads' ? tx('已去除广告,看视频的奖励直接领取') : tx('购买成功:{0}', this.rewardText({ ...(def.coins ? { coins: def.coins } : {}), ...def.items }, 1)));
    } catch { /* Sound or speech unavailable. */ }
    return true;
  }
  /** Consumes or acknowledges a granted order; done, it is closed in the ledger. A failure keeps it open for the next check. */
  private async finishPurchase(billing: BillingGateway, purchase: Purchase) {
    if (!(await billing.finish(purchase).then(() => true, () => false)) || this.disposed) return;
    const closed = closePurchase(this.economy, purchase.token);
    if (closed) this.saveEconomy(closed);
  }
  private async buyProduct(id: ProductId) {
    const billing = this.options.billing;
    const free = this.previewing;
    if (!billing || this.buying || (!this.storePrices[id] && !free)) { if (billing && !this.storePrices[id]) this.notify(tx('暂不可购买,请稍后再试')); return; }
    if ((id === 'super_pack' && this.economy.purchases.superPack) || (id === 'no_ads' && this.noAds)) return;
    this.buying = true; this.invalidate();
    try {
      const result = await billing.buy(id);
      if (result.status === 'purchased') {
        if (this.deliver(result.purchase, true)) await this.finishPurchase(billing, result.purchase);
      } else {
        if (result.status === 'pending') this.notify(tx('付款处理中,完成后自动到账'));
        else if (result.status === 'unavailable') this.notify(tx('暂不可购买,请稍后再试'));
        this.checkPurchasesSoon();
      }
    } finally { this.buying = false; this.invalidate(); }
  }
  /**
   * The birth-month question (coordinator #26; Play's neutral age screen): no year or month is picked to begin with,
   * nothing says what any age leads to, and it can be skipped. Decade, then year, then month, then confirm.
   */
  private drawAgeAsk() {
    if (!this.ageAsk) return;
    const c = this.ctx;
    // Over whatever is under it (the tutorial board, the daily check-in): dimmed, so only this sheet takes taps.
    this.dim();
    const b = this.sheetRect(372);
    this.drawSheet(b);
    this.hitsFloor = this.hits.length;
    this.plaque(tx('你的年龄'), 195, b.y + 4, 250);
    this.text(tx('请选择你的年龄段'), 195, b.y + 70, 16, C.ink, 'center', 800, b.w - 40);
    // Neutral: three buttons of one size and colour, none picked, no skip; nothing says what an answer leads to.
    ([['age:under13', tx('12 岁及以下')], ['age:teen', tx('13–17 岁')], ['age:adult', tx('18 岁及以上')]] as const).forEach(([id, label], i) => {
      const r = { x: b.x + 36, y: b.y + 110 + i * 74, w: b.w - 72, h: 58 };
      this.hit(id, r);
      c.save(); this.pressScale(id, r); this.pageButton(null, 'btn_cream', r, label, 20); c.restore();
    });
  }
  private ageAction(id: string) {
    const gate = this.options.ageGate, band = ({ 'age:under13': 'under13', 'age:teen': 'teen', 'age:adult': 'adult' } as const)[id as 'age:teen'];
    if (!gate || !this.ageAsk || !band) return;
    this.ageAsk = false;
    try { gate.answer(band); } catch { /* asked again next launch */ }
    this.adsChanged();
    // Answered over the tutorial: it starts now (measured only if the answer allows it).
    if (this.screen === 'game' && this.state.tutorial && this.state.moves === 0) { this.track('tutorial_begin'); this.postponeGuide(); }
    this.invalidate();
  }

  private get cloudOffer() { try { return this.options.cloudSave?.state().offer ?? null; } catch { return null; } }
  /** A cloud save further along than this phone, or with a wallet uploading would lose (src/services/cloud-save.ts decide()): restore it, or keep this phone's. */
  private drawCloudOffer() {
    const offer = this.cloudOffer, c = this.ctx;
    if (!offer) return;
    const b = this.sheetRect(360);
    this.drawSheet(b);
    this.hitsFloor = this.hits.length;
    this.plaque(tx('发现云存档'), 195, b.y + 4, 230);
    const paragraphs = [offer.kind === 'differs' ? tx('云存档和这台手机的记录不同。云存档：已通关 {0} 关，{1} 金币；本机：已通关 {2} 关，{3} 金币。', offer.levels, offer.coins, offer.local.levels, offer.local.coins) : tx('云存档的进度更多：已通关 {0} 关，{1} 金币。', offer.levels, offer.coins), tx('恢复后，这台手机上的进度会被云存档替换；保留本机进度则会用这台手机的进度覆盖云存档。')];
    const room = b.h - 64 - 150, width = b.w - 52;
    let size = 16, lines = paragraphs.map(text => this.wrapLines(text, width, size, 800));
    while (size > 12 && lines.flat().length * size * 1.45 + 10 > room) { size--; lines = paragraphs.map(text => this.wrapLines(text, width, size, 800)); }
    let y = b.y + 52 + (room - lines.flat().length * size * 1.45 - 10) / 2 + size * .7;
    for (const paragraph of lines) { for (const line of paragraph) { this.text(line, 195, y, size, C.ink, 'center', 800, width); y += size * 1.45; } y += 10; }
    const restore = { x: b.x + 30, y: b.y + b.h - 140, w: b.w - 60, h: 56 }, keep = { x: b.x + 30, y: b.y + b.h - 74, w: b.w - 60, h: 52 };
    this.hit('cloudRestore', restore); this.hit('cloudKeep', keep);
    c.save(); this.pressScale('cloudRestore', restore); this.pageButton(null, 'btn_terracotta', restore, tx('恢复云存档'), 22); c.restore();
    c.save(); this.pressScale('cloudKeep', keep); this.pageButton(null, 'btn_mint', keep, tx('保留本机进度'), 20); c.restore();
  }
  private get previewing() { try { return !!this.options.paidPreview?.active(); } catch { return false; } }
  /** Into the free preview (GameOptions.paidPreview): the real save waits aside, the store's items are free from now on. */
  private startPaidPreview() {
    const preview = this.options.paidPreview;
    this.previewAsk = false;
    if (!preview || this.previewing) { this.invalidate(); return; }
    try { preview.enter(); } catch { this.notify(tx('暂不可用')); this.invalidate(); return; }
    // The temporary save offers the new-player Super Pack whatever the real save's age.
    this.saveMeta({ ...this.meta, firstSeenAt: Date.now() });
    this.storeStatus = 'idle'; this.refreshStore();
    this.notify(tx('已进入预览：购买不扣费'));
    this.invalidate();
  }
  private hit(id: string, rect: Rect) { this.hits.push({ id, rect }); }
  private hitAt(p: { x: number; y: number }) {
    for (let i = this.hits.length - 1; i >= this.hitsFloor; i--) if (within(p, this.hits[i].rect)) return this.hits[i].id;
    return null;
  }
  private pageDown(p: { x: number; y: number }) {
    this.pageDrag = this.overlay === 'shop' && !this.previewAsk && p.y > this.shopView().y ? { y: p.y, scroll: this.shopScroll, moved: false } : null;
    this.pressedHit = this.hitAt(p);
    this.pendingButton = this.pressedHit ? 99 : -1;
    this.invalidate();
  }
  private pageUp(p: { x: number; y: number }) {
    const dragged = this.pageDrag?.moved;
    this.pageDrag = null;
    if (dragged) { this.pressedHit = null; this.pendingButton = -1; this.invalidate(); return; }
    const id = this.pressedHit;
    this.pressedHit = null; this.pendingButton = -1;
    if (id && this.hitAt(p) === id) void this.pageAction(id);
    this.invalidate();
  }
  private async pageAction(id: string) {
    const now = Date.now();
    if (id === 'close' && this.overlay === 'yard') { if (this.yardPage.back()) this.overlay = null; this.invalidate(); return; }
    if (id === 'close' && this.overlay === 'shop' && this.shopFromYard) { this.closeShopToYard(); this.invalidate(); return; }
    if (id === 'close') { this.overlay = this.overlay === 'language' ? 'homeSettings' : null; this.invalidate(); return; }
    if (id === 'yard') { this.openYard(); return; }
    if (id.startsWith('yard:')) { this.yardAction(id.slice(5)); return; }
    if (id === 'language') { this.openPage('language'); return; }
    if (id === 'privacy') { try { await this.options.privacy?.show(); } catch { /* Form unavailable offline. */ } this.adsChanged(); return; }
    if (id === 'policy') { const url = this.options.privacyPolicyUrl && policyPageFor(getLocale(), this.options.privacyPolicyUrl, this.options.privacyPolicyUrlZh); try { if (url) this.options.openUrl?.(url); } catch { /* No browser. */ } return; }
    if (id === 'adDiag') { this.openPage('adDiag'); return; }
    if (id.startsWith('diag:')) { await this.adDiagnosticsAction(id.slice(5)); return; }
    if (id.startsWith('lang:')) { this.changeLocale(id.slice(5)); return; }
    // "闯关" opens level select; its big button continues (free when resuming) or starts the next level (costs stamina).
    if (id === 'play') { this.openLevels(); return; }
    if (id === 'endless') {
      this.screen = 'game'; this.overlay = null;
      if (this.state.mode === 'level') this.returnToEndless();
      this.postponeGuide(); this.invalidate(); return;
    }
    if (id === 'levels') { this.openLevels(); return; }
    if (id === 'rank') { this.openRanking(); return; }
    if (id === 'checkin' || id === 'stamina' || id === 'shop' || id === 'tasks' || id === 'homeSettings') { this.openPage(id); return; }
    if (id.startsWith('task:')) { await this.taskAction(Number(id.slice(5))); return; }
    if (id.startsWith('taskTriple:')) { await this.taskAction(Number(id.slice(11)), true); return; }
    if (id === 'tab:boosters' || id === 'tab:coins') { this.shopTab = id === 'tab:coins' ? 'coins' : 'boosters'; this.shopScroll = 0; this.invalidate(); return; }
    if (id.startsWith('iap:')) { if (onSale(id.slice(4))) void this.buyProduct(id.slice(4) as ProductId); return; }
    if (id === 'restore') { this.refreshStore(); this.notify(tx('正在恢复购买…')); return; }
    if (id.startsWith('age')) { this.ageAction(id); return; }
    if (id === 'cloudRestore') { this.options.cloudSave?.acceptOffer(); return; }
    if (id === 'cloudKeep') { void this.options.cloudSave?.declineOffer().then(() => this.invalidate()); this.invalidate(); return; }
    if (id === 'cloud') {
      const cloud = this.options.cloudSave;
      if (!cloud || cloud.state().busy) return;
      if (!cloud.state().signedIn) { const ok = await cloud.signIn(); this.notify(ok ? tx('已登录，云存档已开启') : tx('未能登录 Google Play 游戏')); }
      else this.notify(await cloud.syncNow() ? tx('已同步到云存档') : tx('暂时无法同步，稍后再试'));
      this.invalidate(); return;
    }
    if (id === 'previewAsk' || id === 'previewCancel') { this.previewAsk = id === 'previewAsk'; this.invalidate(); return; }
    if (id === 'previewStart') { this.startPaidPreview(); return; }
    if (id === 'previewExit') { try { this.options.paidPreview?.exit(); } catch { /* Stays in the preview. */ } return; }
    if (id === 'tuner') { this.tunerLevel = Math.max(0, LEVELS.findIndex(level => level.id === this.state.level?.id)); this.tunerView = 'level'; this.openPage('tuner'); return; }
    if (this.overlay === 'tuner') { this.tunerAction(id); return; }
    if (id === 'sound') { this.toggleSound(); return; }
    if (id === 'vibe') { this.toggleVibration(); this.feedback('place'); return; }
    if (id === 'stats') {
      const setting = this.options.analyticsSetting;
      try { if (setting) { const on = !setting.on(); setting.set(on); this.announce(on ? tx('数据统计已开启') : tx('数据统计已关闭')); } } catch { /* Settings stay. */ }
      this.sound.button(); this.invalidate(); return;
    }
    if (id === 'claim' || id === 'claimDouble') {
      if (this.rewardBusy) return;
      if (id === 'claimDouble') {
        this.rewardBusy = true;
        const result = await this.requestReward('checkinDouble');
        this.rewardBusy = false;
        if (result !== 'completed') { this.notify(result === 'unavailable' ? tx('视频暂不可用,可以先普通签到') : tx('视频未看完,没有发放奖励')); return; }
      }
      const claimed = claimCheckin(this.meta, this.economy, Date.now(), id === 'claimDouble');
      if (!claimed) return;
      if (!this.commitReward(claimed.meta, claimed.economy)) return;
      this.noteTask('checkin');
      if (id === 'claimDouble') this.rewardGranted('checkinDouble');
      this.sound.win(); this.feedback('win');
      this.notify(tx('签到成功:{0}', this.rewardText(CHECKIN_REWARDS[claimed.index], id === 'claimDouble' ? 2 : 1)));
      return;
    }
    if (id === 'staminaAd') {
      if (this.rewardBusy) return;
      this.rewardBusy = true;
      const result = await this.requestReward('stamina');
      this.rewardBusy = false;
      if (result !== 'completed') { this.notify(result === 'unavailable' ? tx('视频暂不可用') : tx('视频未看完,没有发放体力')); return; }
      this.saveMeta(addStamina(this.meta, 1, Date.now())); this.rewardGranted('stamina'); this.sound.button(); this.notify(tx('体力 +1'));
      return;
    }
    if (id === 'staminaBuy') {
      const done = refillStamina(this.meta, this.economy, now);
      if (!done) { this.notify(this.meta.stamina >= STAMINA_MAX ? tx('体力已经是满的') : tx('金币不足')); this.feedback('tick'); return; }
      if (!this.commitReward(done.meta, done.economy)) return;
      this.sound.win(); this.notify(tx('体力已补满'));
      return;
    }
    if (id.startsWith('buy:')) {
      const kind = id.slice(4) as InventoryKind, next = purchaseInventory(this.economy, kind);
      if (!next) { this.notify(tx('金币不足')); this.feedback('tick'); return; }
      this.saveEconomy(next); this.sound.button(); this.notify(tx('已购买 {0}×1,现有 {1} 个', tx(TOOL_NAMES[kind]), next.inventory[kind]));
      return;
    }
    if (id === 'pack') {
      const done = buyPack(this.meta, this.economy, now);
      if (!done) { this.notify(this.meta.packBought ? tx('新手礼包已经买过了') : tx('金币不足')); this.feedback('tick'); return; }
      if (!this.commitReward(done.meta, done.economy)) return;
      this.sound.win(); this.notify(tx('已购买新手礼包:{0}', this.rewardText(PACK_CONTENTS)));
      return;
    }
    if (id === 'free') {
      if (this.rewardBusy || freeCoinsLeft(this.meta, now) <= 0) { this.notify(tx('今天的免费金币已领完,明天再来')); return; }
      this.rewardBusy = true;
      const result = await this.requestReward('freeCoins');
      this.rewardBusy = false;
      if (result !== 'completed') { this.notify(result === 'unavailable' ? tx('视频暂不可用') : tx('视频未看完,没有发放金币')); return; }
      const done = claimFreeCoins(this.meta, this.economy, Date.now());
      if (done && this.commitReward(done.meta, done.economy)) { this.rewardGranted('freeCoins'); this.sound.win(); this.notify(tx('金币 +{0}', FREE_COINS)); }
    }
  }
  /** A task row's buttons: claim its coins when done (×3 after a rewarded video), otherwise go where it can be played. */
  private async taskAction(index: number, triple = false) {
    const day = this.tasksToday(), def = tasksFor(day.date)[index];
    if (!def || day.claimed[index] || this.rewardBusy) return;
    const started = claimTask(day, index);
    if (started) {
      if (triple) {
        this.rewardBusy = true; this.invalidate();
        const result = await this.requestReward('taskTriple');
        this.rewardBusy = false; this.invalidate();
        if (result !== 'completed') { this.notify(result === 'unavailable' ? tx('视频暂不可用') : tx('视频未看完,没有发放奖励')); return; }
      }
      // Asked again after the video, of the task it was started for (its day and index): it pays once, also when the video
      // ran past midnight (Codex review 12-01, #13: the new day's task of the same index was asked, not done, nothing paid).
      // The stored day is that day until something today rewrites it; if it was, the video still pays what it started for.
      const stored = this.meta.tasks.date === day.date ? this.meta.tasks : null;
      const claimed = stored ? claimTask(stored, index) : started;
      if (!claimed) return;
      const times = triple ? TASK_VIDEO_TIMES : 1, paid = applyReward(this.meta, this.economy, { coins: claimed.coins }, Date.now(), times);
      if (!this.commitReward({ ...paid.meta, tasks: stored ? claimed.day : this.meta.tasks }, paid.economy)) return;
      if (triple) this.rewardGranted('taskTriple');
      this.sound.win(); this.feedback('win'); this.notify(tx('金币 +{0}', claimed.coins * times)); return;
    }
    // Not done yet: the check-in task opens the check-in, endless scores go to Endless, everything else to the level map.
    if (def.kind === 'checkin') { this.openPage('checkin'); return; }
    this.overlay = null;
    if (def.kind === 'endless') void this.pageAction('endless'); else this.openLevels();
  }
  /**
   * Daily tasks (Q04): the arch scene with today's count, then one card per task — done ones first — with icon,
   * name and progress bar in the middle, the coins on offer and Claim / Go.
   */
  private drawTasks(now: number) {
    const c = this.ctx, top = this.safeTop, day = this.tasksToday(), defs = tasksFor(day.date), done = day.claimed.filter(Boolean).length;
    this.pageBg();
    this.backButton();
    this.pageTitle(tx('每日任务'), top + 18);
    // Resets at local midnight.
    const midnight = new Date(now); midnight.setHours(24, 0, 0, 0);
    const left = Math.max(0, midnight.getTime() - now), hh = Math.floor(left / 3600000), mm = Math.floor(left / 60000) % 60, ss = Math.floor(left / 1000) % 60;
    const timer = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    const pill = { x: 105, y: top + 46, w: 180, h: 30 };
    const pillDrawn = this.pageArt.nine(c, 'pill_timer', pill.x, pill.y, pill.w, pill.h);
    if (!pillDrawn) this.panel(pill, '#f6d6cd', 15);
    this.row(pill.x + pill.w / 2, pillDrawn ? this.pageArt.faceMiddle('pill_timer', pill.y, pill.w, pill.h) : pill.y + pill.h / 2, [{ icon: 'icon_clock', w: 18, h: 18 }, { lines: [{ text: tx('{0} 后刷新', timer), size: 14, color: C.ink }] }], pill.w - 20, 6);
    const sceneTop = top + 82, cardH = 86, gap = 8, bottom = this.logicalH - this.safeBottom;
    const cardsTop = Math.max(sceneTop + 8, bottom - defs.length * (cardH + gap));
    // The arch scene and today's count fill what the cards leave; on short screens only the count stays.
    const plate = { x: 95, y: cardsTop - 52, w: 200, h: 40 };
    const stageH = plate.y - sceneTop + 14;
    if (stageH >= 90) this.pageArt.fit(c, 'tasks_scene', 195, sceneTop + stageH / 2, 380, stageH);
    if (plate.y >= sceneTop) {
      const plateDrawn = this.pageArt.nine(c, 'chip', plate.x, plate.y, plate.w, plate.h);
      if (!plateDrawn) this.panel(plate, '#fbe7d4', 20, '#d9b59b');
      this.text(tx('今日已完成 {0}/{1}', done, defs.length), 195, plateDrawn ? this.pageArt.faceMiddle('chip', plate.y, plate.w, plate.h) : plate.y + plate.h / 2, 17, C.ink, 'center', 800, plate.w - 24);
    }
    const icons: Record<TaskKind, PageSprite> = { games: 'icon_task_lines', place: 'icon_task_lines', lines: 'goal_lines', double: 'goal_lines', score: 'icon_crown', checkin: 'icon_checkin',
      wins: 'icon_task_win', stars3: 'goal_star', booster: 'icon_task_booster', combo: 'goal_combo', endless: 'icon_task_win' };
    taskOrder(day).forEach((i, row) => {
      const def = defs[i], r = { x: 8, y: cardsTop + row * (cardH + gap), w: 374, h: cardH }, cy = r.y + r.h / 2;
      const progress = day.progress[i], complete = progress >= def.target, claimed = day.claimed[i];
      if (!this.pageArt.nine(c, 'card_task', r.x, r.y, r.w, r.h)) this.panel(r, '#fbe7d4', 24, '#d9b59b');
      this.pageArt.fit(c, icons[def.kind], r.x + 56, cy, 80, 60);
      this.line(r.x + 112, r.y + 14, r.x + 112, r.y + r.h - 14, C.rule, 2);
      // Name and bar centred between the divider and the coins column, the name on the +50 chip's middle line. Done and not yet claimed (ads on), Claim and Claim ×3 (video)
      // take the progress bar's row, so the name keeps to two lines. One line at 17, else two at 15, else three at 13
      // (long Russian and German names).
      const chip = { x: r.x + r.w - 96, y: r.y + 10, w: 86, h: 28 };
      const chipFace = this.pageArt.has('chip') ? this.pageArt.faceMiddle('chip', chip.y, chip.w, chip.h) : chip.y + chip.h / 2;
      const offer = complete && !claimed && this.adsOn, most = offer ? 2 : 3, top = chipFace;
      const mid = r.x + 196, label = tx(def.label, def.target);
      const [size, name] = ([17, 15, 13] as const).map(px => [px, this.wrapLines(label, 148, px, 800)] as const).find(([px, lines]) => lines.length <= Math.min(most, px === 17 ? 1 : px === 15 ? 2 : 3))
        ?? [13, this.wrapLines(label, 148, 13, 800).slice(0, most)];
      name.forEach((line, k) => this.text(line, mid, top + (k - (name.length - 1) / 2) * (size + 1), size, C.ink, 'center', 800, 150));
      if (!offer) {
        const bar = { x: mid - 71, y: r.y + 50, w: 142, h: 24 };
        if (!this.pageArt.nine(c, 'bar_task_track', bar.x, bar.y, bar.w, bar.h)) this.panel(bar, '#efd7c2', 12);
        const k = Math.min(1, progress / def.target);
        if (k > 0 && !this.pageArt.nine(c, 'bar_task_fill', bar.x, bar.y, Math.max(bar.h, bar.w * k), bar.h)) this.panel({ ...bar, w: Math.max(bar.h, bar.w * k) }, '#5b9a3a', 12);
        this.text(`${Math.min(progress, def.target)}/${def.target}`, bar.x + bar.w / 2, bar.y + bar.h / 2, 13, k > .5 ? C.cream : C.ink, 'center', 800);
      }
      // Coins on offer in a small cream chip, the button under it.
      if (!this.pageArt.nine(c, 'chip', chip.x, chip.y, chip.w, chip.h)) this.panel(chip, '#fbe7d4', 14);
      this.row(chip.x + chip.w / 2, chipFace, [{ icon: 'icon_coin', w: 22, h: 22 }, { lines: [{ text: `+${TASK_COINS}`, size: 15, color: C.ink }] }], chip.w - 12, 5);
      const button = { x: r.x + r.w - 98, y: r.y + 42, w: 90, h: 38 };
      if (claimed) { this.pageArt.fit(c, 'stamp_check', button.x + button.w / 2, button.y + button.h / 2, 34, 34); return; }
      if (offer) {
        this.pageButton(`task:${i}`, 'btn_terracotta', { x: r.x + 120, y: r.y + 44, w: 96, h: 36 }, tx('领取'), 15);
        this.pageButton(`taskTriple:${i}`, this.rewardBusy ? 'btn_disabled' : 'btn_orange', { x: r.x + 222, y: r.y + 44, w: 144, h: 36 },
          this.noAds ? tx('免费3倍') : tx('3倍领取'), 15, this.noAds || this.rewardBusy ? undefined : 'icon_video');
        return;
      }
      this.pageButton(`task:${i}`, complete ? 'btn_terracotta' : 'btn_mint', button, complete ? tx('领取') : tx('去完成'), 16);
    });
    if (this.overlay === 'tasks' && this.homeTimer === null) this.homeTimer = setTimeout(() => { this.homeTimer = null; this.invalidate(); }, 1000);
  }
  private rewardText(reward: Reward, times = 1) {
    const names: Record<string, string> = { coins: tx('金币'), stamina: tx('体力'), ...Object.fromEntries(Object.entries(TOOL_NAMES).map(([k, v]) => [k, tx(v)])) };
    return Object.entries(reward).map(([k, v]) => `${names[k]}×${(v ?? 0) * times}`).join(' ');
  }

  // ---------- page drawing helpers ----------
  /** Game page (B_game): apricot with the arch, lantern and tree along the top; extra height shows more plain apricot below. */
  private paintGameBg() {
    const c = this.ctx, left = -this.offsetX / this.scale, w = this.width / this.scale;
    c.fillStyle = '#ebc5af'; c.fillRect(left, 0, w, this.logicalH);
    const art = this.pageArt.size('bg_game'), k = Math.max(w / art.w, this.logicalH / art.h);
    if (!this.pageArt.draw(c, 'bg_game', left + (w - art.w * k) / 2, 0, art.w * k, art.h * k)) this.assets.background(c, left, 0, w, this.logicalH);
  }
  /**
   * The page behind the game. Painted once per size into a still layer (repainting the full-screen picture and the
   * board's 64 wells each frame was most of a frame on phones); while the board rests the same image holds the tray too.
   */
  private gameBg(now: number) {
    const box = { x: -this.offsetX / this.scale, y: 0, w: this.width / this.scale, h: this.logicalH };
    this.trayInScene = false;
    if (!this.stillBg.enabled || !this.pageArt.has('bg_game')) { this.paintGameBg(); return; }
    const m = this.ctx.getTransform(), shift = this.boardShift(now), b = this.board, tray = this.pageArt.has('board_frame') && this.pageArt.has('cell_empty');
    const bg = (ctx: CanvasRenderingContext2D) => this.paintOn(ctx, () => this.paintGameBg());
    if (!shift.x && !shift.y && tray && this.stillScene.draw(this.ctx, `scene|${b.x}|${b.y}|${b.w}`, m, box, ctx => this.paintOn(ctx, () => { this.paintGameBg(); this.paintTray(); }))) {
      this.trayInScene = true;
      // The layers for a moving board are painted now, while the board is still, not on the first landing.
      this.stillBg.prepare('bg', m, box, bg);
      this.stillBoard.prepare(`board|${b.x}|${b.y}|${b.w}`, m, this.trayBox(), ctx => this.paintOn(ctx, () => this.paintTray()));
      return;
    }
    if (!this.stillBg.draw(this.ctx, 'bg', m, box, bg)) this.paintGameBg();
  }
  private pageBg() {
    const c = this.ctx, left = -this.offsetX / this.scale, w = this.width / this.scale, h = this.logicalH;
    c.fillStyle = '#ebc5af'; c.fillRect(left, 0, w, h);
    const art = this.pageArt.size('bg'), k = Math.max(w / art.w, h / art.h);
    this.pageArt.draw(c, 'bg', left + (w - art.w * k) / 2, (h - art.h * k) / 2, art.w * k, art.h * k);
  }
  private dim() {
    const c = this.ctx; c.fillStyle = '#5d312066';
    c.fillRect(-this.offsetX / this.scale, 0, this.width / this.scale, this.logicalH);
    this.hitsFloor = this.hits.length;
  }
  /** Bold page text: no outline (user rule); light words get a soft warm drop shadow for legibility on clay. */
  private outlined(text: string, x: number, y: number, size: number, color = C.ink, align: CanvasTextAlign = 'center', maxWidth?: number) {
    const c = this.ctx;
    c.save();
    const room = this.fitFont(text, 800, size, x, align, maxWidth);
    c.textAlign = align; x = this.inkX(text, x, align, room); y = this.inkY(text, y);
    // Dark ink needs no shadow; cream words on clay buttons get a soft warm-brown one, baked once (pages scroll).
    const blur = Math.max(2, size * .1), drop = Math.max(1, size * .05);
    if (color !== C.ink && this.sprites.enabled && typeof c.measureText === 'function') {
      const w = Math.min(room ?? Infinity, c.measureText(text).width) + 4, top = size * 1.25, h = size * 1.75;
      const left = align === 'center' ? x - w / 2 : align === 'right' || align === 'end' ? x - w + 2 : x - 2;
      const font = c.font, baseline = c.textBaseline, at = x - left;
      this.baked(`words|${text}|${font}|${align}|${baseline}|${color}|${room ?? 0}`, left, y - top, w, h, this.px(blur + drop) + 1, () => {
        const g = this.ctx; g.font = font; g.textAlign = align; g.textBaseline = baseline;
        g.shadowColor = '#5a332266'; g.shadowBlur = blur; g.shadowOffsetY = drop; g.fillStyle = color;
        this.fillWords(g, text, at, top, room, 800, size);
      }, w, h, true);
      c.restore(); return;
    }
    if (color !== C.ink) { c.shadowColor = '#5a332266'; c.shadowBlur = blur; c.shadowOffsetY = drop; }
    c.fillStyle = color;
    this.fillWords(c, text, x, y, room, 800, size);
    c.restore();
  }
  private pressScale(id: string, r: Rect) {
    if (this.pressedHit !== id) return;
    const c = this.ctx, cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    c.translate(cx, cy); c.scale(.95, .95); c.translate(-cx, -cy);
  }
  /** Nine-slice button with centred label; `id` null draws without a tap target. */
  private pageButton(id: string | null, sprite: ButtonArt, r: Rect, label: string, size = 22, icon?: PageSprite) {
    const c = this.ctx, ink = BUTTON_INK[sprite];
    if (id) this.hit(id, r);
    c.save(); if (id) this.pressScale(id, r);
    const drawn = this.pageArt.nine(c, sprite, r.x, r.y, r.w, r.h);
    if (!drawn) this.panel(r, BUTTON_FILL[sprite], r.h / 2);
    // Clay slabs carry a thicker lower lip: the label sits on the middle of the face above it (src/ui/page-faces.ts).
    const cy = drawn ? this.pageArt.faceMiddle(sprite, r.y, r.w, r.h) : r.y + r.h / 2;
    // Cream words on the saturated clay (terracotta, orange) reach 3:1 at most, so they are large words, 19 px bold or
    // more (studio contrast gate: 4.5:1, or 3:1 for large words; 2026-11-29). Too long for one line: two lines.
    if (label && SATURATED.has(sprite)) size = Math.max(size, LARGE_WORDS);
    // Large words get the button's width nearly to its rounded ends; a single word still too long loses the icon
    // before it would shrink.
    const saturated = SATURATED.has(sprite), margin = saturated ? 16 : 30;
    c.font = `800 ${size}px ${FONT}`;
    const advance = (text: string) => typeof c.measureText === 'function' ? c.measureText(text).width : text.length * size;
    let room = icon ? r.w - margin - size * 2.25 : r.w - margin;
    const single = saturated && !!label && !/\s/.test(label.trim());
    if (icon && single && advance(label) > room) { icon = undefined; room = r.w - margin; }
    // Too long at the asked size: the largest size down to large words that fits on one line, else on two lines.
    let words = [label];
    if (saturated && label && advance(label) > room) {
      const at = (s: number) => { c.font = `800 ${s}px ${FONT}`; return typeof c.measureText === 'function' ? c.measureText(label).width : label.length * s; };
      const fits = (s: number) => at(s) <= (icon ? r.w - margin - s * 2.25 : r.w - margin);
      let one = 0, two = 0;
      for (let s = size; s >= LARGE_WORDS && !one; s--) if (fits(s)) one = s;
      if (!one) for (let s = size; s >= LARGE_WORDS && !two; s--) if (s * 2.3 <= r.h * .82 && this.wrapLines(label, icon ? r.w - margin - s * 2.25 : r.w - margin, s, 800).length === 2) two = s;
      if (one) size = one;
      else if (two) { size = two; words = this.wrapLines(label, icon ? r.w - margin - two * 2.25 : r.w - margin, two, 800); }
    }
    // An icon as tall as the words' line at least (user 2026-11-27: icons too small), right beside them.
    if (icon) this.row(r.x + r.w / 2, cy, [{ icon, w: size * 1.9, h: size * 1.45 }, { lines: words.map(text => ({ text, size, color: ink })) }], r.w - margin + 10, size * .35);
    else if (words.length > 1) this.row(r.x + r.w / 2, cy, [{ lines: words.map(text => ({ text, size, color: ink })) }], r.w - margin);
    else if (label) this.outlined(label, r.x + r.w / 2, cy, size, ink, 'center', r.w - margin);
    c.restore();
  }
  private roundIcon(id: string, cx: number, cy: number, icon: PageSprite, label: string, dot = false) {
    const c = this.ctx, r = { x: cx - 30, y: cy - 30, w: 60, h: 82 };
    this.hit(id, r);
    c.save(); this.pressScale(id, r);
    this.pageArt.fit(c, 'btn_round', cx, cy, 64, 64);
    this.pageArt.fit(c, icon, cx, cy - 1, 40, 40);
    if (dot) this.pageArt.fit(c, 'badge_red_dot', cx + 23, cy - 23, 16, 16);
    this.text(label, cx, cy + 44, 16, C.ink, 'center', 800, 86);
    c.restore();
  }
  /**
   * A resource chip: the icon at the left end, the count, the plus button at the right end, the ends equally far in and
   * the count equally far from both (user 2026-11-29: the heart and coin groups sat 20 px in on the left but the plus
   * 5 px in on the right, so neither chip looked centred). The chip is as wide as that, within `r` (its widest), held
   * to `r`'s left or right edge.
   */
  private chip(id: string, area: Rect, icon: PageSprite, value: string, anchor: 'left' | 'right') {
    const c = this.ctx, inset = 5, gap = 8, plus = 28, size = 19;
    const s = this.pageArt.size(icon), k = Math.min(34 / s.w, 30 / s.h), iconW = s.w * k;
    c.font = `800 ${size}px ${FONT}`;
    const ink = typeof c.measureText === 'function' ? c.measureText(value).width : value.length * size * .6;
    const w = Math.min(area.w, Math.max(96, Math.ceil(inset * 2 + iconW + gap * 2 + ink + plus)));
    const r = { x: anchor === 'right' ? area.x + area.w - w : area.x, y: area.y, w, h: area.h };
    this.hit(id, r);
    c.save(); this.pressScale(id, r);
    const drawn = this.pageArt.nine(c, 'chip', r.x, r.y, r.w, r.h);
    if (!drawn) this.panel(r, '#fbe7d4', r.h / 2, '#d9b59b');
    const cy = drawn ? this.pageArt.faceMiddle('chip', r.y, r.w, r.h) : r.y + r.h / 2;
    const left = r.x + inset + iconW, right = r.x + r.w - inset - plus;
    this.pageArt.fit(c, icon, r.x + inset + iconW / 2, cy, iconW, s.h * k);
    this.text(value, (left + right) / 2, cy, size, C.ink, 'center', 800, right - left - 4);
    this.pageArt.fit(c, 'btn_plus', r.x + r.w - inset - plus / 2, cy, plus, plus);
    c.restore();
  }
  /**
   * Full-page header (Q03, Q04): the title on a cream plate in the middle, the back button left of it, coins on the right.
   * In WeChat the capsule owns the right end, so the coins stay off there.
   */
  private pageTitle(label: string, cy: number) {
    const c = this.ctx, plate = { x: 113, y: cy - 22, w: 164, h: 44 };
    const face = (r: Rect) => this.pageArt.has('chip') ? this.pageArt.faceMiddle('chip', r.y, r.w, r.h) : r.y + r.h / 2;
    if (!this.pageArt.nine(c, 'chip', plate.x, plate.y, plate.w, plate.h)) this.panel(plate, '#fbe7d4', 22, '#d9b59b');
    this.text(label, plate.x + plate.w / 2, face(plate), 24, C.ink, 'center', 800, plate.w - 28);
    if (this.nativeHeader) return;
    const coins = { x: 282, y: cy - 21, w: 98, h: 42 };
    if (!this.pageArt.nine(c, 'chip', coins.x, coins.y, coins.w, coins.h)) this.panel(coins, '#fbe7d4', 21, '#d9b59b');
    this.row(coins.x + coins.w / 2, face(coins), [{ icon: 'icon_coin', w: 28, h: 28 }, { lines: [{ text: String(this.economy.coins), size: 20, color: C.ink }] }], coins.w - 14, 6);
  }
  private backButton() {
    const r = { x: 12, y: this.safeTop - 4, w: 44, h: 44 };
    this.hit('close', r);
    const c = this.ctx; c.save(); this.pressScale('close', r);
    this.pageArt.fit(c, 'btn_back', r.x + r.w / 2, r.y + r.h / 2, 44, 44); c.restore();
  }
  private drawPageToast(now: number, top = false) {
    if (now - this.toast.at > 2300 || !this.toast.text) return;
    const c = this.ctx;
    c.save(); c.globalAlpha = Math.min(1, (2300 - (now - this.toast.at)) / 220);
    // On the home screen the bottom row holds the round shortcuts, so the toast sits under the resource chips.
    const tw = Math.min(350, this.toast.text.length * 14 + 40), ty = top || (this.screen === 'home' && !this.overlay) ? this.safeTop + 40 : this.logicalH - this.safeBottom - 64;
    const drawn = this.pageArt.nine(c, 'toast', (390 - tw) / 2, ty - 2, tw, 40);
    if (!drawn) this.panel({ x: (390 - tw) / 2, y: ty, w: tw, h: 36 }, '#fff1e2', 18, '#d9b59b');
    this.text(this.toast.text, 195, drawn ? this.pageArt.faceMiddle('toast', ty - 2, tw, 40) : ty + 18, 14, C.ink, 'center', 800, tw - 30);
    c.restore();
  }

  /** The logo is the Block Spree badge (two staggered lines) in every language: 180 tall, 140 on short (667) screens. */
  private logoHeight() { return Math.round(Math.max(140, Math.min(180, 140 + (this.logicalH - 667) * 40 / 177))); }

  private drawHome(now: number) {
    const c = this.ctx, top = this.safeTop, rowY = top + 18, bottom = this.logicalH - this.safeBottom;
    this.refreshMeta();
    this.pageBg();
    // Resource chips (B_home): lives on the left, coins on the right; in WeChat both stay left of the capsule (x < 288).
    // Each chip as wide as what it holds, lives growing right from the left edge, coins growing left from the right one.
    this.chip('stamina', { x: 10, y: rowY - 20, w: 150, h: 40 }, 'icon_heart', `${this.meta.stamina}/${STAMINA_MAX}`, 'left');
    this.chip('shop', this.nativeHeader ? { x: 150, y: rowY - 20, w: 138, h: 40 } : { x: 220, y: rowY - 20, w: 160, h: 40 }, 'icon_coin', String(this.economy.coins), this.nativeHeader ? 'left' : 'right');
    const logoH = this.logoHeight(), logoY = top + 46 + logoH / 2;
    if (!this.pageArt.has('title_logo_en')) this.outlined('Block Spree', 195, logoY, 44, C.warn);
    this.pageArt.fit(c, 'title_logo_en', 195, logoY, logoH * 1.7, logoH);
    // Bottom up: round shortcuts, Endless (mint, best score inside), Play (terracotta); the hero scene fills the rest.
    const dockY = bottom - 58, endlessY = dockY - 54 - 78, playY = endlessY - 98;
    const next = getNextLevelIndex(this.campaignProgress);
    const resume = this.state.mode === 'level' && this.state.status === 'playing' ? this.levelDefinition!.number : 0;
    const play = { x: 30, y: playY, w: 330, h: 90 }, endless = { x: 34, y: endlessY, w: 322, h: 76 };
    const heroTop = logoY + logoH / 2 - 16, heroBottom = playY + 6;
    const hero = { x: 0, y: heroTop, w: 390, h: Math.max(120, heroBottom - heroTop) };
    this.pageArt.fit(c, 'hero_home', 195, (heroTop + heroBottom) / 2, 390, hero.h);
    // The yard (docs/YARD.md §8.3): a round clay button with the yard's own clay icon at the arch scene's lower right,
    // its name 「黏土小院」 on a mint chip under it (owner 2026-12-02: the old thumbnail of the whole yard was too small
    // to read); a red dot when the coins buy something still to put in. Its art comes after the home page's.
    if (this.yardOn && YARD_HOME && !this.yardArtAsked) { this.yardArtAsked = true; this.pageArt.load(this.pagesBase, ['yard']); }
    if (this.yardOn && YARD_HOME) {
      const bx = 330, by = heroBottom - 100, label = tx('黏土小院'), size = 16;
      const lw = Math.min(112, this.noteWidth(label, size) + 22), chip = { x: bx - lw / 2, y: by + 34, w: lw, h: 30 };
      const r = { x: Math.min(bx - 37, chip.x), y: by - 37, w: Math.max(74, chip.w), h: chip.y + chip.h - (by - 37) };
      this.homeYard.bind(this.economy.yard ?? emptyYard(), this.economy.coins);
      this.hit('yard', r);
      c.save(); this.pressScale('yard', r);
      this.pageArt.fit(c, 'btn_round', bx, by, 74, 74);
      this.pageArt.fit(c, this.pageArt.has('icon_yard') ? 'icon_yard' : 'icon_home', bx, by - 1, 50, 50);
      // Mint like the Endless button, so the name stands off the cream platform it sits on.
      this.panel(chip, '#a9d8b8', chip.h / 2, '#6fa985');
      this.text(label, bx, chip.y + chip.h / 2, size, C.ink, 'center', 800, chip.w - 14);
      c.restore();
      if (this.homeYard.hasNews()) this.pageArt.fit(c, 'badge_red_dot', bx + 26, by - 26, 15, 15);
      // First steps: from the third level won, with the coins for the cheapest item and nothing bought yet, a note says
      // what the coins are for and a hand taps toward the button. Each home visit shows it for YARD_HINT_MS, then it
      // fades; at most three visits per start-up, none after the yard was opened, never again after the first purchase.
      const cheapest = cheapestEmpty(this.economy.yard ?? emptyYard());
      if (!this.overlay && !this.yardOpened && this.campaignProgress.completed.length >= 3 && cheapest !== null && this.economy.coins >= cheapest && !(this.economy.yard?.owned.length)) {
        if (!this.yardHintFrom && this.yardHintShows < 3) { this.yardHintFrom = now; this.yardHintShows++; }
        const age = this.yardHintFrom ? now - this.yardHintFrom : Infinity;
        if (age < YARD_HINT_MS + 400) {
          const alpha = Math.min(1, age / 250, (YARD_HINT_MS + 400 - age) / 400);
          // One tap every 1.1 s: the hand pushes 9 px toward the button and back, pressing a little at the end.
          const phase = (age % 1100) / 1100, push = Math.sin(Math.min(1, phase / .6) * Math.PI) * 9;
          c.save(); c.globalAlpha = alpha;
          const note = tx('用金币装修小院吧'), size = 16, w = Math.min(230, this.noteWidth(note, size) + 28), n = { x: bx - 82 - w, y: by - 30, w, h: 36 };
          this.panel(n, '#fff4df', 18, '#d9b59b');
          this.text(note, n.x + n.w / 2, n.y + n.h / 2, size, C.ink, 'center', 800, n.w - 20);
          // The hand comes in from the lower left with its fingertip on the yard icon (user 2026-11-30: never pointing
          // down; owner 12-02: "the finger points off, not at the icon"). The tip rests just off the icon's rim and taps
          // 9 px into it; the hand turns so the finger lies along that line and its wrist stays clear of the name chip.
          const dir = HAND_DIR, dx = Math.sin(dir), dy = -Math.cos(dir), reach = 29 - push;
          const tip = { x: bx - dx * reach, y: by - 1 - dy * reach }, len = Math.hypot(HAND_TIP.x, HAND_TIP.y);
          const hx = tip.x - dx * len, hy = tip.y - dy * len, turn = dir - Math.atan2(HAND_TIP.x, -HAND_TIP.y);
          // The hand's own box (34 x 44, turned), for the checks: every corner off the chip.
          const corners = [[-17, -22], [17, -22], [17, 22], [-17, 22]].map(([x, y]) => ({ x: hx + x * Math.cos(turn) - y * Math.sin(turn), y: hy + x * Math.sin(turn) + y * Math.cos(turn) }));
          this.yardHintGeo = { tip, corners, centre: { x: bx, y: by - 1 }, chip };
          c.translate(hx, hy); c.rotate(turn); const k = 1 - Math.max(0, push - 6) * .02; c.scale(k, k);
          this.icon('tutorial_hand', 0, 0, 34, 44);
          c.restore();
        }
      }
    }
    // Each big button's icon and two lines as one group on the middle of its face.
    const face = (sprite: ButtonArt, r: Rect) => this.pageArt.has(sprite) ? this.pageArt.faceMiddle(sprite, r.y, r.w, r.h) : r.y + r.h / 2;
    // One column (user 2026-11-29): the triangle above the ∞, both titles the same size, the words starting in line.
    const playParts: RowPart[] = [{ icon: 'icon_play', w: 40, h: 46 }, { lines: [{ text: tx('闯关'), size: 30, color: C.cream }, { text: resume ? tx('继续第{0}关', resume) : tx('第{0}关', next + 1), size: LARGE_WORDS, color: C.cream }] }];
    const endlessParts: RowPart[] = [{ lines: [{ text: '∞', size: 42, color: C.ink }] }, { lines: [{ text: tx('无尽挑战'), size: 30, color: C.ink }, { text: tx('最高分 {0}', this.bestScore), size: LARGE_WORDS, color: C.ink }] }];
    const column = this.rowColumn([{ parts: playParts, maxWidth: play.w - 60 }, { parts: endlessParts, maxWidth: endless.w - 60 }], 10);
    this.pageButton('play', 'btn_terracotta', play, '');
    c.save(); this.pressScale('play', play);
    this.row(195, face('btn_terracotta', play), playParts, play.w - 60, 10, column);
    c.restore();
    this.pageButton('endless', 'btn_mint', endless, '');
    c.save(); this.pressScale('endless', endless);
    this.row(195, face('btn_mint', endless), endlessParts, endless.w - 60, 10, column);
    c.restore();
    // Daily, Shop, Tasks, (WeChat: Ranking,) Settings.
    const status = checkinStatus(this.meta, now), ranking = !this.options.leaderboard?.offline;
    const icons: [string, PageSprite, string, boolean][] = [['checkin', 'icon_checkin', tx('签到'), !status.claimedToday], ['shop', 'icon_shop', tx('商城'), false],
      ['tasks', 'icon_tasks', tx('任务'), tasksBadge(this.tasksToday())], ...(ranking ? [['rank', 'icon_rank', tx('排行榜'), false] as [string, PageSprite, string, boolean]] : []),
      ['homeSettings', 'icon_settings', tx('设置'), false]];
    const step = icons.length > 4 ? 74 : 93;
    icons.forEach(([id, icon, label, dot], i) => this.roundIcon(id, 195 + (i - (icons.length - 1) / 2) * step, dockY, icon, label, dot));
    if (this.meta.stamina < STAMINA_MAX && this.homeTimer === null) {
      this.homeTimer = setTimeout(() => { this.homeTimer = null; this.invalidate(); }, 1000);
    }
  }

  private dialogRect(w: number, h: number): Rect {
    const H = Math.min(h, this.logicalH - this.safeTop - this.safeBottom - 30);
    return { x: (390 - w) / 2, y: this.safeTop + 30 + (this.logicalH - this.safeTop - this.safeBottom - 30 - H) / 2, w, h: H };
  }
  /** Dialog panel with its mint title plaque and the round close button (Q01, Q02, Q05). */
  private dialogFrame(r: Rect, title: string) {
    const c = this.ctx;
    if (!this.pageArt.nine(c, 'panel_dialog', r.x, r.y, r.w, r.h)) this.panel(r, '#fbe7d4', 26, '#d9b59b');
    this.plaque(title, 195, r.y + 4, 230);
    const close = { x: r.x + r.w - 42, y: r.y - 20, w: 48, h: 48 };
    this.hit('close', close);
    c.save(); this.pressScale('close', close); this.closeButton(close); c.restore();
  }
  private rewardIcon(reward: Reward): PageSprite {
    if (reward.hint && Object.keys(reward).length > 2) return 'icon_chest';
    return reward.coins ? 'art_coins_1' : reward.stamina ? 'icon_heart' : reward.hint ? 'icon_hint' : reward.rotate ? 'icon_rotate' : 'icon_chest';
  }
  /** Q01: six day cells, a wide day-7 chest, then claim (terracotta) and claim ×2 by video (burnt orange) side by side. */
  private drawCheckin(now: number) {
    const c = this.ctx;
    this.dim();
    const r = this.dialogRect(364, 520);
    this.dialogFrame(r, tx('每日签到'));
    const status = checkinStatus(this.meta, now), claimedCount = status.claimed;
    const gx = r.x + 18, gw = r.w - 36, cw = (gw - 14) / 3, ch = Math.max(84, Math.min(110, (r.h - 300) / 2));
    let y = r.y + 46;
    for (let i = 0; i < 6; i++) {
      const cell = { x: gx + (i % 3) * (cw + 7), y: y + Math.floor(i / 3) * (ch + 8), w: cw, h: ch };
      const claimed = i < claimedCount, today = !status.claimedToday && i === status.index;
      const reward = CHECKIN_REWARDS[i], amount = Object.values(reward)[0] ?? 0;
      this.pageArt.nine(c, claimed ? 'cell_day_claimed' : today ? 'cell_day_today' : 'cell_day', cell.x, cell.y, cell.w, cell.h);
      c.save(); if (claimed) c.globalAlpha = .55;
      this.text(tx('第{0}天', i + 1), cell.x + cell.w / 2, cell.y + cell.h * .2, 15, C.ink, 'center', 800, cell.w - 30);
      this.pageArt.fit(c, this.rewardIcon(reward), cell.x + cell.w / 2, cell.y + cell.h * .5, cell.w * .62, cell.h * .34);
      this.text(reward.coins ? String(amount) : `×${amount}`, cell.x + cell.w / 2, cell.y + cell.h * .8, 18, C.ink, 'center', 800);
      c.restore();
      // Claimed days are pressed down and darker, with a terracotta tick stamp in the corner.
      if (claimed) this.pageArt.fit(c, 'stamp_check', cell.x + cell.w - 12, cell.y + 12, 26, 26);
    }
    y += ch * 2 + 16;
    const big = { x: gx, y, w: gw, h: 88 }, claimed7 = claimedCount >= 7, today7 = !status.claimedToday && status.index === 6;
    this.pageArt.nine(c, claimed7 ? 'cell_day_claimed' : today7 ? 'cell_day_today' : 'cell_day7', big.x, big.y, big.w, big.h);
    c.save(); if (claimed7) c.globalAlpha = .55;
    this.pageArt.fit(c, 'icon_chest', big.x + 70, big.y + big.h / 2, 104, 76);
    this.text(tx('第{0}天', 7), big.x + big.w * .62, big.y + big.h * .36, 24, C.ink, 'center', 800, big.w * .5);
    this.text(tx('大宝箱'), big.x + big.w * .62, big.y + big.h * .68, 16, C.ink, 'center', 800, big.w * .5);
    c.restore();
    if (claimed7) this.pageArt.fit(c, 'stamp_check', big.x + big.w - 14, big.y + 14, 28, 28);
    y += 88 + 16;
    if (status.claimedToday) {
      this.pageButton(null, 'btn_disabled', { x: r.x + 30, y, w: r.w - 60, h: 54 }, tx('今日已签到'), 22);
      this.text(tx('明天再来领下一天的奖励'), 195, y + 70, 14, C.ink, 'center', 800);
    } else if (this.adsOn) {
      const half = (r.w - 48) / 2;
      this.pageButton('claim', 'btn_terracotta', { x: r.x + 18, y, w: half, h: 56 }, tx('领取'), 22);
      this.pageButton('claimDouble', this.rewardBusy ? 'btn_disabled' : 'btn_orange', { x: r.x + 30 + half, y, w: half, h: 56 }, this.noAds ? tx('免费 双倍领取') : tx('双倍领取'), 19, this.noAds || this.rewardBusy ? undefined : 'icon_video');
    } else this.pageButton('claim', 'btn_terracotta', { x: r.x + 30, y, w: r.w - 60, h: 56 }, tx('领取'), 24);
  }
  /** Q02: the big clay heart with the count in it, the next-life timer, +1 by video and refill for coins. */
  private drawStamina(now: number) {
    const c = this.ctx;
    this.refreshMeta();
    this.dim();
    const ads = this.adsOn, r = this.dialogRect(350, ads ? 420 : 350);
    this.dialogFrame(r, this.meta.stamina > 0 ? tx('体力') : tx('体力不足'));
    this.pageArt.fit(c, 'plaque_leaf_l', r.x + 62, r.y + 104, 40, 44);
    this.pageArt.fit(c, 'plaque_leaf_r', r.x + r.w - 62, r.y + 104, 40, 44);
    this.pageArt.fit(c, 'icon_heart_big', 195, r.y + 102, 150, 120);
    this.outlined(String(this.meta.stamina), 195, r.y + 96, 52, C.cream);
    this.text(`${this.meta.stamina}/${STAMINA_MAX}`, 195, r.y + 186, 30, C.ink, 'center', 800);
    const wait = staminaWaitMs(this.meta, now), mm = Math.floor(wait / 60000), ss = Math.floor(wait / 1000) % 60;
    this.text(wait ? tx('下一点体力 {0} 后恢复', `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`) : tx('体力已满'), 195, r.y + 216, 17, C.ink, 'center', 800, r.w - 40);
    this.text(tx('每10分钟恢复1点'), 195, r.y + 240, 14, C.muted, 'center', 800);
    const bx = r.x + 28, bw = r.w - 56;
    if (ads) this.pageButton('staminaAd', this.rewardBusy ? 'btn_disabled' : 'btn_orange', { x: bx, y: r.y + 266, w: bw, h: 60 }, this.noAds ? tx('免费 +1体力') : tx('看视频 +1体力'), 22, this.noAds || this.rewardBusy ? undefined : 'icon_video');
    const buy = { x: bx, y: r.y + (ads ? 336 : 266), w: bw, h: 58 }, full = this.meta.stamina >= STAMINA_MAX;
    const buyArt: ButtonArt = full ? 'btn_disabled' : 'btn_cream', buyInk = full ? '#8f7d71' : C.ink;
    this.pageButton(full ? null : 'staminaBuy', buyArt, buy, '');
    c.save(); this.pressScale('staminaBuy', buy);
    this.row(buy.x + buy.w / 2, this.pageArt.has(buyArt) ? this.pageArt.faceMiddle(buyArt, buy.y, buy.w, buy.h) : buy.y + buy.h / 2,
      [{ lines: [{ text: tx('补满体力'), size: 22, color: buyInk }] }, { icon: 'icon_coin', w: 30, h: 30 }, { lines: [{ text: String(STAMINA_REFILL_PRICE), size: 22, color: buyInk }] }], buy.w - 30, 8);
    c.restore();
  }
  /** Q05: one clay row per setting; toggles on the right, chevrons on rows that open something. */
  private drawHomeSettings() {
    this.dim();
    const privacy = this.privacyRequired, restore = !!this.options.billing, c = this.ctx;
    let stats: { on(): boolean } | null = null;
    try { stats = this.options.analyticsSetting?.visible() ? this.options.analyticsSetting : null; } catch { /* No setting. */ }
    let cloud: CloudState | null = null;
    try { cloud = this.options.cloudSave?.state() ?? null; } catch { /* No cloud save. */ }
    type Row = { id: string; icon: PageSprite; label: string; on?: boolean; value?: string };
    const rows: Row[] = [
      { id: 'sound', icon: 'icon_sound', label: tx('音效'), on: this.sound.enabled },
      { id: 'vibe', icon: 'icon_vibrate', label: tx('震动'), on: this.feedbackEnabled },
      ...(stats ? [{ id: 'stats', icon: 'icon_privacy' as PageSprite, label: tx('数据统计'), on: stats.on() }] : []),
      { id: 'language', icon: 'icon_language', label: tx('语言'), value: LOCALES.find(item => item.code === getLocale())?.name ?? '' },
      ...(privacy ? [{ id: 'privacy', icon: 'icon_privacy' as PageSprite, label: tx('隐私选项') }] : []),
      ...(this.options.privacyPolicyUrl ? [{ id: 'policy', icon: 'icon_privacy' as PageSprite, label: tx('隐私政策') }] : []),
      ...(restore ? [{ id: 'restore', icon: 'icon_restore' as PageSprite, label: tx('恢复购买') }] : []),
      ...(cloud?.available ? [{ id: 'cloud', icon: 'icon_cloud_save' as PageSprite, label: tx('云存档'), value: cloud.busy ? tx('同步中…') : !cloud.signedIn ? tx('未登录')
        : cloud.syncedAt ? tx('已同步 {0}', new Date(cloud.syncedAt).toTimeString().slice(0, 5)) : tx('已开启') }] : []),
      // A skipped birth-month question can be answered here; an answer stays as it is.
      ...(this.testTools ? [{ id: 'tuner', icon: 'icon_settings' as PageSprite, label: '难度调试' }] : []),
      ...(this.options.adDiagnostics ? [{ id: 'adDiag', icon: 'icon_privacy' as PageSprite, label: '广告同意诊断' }] : []),
      // Decorate-the-yard preview (test builds only until it is finished, docs/YARD.md).
      ...(this.testTools ? [{ id: 'yard', icon: 'icon_home' as PageSprite, label: '装修小院（预览）' }] : []),
    ];
    const r = this.dialogRect(350, 96 + rows.length * 62 + 30);
    this.dialogFrame(r, tx('设置'));
    rows.forEach((row, i) => {
      const box = { x: r.x + 18, y: r.y + 50 + i * 62, w: r.w - 36, h: 54 }, cy = box.y + box.h / 2;
      this.hit(row.id, box);
      c.save(); this.pressScale(row.id, box);
      if (!this.pageArt.nine(c, 'row_setting', box.x, box.y, box.w, box.h)) this.panel(box, '#fbe7d4', 20, '#d9b59b');
      this.pageArt.fit(c, row.icon, box.x + 32, cy, 40, 34);
      // A row with only a chevron lets its label run up to the chevron (long names like Политика конфиденциальности).
      this.text(row.label, box.x + 62, cy, 19, C.ink, 'left', 800, row.on !== undefined ? box.w - 150 : row.value ? box.w - 170 : box.w - 100);
      if (row.on !== undefined) { if (!this.pageArt.fit(c, row.on ? 'toggle_on' : 'toggle_off', box.x + box.w - 42, cy, 64, 34).w) this.icon(row.on ? 'ui_toggle_on' : 'ui_toggle_off', box.x + box.w - 42, cy, 50, 27); }
      else {
        if (row.value) this.text(row.value, box.x + box.w - 34, cy, 15, C.muted, 'right', 800, 100);
        this.pageArt.fit(c, 'icon_chevron', box.x + box.w - 18, cy, 12, 18);
      }
      c.restore();
    });
    if (this.options.version) this.text(tx('版本 {0}', this.options.version), 195, r.y + r.h - 24, 14, C.ink, 'center', 800);
  }
  /** Decorate-the-yard preview (src/ui/yard-page.ts): its art loads the first time it opens (not in the mini game yet). */
  private openYard() {
    this.yardOpened = true; this.yardHintFrom = 0;
    this.stopRotation(); this.pointerCancel(); this.overlay = 'yard'; this.toast.at = 0;
    if (!this.artPacks) this.pageArt.load(this.pagesBase, ['yard']);
    this.yardPage.bind(this.economy.yard ?? emptyYard(), this.economy.coins);
    this.yardPage.open();
    this.invalidate();
  }
  /** Back from the shop to the yard as it was (its drawer and preview kept), with the coins the shop may have added. */
  private closeShopToYard() {
    this.shopFromYard = false; this.overlay = 'yard';
    this.yardPage.bind(this.economy.yard ?? emptyYard(), this.economy.coins);
  }
  private yardAction(id: string) {
    // The page works on the player's own yard and coins; what a tap changed is saved in one write (docs/YARD.md §5).
    const before = { state: this.economy.yard ?? emptyYard(), coins: this.economy.coins };
    this.yardPage.bind(before.state, before.coins);
    const result = this.yardPage.action(id);
    const page = this.yardPage;
    if (page.state !== before.state || page.coins !== before.coins || result?.kind === 'reward') {
      let economy: EconomyState = { ...this.economy, coins: page.coins, yard: page.state }, meta = this.meta;
      if (result?.kind === 'reward') ({ economy, meta } = applyReward(meta, economy, result.reward, Date.now()));
      // A reward's stamina is in the meta, while the wallet marks the reward as given: the meta is stored first and the
      // purchase stops if it cannot be; a wallet that then cannot be stored takes the stamina back (Codex QA 12-02:
      // a failed meta write after the wallet lost the stamina for good).
      const oldMeta = this.meta, undo = () => {
        this.economy = sanitizeEconomy({ ...this.economy, coins: before.coins, yard: before.state });
        page.bind(before.state, before.coins); page.undo(); this.notify(tx('保存失败，请稍后再试')); this.invalidate();
      };
      if (meta !== oldMeta && !this.storeMeta(meta)) { this.meta = oldMeta; undo(); return; }
      if (!this.saveEconomy(economy)) { if (meta !== oldMeta) { this.storeMeta(oldMeta); this.meta = oldMeta; } undo(); return; }
      // Coins going back out (docs/YARD.md §5 统计): what was bought and for how much.
      if (page.coins < before.coins) this.track('spend_virtual_currency', { virtual_currency_name: 'coins', value: before.coins - page.coins, item_name: page.state.owned.find(piece => !before.state.owned.includes(piece)) ?? '' });
    }
    // Which styles players look at: every style card tapped.
    if (id.startsWith('style:') && page.item) this.track('select_content', { content_type: 'yard', item_id: `${page.item}.${id.slice(6)}` });
    if (result?.kind === 'shop') { this.openPage('shop', 'yard'); return; }
    // Rewards come with a purchase (the item's first time in, the "done" one with the last): the piece's landing, and
    // the win sound for the finished yard.
    if (result?.kind === 'reward') { if (result.done) { this.sound.win(); this.feedback('win'); } else { this.sound.yardPlace(); this.feedback('place'); } this.invalidate(); return; }
    if (result?.kind === 'note') this.notify(result.text);
    else if (result?.kind === 'sound') {
      if (result.sound === 'place') { this.sound.yardPlace(); this.feedback('place'); }
      else this.sound.button();
    }
    this.invalidate();
  }
  private drawYard(now: number) {
    const c = this.ctx, left = -this.offsetX / this.scale;
    this.hitsFloor = this.hits.length;
    const host: YardHost = {
      ctx: c, art: this.pageArt, top: this.safeTop, bottom: this.logicalH - this.safeBottom, height: this.logicalH, left, width: this.width / this.scale,
      text: (text, x, y, size, color, align, weight, maxWidth) => this.text(text, x, y, size, color, align, weight, maxWidth),
      row: (cx, cy, parts, maxWidth, gap) => this.row(cx, cy, parts, maxWidth, gap),
      button: (id, sprite, r, label, size, icon) => this.pageButton(id, sprite, r, label, size, icon),
      hit: (id, r) => this.hit(id, r), press: (id, r) => this.pressScale(id, r), backButton: () => this.backButton(),
    };
    this.yardPage.draw(host, now);
  }
  /** Store test builds: UMP state, debug region, simulated failures and the consent / ad steps in order (no IDs). */
  private drawAdDiagnostics() {
    const diag = this.options.adDiagnostics, c = this.ctx;
    if (!diag) { this.overlay = 'homeSettings'; return; }
    this.pageBg(); this.backButton();
    const top = this.safeTop + 4;
    this.text('广告同意诊断（测试包）', 195, top + 22, 19, C.ink, 'center', 800, 260);
    const s = diag.state(), debug = diag.debug(), yes = (v: boolean) => v ? '是' : '否';
    const facts = [
      `UMP 状态：${s?.status ?? '未知'}　可请求广告 canRequestAds：${s ? yes(s.canRequestAds) : '未知'}`,
      `隐私选项入口：${s ? (s.privacyOptions ? '需要' : '不需要') : '未知'}　上次结果：${!s ? '无' : s.ok ? '成功' : `失败${s.error !== undefined ? `（错误码 ${s.error}）` : ''}`}`,
      `广告请求：${diag.allowed() ? '放行' : diag.blocked() ? '拦截（已拒绝）' : '不请求（状态未知）'}`,
      ...(diag.age ? [`年龄与国家：${diag.age.summary()}`] : []),
      ...(diag.crash ? [diag.crash.summary()] : []),
    ];
    let y = top + 50;
    const box = { x: 12, y, w: 366, h: 30 + facts.length * 22 };
    this.panel(box, '#fbe7d4', 14, '#d9b59b');
    facts.forEach((line, i) => this.text(line, box.x + 12, box.y + 15 + i * 22, 12, C.ink, 'left', 800, box.w - 24));
    y += box.h + 10;
    const choices = (label: string, items: [string, string, boolean][]) => {
      this.text(label, 14, y + 15, 13, C.ink, 'left', 800, 70);
      const w = (390 - 84 - 12 - (items.length - 1) * 6) / items.length;
      items.forEach(([id, text, on], i) => {
        const r = { x: 84 + i * (w + 6), y, w, h: 30 };
        this.hit(id, r);
        c.save(); this.pressScale(id, r); this.pageButton(null, on ? 'btn_terracotta' : 'btn_cream', r, text, 12); c.restore();
      });
      y += 38;
    };
    choices('测试地区', [['diag:region:', '真实网络', debug.region === ''], ['diag:region:eea', 'EEA', debug.region === 'eea'], ['diag:region:other', '其他地区', debug.region === 'other'], ['diag:region:us_state', '美国受管州', debug.region === 'us_state']]);
    choices('模拟失败', [['diag:fail:', '无', debug.fail === ''], ['diag:fail:update', '更新失败', debug.fail === 'update'], ['diag:fail:form', '表单失败', debug.fail === 'form']]);
    // Age side (QA app): asking the age again (the country no longer matters since 1.1.2).
    if (diag.age) choices('年龄', [['diag:resetAge', diag.age.resetLabel, false]]);
    // Crashlytics first check (QA app): the app closes at once; the report shows in the console after the next start.
    if (diag.crash) choices('崩溃', [['diag:testCrash', diag.crash.testLabel, false]]);
    // The decorate-the-yard preview (pretend data, docs/YARD.md) for the QA phone.
    choices('小院', [['yard', '装修小院（预览）', false]]);
    this.text('地区和模拟失败在下次检查时生效；换地区前先重置。', 195, y + 6, 11, C.muted, 'center', 800, 360);
    y += 18;
    ([['diag:recheck', '按此设置重新检查', 'btn_mint'], ['diag:reset', '重置同意后检查', 'btn_cream'], ['diag:privacy', '打开隐私选项', 'btn_cream']] as const).forEach(([id, label, sprite], i) => {
      const r = { x: 12 + i * 124, y, w: 118, h: 36 };
      this.hit(id, r);
      c.save(); this.pressScale(id, r); this.pageButton(null, sprite, r, label, 12); c.restore();
    });
    y += 46;
    const log = { x: 12, y, w: 366, h: this.logicalH - this.safeBottom - 8 - y };
    this.panel(log, '#fff3e2', 14, '#d9b59b');
    // Newest steps last; long state lines wrap rather than shrink.
    const rows = Math.max(1, Math.floor((log.h - 12) / 16)), lines = diag.lines().flatMap(line => this.wrapLines(line, log.w - 20, 11, 800)).slice(-rows);
    if (!lines.length) this.text('还没有记录', 195, log.y + 20, 12, C.muted, 'center', 800);
    lines.forEach((line, i) => this.text(line, log.x + 10, log.y + 14 + i * 16, 11, C.ink, 'left', 800, log.w - 20));
    // The log fills in from native callbacks; look again twice a second while the page is open.
    if (!this.diagTimer) this.diagTimer = setTimeout(() => { this.diagTimer = 0; if (this.overlay === 'adDiag') this.invalidate(); }, 500);
  }
  private async adDiagnosticsAction(action: string) {
    const diag = this.options.adDiagnostics;
    if (!diag) return;
    const debug = diag.debug();
    if (action === 'resetAge') diag.age?.resetAge();
    else if (action === 'testCrash') diag.crash?.test();
    else if (action.startsWith('region:')) diag.setDebug({ ...debug, region: action.slice(7) as ConsentDebug['region'] });
    else if (action.startsWith('fail:')) diag.setDebug({ ...debug, fail: action.slice(5) as ConsentDebug['fail'] });
    else if (action === 'recheck' || action === 'reset') { this.invalidate(); await diag.recheck(action === 'reset'); }
    else if (action === 'privacy') await diag.privacyOptions();
    this.adsChanged();
  }
  /** Q06: the languages as pressed clay rows in two columns; the current one is lifted with a terracotta tick. */
  private drawLanguage() {
    this.dim();
    const rows = Math.ceil(LOCALES.length / 2), r = this.dialogRect(362, 74 + rows * 54), c = this.ctx;
    this.dialogFrame(r, tx('语言'));
    const top = r.y + 48, w = (r.w - 44) / 2, h = Math.min(48, (r.h - 70) / rows - 6);
    LOCALES.forEach((locale, i) => {
      const cell = { x: r.x + 16 + (i % 2) * (w + 12), y: top + Math.floor(i / 2) * (h + 6), w, h }, on = locale.code === getLocale(), id = `lang:${locale.code}`;
      this.hit(id, cell);
      c.save(); this.pressScale(id, cell);
      if (!this.pageArt.nine(c, on ? 'row_lang_on' : 'row_lang', cell.x, cell.y, cell.w, cell.h)) this.panel(cell, on ? '#fff1e2' : '#f3dcc8', 16, '#d9b59b');
      this.text(locale.name, cell.x + 16, cell.y + cell.h / 2, 16, C.ink, 'left', 800, cell.w - (on ? 52 : 26));
      if (on) this.pageArt.fit(c, 'check_big', cell.x + cell.w - 22, cell.y + cell.h / 2, 26, 22);
      c.restore();
    });
  }
  private changeLocale(code: string) {
    if (!isLocale(code)) return;
    setLocale(code); FONT = fontStack();
    this.pageArt.setLocale(code); this.praiseArt.setLocale(code);
    try { this.options.onLocaleChange?.(code); } catch { /* Storage must not block settings. */ }
    this.sound.button(); this.overlay = 'homeSettings'; this.invalidate();
  }
  // ---------- Difficulty tuner (test builds, docs/TUNER.md) ----------
  private applyTuner() {
    for (const level of LEVELS) {
      const count = levelVersions(level.id).length, shipped = shippedVersion(level.id);
      if (!count) continue;
      const index = resolveVersion(this.tuner, level.id, shipped, count);
      applyLevelVersion(level.id, index === shipped ? null : index);
    }
  }
  private saveTuner(next: TunerState) {
    this.tuner = next; this.applyTuner();
    try { this.options.onTunerChange?.(next); } catch { /* Storage must not interrupt play. */ }
    this.invalidate();
  }
  private tunerRowTitle(casual: number) { return `正常打法能过 ${Math.round(casual * 100)}%`; }
  private drawTunerPage() {
    const c = this.ctx, level = LEVELS[this.tunerLevel], versions = levelVersions(level.id), shipped = shippedVersion(level.id), target = levelTarget(level.id);
    this.hitsFloor = this.hits.length;
    this.pageBg(); this.backButton();
    const active = resolveVersion(this.tuner, level.id, shipped, versions.length);
    const short: Record<string, string> = { lines: '行', bombs: '弹', crates: '箱', gems: '星', combo: '连消', color: '块' };
    const changed = changedLevels(this.tuner, LEVELS.map(item => item.id), shippedVersion, id => levelVersions(id).length);
    const presetNote = this.tuner.preset === 'standard' ? '' : `整体${this.tuner.preset === 'easy' ? '简单' : '困难'}；`;
    const hits = drawTuner(c, {
      title: '难度调试', presets: ['简单', '标准', '困难'], preset: TUNER_PRESETS.indexOf(this.tuner.preset),
      levelLabel: `第 ${level.number} 关${target ? ` · ${ROLE_NAMES[target.role]}` : ''}`,
      rows: versions.map((version, i) => ({
        title: this.tunerRowTitle(version.casual), active: i === active, shipped: !!version.shipped,
        detail: `${VERDICT_NAMES[judgeVersion(level.id, version)]} · 想清楚 ${Math.round(version.expert * 100)}% · 约 ${version.moves} 步 · ${version.goals.map(goal => `${goal.target}${short[goal.kind]}`).join(' ')}`,
      })),
      message: active === shipped ? `第 ${level.number} 关用包里的版本` : `第 ${level.number} 关换成「${this.tunerRowTitle(versions[active].casual)}」的版本`,
      note: this.tunerNote(level.id, active),
      actions: [
        [{ id: 'tuner:route', label: '看路线（一定能过）', tone: 'accent' }, { id: 'tuner:casual', label: '看正常打法打一局', tone: 'accent' }],
        [{ id: 'tuner:try', label: '试玩这一关', tone: 'primary' }, { id: 'tuner:restore', label: '恢复包里的', tone: 'secondary' }],
        [{ id: 'tuner:check', label: this.liveCheck && !this.liveCheck.result ? '停止现场测试' : '现场测这一关', tone: 'primary' }, { id: 'tuner:grid', label: '全部关卡体检', tone: 'primary' }],
        [{ id: 'tuner:coins', label: '金币 +1000', tone: 'accent' }, { id: 'tuner:stamina', label: '体力补满', tone: 'accent' }, { id: 'tuner:progress', label: '进度到这关', tone: 'accent' }],
      ],
      footer: `${presetNote}已改：${changed.length ? changed.map(id => {
        const index = LEVELS.findIndex(item => item.id === id), versionsOf = levelVersions(id);
        return `第${index + 1}关 ${Math.round(versionsOf[resolveVersion(this.tuner, id, shippedVersion(id), versionsOf.length)].casual * 100)}%`;
      }).slice(0, 6).join('、') + (changed.length > 6 ? ` 等 ${changed.length} 关` : '') : '无'}`,
      top: this.safeTop + 4, bottom: this.logicalH - this.safeBottom,
    }, this.tunerTheme());
    for (const hit of hits) this.hit(hit.id, hit.rect);
  }
  private tunerTheme(): TunerTheme {
    return {
      text: (_, text, x, y, size, color, align) => this.outlined(text, x, y, size, color, align, 360),
      card: (_, r) => { if (!this.pageArt.nine(this.ctx, 'row_normal', r.x, r.y, r.w, r.h)) this.panel(r, '#1b4fb8', 14, '#4fb4ff'); },
      button: (_, r, tone, label, size) => this.pageButton(null, tone === 'secondary' ? 'btn_mint' : tone === 'accent' ? 'btn_cream' : 'btn_terracotta', r, label, size),
      colors: { text: '#ffffff', detail: '#d6e6ff', highlight: '#ffd34d', muted: '#ffe9a8' },
    };
  }
  /** Targets for the level, or the live check's progress / result for the version on screen. */
  private tunerNote(id: string, active: number): string {
    const target = levelTarget(id), live = this.liveCheck;
    if (live && live.key === `${id}#${active}`) {
      if (!live.result) return `现场测试中 ${live.total - live.queue.length - (live.game ? 1 : 0)}/${live.total} 局…`;
      const r = live.result;
      return `现场 ${r.games.casual} 局：正常打法 ${Math.round(r.casual * 100)}% · 想清楚 ${Math.round(r.expert * 100)}%（${r.games.expert} 局）· ${VERDICT_NAMES[judgeVersion(id, { ...levelVersions(id)[active], ...r })]}`;
    }
    return target ? `目标：正常打法 ${Math.round(target.casual * 100)}%±10 · 想清楚 ≥${Math.round(target.expert * 100)}% · 约 ${Math.round(target.moves)} 步` : '';
  }
  /** All levels at a glance: the version each level plays with, judged against the curve. */
  private drawTunerGrid() {
    this.hitsFloor = this.hits.length;
    this.pageBg(); this.backButton();
    const verdicts: Record<TunerVerdict, number> = { ok: 0, easy: 0, hard: 0 };
    const rates = LEVELS.map(level => {
      const versions = levelVersions(level.id), version = versions[resolveVersion(this.tuner, level.id, shippedVersion(level.id), versions.length)];
      const verdict = version ? judgeVersion(level.id, version) : 'ok';
      verdicts[verdict]++;
      return { level, version, verdict, target: levelTarget(level.id) };
    });
    const sections = [[1, 20], [21, 40], [41, 60], [61, 80], [81, 100]].map(([from, to]) => {
      const part = rates.filter(item => item.level.number >= from && item.level.number <= to && item.version);
      const mean = (pick: (item: typeof part[number]) => number) => Math.round(part.reduce((sum, item) => sum + pick(item), 0) / Math.max(1, part.length) * 100);
      return `${from}–${to}：${mean(item => item.version.casual)}/${mean(item => item.target?.casual ?? 0)}`;
    });
    const expertMisses = rates.filter(item => item.version && item.target && item.version.expert < item.target.expert).map(item => item.level.number);
    const hits = drawTunerGrid(this.ctx, {
      title: '全部关卡体检',
      lines: [
        `正常打法过关率：达标 ${verdicts.ok} · 偏易 ${verdicts.easy} · 偏难 ${verdicts.hard}`,
        expertMisses.length ? `想清楚能过不足：第 ${expertMisses.join('、')} 关` : '想清楚能过：全部达到要求',
        `各段平均 实测/目标（%）`,
        `${sections.slice(0, 3).join('   ')}`,
        sections.slice(3).join('   '),
      ],
      cells: rates.map(item => ({ id: `cell:${item.level.number - 1}`, label: `${item.level.number}`, value: item.version ? `${Math.round(item.version.casual * 100)}` : '-', verdict: item.verdict })),
      legend: { ok: '达标', easy: '偏易', hard: '偏难' },
      actions: [{ id: 'grid:back', label: '回到单关调试', tone: 'secondary' }],
      top: this.safeTop + 4, bottom: this.logicalH - this.safeBottom,
    }, this.tunerTheme());
    for (const hit of hits) this.hit(hit.id, hit.rect);
  }
  private tunerAction(id: string) {
    const level = LEVELS[this.tunerLevel], count = levelVersions(level.id).length, shipped = shippedVersion(level.id);
    if (id.startsWith('cell:')) { this.tunerLevel = Number(id.slice(5)); this.tunerView = 'level'; this.invalidate(); return; }
    if (id === 'grid:back') { this.tunerView = 'level'; this.invalidate(); return; }
    if (id === 'tuner:grid') { this.tunerView = 'grid'; this.invalidate(); return; }
    if (id === 'tuner:check') { if (this.liveCheck && !this.liveCheck.result) this.stopLiveCheck(); else this.startLiveCheck(); this.invalidate(); return; }
    if (id.startsWith('preset:')) { this.saveTuner(setPreset(this.tuner, TUNER_PRESETS[Number(id.slice(7))])); return; }
    if (id === 'prev' || id === 'next') { this.tunerLevel = (this.tunerLevel + (id === 'next' ? 1 : LEVELS.length - 1)) % LEVELS.length; this.invalidate(); return; }
    if (id.startsWith('pick:')) { this.saveTuner(pickVersion(this.tuner, level.id, Number(id.slice(5)), shipped, count)); return; }
    if (id === 'tuner:restore') { this.saveTuner(pickVersion(this.tuner, level.id, shipped, shipped, count)); this.notify(`第 ${level.number} 关已恢复包里的版本`); return; }
    if (id === 'tuner:coins') { this.saveEconomy({ ...this.economy, coins: this.economy.coins + 1000 }); this.notify('金币 +1000'); return; }
    if (id === 'tuner:stamina') { this.saveMeta(addStamina(this.meta, STAMINA_MAX, Date.now())); this.notify('体力已补满'); return; }
    if (id === 'tuner:progress') {
      let progress = this.campaignProgress;
      for (const item of LEVELS.slice(0, this.tunerLevel)) progress = markLevelComplete(progress, item.id, undefined, true);
      this.saveCampaign(progress); this.notify(`进度已到第 ${level.number} 关`); return;
    }
    if (id === 'tuner:try' || id === 'tuner:route' || id === 'tuner:casual') {
      this.launchLevel(level.id);
      if (id === 'tuner:route') this.startAutoplay('expert');
      if (id === 'tuner:casual') this.startAutoplay('casual');
    }
  }
  /** Tuner launches: no stamina and no unlock check. */
  private launchLevel(id: string) {
    this.stopAutoplay();
    this.screen = 'game';
    if (this.state.mode !== 'level') this.suspendedEndless = { state: this.originalState(), uses: { ...this.powerUses }, grants: { ...this.powerGrants } };
    this.reset(createLevel(id));
  }
  /** Demo play: the expert replays the stored seed (always wins); the casual player is noisy, so each run differs. */
  private startAutoplay(kind: 'expert' | 'casual') {
    let seed = Date.now() >>> 0;
    const random = () => { seed = (seed + 0x6D2B79F5) >>> 0; let n = Math.imul(seed ^ seed >>> 15, seed | 1); n ^= n + Math.imul(n ^ n >>> 7, n | 61); return ((n ^ n >>> 14) >>> 0) / 4294967296; };
    this.autoplay = { kind, random, timer: null };
    this.notify(kind === 'expert' ? '演示：想清楚的打法，点屏幕可停止' : '演示：正常打法，点屏幕可停止');
    this.scheduleAutoplay(900);
  }
  private scheduleAutoplay(delay: number) {
    if (!this.autoplay) return;
    this.autoplay.timer = setTimeout(() => this.autoplayStep(), delay);
  }
  private autoplayStep() {
    const run = this.autoplay;
    if (!run || this.disposed) return;
    run.timer = null;
    if (this.overlay === 'lesson') this.overlay = null;
    if (this.screen !== 'game' || this.overlay || this.state.status !== 'playing') { this.stopAutoplay(); return; }
    const move = run.kind === 'expert' ? findHint(this.state) : casualMove(this.state, run.random);
    if (!move || !this.commit(move)) { this.stopAutoplay(); return; }
    this.invalidate();
    this.scheduleAutoplay(430);
  }
  private stopAutoplay() {
    if (this.autoplay?.timer) clearTimeout(this.autoplay.timer);
    this.autoplay = null;
  }
  /** Plays the level's version on screen with both bots, the same games the audit starts with (docs/TUNER.md). */
  private startLiveCheck() {
    this.stopLiveCheck();
    const level = LEVELS[this.tunerLevel], versions = levelVersions(level.id);
    const active = resolveVersion(this.tuner, level.id, shippedVersion(level.id), versions.length);
    const queue = [
      ...Array.from({ length: LIVE_CHECK_RUNS.casual }, (_, run) => ({ kind: 'casual' as const, run })),
      ...Array.from({ length: LIVE_CHECK_RUNS.expert }, (_, run) => ({ kind: 'expert' as const, run })),
    ];
    this.liveCheck = { key: `${level.id}#${active}`, queue, total: queue.length, game: null, tally: new CheckTally(), timer: null, result: null };
    this.liveCheckSlice(level.id, level.flow!.seed);
  }
  private liveCheckSlice(id: string, seed: number) {
    const live = this.liveCheck;
    if (!live || this.disposed) return;
    // Stop when the page closes or the level / version on screen changes.
    const versions = levelVersions(id), active = resolveVersion(this.tuner, id, shippedVersion(id), versions.length);
    if (this.overlay !== 'tuner' || live.key !== `${LEVELS[this.tunerLevel].id}#${active}`) { this.stopLiveCheck(); return; }
    const until = Date.now() + 12;
    while (Date.now() < until) {
      if (!live.game) {
        const next = live.queue.shift();
        if (!next) { live.result = live.tally.result(); this.invalidate(); return; }
        live.game = startCheckGame(id, seed, next.kind, next.run);
      }
      if (!stepCheckGame(live.game)) { live.tally.add(live.game); live.game = null; }
    }
    this.invalidate();
    live.timer = setTimeout(() => this.liveCheckSlice(id, seed), 0);
  }
  private stopLiveCheck() {
    if (this.liveCheck?.timer) clearTimeout(this.liveCheck.timer);
    this.liveCheck = null;
  }
  /** The scrolling list under the shop's header and tabs. */
  private shopView(): Rect {
    const top = this.safeTop + 96;
    return { x: -this.offsetX / this.scale, y: top, w: this.width / this.scale, h: this.logicalH - this.safeBottom - top };
  }
  private clampShopScroll(value: number) { return Math.max(0, Math.min(Math.max(0, this.shopHeight - this.shopView().h), value)); }
  /** Shop (Q03, B_shop): Boosters (starter pack and the five tools for coins) and Coins & Packs (free coins, store items). */
  private drawShop(now: number) {
    const c = this.ctx, top = this.safeTop;
    this.hitsFloor = this.hits.length;
    this.pageBg();
    const view = this.shopView();
    this.shopScroll = this.clampShopScroll(this.shopScroll);
    // List first (clipped), header and tabs over it.
    c.save(); c.beginPath(); c.rect(view.x, view.y, view.w, view.h); c.clip();
    const visible = (r: Rect) => r.y + r.h > view.y && r.y < view.y + view.h;
    const hitIn = (id: string, r: Rect) => { if (visible(r)) this.hit(id, { x: r.x, y: Math.max(r.y, view.y), w: r.w, h: Math.min(r.y + r.h, view.y + view.h) - Math.max(r.y, view.y) }); };
    const start = view.y + 6 - this.shopScroll;
    let y = start;
    this.pageArt.fit(c, 'shop_scene', 195, y + 52, 350, 104);
    y += 112;
    const heading = (label: string) => { this.plaque(label, 195, y + 26, 230, 'mint', 22); y += 60; };
    const coinButton = (id: string | null, r: Rect, price: number, enabled: boolean) => {
      if (id && enabled) hitIn(id, r);
      c.save(); if (id && enabled) this.pressScale(id, r);
      const art: ButtonArt = enabled ? 'btn_cream' : 'btn_disabled';
      this.pageButton(null, art, r, '');
      const size = Math.min(21, r.h * .5), cy = this.pageArt.has(art) ? this.pageArt.faceMiddle(art, r.y, r.w, r.h) : r.y + r.h / 2;
      this.row(r.x + r.w / 2, cy, [{ icon: 'icon_coin', w: r.h * .72, h: r.h * .72 }, { lines: [{ text: String(price), size, color: enabled ? C.ink : '#8f7d71' }] }], r.w - 16, 5);
      c.restore();
    };
    if (this.shopTab === 'boosters') {
      // Starter pack: three tools for coins, once per save.
      const offer = { x: 8, y, w: 374, h: 196 }, bought = this.meta.packBought;
      if (!this.pageArt.nine(c, 'card_offer', offer.x, offer.y, offer.w, offer.h)) this.panel(offer, '#fbe7d4', 26, '#d9b59b');
      // Words on the sticker's face, not the middle of its picture (its shadow is below).
      const sticker = this.pageArt.fit(c, 'sticker_yellow', offer.x + 46, offer.y + 24, 80, 60);
      this.text(tx('限购1次'), offer.x + 46, this.pageArt.faceMiddle('sticker_yellow', offer.y + 24 - sticker.h / 2, sticker.w, sticker.h, true), 13, C.ink, 'center', 800, 60);
      this.text(tx('新手礼包'), offer.x + offer.w / 2 + 24, offer.y + 30, 26, C.ink, 'center', 800, offer.w - 140);
      this.pageArt.fit(c, 'art_starter_pack', 195, offer.y + 84, 250, 66);
      this.text((['hint', 'rotate', 'refresh'] as const).map(kind => `${tx(TOOL_NAMES[kind])} ×${PACK_CONTENTS[kind]}`).join(' · '), 195, offer.y + 130, 17, C.ink, 'center', 800, offer.w - 40);
      const packBtn = { x: 98, y: offer.y + 146, w: 194, h: 44 };
      if (bought) this.pageButton(null, 'btn_disabled', packBtn, tx('已购买'), 18);
      else coinButton('pack', packBtn, PACK_PRICE, true);
      y += offer.h + 12;
      heading(tx('道具'));
      const details: Record<InventoryKind, string> = { hint: tx('标出一块方块和它的可放位置'), rotate: tx('试转候选方块，放入后消耗一次'), refresh: tx('将剩余候选变成容易放入的单格'), bomb: tx('清除一片 3×3 区域，腾出新空间'), bulldozer: tx('清空底部三排，让棋盘重新舒展') };
      for (const kind of DOCK_KINDS) {
        const row = { x: 6, y, w: 378, h: 88 }, cy = row.y + row.h / 2;
        if (!this.pageArt.nine(c, 'card_row', row.x, row.y, row.w, row.h)) this.panel(row, '#fbe7d4', 24, '#d9b59b');
        this.pageArt.fit(c, `icon_${kind}` as PageSprite, row.x + 50, cy, 70, 62);
        this.line(row.x + 100, row.y + 14, row.x + 100, row.y + row.h - 14, C.rule, 2);
        this.text(tx(TOOL_NAMES[kind]), row.x + 114, cy - 13, 21, C.ink, 'left', 800, 140);
        const lines = this.wrapLines(details[kind], 148, 12, 800);
        lines.slice(0, 2).forEach((line, i) => this.text(line, row.x + 114, cy + 12 + i * 15 - (lines.length > 1 ? 4 : 0), 12, C.muted, 'left', 800));
        coinButton(`buy:${kind}`, { x: row.x + row.w - 112, y: row.y + 12, w: 102, h: 42 }, TOOL_PRICES[kind], this.economy.coins >= TOOL_PRICES[kind]);
        this.text(tx('持有 {0}', this.economy.inventory[kind]), row.x + row.w - 61, row.y + row.h - 17, 14, C.ink, 'center', 800, 100);
        y += row.h + 6;
      }
      // Short of coins: the other tab has free and store coins.
      const need = { x: 6, y: y + 4, w: 378, h: 92 };
      if (!this.pageArt.nine(c, 'card_row', need.x, need.y, need.w, need.h)) this.panel(need, '#fbe7d4', 24, '#d9b59b');
      this.pageArt.fit(c, 'icon_coin_pile', need.x + 54, need.y + need.h / 2, 76, 60);
      this.line(need.x + 104, need.y + 14, need.x + 104, need.y + need.h - 14, C.rule, 2);
      this.text(tx('金币不够？'), need.x + 120, need.y + 30, 20, C.ink, 'left', 800, 150);
      // The hint takes a second line when its language needs one.
      const hint = this.wrapLines(tx('去「金币礼包」领免费金币'), 150, 13, 800).slice(0, 2);
      hint.forEach((line, i) => this.text(line, need.x + 120, need.y + (hint.length > 1 ? 52 : 58) + i * 16, 13, C.muted, 'left', 800, 150));
      const go = { x: need.x + need.w - 100, y: need.y + 24, w: 90, h: 44 };
      hitIn('tab:coins', go);
      c.save(); this.pressScale('tab:coins', go); this.pageButton(null, 'btn_mint', go, tx('前往'), 19); c.restore();
      y = need.y + need.h + 16;
    } else {
      const billing = !!this.options.billing, price = (id: ProductId) => this.storePrices[id]?.price ?? (this.storeStatus === 'failed' ? tx('暂不可用') : '…');
      const previewing = this.previewing;
      if (billing && this.options.paidPreview) {
        if (previewing) {
          // In the preview: what it does, and the way back to the real save.
          // The note takes as many lines as its language needs (smaller type first); the card grows to hold them.
          const room = 374 - 128 - 34, note = tx('点商品免费到账，退出后恢复原来的进度');
          let size = 13, lines = this.wrapLines(note, room, size, 800);
          while (lines.length > 2 && size > 11) lines = this.wrapLines(note, room, --size, 800);
          const card = { x: 8, y, w: 374, h: Math.max(96, 60 + lines.length * (size + 4)) }, button = { x: card.x + card.w - 128, y: card.y + (card.h - 48) / 2, w: 118, h: 48 };
          if (!this.pageArt.nine(c, 'card_offer', card.x, card.y, card.w, card.h)) this.panel(card, '#fbe7d4', 26, '#d9b59b');
          const top = card.y + (card.h - 26 - 6 - lines.length * (size + 4)) / 2;
          this.text(tx('付费商品预览中'), card.x + 22, top + 13, 19, C.warn, 'left', 800, room);
          lines.forEach((line, i) => this.text(line, card.x + 22, top + 32 + (size + 4) * (i + .5), size, C.ink, 'left', 800, room));
          hitIn('previewExit', button);
          c.save(); this.pressScale('previewExit', button); this.pageButton(null, 'btn_terracotta', button, tx('退出预览'), 18); c.restore();
          y += card.h + 12;
        } else {
          const button = { x: 50, y, w: 290, h: 50 };
          hitIn('previewAsk', button);
          c.save(); this.pressScale('previewAsk', button); this.pageButton(null, 'btn_mint', button, tx('免费预览付费商品'), 19); c.restore();
          y += button.h + 14;
        }
      }
      if (this.adsOn) {
        // Daily free coins by video (burnt orange).
        const free = { x: 8, y, w: 374, h: 96 }, left = freeCoinsLeft(this.meta, now);
        if (!this.pageArt.nine(c, 'card_offer', free.x, free.y, free.w, free.h)) this.panel(free, '#fbe7d4', 26, '#d9b59b');
        this.pageArt.fit(c, 'art_free_coins', free.x + 48, free.y + free.h / 2, 74, 62);
        this.line(free.x + 92, free.y + 14, free.x + 92, free.y + free.h - 14, C.rule, 2);
        this.text(tx('免费金币'), free.x + 104, free.y + 24, 19, C.ink, 'left', 800, 120);
        this.text(tx('看视频领 {0} 金币', FREE_COINS), free.x + 104, free.y + 50, 15, C.warn, 'left', 800, 120);
        this.text(tx('今日剩余 {0} 次', left), free.x + 104, free.y + 74, 13, C.ink, 'left', 800, 120);
        // Wide enough for the video icon and the word side by side in every language.
        const btn = { x: free.x + free.w - 142, y: free.y + 22, w: 132, h: 52 };
        if (left > 0 && !this.rewardBusy) { hitIn('free', btn); c.save(); this.pressScale('free', btn); this.pageButton(null, 'btn_orange', btn, tx('领取'), 17, this.noAds ? undefined : 'icon_video'); c.restore(); }
        else this.pageButton(null, 'btn_disabled', btn, left > 0 ? '…' : tx('明日再来'), 15);
        y += free.h + 12;
      }
      if (billing) {
        const showSuper = !this.economy.purchases.superPack && superPackLeft(this.meta.firstSeenAt, now) > 0;
        if (showSuper || !this.noAds) heading(tx('特惠'));
        const moss = (id: ProductId, r: Rect) => {
          const enabled = !this.buying && (previewing || !!this.storePrices[id]);
          if (enabled) hitIn(`iap:${id}`, r);
          c.save(); if (enabled) this.pressScale(`iap:${id}`, r);
          this.pageButton(null, enabled ? 'btn_moss' : 'btn_disabled', r, previewing ? tx('免费领取') : price(id), 18); c.restore();
        };
        if (showSuper) {
          const card = { x: 8, y, w: 374, h: 140 }, left = superPackLeft(this.meta.firstSeenAt, now);
          if (!this.pageArt.nine(c, 'card_offer', card.x, card.y, card.w, card.h)) this.panel(card, '#fbe7d4', 26, '#d9b59b');
          this.pageArt.fit(c, 'art_super_pack', card.x + 84, card.y + card.h / 2 + 8, 136, 92);
          const sticker = this.pageArt.fit(c, 'sticker_yellow', card.x + 40, card.y + 22, 78, 60);
          this.text(tx('超值'), card.x + 40, this.pageArt.faceMiddle('sticker_yellow', card.y + 22 - sticker.h / 2, sticker.w, sticker.h, true), 13, C.ink, 'center', 800, 58);
          this.line(card.x + 164, card.y + 16, card.x + 164, card.y + card.h - 16, C.rule, 2);
          this.text(tx('超值礼包'), card.x + 268, card.y + 26, 23, C.ink, 'center', 800, 190);
          const hh = Math.floor(left / 3600000), mm = Math.floor(left / 60000) % 60, ss = Math.floor(left / 1000) % 60;
          const pill = { x: card.x + 212, y: card.y + 42, w: 112, h: 24 };
          const pillDrawn = this.pageArt.nine(c, 'pill_timer', pill.x, pill.y, pill.w, pill.h);
          if (!pillDrawn) this.panel(pill, '#f6d6cd', 12);
          this.row(pill.x + pill.w / 2, pillDrawn ? this.pageArt.faceMiddle('pill_timer', pill.y, pill.w, pill.h) : pill.y + pill.h / 2, [{ icon: 'icon_clock', w: 18, h: 18 }, { lines: [{ text: `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`, size: 13, color: C.ink }] }], pill.w - 12, 5);
          const items = Object.values(productDef('super_pack')!.items ?? {}).reduce((sum, n) => sum + (n ?? 0), 0);
          this.text(tx('{0} 金币 + {1} 个道具', productDef('super_pack')!.coins, items), card.x + 268, card.y + 84, 15, C.ink, 'center', 800, 196);
          moss('super_pack', { x: card.x + 196, y: card.y + 98, w: 150, h: 36 });
          y += card.h + 10;
        }
        if (!this.noAds) {
          const card = { x: 8, y, w: 374, h: 124 };
          if (!this.pageArt.nine(c, 'card_offer', card.x, card.y, card.w, card.h)) this.panel(card, '#fbe7d4', 26, '#d9b59b');
          this.pageArt.fit(c, 'art_no_ads', card.x + 84, card.y + card.h / 2, 130, 92);
          this.line(card.x + 164, card.y + 14, card.x + 164, card.y + card.h - 14, C.rule, 2);
          this.text(tx('去广告'), card.x + 268, card.y + 22, 22, C.ink, 'center', 800, 190);
          // One benefit since 1.1.1 (no interstitials any more): rewarded entries pay out without a video.
          this.pageArt.fit(c, 'icon_check', card.x + 186, card.y + 56, 16, 14);
          this.text(tx('看视频的奖励直接领取'), card.x + 198, card.y + 56, 13, C.ink, 'left', 800, 170);
          moss('no_ads', { x: card.x + 196, y: card.y + 82, w: 150, h: 36 });
          y += card.h + 10;
        }
        heading(tx('金币包'));
        COIN_PACKS.forEach((def, i) => {
          const card = { x: i % 2 ? 199 : 8, y: y + Math.floor(i / 2) * 132, w: 183, h: 124 };
          if (!this.pageArt.nine(c, 'card_pack', card.x, card.y, card.w, card.h)) this.panel(card, '#fbe7d4', 24, '#d9b59b');
          this.text(tx('{0} 金币', def.coins), card.x + card.w / 2, card.y + 20, 17, C.ink, 'center', 800, card.w - 20);
          this.pageArt.fit(c, `art_coins_${i + 1}` as PageSprite, card.x + card.w / 2, card.y + 56, 120, 50);
          const bonus = coinBonus(def, this.storePrices);
          if (bonus) { this.pageArt.fit(c, 'tag_bonus', card.x + card.w - 34, card.y + 44, 60, 26); this.text(`+${bonus}%`, card.x + card.w - 30, card.y + 44, 13, C.cream, 'center', 800, 46); }
          moss(def.id, { x: card.x + 22, y: card.y + 84, w: card.w - 44, h: 34 });
        });
        y += Math.ceil(COIN_PACKS.length / 2) * 132 + 4;
        const restore = { x: 90, y, w: 210, h: 34 };
        hitIn('restore', restore);
        c.save(); this.pressScale('restore', restore);
        if (!this.pageArt.nine(c, 'chip', restore.x, restore.y, restore.w, restore.h)) this.panel(restore, '#fbe7d4', 17);
        this.text(tx('恢复购买'), 195, restore.y + restore.h / 2, 15, C.ink, 'center', 800, restore.w - 30);
        c.restore();
        y += restore.h + 16;
      }
    }
    this.shopHeight = y + this.shopScroll - view.y;
    c.restore();
    // Fixed header: back, title with coins, then the two tabs.
    this.backButton();
    this.pageTitle(tx('商城'), top + 18);
    const tabs: ['boosters' | 'coins', PageSprite, string][] = [['boosters', 'icon_rocket', tx('道具')], ['coins', 'icon_coins_tab', tx('金币礼包')]];
    tabs.forEach(([tab, icon, label], i) => {
      const r = { x: 12 + i * 184, y: top + 44, w: 182, h: 46 }, on = this.shopTab === tab, id = `tab:${tab}`;
      this.hit(id, r);
      c.save(); this.pressScale(id, r);
      const art = on ? 'tab_on' : 'tab_off', drawn = this.pageArt.nine(c, art, r.x, r.y, r.w, r.h);
      if (!drawn) this.panel(r, on ? '#c8583f' : '#fbe7d4', 20);
      // Large words (contrast on the terracotta tab); a label too long for them beside the icon goes without it.
      c.font = `800 ${LARGE_WORDS}px ${FONT}`;
      const roomy = typeof c.measureText !== 'function' || c.measureText(label).width <= r.w - 12 - 32;
      this.row(r.x + r.w / 2, drawn ? this.pageArt.faceMiddle(art, r.y, r.w, r.h) : r.y + r.h / 2, [...(roomy ? [{ icon, w: 26, h: 26 }] : []), { lines: [{ text: label, size: LARGE_WORDS, color: on ? C.cream : C.ink }] }], r.w - 12, 6);
      c.restore();
    });
    // A slim clay scroll bar while the list is longer than the view.
    if (this.shopHeight > view.h + 4) {
      const track = { x: 382, y: view.y + 6, w: 5, h: view.h - 12 }, k = view.h / this.shopHeight;
      this.pageArt.nine(c, 'scroll_track', track.x, track.y, track.w, track.h);
      const thumbH = Math.max(30, track.h * k), thumbY = track.y + (track.h - thumbH) * (this.shopScroll / Math.max(1, this.shopHeight - view.h));
      this.pageArt.nine(c, 'scroll_thumb', track.x, thumbY, track.w, thumbH);
    }
    if (this.previewAsk) this.drawPreviewAsk();
  }
  /** The free preview's sheet: what it gives and that nothing is charged or kept, then start or cancel. */
  private drawPreviewAsk() {
    const c = this.ctx, b = this.sheetRect(330);
    this.drawSheet(b);
    this.hitsFloor = this.hits.length;
    this.plaque(tx('付费商品预览'), 195, b.y + 4, 230);
    // The two paragraphs in the room between the title and the buttons, smaller type for longer languages.
    const paragraphs = [tx('免费体验全部 {0} 件付费商品，到账和权益与真实购买一样。', PRODUCTS.length), tx('预览使用临时存档，不会扣费；退出预览或关闭游戏后，恢复原来的进度。')];
    const room = b.h - 64 - 150, width = b.w - 52;
    let size = 16, lines = paragraphs.map(text => this.wrapLines(text, width, size, 800));
    while (size > 12 && lines.flat().length * size * 1.45 + 10 > room) { size--; lines = paragraphs.map(text => this.wrapLines(text, width, size, 800)); }
    let y = b.y + 52 + (room - lines.flat().length * size * 1.45 - 10) / 2 + size * .7;
    for (const paragraph of lines) { for (const line of paragraph) { this.text(line, 195, y, size, C.ink, 'center', 800, width); y += size * 1.45; } y += 10; }
    const start = { x: b.x + 30, y: b.y + b.h - 140, w: b.w - 60, h: 56 }, cancel = { x: b.x + 30, y: b.y + b.h - 74, w: b.w - 60, h: 52 };
    this.hit('previewStart', start); this.hit('previewCancel', cancel);
    c.save(); this.pressScale('previewStart', start); this.pageButton(null, 'btn_terracotta', start, tx('开始预览'), 22); c.restore();
    c.save(); this.pressScale('previewCancel', cancel); this.pageButton(null, 'btn_mint', cancel, tx('取消'), 20); c.restore();
  }
  private star(x: number, y: number, r: number, color = '#ffd77c') {
    const c = this.ctx; c.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const n = i % 2 ? r * .47 : r; if (!i) c.moveTo(x + Math.cos(a) * n, y + Math.sin(a) * n); else c.lineTo(x + Math.cos(a) * n, y + Math.sin(a) * n); }
    c.closePath(); c.fillStyle = color; c.fill();
  }
  private clearDelay(effect: { cx: number; cy: number }, p: Cell) {
    return FEEL.clearDelay + (Math.abs(p.x - effect.cx) + Math.abs(p.y - effect.cy)) * FEEL.clearStagger;
  }
  /** Puffs along the landed piece's outer edge. */
  private dust(cells: Cell[]) {
    const now = Date.now(), set = new Set(cells.map(p => `${p.x},${p.y}`));
    for (const p of cells) {
      if (set.has(`${p.x},${p.y + 1}`)) continue;
      for (let i = 0; i < 2; i++) {
        const x = this.board.x + (p.x + .2 + Math.random() * .6) * this.cell, y = this.board.y + (p.y + .95) * this.cell;
        this.particles.push({ x, y, vx: (Math.random() - .5) * 70, vy: -10 - Math.random() * 25, size: 3 + Math.random() * 4, color: '#cfe6ff', born: now, life: 260 + Math.random() * 140, dust: true });
      }
    }
    this.particles = this.particles.slice(-200);
  }
  /** A defused timed bomb (1.3.0): a ring of gold sparks and red-yellow stripe chips bursting out of its cell. */
  private defuseFx(cells: Cell[]) {
    const now = Date.now();
    for (const p of cells) {
      const x = this.board.x + (p.x + .5) * this.cell, y = this.board.y + (p.y + .5) * this.cell;
      for (let i = 0; i < 12; i++) {
        const a = i / 12 * Math.PI * 2 + Math.random() * .3, v = 110 + Math.random() * 70;
        this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, size: 3 + Math.random() * 2.5, color: '#ffd24a', born: now, life: 480 + Math.random() * 160, star: true });
      }
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + (Math.random() - .5) * 2.6, v = 80 + Math.random() * 90;
        this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: this.cell * (.14 + Math.random() * .08), color: i % 2 ? '#e2412b' : '#f2c94c', born: now, life: 560 + Math.random() * 200 });
      }
    }
    this.particles = this.particles.slice(-200);
  }
  /** A timed bomb going off: brown stone dust puffs over the blocks that turned to stone. */
  private fizzleFx(cells: Cell[]) {
    const now = Date.now();
    for (const p of cells) for (let i = 0; i < 3; i++) {
      const x = this.board.x + (p.x + .2 + Math.random() * .6) * this.cell, y = this.board.y + (p.y + .3 + Math.random() * .5) * this.cell;
      this.particles.push({ x, y, vx: (Math.random() - .5) * 60, vy: -15 - Math.random() * 30, size: 4 + Math.random() * 5, color: '#a58460', born: now, life: 420 + Math.random() * 200, dust: true });
    }
    this.particles = this.particles.slice(-200);
  }
  /** Crate hits throw a few wood chips that tumble and fall. */
  private chips(cells: Cell[]) {
    const now = Date.now();
    for (const p of cells) for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (Math.random() - .5) * 2.4;
      this.particles.push({ x: this.board.x + (p.x + .5) * this.cell, y: this.board.y + (p.y + .5) * this.cell, vx: Math.cos(a) * (60 + Math.random() * 80), vy: Math.sin(a) * (90 + Math.random() * 70),
        size: 10 + Math.random() * 6, color: '#e9a24a', born: now, life: 520 + Math.random() * 200, chip: `fx_chip_${(i + p.x + p.y) % 4}` as PageSprite });
    }
    this.particles = this.particles.slice(-200);
  }
  private drawFloats(now: number) {
    const c = this.ctx;
    this.floats = this.floats.filter(f => now - f.at < f.dur);
    for (const f of this.floats) {
      const t = (now - f.at) / f.dur;
      if (t < 0) continue;
      const pop = t < .16 ? .6 + .55 * Math.sin(t / .16 * Math.PI * .7) : 1;
      c.save(); c.globalAlpha = t > .7 ? (1 - t) / .3 : 1;
      c.translate(f.x, f.y - t * 30); c.scale(pop, pop);
      if (f.sprites && this.praiseArt.drawRun(c, f.sprites, 0, 0, f.size * (f.sprites.length === 1 ? 1.5 : 1.15), -2)) { c.restore(); continue; }
      this.shadowText(tx(f.text), 0, 0, f.size, 850, f.color, { color: '#5a332288', blur: f.size * .18, offsetY: f.size * .08 }); c.restore();
    }
  }
  private burst(cells: (Cell & { tone?: number })[], combo = 0, cx = 3.5, cy = 3.5) {
    const start = Date.now();
    for (const p of cells) {
      const now = start + this.clearDelay({ cx, cy }, p) + FEEL.clearFlash;
      const tone = TONES[(p.tone ?? 0) % TONES.length];
      // Clay crumbs (P04): chunks of the cleared tile itself fly up and fall; now and then a gold spark.
      for (let i = 0; i < (combo > 1 ? 4 : 3); i++) {
        const angle = -Math.PI / 2 + (Math.random() - .5) * 2.4, speed = 60 + Math.random() * (combo > 1 ? 150 : 110), piece = .26 + Math.random() * .2;
        this.particles.push({ x: this.board.x + (p.x + .5) * this.cell, y: this.board.y + (p.y + .5) * this.cell,
          vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: this.cell * (.2 + Math.random() * .16),
          color: tone.base, born: now, life: 520 + Math.random() * 260, shard: (p.tone ?? 0) % TONES.length,
          crop: [Math.random() * (1 - piece), Math.random() * (1 - piece), piece] });
      }
      if ((p.x + p.y) % 3 === 0) this.particles.push({ x: this.board.x + (p.x + .5) * this.cell, y: this.board.y + (p.y + .5) * this.cell,
        vx: (Math.random() - .5) * 120, vy: -70 - Math.random() * 90, size: 3 + Math.random() * 2, color: '#ffc93a', born: now, life: 500, star: true });
    }
    this.particles = this.particles.slice(-200);
  }
  /**
   * The win celebration after star-ring-mobile (src/ui/win-fx.ts): a flash, rays and a ring from the board, confetti
   * cannons from both bottom corners and four fireworks (their sounds and taps in playWinCues), the board shaken.
   */
  /** `now` is the result's own time (resultAt): the firework cues are keyed to it, so a millisecond between the two
   * calls must not split them (1.0.6 left the fireworks silent whenever the clock ticked in between). */
  private celebrate(now = this.resultAt || Date.now()) {
    const left = -this.offsetX / this.scale;
    this.winFx = makeWinFx(now, this.board.x + this.board.w / 2, this.board.y + this.board.h / 2, this.board.y + this.board.h + 20, left, this.width / this.scale, this.logicalH);
    this.shake = { at: now, power: 7 };
  }
  /**
   * The win sequence's sounds, each once per result at its moment: the fireworks; on the level sheet each earned star as
   * it lands and the coins as they roll (WIN timeline). A moment long past (the app was away) stays silent.
   */
  private playWinCues(now: number) {
    if (this.state.status !== 'won' || !this.resultAt) return;
    if (this.winCues.at !== this.resultAt) this.winCues = { at: this.resultAt, played: new Set() };
    const cue = (key: string, ms: number, play: () => void) => {
      const age = now - this.resultAt - ms;
      if (age < 0 || this.winCues.played.has(key)) return;
      this.winCues.played.add(key);
      if (age < 400) try { play(); } catch { /* Sound is optional. */ }
    };
    if (this.winFx?.at === this.resultAt) for (let i = 0; i < 4; i++) cue(`firework${i}`, (WIN.fireworkAt + i * WIN.fireworkGap) * 1000, () => { this.sound.firework(); this.feedback('tick'); });
    if (!this.levelDefinition || this.overlay) return;
    const sheet = WIN.sheetMs, stars = this.settlement?.stars ?? 1;
    for (let i = 0; i < stars; i++) cue(`star${i}`, sheet + (WIN.starAt + i * WIN.starGap + WIN.starS * .6) * 1000, () => this.sound.star(i));
    if ((this.settlement?.coinsGranted ?? 0) + this.doubledBonus > 0) cue('coins', sheet + WIN.coinsAt * 1000, () => this.sound.coins());
  }
  private drawParticles(now: number) {
    const c = this.ctx; this.particles = this.particles.filter(p => now - p.born < p.life);
    for (const p of this.particles) {
      if (now < p.born) continue;
      if (p.dust) {
        const k = (now - p.born) / p.life, e = (now - p.born) / 1000;
        c.save(); c.globalAlpha = .5 * (1 - k); c.fillStyle = p.color;
        c.beginPath(); c.arc(p.x + p.vx * e, p.y + p.vy * e, p.size * (1 + k), 0, Math.PI * 2); c.fill(); c.restore();
        continue;
      }
      if (p.shard !== undefined && p.crop) {
        const e = (now - p.born) / 1000, [u, v, k] = p.crop;
        c.save(); c.globalAlpha = Math.min(1, (p.life - (now - p.born)) / 200);
        c.translate(p.x + p.vx * e, p.y + p.vy * e + 520 * e * e); c.rotate(e * (p.vx > 0 ? 6 : -6));
        if (!this.pageArt.part(c, TILE_IDS[p.shard], u, v, k, k, -p.size / 2, -p.size / 2, p.size, p.size)) { c.fillStyle = p.color; c.fillRect(-p.size / 2, -p.size / 2, p.size, p.size); }
        c.restore();
        continue;
      }
      if (p.chip && this.pageArt.has(p.chip)) {
        const e = (now - p.born) / 1000;
        c.save(); c.globalAlpha = Math.min(1, (p.life - (now - p.born)) / 180);
        c.translate(p.x + p.vx * e, p.y + p.vy * e + 420 * e * e); c.rotate(e * (p.vx > 0 ? 7 : -7));
        this.pageArt.fit(c, p.chip, 0, 0, p.size, p.size); c.restore();
        continue;
      }
      const elapsed = (now - p.born) / 1000; c.save(); c.globalAlpha = Math.min(1, (p.life - (now - p.born)) / 200); c.translate(p.x + p.vx * elapsed, p.y + p.vy * elapsed + 150 * elapsed * elapsed); c.rotate(elapsed * 3); c.fillStyle = p.color; if (p.star) this.spark(0, 0, p.size * 1.4, p.color); else c.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * .65); c.restore();
    }
  }
}
