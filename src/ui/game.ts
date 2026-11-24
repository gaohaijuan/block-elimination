import { advanceLevelTime, applyBomb, findHint, applyBulldozer, canPlacePiece, createGame, createLevel, getLevelGoals, getLevelTimeRemaining, isLevelExpired, getPieceBounds, hasMove, hasPlacement, placePiece, refreshPieces, requestHint, reviveGame, rotatePiece, unlockExtraSlot, TUTORIAL_MOVE, findLevel, STEEL, CRATE, CRATE_CRACKED, type Cell, type Destruction, type GameState, type Hint, type Piece } from '../core/game';
import { LEVELS } from '../core/levels';
import { applyLevelVersion, judgeVersion, levelTarget, levelVersions, shippedVersion } from '../core/level-tuning';
import { casualMove, CheckTally, startCheckGame, stepCheckGame, type BotKind, type CheckGame, type CheckResult } from '../core/bots';
import { changedLevels, pickVersion, resolveVersion, sanitizeTuner, setPreset, TUNER_PRESETS, type TunerState } from '../tuner/model';
import { drawTuner, drawTunerGrid, type TunerTheme, type TunerVerdict } from '../tuner/panel';
import type { LevelDefinition, LevelGoalKind } from '../core/level-types';
import type { RewardedGateway, RewardPlacement, RewardResult } from '../services/rewarded';
import { getNextLevelIndex, isLevelUnlocked, markLessonSeen, markLevelComplete, sanitizeCampaign, type CampaignProgress } from '../services/campaign';
import { completeLevel, rateLevelStars, consumeInventory, doubleReward, grantInventory, purchaseInventory, sanitizeEconomy, TOOL_PRICES, type CompletionReward, type EconomyState, type InventoryKind } from '../services/economy';
import type { AnalyticsGateway, AnalyticsParams } from '../services/analytics';
import { recordTask, sanitizeTasks, type TaskKind } from '../services/tasks';
import { adShown, countBreak, interstitialDue, startPacing, type AdPacing, type InterstitialGateway } from '../services/interstitial';
import { grantPurchase, productDef, type BillingGateway, type ProductId, type StorePrice } from '../services/purchases';
import { createUnavailableLeaderboard, type LeaderboardGateway, type LeaderboardResult, type LeaderboardScope } from '../services/leaderboard';
import { COLOR_NAMES, TILE_IDS, STAR_TILE_IDS } from '../core/colors';
import { UiAssets } from './assets';
import { isLevelUntimed } from '../core/game';
import { Sound } from './sound';
import { PraiseArt, digitSprites, wordSprite } from './praise';
import { PageArt } from './page-art';
import { SUBPACKAGES, PRAISE_PACK, type ArtPack } from './packs';
import type { PageSprite } from './pages-data';
import {
  CHECKIN_REWARDS, FREE_COINS, PACK_CONTENTS, PACK_PRICE, STAMINA_MAX, STAMINA_REFILL_PRICE, addStamina, buyPack, checkinStatus,
  claimCheckin, claimFreeCoins, dayKey, freeCoinsLeft, refillStamina, regenStamina, sanitizeMeta, staminaWaitMs, useStamina,
  type MetaState, type Reward,
} from '../services/meta';
import type { PraiseSprite } from './praise-data';
import { t as tx, N, LOCALES, getLocale, setLocale, isLocale, fontStack, type Locale } from '../i18n';

type Rect = { x: number; y: number; w: number; h: number };
type Drag = { index: number; startX: number; startY: number; x: number; y: number; touch: boolean; moved: boolean; liftAt: number; lineKey: string };
type Particle = { x: number; y: number; vx: number; vy: number; size: number; color: string; born: number; life: number; star?: boolean; dust?: boolean; chip?: PageSprite };
type FloatText = { text: string; x: number; y: number; at: number; color: string; size: number; dur: number; sprites?: PraiseSprite[] };
type ColorCell = Cell & { tone: number };
type ClearFx = { at: number; cells: ColorCell[]; rows: number[]; columns: number[]; combo: number; tone: number; cx: number; cy: number };
type ReturnFx = { at: number; index: number; piece: Piece; x: number; y: number };
type DestructivePower = 'bomb' | 'bulldozer';
/** Reward placements that belong to in-game tools (the rest are home-screen rewards). */
type PowerPlacement = Exclude<RewardPlacement, 'stamina' | 'checkinDouble' | 'freeCoins' | 'extraSlot'>;
type Options = {
  canvas: any; width: number; height: number; pixelRatio: number; safeTop?: number; safeBottom?: number; headerCenterY?: number;
  requestFrame: (callback: (time: number) => void) => number; cancelFrame: (id: number) => void;
  onFeedback?: (kind: 'place' | 'clear' | 'win' | 'tick') => void; onStatus?: (text: string) => void;
  /** Loading screen finished (art loaded or timed out); `ms` since the app was created. */
  onBooted?: (ms: number) => void;
  audioFactory?: () => AudioContext | null; initialSound?: boolean; onSoundChange?: (on: boolean) => void; version?: string;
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
  /** Store app: interstitials between results (src/services/interstitial.ts). */
  interstitial?: InterstitialGateway;
  /** Store app: play events (src/services/analytics.ts). */
  analytics?: AnalyticsGateway;
  /** Store app: Google UMP privacy options (a settings entry appears when the region requires it). */
  privacy?: { required(): boolean; show(): Promise<void> };
  /** Cloud ad switch (src/services/remote-ads.ts); false hides every ad entry. Absent = shown (previews). */
  adsAvailable?: () => boolean;
  initialBest?: number; onBest?: (score: number) => void;
  tutorialSeen?: boolean; onTutorialSeen?: () => void;
  initialCampaign?: unknown; onCampaignChange?: (progress: CampaignProgress) => void;
  initialEconomy?: unknown; onEconomyChange?: (economy: EconomyState) => void;
  leaderboard?: LeaderboardGateway;
  testUnlockAll?: boolean;
  testConvenience?: boolean;
  imageFactory?: () => any;
  assetBasePath?: string;
  /** Mini game subpackages (src/ui/packs.ts). Without it every image loads from assetBasePath at once. */
  assetPacks?: AssetPacks;
};
export type AssetPacks = {
  /** Downloads one subpackage; resolves false on failure. `onProgress` gets 0–1. */
  load(name: Exclude<ArtPack, 'main'>, onProgress: (progress: number) => void): Promise<boolean>;
  /** Folder holding that subpackage's files, e.g. 'art/'. */
  base(name: Exclude<ArtPack, 'main'>): string;
};
const LEAVE_SHEET_H = 316;
/** How far the result ribbon rises above its panel. */
const RESULT_RIBBON = 40;
/** The loading screen gives up waiting after this long and opens the game with whatever has arrived. */
const BOOT_TIMEOUT_MS = 12000;
const C = { bg: '#1c275b', ink: '#f4f7ff', muted: '#a8b9e3', line: '#526bb5', gold: '#ffd477', cream: '#263d79', green: '#62efcf', board: '#0b163b', empty: '#172b55' };
const TONES = [
  { light: '#ffaaa2', base: '#f75e58', dark: '#b83132', edge: '#ffddd4' },
  { light: '#ffe58c', base: '#fdc321', dark: '#bd8615', edge: '#fff2b4' },
  { light: '#b3ee77', base: '#75d239', dark: '#438d24', edge: '#e2ffba' },
  { light: '#86c5ff', base: '#2d86ef', dark: '#1455a7', edge: '#d9edff' },
  { light: '#e4a0ff', base: '#b857e9', dark: '#73339d', edge: '#f4dbff' },
];
/** Font stack for the current language (src/i18n); reset when the language changes. */
let FONT = fontStack();
// Difficulty tuner (docs/TUNER.md): names for curve roles and verdicts, and the live check's games per bot.
const ROLE_NAMES: Record<string, string> = { learn: '学习', easy: '简单', normal: '普通', hard: '困难', boss: 'Boss' };
const VERDICT_NAMES: Record<TunerVerdict, string> = { ok: '达标', easy: '偏易', hard: '偏难' };
const LIVE_CHECK_RUNS: Record<BotKind, number> = { expert: 8, casual: 40 };
const DOCK_KINDS: readonly InventoryKind[] = ['hint', 'rotate', 'refresh', 'bomb', 'bulldozer'];
const TOOL_NAMES: Record<InventoryKind, string> = { hint: N('提示'), rotate: N('旋转'), refresh: N('换块'), bomb: N('炸弹'), bulldozer: N('推土机') };
const TOOL_DETAILS: Record<InventoryKind, string> = { hint: N('标出一块方块和它的可放位置'), rotate: N('试转候选方块，放入后消耗一次'), refresh: N('将剩余候选变成容易放入的单格'), bomb: N('清除一片 3×3 区域，腾出新空间'), bulldozer: N('清空底部三排，让棋盘重新舒展') };
let appSequence = 0;
/** Feel tuning: lift, landing, clear stagger and shake. Times in ms, distances in cells. */
const FEEL = { liftMs: 110, touchLift: 1.25, mouseLift: .35, snapReach2: .72, landMs: 260, nudgeMs: 170, clearDelay: 40, clearStagger: 22, clearFlash: 70, clearShrink: 260, shakeMs: 300 };
const PRAISE = ['', N('漂亮!'), N('太棒了!'), N('完美!'), N('无敌了!')];
/**
 * Endless shows score / best / combo in the header and floats "+N" over each clear
 * (user decision 2026-11-17). Campaign levels still keep score and balances off the play screen.
 */
