import type { Cell, Hint, Piece } from './game.ts';

export type LevelGoalKind = 'lines' | 'gems' | 'ice' | 'color' | 'crates' | 'bombs' | 'combo';
export type LevelGoal = { kind: LevelGoalKind; target: number; color?: number };
export type LevelGoalProgress = LevelGoal & { current: number };
export type LevelMechanic = 'lines' | 'gems' | 'ice' | 'dual' | 'colors' | 'crates' | 'bombs' | 'steel' | 'combo' | 'mixed';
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
  /** Combo goals: placements in a row without a clear while the streak is kept alive. */
  comboMisses?: number;
  /** Remaining active-play time. Pure core only changes this through advanceLevelTime. */
  timeRemainingMs?: number;
  /** Issued once on victory; absent before settlement, zero for an untimed level. */
  timeBonus?: number;
};
