// Launch criteria (RESUME.md) over .local/campaign-audit.json; prints failures and a redo list.
// Several audit files (independent check sets) are pooled, weighted by games played.
const files = process.argv.slice(2).length ? process.argv.slice(2) : ['.local/campaign-audit.json'];
const sets = files.map(f => require(require('path').resolve(f)));
const rows = sets[0].map((row, i) => {
  const all = sets.map(set => set[i]), w = k => all.reduce((a, r) => a + r.games[k], 0);
  const avg = (key, k) => all.reduce((a, r) => a + r[key] * r.games[k], 0) / w(k);
  return { ...row, casual: avg('casual', 'casual'), expert: avg('expert', 'expert'), moves: avg('moves', 'expert'), earlyLoss: avg('earlyLoss', 'casual') };
});
const at = n => rows[n - 1], fails = {};
const flag = (n, why) => (fails[n] ??= []).push(why);
const pct = v => Math.round(v * 100);
for (const r of rows) {
  const goals = r.goals.split(' ').map(g => { const [kind, t] = g.split(':'); return { kind, target: +t }; });
  const comboOnly = goals.every(g => g.kind === 'combo');
  const capped = goals.filter(g => g.kind !== 'combo').every(g => g.kind === 'crates' && g.target >= r.crates);
  if (r.expert < r.targetExpert) flag(r.n, `expert ${pct(r.expert)}<${pct(r.targetExpert)}`);
  const d = r.casual - r.targetCasual;
  if (r.role === 'learn') { if (d < -.1 || r.casual > .99) flag(r.n, `casual ${pct(r.casual)} vs ${pct(r.targetCasual)}`); }
  else {
    const easyAllowance = comboOnly || r.pressure >= 1.5 ? .15 : .1;
    if (d < -.1 || d > easyAllowance) flag(r.n, `casual ${pct(r.casual)} vs ${pct(r.targetCasual)}`);
  }
  const len = r.moves / r.targetMoves;
  if (!comboOnly && !capped && (len > 1.15 || len < .85)) flag(r.n, `moves ${r.moves}/${r.targetMoves}`);
  if ((r.role === 'learn' || r.role === 'easy') && len > 1.3) flag(r.n, `long ${r.moves}/${r.targetMoves}`);
  if (r.earlyLoss > .25 && r.casual < .95) flag(r.n, `early ${pct(r.earlyLoss)}%`);
}
const c = n => at(n).casual;
// Rhythm groups come from the plan in the audit rows: a pair run is easy, normal, normal, hard on the same codes.
for (let k = 0; k + 3 < rows.length; k++) {
  const run = rows.slice(k, k + 4);
  if (!run.every(r => r.codes === run[0].codes) || run.map(r => r.role).join() !== 'easy,normal,normal,hard') continue;
  const [a, , , b] = run.map(r => r.n);
  for (const n of [a + 1, a + 2]) if (c(n) > c(a) + .03) flag(n, `normal ${pct(c(n))} > easy ${a} ${pct(c(a))}`);
  for (const n of [a + 1, a + 2]) if (c(b) > c(n) + .03) flag(b, `hard ${pct(c(b))} > normal ${n} ${pct(c(n))}`);
}
for (const boss of rows.filter(r => r.role === 'boss')) {
  const n = boss.n;
  if (n > 1 && c(n) >= c(n - 1)) flag(n, `boss ${pct(c(n))} >= prev ${pct(c(n - 1))}`);
  if (n < rows.length && c(n + 1) < c(n) + .1) flag(n + 1, `breather ${pct(c(n + 1))} < boss+10 (${pct(c(n))})`);
}
const list = Object.keys(fails).map(Number).sort((a, b) => a - b);
for (const n of list) console.log(n, at(n).role, at(n).codes, fails[n].join('; '));
console.log(list.length ? `FAIL ${list.length}: ${list.join(',')}` : 'ALL PASS');
