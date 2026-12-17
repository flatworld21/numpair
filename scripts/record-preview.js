// 自动录制 CrazyGames 预览视频：node scripts/record-preview.js
// 用电脑上的 Chrome（后台不弹窗）打开 dist/crazygames/index.html，机器人自动玩，录成两个无声视频：
//   store/crazygames/preview-landscape-1920x1080.mp4（横 16:9）
//   store/crazygames/preview-portrait-1080x1620.mp4（竖 2:3）
// 第一帧是封面图，然后淡入真实游戏画面。横版录的是电脑宽屏画面（两侧信息栏）；竖版上下用模糊的游戏画面填充（平台不允许黑边）。
// 可选参数：node scripts/record-preview.js [秒数=18] [随机种子=7]
// 本文件在各游戏仓库里内容相同（D:/prj/check-all.js 会检查），按页面里的游戏自动选机器人。
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const SECS = Math.max(5, Math.min(20, +process.argv[2] || 18));
const SEED = +process.argv[3] || 7;
const PORT = 9300 + Math.floor(Math.random() * 500);
const OUT = path.join(ROOT, 'store', 'crazygames');
const JOBS = [
  { name: 'preview-landscape-1920x1080', w: 1920, h: 1080, vw: 960, vh: 540, cover: 'cover-1920x1080.png' }, // 横版：直接录电脑宽屏的真实画面（两侧有信息栏）
  { name: 'preview-portrait-1080x1620', w: 1080, h: 1620, vw: 540, vh: 960, cover: 'cover-800x1200.png' },
];

function findChrome() {
  const c = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean);
  for (const p of c) if (fs.existsSync(p)) return p;
  throw new Error('没找到 Chrome 或 Edge 浏览器');
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 极简 Chrome 调试协议客户端（Node 自带 WebSocket，无需安装依赖）
async function connect(port) {
  let list;
  for (let i = 0; i < 100; i++) {
    try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (list.some(t => t.type === 'page')) break; } catch (e) { }
    await sleep(100);
  }
  const page = list && list.find(t => t.type === 'page');
  if (!page) throw new Error('浏览器没有启动成功');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('连接浏览器失败')); });
  let id = 0; const wait = new Map(); const evs = [];
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && wait.has(d.id)) { const [res, rej] = wait.get(d.id); wait.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); }
    else if (d.method) evs.forEach(f => f(d));
  };
  const send = (method, params) => new Promise((res, rej) => { wait.set(++id, [res, rej]); ws.send(JSON.stringify({ id, method, params: params || {} })); });
  const once = method => new Promise(res => { const f = d => { if (d.method === method) { evs.splice(evs.indexOf(f), 1); res(d.params); } }; evs.push(f); });
  return { send, once, on: f => evs.push(f), close: () => ws.close() };
}

