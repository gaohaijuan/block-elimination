import type { Cell, Hint, Piece } from './game.ts';

export type LevelGoalKind = 'lines' | 'gems' | 'ice' | 'color' | 'crates' | 'bombs' | 'combo' | 'timers';
export type LevelGoal = { kind: LevelGoalKind; target: number; color?: number };
export type LevelGoalProgress = LevelGoal & { current: number };
export type LevelMechanic = 'lines' | 'gems' | 'ice' | 'dual' | 'colors' | 'crates' | 'bombs' | 'steel' | 'combo' | 'timers' | 'mixed';
/** A timed bomb (1.3.0): a colour block counting down `left` placements; clearing its block defuses it. */
export type TimerCell = Cell & { left: number };
export type LevelDifficulty = 4 | 5 | 6 | 7 | 8;

/** Fixed challenges and seeded, board-aware campaign levels share a replayable witness. */
export type LevelDefinition = {
  id: string;
  number: number;
  mechanic: LevelMechanic;
  learning: boolean;
  title: string;
  subtitle: string;
  description: string;
  difficulty: LevelDifficulty;
  starScores: [number, number, number];
  board: number[][];
  gems: Cell[];
  ice: Cell[];
  /** Lab mechanics: blocks carrying a bomb (3×3 blast when cleared). Crates and steel live in `board`. */
  bombs?: Cell[];
  /** Timed bombs on the board at the start, and the countdown of the ones dealt in the tray (default TIMER_START). */
  timers?: TimerCell[];
  timerStart?: number;
  /** Lab levels sit outside the 30-level campaign: no unlocks, stars, coins or leaderboard. */
  lab?: boolean;
  goals: LevelGoal[];
  batches: Piece[][];
  solution: Hint[];
  /** Positive = countdown; null = unlimited planning; omitted = legacy placement budget. */
  timeLimitSeconds?: number | null;
  /** Offline witness/server score estimate; only legacy levels with an omitted clock enforce it. */
  maxMoves: number;
  /** Runtime supply follows the board; batches/solution remain a verified example route. */
  /**
   * `pressure` (0–1, campaign curve in docs/CAMPAIGN.md): how quickly supply stops rescuing the board as goals
   * progress, so long levels fill up and mistakes cost more. Omitted = the older tier-based ramp (lab levels).
   */
  flow?: { seed: number; openingBatches: number; pressure?: number };
};

export type LevelProgress = {
  id: string;
  gems: Cell[];
  ice: Cell[];
  collectedGems: number;
  clearedIce: number;
  clearedColors: number[];
  /** Lab mechanics only (present when the level uses them). */
  bombs?: Cell[];
  detonated?: number;
  brokenCrates?: number;
  bestCombo?: number;
  /** Timed bombs (present when the level uses them): still ticking, defused, and gone off (their 3×3 turned to stone). */
  timers?: TimerCell[];
  defused?: number;
  fizzled?: number;
  /** Combo goals: placements in a row without a clear while the streak is kept alive. */
  comboMisses?: number;
  /** Remaining active-play time. Pure core only changes this through advanceLevelTime. */
  timeRemainingMs?: number;
  /** Issued once on victory; absent before settlement, zero for an untimed level. */
  timeBonus?: number;
  /** Studio baseline 61: easing steps after losing the same level 2 / 4 times in a row (1 or 2; absent = none). */
  ease?: number;
};
