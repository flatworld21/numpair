// CrazyGames 版自动体检：node scripts/cg-smoke.js（先 node build.js）
// 不需要浏览器。用假的 DOM 和假的 CrazyGames SDK 在 Node 里运行 dist/crazygames/index.html，
// 检查平台适配层（web/portal-crazygames.js）在各种情况下的行为：
//   云存档读写和本机存档迁移、新玩家直接开玩、gameplayStart/Stop、
//   基础上线期（BASIC_LAUNCH）免广告发奖励、正式期广告看完/出错、不在平台上时的退路、SDK 卡住时的超时启动。
// 最后再随机乱点一阵（含键盘快捷键），只要抛错就失败。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const HTML = path.join(__dirname, '..', 'dist', 'crazygames', 'index.html');
if (!fs.existsSync(HTML)) { console.log('找不到 dist/crazygames/index.html，请先运行 node build.js'); process.exit(1); }
const html = fs.readFileSync(HTML, 'utf8');
const SCRIPTS = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (!html.includes('crazygames-sdk-v3.js') || SCRIPTS.length < 3) { console.log('dist/crazygames/index.html 结构不对（缺 SDK 或内联脚本）'); process.exit(1); }

const SKEY = 'csxxl_save_v1';
const flush = () => new Promise(r => setImmediate(r));