const SHOW_SCORE = true;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
/** Tree level map (block-tree-map A): two levels per tier hang off a block trunk; a boss (超难) level sits alone on the trunk. */
// Side levels alternate left / right one step apart (branches at staggered heights); hard and boss levels sit on the trunk.
const MAP_ROW = 94, MAP_STEP = 60, MAP_BASE = 84, MAP_TOP = 110, MAP_SIDE = 104, TRUNK_W = 48, TRUNK_H = 90;
// Branch art anchors as fractions of the slice (tree_slices.json): where it meets the trunk and the node.
const BRANCH = { left: { w: 344, h: 182, trunk: [323, 142], node: [21, 80] }, right: { w: 349, h: 148, trunk: [21, 116], node: [328, 68] } } as const;
type MapNode = { index: number; side: -1 | 0 | 1; wy: number; kind: 'normal' | 'hard' | 'boss' };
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
  private adPacing: AdPacing = startPacing(Date.now());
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
  private pendingDestruction: { kind: DestructivePower; at: number; impactMs: number; before: GameState; currentBoard: number[][]; column: number; charged: boolean; effect: Destruction; economy: EconomyState; version: number } | null = null;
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
  private overlay: 'levels' | 'lesson' | 'leaderboard' | 'settings' | 'acquire' | 'checkin' | 'stamina' | 'shop' | 'homeSettings' | 'language' | 'tuner' | null = null;
  /** Difficulty tuner (test builds): chosen versions, the level on screen and a running bot demo. */
  private tuner: TunerState = { preset: 'standard', picks: {} };
  private tunerLevel = 0;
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
  private mapNodesCache: MapNode[] | null = null;
  private suspendedEndless: { state: GameState; uses: Record<'refresh' | 'rotate' | 'revive', number>; grants: Record<'refresh' | 'rotate', number> } | null = null;
  private resultAt = 0;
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
    this.testUnlockAll = options.testUnlockAll === true;
    this.campaignProgress = sanitizeCampaign(options.initialCampaign);
    this.economy = sanitizeEconomy(options.initialEconomy);
    this.leaderboard = options.leaderboard ?? createUnavailableLeaderboard();
    this.state = createGame('endless', !options.tutorialSeen);
    this.runPrefix = `${Date.now().toString(36)}-${this.state.seed.toString(36)}-${++appSequence}`;
    if (this.state.tutorial) { try { options.onTutorialSeen?.(); } catch { /* Local storage must not block play. */ } }
    this.bestScore = Number.isFinite(options.initialBest) ? Math.max(0, Math.floor(options.initialBest!)) : 0;
    this.bestAtRun = this.bestScore;
    this.sound = new Sound(options.audioFactory ?? (() => null));
    setLocale(isLocale(options.locale) ? options.locale : 'zh-Hans'); FONT = fontStack();
    const packs = options.imageFactory ? options.assetPacks : undefined;
    const arrived = () => { this.checkBoot(); this.invalidate(); };
    this.praiseArt = new PraiseArt(options.imageFactory, (options.assetBasePath ?? 'assets/ui/').replace(/ui\/?$/, 'praise/'), arrived, Boolean(packs));
    this.pageArt = new PageArt(options.imageFactory, (options.assetBasePath ?? 'assets/ui/').replace(/ui\/?$/, 'pages/'), arrived, packs ? ['main'] : undefined);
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
    this.ctx = options.canvas.getContext('2d');
    this.assets = new UiAssets(options.imageFactory, options.assetBasePath, arrived);
    this.checkBoot();
    this.resize(options.width, options.height, options.pixelRatio, options.safeTop, options.safeBottom, options.headerCenterY);
    this.announce(this.state.tutorial ? tx('无限挑战。从三块中选出能填满空位的一块，学会消除后继续挑战最高分。') : tx('无限挑战。从空棋盘开始，填满整行或整列消除。'));
    if (!this.state.tutorial && options.startScreen !== 'game') this.goHome();
    this.refreshStore();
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
    const size = Math.min(360, Math.max(170, available - budget));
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
      if ((this.rotationMode && !this.overlay && this.state.status === 'playing') || (this.overlay === 'leaderboard' && this.rankingResult?.presentation === 'open-data') || (this.guideVisible() && now - this.guideAt! < GUIDE_ANIMATION_MS) || this.particles.length || now - this.flashAt < 320 || now - this.pop.at < 1000 || now - this.toast.at < 2300 || now - this.scoreAt < 420 || now - this.goalPulseAt < 700 || now - this.earnedStarAt < 850 || now - this.acquiredAt < 700 || now - this.rejected.at < 280 || (this.clearFx && now - this.clearFx.at < 1400) || (this.destructionFx && now - this.destructionFx.at < 1200) || (this.blastFx && now - this.blastFx.at < 700 + this.blastFx.centers.length * BLAST_STAGGER) || (this.placeFx && now - this.placeFx.at < FEEL.landMs) || (this.gainFx && now - this.gainFx.at < 780) || (this.returnFx && now - this.returnFx.at < 230) || (this.state.status !== 'playing' && now - this.resultAt < 1300) || this.floats.length || now - this.shake.at < FEEL.shakeMs || Math.round(this.displayScore) !== this.state.score || (this.drag?.moved && now - this.drag.liftAt < FEEL.liftMs + 30) || (this.overlay === 'stamina' && this.meta.stamina < STAMINA_MAX) || (this.overlay === 'levels' && this.mapFling)) this.invalidate();
    });
  }
  /**
   * Android back key: closes the top dialog or page, opens the pause menu during play, and returns false on the home
   * screen so the host can leave the app.
   */
  back(): boolean {
    if (this.disposed) return false;
    if (this.booting || this.rewardBusy || this.buying) return true;
    const o = this.overlay;
    this.pointerCancel();
    if (o === 'language') this.overlay = 'homeSettings';
    else if (o === 'checkin' || o === 'stamina' || o === 'shop' || o === 'homeSettings' || o === 'tuner') this.overlay = null;
    else if (o === 'leaderboard') { this.closeRanking(); return true; }
    else if (o === 'levels') { if (this.screen === 'home') this.overlay = null; else this.returnToEndless(); }
    else if (o === 'acquire') { void this.acquireAction(2); return true; }
    else if (o === 'settings') { this.leaveAction(0); return true; }
    else if (o === 'lesson') { this.dismissLesson(); return true; }
    else if (this.screen === 'home') return false;
    else if (this.state.status === 'playing') { this.openSettings(); return true; }
    else return true; // A result screen keeps its own buttons.
    this.invalidate();
    return true;
  }
  pause() { this.sound.suspend(); this.updateLevelClock(); this.paused = true; this.stopLevelClock(); this.pointerCancel(); if (this.frame !== null) this.options.cancelFrame(this.frame); this.frame = null; }
  resume() { if (this.disposed) return; this.sound.resume(); this.paused = false; this.levelClockAt = null; this.postponeGuide(); this.refreshStore(); this.invalidate(); }
  destroy() { this.stopAutoplay(); this.stopLiveCheck(); if (this.homeTimer !== null) clearTimeout(this.homeTimer); this.homeTimer = null; if (this.bootTimer !== null) clearTimeout(this.bootTimer); this.bootTimer = null; this.pause(); this.disposed = true; this.pendingDestruction = null; this.assets.dispose(); this.sessionVersion++; this.rankingVersion++; this.options.rewarded?.dispose(); this.leaderboard.dispose?.(); this.particles = []; this.clearFx = null; this.destructionFx = null; this.placeFx = null; this.gainFx = null; this.returnFx = null; }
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
  private notify(text: string) { this.toast = { text, at: Date.now() }; this.announce(text); this.invalidate(); }
  private feedback(kind: 'place' | 'clear' | 'win' | 'tick') { if (this.feedbackEnabled) this.options.onFeedback?.(kind); }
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
  private saveEconomy(economy: EconomyState) {
    this.economy = economy;
    try { this.options.onEconomyChange?.(economy); } catch { /* Keep in-memory rewards and inventory usable. */ }
  }
  private lessonKey() { return this.levelDefinition?.id ?? ''; }
  /** The first level of each mechanic (its learning level) explains it once. */
  private needsLesson() {
    return !!this.levelDefinition && this.levelDefinition.learning && !this.campaignProgress.lessonsSeen.includes(this.lessonKey());
  }
  private track(name: string, params?: AnalyticsParams) { try { this.options.analytics?.log(name, params); } catch { /* Never blocks play. */ } }
  /** Daily-task progress; a new day starts a fresh set. Tutorial moves never count. */
  private noteTask(kind: TaskKind, amount = 1) {
    if (this.state.tutorial) return;
    const today = dayKey(Date.now()), day = this.meta.tasks.date === today ? this.meta.tasks : sanitizeTasks(null, today);
    const next = recordTask(day, kind, amount);
    if (next !== this.meta.tasks) this.saveMeta({ ...this.meta, tasks: next });
  }
  /** A run just ended (won or lost; a revived run that ends again counts as the same game). */
  private noteResultTasks() {
    if (this.state.tutorial) return;
    if (!this.taskRunNoted) { this.taskRunNoted = true; this.noteTask('games'); }
    if (this.state.status === 'won' && this.levelDefinition) {
      this.noteTask('wins');
      if (rateLevelStars(this.levelDefinition.id, this.state.score) >= 3) this.noteTask('stars3');
    }
    if (this.state.status === 'lost' && this.state.mode === 'endless') this.noteTask('endless', this.state.score);
    if (this.levelDefinition) this.track('level_end', { level: this.levelDefinition.number, result: this.state.status, score: this.state.score,
      stars: this.state.status === 'won' ? rateLevelStars(this.levelDefinition.id, this.state.score) : 0 });
    else this.track('endless_end', { score: this.state.score, lines: this.state.lines });
  }
  private finishCampaignVictory() {
    if (!this.levelDefinition || this.state.status !== 'won') return;
    this.saveCampaign(markLevelComplete(this.campaignProgress, this.levelDefinition.id, undefined, this.testUnlockAll));
    if (this.settlement?.runId === this.levelRunId) return;
    const reward = completeLevel(this.economy, this.levelDefinition.id, this.state.score, this.levelRunId);
    if (reward) { this.settlement = reward; this.saveEconomy(reward.state); }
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
    if (this.leaveConfirm) {
      const b = this.sheetRect(LEAVE_SHEET_H);
      return [{ x: b.x + 30, y: b.y + 172, w: b.w - 60, h: 56 }, { x: b.x + 30, y: b.y + 238, w: b.w - 60, h: 56 }, { x: b.x + b.w - 40, y: b.y - 10, w: 48, h: 48 }];
    }
    const b = this.sheetRect(436);
    return [{ x: b.x + 20, y: b.y + 60, w: b.w - 40, h: 126 },
      ...[0, 1, 2].map(i => ({ x: b.x + 30, y: b.y + 204 + i * 66, w: b.w - 60, h: 56 })),
      { x: b.x + b.w - 40, y: b.y - 10, w: 48, h: 48 }];
  }
  private acquireButtons(): Rect[] {
    const b = this.sheetRect(374), ads = this.adsOn;
    // With ads off there is no video button (an empty hit box) and the coin purchase moves up into its place.
    return [
      ads ? { x: b.x + 16, y: b.y + 208, w: b.w - 32, h: 50 } : { x: 0, y: 0, w: 0, h: 0 },
      { x: b.x + 16, y: b.y + (ads ? 294 : 216), w: b.w - 32, h: 48 },
      { x: b.x + b.w - 42, y: b.y - 1, w: 44, h: 44 },
    ];
  }
  private openSettings() {
    this.stopRotation(); this.pointerCancel(); this.overlay = 'settings'; this.leaveConfirm = false; this.toast.at = 0;
    this.postponeGuide(); this.announce(tx('游戏设置。可调整音效和震动、继续游戏、重新开始或返回主页。')); this.invalidate();
  }
  private settingsAction(index: number) {
    if (index === 0) { this.feedbackEnabled = !this.feedbackEnabled; this.announce(this.feedbackEnabled ? tx('震动反馈已开启') : tx('震动反馈已关闭')); }
    else if (index === 2) this.reset();
    else if (index === 3) {
      // A campaign level already cost stamina, so leaving it asks first.
      if (this.state.mode === 'level' && this.state.status === 'playing') { this.leaveConfirm = true; this.announce(tx('返回主页？本关进度会保留，可回来继续。')); }
      else { this.goHome(); return; }
    }
    else { this.overlay = null; this.postponeGuide(); }
    this.invalidate();
  }
  /** Leave confirmation: [0] keep playing closes the menu, [1] goes home (the level stays resumable), [2] returns to settings. */
  private leaveAction(index: number) {
    this.leaveConfirm = false;
    if (index === 1) { this.goHome(); return; }
    if (index === 0) { this.overlay = null; this.postponeGuide(); }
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
      this.saveEconomy(grantInventory(this.economy, kind));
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
    if (!this.spendStamina()) return;
    this.track('level_start', { level: LEVELS[index].number });
    this.screen = 'game';
    if (this.state.mode !== 'level') this.suspendedEndless = { state: this.originalState(), uses: { ...this.powerUses }, grants: { ...this.powerGrants } };
    this.reset(createLevel(id));
    this.announce(this.levelSummary());
  }
  private continueCampaign() {
    if (this.state.mode === 'level' && this.state.status === 'playing') { this.screen = 'game'; this.overlay = null; this.invalidate(); return; }
    this.startLevel(LEVELS[getNextLevelIndex(this.campaignProgress)].id);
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
    if (this.overlay === 'levels') {
      if (within(p, this.rankButton())) { this.pendingButton = 50; return; }
      const cards = this.levelButtons(), menu = this.levelMenuButtons().findIndex(r => within(p, r));
      if (menu >= 0) { this.pendingButton = cards.length + menu; return; }
      // Inside the map a press may become a drag (scroll); it only opens a level if the finger barely moves.
      if (within(p, this.mapView())) {
        this.mapFling = null;
        this.mapDrag = { y: p.y, scroll: this.mapScroll, moved: false, at: Date.now(), v: 0 };
        this.pendingButton = cards.findIndex(r => within(p, r));
      }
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
        this.returnFx = { at: Date.now(), index, piece, ...position }; this.sound.drop();
        this.notify(this.state.tutorial ? target?.index === TUTORIAL_MOVE.index ? tx('对齐虚线空位再试试') : tx('这块放不下，换个形状试试') : tx('这里放不下，换个位置试试')); this.ghost = null; this.selected = -1;
      } else {
        this.drag = null;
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
  pointerCancel() { this.drag = null; this.pendingBoard = false; this.pendingButton = -1; this.ghost = null; this.returnFx = null; this.postponeGuide(); this.invalidate(); }
  private get cell() { return this.board.w / 8; }
  private dragPosition() {
    const d = this.drag!; const bounds = getPieceBounds(this.state.pieces[d.index]!);
    // Touch: the piece's bottom edge floats 1.25 cells above the finger so the finger never hides it.
    const lift = d.touch ? bounds.height * this.cell / 2 + this.cell * FEEL.touchLift : this.cell * FEEL.mouseLift;
    return { x: d.x - bounds.width * this.cell / 2, y: d.y - lift - bounds.height * this.cell / 2 };
  }
  /** Tray-resting position and cell size of a piece (shared by tray, lift and return animations). */
  private trayPlacement(index: number, piece: Piece) {
    const slot = this.slots[index], bounds = getPieceBounds(piece);
    const size = Math.min(30, (slot.w - 14) / bounds.width, (slot.h - 6) / bounds.height);
    return { x: slot.x + (slot.w - bounds.width * size) / 2, y: slot.y + (slot.h - bounds.height * size) / 2 - 1, size };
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
    if (lines && !wasTutorial) { this.noteTask('lines', lines); if (this.state.combo > 1) this.noteTask('combo'); }
    const now = Date.now();
    const cx = result.placed.reduce((sum, p) => sum + p.x, 0) / result.placed.length;
    const cy = result.placed.reduce((sum, p) => sum + p.y, 0) / result.placed.length;
    this.placeFx = { at: now, cells: result.placed.map(p => ({ ...p, tone })) };
    this.dust(result.placed);
    this.sound.place(result.placed.length);
    if (lines) {
      this.clearFx = { at: now, cells: cleared, rows: result.rows, columns: result.columns, combo: this.state.combo, tone, cx, cy };
      this.sound.clear(lines, this.state.combo);
      if (lines >= 2 || this.state.combo >= 3) this.shake = { at: now, power: Math.min(9, 1.5 + lines * 1.6 + this.state.combo * .5) };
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
        : goal.kind === 'crates' ? tx('木箱') : goal.kind === 'bombs' ? tx('炸弹') : tx('薄冰')} +${goal.delta}`)];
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
    if (!lines && this.state.combo > 0 && this.state.level?.comboMisses) this.notify(tx('连消保护：×{0} 没断，下一步要消哦', this.state.combo));
    if (result.blasts?.length) {
      this.blastFx = { at: now, centers: result.blasts };
      this.sound.boom();
      this.shake = { at: now, power: Math.min(12, 6 + result.blasts.length * 1.5) };
    }
    this.feedback(lines ? 'clear' : 'place');
    const ending = this.state.status === 'won' ? tx('挑战成功！') : this.state.status !== 'lost' ? '' : this.levelDefinition ? tx('挑战结束，可以重试本关或选择其他玩法。') : tx('没有可放位置，可看广告复活或重新挑战。');
    this.announce((this.levelDefinition ? tx('第 {0} 关：{1}', this.levelDefinition.number, getLevelGoals(this.state).map(goal => `${this.goalName(goal.kind, goal.color)} ${Math.min(goal.current, goal.target)}/${goal.target}`).join(tx('，'))) + tx('。')
      : tx('{0}分，已消除{1}条线。', this.state.score, this.state.lines)) + ending);
    if (wasTutorial) { this.notify(tx('学会啦！填满整行或整列，就会消除')); this.track('tutorial_complete'); }
    if (this.state.status !== 'playing') {
      this.resultAt = Date.now();
      if (this.state.status === 'won') {
        if (this.levelDefinition) this.finishCampaignVictory();
        this.feedback('win'); this.celebrate();
      }
    }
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
    this.state = next; this.sound.button();
    this.notify(tx('额外格已开启：每次一根随机直条，本关有效，可用可不用'));
  }
  private reset(nextState = this.state.level ? createLevel(this.state.level.id) : createGame('endless', false)) {
    this.stopLevelClock(); this.levelClockStarted = false; this.pendingDestruction = null;
    this.rotationGuideAt = 0;
    this.sessionVersion++; this.powerUses = { refresh: 0, rotate: 0, revive: 0 }; this.powerGrants = { refresh: 3, rotate: 3 }; this.rewardBusy = false; this.powerMessage = ''; this.rotationMode = false; this.rotationOriginals = null;
    this.levelRunId = `${this.runPrefix}-${this.sessionVersion}`; this.settlement = null; this.taskRunNoted = false;
    this.state = nextState; this.layoutSlots(); this.selected = -1; this.ghost = null; this.hint = null; this.drag = null; this.overlay = null; this.acquireKind = null; this.acquireMessage = ''; this.particles = []; this.floats = []; this.shake = { at: 0, power: 0 }; this.newBestShown = false; this.bestAtRun = this.bestScore; this.displayScore = nextState.score; this.lastStatus = nextState.status; this.flash = []; this.clearFx = null; this.blastFx = null; this.destructionFx = null; this.placeFx = null; this.gainFx = null; this.returnFx = null; this.rejected.at = 0; this.flashAt = 0; this.pop.at = 0; this.toast.at = 0; this.resultAt = 0; this.keyboardCell = { x: 0, y: 0 }; this.pendingButton = -1; this.pendingBoard = false; this.postponeGuide();
    this.resize(this.width, this.height, this.ratio, this.resizeMetrics.safeTop, this.resizeMetrics.safeBottom, this.resizeMetrics.headerCenterY);
    if (this.needsLesson()) this.overlay = 'lesson';
    this.announce(this.levelDefinition ? `${this.levelSummary()} · ${this.difficultyLabel()}` : tx('已从空棋盘重新开始无限挑战。')); this.invalidate();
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
    if (key === 'Escape') { this.overlay = null; this.stopRotation(); this.pointerCancel(); this.invalidate(); return true; }
    if (this.overlay === 'levels') {
      if (key === 'ArrowUp' || key === 'ArrowDown') { this.mapScroll = this.clampMapScroll(this.mapScroll + (key === 'ArrowUp' ? MAP_ROW : -MAP_ROW)); this.invalidate(); }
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
  private get privacyRequired() { try { return this.options.privacy?.required() === true; } catch { return false; } }
  /** The cloud switch changed: ad entries (and the campaign's ad-unlocked 4th slot) follow at once. */
  adsChanged() { if (this.disposed) return; this.layoutSlots(); this.invalidate(); }
  private requestReward(kind: RewardPlacement): Promise<RewardResult> {
    if (!this.adsOn) return Promise.resolve('unavailable');
    if (this.testConvenience || this.noAds) return Promise.resolve('completed');
    if (!this.options.rewarded) return Promise.resolve('unavailable');
    return this.options.rewarded.request(kind).then(result => {
      if (result === 'completed') this.adPacing = adShown(Date.now());
      this.track('ad_rewarded', { placement: kind, result });
      return result;
    });
  }
  private needsVideo(kind: PowerPlacement) {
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
    if ((kind === 'doubleCoins' || kind === 'revive') && !this.adsOn) return;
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
    if (kind === 'revive') {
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
      const next = consumeInventory(this.economy, kind); if (!next) return;
      this.noteTask('booster');
      const at = Date.now();
      this.pendingDestruction = { kind, at, impactMs: kind === 'bomb' ? 460 : 650,
        before: this.state, currentBoard: this.state.board, column: -1, charged: false,
        effect: destructive, economy: next, version: this.sessionVersion };
      this.rewardBusy = true; this.stopLevelClock(); this.pointerCancel();
      this.selected = -1; this.hint = null; this.clearFx = null; this.placeFx = null; this.gainFx = null; this.returnFx = null;
      this.destructionFx = { kind, at, area: destructive.area };
      this.resultAt = at + 2000; this.pop.at = 0; this.powerMessage = '';
      this.invalidate(); return;
    }
    if (kind === 'refresh') {
      const next = consumeInventory(this.economy, 'refresh'); if (!next) return; this.saveEconomy(next); this.noteTask('booster');
    }
    this.state = effect!.state; this.powerUses[kind]++; this.rotationMode = false; this.rotationOriginals = null;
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
    this.rewardBusy = true; this.powerMessage = tx('正在打开广告，请稍候'); this.invalidate();
    let result: RewardResult;
    try { result = await this.requestReward('doubleCoins'); } catch { result = 'error'; }
    if (this.disposed || version !== this.sessionVersion) return;
    this.rewardBusy = false;
    if (this.state !== state || this.settlement?.runId !== reward.runId) return;
    if (result !== 'completed') { this.powerMessage = result === 'cancelled' ? tx('未看完广告，金币未变化') : tx('广告暂不可用，金币未变化'); this.invalidate(); return; }
    const doubled = doubleReward(this.economy, reward.runId);
    if (doubled) { this.saveEconomy(doubled.state); this.settlement = { ...reward, canDouble: false }; this.powerMessage = tx('双倍已领取，额外 +{0} 金币', doubled.coinsGranted); }
    this.invalidate();
  }

  private advanceDestruction(now: number) {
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
      if (pending.kind === 'bomb' || cleared.length) { this.sound.boom(); this.shake = { at: now, power: pending.kind === 'bomb' ? 7 : 3 }; this.feedback('clear'); }
      const remaining = this.state.level?.timeRemainingMs;
      this.state = effect.state;
      if (this.state.level && remaining !== undefined) this.state = { ...this.state, level: { ...this.state.level, timeRemainingMs: remaining } };
      pending.currentBoard = this.state.board;
      if (!pending.charged) { this.saveEconomy(pending.economy); pending.charged = true; }
      if (cleared.length) {
        this.flash = cleared; this.flashAt = now; this.goalPulseAt = now;
        this.burst(cleared.map(cell => ({ ...cell, tone: Math.max(0, pending.before.board[cell.y][cell.x] - 1) })), 2);
        this.feedback('clear');
      }
    }
    if (pending.kind === 'bulldozer' && age < 740) return;
    this.pendingDestruction = null; this.rewardBusy = false; this.levelClockAt = null;
    this.resultAt = this.state.status === 'playing' ? 0 : now;
    this.notify(pending.kind === 'bomb' ? tx('炸弹已清除一片 3×3 区域') : tx('推土机已清除底部三排'));
    if (this.state.status === 'won') { this.finishCampaignVictory(); this.feedback('win'); this.celebrate(); }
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
  private drawRotateGlyph(x: number, y: number, size: number, now: number) {
    const angle = Math.max(0, now - this.rotationGuideAt) / 1200 * Math.PI * 2;
    this.ctx.save(); this.ctx.translate(x, y); this.ctx.rotate(angle);
    // Same glyph as the dock's rotate tool, so the spinning hint reads as that tool.
    if (this.pageArt.has('tool_rotate')) this.pageArt.fit(this.ctx, 'tool_rotate', 0, 0, size, size); else this.icon('icon_rotate', 0, 0, size);
    this.ctx.restore();
  }
  private button(r: Rect, label: string, style: 'primary' | 'secondary' | 'gold' = 'primary', enabled = true, textSize = 14) {
    this.skin(r, 'ui_button_' + (enabled ? style : 'disabled'));
    this.text(label, r.x + r.w / 2, r.y + r.h / 2 - .5, textSize,
      !enabled ? '#a3bbdb' : style === 'primary' ? '#073f3d' : style === 'gold' ? '#5c3809' : '#f2f7ff', 'center', 700, r.w - 16);
  }
  /**
   * Sets the font; in languages other than Simplified Chinese (whose layout the sizes were made for) a label wider
   * than `maxWidth` — by default the room to the page edge — shrinks, to 62% at most. Returns the width left to squeeze into.
   */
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
  /** Breaks `text` into lines no wider than `maxWidth`: at spaces where the language has them, else between words or characters. */
  private wrapLines(text: string, maxWidth: number, size: number, weight: number) {
    const c = this.ctx;
    c.font = `${weight} ${size}px ${FONT}`;
    const width = (s: string) => typeof c.measureText === 'function' ? c.measureText(s).width : s.length * size;
    const Segmenter = (Intl as { Segmenter?: new (locale: string, options: { granularity: 'word' }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
    const pieces = text.includes(' ') ? text.split(/(?<= )/) : Segmenter ? [...new Segmenter(getLocale(), { granularity: 'word' }).segment(text)].map(part => part.segment) : [...text];
    const lines: string[] = [];
    let line = '';
    for (const piece of pieces) {
      if (line && width(line + piece) > maxWidth) { lines.push(line.trimEnd()); line = piece.trimStart(); } else line += piece;
    }
    if (line) lines.push(line.trimEnd());
    return lines;
  }
  private text(text: string, x: number, y: number, size = 14, color = C.ink, align: CanvasTextAlign = 'left', weight = 400, maxWidth?: number) {
    const c = this.ctx, room = this.fitFont(text, weight, size, x, align, maxWidth);
    c.textAlign = align; c.fillStyle = color;
    if (room) c.fillText(text, x, this.inkY(text, y), room); else c.fillText(text, x, this.inkY(text, y));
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
    if (muted) { c.globalAlpha *= .42; if ('filter' in c) c.filter = 'grayscale(1)'; }
    if (!this.assets.draw(c, TILE_IDS[color], x, y, size, size))
      this.panel({ x: x + 1, y: y + 1, w: size - 2, h: size - 2 }, muted ? '#526687' : TONES[color].base, size * .1);
    c.restore();
  }
  /** Lab cells: tone 5 steel, 6 crate, 7 cracked crate. Code drawing is the fallback until the art loads. */
  private special(x: number, y: number, size: number, tone: number) {
    const art: PageSprite = tone === STEEL - 1 ? 'tile_steel' : tone === CRATE_CRACKED - 1 ? 'tile_crate_cracked' : 'tile_crate';
    if (this.pageArt.draw(this.ctx, art, x + size * .03, y + size * .03, size * .94, size * .94)) return;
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
    const star = piece.star && piece.cells[0];
    if (star) {
      this.ctx.save(); if (muted) { this.ctx.globalAlpha *= .42; if ('filter' in this.ctx) this.ctx.filter = 'grayscale(1)'; }
      this.collectibleStar(x + (star.x + .5) * size, y + (star.y + .5) * size, size, piece.color ?? 0);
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
        c.save(); c.globalAlpha = .05 + .09 * pulse; c.shadowColor = color; c.shadowBlur = 14;
        for (const y of rows) this.panel({ x: this.board.x, y: this.board.y + y * this.cell, w: this.board.w, h: this.cell }, '#ffffff', 4);
        for (const x of columns) this.panel({ x: this.board.x + x * this.cell, y: this.board.y, w: this.cell, h: this.board.h }, '#ffffff', 4);
        c.restore();
      }
    }
  }
  private draw() {
    const c = this.ctx; const now = Date.now();
    this.advanceDestruction(now); this.updateLevelClock(now);
    c.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    c.fillStyle = '#10275e'; c.fillRect(0, 0, this.width, this.height);
    this.assets.background(c, 0, 0, this.width, this.height);
    c.translate(this.offsetX, this.offsetY); c.scale(this.scale, this.scale);
    if (this.booting) { this.drawLoading(now); return; }
    if (this.state.status !== this.lastStatus) {
      if (this.state.status === 'lost') this.sound.over(); else if (this.state.status === 'won') this.sound.win();
      if (this.state.status !== 'playing') this.noteResultTasks();
      this.lastStatus = this.state.status;
    }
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
    else if (this.overlay === 'leaderboard') this.drawRanking();
    else if (this.overlay === 'checkin') this.drawCheckin(now);
    else if (this.overlay === 'stamina') this.drawStamina(now);
    else if (this.overlay === 'shop') this.drawShop(now);
    else if (this.overlay === 'homeSettings') this.drawHomeSettings();
    else if (this.overlay === 'language') this.drawLanguage();
    else if (this.overlay === 'tuner') { if (this.tunerView === 'grid') this.drawTunerGrid(); else this.drawTunerPage(); }
    else if (this.screen === 'game' && this.state.status !== 'playing' && now - this.resultAt > 520) this.drawModal();
    if (this.overlay === 'checkin' || this.overlay === 'stamina' || this.overlay === 'shop' || this.overlay === 'homeSettings' || this.overlay === 'language' || this.overlay === 'tuner') this.drawPageToast(now);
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
    else this.outlined('Block Spree', 195, top + 150, 44, '#ffd477');
    const bar = { x: 70, y: bottom - 150, w: 250, h: 16 };
    this.panel(bar, '#0a1d4fcc', 8, '#4fb4ff88');
    // Never draw a sliver narrower than the bar's rounded ends.
    if (progress > 0) this.panel({ x: bar.x + 2, y: bar.y + 2, w: Math.max(12, (bar.w - 4) * progress), h: bar.h - 4 }, '#ffc93a', 6);
    this.text(tx('加载中 {0}%', Math.floor(progress * 100)), 195, bar.y + 38, 16, '#e6f1ff', 'center', 700);
    this.text(tx('首次打开需要下载资源，请稍候'), 195, bar.y + 64, 12, '#a8c4ec', 'center', 400);
  }
  private drawGame(c: CanvasRenderingContext2D, now: number) {
    this.drawHeader(now); this.drawBoard(now); this.drawTray(now); this.drawPowers();
    if (this.guideVisible()) this.drawTutorialGuide(now);
    if (this.drag?.moved) {
      // Lift: grow from tray size to board size while flying up to the finger.
      const piece = this.state.pieces[this.drag.index]!, target = this.dragPosition(), from = this.trayPlacement(this.drag.index, piece);
      const k = easeOut(Math.min(1, (now - this.drag.liftAt) / FEEL.liftMs));
      const size = from.size + (this.cell - from.size) * k;
      c.save(); c.shadowColor = '#02081f88'; c.shadowBlur = 8 + 10 * k; c.shadowOffsetY = 4 + 8 * k;
      this.piece(piece, from.x + (target.x - from.x) * k, from.y + (target.y - from.y) * k, size, .96); c.restore();
    }
    this.drawReturn(now);
    this.drawParticles(now);
    this.drawGain(now);
    this.drawPop(now);
    this.drawFloats(now);
    if (now - this.toast.at < 2300 && this.state.status === 'playing' && !this.overlay) {
      c.save(); c.globalAlpha = Math.min(1, (2300 - (now - this.toast.at)) / 220);
      const tw = Math.min(350, this.toast.text.length * 13 + 34); const ty = this.board.y + this.board.h - 42;
      this.panel({ x: (390 - tw) / 2, y: ty, w: tw, h: 32 }, '#0b163bf0', 16); this.text(this.toast.text, 195, ty + 16, 12, '#edf7ff', 'center'); c.restore();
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
  private drawHeader(now: number) {
    const c = this.ctx, top = this.safeTop, settings = this.settingsButton();
    if (!this.pageArt.fit(c, 'btn_settings', settings.x + settings.w / 2, settings.y + settings.h / 2, 42, 42).w || !this.pageArt.has('btn_settings')) {
      this.skin(settings, 'ui_icon_button'); this.icon('icon_settings', settings.x + settings.w / 2, settings.y + settings.h / 2, 32);
    }
    this.text(this.state.tutorial ? tx('初次体验') : this.levelDefinition ? tx('第 {0} 关', this.levelDefinition.number) : tx('无限挑战'),
      195, top + 18, 22, '#f2f6ff', 'center', 750);
    const y = top + 42, h = this.headerScale < 1 ? 60 : 67, valueY = y + h * .68;
    const task = { x: 10, y: y - 5, w: 370, h: h + 10 };
    c.save();
    c.shadowColor = '#78f4d3'; c.shadowBlur = Math.max(0, 1 - (now - this.goalPulseAt) / 700) * 8;
    this.skin(task, 'ui_task_strip'); c.restore();
    if (this.state.tutorial) {
      this.text(tx('填满整行或整列即可消除'), 195, y + h / 2, 13, '#eef8ff', 'center', 600);
      return;
    }
    const goals = getLevelGoals(this.state);
    if (this.levelDefinition) {
      const width = 348 / Math.max(1, goals.length), countSize = 21;
      goals.forEach((goal, i) => {
        const x = 21 + width * i, done = goal.current >= goal.target;
        if (i) this.line(x, y + 12, x, y + h - 11, '#8fc7ff44');
        // Combo goals also show the live streak and whether the one free miss is still available.
        const comboLabel = goal.kind === 'combo' && this.state.combo > 0
          ? `${tx('当前×{0}', this.state.combo)} · ${this.state.level?.comboMisses ? tx('下一步要消') : tx('可空1步')}` : '';
        const shield = comboLabel && !this.state.level?.comboMisses && this.pageArt.has('icon_combo_shield');
        this.text(comboLabel || this.goalName(goal.kind, goal.color), x + width / 2 + (shield ? 9 : 0), y + 17, 13, comboLabel ? '#ffd77c' : '#d2e5ff', 'center', 600);
        if (shield) {
          const labelWidth = typeof c.measureText === 'function' ? c.measureText(comboLabel).width : comboLabel.length * 13;
          this.pageArt.fit(c, 'icon_combo_shield', x + width / 2 + 9 - labelWidth / 2 - 11, y + 16, 16, 17);
        }
        const center = x + width / 2;
        const progress = goal.current + '/' + goal.target, iconWidth = goal.kind === 'gems' ? 28 : goal.kind === 'lines' ? 42 : 24, gap = 4;
        c.font = `750 ${countSize}px ${FONT}`;
        const progressWidth = done ? 19 : typeof c.measureText === 'function' ? c.measureText(progress).width : progress.length * countSize * .58;
        const left = center - (iconWidth + gap + progressWidth) / 2;
        this.goalIcon(goal.kind, left + iconWidth / 2, valueY, goal.color);
        if (done) this.check(left + iconWidth + gap + progressWidth / 2, valueY, '#8ff1cf');
        else this.text(progress, left + iconWidth + gap, valueY + 1.5, countSize, '#f5f8ff', 'left', 750);
      });
    } else if (!SHOW_SCORE) {
      const stats = [
        { label: tx('消除行列'), value: tx('{0}行', this.state.lines) },
        { label: tx('当前连消'), value: tx('{0}次', this.state.combo) },
        { label: tx('挑战'), value: tx('无步数限制') },
      ];
      stats.forEach((stat, i) => {
        const x = 74 + i * 121;
        if (i) this.line(x - 60, y + 12, x - 60, y + h - 11, '#8fc7ff44');
        this.text(stat.label, x, y + 17, 12, '#c0d9f6', 'center');
        this.text(stat.value, x, valueY + 1.5, i === 2 ? 13 : 19, i === 2 ? '#ffe58a' : i === 1 && this.state.combo > 1 ? '#8ff1cf' : '#f2f7ff', 'center', 700);
      });
    } else {
      // Endless: score is the headline number; it rolls up instead of jumping.
      const shown = Math.round(this.displayScore), rolling = shown !== this.state.score;
      const stats = [
        { label: this.newBestShown ? tx('得分 · 新纪录') : tx('得分'), value: String(shown), size: rolling ? 23 : 21, color: '#ffe58a' },
        { label: tx('最高分'), value: String(Math.max(this.bestScore, this.state.score)), size: 19, color: '#f2f7ff' },
        { label: tx('当前连消'), value: tx('{0}次', this.state.combo), size: 19, color: this.state.combo > 1 ? '#8ff1cf' : '#f2f7ff' },
      ];
      stats.forEach((stat, i) => {
        const x = 74 + i * 121;
        if (i) this.line(x - 60, y + 12, x - 60, y + h - 11, '#8fc7ff44');
        this.text(stat.label, x, y + 17, 12, i === 0 && this.newBestShown ? '#ffd477' : '#c0d9f6', 'center', i === 0 && this.newBestShown ? 700 : 400);
        this.text(stat.value, x, valueY + 1.5, stat.size, stat.color, 'center', 750);
      });
    }
  }
  private coinIcon(x: number, y: number, r: number) {
    this.icon('icon_coin', x, y, r * 2.5);
  }
  private check(x: number, y: number, _color: string) {
    this.icon('icon_check', x, y, 19);
  }
  private goalIcon(kind: LevelGoalKind, x: number, y: number, color = 0) {
    if (kind === 'gems') this.icon('goal_star_outline', x, y, 28);
    else if (kind === 'color') this.tile(x - 12, y - 12, 24, color);
    else if (kind === 'lines') { if (this.pageArt.has('goal_lines')) this.pageArt.fit(this.ctx, 'goal_lines', x, y, 42, 26); else this.icon('goal_lines', x, y, 28); }
    else if (kind === 'crates') { if (!this.pageArt.has('goal_crate')) this.special(x - 12, y - 12, 24, CRATE - 1); else this.pageArt.fit(this.ctx, 'goal_crate', x, y, 26, 26); }
    else if (kind === 'bombs') { if (!this.pageArt.has('goal_bomb')) this.icon('icon_bomb', x, y, 26); else this.pageArt.fit(this.ctx, 'goal_bomb', x, y, 26, 27); }
    else if (kind === 'combo') { if (!this.pageArt.has('goal_combo')) this.text(tx('连'), x, y + 1, 19, '#ffd477', 'center', 900); else this.pageArt.fit(this.ctx, 'goal_combo', x, y, 24, 27); }
    else this.icon('goal_star_outline', x, y, 24);
  }
  private drawBoard(now: number) {
    const b = this.board, c = this.ctx;
    c.save();
    const impact = now - this.shake.at;
    if (impact < FEEL.shakeMs) {
      const power = this.shake.power * (1 - impact / FEEL.shakeMs) ** 2;
      c.translate(Math.sin(impact * .11) * power, Math.cos(impact * .15) * power * .6);
    }
    // Landing: the whole board gives a tiny downward nudge, like a block knocked into a tray.
    const landed = this.placeFx ? now - this.placeFx.at : 1000;
    if (landed < FEEL.nudgeMs) c.translate(0, Math.sin(landed / FEEL.nudgeMs * Math.PI) * 2.2);
    this.skin({ x: b.x - 9, y: b.y - 9, w: b.w + 18, h: b.h + 18 }, 'ui_icon_button');
    this.panel({ x: b.x - 1, y: b.y - 1, w: b.w + 2, h: b.h + 2 }, '#071b45', 6);
    const placing = this.placeFx && now - this.placeFx.at < FEEL.landMs ? this.placeFx : null;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      this.assets.draw(c, 'ui_empty_cell', b.x + x * this.cell, b.y + y * this.cell, this.cell, this.cell);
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
      c.shadowColor = '#ff9a3c'; c.shadowBlur = 24; c.strokeStyle = '#fff3c4'; c.lineWidth = 5 * (1 - t) + 1;
      c.beginPath(); c.arc(cx, cy, size * (.4 + 1.9 * Math.min(1, t * 1.8)), 0, Math.PI * 2); c.stroke();
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4 + i, d = size * (.6 + 2.2 * t);
        this.star(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2 + (1 - t) * 5, k % 2 ? '#ffe6a6' : '#ffffff');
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
      c.shadowColor = '#ffcb64'; c.shadowBlur = 12;
      const d = 46 * (1 - t * .12);
      if (!this.pageArt.has('tool_bomb')) this.icon('icon_bomb', 0, 0, d); else this.pageArt.fit(c, 'tool_bomb', 0, 0, d, d);
      c.restore();
      return;
    }
    const t = fx.kind === 'bomb' ? (age - 460) / 660 : age / 1100;
    if (t >= 1) { this.destructionFx = null; return; }
    c.save(); this.rounded(this.board.x, this.board.y, this.board.w, this.board.h, 6); c.clip();
    if (fx.kind === 'bomb') {
      c.globalAlpha = Math.max(0, 1 - t);
      this.panel({ x, y, w, h }, '#ffb65a55', 4);
      const radius = Math.max(2, w * .64 * Math.min(1, t * 2));
      c.shadowColor = '#ffad54'; c.shadowBlur = 24; c.strokeStyle = '#fff0b4'; c.lineWidth = 4 * (1 - t) + 1;
      c.beginPath(); c.arc(x + w / 2, y + h / 2, radius, 0, Math.PI * 2); c.stroke();
      for (let i = 0; i < 10; i++) {
        const angle = i * Math.PI / 5;
        this.star(x + w / 2 + Math.cos(angle) * radius, y + h / 2 + Math.sin(angle) * radius, 2 + (1 - t) * 4, '#ffe6a6');
      }
    } else {
      const modelW = this.cell * 3, modelH = modelW * .9;
      const progress = Math.min(1, t * 1.5), sweep = x - modelW / 2 + progress * (w + modelW);
      c.globalAlpha = Math.min(1, (1 - t) * 5);
      this.panel({ x: x, y: y + 2, w: Math.max(0, sweep - x), h: h - 4 }, '#ffe29a22', 3);
      this.icon('icon_bulldozer', sweep, y + h / 2, modelW, modelH);
      c.shadowColor = '#ffe08e'; c.shadowBlur = 10;
      this.line(sweep + modelW * .41, y + 6, sweep + modelW * .41, y + h - 6, '#fff0b488', 3);
    }
    c.restore();
  }
  private goalName(kind: LevelGoalKind, color?: number) {
    return kind === 'lines' ? tx('消除行列') : kind === 'gems' ? tx('收集星星') : kind === 'color' ? tx('{0}方块', tx(COLOR_NAMES[color ?? 0]))
      : kind === 'crates' ? tx('打碎木箱') : kind === 'bombs' ? tx('引爆炸弹') : kind === 'combo' ? tx('打出连消') : tx('清除薄冰');
  }
  /** Spoken level summary: number and goals. */
  private levelSummary(level = this.levelDefinition!) {
    return tx('第 {0} 关：{1}', level.number, level.goals.map(goal => `${this.goalName(goal.kind, goal.color)} ${goal.target}`).join(tx('，')));
  }
  private inventoryName(kind: InventoryKind) { return tx(TOOL_NAMES[kind]); }
  private collectibleStar(x: number, y: number, size: number, tone?: number) {
    if (tone === undefined) this.icon('goal_star_outline', x, y, size * .78);
    else this.assets.draw(this.ctx, STAR_TILE_IDS[((tone % STAR_TILE_IDS.length) + STAR_TILE_IDS.length) % STAR_TILE_IDS.length],
      x - size / 2, y - size / 2, size, size);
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
    for (const p of this.state.level!.gems) this.collectibleStar(b.x + (p.x + .5) * size, b.y + (p.y + .5) * size, size, Math.max(0, this.state.board[p.y][p.x] - 1));
  }
  private drawTray(now: number) {
    const c = this.ctx;
    if ((this.slots.length === 4) !== (this.state.mode === 'level' && !this.state.tutorial)) this.layoutSlots();
    const labelY = this.board.y + this.board.h + 14;
    const hasBlocked = this.state.pieces.some((_, i) => this.blocked(i));
    const label = this.state.tutorial ? tx('选出能填满空位的一块') : this.rotationMode ? tx('点选试转 · 拖入放置') : hasBlocked ? tx('灰块暂不可放') : '';
    if (label) this.text(label, 195, labelY, 10, this.state.tutorial || this.rotationMode ? '#a4f7e3' : C.muted, 'center');
    this.slots.forEach((originalSlot, i) => {
      const elapsed = now - this.rejected.at;
      const offset = this.rejected.index === i && elapsed < 280 ? Math.sin(elapsed / 23) * 3 * (1 - elapsed / 280) : 0;
      const slot = { ...originalSlot, x: originalSlot.x + offset };
      const piece = this.state.pieces[i];
      if (i === 3) this.drawExtraSlot(slot, !piece);
      if (this.state.tutorial && !piece) return;
      const blocked = this.blocked(i);
      if (!piece) return;
      const bounds = getPieceBounds(piece); const size = Math.min(30, (slot.w - (i === 3 ? 24 : 14)) / bounds.width, (slot.h - 6) / bounds.height);
      const returning = this.returnFx?.index === i && now - this.returnFx.at < 230;
      const pieceX = slot.x + (slot.w - bounds.width * size) / 2, pieceY = slot.y + (slot.h - bounds.height * size) / 2 - 1;
      this.piece(piece, pieceX, pieceY, size, this.drag?.index === i && this.drag.moved || returning ? .2 : blocked ? .65 : 1, blocked);
      if (this.hint?.index === i && !this.drag) {
        c.save(); c.strokeStyle = TONES[piece.color ?? 0].light; c.lineWidth = 2;
        this.rounded(pieceX - 5, pieceY - 5, bounds.width * size + 10, bounds.height * size + 10, 6); c.stroke(); c.restore();
        this.text(tx('提示方块'), slot.x + slot.w / 2, pieceY - 13, 10, TONES[piece.color ?? 0].light, 'center', 600);
      }
      if (this.rotationMode && !(this.drag?.index === i && this.drag.moved)) {
        c.save(); c.globalAlpha = .5;
        c.shadowColor = '#031d51'; c.shadowBlur = 5;
        this.drawRotateGlyph(slot.x + slot.w / 2, slot.y + slot.h / 2, 30, now); c.restore();
      }
    });
  }
  /** The 4th slot: a gold frame; while locked, a video badge and "+1格". */
  private drawExtraSlot(slot: Rect, locked: boolean) {
    // The gold frame stands taller than the slot so the "额外" tag rides above a 4-tall bar instead of covering it.
    const c = this.ctx, compact = slot.h < 90, up = compact ? 10 : 13, down = compact ? 4 : 7;
    const r = { x: slot.x + 1, y: slot.y - up, w: slot.w - 2, h: slot.h + up + down };
    c.save();
    if (this.pendingButton === 65) { const cx = r.x + r.w / 2, cy = r.y + r.h / 2; c.translate(cx, cy); c.scale(.95, .95); c.translate(-cx, -cy); }
    if (!this.pageArt.nine(c, 'slot_extra_frame', r.x, r.y, r.w, r.h)) {
      this.panel(r, locked ? '#ffd2591f' : '#ffd25912', 12);
      c.setLineDash(locked ? [5, 4] : []); c.lineWidth = 1.5; c.strokeStyle = '#ffd259aa';
      this.rounded(r.x, r.y, r.w, r.h, 12); c.stroke(); c.setLineDash([]);
    }
    // Locked: the same frame with a video badge and "+1格" invites the ad. Open: the "额外" tag on its top edge.
    if (locked) {
      const cy = r.y + r.h / 2;
      if (!this.noAds) this.pageArt.fit(c, 'icon_video', r.x + r.w / 2, cy - (compact ? 13 : 17), compact ? 36 : 44, compact ? 29 : 35);
      this.outlined(this.rewardBusy ? tx('加载中…') : tx('+1格'), r.x + r.w / 2, cy + (compact ? 16 : 21), compact ? 17 : 20, '#ffe38a', 'center', r.w - 16);
    } else if (this.pageArt.has('tag_extra')) {
      this.pageArt.fit(c, 'tag_extra', r.x + r.w / 2, r.y + 2, 54, 23);
      if (this.pageArt.blank('tag_extra')) this.text(tx('额外'), r.x + r.w / 2, r.y + 2, 11, '#5c3809', 'center', 800, 44);
    } else this.text(tx('额外'), r.x + r.w / 2, r.y + 9, 10, '#ffd77ccc', 'center', 700);
    c.restore();
  }
  private drawReturn(now: number) {
    const effect = this.returnFx;
    if (!effect) return;
    const elapsed = now - effect.at;
    if (elapsed >= 230 || !this.slots[effect.index]) { this.returnFx = null; return; }
    const slot = this.slots[effect.index], bounds = getPieceBounds(effect.piece);
    const targetSize = Math.min(30, (slot.w - 14) / bounds.width, (slot.h - 6) / bounds.height);
    const t = 1 - Math.pow(1 - elapsed / 230, 3);
    const x = slot.x + (slot.w - bounds.width * targetSize) / 2;
    const y = slot.y + (slot.h - bounds.height * targetSize) / 2 - 1;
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
        c.save(); c.globalAlpha = .7 * k; this.panel({ x: x + offset + 2, y: y + offset + 2, w: size - 4, h: size - 4 }, '#ffffff', size * .14); c.restore();
        continue;
      }
      const k = (local - FEEL.clearFlash) / FEEL.clearShrink;
      if (k >= 1) continue;
      const size = this.cell * 1.12 * (1 - k * k);
      c.save(); c.globalAlpha = 1 - k * .5;
      c.translate(x + this.cell / 2, y + this.cell / 2); c.rotate(k * .7 * ((p.x + p.y) % 2 ? 1 : -1));
      this.tile(-size / 2, -size / 2, size, p.tone); c.restore();
    }
    this.rounded(b.x, b.y, b.w, b.h, 4); c.clip();
    const flash = Math.max(0, 1 - elapsed / 95);
    c.globalAlpha = flash * .86;
    for (const row of effect.rows) this.panel({ x: b.x, y: b.y + row * this.cell, w: b.w, h: this.cell }, '#f4fcff', 1);
    for (const column of effect.columns) this.panel({ x: b.x + column * this.cell, y: b.y, w: this.cell, h: b.h }, '#f4fcff', 1);
    const travel = Math.min(1, Math.max(0, (elapsed - 35) / 430));
    c.globalAlpha = fade * .94; c.shadowColor = tone.base; c.shadowBlur = multiple ? 24 : 16;
    const tail = this.cell * (multiple ? 2.8 : 2.1);
    for (const row of effect.rows) {
      const y = b.y + row * this.cell, head = b.x - this.cell + (b.w + this.cell * 2) * travel;
      this.panel({ x: b.x, y: y + 2, w: b.w, h: this.cell - 4 }, `${tone.base}44`, 3);
      const beam = c.createLinearGradient(head - tail, y, head + this.cell * .55, y);
      beam.addColorStop(0, `${tone.base}00`); beam.addColorStop(.5, `${tone.base}77`); beam.addColorStop(.8, tone.light); beam.addColorStop(.89, '#ffffff'); beam.addColorStop(1, `${tone.light}00`);
      this.panel({ x: b.x, y: y + 1, w: b.w, h: this.cell - 2 }, beam as unknown as string, 2);
      if (travel < 1) this.line(head - this.cell * .38, y + this.cell / 2, head + this.cell * .24, y + this.cell / 2, '#ffffff', 3);
    }
    for (const column of effect.columns) {
      const x = b.x + column * this.cell, head = b.y - this.cell + (b.h + this.cell * 2) * travel;
      this.panel({ x: x + 2, y: b.y, w: this.cell - 4, h: b.h }, `${tone.base}44`, 3);
      const beam = c.createLinearGradient(x, head - tail, x, head + this.cell * .55);
      beam.addColorStop(0, `${tone.base}00`); beam.addColorStop(.5, `${tone.base}77`); beam.addColorStop(.8, tone.light); beam.addColorStop(.89, '#ffffff'); beam.addColorStop(1, `${tone.light}00`);
      this.panel({ x: x + 1, y: b.y, w: this.cell - 2, h: b.h }, beam as unknown as string, 2);
      if (travel < 1) this.line(x + this.cell / 2, head - this.cell * .38, x + this.cell / 2, head + this.cell * .24, '#ffffff', 3);
    }
    c.restore();
    if (multiple) {
      c.save(); c.globalAlpha = Math.sin(Math.min(1, elapsed / duration) * Math.PI) * .85;
      c.shadowColor = tone.base; c.shadowBlur = 22;
      this.rounded(b.x - 6, b.y - 6, b.w + 12, b.h + 12, 10);
      c.strokeStyle = tone.light; c.lineWidth = 2.5; c.stroke();
      const progress = Math.min(1, elapsed / 430);
      for (const x of [b.x, b.x + b.w]) for (const y of [b.y, b.y + b.h]) this.star(x, y, 3 + (1 - progress) * 6, '#e7fcff');
      c.restore();
    }
  }
  private drawGain(now: number) {
    const fx = this.gainFx;
    if (!fx) return;
    const t = (now - fx.at) / 780;
    if (t >= 1) { this.gainFx = null; return; }
    const c = this.ctx, tone = TONES[fx.tone % TONES.length];
    const goalCount = Math.max(1, getLevelGoals(this.state).length), goalWidth = 348 / goalCount;
    const endX = this.levelDefinition ? 21 + goalWidth * ((fx.goalIndex ?? 0) + .5) - 26 : 74;
    const endY = this.safeTop + 42 + (this.headerScale < 1 ? 60 : 67) * .68;
    c.save(); c.shadowColor = tone.base; c.shadowBlur = 12;
    for (let tail = 0; tail < 6; tail++) {
      const at = Math.max(0, t - tail * .035), eased = at * at * (3 - 2 * at);
      const x = fx.x + (endX - fx.x) * eased + Math.sin(eased * Math.PI) * 32;
      const y = fx.y + (endY - fx.y) * eased;
      c.globalAlpha = (1 - tail / 7) * Math.sin(Math.min(1, t * 2) * Math.PI / 2) * Math.min(1, (1 - t) * 5);
      if (fx.star && !tail) this.icon('goal_star_outline', x, y, 19);
      else { c.fillStyle = tail ? tone.light : '#ffffff'; c.beginPath(); c.arc(x, y, Math.max(1, 3.4 - tail * .45), 0, Math.PI * 2); c.fill(); }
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
      if (this.pop.detail) { c.shadowColor = '#142052'; c.shadowBlur = 6; this.text(this.pop.detail, 0, below, Math.min(20, 330 / this.pop.detail.length), '#edfcff', 'center', 800); }
      c.restore();
      return;
    }
    const label = tx(this.pop.text);
    let size = scoring ? 22 : label.length > 7 ? 25 : 32;
    c.font = `850 ${size}px ${FONT}`;
    const wide = typeof c.measureText === 'function' ? c.measureText(label).width : 0;
    if (wide > 300) { size = Math.max(16, Math.floor(size * 300 / wide)); c.font = `850 ${size}px ${FONT}`; }
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.lineWidth = 6; c.strokeStyle = '#142052'; c.strokeText(label, 0, 0);
    const fill = c.createLinearGradient(0, -size / 2, 0, size / 2);
    fill.addColorStop(0, '#ffffff'); fill.addColorStop(.45, scoring ? '#b7faff' : '#fff1a3'); fill.addColorStop(1, scoring ? '#63d9ff' : '#ffb65b');
    c.shadowColor = scoring ? '#54cfff' : '#f2a5ff'; c.shadowBlur = scoring ? 10 : 18;
    c.fillStyle = fill; c.fillText(label, 0, 0);
    if (this.pop.detail) { c.shadowBlur = 10; this.text(this.pop.detail, 0, 33, Math.min(20, 330 / this.pop.detail.length), '#edfcff', 'center', 800); }
    if (!scoring) { this.star(-88, -22, 5, '#a6f9ff'); this.star(91, 12, 4, '#fff0b4'); }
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
      if (active) { c.shadowColor = '#83ffe2'; c.shadowBlur = 12; }
      if (this.pageArt.has('slot_tool') && this.pageArt.has(`tool_${kind}` as PageSprite)) {
        this.pageArt.fit(c, 'slot_tool', 0, 2, 62, 62);
        this.pageArt.fit(c, `tool_${kind}` as PageSprite, 0, 2, 44, 44);
      } else { this.skin({ x: -28, y: -25, w: 56, h: 56 }, 'ui_icon_button'); this.toolIcon(kind, 0, 2, 1.65); }
      c.restore();
      this.outlined(tx(TOOL_NAMES[kind]), cx, r.y + r.h - 13, 13);
      // Count badge; at zero a gold "+" says the tool can be fetched (ad or coins).
      const count = this.economy.inventory[kind], bx = r.x + r.w - 4, by = r.y + 6;
      if (count > 0) {
        if (!this.pageArt.fit(c, 'badge_count', bx, by, 24, 24).w || !this.pageArt.has('badge_count')) this.icon('ui_count_badge', bx, by, 24);
        this.text(count > 99 ? '99+' : String(count), bx, by + .5, count > 99 ? 8 : 12, '#ffffff', 'center', 800);
      } else if (!this.state.tutorial) this.pageArt.fit(c, 'badge_plus', bx, by, 24, 24);
      c.restore();
    });
  }
  private toolIcon(kind: InventoryKind, x: number, y: number, scale = 1) {
    this.icon('icon_' + kind, x, y, 27 * scale, 28 * scale);
  }
  private drawSheet(rect: Rect) {
    const c = this.ctx;
    c.fillStyle = '#020a2399'; c.fillRect(-this.offsetX / this.scale, 0, this.width / this.scale, this.logicalH);
    // Frame shadows are transparent. Expand the painted surface around the
    // layout rectangle so its visible border matches the approved sheet size.
    const padX = this.overlay === 'settings' ? 8 : this.overlay === 'acquire' ? 20 : 0;
    const padY = padX ? 11 : 0;
    this.skin({ x: rect.x - padX, y: rect.y - padY, w: rect.w + padX * 2, h: rect.h + padY * 2 });
  }
  private drawSettings() {
    if (this.leaveConfirm) { this.drawLeaveConfirm(); return; }
    const c = this.ctx, b = this.sheetRect(436), [rows, resume, restart, home, close] = this.settingsButtons();
    c.fillStyle = '#020a2399'; c.fillRect(-this.offsetX / this.scale, 0, this.width / this.scale, this.logicalH);
    if (!this.pageArt.nine(c, 'panel_dialog', b.x, b.y, b.w, b.h)) this.panel(b, '#0b2a78', 24, '#4fb4ff');
    this.worded('title_settings', tx('设置'), 195, b.y + 4, 250, 74, 26, b.y + 8);
    this.pageArt.fit(c, 'btn_close', close.x + 24, close.y + 24, 44, 44);
    ([['icon_sound', tx('音效'), this.sound.enabled], ['icon_vibrate', tx('震动'), this.feedbackEnabled]] as const).forEach(([icon, label, on], i) => {
      const row = { x: rows.x, y: rows.y + i * 68, w: rows.w, h: 58 }, cy = row.y + row.h / 2;
      if (!this.pageArt.nine(c, 'row_toggle', row.x, row.y, row.w, row.h)) this.panel(row, '#1d5bc4', 18, '#4fb4ff');
      this.pageArt.fit(c, icon, row.x + 32, cy, 32, 30);
      this.outlined(label, row.x + 60, cy, 20, '#ffffff', 'left');
      if (!this.pageArt.fit(c, on ? 'toggle_on' : 'toggle_off', row.x + row.w - 50, cy, 70, 34).w) this.icon(on ? 'ui_toggle_on' : 'ui_toggle_off', row.x + row.w - 50, cy, 50, 27);
    });
    const pressed = (r: Rect, i: number) => { c.save(); if (this.pendingButton === i) { const x = r.x + r.w / 2, y = r.y + r.h / 2; c.translate(x, y); c.scale(.95, .95); c.translate(-x, -y); } };
    pressed(resume, 1); this.pageButton(null, 'btn_green', resume, tx('继续游戏'), 22, 'icon_play'); c.restore();
    pressed(restart, 2); this.pageButton(null, 'btn_blue', restart, tx('重新开始'), 22, 'icon_restart'); c.restore();
    pressed(home, 3); this.pageButton(null, 'btn_blue', home, tx('返回主页'), 22, 'icon_home'); c.restore();
    if (this.options.version) this.text(tx('版本 {0}', this.options.version), 195, b.y + b.h - 20, 12, '#b9cdee', 'center', 600);
  }
  private drawLeaveConfirm() {
    const c = this.ctx, b = this.sheetRect(LEAVE_SHEET_H), [stay, leave, close] = this.settingsButtons();
    c.fillStyle = '#020a2399'; c.fillRect(-this.offsetX / this.scale, 0, this.width / this.scale, this.logicalH);
    if (!this.pageArt.nine(c, 'panel_dialog', b.x, b.y, b.w, b.h)) this.panel(b, '#0b2a78', 24, '#4fb4ff');
    this.pageArt.fit(c, 'btn_close', close.x + 24, close.y + 24, 44, 44);
    this.pageArt.fit(c, 'icon_heart', 195, b.y + 46, 40, 36);
    this.outlined(tx('返回主页？'), 195, b.y + 92, 26);
    this.text(tx('这一关已经扣了 1 点体力'), 195, b.y + 126, 15, '#ffe2a8', 'center', 700);
    this.text(tx('进度会保留，回主页点「继续」就能接着玩'), 195, b.y + 150, 13, '#cfe0ff', 'center', 600);
    const pressed = (r: Rect, i: number) => { c.save(); if (this.pendingButton === i) { const x = r.x + r.w / 2, y = r.y + r.h / 2; c.translate(x, y); c.scale(.95, .95); c.translate(-x, -y); } };
    pressed(stay, 0); this.pageButton(null, 'btn_green', stay, tx('继续游戏'), 22, 'icon_play'); c.restore();
    pressed(leave, 1); this.pageButton(null, 'btn_blue', leave, tx('返回主页'), 22, 'icon_home'); c.restore();
  }
  private drawAcquire() {
    const kind = this.acquireKind; if (!kind) return;
    const b = this.sheetRect(374); this.drawSheet(b);
    this.icon(`icon_${kind}`, 195, b.y + 59, 86, 86);
    this.text(tx('获取{0}', tx(TOOL_NAMES[kind])), 195, b.y + 121, 25, '#fff8e7', 'center', 750);
    this.text(tx(TOOL_DETAILS[kind]), 195, b.y + 152, 13, '#e0edff', 'center', 550);
    this.text(tx('持有 {0} 金币', this.economy.coins), 195, b.y + 183, 13, '#a9c7ee', 'center', 600);
    const [ad, coin, close] = this.acquireButtons(), enough = this.testConvenience || this.economy.coins >= TOOL_PRICES[kind];
    const paintedAd = { x: ad.x - 4, y: ad.y - 5, w: ad.w + 8, h: ad.h + 10 };
    const paintedCoin = { x: coin.x - 4, y: coin.y - 5, w: coin.w + 8, h: coin.h + 10 };
    if (this.adsOn) {
      this.button(paintedAd, this.rewardBusy ? tx('正在领取…') : this.testConvenience ? tx('测试领取 · 获得 1 个') : this.noAds ? tx('免费 · 获得 1 个') : tx('观看广告 · 获得 1 个'), 'primary', !this.rewardBusy, 16);
      if (!this.rewardBusy && !this.noAds) this.icon('icon_video', ad.x + 32, ad.y + ad.h / 2, 24, 22);
      this.text(this.testConvenience ? tx('测试阶段，点击即可领取') : this.noAds ? tx('已去广告，直接领取') : tx('完整观看后领取'), 195, b.y + 273, 12, '#b3ccef', 'center');
    }
    this.button(paintedCoin, this.testConvenience ? tx('测试领取 · 不扣金币') : tx('{0} 金币购买 1 个', TOOL_PRICES[kind]), 'gold', enough && !this.rewardBusy, 15);
    this.icon('icon_coin', coin.x + 32, coin.y + coin.h / 2, 27);
    this.ctx.save(); this.ctx.globalAlpha = this.rewardBusy ? .4 : 1;
    this.skin({ x: close.x + 5, y: close.y + 5, w: 34, h: 34 }, 'ui_icon_button'); this.icon('icon_close', close.x + 22, close.y + 22, 20); this.ctx.restore();
    if (this.acquireMessage) {
      const parts = this.acquireMessage.match(/.{1,26}/g) ?? [];
      parts.slice(0, 2).forEach((part, i) => this.text(part, 195, b.y + 352 + i * 13, 9, '#ffe0a0', 'center'));
    }
  }
  private destructiveIcon(kind: DestructivePower, x: number, y: number) {
    this.icon('icon_' + kind, x, y, 25);
  }
  private powerIcon(kind: 'refresh' | 'rotate', x: number, y: number) {
    this.icon('icon_' + kind, x, y, 25);
  }
  private levelMenuRect(): Rect {
    const y = this.safeTop + 46;
    return { x: 14, y, w: 362, h: this.logicalH - this.safeBottom - y - 8 };
  }
  /** Tree layout in world coordinates (y up from the bottom of the map): a zigzag of side levels, hard and boss levels centred on the trunk (user 2026-11-22). */
  private mapNodes(): MapNode[] {
    if (this.mapNodesCache) return this.mapNodesCache;
    const nodes: MapNode[] = [];
    let y = MAP_BASE, side: -1 | 1 = -1;
    LEVELS.forEach((level, index) => {
      const role = levelTarget(level.id)?.role;
      if (role === 'boss' || role === 'hard') {
        const boss = role === 'boss';
        y += boss ? 48 : 30;
        nodes.push({ index, side: 0, wy: y, kind: boss ? 'boss' : 'hard' });
        y += boss ? 100 : 80; return;
      }
      nodes.push({ index, side, wy: y, kind: 'normal' });
      y += MAP_STEP; side = side === -1 ? 1 : -1;
    });
    return (this.mapNodesCache = nodes);
  }
  private mapHeight() { const nodes = this.mapNodes(); return nodes[nodes.length - 1].wy + MAP_TOP; }
  /** The scrolling area: under the progress bar, above the continue button. */
  private mapView(): Rect {
    const b = this.levelMenuRect(), top = b.y + 58, bottom = b.y + b.h - 78;
    return { x: -this.offsetX / this.scale, y: top, w: this.width / this.scale, h: bottom - top };
  }
  private clampMapScroll(value: number) { return Math.max(0, Math.min(Math.max(0, this.mapHeight() - this.mapView().h), value)); }
  /** Centres level `index` (a little below the middle, so the path ahead shows). */
  scrollMapTo(index: number) {
    const node = this.mapNodes()[Math.max(0, Math.min(LEVELS.length - 1, index))];
    this.mapScroll = this.clampMapScroll(node.wy - this.mapView().h * .42);
    this.invalidate();
  }
  private mapY(wy: number) { const v = this.mapView(); return v.y + v.h - (wy - this.mapScroll); }
  private nodeSize(kind: MapNode['kind']) { return kind === 'boss' ? { w: 114, h: 88 } : kind === 'hard' ? { w: 96, h: 74 } : { w: 86, h: 66 }; }
  /** Screen rect of every level node (all 100; off-screen ones fall outside the map view). */
  private levelButtons(): Rect[] {
    return this.mapNodes().map(node => {
      const { w, h } = this.nodeSize(node.kind), cx = 195 + node.side * MAP_SIDE, cy = this.mapY(node.wy);
      return { x: cx - w / 2, y: cy - h / 2, w, h };
    });
  }
  private levelMenuButtons(): Rect[] {
    const b = this.levelMenuRect(), back = { x: 12, y: this.safeTop - 4, w: 44, h: 44 };
    return [{ x: b.x + 16, y: b.y + b.h - 68, w: b.w - 32, h: 64 }, back, back];
  }
  private treeArt(name: string) { return name as PageSprite; }
  /** Fallback block for the trunk and branches until the tree art loads. */
  private mapBlock(x: number, y: number, size: number, color: string) {
    const c = this.ctx;
    c.fillStyle = color; this.rounded(x, y, size, size, size * .22); c.fill();
    c.fillStyle = 'rgba(255,255,255,.28)'; this.rounded(x + size * .14, y + size * .1, size * .72, size * .3, size * .14); c.fill();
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
    this.pageBg();
    const view = this.mapView(), nodes = this.mapNodes(), rects = this.levelButtons();
    const next = getNextLevelIndex(this.campaignProgress), completed = this.campaignProgress.completed.length;
    const art = (name: string) => this.pageArt.has(this.treeArt(name));
    // Sky over the whole page (as in plan A), tiled and scrolling at half speed behind the tree; the header sits on it.
    if (art('bg_tree_sky')) {
      const tileH = 844 * view.w / 390, offset = (this.mapScroll * .5) % tileH, bottom = this.logicalH + tileH;
      for (let y = bottom - tileH + offset - tileH; y > -tileH; y -= tileH) this.pageArt.draw(c, this.treeArt('bg_tree_sky'), view.x, y, view.w, tileH);
    }
    c.save(); c.beginPath(); c.rect(view.x, view.y, view.w, view.h); c.clip();
    // Trunk from the base up to the top level, then the base itself.
    const topY = this.mapY(this.mapHeight() - MAP_TOP / 2), baseY = this.mapY(MAP_BASE - 40);
    const palette = ['#f75e58', '#fdc321', '#75d239', '#2d86ef', '#b857e9'];
    if (art('trunk_segment')) {
      for (let y = baseY - TRUNK_H; y > topY - TRUNK_H; y -= TRUNK_H) if (y < view.y + view.h && y + TRUNK_H > view.y) this.pageArt.draw(c, this.treeArt('trunk_segment'), 195 - TRUNK_W / 2, y, TRUNK_W, TRUNK_H);
    } else {
      for (let y = baseY - 22, k = 0; y > topY - 22; y -= 22, k++) if (y < view.y + view.h && y + 22 > view.y) {
        this.mapBlock(195 - 22, y, 21, palette[k % 5]); this.mapBlock(195 + 1, y, 21, palette[(k + 2) % 5]);
      }
    }
    if (art('tree_base')) this.pageArt.fit(c, this.treeArt('tree_base'), 195, baseY + 18, 260, 90);
    else for (let i = -3; i <= 3; i++) this.mapBlock(195 + i * 24 - 11, baseY + Math.abs(i) * 3, 22, palette[(i + 5) % 5]);
    // Branches (anchored on the trunk and the node edge) and boss clouds, behind the nodes.
    nodes.forEach((node, i) => {
      const r = rects[i];
      if (r.y > view.y + view.h + 60 || r.y + r.h < view.y - 60) return;
      const cy = r.y + r.h / 2;
      if (node.side) {
        const left = node.side < 0, spec = left ? BRANCH.left : BRANCH.right, name = left ? 'branch_left' : 'branch_right';
        const nodeX = left ? r.x + r.w - 6 : r.x + 6, trunkX = 195 + (left ? -1 : 1) * (TRUNK_W / 2 - 8);
        if (art(name)) {
          const w = Math.abs(trunkX - nodeX) / Math.abs(spec.trunk[0] - spec.node[0]) * spec.w, h = w * spec.h / spec.w;
          this.pageArt.draw(c, this.treeArt(name), nodeX - spec.node[0] / spec.w * w, cy - spec.node[1] / spec.h * h, w, h);
        } else for (let k = 0; k < 2; k++) this.mapBlock(left ? nodeX + k * 16 : trunkX + k * 16, cy - 7 + k * 4, 14, palette[(i + k) % 5]);
      } else {
        const big = node.kind === 'boss';
        if (art('cloud_boss')) this.pageArt.fit(c, this.treeArt('cloud_boss'), 195, cy + r.h * (big ? .36 : .4), big ? 240 : 170, big ? 70 : 50);
        else { c.fillStyle = 'rgba(180,140,255,.55)'; for (const [dx, rr] of [[-60, 22], [-24, 28], [18, 30], [56, 22]]) { c.beginPath(); c.arc(195 + dx, cy + 34, rr, 0, Math.PI * 2); c.fill(); } }
      }
    });
    // Nodes: number in the upper part, stars below (the slices' number / star areas).
    nodes.forEach((node, i) => {
      const r = rects[i];
      if (r.y > view.y + view.h || r.y + r.h < view.y - 40) return;
      const level = LEVELS[node.index], unlocked = this.levelUnlocked(node.index), done = this.campaignProgress.completed.includes(level.id);
      const current = node.index === next || this.state.level?.id === level.id && this.state.status === 'playing';
      const sprite = node.kind === 'boss' ? (unlocked ? 'node_boss' : 'node_boss_locked') : node.kind === 'hard' ? (unlocked ? 'node_hard' : 'node_hard_locked')
        : !unlocked ? 'node_locked' : current ? 'node_current' : 'node_done';
      const cx = r.x + r.w / 2;
      if (art(sprite)) this.pageArt.fit(c, this.treeArt(sprite), cx, r.y + r.h / 2, r.w, r.h);
      else {
        const fill = !unlocked ? (node.kind === 'boss' ? '#5b3a8a' : node.kind === 'hard' ? '#7a5a5a' : '#5c6c88') : node.kind === 'boss' ? '#8a3fd8' : node.kind === 'hard' ? '#f0662d' : current ? '#25b7ff' : '#2d86ef';
        this.panel(r, fill, 16, node.kind === 'boss' ? '#ffd34d' : node.kind === 'hard' ? '#ffb37a' : current ? '#a8f3ff' : '#8fd0ff');
      }
      const size = node.kind === 'boss' ? 30 : node.kind === 'hard' ? 27 : 25, numberY = r.y + r.h * (done ? .38 : .48);
      if (!unlocked) {
        this.pageArt.fit(c, 'icon_lock', cx - size * .62, numberY, size * .72, size * .78);
        this.outlined(String(level.number), cx + size * .34, numberY, size);
      } else this.outlined(String(level.number), cx, numberY, size);
      if (done) {
        const earned = this.economy.levels[level.id]?.stars ?? 0, star = node.kind === 'boss' ? 17 : 14;
        for (let s = 0; s < 3; s++) this.pageArt.fit(c, s < earned ? 'icon_star_on' : 'icon_star_off', cx + (s - 1) * star * 1.15, r.y + r.h * .72, star, star);
      }
      if (node.kind !== 'normal') {
        const tag = node.kind === 'boss' ? 'tag_boss' : 'tag_hard', tr = { x: r.x + r.w - 38, y: r.y - 14, w: 58, h: 25 };
        const word = node.kind === 'boss' ? tx('超难') : tx('困难');
        if (art(tag)) {
          this.pageArt.fit(c, this.treeArt(tag), tr.x + tr.w / 2, tr.y + tr.h / 2, tr.w, tr.h);
          // The hard tag's blank version keeps its flame on the left.
          if (this.pageArt.blank(this.treeArt(tag))) this.text(word, tr.x + tr.w / 2 + (node.kind === 'boss' ? 0 : 7), tr.y + tr.h / 2, 11, '#ffffff', 'center', 800, tr.w - (node.kind === 'boss' ? 14 : 26));
        } else { this.panel(tr, node.kind === 'boss' ? '#8a3fd8' : '#e0352b', 12); this.text(word, tr.x + tr.w / 2, tr.y + tr.h / 2, 12, '#ffffff', 'center', 800, tr.w - 8); }
      }
      if (node.kind === 'boss') {
        if (art('crown')) this.pageArt.fit(c, this.treeArt('crown'), cx, r.y - 10, 52, 34);
        else {
          c.fillStyle = '#ffcf3a'; c.beginPath();
          c.moveTo(cx - 20, r.y + 2); c.lineTo(cx - 22, r.y - 20); c.lineTo(cx - 9, r.y - 9); c.lineTo(cx, r.y - 25); c.lineTo(cx + 9, r.y - 9); c.lineTo(cx + 22, r.y - 20); c.lineTo(cx + 20, r.y + 2);
          c.closePath(); c.fill();
        }
      }
      if (current && unlocked) {
        this.pageArt.nine(c, 'tag_current', r.x - 8, r.y - 13, 48, 22);
        this.text(tx('当前'), r.x + 16, r.y - 2, 11, '#5c3809', 'center', 800, 42);
      }
    });
    c.restore();
    // Fixed chrome over the map: back, title, progress, continue.
    const b = this.levelMenuRect(), back = this.levelMenuButtons()[1];
    this.pageArt.fit(c, 'btn_back', back.x + back.w / 2, back.y + back.h / 2, 42, 42);
    if (!this.pageArt.has('title_levels')) this.outlined(tx('选择关卡'), 195, this.safeTop + 18, 28);
    this.pageArt.fit(c, 'title_levels', 195, this.safeTop + 18, 180, 54);
    const stars = Object.values(this.economy.levels).reduce((sum, level) => sum + (level.stars ?? 0), 0);
    const bar = { x: b.x, y: b.y + 4, w: b.w, h: 48 };
    if (!this.pageArt.nine(c, 'panel_progress', bar.x, bar.y, bar.w, bar.h)) this.panel(bar, '#0b2a78', 24, '#4fb4ff');
    this.outlined(tx('已通关 {0}/{1}', completed, LEVELS.length), bar.x + 22, bar.y + bar.h / 2, 18, '#ffffff', 'left');
    this.pageArt.fit(c, 'icon_star_on', bar.x + bar.w - 104, bar.y + bar.h / 2, 28, 28);
    this.outlined(`${stars}/${LEVELS.length * 3}`, bar.x + bar.w - 84, bar.y + bar.h / 2, 18, '#ffffff', 'left');
    const resume = this.state.mode === 'level' && this.state.status === 'playing';
    this.pageButton(null, 'btn_green', this.levelMenuButtons()[0],
      resume ? tx('继续 第{0}关', this.levelDefinition?.number ?? '') : completed === LEVELS.length ? tx('重玩 第{0}关', LEVELS.length) : tx('继续 第{0}关', next + 1), 24);
    if (now - this.toast.at < 2300 && this.toast.text) this.drawPageToast(now);
  }
  private lessonRect(): Rect { return this.sheetRect(420); }
  private lessonButton(): Rect { const b = this.lessonRect(); return { x: b.x + 28, y: b.y + b.h - 78, w: b.w - 56, h: 60 }; }
  /** New-mechanic popup: ribbon, mechanic name, one picture card and one line of text (user: less text). */
  private drawLesson() {
    const c = this.ctx, level = this.levelDefinition!, b = this.lessonRect();
    c.fillStyle = '#020a2399'; c.fillRect(-this.offsetX / this.scale, 0, this.width / this.scale, this.logicalH);
    if (!this.pageArt.nine(c, 'panel_dialog', b.x, b.y, b.w, b.h)) this.panel(b, '#0b2a78', 24, '#4fb4ff');
    this.worded('title_lesson', tx('新玩法'), 195, b.y + 4, 250, 74, 26, b.y + 8);
    const names: Record<LevelDefinition['mechanic'], string> = { lines: tx('消线'), gems: tx('星星收集'), colors: tx('颜色消除'), ice: tx('破冰'), dual: tx('组合目标'),
      crates: tx('木箱'), bombs: tx('炸弹块'), steel: tx('铁块'), combo: tx('连消挑战'), mixed: tx('混合') };
    const lines: Record<LevelDefinition['mechanic'], string> = { lines: tx('填满一行或一列就能消除'), gems: tx('消除带星方块，收集星星'), colors: tx('消除指定颜色的方块'),
      ice: tx('铺满行列，清除薄冰'), dual: tx('同时完成所有目标'), crates: tx('木箱消两次才碎'), bombs: tx('消掉炸弹方块，炸开周围一圈'),
      steel: tx('铁块不会消失，能帮你凑满行列'), combo: tx('连着消除涨连消，空一步也不断'), mixed: tx('铁块、木箱和炸弹一起上') };
    this.outlined(names[level.mechanic], 195, b.y + 70, 30);
    const card = { x: b.x + 22, y: b.y + 98, w: b.w - 44, h: 170 };
    if (!this.pageArt.nine(c, 'card_lesson', card.x, card.y, card.w, card.h)) this.panel(card, '#0a2366', 18, '#4fb4ff');
    const art = `art_lesson_${level.mechanic}` as PageSprite;
    if (this.pageArt.has(art)) this.pageArt.fit(c, art, 195, card.y + card.h / 2, card.w - 16, card.h - 16);
    else this.lessonPicture(level, card.y + card.h / 2);
    this.outlined(lines[level.mechanic], 195, card.y + card.h + 26, 17, '#ffffff', 'center', b.w - 30);
    const button = this.lessonButton();
    c.save(); if (this.pendingButton === 0) { const x = button.x + button.w / 2, y = button.y + button.h / 2; c.translate(x, y); c.scale(.95, .95); c.translate(-x, -y); }
    this.pageButton(null, 'btn_green', button, tx('开始挑战'), 24); c.restore();
  }
  /** Code-drawn pictures for mechanics whose lesson art has not arrived yet. */
  private lessonPicture(level: LevelDefinition, cy: number) {
    const top = cy - 28;
    const color = level.goals.find(goal => goal.kind === 'color')?.color ?? 2;
    if (level.mechanic === 'crates' || level.mechanic === 'mixed') {
      this.special(195 - 70, top, 56, CRATE - 1); this.text('→', 195, cy, 26, '#ffffff', 'center', 800); this.special(195 + 14, top, 56, CRATE_CRACKED - 1);
    } else if (level.mechanic === 'bombs') {
      for (let i = 0; i < 9; i++) if (i !== 4) this.tile(195 - 42 + (i % 3) * 28, cy - 42 + Math.floor(i / 3) * 28, 28, i % 5);
      this.tile(195 - 14, cy - 14, 28, 3); this.bombMark(195, cy, 28);
    } else if (level.mechanic === 'steel') [0, 1, 2].forEach(i => this.special(195 - 84 + i * 56, top, 56, STEEL - 1));
    else if (level.mechanic === 'combo') this.outlined(tx('连消 ×3'), 195, cy, 34, '#ffd477');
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
      this.wrapLines(message, 300, 13, 600).slice(0, 3).forEach((part, i) => this.text(part, 195, body.y + body.h / 2 + 32 + i * 22, 13, '#cfe0ff', 'center', 600));
    }
    const localScore = selected ? this.economy.levels[selected.id]?.bestScore ?? 0 : Object.values(this.economy.levels).reduce((sum, level) => sum + level.bestScore, 0);
    const self = result?.status === 'ready' ? result.entries.find(row => row.isSelf) : undefined;
    const me = { x: 8, y: bottom - 86, w: 374, h: 80 };
    if (!this.pageArt.nine(c, 'row_me', me.x, me.y, me.w, me.h)) this.panel(me, '#0b2a78', 20, '#4fb4ff');
    this.text(self ? tx('我的名次') : tx('本机最佳'), me.x + 22, me.y + 18, 13, '#cfe0ff', 'left', 700);
    this.outlined(self ? String(self.rank) : '--', me.x + 40, me.y + 50, 24);
    this.pageArt.fit(c, 'avatar_frame', me.x + 92, me.y + 48, 40, 40);
    this.pageArt.fit(c, 'avatar_default', me.x + 92, me.y + 48, 33, 33);
    this.outlined(tx('我'), me.x + 120, me.y + 50, 20, '#ffffff', 'left');
    this.outlined(String(self?.score ?? localScore), me.x + 200, me.y + 50, 22, '#ffe58a', 'center');
    this.pageButton(null, 'btn_green', buttons[5], tx('邀请好友'), 17);
  }
  /** Endless results; level results use resultLayout(). */
  private modalRect(): Rect {
    const h = Math.min(360, this.logicalH - this.safeTop - this.safeBottom - 24);
    return { x: 32, y: this.safeTop + (this.logicalH - this.safeTop - this.safeBottom - h) / 2, w: 326, h };
  }
  /**
   * Level results (block-result-art) are laid out at full size, one goal row each; `k` shrinks the whole sheet,
   * ribbon included, about its top centre so it fits between the capsule row and the bottom edge on short phones.
   */
  private resultLayout() {
    const goals = this.levelDefinition?.goals.length ?? 1;
    const h = this.state.status === 'won' ? 510 + (goals - 1) * 40 : 500 + (goals - 1) * 38;
    const top = this.safeTop + 40, room = this.logicalH - this.safeBottom - 12 - top, k = Math.min(1, room / (h + RESULT_RIBBON));
    return { b: { x: 32, y: top + (room - (h + RESULT_RIBBON) * k) / 2 + RESULT_RIBBON * k, w: 326, h }, k };
  }
  private resultButtons(b: Rect): Rect[] {
    const bottom = b.y + b.h;
    if (this.state.status === 'won') return [
      { x: b.x + 20, y: bottom - 106, w: 286, h: 44 },
      { x: b.x + 18, y: bottom - 54, w: 140, h: 38 },
      { x: b.x + 168, y: bottom - 54, w: 140, h: 38 },
      { x: b.x + 20, y: bottom - 159, w: 286, h: 44 },
    ];
    return [
      { x: b.x + 20, y: bottom - 212, w: 286, h: 46 },
      { x: b.x + 20, y: bottom - 96, w: 286, h: 44 },
      { x: b.x + 84, y: bottom - 42, w: 158, h: 26 },
      { x: b.x + 16, y: bottom - 154, w: 143, h: 46 },
      { x: b.x + 167, y: bottom - 154, w: 143, h: 46 },
    ];
  }
  private modalButtons(): Rect[] {
    if (this.levelDefinition) {
      const { b, k } = this.resultLayout();
      return this.resultButtons(b).map(r => ({ x: 195 + (r.x - 195) * k, y: b.y + (r.y - b.y) * k, w: r.w * k, h: r.h * k }));
    }
    const b = this.modalRect();
    return [{ x: b.x + 34, y: b.y + b.h - 160, w: 258, h: 44 },
      { x: b.x + 34, y: b.y + b.h - 92, w: 258, h: 42 },
      { x: b.x + 84, y: b.y + b.h - 40, w: 158, h: 26 }];
  }
  private modalAction(index: number) {
    if (this.rewardBusy || this.disposed) return;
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
  /** Leaving a result screen is the only moment an interstitial may play; the action runs after it closes. */
  private async leaveResult(action: () => void) {
    this.adPacing = countBreak(this.adPacing);
    const ad = this.options.interstitial, now = Date.now();
    if (ad && interstitialDue(this.adPacing, this.campaignProgress.completed.length, now, this.noAds)) {
      this.rewardBusy = true; this.sound.suspend(); this.invalidate();
      try { if (await ad.show()) { this.adPacing = adShown(Date.now()); this.track('ad_interstitial'); } } catch { /* No ad: carry on. */ }
      finally { this.rewardBusy = false; if (!this.paused) this.sound.resume(); }
      if (this.disposed) return;
    }
    action();
  }
  private drawModal() {
    const won = this.state.status === 'won';
    if (this.levelDefinition) { this.drawLevelResult(won); return; }
    const b = this.modalRect(); this.drawSheet(b);
    this.text(won ? tx('目标完成') : tx('本局挑战结束'), 195, b.y + 36, 25, '#fff8e7', 'center', 750);
    this.text(won ? tx('再挑战一次，刷新最佳成绩') : tx('剩余方块都无处可放'), 195, b.y + 68, 13, '#e3eeff', 'center', 550);
    this.skin({ x: b.x + 24, y: b.y + 91, w: b.w - 48, h: 65 }, 'ui_task_strip');
    this.text(String(this.state.lines), 125, b.y + 113, 27, '#ffe084', 'center', 700);
    this.text(String(this.state.score), 265, b.y + 113, 27, '#ffe084', 'center', 700);
    this.text(tx('消除行列'), 125, b.y + 140, 13, '#e4efff', 'center', 600);
    this.text(tx('本局得分'), 265, b.y + 140, 13, '#e4efff', 'center', 600);
    this.text(this.powerMessage || tx('历史最高 {0} 分', this.bestScore), 195, b.y + 177, 11, this.powerMessage ? '#ffe0a0' : '#b9d2f1', 'center');
    const buttons = this.modalButtons(), canRevive = this.powerUses.revive < 1 && !!this.powerEffect('revive');
    if (won || this.adsOn) {
      this.button(buttons[0], won ? tx('再玩一次') : this.rewardBusy ? tx('正在打开视频…') : this.powerUses.revive >= 1 ? tx('复活已用完') : this.noAds ? tx('免费复活') : tx('观看广告复活'), 'primary', (won || canRevive) && !this.rewardBusy, 19);
      if (!won && canRevive && !this.rewardBusy && !this.noAds) this.icon('icon_video', buttons[0].x + 38, buttons[0].y + 22, 27, 22);
      this.text(won ? tx('继续拼出更好的成绩') : tx('保留盘面继续 · 本局限1次'), 195, b.y + b.h - 103, 11, '#c4daf7', 'center');
    }
    this.button(buttons[1], tx('免费重新挑战'), 'secondary', !this.rewardBusy, 18);
    this.text(tx('关卡地图'), 195, buttons[2].y + 13, 14, '#bbdcff', 'center', 650);
    this.line(164, buttons[2].y + 23, 226, buttons[2].y + 23, '#8abde8');
  }
  /**
   * The failure picture: a 3×3 board with exactly two empty cells and a three-cell piece that cannot go in,
   * built from the real board tiles so the point reads at a glance.
   */
  private drawNoRoom(cy: number) {
    const c = this.ctx, cell = 30, gap = 14, arrowW = 44, pieceW = 2 * cell;
    const left = 195 - (3 * cell + gap + arrowW + gap + pieceW) / 2, top = cy - 1.5 * cell;
    this.skin({ x: left - 7, y: top - 7, w: 3 * cell + 14, h: 3 * cell + 14 }, 'ui_icon_button');
    this.panel({ x: left - 1, y: top - 1, w: 3 * cell + 2, h: 3 * cell + 2 }, '#071b45', 5);
    const tones = [[0, -1, -1], [2, 3, 1], [4, 1, 0]];
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
      this.assets.draw(c, 'ui_empty_cell', left + x * cell, top + y * cell, cell, cell);
      if (tones[y][x] >= 0) this.tile(left + x * cell, top + y * cell, cell, tones[y][x]);
    }
    const arrowX = left + 3 * cell + gap + arrowW / 2;
    if (this.pageArt.has('arrow_left')) this.pageArt.fit(c, 'arrow_left', arrowX, cy, arrowW, 32); else this.text('←', arrowX, cy, 26, '#9fdcff', 'center', 800);
    const piece: Piece = { id: 'no-room', color: 4, cells: [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] };
    this.piece(piece, left + 3 * cell + gap + arrowW + gap, cy - cell, cell);
  }
  /** Campaign and lab results (block-result-art): ribbon, stars, score plate, goal rows, reward card and candy pills. */
  private drawLevelResult(won: boolean) {
    const c = this.ctx, level = this.levelDefinition!, goals = getLevelGoals(this.state), { b, k } = this.resultLayout();
    const buttons = this.resultButtons(b), bottom = b.y + b.h;
    c.fillStyle = '#020a23b3'; c.fillRect(-this.offsetX / this.scale, 0, this.width / this.scale, this.logicalH);
    c.save(); c.translate(195, b.y); c.scale(k, k); c.translate(-195, -b.y);
    this.drawLevelResultSheet(b, won, level, goals, buttons, bottom);
    c.restore();
  }
  private drawLevelResultSheet(b: Rect, won: boolean, level: LevelDefinition, goals: ReturnType<typeof getLevelGoals>, buttons: Rect[], bottom: number) {
    const c = this.ctx;
    if (!this.pageArt.nine(c, 'panel_dialog', b.x, b.y, b.w, b.h)) this.panel(b, '#0b2a78', 24, '#4fb4ff');
    this.worded(won ? 'ribbon_win' : 'ribbon_lose', won ? tx('过关啦') : tx('挑战失败'), 195, b.y - 3, 260, 76, 26);
    const pill = (i: number, sprite: PageSprite, label: string, size: number, icon?: PageSprite, dim = false) => {
      const r = buttons[i]; c.save(); if (dim) c.globalAlpha = .6;
      if (this.pendingButton === i) { const x = r.x + r.w / 2, y = r.y + r.h / 2; c.translate(x, y); c.scale(.95, .95); c.translate(-x, -y); }
      this.pageButton(null, sprite, r, label, size, icon); c.restore();
    };
    // Icon, name, progress and tick sit as one group in the middle of the row, not pushed to its ends;
    // the columns line up across rows (widest icon, name and progress set the group).
    c.font = `700 15px ${FONT}`;
    const measure = (text: string) => typeof c.measureText === 'function' ? c.measureText(text).width : text.length * 15;
    const progressOf = (goal: ReturnType<typeof getLevelGoals>[number]) => `${Math.min(goal.current, goal.target)}/${goal.target}`;
    const iconW = Math.max(...goals.map(goal => goal.kind === 'lines' ? 42 : 28));
    const nameW = Math.max(...goals.map(goal => measure(this.goalName(goal.kind, goal.color))));
    const progressW = Math.max(...goals.map(goal => measure(progressOf(goal))));
    const goalRow = (goal: ReturnType<typeof getLevelGoals>[number], r: Rect, done: boolean) => {
      if (!this.pageArt.nine(c, 'row_goal', r.x, r.y, r.w, r.h)) this.skin(r, 'ui_task_strip');
      const tick = done && won, width = iconW + 10 + nameW + 28 + progressW + (won ? 32 : 0);
      const left = r.x + (r.w - width) / 2, cy = r.y + r.h / 2;
      this.goalIcon(goal.kind, left + iconW / 2, cy, goal.color);
      this.text(this.goalName(goal.kind, goal.color), left + iconW + 10, cy, 15, '#ffffff', 'left', 700);
      this.text(progressOf(goal), left + iconW + 10 + nameW + 28 + progressW, cy, 15, done && !won ? '#8cf2d2' : '#ffffff', 'right', 700);
      if (tick) this.icon('icon_check', left + width - 11, cy, 22);
    };
    if (won) {
      const all = this.campaignProgress.completed.length === LEVELS.length, stars = this.settlement?.stars ?? 1;
      // Stars pop in one after another once the sheet appears; a full house gets the gold burst behind them.
      const age = Date.now() - this.resultAt - 520;
      if (stars === 3) { c.save(); c.globalAlpha = Math.max(0, Math.min(1, (age - 360) / 300)); this.pageArt.fit(c, 'fx_star_rays', 195, b.y + 100, 292, 172); c.restore(); }
      this.outlined(all ? tx('{0} 关全部完成', LEVELS.length) : tx('第 {0} 关', level.number), 195, b.y + 46, 17);
      for (let i = 0; i < 3; i++) {
        const t = Math.max(0, Math.min(1, (age - i * 140) / 260)), pop = t < 1 ? 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2 : 1;
        if (pop <= 0) continue;
        const x = 120 + i * 75, y = b.y + (i === 1 ? 94 : 102), w = i === 1 ? 71 : 61, h = i === 1 ? 67 : 59;
        this.pageArt.fit(c, i < stars ? 'star_on' : 'star_off', x, y, w * pop, h * pop);
      }
      const plate = { x: 89, y: b.y + 141, w: 213, h: 50 };
      if (!this.pageArt.nine(c, 'plate_score', plate.x, plate.y, plate.w, plate.h)) this.panel(plate, '#0b2a78', 25, '#ffd45a');
      this.outlined(tx('{0} 分', this.state.score), 195, plate.y + plate.h / 2 - 1, 28);
      goals.forEach((goal, i) => goalRow(goal, { x: b.x + 21, y: b.y + 203 + i * 40, w: 284, h: 33 }, true));
      const card = { x: b.x + 20, y: bottom - 264, w: 286, h: 91 }, coins = this.settlement?.coinsGranted ?? 0, chest = this.settlement?.chest;
      if (!this.pageArt.nine(c, 'card_reward', card.x, card.y, card.w, card.h)) this.panel(card, '#1c2240', 18, '#ffcc55');
      this.pageArt.fit(c, 'icon_coin', card.x + 54, card.y + 27, 38, 34);
      this.outlined(coins ? tx('+{0} 金币', coins) : tx('奖励已领取'), card.x + 94, card.y + 27, 22, '#ffffff', 'left', card.w - 104);
      c.save(); if (!chest) c.globalAlpha = .6; this.pageArt.fit(c, 'icon_chest', card.x + 54, card.y + 64, 46, 36); c.restore();
      this.text(chest ? tx('三星宝箱：{0} ×{1}', this.inventoryName(chest.kind), chest.count) : stars === 3 ? tx('三星宝箱已领取') : tx('达到三星，可获得关卡宝箱'), card.x + 94, card.y + 64, 15, '#ffffff', 'left', 700, card.w - 104);
      if (this.powerMessage) this.text(this.powerMessage, 195, card.y + card.h + 7, 11, '#ffe0a0', 'center', 600);
      const doubled = this.economy.doubledRuns.includes(this.settlement?.runId ?? ''), canDouble = !!this.settlement?.canDouble && !doubled;
      if (canDouble && !this.rewardBusy && this.adsOn) pill(3, 'btn_gold', this.noAds ? tx('免费 金币翻倍') : tx('看视频 金币翻倍'), 20, this.noAds ? undefined : 'icon_video');
      else if (this.adsOn || doubled) pill(3, 'btn_gray', this.rewardBusy ? tx('正在领取…') : doubled ? tx('双倍已领取') : tx('本关奖励已领取'), 20);
      const last = LEVELS[LEVELS.length - 1].id === level.id;
      pill(0, 'btn_green', last ? tx('查看通关地图') : tx('下一关'), 24, undefined, this.rewardBusy);
      pill(1, 'btn_blue', tx('重试本关'), 19, undefined, this.rewardBusy);
      pill(2, 'btn_blue', tx('关卡地图'), 19, undefined, this.rewardBusy);
      return;
    }
    this.drawNoRoom(b.y + 106);
    this.outlined(tx('剩余方块都没有可放位置'), 195, b.y + 192, 18);
    goals.forEach((goal, i) => goalRow(goal, { x: b.x + 23, y: b.y + 210 + i * 38, w: 280, h: 33 }, goal.current >= goal.target));
    this.text(this.powerMessage || tx('腾出空间，继续本关'), 195, bottom - 232, 15, this.powerMessage ? '#ffe0a0' : '#e3eeff', 'center', 700);
    const canRevive = this.powerUses.revive < 1 && !!this.powerEffect('revive');
    if (canRevive && !this.rewardBusy && this.adsOn) pill(0, 'btn_green', this.noAds ? tx('免费复活') : tx('看视频复活'), 24, this.noAds ? undefined : 'icon_video');
    else if (this.adsOn) pill(0, 'btn_gray', this.rewardBusy ? tx('正在打开视频…') : this.powerUses.revive >= 1 ? tx('复活已用完') : tx('本关无法复活'), 20);
    for (const [i, kind] of ['bomb', 'bulldozer'].entries()) {
      const tool = kind as DestructivePower, r = buttons[i + 3], stock = this.economy.inventory[tool];
      const enabled = !this.rewardBusy && !!this.powerEffect(tool);
      pill(i + 3, 'btn_blue', '', 16, undefined, !enabled);
      const cx = r.x + r.w / 2;
      c.save(); if (!enabled) c.globalAlpha = .6;
      this.pageArt.fit(c, `icon_${tool}`, cx - 28, r.y + r.h / 2 - 2, 40, 38);
      this.outlined(tx(TOOL_NAMES[tool]), cx + 22, r.y + 16, 16, '#ffffff', 'center', r.w * .52);
      this.outlined(stock > 0 ? tx('使用 ×{0}', stock) : tx('获取'), cx + 22, r.y + 32, 12, '#d9ecff', 'center', r.w * .52);
      c.restore();
    }
    pill(1, 'btn_blue', tx('免费重试'), 22, undefined, this.rewardBusy);
    this.outlined(tx('关卡地图'), 195, buttons[2].y + 12, 16, '#d6ebff');
    this.line(161, buttons[2].y + 24, 229, buttons[2].y + 24, '#9fd0ff', 1.5);
  }
  // ---------- Home, check-in, stamina, shop (docs/SYSTEMS.md) ----------
  private get pageMode() {
    return this.overlay === 'checkin' || this.overlay === 'stamina' || this.overlay === 'shop' || this.overlay === 'homeSettings' || this.overlay === 'language' || this.overlay === 'tuner' ||
      (this.screen === 'home' && !this.overlay);
  }
  private saveMeta(meta: MetaState) {
    this.meta = meta;
    try { this.options.onMetaChange?.(meta); } catch { /* Storage must not interrupt play. */ }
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
    const today = dayKey(Date.now());
    if (this.meta.lastHomeDate !== today) {
      this.saveMeta({ ...this.meta, lastHomeDate: today });
      if (!checkinStatus(this.meta, Date.now()).claimedToday) this.overlay = 'checkin';
    }
    this.announce(tx('主页。可以闯关、无尽挑战、签到、进入商城和排行榜。'));
    this.invalidate();
  }
  private openPage(overlay: 'checkin' | 'stamina' | 'shop' | 'homeSettings' | 'language' | 'tuner') {
    this.stopRotation(); this.pointerCancel(); this.overlay = overlay; this.toast.at = 0;
    if (overlay === 'shop') { this.refreshStore(); this.track('shop_open'); }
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
    if (!billing || this.reconciling || this.disposed) return;
    this.reconciling = true;
    try {
      for (const purchase of await billing.owned()) {
        if (purchase.state !== 'purchased') continue;
        this.deliver(purchase.productId, grantPurchase(this.economy, purchase));
        // Finish only after the grant is saved; a failure leaves it for the next reconcile (the token guards a re-grant).
        await billing.finish(purchase).catch(() => undefined);
      }
    } catch { /* Store unreachable: try again on the next shop visit or resume. */ } finally { this.reconciling = false; }
  }
  private deliver(productId: string, granted: EconomyState | null) {
    const def = productDef(productId);
    if (!granted || !def || this.disposed) return;
    this.saveEconomy(granted);
    this.track('purchase_granted', { product: def.id });
    this.sound.win(); this.feedback('win');
    this.notify(def.id === 'no_ads' ? tx('已去除广告,看视频的奖励直接领取') : tx('购买成功:{0}', this.rewardText({ ...(def.coins ? { coins: def.coins } : {}), ...def.items }, 1)));
  }
  private async buyProduct(id: ProductId) {
    const billing = this.options.billing;
    if (!billing || this.buying || !this.storePrices[id]) { if (billing && !this.storePrices[id]) this.notify(tx('暂不可购买,请稍后再试')); return; }
    if ((id === 'super_pack' && this.economy.purchases.superPack) || (id === 'no_ads' && this.noAds)) return;
    this.buying = true; this.invalidate();
    try {
      const result = await billing.buy(id);
      if (result.status === 'purchased') {
        this.deliver(id, grantPurchase(this.economy, result.purchase));
        await billing.finish(result.purchase).catch(() => undefined);
      } else if (result.status === 'pending') this.notify(tx('付款处理中,完成后自动到账'));
      else if (result.status === 'unavailable') this.notify(tx('暂不可购买,请稍后再试'));
    } finally { this.buying = false; this.invalidate(); }
  }
  private hit(id: string, rect: Rect) { this.hits.push({ id, rect }); }
  private hitAt(p: { x: number; y: number }) {
    for (let i = this.hits.length - 1; i >= this.hitsFloor; i--) if (within(p, this.hits[i].rect)) return this.hits[i].id;
    return null;
  }
  private pageDown(p: { x: number; y: number }) {
    this.pressedHit = this.hitAt(p);
    this.pendingButton = this.pressedHit ? 99 : -1;
    this.invalidate();
  }
  private pageUp(p: { x: number; y: number }) {
    const id = this.pressedHit;
    this.pressedHit = null; this.pendingButton = -1;
    if (id && this.hitAt(p) === id) void this.pageAction(id);
    this.invalidate();
  }
  private async pageAction(id: string) {
    const now = Date.now();
    if (id === 'close') { this.overlay = this.overlay === 'language' ? 'homeSettings' : null; this.invalidate(); return; }
    if (id === 'language') { this.openPage('language'); return; }
    if (id === 'privacy') { try { await this.options.privacy?.show(); } catch { /* Form unavailable offline. */ } return; }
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
    if (id === 'checkin' || id === 'stamina' || id === 'shop' || id === 'homeSettings') { this.openPage(id); return; }
    if (id.startsWith('iap:')) { if (productDef(id.slice(4))) void this.buyProduct(id.slice(4) as ProductId); return; }
    if (id === 'restore') { this.refreshStore(); this.notify(tx('正在恢复购买…')); return; }
    if (id === 'tuner') { this.tunerLevel = Math.max(0, LEVELS.findIndex(level => level.id === this.state.level?.id)); this.tunerView = 'level'; this.openPage('tuner'); return; }
    if (this.overlay === 'tuner') { this.tunerAction(id); return; }
    if (id === 'sound') { this.toggleSound(); return; }
    if (id === 'vibe') { this.feedbackEnabled = !this.feedbackEnabled; this.feedback('place'); return; }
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
      this.saveMeta(claimed.meta); this.saveEconomy(claimed.economy);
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
      this.saveMeta(addStamina(this.meta, 1, Date.now())); this.sound.button(); this.notify(tx('体力 +1'));
      return;
    }
    if (id === 'staminaBuy') {
      const done = refillStamina(this.meta, this.economy, now);
      if (!done) { this.notify(this.meta.stamina >= STAMINA_MAX ? tx('体力已经是满的') : tx('金币不足')); this.feedback('tick'); return; }
      this.saveMeta(done.meta); this.saveEconomy(done.economy); this.sound.win(); this.notify(tx('体力已补满'));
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
      this.saveMeta(done.meta); this.saveEconomy(done.economy); this.sound.win(); this.notify(tx('已购买新手礼包:{0}', this.rewardText(PACK_CONTENTS)));
      return;
    }
    if (id === 'free') {
      if (this.rewardBusy || freeCoinsLeft(this.meta, now) <= 0) { this.notify(tx('今天的免费金币已领完,明天再来')); return; }
      this.rewardBusy = true;
      const result = await this.requestReward('freeCoins');
      this.rewardBusy = false;
      if (result !== 'completed') { this.notify(result === 'unavailable' ? tx('视频暂不可用') : tx('视频未看完,没有发放金币')); return; }
      const done = claimFreeCoins(this.meta, this.economy, Date.now());
      if (done) { this.saveMeta(done.meta); this.saveEconomy(done.economy); this.sound.win(); this.notify(tx('金币 +{0}', FREE_COINS)); }
    }
  }
  private rewardText(reward: Reward, times = 1) {
    const names: Record<string, string> = { coins: tx('金币'), stamina: tx('体力'), ...Object.fromEntries(Object.entries(TOOL_NAMES).map(([k, v]) => [k, tx(v)])) };
    return Object.entries(reward).map(([k, v]) => `${names[k]}×${(v ?? 0) * times}`).join(' ');
  }

  // ---------- page drawing helpers ----------
  private pageBg() {
    const c = this.ctx, left = -this.offsetX / this.scale, w = this.width / this.scale, h = this.logicalH;
    c.fillStyle = '#0b2a78'; c.fillRect(left, 0, w, h);
    const art = this.pageArt.size('bg'), k = Math.max(w / art.w, h / art.h);
    this.pageArt.draw(c, 'bg', left + (w - art.w * k) / 2, (h - art.h * k) / 2, art.w * k, art.h * k);
  }
  private dim() {
    const c = this.ctx; c.fillStyle = '#020a2399';
    c.fillRect(-this.offsetX / this.scale, 0, this.width / this.scale, this.logicalH);
    this.hitsFloor = this.hits.length;
  }
  /** Bold page text: no outline (user rule), only a soft navy drop shadow for legibility on bright art. */
  private outlined(text: string, x: number, y: number, size: number, color = '#ffffff', align: CanvasTextAlign = 'center', maxWidth?: number) {
    const c = this.ctx;
    c.save();
    const room = this.fitFont(text, 800, size, x, align, maxWidth);
    c.textAlign = align; y = this.inkY(text, y);
    c.shadowColor = '#04185066'; c.shadowBlur = Math.max(2, size * .12); c.shadowOffsetY = Math.max(1, size * .06);
    c.fillStyle = color;
    if (room) c.fillText(text, x, y, room); else c.fillText(text, x, y);
    c.restore();
  }
  private pressScale(id: string, r: Rect) {
    if (this.pressedHit !== id) return;
    const c = this.ctx, cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    c.translate(cx, cy); c.scale(.95, .95); c.translate(-cx, -cy);
  }
  /** Nine-slice button with centred label; `id` null draws without a tap target. */
  private pageButton(id: string | null, sprite: PageSprite, r: Rect, label: string, size = 22, icon?: PageSprite) {
    const c = this.ctx;
    if (id) this.hit(id, r);
    c.save(); if (id) this.pressScale(id, r);
    if (!this.pageArt.nine(c, sprite, r.x, r.y, r.w, r.h)) this.panel(r, '#2d86ef', r.h / 2);
    // Every pill carries a lower lip, so its glossy face centre sits a little above the box centre (labels are ink-centred).
    const cy = r.y + r.h / 2 - r.h * .04;
    if (icon) {
      c.font = `800 ${size}px ${FONT}`;
      const iw = size * 1.4, room = r.w - iw - 36;
      const tw = Math.min(room, typeof c.measureText === 'function' ? c.measureText(label).width : label.length * size);
      const left = r.x + (r.w - tw - iw - 8) / 2;
      this.pageArt.fit(c, icon, left + iw / 2, cy, iw, iw);
      this.outlined(label, left + iw + 8, cy, size, '#ffffff', 'left', room);
    } else if (label) this.outlined(label, r.x + r.w / 2, cy, size, '#ffffff', 'center', r.w - 36);
    c.restore();
  }
  private roundIcon(id: string, cx: number, cy: number, icon: PageSprite, label: string, dot = false) {
    const c = this.ctx, r = { x: cx - 30, y: cy - 30, w: 60, h: 82 };
    this.hit(id, r);
    c.save(); this.pressScale(id, r);
    this.pageArt.fit(c, 'btn_round', cx, cy, 62, 62);
    this.pageArt.fit(c, icon, cx, cy - 1, 38, 38);
    if (dot) this.pageArt.fit(c, 'badge_red_dot', cx + 22, cy - 22, 16, 16);
    this.outlined(label, cx, cy + 43, 16, '#ffffff', 'center', 86);
    c.restore();
  }
  private chip(id: string, r: Rect, icon: PageSprite, value: string) {
    const c = this.ctx;
    this.hit(id, r);
    c.save(); this.pressScale(id, r);
    if (!this.pageArt.nine(c, 'chip', r.x, r.y, r.w, r.h)) this.panel(r, '#0b2a78', r.h / 2, '#4fb4ff');
    this.pageArt.fit(c, icon, r.x + 17, r.y + r.h / 2, 30, 26);
    this.outlined(value, r.x + (r.w + 4) / 2, r.y + r.h / 2, 18, '#ffffff', 'center', r.w - 68);
    this.pageArt.fit(c, 'btn_plus', r.x + r.w - 15, r.y + r.h / 2, 24, 24);
    c.restore();
  }
  private backButton() {
    const r = { x: 12, y: this.safeTop - 4, w: 44, h: 44 };
    this.hit('close', r);
    const c = this.ctx; c.save(); this.pressScale('close', r);
    this.pageArt.fit(c, 'btn_back', r.x + r.w / 2, r.y + r.h / 2, 42, 42); c.restore();
  }
  private drawPageToast(now: number) {
    if (now - this.toast.at > 2300 || !this.toast.text) return;
    const c = this.ctx;
    c.save(); c.globalAlpha = Math.min(1, (2300 - (now - this.toast.at)) / 220);
    // On the home screen the bottom row holds the round shortcuts, so the toast sits under the resource chips.
    const tw = Math.min(350, this.toast.text.length * 14 + 40), ty = this.screen === 'home' && !this.overlay ? this.safeTop + 40 : this.logicalH - this.safeBottom - 64;
    this.panel({ x: (390 - tw) / 2, y: ty, w: tw, h: 36 }, '#061848f0', 18, '#4fb4ff'); this.text(this.toast.text, 195, ty + 18, 14, '#edf7ff', 'center', 700);
    c.restore();
  }

  /** The logo is the Block Spree badge (two staggered lines) in every language: 180 tall, 140 on short (667) screens. */
  private logoHeight() { return Math.round(Math.max(140, Math.min(180, 140 + (this.logicalH - 667) * 40 / 177))); }

  private drawHome(now: number) {
    const c = this.ctx, top = this.safeTop, rowY = top + 18, bottom = this.logicalH - this.safeBottom;
    this.refreshMeta();
    this.pageBg();
    // Resource chips share the capsule row and stop well short of the WeChat capsule (x < 288).
    this.chip('stamina', { x: 12, y: rowY - 17, w: 116, h: 34 }, 'icon_heart', `${this.meta.stamina}/${STAMINA_MAX}`);
    this.chip('shop', { x: 136, y: rowY - 17, w: 140, h: 34 }, 'icon_coin', String(this.economy.coins));
    // 20 below the resource chips (they end at top + 35).
    const logoH = this.logoHeight(), logoY = top + 55 + logoH / 2;
    if (!this.pageArt.has('title_logo_en')) this.outlined('Block Spree', 195, logoY, 44, '#ffe58a');
    this.pageArt.fit(c, 'title_logo_en', 195, logoY, logoH * 2, logoH);
    // Bottom up: round shortcuts row, 无尽挑战 (best score inside), 闯关; the hero art fills what is left.
    const dockY = bottom - 56, blueY = dockY - 30 - 20 - 74, greenY = blueY - 94;
    const next = getNextLevelIndex(this.campaignProgress);
    const resume = this.state.mode === 'level' && this.state.status === 'playing' ? this.levelDefinition!.number : 0;
    const green = { x: 45, y: greenY, w: 300, h: 82 }, blue = { x: 45, y: blueY, w: 300, h: 74 };
    this.pageButton('play', 'btn_green', green, '');
    c.save(); this.pressScale('play', green);
    this.outlined(tx('闯关'), 195, greenY + 27, 30); this.outlined(resume ? tx('继续第{0}关', resume) : tx('第{0}关', next + 1), 195, greenY + 53, 16);
    c.restore();
    this.pageButton('endless', 'btn_blue', blue, '');
    c.save(); this.pressScale('endless', blue);
    this.outlined(tx('无尽挑战'), 195, blueY + 24, 28); this.outlined(tx('最高分 {0}', this.bestScore), 195, blueY + 49, 15, '#e8f2ff');
    c.restore();
    const heroTop = logoY + logoH / 2 - 12, heroBottom = greenY - 10;
    const heroH = Math.max(120, heroBottom - heroTop);
    this.pageArt.fit(c, 'hero_home', 195, (heroTop + heroBottom) / 2, 380, heroH);
    const status = checkinStatus(this.meta, now);
    this.roundIcon('checkin', 60, dockY, 'icon_checkin', tx('签到'), !status.claimedToday);
    this.roundIcon('shop', 150, dockY, 'icon_shop', tx('商城'));
    this.roundIcon('rank', 240, dockY, 'icon_rank', tx('排行榜'));
    this.roundIcon('homeSettings', 330, dockY, 'icon_settings', tx('设置'));
    if (this.meta.stamina < STAMINA_MAX && this.homeTimer === null) {
      this.homeTimer = setTimeout(() => { this.homeTimer = null; this.invalidate(); }, 1000);
    }
  }

  /** Worded art (src/ui/page-art.ts): the picture, its blank version with `label` written on it, or `label` alone at `textY`. */
  private worded(name: PageSprite, label: string, cx: number, cy: number, w: number, h: number, size: number, textY = cy) {
    if (!this.pageArt.has(name)) { this.outlined(label, cx, textY, size, '#ffffff', 'center', w - 40); return; }
    const box = this.pageArt.fit(this.ctx, name, cx, cy, w, h);
    if (this.pageArt.blank(name)) this.outlined(label, cx, cy - box.h * .07, size, '#ffffff', 'center', box.w * .58);
  }
  /** "已领" stamp on check-in days; the blank version keeps its tick on the left. */
  private stamp(cx: number, cy: number) {
    const c = this.ctx;
    if (!this.pageArt.has('stamp_claimed')) { this.panel({ x: cx - 33, y: cy - 11, w: 66, h: 22 }, '#2f9e45', 11); this.text(tx('已领'), cx, cy, 12, '#ffffff', 'center', 800, 58); return; }
    const box = this.pageArt.fit(c, 'stamp_claimed', cx, cy, 66, 22);
    if (this.pageArt.blank('stamp_claimed')) this.text(tx('已领'), cx + box.w * .12, cy, 12, '#ffffff', 'center', 800, box.w * .62);
  }
  private dialogRect(w: number, h: number): Rect {
    const H = Math.min(h, this.logicalH - this.safeTop - this.safeBottom - 30);
    return { x: (390 - w) / 2, y: this.safeTop + 30 + (this.logicalH - this.safeTop - this.safeBottom - 30 - H) / 2, w, h: H };
  }
  private dialogFrame(r: Rect, title: PageSprite, fallback: string) {
    const c = this.ctx;
    if (!this.pageArt.nine(c, 'panel_dialog', r.x, r.y, r.w, r.h)) this.panel(r, '#0b2a78', 24, '#4fb4ff');
    this.worded(title, fallback, 195, r.y + 6, 280, 78, 28, r.y + 8);
    const close = { x: r.x + r.w - 40, y: r.y - 10, w: 48, h: 48 };
    this.hit('close', close);
    c.save(); this.pressScale('close', close); this.pageArt.fit(c, 'btn_close', close.x + 24, close.y + 24, 44, 44); c.restore();
  }
  private rewardIcon(reward: Reward): PageSprite {
    if (reward.hint && Object.keys(reward).length > 2) return 'icon_chest';
    return reward.coins ? 'icon_coin' : reward.stamina ? 'icon_heart' : reward.hint ? 'icon_hint' : reward.rotate ? 'icon_rotate' : 'icon_chest';
  }
  private drawCheckin(now: number) {
    const c = this.ctx;
    this.dim();
    const r = this.dialogRect(350, 548);
    this.dialogFrame(r, 'title_checkin', tx('每日签到'));
    const status = checkinStatus(this.meta, now), claimedCount = status.claimed;
    const gx = r.x + 22, gw = r.w - 44, cw = (gw - 16) / 3, ch = Math.max(84, Math.min(118, (r.h - 320) / 2));
    let y = r.y + 64;
    for (let i = 0; i < 6; i++) {
      const cell = { x: gx + (i % 3) * (cw + 8), y: y + Math.floor(i / 3) * (ch + 10), w: cw, h: ch };
      const claimed = i < claimedCount, today = !status.claimedToday && i === status.index;
      const reward = CHECKIN_REWARDS[i], amount = Object.values(reward)[0] ?? 0;
      c.save(); if (claimed) c.globalAlpha = .72;
      this.pageArt.nine(c, claimed ? 'cell_day_claimed' : today ? 'cell_day_today' : 'cell_day', cell.x, cell.y, cell.w, cell.h);
      this.outlined(tx('第{0}天', i + 1), cell.x + cell.w / 2, cell.y + cell.h * .21, 15);
      this.pageArt.fit(c, this.rewardIcon(reward), cell.x + cell.w / 2, cell.y + cell.h * .5, cell.w * .46, cell.h * .3);
      this.outlined(`×${amount}`, cell.x + cell.w / 2, cell.y + cell.h * .8, 18);
      c.restore();
      // The "已领" stamp sits over the reward icon so the amount below stays readable.
      if (claimed) this.stamp(cell.x + cell.w / 2, cell.y + cell.h * .5);
    }
    y += ch * 2 + 20;
    const big = { x: gx, y, w: gw, h: 84 }, claimed7 = claimedCount >= 7, today7 = !status.claimedToday && status.index === 6;
    c.save(); if (claimed7) c.globalAlpha = .72;
    this.pageArt.nine(c, today7 ? 'cell_day_today' : 'cell_day7', big.x, big.y, big.w, big.h);
    this.outlined(tx('第{0}天', 7), big.x + big.w * .21, big.y + big.h / 2, 22, '#ffffff', 'center', big.w * .34);
    this.pageArt.fit(c, 'fx_chest_glow', big.x + big.w / 2, big.y + big.h / 2, 120, 82);
    this.pageArt.fit(c, 'icon_chest', big.x + big.w / 2, big.y + big.h / 2, 84, 66);
    this.outlined(tx('大宝箱'), big.x + big.w * .79, big.y + big.h / 2, 22, '#ffffff', 'center', big.w * .34);
    c.restore();
    if (claimed7) this.stamp(big.x + big.w * .79, big.y + big.h - 12);
    y += 84 + 16;
    const bw = r.w - 60, bx = r.x + 30;
    if (status.claimedToday) {
      this.pageButton(null, 'btn_gray', { x: bx, y, w: bw, h: 52 }, tx('今日已签到'), 22);
      this.text(tx('明天再来领下一天的奖励'), 195, y + 72, 14, '#cfe0ff', 'center', 600);
    } else {
      this.pageButton('claim', 'btn_green', { x: bx, y, w: bw, h: 52 }, tx('签到'), 24);
      if (this.adsOn) this.pageButton('claimDouble', 'btn_gold', { x: bx, y: y + 62, w: bw, h: 52 }, this.noAds ? tx('免费 双倍领取') : tx('看视频 双倍领取'), 21, this.noAds ? undefined : 'icon_video');
    }
  }
  private drawStamina(now: number) {
    const c = this.ctx;
    this.refreshMeta();
    this.dim();
    const ads = this.adsOn, r = this.dialogRect(340, ads ? 432 : 366);
    this.dialogFrame(r, this.meta.stamina > 0 ? 'title_stamina' : 'title_stamina_low', this.meta.stamina > 0 ? tx('体力') : tx('体力不足'));
    this.pageArt.fit(c, 'icon_heart_big', 195, r.y + 112, 118, 100);
    this.outlined(`${this.meta.stamina}/${STAMINA_MAX}`, 195, r.y + 194, 40);
    const wait = staminaWaitMs(this.meta, now), mm = Math.floor(wait / 60000), ss = Math.floor(wait / 1000) % 60;
    this.text(wait ? tx('下一点体力 {0} 后恢复', `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`) : tx('体力已满'), 195, r.y + 234, 17, '#ffffff', 'center', 700);
    this.text(tx('每10分钟恢复1点'), 195, r.y + 260, 15, '#cfe0ff', 'center', 600);
    const bx = r.x + 26, bw = r.w - 52;
    if (ads) this.pageButton('staminaAd', 'btn_gold', { x: bx, y: r.y + 290, w: bw, h: 56 }, this.noAds ? tx('免费 +1体力') : tx('看视频 +1体力'), 22, this.noAds ? undefined : 'icon_video');
    const buy = { x: bx, y: r.y + (ads ? 356 : 290), w: bw, h: 56 }, full = this.meta.stamina >= STAMINA_MAX;
    this.pageButton(full ? null : 'staminaBuy', full ? 'btn_gray' : 'btn_blue', buy, '');
    c.save(); this.pressScale('staminaBuy', buy);
    this.outlined(tx('补满体力'), buy.x + buy.w * .4, buy.y + buy.h / 2 - 2, 22, '#ffffff', 'center', buy.w * .5 - 32);
    this.pageArt.fit(c, 'icon_coin', buy.x + buy.w * .66, buy.y + buy.h / 2 - 2, 28, 26);
    this.outlined(String(STAMINA_REFILL_PRICE), buy.x + buy.w * .74, buy.y + buy.h / 2 - 2, 22, '#ffffff', 'left');
    c.restore();
  }
  private drawHomeSettings() {
    this.dim();
    const privacy = this.privacyRequired, r = this.dialogRect(320, 308 + (this.testTools ? 58 : 0) + (privacy ? 58 : 0)), c = this.ctx;
    if (!this.pageArt.nine(c, 'panel_dialog', r.x, r.y, r.w, r.h)) this.panel(r, '#0b2a78', 24, '#4fb4ff');
    this.outlined(tx('设置'), 195, r.y + 38, 28);
    if (this.testTools) this.pageButton('tuner', 'btn_gold', { x: r.x + 24, y: r.y + 246, w: r.w - 48, h: 48 }, '难度调试', 20);
    if (privacy) {
      const row = { x: r.x + 24, y: r.y + 246 + (this.testTools ? 58 : 0), w: r.w - 48, h: 48 };
      this.hit('privacy', row);
      c.save(); this.pressScale('privacy', row);
      this.skin({ x: row.x - 4, y: row.y - 5, w: row.w + 8, h: row.h + 10 }, 'ui_button_secondary');
      this.text(tx('隐私选项'), row.x + 20, row.y + row.h / 2, 18, '#fff8e7', 'left', 700, row.w - 60);
      this.text('›', row.x + row.w - 16, row.y + row.h / 2, 16, '#cfe0ff', 'right', 700);
      c.restore();
    }
    const close = { x: r.x + r.w - 40, y: r.y - 10, w: 48, h: 48 };
    this.hit('close', close); this.pageArt.fit(c, 'btn_close', close.x + 24, close.y + 24, 44, 44);
    const rows: [string, string, boolean][] = [['sound', tx('音效'), this.sound.enabled], ['vibe', tx('震动'), this.feedbackEnabled]];
    rows.forEach(([id, label, on], i) => {
      const row = { x: r.x + 24, y: r.y + 72 + i * 58, w: r.w - 48, h: 48 };
      this.hit(id, row);
      this.skin({ x: row.x - 4, y: row.y - 5, w: row.w + 8, h: row.h + 10 }, 'ui_button_secondary');
      this.text(label, row.x + 20, row.y + row.h / 2, 18, '#fff8e7', 'left', 700);
      this.icon(on ? 'ui_toggle_on' : 'ui_toggle_off', row.x + row.w - 40, row.y + row.h / 2, 50, 27);
    });
    const lang = { x: r.x + 24, y: r.y + 188, w: r.w - 48, h: 48 };
    this.hit('language', lang);
    c.save(); this.pressScale('language', lang);
    this.skin({ x: lang.x - 4, y: lang.y - 5, w: lang.w + 8, h: lang.h + 10 }, 'ui_button_secondary');
    this.text(tx('语言'), lang.x + 20, lang.y + lang.h / 2, 18, '#fff8e7', 'left', 700);
    this.text(`${LOCALES.find(item => item.code === getLocale())?.name ?? ''}  ›`, lang.x + lang.w - 16, lang.y + lang.h / 2, 16, '#cfe0ff', 'right', 700);
    c.restore();
    if (this.options.version) this.text(tx('版本 {0}', this.options.version), 195, r.y + r.h - 22, 12, '#b9cdee', 'center', 600);
  }
  /** Language list (opened from settings); the current one is green. */
  private drawLanguage() {
    this.dim();
    const rows = Math.ceil(LOCALES.length / 2), r = this.dialogRect(350, 96 + rows * 52), c = this.ctx;
    if (!this.pageArt.nine(c, 'panel_dialog', r.x, r.y, r.w, r.h)) this.panel(r, '#0b2a78', 24, '#4fb4ff');
    this.outlined(tx('语言'), 195, r.y + 38, 28);
    const close = { x: r.x + r.w - 40, y: r.y - 10, w: 48, h: 48 };
    this.hit('close', close); this.pageArt.fit(c, 'btn_close', close.x + 24, close.y + 24, 44, 44);
    const top = r.y + 72, w = (r.w - 52) / 2, h = Math.min(46, (r.h - 92) / rows - 6);
    LOCALES.forEach((locale, i) => {
      const cell = { x: r.x + 20 + (i % 2) * (w + 12), y: top + Math.floor(i / 2) * (h + 6), w, h };
      this.pageButton(`lang:${locale.code}`, locale.code === getLocale() ? 'btn_green' : 'btn_blue', cell, locale.name, 17);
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
      button: (_, r, tone, label, size) => this.pageButton(null, tone === 'secondary' ? 'btn_blue' : tone === 'accent' ? 'btn_gold' : 'btn_green', r, label, size),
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
  private drawShop(now: number) {
    const c = this.ctx, top = this.safeTop, bottom = this.logicalH - this.safeBottom;
    this.hitsFloor = this.hits.length;
    this.pageBg();
    this.backButton();
    if (!this.pageArt.has('title_shop')) this.outlined(tx('道具商城'), 195, top + 18, 30);
    // As large as fits centred between the back button and the capsule (capsule starts near x 296).
    this.pageArt.fit(c, 'title_shop', 195, top + 20, 194, 76);
    // Coin balance sits under the title's right end, clear of the capsule; icon and number stay together.
    const coin = { x: 264, y: top + 64, w: 112, h: 32 };
    if (!this.pageArt.nine(c, 'chip', coin.x, coin.y, coin.w, coin.h)) this.panel(coin, '#0b2a78', 16);
    this.pageArt.fit(c, 'icon_coin', coin.x + 18, coin.y + 16, 28, 24);
    this.outlined(String(this.economy.coins), coin.x + 38, coin.y + 16, 18, '#ffffff', 'left', coin.w - 48);
    // Cards only (no section labels); content shrinks uniformly on short screens, nothing scrolls.
    const gap = 12, y0 = top + 110, need = 2 * 140 + gap + 4 * gap + 80 + 110 + 110, k = Math.min(1, (bottom - y0 - 8) / need);
    let y = y0;
    const items: InventoryKind[] = ['hint', 'rotate', 'refresh', 'bomb'];
    const cw = 176, chh = 140 * k;
    items.forEach((kind, i) => {
      const r = { x: 14 + (i % 2) * (cw + 10), y: y + Math.floor(i / 2) * (chh + gap), w: cw, h: chh };
      this.hit(`buy:${kind}`, r);
      c.save(); this.pressScale(`buy:${kind}`, r);
      this.pageArt.nine(c, 'card_item', r.x, r.y, r.w, r.h);
      this.pageArt.fit(c, `icon_${kind}` as PageSprite, r.x + r.w / 2, r.y + r.h * .29, 54 * k, 50 * k);
      this.outlined('×1', r.x + r.w - 26, r.y + 22, 16);
      this.outlined(tx(TOOL_NAMES[kind]), r.x + r.w / 2, r.y + r.h * .58, 17);
      this.priceTag({ x: r.x + 28, y: r.y + r.h - 46 * k, w: r.w - 56, h: 34 * k }, TOOL_PRICES[kind]);
      c.restore();
    });
    y += 2 * chh + 2 * gap;
    const wide = { x: 14, y, w: 362, h: 80 * k };
    this.hit('buy:bulldozer', wide);
    c.save(); this.pressScale('buy:bulldozer', wide);
    this.pageArt.nine(c, 'card_wide', wide.x, wide.y, wide.w, wide.h);
    this.pageArt.fit(c, 'icon_bulldozer', wide.x + 74, wide.y + wide.h / 2, 70 * k, 52 * k);
    this.outlined(`${tx(TOOL_NAMES.bulldozer)} ×1`, wide.x + 168, wide.y + wide.h / 2, 20, '#ffffff', 'center', 108);
    this.priceTag({ x: wide.x + wide.w - 136, y: wide.y + (wide.h - 38 * k) / 2, w: 120, h: 38 * k }, TOOL_PRICES.bulldozer);
    c.restore();
    y += wide.h + gap;
    const pack = { x: 14, y, w: 362, h: 110 * k };
    this.hit('pack', pack);
    c.save(); this.pressScale('pack', pack);
    this.pageArt.nine(c, 'card_pack', pack.x, pack.y, pack.w, pack.h);
    this.outlined(tx('新手礼包'), pack.x + 22, pack.y + 30 * k, 20, '#ffffff', 'left', 236);
    this.pageArt.fit(c, 'ribbon_limit', pack.x + pack.w - 46, pack.y + 14, 84, 30);
    this.text(tx('限购1次'), pack.x + pack.w - 40, pack.y + 13, 12, '#5c3809', 'center', 800, 60);
    (['hint', 'rotate', 'refresh'] as const).forEach((kind, i) => {
      const ix = pack.x + 36 + i * 70, iy = pack.y + pack.h * .68;
      this.pageArt.fit(c, `icon_${kind}` as PageSprite, ix, iy, 34, 32);
      this.outlined(`×${PACK_CONTENTS[kind]}`, ix + 30, iy + 6, 15);
    });
    const packBtn = { x: pack.x + pack.w - 132, y: pack.y + pack.h * .44, w: 116, h: 40 * k };
    if (this.meta.packBought) this.pageButton(null, 'btn_gray', packBtn, tx('已购买'), 17);
    else this.priceTag(packBtn, PACK_PRICE);
    c.restore();
    y += pack.h + gap;
    if (!this.adsOn) return;
    const free = { x: 14, y, w: 362, h: 110 * k }, left = freeCoinsLeft(this.meta, now);
    this.pageArt.nine(c, 'card_free', free.x, free.y, free.w, free.h);
    this.pageArt.fit(c, 'icon_coin_pile', free.x + 48, free.y + free.h / 2, 66 * k, 58 * k);
    this.outlined(tx('免费金币'), free.x + 153, free.y + free.h * .28, 20, '#ffffff', 'center', 134);
    this.text(tx('看视频领 {0} 金币', FREE_COINS), free.x + 153, free.y + free.h * .55, 13, '#ffffff', 'center', 700, 134);
    this.text(tx('今日剩余 {0} 次', left), free.x + 153, free.y + free.h * .78, 12, '#cfe0ff', 'center', 600, 134);
    const btn = { x: free.x + free.w - 136, y: free.y + (free.h - 48 * k) / 2, w: 124, h: 48 * k };
    if (left > 0) this.pageButton('free', 'btn_gold', btn, tx('免费领'), 19, this.noAds ? undefined : 'icon_video');
    else this.pageButton(null, 'btn_gray', btn, tx('明日再来'), 17);
  }
  private priceTag(r: Rect, price: number) {
    const c = this.ctx;
    if (!this.pageArt.nine(c, 'btn_price', r.x, r.y, r.w, r.h)) this.panel(r, '#2d86ef', r.h / 2);
    // Coin + number centred as one group on the pill's face, which sits a little above the box centre (lower lip).
    const size = Math.min(20, r.h * .62), label = String(price), iw = r.h * .8, gap = 4, cy = r.y + r.h / 2 - r.h * .04;
    c.font = `800 ${size}px ${FONT}`;
    const tw = typeof c.measureText === 'function' ? c.measureText(label).width : label.length * size * .6;
    const left = r.x + (r.w - iw - gap - tw) / 2;
    this.pageArt.fit(c, 'icon_coin', left + iw / 2, cy, iw, r.h * .7);
    this.outlined(label, left + iw + gap, cy, size, '#ffffff', 'left');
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
      c.font = `850 ${f.size}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
      c.lineWidth = Math.max(3, f.size * .22); c.strokeStyle = '#142052'; c.strokeText(tx(f.text), 0, 0);
      c.fillStyle = f.color; c.fillText(tx(f.text), 0, 0); c.restore();
    }
  }
  private burst(cells: (Cell & { tone?: number })[], combo = 0, cx = 3.5, cy = 3.5) {
    const start = Date.now();
    for (const p of cells) {
      const now = start + this.clearDelay({ cx, cy }, p) + FEEL.clearFlash;
      const tone = TONES[(p.tone ?? 0) % TONES.length];
      for (let i = 0; i < (combo > 1 ? 4 : 3); i++) {
        const angle = Math.random() * Math.PI * 2, speed = 35 + Math.random() * (combo > 1 ? 155 : 115);
        this.particles.push({ x: this.board.x + (p.x + .5) * this.cell, y: this.board.y + (p.y + .5) * this.cell,
          vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 65, size: 1.8 + Math.random() * 3.2,
          color: i === 0 ? tone.light : i === 1 ? tone.base : '#ecfbff', born: now, life: 430 + Math.random() * 270,
          star: i === 0 && (p.x + p.y) % 3 === 0 });
      }
    }
    this.particles = this.particles.slice(-200);
  }
  private celebrate() {
    const now = Date.now();
    for (let i = 0; i < 45; i++) this.particles.push({ x: 50 + Math.random() * 290, y: this.board.y + Math.random() * 60, vx: (Math.random() - .5) * 130, vy: -30 - Math.random() * 140, size: 2 + Math.random() * 4, color: ['#7ce9ff', '#c397ff', '#ffcf81'][i % 3], born: now, life: 900 + Math.random() * 500 });
    this.particles = this.particles.slice(-160);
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
      if (p.chip && this.pageArt.has(p.chip)) {
        const e = (now - p.born) / 1000;
        c.save(); c.globalAlpha = Math.min(1, (p.life - (now - p.born)) / 180);
        c.translate(p.x + p.vx * e, p.y + p.vy * e + 420 * e * e); c.rotate(e * (p.vx > 0 ? 7 : -7));
        this.pageArt.fit(c, p.chip, 0, 0, p.size, p.size); c.restore();
        continue;
      }
      const elapsed = (now - p.born) / 1000; c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(1, (p.life - (now - p.born)) / 200); c.shadowColor = p.color; c.shadowBlur = p.star ? 8 : 3; c.translate(p.x + p.vx * elapsed, p.y + p.vy * elapsed + 150 * elapsed * elapsed); c.rotate(elapsed * 3); c.fillStyle = p.color; if (p.star) this.star(0, 0, p.size * 1.4, p.color); else c.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * .65); c.restore();
    }
  }
}
