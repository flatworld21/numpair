// 机器人通关检查：node scripts/wx-bot.js [最后一关=60] [每日挑战天数=30]
// 和 wx-smoke.js 一样用假的 wx 接口在 Node 里运行微信版（wxgame/game.js），但这里是老老实实地玩：
// 细心的机器人挑一对，真的发触摸事件先点一个数、再点和它凑的那个（看不见的格子先翻出来），没得消了点「加一批」按钮；
// 第 1–N 关每关一局 + N 天的每日挑战，390×844 和 360×640 各一遍，每一局都要消光过关，过程中游戏不能报错。
const path = require('path');
const ENTRY = path.join(__dirname, '..', 'wxgame', 'game.js');
const LAST = +process.argv[2] || 60, DAYS = process.argv[3] != null ? +process.argv[3] : 30;
const RealDate = Date;

function run(phone) {
  const errors = [], store = {}, touch = {}; let rafQ = [], clock = 1.7e12, fakeDay = null;
  const mkCtx = cv => new Proxy({ canvas: cv }, { get: (t, p) => p in t ? t[p] : p === 'measureText' ? (x => ({ width: String(x).length * 8 })) : /^create.*Gradient$/.test(String(p)) ? (() => ({ addColorStop() { } })) : (() => { }), set: (t, p, v) => { t[p] = v; return true; } });
  const mkCanvas = () => { const cv = { width: 300, height: 150 }; let c = null; cv.getContext = () => c || (c = mkCtx(cv)); return cv; };
  const base = {
    getWindowInfo: () => ({ windowWidth: phone.w, windowHeight: phone.h, pixelRatio: 3, safeArea: { top: phone.top, bottom: phone.h - phone.bottom } }),
    getSystemInfoSync: () => ({ windowWidth: phone.w, windowHeight: phone.h, pixelRatio: 3, language: 'zh_CN', safeArea: { top: phone.top, bottom: phone.h - phone.bottom } }),
    getAppBaseInfo: () => ({ language: 'zh_CN' }), getMenuButtonBoundingClientRect: () => ({ bottom: phone.top + 36 }), createCanvas: mkCanvas,
    getStorageSync: k => store[k], setStorageSync: (k, v) => { store[k] = v; },
    onTouchStart: f => touch.start = f, onTouchMove: f => touch.move = f, onTouchEnd: f => touch.end = f, onTouchCancel: f => touch.cancel = f,
    createWebAudioContext: undefined, createRewardedVideoAd: undefined,
  };
  global.wx = new Proxy(base, { get: (t, p) => p in t ? t[p] : (() => { }) });
  global.GameGlobal = {}; global.requestAnimationFrame = f => { rafQ.push(f); };
  // 每日挑战换日子：游戏里用 new Date() 取今天
  global.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fakeDay != null ? fakeDay : RealDate.now()); } static now() { return clock; } };
  const realErr = console.error; console.error = (...a) => errors.push(a.map(x => x && x.stack || String(x)).join(' ').slice(0, 600));
  const res = { wins: 0, games: 0, adds: 0, pairs: 0, stars: [0, 0, 0, 0], taps: 0, maxRows: 0, scrolled: 0, fails: [] };
  try {
    for (const k of Object.keys(require.cache)) if (k.includes(path.sep + 'wxgame' + path.sep)) delete require.cache[k];
    require(ENTRY);
    const G = GameGlobal.__NPGAME.dbg, GM = G.GM;
    const frames = n => { for (let i = 0; i < n; i++) { clock += 16; const q = rafQ; rafQ = []; q.forEach(f => f()); } };
    const tapL = q => { const p = G.toScreen(q.x, q.y); touch.start({ changedTouches: [{ identifier: 1, clientX: p.x, clientY: p.y }] }); frames(1); touch.end({ changedTouches: [{ identifier: 1, clientX: p.x, clientY: p.y }] }); res.taps++; };
    const tapUI = id => { const b = G.ui().find(u => u.id === id); if (!b) { errors.push('找不到按钮 ' + id + '（' + GM.state + '）'); return; } tapL({ x: b.x + b.w / 2, y: b.y + b.h / 2 }); };
    frames(5);
    const playOne = (name, start) => {
      start(); frames(10); res.games++;
      for (let k = 0; k < 3000 && GM.state === 'play' && !errors.length; k++) {
        if (GM.win || GM.overT) { frames(10); continue; }
        const m = G.botPlan(); if (!m) { frames(5); continue; }
        if (m.add) { const l0 = GM.b.length; tapUI('tAdd'); frames(40); if (!(GM.b.length > l0)) errors.push(name + '：点「加一批」没有加数'); res.adds++; continue; }
        if (GM.sy > 0) res.scrolled++;
        res.maxRows = Math.max(res.maxRows, Math.ceil(GM.b.length / 9));
        if (m.only) { tapL(m.b); frames(6); if (GM.sel !== m.i) { errors.push(name + '：点第一个数没有选中（隔得远的一对）'); break; } continue; } // 两格隔得远：先点第一个，翻过去再点第二个
        const p0 = GM.pr;
        if (m.selFirst) { tapL(m.a); frames(6); if (GM.sel !== m.i) { errors.push(name + '：点第一个数没有选中 ' + JSON.stringify({ m, sel: GM.sel, sy: GM.sy, syT: GM.syT, g: G.geo(), slide: !!GM.slide, add: !!GM.addFx, st: GM.state, tip: GM.toast })); break; } }
        tapL(m.b); frames(8);
        if (GM.pr !== p0 + 1) { errors.push(name + '：点两个能凑的数没有消掉 ' + JSON.stringify(m)); break; }
        res.pairs++;
      }
      frames(200);
      if (GM.state !== 'end' || !GM.end || GM.end.fail) { res.fails.push(name + '（' + GM.state + (GM.end && GM.end.fail ? ' 输了' : '') + '）'); return; }
      res.wins++; res.stars[GM.end.stars]++;
    };
    const sv = G.getSave(); sv.tut = false; // 第 1 关带着新手引导玩
    for (let n = 1; n <= LAST && !errors.length; n++) playOne('第 ' + n + ' 关', () => { G.goMenu(); G.getSave().lvl = Math.max(G.getSave().lvl, n - 1); G.startGame('level', n); });
    for (let d = 0; d < DAYS && !errors.length; d++) {
      fakeDay = RealDate.UTC(2027, 0, 1, 4) + d * 864e5;
      playOne('每日挑战 ' + new RealDate(fakeDay).toISOString().slice(0, 10), () => { G.goMenu(); G.startGame('daily'); });
    }
    // 盘面很长要往下翻：开局先连点 3 次「加一批」（12 行以上），再让机器人玩（看不见的格子先翻出来再点）；输赢不要求，只要点得准、不报错
    for (const n of [31, 45, 52]) if (!errors.length) { const f0 = res.fails.length, w0 = res.wins; playOne('长盘面 第 ' + n + ' 关', () => { G.goMenu(); G.startGame('level', n); frames(5); for (let i = 0; i < 3; i++) { tapUI('tAdd'); frames(30); } }); res.fails.length = f0; res.wins = w0; res.games--; }
  } catch (e) { errors.push(e.stack || String(e)); }
  finally { console.error = realErr; global.Date = RealDate; }
  return { errors, res };
}

let bad = 0;
for (const ph of [{ n: 'iPhone 390×844', w: 390, h: 844, top: 47, bottom: 34 }, { n: '小屏安卓 360×640', w: 360, h: 640, top: 24, bottom: 0 }]) {
  const t0 = RealDate.now(), { errors, res } = run(ph);
  const ok = !errors.length && !res.fails.length; if (!ok) bad++;
  console.log(`${ok ? '✔' : '✖'} ${ph.n}：${res.games} 局过关 ${res.wins}，消了 ${res.pairs} 对、点了 ${res.taps} 下、加一批 ${res.adds} 次，三星/两星/一星 ${res.stars[3]}/${res.stars[2]}/${res.stars[1]}，盘面最多 ${res.maxRows} 行，往下翻过 ${res.scrolled} 次（${((RealDate.now() - t0) / 1000).toFixed(0)} 秒）`);
  errors.slice(0, 3).forEach(e => console.log('   ' + e)); res.fails.slice(0, 5).forEach(e => console.log('   没过：' + e));
}
process.exit(bad ? 1 : 0);