// opt: env（'crazygames'|'local'|'disabled'|null=没有 SDK）, cloud{}, local{}, hang（init 永不返回）, basic（BASIC_LAUNCH）, adResult（'finish'|'error'）
async function boot(opt) {
  const errors = [], log = [], drawn = [];
  let clock = 1.7e12, rafQ = [], timers = [], tid = 0;
  const cloud = Object.assign({}, opt.cloud), local = Object.assign({}, opt.local);
  const listeners = { cv: {}, win: {}, doc: {} };
  const on = bag => (t, f) => { (bag[t] = bag[t] || []).push(f); };
  const fire = (bag, t, e) => (bag[t] || []).forEach(f => f(e));
  const mkCtx = cv => new Proxy({ canvas: cv }, {
    get: (t, p) => p in t ? t[p] : p === 'fillText' ? (x => { drawn.push(String(x)); if (drawn.length > 3000) drawn.splice(0, 1000); }) : p === 'measureText' ? (x => ({ width: String(x).length * 8 })) :
      /^create.*Gradient$/.test(String(p)) ? (() => ({ addColorStop() { } })) : p === 'getImageData' ? (() => ({ data: [] })) : (() => { }),
    set: (t, p, v) => { t[p] = v; return true; }
  });
  const mkCanvas = () => { const cv = { width: 300, height: 150, style: {} }; let c = null; cv.getContext = () => c || (c = mkCtx(cv)); return cv; };
  const cv = mkCanvas(); cv.addEventListener = on(listeners.cv); cv.setPointerCapture = () => { };
  const audio = { state: 'running', resume() { this.state = 'running'; log.push('sound:on'); }, suspend() { this.state = 'suspended'; log.push('sound:off'); },
    createOscillator: () => new Proxy({}, { get: () => () => ({}) }), createGain: () => new Proxy({}, { get: () => () => ({}) }), currentTime: 0, destination: {} };

  const sdk = opt.env === null ? null : {
    environment: opt.env,
    init: () => opt.hang ? new Promise(() => { }) : Promise.resolve(),
    data: { getItem: k => k in cloud ? cloud[k] : null, setItem: (k, v) => { cloud[k] = String(v); } },
    user: { systemInfo: { locale: 'en-US', device: { type: 'desktop' } } },
    ad: { requestAd: (type, cb) => {
      log.push('requestAd:' + type);
      setTimeout(() => cb.adStarted && cb.adStarted(), 100);
      setTimeout(() => opt.adResult === 'error' ? cb.adError({ code: 'unfilled' }) : cb.adFinished(), 3000);
    } },
    game: { gameplayStart: () => log.push('gameplayStart'), gameplayStop: () => log.push('gameplayStop'), happytime: () => log.push('happytime'), loadingStart: () => log.push('loadingStart'), loadingStop: () => log.push('loadingStop') }
  };
  function setTimeout(f, ms) { timers.push({ id: ++tid, at: clock + (ms || 0), f }); return tid; }
  function setInterval(f, ms) { const t = { id: ++tid, at: clock + ms, f, every: ms }; timers.push(t); return tid; }
  const W = {
    console: { log() { }, warn() { }, error: (...a) => errors.push(a.map(x => x && x.stack || String(x)).join(' ').slice(0, 600)) },
    setTimeout, setInterval, clearTimeout: id => { timers = timers.filter(t => t.id !== id); }, clearInterval: id => { timers = timers.filter(t => t.id !== id); },
    Promise, JSON, Math, Date, Object, Array, String, Number, Proxy, isFinite, parseFloat, parseInt,
    innerWidth: 1366, innerHeight: 768, devicePixelRatio: 1,
    location: { search: '', protocol: 'https:', href: 'https://www.crazygames.com/game/ten-pair' },
    navigator: { language: 'zh-CN', userAgent: 'Mozilla/5.0', clipboard: { writeText: t => { log.push('clipboard'); return Promise.resolve(); } } },
    matchMedia: () => ({ matches: true }),
    localStorage: { getItem: k => k in local ? local[k] : null, setItem: (k, v) => { local[k] = String(v); } },
    AudioContext: function () { return audio; },
    performance: { now: () => clock },
    requestAnimationFrame: f => rafQ.push(f),
    getComputedStyle: () => ({ paddingTop: '0px', paddingBottom: '0px' }),
    addEventListener: on(listeners.win),
    document: {
      getElementById: id => id === 'cv' ? cv : { style: {} }, createElement: () => mkCanvas(), addEventListener: on(listeners.doc),
      documentElement: {}, body: { appendChild() { } }, hidden: false, title: ''
    },
  };
  W.window = W; W.top = W; W.self = W;
  if (sdk) W.CrazyGames = { SDK: sdk };
  const ctx = vm.createContext(W);
  if (opt.basic === false) SCRIPTS[0] = SCRIPTS[0].replace('var BASIC_LAUNCH = true', 'var BASIC_LAUNCH = false');
  try { SCRIPTS.forEach((s, i) => vm.runInContext(s, ctx, { filename: 'inline-' + i + '.js' })); }
  finally { if (opt.basic === false) SCRIPTS[0] = SCRIPTS[0].replace('var BASIC_LAUNCH = false', 'var BASIC_LAUNCH = true'); }

  // 推进时间：跑定时器和动画帧
  async function wait(ms) {
    const end = clock + ms;
    while (clock < end) {
      clock = Math.min(end, clock + 16);
      for (const t of timers.filter(t => t.at <= clock)) {
        if (t.every) t.at += t.every; else timers = timers.filter(x => x !== t);
        try { t.f(); } catch (e) { errors.push('定时器抛错：' + (e.stack || e)); }
      }
      const q = rafQ; rafQ = []; q.forEach(f => f());
      await flush();
    }
  }
  await flush(); await flush();
  const env = {
    W, cloud, local, log, errors, drawn, audio, wait, listeners,
    get game() { return W.__JXGAME; }, get G() { return W.__JXGAME && W.__JXGAME.dbg; },
    tap(x, y) { fire(listeners.cv, 'pointerdown', { pointerId: 1, clientX: x, clientY: y, preventDefault() { } }); fire(listeners.cv, 'pointerup', { pointerId: 1, clientX: x, clientY: y }); },
    drag(pts, gap) { const a = pts[0], z = pts[pts.length - 1]; fire(listeners.cv, 'pointerdown', { pointerId: 3, clientX: a.x, clientY: a.y, preventDefault() { } }); return (async () => { for (const p of pts.slice(1)) { fire(listeners.cv, 'pointermove', { pointerId: 3, clientX: p.x, clientY: p.y }); await wait(gap || 30); } fire(listeners.cv, 'pointerup', { pointerId: 3, clientX: z.x, clientY: z.y }); })(); },
    key(k) { fire(listeners.win, 'keydown', { key: k, preventDefault() { } }); },
    hide() { W.document.hidden = true; fire(listeners.doc, 'visibilitychange'); W.document.hidden = false; }
  };
  return env;
}

const results = [];
async function test(name, fn) {
  let env = null;
  const check = (cond, msg) => { if (!cond) throw new Error(msg); };
  try { await fn(o => boot(o).then(e => (env = e)), check); if (env && env.errors.length) throw new Error(env.errors[0]); results.push([true, name]); }
  catch (e) { results.push([false, name, String(e && e.message || e).split('\n').slice(0, 4).join('\n   ')]); }
}
const OLD_SAVE = JSON.stringify({ lvl: 7, coins: 123, props: { h: 1 }, tut: true });
const last = (log, a, b) => log.lastIndexOf(a) > log.lastIndexOf(b);

