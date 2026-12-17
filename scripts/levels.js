// 出题和难度：node scripts/levels.js [--write] [--quick]
//   先做规则自检（能不能消、连不连得上、整行收起来、加一批），
//   再给第 2–60 关找种子（细心的机器人用这一关的加一批次数能消光，乱点的机器人 10 次里赢的次数在这一关的范围里），
//   --write 把找到的种子写进 src/game.js 的 /*LEVELS*/ 段；
//   最后让三个机器人（乱点 / 随手玩 / 细心玩）把第 1–60 关和 30 天的每日挑战各玩一遍，报胜率、用了几次加一批、盘面最多几个格子。
const fs = require('fs'), path = require('path');
const SRC = path.join(__dirname, '..', 'src', 'game.js');
const NP = require(SRC), C = NP.core;
const WRITE = process.argv.includes('--write'), QUICK = process.argv.includes('--quick');
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('✖ ' + m); } };

/* ---------- 规则自检 ---------- */
{
  const B = s => s.replace(/\s/g, '').split('').map(Number);
  // 9 列：第 0 行 0–8，第 1 行 9–17……
  const b = B('375528641 946881973');
  ok(C.pairWhy(b, 0, 1) === 0, '挨着的 3 和 7 应该能消');
  ok(C.pairWhy(b, 2, 3) === 0, '挨着的 5 和 5 应该能消');
  ok(C.pairWhy(b, 0, 2) === 1 || C.pairWhy(b, 0, 2) === 2, '3 和 5 不能消');
  ok(C.pairWhy(b, 8, 9) === 0, '行尾的 1 和下一行开头的 9 应该能消（读书的顺序）');
  ok(C.pairWhy(b, 4, 13) === 0, '竖着挨着的 2 和 8 应该能消');
  ok(C.pairWhy(b, 1, 9) === 1, '7 和左下的 9 数不对');
  ok(C.pairWhy(b, 2, 4) === 1, '5 和 2 数不对');
  ok(C.pairWhy(b, 0, 10) === 2 || C.pairWhy(b, 0, 10) === 1, '3 和右下的 4 不能消');
  // 隔着空格
  const g = B('300000007 000000000 300000000');
  ok(C.pairWhy(g, 0, 8) === 0, '同一行中间全是空格应该能消');
  ok(C.pairWhy(g, 0, 18) === 0, '同一列中间全是空格应该能消');
  ok(C.pairWhy(g, 8, 18) === 0, '读书的顺序中间全是空格（7 和下下行的 3）应该能消');
  const d = B('100000000 050000000 009000000');
  ok(C.pairWhy(d, 0, 20) === 2, '右下斜线中间隔着 5 不能消');
  d[10] = 0; ok(C.pairWhy(d, 0, 20) === 0, '右下斜线中间是空格应该能消');
  const e = B('000000001 000000050 000000900');
  ok(C.pairWhy(e, 8, 24) === 2, '左下斜线隔着 5 不能消'); e[16] = 0; ok(C.pairWhy(e, 8, 24) === 0, '左下斜线中间是空格应该能消');
  const f = B('100000009 200000000');
  ok(C.pairWhy(f, 8, 9) === 1, '行尾 9 和下一行开头的 2 数不对');
  // moves 和 pairWhy 一致：随机盘面上，moves 列出的都能消，没列出的都不能消
  let agree = true;
  for (let s = 0; s < 300 && agree; s++) {
    const r = C.rng32(s + 1), n = 9 + Math.floor(r() * 60), bb = []; for (let i = 0; i < n; i++) bb.push(r() < 0.45 ? 0 : 1 + Math.floor(r() * 9));
    if (!bb.some(x => x)) continue;
    const M = new Set(C.moves(bb).map(m => m[0] + ',' + m[1]));
    for (let i = 0; i < n && agree; i++) for (let j = i + 1; j < n; j++) { const can = C.pairWhy(bb, i, j) === 0; if (can !== M.has(i + ',' + j)) { agree = false; console.log('  不一致', JSON.stringify(bb), i, j, can); break; } }
  }
  ok(agree, 'moves() 和 pairWhy() 在 300 个随机盘面上不一致');
  // 整行收起来
  const h = B('112000000 300000000 7');
  let r1 = C.clearP(h, 0, 1); ok(r1.gone.length === 0 && r1.b.length === 19, '一行没消光不收');
  let r2 = C.clearP(B('100000009 345345345 5'), 0, 8); ok(r2.gone.join() === '0' && r2.b.length === 10 && r2.b[0] === 3, '第一行消光收起来，下面往上挪');
  let r3 = C.clearP(B('100000000 900000000'), 0, 9); ok(r3.gone.length === 2 && r3.b.length === 0, '两行一起消光，盘面空了');
  let r4 = C.clearP(B('123456789 1'), 0, 9); ok(r4.gone.join() === '1' && r4.b.length === 9 && r4.b[0] === 0, '最后一行（不满 9 个）消光也收起来');
  // 加一批
  ok(C.addB(B('102003')).join('') === '102003123', '加一批：剩下的数按顺序接在后面');
  // 第 1 关
  ok(C.play(C.L1.slice(), 0, 'careful').win, '第 1 关不用加一批就能消光');
  console.log(bad ? '规则自检有 ' + bad + ' 项没过' : '✔ 规则自检通过（能不能消、横竖斜、隔空格、行尾接行首、moves 和 pairWhy 一致、整行收起、加一批）');
}