/* ======== 以下函数在游戏页面里运行 ======== */
async function inPage(o) {
  const G = window.__JXGAME.dbg, GM = G.GM, cv = document.getElementById('cv');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ptr = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  const scr = (x, y) => G.toScreen(x, y);
  const clickUI = async id => { const b = G.ui().find(u => u.id === id); if (!b) return false; const p = scr(b.x + b.w / 2, b.y + b.h / 2); ptr('pointerdown', p.x, p.y); await sleep(90); ptr('pointerup', p.x, p.y); return true; };
  let stop = false, bot, warm;
  const info = {};

  if (window.JX) {
    /* —— 鲸喜泡泡：每一发都用游戏自带的弹道预测挑一个能合成的角度 —— */
    const best = () => {
      const w = GM.world, t = GM.cur; let bs = -1e9, bd = null;
      for (let a = -66; a <= 66; a += 4) for (const len of [75, 105, 135, 170]) {
        const r = a * Math.PI / 180, dx = Math.sin(r) * len, dy = -Math.cos(r) * len, aim = G.calcAim(dx, dy); if (!aim) continue;
        const pv = w.preview(t, aim.vx, aim.vy, 500); let s = Math.random() * 6;
        if (pv.hit) s += pv.hit.tier === t ? 100 + t * 8 : pv.hit.tier < 0 ? -30 : 10 - Math.abs(pv.hit.tier - t) * 3;
        else s += pv.y <= w.top + w.radius(t) + 1 ? 22 : -50;
        let near = 1e9; for (const b of w.balls) if (b.tier === t) near = Math.min(near, Math.hypot(b.x - pv.x, b.y - pv.y));
        if (near < 1e9) s -= near * 0.06;
        s -= (pv.y - w.top) * 0.03;
        if (s > bs) { bs = s; bd = { dx, dy }; }
      }
      return bd;
    };
    const ready = () => GM.state === 'play' && GM.cool <= 0 && !GM.world.over;
    warm = () => {
      G.getSave().tut = true; G.startGame('classic');
      for (let i = 0; i < o.warmShots; i++) {
        const d = best(), aim = G.calcAim(d.dx, d.dy);
        GM.world.fire(GM.cur, aim.vx, aim.vy); GM.cur = GM.next; GM.next = G.genAmmo();
        for (let k = 0; k < 40; k++) { GM.world.step(G.DT); } G.handleEvents(true);
      }
      for (let k = 0; k < 200; k++) GM.world.step(G.DT); G.handleEvents(true);
      for (let k = 0; k < 90; k++) G.tick(1 / 60); // 让残留的特效播完
    };
    bot = async () => {
      let shots = 0;
      while (!stop) {
        if (!ready()) { await sleep(30); continue; }
        const d = best(), w = GM.world, sx = w.lx, sy = w.ly - 60;
        const s0 = scr(sx, sy); ptr('pointerdown', s0.x, s0.y);
        for (let i = 1; i <= 7 && !stop; i++) { // 像手指一样拉开弹弓
          const k = 1 - Math.pow(1 - i / 7, 2), p = scr(sx - d.dx * k, sy - d.dy * k); ptr('pointermove', p.x, p.y); await sleep(26);
        }
        await sleep(110);
        const e = scr(sx - d.dx, sy - d.dy); ptr('pointerup', e.x, e.y); shots++;
        await sleep(140);
      }
      info.shots = shots; info.score = GM.world.score; info.maxTier = GM.world.maxTier;
    };
  } else if (window.NM) {
    /* —— 夜市小老板：有钱就升级 / 雇店员，没钱就点小摊 —— */
    warm = () => { G.warm(); G.startGame(); for (let k = 0; k < 60; k++) G.tick(1 / 60); };
    bot = async () => {
      let moves = 0;
      while (!stop) {
        const c = G.botPoint(); if (!c) { await sleep(120); continue; }
        const p = scr(c.x, c.y); ptr('pointerdown', p.x, p.y); await sleep(60); ptr('pointerup', p.x, p.y); moves++; await sleep(260);
      }
      info.moves = moves; info.cash = Math.round(G.getSave().cash);
    };
  } else if (window.BK) {
    /* —— 果冻方块：挑一个好位置，把方块从下面拖上去 —— */
    warm = () => { G.getSave().tut = true; G.startGame('classic'); for (let k = 0; k < o.bkWarm; k++) { const b = G.botPlan(); if (!b) break; G.tryPlace(b.i, b.r, b.c); } for (let k = 0; k < 60; k++) G.tick(1 / 60); };
    bot = async () => {
      let moves = 0;
      while (!stop) {
        if (GM.state === 'end') { await sleep(1100); if (stop) break; await clickUI('eAgain'); await sleep(700); continue; }
        const b = G.botPlan(); if (!b) { await sleep(60); continue; }
        const a = scr(b.from.x, b.from.y); ptr('pointerdown', a.x, a.y); await sleep(70);
        for (let i = 1; i <= 9 && !stop; i++) { const k = i / 9, e = k * k * (3 - 2 * k), p = scr(b.from.x + (b.to.x - b.from.x) * e, b.from.y + (b.to.y - b.from.y) * e); ptr('pointermove', p.x, p.y); await sleep(24); }
        await sleep(110); const z = scr(b.to.x, b.to.y); ptr('pointerup', z.x, z.y); moves++; await sleep(330);
      }
      info.moves = moves; info.score = GM.score;
    };
  } else if (window.HM) {
    /* —— 数字合合乐：机器人往后算两步挑方向，手指在盘面上划过去；没得走了点「再来一局」，合出 2048 点「继续挑战」 —— */
    warm = () => { G.getSave().tut = true; G.startGame('classic'); for (let k = 0; k < o.hmWarm; k++) { G.botStep('smart'); G.skipAnim(); } for (let k = 0; k < 60; k++) G.tick(1 / 60); };
    bot = async () => {
      let moves = 0;
      while (!stop) {
        if (GM.state === 'end') { await sleep(1100); if (stop) break; await clickUI(GM.end && GM.end.win ? 'eKeep' : 'eAgain'); await sleep(700); continue; }
        const d = G.botSwipe(); if (!d) { await sleep(60); continue; }
        const a = scr(d.from.x, d.from.y); ptr('pointerdown', a.x, a.y); await sleep(50);
        for (let i = 1; i <= 6 && !stop; i++) { const k = i / 6, p = scr(d.from.x + (d.to.x - d.from.x) * k, d.from.y + (d.to.y - d.from.y) * k); ptr('pointermove', p.x, p.y); await sleep(18); }
        const z = scr(d.to.x, d.to.y); ptr('pointerup', z.x, z.y); moves++; await sleep(300);
      }
      info.moves = moves; info.score = GM.score; info.maxTile = Math.pow(2, Math.max(...GM.b));
    };
  } else if (window.WL) {
    /* —— 彩珠五连：细心玩的机器人挑一步，先点那颗珠子（跳起来、能去的空格亮着），再点要去的空格，珠子沿着路滚过去；盘面满了点「再来一局」 —— */
    warm = () => { G.getSave().tut = true; G.startGame('classic'); for (let k = 0; k < o.wlWarm; k++) { G.botStep('smart'); G.skipAnim(); } for (let k = 0; k < 60; k++) G.tick(1 / 60); };
    bot = async () => {
      let moves = 0;
      const tapAt = async q => { const p = scr(q.x, q.y); ptr('pointerdown', p.x, p.y); await sleep(60); ptr('pointerup', p.x, p.y); };
      while (!stop) {
        if (GM.state === 'end') { await sleep(1100); if (stop) break; await clickUI('eAgain'); await sleep(700); continue; }
        const m = G.botTaps(); if (!m) { await sleep(60); continue; }
        await tapAt(m.from); await sleep(450); if (stop) break;
        await tapAt(m.to); moves++; await sleep(300); while (!stop && GM.anim) await sleep(40); await sleep(250);
      }
      info.moves = moves; info.score = GM.score;
    };
  } else if (window.TG) {
    /* —— 七巧拼拼乐：照一种拼法挑一块，先在托盘里一下下点，把它转到对的方向（平行四边形要翻面就先点「翻面」），再按住拖进影子里；拼好了点「下一关」 —— */
    warm = () => { const s = G.getSave(); s.tut = true; s.lvl = o.tgLevel - 1; G.startGame('level', o.tgLevel); for (let k = 0; k < 60; k++) G.tick(1 / 60); };
    bot = async () => {
      let moves = 0, wins = 0;
      const tapAt = async q => { const p = scr(q.x, q.y); ptr('pointerdown', p.x, p.y); await sleep(60); ptr('pointerup', p.x, p.y); };
      while (!stop) {
        if (GM.state === 'end') { await sleep(1100); if (stop) break; await clickUI('eNext'); wins++; await sleep(900); continue; }
        const m = G.botPlan(); if (!m) { await sleep(60); continue; }
        if (m.flip) { await clickUI('tFlip'); await sleep(420); continue; }
        if (m.taps) { await tapAt(m.from); await sleep(420); continue; } // 一次点一下（转 45°），隔开一点，平行四边形连点两下会翻面
        const a = scr(m.from.x, m.from.y); ptr('pointerdown', a.x, a.y); await sleep(90);
        for (let i = 1; i <= 14 && !stop; i++) { const k = i / 14, e = k * k * (3 - 2 * k), p = scr(m.from.x + (m.to.x - m.from.x) * e, m.from.y + (m.to.y - m.from.y) * e); ptr('pointermove', p.x, p.y); await sleep(24); }
        await sleep(120); const z = scr(m.to.x, m.to.y); ptr('pointerup', z.x, z.y); moves++; await sleep(500);
      }
      info.moves = moves; info.wins = wins; info.level = GM.lvl;
    };
  } else if (window.NP) {
    /* —— 凑十消消乐：细心的机器人挑一对，先点一个（变黄），再点和它凑的那个；没得消了点「加一批」；消光了点「下一关」 —— */
    warm = () => { const s = G.getSave(); s.tut = true; s.lvl = o.npLevel - 1; G.startGame('level', o.npLevel); for (let k = 0; k < 60; k++) G.tick(1 / 60); };
    bot = async () => {
      let moves = 0, wins = 0;
      const tapAt = async q => { const p = scr(q.x, q.y); ptr('pointerdown', p.x, p.y); await sleep(60); ptr('pointerup', p.x, p.y); };
      while (!stop) {
        if (GM.state === 'end') { await sleep(1100); if (stop) break; await clickUI(GM.end && GM.end.fail ? 'eRetry' : 'eNext'); wins++; await sleep(900); continue; }
        const m = G.botPlan(); if (!m) { await sleep(60); continue; }
        if (m.add) { await clickUI('tAdd'); await sleep(900); continue; }
        if (m.selFirst) { await tapAt(m.a); await sleep(380); if (stop) break; }
        await tapAt(m.b); moves++; await sleep(520);
      }
      info.moves = moves; info.wins = wins; info.level = GM.lvl;
    };
  } else if (window.SD) {
    /* —— 彩沙方块：聪明机器人挑落点，先点几下旋转，再把方块从下面拖上去 —— */
    warm = () => { G.getSave().tut = true; G.getSave().rotTip = true; G.startGame('classic'); for (let k = 0; k < o.sdWarm; k++) { const b = G.botPlan(true); if (!b) break; for (let j = 0; j < b.rot; j++) G.rotate(b.i); G.tryDrop(b.i, b.x0); for (let j = 0; j < 150; j++) G.tick(1 / 100); } for (let k = 0; k < 60; k++) G.tick(1 / 60); };
    bot = async () => {
      let moves = 0;
      while (!stop) {
        if (GM.state === 'end') { await sleep(1100); if (stop) break; await clickUI('eAgain'); await sleep(700); continue; }
        const b = G.botPlan(true); if (!b) { await sleep(60); continue; }
        const a = scr(b.from.x, b.from.y);
        for (let r = 0; r < b.rot && !stop; r++) { ptr('pointerdown', a.x, a.y); await sleep(50); ptr('pointerup', a.x, a.y); await sleep(160); }
        ptr('pointerdown', a.x, a.y); await sleep(70);
        for (let i = 1; i <= 9 && !stop; i++) { const k = i / 9, e = k * k * (3 - 2 * k), p = scr(b.from.x + (b.to.x - b.from.x) * e, b.from.y + (b.to.y - b.from.y) * e); ptr('pointermove', p.x, p.y); await sleep(24); }
        await sleep(110); const z = scr(b.to.x, b.to.y); ptr('pointerup', z.x, z.y); moves++; await sleep(450);
      }
      info.moves = moves; info.score = GM.score;
    };
  } else if (window.CT) {
    /* —— 蛋糕叠叠高：等蛋糕滑到差不多对准时点一下，偶尔故意偏一点让人看到切蛋糕；倒了就再来一局 —— */
    warm = () => { G.getSave().tut = true; G.startGame('classic'); for (let k = 0; k < o.ctWarm; k++) { GM.cur.x = GM.tower[GM.tower.length - 1].x; G.tap(); } for (let k = 0; k < 90; k++) G.tick(1 / 60); };
    bot = async () => {
      let drops = 0, tol = 3;
      while (!stop) {
        if (GM.state === 'end') { await sleep(1100); if (stop) break; await clickUI('eAgain'); await sleep(700); continue; }
        const off = G.botOff(); if (off === null || Math.abs(off) > tol) { await sleep(8); continue; }
        const p = scr(210, 400); ptr('pointerdown', p.x, p.y); await sleep(50); ptr('pointerup', p.x, p.y); drops++;
        tol = Math.random() < 0.25 ? 10 + Math.random() * 25 : 3; await sleep(260);
      }
      info.drops = drops; info.height = GM.tower.length - 1;
    };
  } else if (window.SL || window.HX || window.DM || window.ZP || window.LB || window.ZZ || window.HR) {
    /* —— 方块溜溜乐：照机器人的计划按住方块拖过去（出门的再往门外多拖一格）；六角叠叠消：把机器人挑的那叠从托盘拖到格子上；点心消消乐：把机器人挑的点心滑到旁边那格；纸牌接龙：照求解器找到的路把牌一张张（一串串）拖过去，要翻牌就在牌堆上点一下；瓢虫花园：手指从发射器上面往机器人挑好的方向拖，松手发射（要对调就在「下一个」上点一下）；悠闲蜘蛛纸牌：照求解器找到的路把牌（同花色的一串）拖到大 1 的牌下面，要发牌就在牌堆上点一下；猫咪华容道：照求解器的最好一步按住那一块拖过去，要拐弯就沿着拐角拖（d.path）。过关后点「下一关」 —— */
    warm = () => { const s = G.getSave(); s.tut = true; s.lvl = o.tmLevel - 1; G.startGame('level', o.tmLevel); for (let k = 0; k < 60; k++) G.tick(1 / 60); };
    bot = async () => {
      let moves = 0, wins = 0;
      while (!stop) {
        if (GM.state === 'end') { await sleep(1100); if (stop) break; await clickUI(GM.end && GM.end.fail ? 'eRetry' : 'eNext'); wins++; await sleep(900); continue; }
        const d = G.botDrag(); if (!d) { await sleep(60); continue; }
        const pts = (d.path || [d.from, d.to]).map(q => scr(q.x, q.y)), a = pts[0], b = pts[pts.length - 1]; ptr('pointerdown', a.x, a.y); await sleep(90);
        for (let s = 1; s < pts.length && !stop; s++) { const u = pts[s - 1], v = pts[s], n = Math.max(6, Math.round(14 / (pts.length - 1))); for (let j = 1; j <= n && !stop; j++) { ptr('pointermove', u.x + (v.x - u.x) * j / n, u.y + (v.y - u.y) * j / n); await sleep(22); } }
        ptr('pointerup', b.x, b.y); moves++; await sleep(380);
      }
      info.moves = moves; info.wins = wins; info.level = GM.lvl;
    };
  } else if (window.TM || window.PG || window.YP || window.OD || window.CO || window.BX || window.LK || window.SU || window.MJ || window.CY || window.DD || window.GZ || window.AX || window.PD) {
    /* —— 果果叠叠消：照出题顺序一张张点，过关后点「下一关」；水管接接乐：一截截转对；毛线一笔画：照答案一格格走；果园掉掉乐：摘机器人挑的果子；小车挪挪乐：点机器人挑的车；螺丝拧拧乐：拧机器人挑的螺丝；萌萌连连看：照机器人挑的一对一张张点；清心数独：照人的解法先点该填的格子、再点数字键；麻将对对消：照求解器挑的一对一张张点，没得配了点「免费洗牌」；成语填填乐：先点空格、再点下面对的那个字；点点消方块：点细心机器人挑的那一组，点一下亮、再点一下消，没得消了点「结束这一关」，没到目标点「再来一次这一关」；格子画谜：照提示的推法一格格点，要打 ✕ 时先点「记号」、要涂时先点「涂」；安心扫雷：照提示的推法一格格点，先点「从这里开始」，要插旗时先点「插旗」、要挖开时先点「挖开」；熊猫推箱乐：照求解器的最好一推，先点箱子后面那一格让熊猫走过去，再点箱子把它推一格，同样的流程 —— */
    warm = () => { const s = G.getSave(); s.tut = true; s.lvl = o.tmLevel - 1; G.startGame('level', o.tmLevel); for (let k = 0; k < 60; k++) G.tick(1 / 60); };
    bot = async () => {
      let moves = 0, wins = 0;
      while (!stop) {
        if (GM.state === 'end') { await sleep(1100); if (stop) break; await clickUI(GM.end && GM.end.fail ? 'eRetry' : 'eNext'); wins++; await sleep(900); continue; }
        const c = G.botPoint(); if (!c) { await sleep(60); continue; }
        const p = scr(c.x, c.y); ptr('pointerdown', p.x, p.y); await sleep(60); ptr('pointerup', p.x, p.y); moves++; await sleep(300);
      }
      info.moves = moves; info.wins = wins; info.level = GM.lvl;
    };
  } else if (window.TH) {
    /* —— 糖葫芦分分乐：按求解器一步步点，过关后点「下一关」 —— */
    const tapAt = async (x, y) => { const p = scr(x, y); ptr('pointerdown', p.x, p.y); await sleep(60); ptr('pointerup', p.x, p.y); };
    warm = () => { const s = G.getSave(); s.tut = true; s.lvl = o.thLevel - 1; G.startGame('level', o.thLevel); for (let k = 0; k < 90; k++) G.tick(1 / 60); };
    bot = async () => {
      let moves = 0, wins = 0;
      while (!stop) {
        if (GM.state === 'end') { await sleep(1100); if (stop) break; await clickUI('eNext'); wins++; await sleep(900); continue; }
        const m = G.botMove(); if (!m) { await sleep(60); continue; }
        const a = G.stickCenter(m[0]), b = G.stickCenter(m[1]);
        await tapAt(a.x, a.y); await sleep(230); if (stop) break;
        await tapAt(b.x, b.y); moves++; await sleep(380);
      }
      info.moves = moves; info.wins = wins; info.level = GM.lvl;
    };
  } else {
    /* —— 饭桌保卫战：跟着最危险的怪走，升级时停一下再点卡片 —— */
    const C = window.KD.core;
    const PRI = { multi: 9, atk: 8, chili: 8, knife: 7, zap: 7, pan: 6, spd: 6, pierce: 5, garlic: 5, crit: 4, ice: 3, heal: 2 };
    const pick = b => {
      const c = b.choice, evo = c.find(id => id.indexOf('evo_') === 0); if (evo) return evo;
      if (b.hp < b.maxHp * 0.45 && c.includes('heal')) return 'heal';
      const sc = id => { const v = C.EVO.find(v => v.from === id); if (v && b.sk[id]) return 20; if (C.EVO.some(v => v.need === id && b.sk[v.from])) return 15; return PRI[id] || 0; };
      return c.slice().sort((x, y) => sc(y) - sc(x))[0];
    };
    warm = () => {
      const s = G.getSave(); s.tut = true; s.meta.atk = o.meta; s.meta.hp = o.meta; if (o.chapter) s.ch = o.chapter;
      G.startRun(); const b = GM.b;
      for (let i = 0; i < 60 * 600 && b.wave < o.warmWave && !b.over && !b.win; i++) {
        if (b.choice) { b.choose(pick(b)); continue; }
        const t = b.target(); b.tx = t ? t.x : 210; b.step(1 / 60); b.ev.length = 0;
      }
      for (let k = 0; k < 20; k++) G.tick(1 / 60);
    };
    bot = async () => {
      let down = false, x0 = 0, px0 = 0, cur = 0, picks = 0; const b = GM.b, L = G.layout();
      while (!stop) {
        if (GM.state !== 'play') { await sleep(30); continue; }
        if (b.choice) {
          if (down) { ptr('pointerup', 0, 0); down = false; }
          await sleep(850); if (stop) break;
          const id = pick(b), i = b.choice.indexOf(id); await clickUI('pick' + i); picks++; await sleep(120); continue;
        }
        if (!down) { x0 = b.tx; px0 = b.tx; cur = b.tx; const p = scr(x0, L.H - 110); ptr('pointerdown', p.x, p.y); down = true; }
        const t = b.target(), want = t ? t.x : 210; cur += (want - cur) * 0.2;
        const p = scr(x0 + (cur - px0) / 1.4, L.H - 110); ptr('pointermove', p.x, p.y);
        await sleep(16);
      }
      info.wave = b.wave; info.lv = b.lv; info.picks = picks; info.hp = Math.round(b.hp) + '/' + b.maxHp;
    };
  }

  /* —— 合成画面：模糊背景 + 居中的游戏画面，开头盖一张封面 —— */
  const out = document.createElement('canvas'); out.width = o.w; out.height = o.h; const c = out.getContext('2d');
  const sm = document.createElement('canvas'); sm.width = Math.round(o.w / 30); sm.height = Math.round(o.h / 30); const sc = sm.getContext('2d');
  const cover = new Image(); cover.src = o.cover; await cover.decode();
  let t0 = 0, frames = 0, run = true;
  const comp = () => {
    if (!run) return; requestAnimationFrame(comp);
    const gw = cv.width, gh = cv.height, t = (performance.now() - t0) / 1000;
    const k = Math.max(o.w / gw, o.h / gh) * 1.25, bw = gw * k / 30, bh = gh * k / 30;
    sc.drawImage(cv, (sm.width - bw) / 2, (sm.height - bh) / 2, bw, bh);
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.globalAlpha = 1; c.drawImage(sm, 0, 0, o.w, o.h);
    c.fillStyle = 'rgba(0,0,0,.38)'; c.fillRect(0, 0, o.w, o.h);
    const f = Math.min(o.w / gw, o.h / gh), fw = Math.round(gw * f), fh = Math.round(gh * f), fx = Math.round((o.w - fw) / 2), fy = Math.round((o.h - fh) / 2);
    if (fw < o.w - 4) { c.save(); c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 40; c.fillStyle = '#000'; c.fillRect(fx, fy, fw, fh); c.restore(); }
    c.drawImage(cv, fx, fy, fw, fh);
    const a = t0 ? Math.max(0, Math.min(1, (o.coverSecs + o.fadeSecs - t) / o.fadeSecs)) : 1;
    if (a > 0) { c.globalAlpha = a; c.drawImage(cover, 0, 0, o.w, o.h); c.globalAlpha = 1; }
    if (t0) frames++;
  };
  warm(); comp(); await sleep(300);
  const mime = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(out.captureStream(30), { mimeType: mime, videoBitsPerSecond: o.bitrate });
  const chunks = []; rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise(r => rec.onstop = r);
  rec.start(); t0 = performance.now();
  await sleep(Math.max(0, o.coverSecs * 1000 - 250));
  const playing = bot();
  await sleep(o.secs * 1000 - (performance.now() - t0));
  rec.stop(); await done; stop = true; run = false; await playing;
  const blob = new Blob(chunks, { type: mime });
  const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.slice(fr.result.indexOf(',') + 1)); fr.readAsDataURL(blob); });
  return JSON.stringify({ mime, fps: +(frames / o.secs).toFixed(1), state: GM.state, info, b64 });
}

