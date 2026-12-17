// 微信小游戏版自动体检：node scripts/wx-smoke.js [步数=6000]
// 不需要微信开发者工具。用假的 wx 接口在 Node 里直接运行 wxgame/game.js，
// 让「猴子」随机点按钮、随机拖动，跑遍主页/游戏中/暂停/结算/广告页等界面，
// 只要游戏代码抛错或出现异常数值就报失败。它检查的是「会不会崩」，画面好不好看仍要真机看。
// 本文件在各游戏仓库里内容相同（D:/prj/check-all.js 会检查）。
const path = require('path');
const ENTRY = path.join(__dirname, '..', 'wxgame', 'game.js');
const STEPS = +process.argv[2] || 6000;

function run(lang, phone, seed) {
  let s = seed; const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const errors = [], calls = {}, store = {}, touch = {}; let rafQ = [], clock = 1.7e12, hideFn = null;
  const count = k => { calls[k] = (calls[k] || 0) + 1; };
  // 假画布：所有绘图调用都吞掉，只保证不抛错
  const mkCtx = cv => { const st = { canvas: cv }; return new Proxy(st, {
    get: (t, p) => p in t ? t[p] : p === 'measureText' ? (x => ({ width: String(x).length * 8 })) :
      /^create.*Gradient$/.test(String(p)) ? (() => ({ addColorStop() { } })) : p === 'getImageData' ? (() => ({ data: [] })) : (() => { }),
    set: (t, p, v) => { t[p] = v; return true; } }); };
  const mkCanvas = () => { count('canvas'); const cv = { width: 300, height: 150 }; let c = null; cv.getContext = () => c || (c = mkCtx(cv)); return cv; };
  const base = {
    getWindowInfo: () => ({ windowWidth: phone.w, windowHeight: phone.h, pixelRatio: 3, safeArea: { top: phone.top, bottom: phone.h - phone.bottom } }),
    getSystemInfoSync: () => ({ windowWidth: phone.w, windowHeight: phone.h, pixelRatio: 3, language: lang, safeArea: { top: phone.top, bottom: phone.h - phone.bottom } }),
    getAppBaseInfo: () => ({ language: lang }),
    getMenuButtonBoundingClientRect: () => ({ bottom: phone.top + 36 }),
    createCanvas: mkCanvas,
    getStorageSync: k => store[k], setStorageSync: (k, v) => { if (typeof v !== 'string') errors.push('存档不是字符串'); store[k] = v; },
    onTouchStart: f => touch.start = f, onTouchMove: f => touch.move = f, onTouchEnd: f => touch.end = f, onTouchCancel: f => touch.cancel = f,
    onHide: f => hideFn = f,
    setClipboardData: o => { count('copy'); rnd() < 0.5 ? o.success && o.success() : o.fail && o.fail(); },
    createWebAudioContext: undefined, createRewardedVideoAd: undefined, onShareTimeline: () => { },
    // 好友排行榜：__smoke 让游戏强制打开榜单入口；共享画布也是假的
    __smoke: true, getOpenDataContext: () => ({ canvas: mkCanvas(), postMessage: () => count('rankMsg') }), authorize: o => (rnd() < 0.8 ? o.success && o.success() : o.fail && o.fail()),
  };
  global.wx = new Proxy(base, { get: (t, p) => p in t ? t[p] : (() => { count(String(p)); }) });
  global.GameGlobal = {}; global.requestAnimationFrame = f => { rafQ.push(f); };
  const realNow = Date.now, realErr = console.error; Date.now = () => clock;
  console.error = (...a) => errors.push(a.map(x => x && x.stack || String(x)).join(' ').slice(0, 600));
  try {
    delete require.cache[require.resolve(ENTRY)]; for (const k of Object.keys(require.cache)) if (k.includes(path.sep + 'wxgame' + path.sep)) delete require.cache[k];
    require(ENTRY);
    const game = GameGlobal.__JXGAME || GameGlobal.__KDGAME || GameGlobal.__THGAME || GameGlobal.__TMGAME || GameGlobal.__BKGAME || GameGlobal.__NMGAME || GameGlobal.__PGGAME || GameGlobal.__CTGAME || GameGlobal.__YPGAME || GameGlobal.__ODGAME || GameGlobal.__SDGAME || GameGlobal.__COGAME || GameGlobal.__BXGAME || GameGlobal.__SLGAME || GameGlobal.__HXGAME || GameGlobal.__DMGAME || GameGlobal.__LKGAME || GameGlobal.__ZPGAME || GameGlobal.__SUGAME || GameGlobal.__LBGAME || GameGlobal.__MJGAME || GameGlobal.__CYGAME || GameGlobal.__DDGAME || GameGlobal.__ZZGAME || GameGlobal.__GZGAME || GameGlobal.__AXGAME || GameGlobal.__HRGAME || GameGlobal.__PDGAME || GameGlobal.__HMGAME || GameGlobal.__WLGAME || GameGlobal.__TGGAME || GameGlobal.__NPGAME, G = game.dbg, seen = {}, clicked = {};
    const frames = n => { for (let i = 0; i < n; i++) { clock += 16; const q = rafQ; rafQ = []; q.forEach(f => f()); } };
    const ev = (k, x, y) => touch[k]({ changedTouches: [{ identifier: 1, clientX: x, clientY: y }] });
    frames(5);
    for (let i = 0; i < STEPS && !errors.length; i++) {
      frames(1 + Math.floor(rnd() * 25));
      const st = game.state(); seen[st] = (seen[st] || 0) + 1;
      const ui = G.ui(), r = rnd();
      if (r < 0.02 && hideFn) hideFn();                       // 切到后台
      else if (r < 0.04) { ev('start', rnd() * phone.w, rnd() * phone.h); frames(2); ev('cancel', 0, 0); } // 来电打断
      else if (ui.length && r < (st === 'play' ? 0.12 : 0.8)) { // 点一个按钮
        const b = ui[Math.floor(rnd() * ui.length)], p = G.toScreen(b.x + b.w / 2, b.y + b.h / 2);
        clicked[b.id] = 1; ev('start', p.x, p.y); frames(2); ev('end', p.x, p.y);
      } else if ((G.stickCenter || G.spots) && r < 0.9) {      // 糖葫芦分分乐：随机点一根签；果果叠叠消：随机点一张牌；水管接接乐：随机转一截水管；蛋糕叠叠高：点一下放蛋糕；毛线一笔画：点线头旁边走一格；果园掉掉乐：随机点一个果子；彩沙方块：点一下下面的方块（旋转）；萌萌连连看：随机点一张牌；纸牌接龙：随机点一张翻开的牌或牌堆；清心数独：随机点一格（数字键、工具是按钮，上面一条会点到）；瓢虫花园：随机点场地里一处（松手就朝那里发射）；麻将对对消：随机点一张牌或牌桌上一处；成语填填乐：随机点一个格子或下面一个字；点点消方块：随机点一个方块（点两下才消）或刷子的颜色；悠闲蜘蛛纸牌：随机点一张翻开的牌（会挪过去）或牌堆（发牌）；格子画谜：随机点一个格子（用现在的工具涂或打 ✕，错了扣一颗心）；安心扫雷：随机点一个格子（挖开、点数字挖开旁边或插旗，踩到雷扣一颗心）；猫咪华容道：随机点一块（只有一处能去就挪过去，能去几处就出虚线框）；熊猫推箱乐：随机点一个箱子（挨着就推）或熊猫旁边一格（走一步、推一下）；数字合合乐：点在数字块上什么也不做（要划），点到撤回按钮就撤回；彩珠五连：随机点一格（点珠子选中、点空格滚过去，路被挡住就晃一下）或撤回按钮；七巧拼拼乐：随机点一块（转 45°，平行四边形连点两下翻面），随机拖动会把块拖进影子、留在盘上或放回托盘；凑十消消乐：随机点一个数（先点的变黄，再点一个能凑的就消掉，凑不上就晃一下），随机拖动会把盘面往下翻
        const sp = G.spots ? G.spots() : null, c = sp ? sp[Math.floor(rnd() * sp.length)] : G.stickCenter(Math.floor(rnd() * G.GM.sticks.length));
        if (c) { const p = G.toScreen(c.x, c.y); ev('start', p.x, p.y); frames(1); ev('end', p.x, p.y); }
      } else {                                                 // 随机拖动（弹弓 / 移动厨师 / 数字合合乐的划一下）
        const x = rnd() * phone.w, y = phone.h * (0.3 + rnd() * 0.6); ev('start', x, y);
        const dx = (rnd() - 0.5) * 300, dy = rnd() * 220;
        for (let k = 1; k <= 4; k++) { ev('move', x + dx * k / 4, y + dy * k / 4); frames(1); }
        ev('end', x + dx, y + dy);
      }
      const sv = G.getSave(), bad = JSON.stringify(sv, (k, v) => typeof v === 'number' && !isFinite(v) ? '__BAD__' : v);
      if (bad.includes('__BAD__')) errors.push('存档里出现异常数字：' + bad.slice(0, 300));
    }
    // 第二阶段：老老实实打到结算页，再把结算页上的按钮（复活/翻倍/分享/再来一局…）都点一遍，重复 6 轮
    const tap = b => { const p = G.toScreen(b.x + b.w / 2, b.y + b.h / 2); clicked[b.id] = 1; ev('start', p.x, p.y); frames(2); ev('end', p.x, p.y); };
    for (let round = 0; round < 6 && !errors.length; round++) {
      if (game.state() === 'ad') G.closeAd(false);
      G.goMenu(); frames(3); if (G.startRun) G.startRun(); else G.startGame(round % 2 ? 'level' : 'classic', 1 + round);
      for (let k = 0; k < 4000 && G.GM.state !== 'end' && !G.noEnd && !errors.length; k++) {
        frames(20);
        if (game.state() === 'choice') { const ps = G.ui().filter(u => /^pick/.test(u.id)); tap(ps[Math.floor(rnd() * ps.length)]); }
        else if (G.botStep) G.botStep(); // 糖葫芦分分乐 / 果果叠叠消 / 七巧拼拼乐 / 凑十消消乐：机器人一步步走到过关
        else if (!G.startRun && game.state() === 'play') { const x = phone.w / 2, y = phone.h * 0.6; ev('start', x, y); ev('move', x + (rnd() - 0.5) * 30, y + 40); frames(1); ev('end', x + (rnd() - 0.5) * 30, y + 40); } // 鲸喜泡泡：轻轻弹，很快堆满
      }
      if (G.noEnd) { for (let k = 0; k < 300 && !errors.length; k++) { frames(20); G.botStep(); } continue; } // 夜市小老板：放置类没有结算页，让机器人经营一阵子
      if (G.GM.state !== 'end') { errors.push('第二阶段没能打到结算页，停在 ' + game.state()); break; }
      seen.end = (seen.end || 0) + 1;
      for (let k = 0; k < 40 && !errors.length; k++) { frames(1 + Math.floor(rnd() * 120)); const st = game.state(); seen[st] = (seen[st] || 0) + 1; const ui = G.ui(); if (ui.length) tap(ui[Math.floor(rnd() * ui.length)]); }
    }
    frames(30);
    // 贴图要缓存：如果每一帧都在新建画布（缓存失效），真机上会又卡又费内存
    if (calls.canvas > 3000) errors.push('新建了 ' + calls.canvas + ' 张离屏画布，贴图缓存可能失效了');
    // 开放数据域（好友排行榜）的代码在另一个环境里运行，这里用假接口单独跑一遍：加载中 / 有好友 / 没好友 / 拒绝授权 / 拉取失败
    const ODC = path.join(__dirname, '..', 'rank', 'openDataContext', 'index.js');
    if (require('fs').existsSync(ODC)) {
      let onMsg = null, mode = 0; const loads = [];
      base.getSharedCanvas = mkCanvas; base.onMessage = f => onMsg = f; base.createImage = () => { const im = {}; loads.push(im); return im; };
      base.getFriendCloudStorage = o => mode === 2 ? o.fail() : o.success({ data: mode === 1 ? [] : [{ nickname: '甲', avatarUrl: 'a', KVDataList: [{ key: 'score', value: '12' }] }, { nickname: '乙', avatarUrl: '', KVDataList: [{ key: 'score', value: '30' }] }, { KVDataList: [] }] });
      delete require.cache[require.resolve(ODC)]; require(ODC);
      if (!onMsg) errors.push('开放数据域没有监听消息');
      else { for (mode = 0; mode < 3; mode++) onMsg({ type: 'show', unit: ' 分' }); onMsg({ type: 'deny' }); onMsg(null); mode = 0; onMsg({ type: 'show' }); loads.forEach(im => im.onload && im.onload()); }
    }
    return { errors, seen, buttons: Object.keys(clicked).length, calls };
  } catch (e) { errors.push(e.stack || String(e)); return { errors, seen: {}, buttons: 0, calls }; }
  finally { Date.now = realNow; console.error = realErr; }
}

const PHONES = [{ n: 'iPhone 刘海屏', w: 390, h: 844, top: 47, bottom: 34 }, { n: '小屏安卓', w: 360, h: 640, top: 24, bottom: 0 }, { n: '平板', w: 768, h: 1024, top: 20, bottom: 0 }, { n: '电脑宽屏', w: 1366, h: 768, top: 0, bottom: 0 }];
let fail = 0, i = 0;
for (const lang of ['zh_CN', 'en']) for (const ph of PHONES) {
  const r = run(lang, ph, 1000 + 77 * i++);
  const ok = !r.errors.length; if (!ok) fail++;
  console.log((ok ? '✔' : '✖') + ` ${lang} ${ph.n}  界面覆盖：${Object.keys(r.seen).join('/')}  点过 ${r.buttons} 种按钮  分享${r.calls.shareAppMessage || 0} 复制${r.calls.copy || 0} 震动${(r.calls.vibrateShort || 0) + (r.calls.vibrateLong || 0)} 画布${r.calls.canvas || 0}`);
  r.errors.slice(0, 3).forEach(e => console.log('   ' + e));
}
console.log(fail ? `\n有 ${fail} 组没通过` : '\n全部通过');
process.exit(fail ? 1 : 0);
