// 生成图标、微信分享图和 CrazyGames 封面：node scripts/make-art.js（凑十消消乐）
// 用电脑上的 Chrome（后台不弹窗）在画布上画出来再存成 png，不需要任何美术素材（画数字格子用的是游戏里的 paintTile）。
//   web/icon-512.png、web/icon-192.png        图标
//   wxgame/images/share.png                   微信转发封面（5:4）
//   store/crazygames/cover-*.png              CrazyGames 封面（横 / 竖 / 方）
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const PORT = 9400 + Math.floor(Math.random() * 400);
const JOBS = [
  { out: 'web/icon-512.png', w: 512, h: 512, kind: 'icon' },
  { out: 'web/icon-192.png', w: 192, h: 192, kind: 'icon' },
  { out: 'wxgame/images/share.png', w: 500, h: 400, kind: 'share' },
  { out: 'store/crazygames/cover-1920x1080.png', w: 1920, h: 1080, kind: 'cover' },
  { out: 'store/crazygames/cover-800x1200.png', w: 800, h: 1200, kind: 'cover' },
  { out: 'store/crazygames/cover-800x800.png', w: 800, h: 800, kind: 'cover' },
];
function findChrome() {
  const c = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].filter(Boolean);
  for (const p of c) if (fs.existsSync(p)) return p;
  throw new Error('没找到 Chrome 或 Edge 浏览器');
}
const GAME_SRC = fs.readFileSync(path.join(ROOT, 'src/game.js'), 'utf8'); // 整个游戏代码，只用里面的 NP.core（画数字格子的函数），图标里的格子和游戏里一模一样
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ======== 以下函数在浏览器页面里运行 ======== */
function paint(o) {
  const C = NP.core, FONT = '"Microsoft YaHei","PingFang SC","Segoe UI",sans-serif';
  const c = document.createElement('canvas'); c.width = o.w; c.height = o.h; const g = c.getContext('2d');
  const W = o.w, H = o.h, U = Math.min(W, H);
  // 背景：蓝紫色（和游戏里一样）+ 几个淡淡飘着的数字
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#5d5fc4'); bg.addColorStop(1, '#25265e');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  let s = 4242; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  g.fillStyle = 'rgba(255,255,255,.07)'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (o.kind !== 'icon') for (let i = 0; i < 16; i++) { g.font = 'bold ' + Math.round(U * (0.06 + rnd() * 0.08)) + 'px ' + FONT; g.fillText(String(1 + Math.floor(rnd() * 9)), rnd() * W, rnd() * H); }
  // 一小块盘面：rows 是数字（0 是消掉的空格），sel 是亮着的格子（选中的一对）
  const board = (x, y, w, h, rows, sel) => {
    const cw = w / rows[0].length, ch = h / rows.length, m = Math.min(cw, ch);
    g.fillStyle = 'rgba(10,10,40,.38)'; C.rrp(g, x - m * 0.2, y - m * 0.2, w + m * 0.4, h + m * 0.4, m * 0.4); g.fill();
    rows.forEach((r, ri) => r.forEach((d, ci) => {
      if (!d) { g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.arc(x + ci * cw + cw / 2, y + ri * ch + ch / 2, m * 0.08, 0, 6.3); g.fill(); return; }
      C.paintTile(g, x + ci * cw + cw * 0.05, y + ri * ch + ch * 0.05, cw * 0.9, ch * 0.9, d, FONT, sel.some(p => p[0] === ri && p[1] === ci));
    }));
  };
  function title(text, x, y, size, maxW) {
    g.save(); g.font = '900 ' + size + 'px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = size * 0.22; g.strokeStyle = '#1c1c4a'; g.strokeText(text, x, y + size * 0.05, maxW);
    const tg = g.createLinearGradient(0, y - size / 2, 0, y + size / 2); tg.addColorStop(0, '#fffef0'); tg.addColorStop(0.6, '#ffe2a0'); tg.addColorStop(1, '#ffb45c');
    g.fillStyle = tg; g.fillText(text, x, y, maxW); g.restore();
  }
  const R1 = [[3, 7, 5, 0, 8, 2], [0, 6, 4, 2, 1, 9], [9, 0, 5, 5, 8, 3], [1, 4, 0, 6, 7, 2]], S1 = [[0, 0], [0, 1]];
  if (o.kind === 'icon') {
    // 图标：一对亮着的 3 和 7，下面一对 5 和 5
    board(W * 0.16, H * 0.16, W * 0.68, H * 0.68, [[3, 7], [5, 5]], [[0, 0], [0, 1]]);
  } else if (o.kind === 'share') {
    title('凑十消消乐', W / 2, H * 0.13, U * 0.14, W * 0.9); board(W * 0.12, H * 0.3, W * 0.76, H * 0.6, R1, S1);
  } else {
    const wide = W > H * 1.3, tall = H > W * 1.3;
    if (wide) { title('Ten', W * 0.25, H * 0.34, H * 0.17, W * 0.42); title('Pair', W * 0.25, H * 0.54, H * 0.17, W * 0.42); title('凑十消消乐', W * 0.25, H * 0.74, H * 0.08, W * 0.42);
      board(W * 0.5, H * 0.18, W * 0.44, H * 0.64, R1, S1); }
    else if (tall) { title('Ten Pair', W / 2, H * 0.11, W * 0.15, W * 0.92); title('凑十消消乐', W / 2, H * 0.21, W * 0.08, W * 0.92);
      board(W * 0.1, H * 0.32, W * 0.8, W * 0.8 * 4 / 6, R1, S1); title('3 + 7 = 10', W / 2, H * 0.86, W * 0.09, W * 0.9); }
    else { title('Ten Pair', W / 2, H * 0.12, W * 0.13, W * 0.92); board(W * 0.12, H * 0.3, W * 0.76, W * 0.76 * 4 / 6, R1, S1); title('3 + 7 = 10', W / 2, H * 0.9, W * 0.07, W * 0.9); }
  }
  return c.toDataURL('image/png').split(',')[1];
}

(async () => {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'make-art-'));
  const chrome = spawn(findChrome(), ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  try {
    let list;
    for (let i = 0; i < 100; i++) { try { list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (list.some(t => t.type === 'page')) break; } catch (e) { } await sleep(100); }
    const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('连接浏览器失败')); });
    let id = 0; const wait = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } };
    const send = (method, params) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    for (const job of JOBS) {
      const r = await send('Runtime.evaluate', { expression: `(()=>{${GAME_SRC};return (${paint.toString()})(${JSON.stringify(job)})})()`, returnByValue: true });
      if (!r.result || !r.result.result || !r.result.result.value) throw new Error('画图失败：' + JSON.stringify(r).slice(0, 300));
      const file = path.join(ROOT, job.out); fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(r.result.result.value, 'base64'));
      console.log(job.out + '  ' + job.w + '×' + job.h + '  ' + (fs.statSync(file).size / 1024).toFixed(0) + 'KB');
    }
    ws.close();
  } finally {
    chrome.kill(); await sleep(400);
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { }
  }
})().catch(e => { console.error(e.message || e); process.exit(1); });