(async () => {
  // 录 CrazyGames 版（按钮文字和玩家在平台上看到的一致）；没有的话退回普通网页版
  let html = path.join(ROOT, 'dist', 'crazygames', 'index.html');
  if (!fs.existsSync(html)) html = path.join(ROOT, 'dist', 'web', 'index.html');
  if (!fs.existsSync(html)) throw new Error('请先运行 node build.js');
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-rec-'));
  const chrome = spawn(findChrome(), ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof, '--window-size=540,960',
    '--no-first-run', '--mute-audio', '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
  try {
    const cdp = await connect(PORT);
    cdp.on(d => { if (d.method === 'Runtime.exceptionThrown') console.log('页面报错：', d.params.exceptionDetails.exception && d.params.exceptionDetails.exception.description); });
    await cdp.send('Page.enable'); await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 540, height: 960, deviceScaleFactor: 2, mobile: false });
    // 固定随机数，这样每次录出来的内容差不多
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(function(){var a=${SEED}*7919+13;Math.random=function(){a|=0;a=a+0x6D2B79F5|0;var t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}})();` });
    for (const job of JOBS) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: job.vw, height: job.vh, deviceScaleFactor: 2, mobile: false });
      const loaded = cdp.once('Page.loadEventFired');
      await cdp.send('Page.navigate', { url: 'file:///' + html.replace(/\\/g, '/') + '?lang=en&v=' + job.name });
      await loaded;
      for (let i = 0; i < 80; i++) { const r = await cdp.send('Runtime.evaluate', { expression: '!!window.__JXGAME', returnByValue: true }); if (r.result && r.result.value) break; await sleep(100); }
      await sleep(400);
      const opts = { w: job.w, h: job.h, secs: SECS, coverSecs: 0.5, fadeSecs: 0.35, bitrate: 5e6,
        cover: 'data:image/png;base64,' + fs.readFileSync(path.join(OUT, job.cover)).toString('base64'),
        warmShots: 16, warmWave: 8, meta: 6, chapter: 1, thLevel: 9, tmLevel: 4, bkWarm: 14, ctWarm: 6, sdWarm: 16, hmWarm: 160, wlWarm: 30, tgLevel: 18, npLevel: 18 };
      const r = await cdp.send('Runtime.evaluate', { expression: `(${inPage.toString()})(${JSON.stringify(opts)})`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('录制失败：' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
      const res = JSON.parse(r.result.value), ext = /mp4/.test(res.mime) ? '.mp4' : '.webm';
      const file = path.join(OUT, job.name + ext); fs.writeFileSync(file, Buffer.from(res.b64, 'base64'));
      console.log(`${path.relative(ROOT, file)}  ${(fs.statSync(file).size / 1048576).toFixed(1)}MB  ${res.fps} 帧/秒  结束时状态=${res.state}  ${JSON.stringify(res.info)}`);
      if (res.state !== 'play' && !(res.info.wins >= 0)) console.log('  ⚠ 录制中途游戏结束了，换个种子重录：node scripts/record-preview.js ' + SECS + ' ' + (SEED + 1));
      if (res.fps < 24) console.log('  ⚠ 帧率偏低，关掉其他程序后重录会更流畅');
    }
    cdp.close();
  } finally {
    chrome.kill(); await sleep(500);
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { }
  }
})().catch(e => { console.error(e.message || e); process.exit(1); });