/* ---------- 找种子 ---------- */
const att = [];
let t0 = Date.now();
for (let n = 2; n <= C.NLV; n++) { const P = C.lvParams(n), f = C.findBoard(n, P, 0); if (!C.judge(f.b, P)) console.log('  ⚠ 第 ' + n + ' 关 200 个种子里没有完全合格的，用了第 ' + f.att + ' 个（细心的能消光）'); att.push(f.att); }
console.log('第 2–60 关的种子：' + att.join(',') + '（' + (Date.now() - t0) + ' 毫秒）');
if (WRITE) {
  let s = fs.readFileSync(SRC, 'utf8');
  s = s.replace(/const LVATT=\[[^\]]*\];/, 'const LVATT=[' + att.join(',') + '];');
  fs.writeFileSync(SRC, s); console.log('已写进 src/game.js');
} else if (att.join(',') !== C.LVATT.join(',')) console.log('⚠ src/game.js 里的种子和现在找到的不一样，运行 node scripts/levels.js --write');

/* ---------- 机器人 ---------- */
const lv = n => { const P = C.lvParams(n); return n === 1 ? { b: C.L1.slice(), adds: P.adds } : { b: C.genBoard(C.attSeed(n, att[n - 2], P), P.cnt), adds: P.adds }; };
const K = QUICK ? 3 : 20;
function report(name, list) {
  const out = [];
  for (const kind of ['rand', 'casual', 'careful']) {
    let w = 0, tot = 0, used = [0, 0, 0, 0, 0, 0], peak = 0, mv = 0;
    for (const L of list) for (let k = 0; k < (kind === 'careful' ? 1 : K); k++) {
      const o = C.play(L.b.slice(), L.adds, kind, C.rng32(77 + k * 1013)); tot++; mv += o.mv; peak = Math.max(peak, o.peak);
      if (o.win) { w++; used[o.used]++; }
    }
    out.push(`  ${{ rand: '乱点  ', casual: '随手玩', careful: '细心玩' }[kind]} 胜率 ${(100 * w / tot).toFixed(0).padStart(3)}%（${w}/${tot}）  赢的局用了几次加一批 0/1/2/3/4/5：${used.join('/')}  平均每局消 ${(mv / tot).toFixed(0)} 对  盘面最多 ${peak} 格（${Math.ceil(peak / 9)} 行）`);
  }
  console.log(name); out.forEach(l => console.log(l));
}
for (const [a, b] of [[1, 5], [6, 15], [16, 30], [31, 60]]) { const list = []; for (let n = a; n <= b; n++) list.push(lv(n)); const P = C.lvParams(b); report(`第 ${a}–${b} 关（开局 ${C.lvParams(a).cnt}–${P.cnt} 个数，加一批 ${C.lvParams(a).adds}${a === 31 ? '（逢 10 的关 2）' : ''} 次）`, list); }
{ const list = []; t0 = Date.now(); for (let d = 0; d < 30; d++) { const dt = new Date(Date.UTC(2027, 0, 1) + d * 864e5), dn = dt.getUTCFullYear() * 1e4 + (dt.getUTCMonth() + 1) * 100 + dt.getUTCDate(); list.push(C.dailyInfo(dn)); }
  const ms = Date.now() - t0; report(`30 天的每日挑战（开局 ${C.DAILY_P.cnt} 个数，加一批 ${C.DAILY_P.adds} 次；出 30 天的题共 ${ms} 毫秒）`, list);
  ok(list.every(L => C.play(L.b.slice(), L.adds, 'careful').win), '每日挑战细心的机器人都能消光'); }
// 60 关以后
{ const list = []; t0 = Date.now(); for (let n = 61; n <= 90; n++) list.push(C.levelInfo(n)); report(`第 61–90 关（出题 ${Date.now() - t0} 毫秒）`, list); }
for (let n = 1; n <= 60; n++) { const L = lv(n); if (!C.play(L.b.slice(), L.adds, 'careful').win) ok(false, '第 ' + n + ' 关细心的机器人没能消光'); }
console.log(bad ? '\n有 ' + bad + ' 项没过' : '\n全部通过');
process.exit(bad ? 1 : 0);