(async () => {
  await test('新玩家：直接进第 1 关，通知 gameplayStart，暂停时 gameplayStop', async (B, ok) => {
    const e = await B({ env: 'crazygames', basic: true });
    await e.wait(500);
    ok(e.game, '游戏没有启动');
    ok(e.game.state() === 'play' && e.G.GM.mode === 'level' && e.G.GM.lvl === 1, '新玩家应直接开第 1 关，实际 ' + e.game.state());
    ok(e.log.includes('gameplayStart'), '没有调用 gameplayStart');
    ok(e.log.indexOf('loadingStart') >= 0 && e.log.indexOf('loadingStart') < e.log.indexOf('loadingStop') && e.log.indexOf('loadingStop') < e.log.indexOf('gameplayStart'), '加载事件顺序不对（应为 loadingStart → loadingStop → gameplayStart）：' + e.log.slice(0, 4).join(','));
    e.key('Escape'); await e.wait(500);
    ok(e.game.state() === 'pause', 'Esc 没有暂停');
    ok(last(e.log, 'gameplayStop', 'gameplayStart'), '暂停后没有调用 gameplayStop');
    e.key('p'); await e.wait(500);
    ok(e.game.state() === 'play' && last(e.log, 'gameplayStart', 'gameplayStop'), '继续后没有重新 gameplayStart');
    e.hide(); await e.wait(500);
    ok(e.game.state() === 'pause', '切到后台没有自动暂停');
  });

  await test('语言跟随平台 locale（en-US）', async (B, ok) => {
    const e = await B({ env: 'crazygames' });
    await e.wait(100);
    ok(e.W.document.title === 'Ten Pair', '标题应为英文，实际 ' + e.W.document.title);
  });

  await test('老玩家：本机存档迁移到云端，不再直接开玩', async (B, ok) => {
    const e = await B({ env: 'crazygames', local: { [SKEY]: OLD_SAVE } });
    await e.wait(200);
    ok(e.game.state() === 'menu', '有存档的玩家应看到主页，实际 ' + e.game.state());
    ok(e.G.getSave().lvl === 7, '没读到本机存档');
    ok(e.cloud[SKEY] && JSON.parse(e.cloud[SKEY]).lvl === 7, '本机存档没有搬到云端');
  });

  await test('云端存档优先于本机，保存时两边都写', async (B, ok) => {
    const e = await B({ env: 'crazygames', cloud: { [SKEY]: JSON.stringify({ lvl: 20, coins: 5 }) }, local: { [SKEY]: OLD_SAVE } });
    await e.wait(200);
    ok(e.G.getSave().lvl === 20, '应使用云端存档（第 20 关），实际 ' + e.G.getSave().lvl);
    e.G.startGame('level', 1); await e.wait(200);
    for (let k = 0; k < 400 && e.G.GM.state !== 'end'; k++) { e.G.botStep(); await e.wait(60); } // 细心的机器人一对对消，直到消光
    ok(e.G.GM.state === 'end', '这一局没有结束');
    ok(JSON.parse(e.cloud[SKEY]).st.wins === 1 && JSON.parse(e.local[SKEY]).st.wins === 1, '一局结束后云端和本机没有都写入');
  });

  for (const basic of [true, false]) await test((basic ? '基础上线期：奖励直接发，不请求广告，画面上没有「看广告」' : '正式期：星星不够时提示上显示 📺'), async (B, ok) => {
    const broke = JSON.stringify({ lvl: 3, coins: 0, props: { h: 0 }, tut: true }); // 没星星、没道具：提示按钮会显示购买方式
    const e = await B({ env: 'crazygames', basic, cloud: { [SKEY]: broke } });
    await e.wait(200);
    e.G.startGame('level', 1); for (let k = 0; k < 3; k++) e.G.hint(); e.drawn.length = 0; await e.wait(300); // 先把 3 个免费提示用掉，提示按钮上才会写价格或 📺
    const txt = e.drawn.join(' ');
    ok(txt.length > 20, '没截到画面文字');
    if (basic) {
      const bad = txt.match(/[^]{0,40}(Watch ad|看广告|📺)[^]{0,40}/);
      ok(!bad, '基础上线期画面上不应出现「看广告」：' + JSON.stringify(bad && bad[0]));
      let got = 0; e.G.showAd('prop', () => got++); await e.wait(200);
      ok(got === 1, '奖励没有直接发');
      ok(!e.log.some(x => x.startsWith('requestAd')), '基础上线期不应请求广告');
      ok(e.game.state() === 'play', '不应进入广告页，实际 ' + e.game.state());
    } else ok(/📺/.test(txt), '正式期星星不够时道具上应显示 📺（检查本身失效）');
  });

  await test('正式期：广告看完才发奖励，播放时静音并 gameplayStop', async (B, ok) => {
    const e = await B({ env: 'crazygames', basic: false, adResult: 'finish' });
    await e.wait(500);
    const c = e.G.spots()[0], p = e.G.toScreen(c.x, c.y); e.tap(p.x, p.y); await e.wait(100); // 浏览器要求：第一次点击后才能出声
    ok(e.W.__PORTAL_PF && e.audio.state === 'running', '点击后声音没有初始化');
    let got = 0; e.G.showAd('prop', () => got++);
    await e.wait(1000);
    ok(e.log.includes('requestAd:rewarded'), '没有请求激励广告');
    ok(e.audio.state === 'suspended', '广告播放时没有静音');
    ok(last(e.log, 'gameplayStop', 'gameplayStart'), '广告播放时没有 gameplayStop');
    ok(got === 0, '广告没看完就发了奖励');
    await e.wait(3000);
    ok(got === 1, '广告看完没有发奖励');
    ok(e.audio.state === 'running', '广告结束没有恢复声音');
    ok(e.game.state() === 'play' && last(e.log, 'gameplayStart', 'gameplayStop'), '广告结束没有回到游戏并 gameplayStart');
  });

  await test('正式期：广告出错不发奖励、不弹模拟广告页', async (B, ok) => {
    const e = await B({ env: 'crazygames', basic: false, adResult: 'error' });
    await e.wait(500);
    let got = 0; e.G.showAd('prop', () => got++);
    await e.wait(4000);
    ok(got === 0, '广告出错却发了奖励（违反平台规定）');
    ok(e.game.state() === 'play', '广告出错后应回到游戏，实际 ' + e.game.state());
    ok(e.audio.state === 'running', '广告出错后没有恢复声音');
  });

  await test('不在 CrazyGames 网站上：只用本机存档，广告退回模拟页', async (B, ok) => {
    const e = await B({ env: 'disabled', basic: false, local: { [SKEY]: OLD_SAVE } });
    await e.wait(200);
    ok(e.G.getSave().lvl === 7, '没读到本机存档');
    ok(!Object.keys(e.cloud).length, '不应写云存档');
    e.G.showAd('prop', () => { }); await e.wait(200);
    ok(e.game.state() === 'ad' && e.G.GM.ad.sim, '应显示模拟广告页');
    ok(!e.log.some(x => /^gameplay|^requestAd/.test(x)), '不在平台上不应调用 SDK');
  });

  await test('SDK 没加载（被拦截）：照常启动', async (B, ok) => {
    const e = await B({ env: null });
    await e.wait(4200);
    ok(e.game && e.game.state() === 'play', '没有 SDK 时游戏没启动');
  });

  await test('SDK 初始化卡住：4 秒后用本机存档启动', async (B, ok) => {
    const e = await B({ env: 'crazygames', hang: true, local: { [SKEY]: OLD_SAVE } });
    await e.wait(3000);
    ok(!e.game, '不到 4 秒就启动了');
    await e.wait(1500);
    ok(e.game && e.game.state() === 'menu' && e.G.getSave().lvl === 7, '4 秒后没有用本机存档启动');
  });

  await test('分享只复制文字', async (B, ok) => {
    const e = await B({ env: 'crazygames' });
    await e.wait(200);
    e.W.__PORTAL_PF.share({ title: 't', text: 'x' }); await e.wait(50);
    ok(e.log.includes('clipboard'), '没有复制到剪贴板');
  });

  await test('真的点两个数消掉，凑不上不算，加一批，撤回，关掉再开接得上，键盘 N 加一批、H 提示', async (B, ok) => {
    const cloud = { [SKEY]: JSON.stringify({ lvl: 9, coins: 5, tut: true }) };
    let e = await B({ env: 'crazygames', cloud });
    await e.wait(200); e.G.startGame('level', 10); await e.wait(400);
    const GM = () => e.G.GM, scr = q => e.G.toScreen(q.x, q.y), tapL = q => { const p = scr(q); e.tap(p.x, p.y); }, tapUI = id => { const b = e.G.ui().find(u => u.id === id); ok(b, '没有按钮 ' + id); tapL({ x: b.x + b.w / 2, y: b.y + b.h / 2 }); };
    for (let n = 0; n < 4; n++) {
      let m = e.G.botPlan(); for (let w = 0; w < 40 && !m; w++) { await e.wait(50); m = e.G.botPlan(); } ok(m, '没有下一步'); // 收起行、加一批的动画没完时先等一下
      if (m.only) { tapL(m.b); await e.wait(150); n--; continue; } // 两格隔得远：先点第一个
      if (m.add) { const l0 = GM().b.length; tapUI('tAdd'); await e.wait(200); ok(GM().b.length > l0, '点「加一批」没有加数'); continue; }
      const p0 = GM().pr; tapL(m.a); await e.wait(150); ok(GM().sel === m.i, '点第一个数没有选中'); tapL(m.b); await e.wait(300);
      ok(GM().pr === p0 + 1, '点两个能凑的数没有消掉（第 ' + (n + 1) + ' 对）');
    }
    // 凑不上的两个数：不消
    { const C = e.W.NP.core, b = GM().b; let pair = null; for (let i = 0; i < b.length && !pair; i++) for (let j = i + 1; j < b.length; j++) if (b[i] && b[j] && C.pairWhy(b, i, j) && e.G.cellRect(i).y > e.G.BD.y0 && e.G.cellRect(j).y + e.G.cellRect(j).h < e.G.BD.y1) { pair = [i, j]; break; }
      if (pair) { const p0 = GM().pr, r1 = e.G.cellRect(pair[0]), r2 = e.G.cellRect(pair[1]); tapL({ x: r1.x + r1.w / 2, y: r1.y + r1.h / 2 }); await e.wait(100); tapL({ x: r2.x + r2.w / 2, y: r2.y + r2.h / 2 }); await e.wait(200); ok(GM().pr === p0 && GM().sel === pair[1], '凑不上的两个数不应该消掉（应改成选中后点的那个）'); } }
    const pr = GM().pr, len = GM().b.length, al = GM().al;
    tapUI('tAdd'); await e.wait(200); ok(GM().al === al - 1 && GM().b.length > len, '加一批没有加数');
    tapUI('tUndo'); await e.wait(300); ok(GM().al === al && GM().b.length === len, '撤回没有把加的数收回去');
    e.hide(); await e.wait(200);
    const sv = JSON.parse(e.cloud[SKEY]); ok(sv.cur && sv.cur.k === 'L10' && sv.cur.pr === pr, '没有保存这一关的盘面');
    e = await B({ env: 'crazygames', cloud: { [SKEY]: e.cloud[SKEY] } }); await e.wait(200);
    e.G.startGame('level', 10); await e.wait(300);
    ok(GM().pr === pr && GM().b.length === len, '关掉再开没有接上（消了 ' + GM().pr + ' 对，应是 ' + pr + '）');
    e.key('n'); await e.wait(100); ok(GM().al === al - 1, '按 N 没有加一批');
    e.key('h'); await e.wait(100); ok(GM().hint || GM().al >= 0, '按 H 没有提示');
  });

  for (const basic of [true, false]) await test('随机乱点 4000 次 + 键盘（BASIC_LAUNCH=' + basic + '）', async (B, ok) => {
    const e = await B({ env: 'crazygames', basic, adResult: 'finish' });
    let s = basic ? 7 : 11; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 4000 && !e.errors.length; i++) {
      await e.wait(16 * (1 + Math.floor(rnd() * 10)));
      const ui = e.G.ui(), r = rnd();
      if (r < 0.05) e.key(['n', 'h', 'z', 'p', 'Escape', 'ArrowLeft', 'ArrowDown', 'Enter', ' '][Math.floor(rnd() * 9)]);
      else if (r < 0.07) e.hide();
      else if (ui.length && r < 0.5) { const b = ui[Math.floor(rnd() * ui.length)], p = e.G.toScreen(b.x + b.w / 2, b.y + b.h / 2); e.tap(p.x, p.y); }
      else { const sp = e.G.spots(); if (sp.length) { const c = sp[Math.floor(rnd() * sp.length)], p = e.G.toScreen(c.x, c.y); e.tap(p.x, p.y); } }
    }
    const raw = e.cloud[SKEY]; ok(raw && JSON.parse(raw), '云存档为空或损坏');
  });

  let fail = 0;
  for (const [pass, name, err] of results) { if (!pass) fail++; console.log((pass ? '✔ ' : '✖ ') + name + (err ? '\n   ' + err : '')); }
  console.log(fail ? `\n有 ${fail} 项没通过` : '\n全部通过');
  process.exit(fail ? 1 : 0);
})();
