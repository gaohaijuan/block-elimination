/**
 * Checks every shipped level against the difficulty curve (docs/CAMPAIGN.md) on fresh supply seeds the author never
 * tuned on: the expert bot (in-game hint search) and the casual proxy play each level many times. The games are
 * `checkLevel` in src/core/bots.ts — the in-game tuner's live check plays the first ones of the same list.
 * Per level it reports both win rates, the expert's moves and, for casual losses, how far the goals had got — the
 * curve wants losses late, on a filling board, not in the opening. Writes .local/campaign-audit.json.
 *
 *   node scripts/audit-campaign.mjs                 all 100 levels over worker processes
 *   node scripts/audit-campaign.mjs --only 56,57    just these levels, merged into the existing report
 *   AUDIT_FROM=3000 AUDIT_OUT=.local/x.json …       another, independent set of check games
 *   node scripts/audit-campaign.mjs --part 3/20     one slice, JSON lines (used by the workers)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
// 252 runs one heavy job at a time, at most 4 workers (大总管 12-01, docs/MOBILE.md 252 内存); HEAVY_PARALLEL overrides.
const HEAVY_PARALLEL = Math.max(1, Number(process.env.HEAVY_PARALLEL ?? 4));
import { LEVELS } from '../src/core/levels.ts';
import { checkLevel, CHECK_RUNS } from '../src/core/bots.ts';
import { curve, PLAN, CRATE } from './author-campaign.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const runs = { expert: Number(process.env.AUDIT_EXPERT ?? CHECK_RUNS.expert), casual: Number(process.env.AUDIT_CASUAL ?? CHECK_RUNS.casual) };
// AUDIT_FROM plays another set of check games (an independent re-check of levels already tuned against the audit).
const from = Number(process.env.AUDIT_FROM ?? 0);

/** The curve's targets for level `n` (1-based) — what the audit and the in-game tuner judge against. */
export function targetFor(n) {
  const [codes, role] = PLAN[n - 1], target = curve(n, role);
  return { codes, role, moves: +target.moves.toFixed(1), casual: +target.casual.toFixed(2), expert: target.expert };
}

function audit(index) {
  const level = LEVELS[index], target = targetFor(index + 1);
  return {
    n: index + 1, id: level.id, codes: target.codes, role: target.role, pressure: level.flow.pressure,
    goals: level.goals.map(goal => `${goal.kind}:${goal.target}`).join(' '),
    crates: level.board.flat().filter(v => v === CRATE).length,
    targetMoves: target.moves, targetCasual: target.casual, targetExpert: target.expert,
    ...checkLevel(level.id, level.flow.seed, runs, from),
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
const part = process.argv.indexOf('--part');
if (!isMain) { /* imported */ } else if (part >= 0) {
  const [slice, total] = process.argv[part + 1].split('/').map(Number);
  const indices = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',').map(n => Number(n) - 1) : LEVELS.map((_, i) => i);
  for (let k = slice; k < indices.length; k += total) process.stdout.write(JSON.stringify(audit(indices[k])) + '\n');
} else {
  // --only 56,57: audit just these and merge them into the existing report.
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
  const total = Math.max(1, Math.min(HEAVY_PARALLEL, availableParallelism() - 2)), rows = [];
  await Promise.all(Array.from({ length: total }, (_, slice) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--part', `${slice}/${total}`, ...(only ? ['--only', only] : [])], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buffer = '';
    child.stdout.on('data', chunk => {
      buffer += chunk; const lines = buffer.split('\n'); buffer = lines.pop();
      for (const line of lines) if (line) rows.push(JSON.parse(line));
    });
    child.on('exit', code => code ? reject(Error(`worker ${slice} exited ${code}`)) : resolve());
  })));
  const out = path.join(root, process.env.AUDIT_OUT ?? '.local/campaign-audit.json');
  if (only && fs.existsSync(out)) {
    const previous = JSON.parse(fs.readFileSync(out, 'utf8'));
    for (const row of previous) if (!rows.some(r => r.n === row.n)) rows.push(row);
  }
  rows.sort((a, b) => a.n - b.n);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(rows, null, 2) + '\n');
  console.log(`Audited ${rows.length} levels (expert ${runs.expert}, casual ${runs.casual} runs each).`);
}
