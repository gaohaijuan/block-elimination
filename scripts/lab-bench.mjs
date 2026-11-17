// Plays every lab level with the built-in hint search (no tools) over many supply seeds and prints
// win rate and moves. A rough fun/difficulty check before people play them; see docs/LAB.md.
//   node scripts/lab-bench.mjs [runs]
import { createLevel, placePiece, findHint, getLevelGoals } from '../src/core/game.ts';
import { LAB_LEVELS } from '../src/core/lab-levels.ts';

const runs = Number(process.argv[2] || 40);
for (const level of LAB_LEVELS) {
  const base = level.flow.seed, results = [];
  for (let run = 0; run < runs; run++) {
    level.flow.seed = base + run * 104729;
    let state = createLevel(level.id), blasts = 0, hits = 0, maxCombo = 0;
    while (state.status === 'playing' && state.moves < 300) {
      const hint = findHint(state);
      if (!hint) break;
      const result = placePiece(state, hint.index, hint.x, hint.y);
      if (!result) break;
      blasts += result.blasts?.length ?? 0; hits += result.hits?.length ?? 0;
      state = result.state; maxCombo = Math.max(maxCombo, state.combo);
    }
    const goals = getLevelGoals(state).map(goal => `${goal.current}/${goal.target}`).join(' ');
    results.push({ won: state.status === 'won', moves: state.moves, lines: state.lines, blasts, goals, maxCombo });
  }
  level.flow.seed = base;
  const won = results.filter(r => r.won), avg = list => list.length ? (list.reduce((a, b) => a + b, 0) / list.length).toFixed(1) : '-';
  const lost = results.filter(r => !r.won);
  console.log(`${level.id} ${level.title.padEnd(6, '　')} 通关 ${String(won.length).padStart(2)}/${runs}  步数均 ${avg(won.map(r => r.moves))}`
    + `  爆炸均 ${avg(results.map(r => r.blasts))}  最大连消均 ${avg(results.map(r => r.maxCombo))}`
    + (lost.length ? `  失败时进度例: ${lost.slice(0, 3).map(r => r.goals).join(', ')}` : ''));
}
