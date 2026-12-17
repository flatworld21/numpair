/* 好友排行榜（微信「开放数据域」）。
 * 这段代码在一个隔离的环境里运行：它拿得到好友的成绩，但只能画到共享画布上，不能把数据传回游戏，也不能联网。
 * 游戏那边（wxgame/game.js）负责上传自己的成绩、发消息让这里画榜单，再把共享画布贴到游戏画面里。
 * 这个文件平时放在 rank/ 目录，wxgame/game.js 里 RANK 改成 true 后，build.js 才会把它拷进 wxgame/openDataContext/。
 */
const cv = wx.getSharedCanvas(), g = cv.getContext('2d');
const W = 680, H = 880, ROW = 106, FONT = 'sans-serif', imgs = {};
let list = null, unit = '', note = '';
function text(s, x, y, size, col, align, maxW) { g.font = 'bold ' + size + 'px ' + FONT; g.fillStyle = col; g.textAlign = align || 'left'; g.textBaseline = 'middle'; if (maxW) g.fillText(s, x, y, maxW); else g.fillText(s, x, y); }
function rr(x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.arc(x + w - r, y + r, r, -Math.PI / 2, 0); g.lineTo(x + w, y + h - r); g.arc(x + w - r, y + h - r, r, 0, Math.PI / 2); g.lineTo(x + r, y + h); g.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI); g.lineTo(x, y + r); g.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5); g.closePath(); }
// 头像是网络图片，加载完再重画一次
function avatar(url) {
  if (!url) return null; const c = imgs[url]; if (c) return c.ok ? c.im : null;
  const im = wx.createImage(); imgs[url] = { im, ok: false }; im.onload = () => { imgs[url].ok = true; draw(); }; im.src = url; return null;
}
function draw() {
  g.clearRect(0, 0, W, H);
  if (!list) { text(note || '加载中…', W / 2, H / 2, 30, '#fff', 'center', W - 40); return; }
  if (!list.length) { text('还没有好友的成绩', W / 2, H / 2 - 30, 34, '#fff', 'center'); text('转发给好友，一起来比一比', W / 2, H / 2 + 30, 26, 'rgba(255,255,255,.8)', 'center'); return; }
  list.slice(0, 8).forEach((u, i) => {
    const y = i * ROW + 6, cy = y + (ROW - 12) / 2;
    rr(0, y, W, ROW - 12, 22); g.fillStyle = 'rgba(255,255,255,' + (i % 2 ? 0.07 : 0.12) + ')'; g.fill();
    text(String(i + 1), 52, cy, i < 3 ? 40 : 32, ['#ffd84a', '#dfe6ee', '#e8a86b'][i] || '#fff', 'center');
    g.save(); g.beginPath(); g.arc(138, cy, 36, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,.25)'; g.fill(); g.clip();
    const im = avatar(u.url); if (im) { try { g.drawImage(im, 102, cy - 36, 72, 72); } catch (e) { } } g.restore();
    text(u.name || '微信好友', 196, cy, 30, '#fff', 'left', 280);
    text(u.n + unit, W - 28, cy, 32, '#ffe36e', 'right');
  });
}
wx.onMessage(m => {
  if (!m) return;
  if (m.type === 'deny') { list = null; note = '需要允许使用「微信朋友信息」才能看好友排行'; draw(); return; }
  if (m.type !== 'show') return;
  unit = m.unit || ''; list = null; note = '加载中…'; draw();
  wx.getFriendCloudStorage({
    keyList: ['score'],
    success: res => {
      list = (res.data || []).map(d => ({ name: d.nickname || '', url: d.avatarUrl || '', n: parseInt(((d.KVDataList || []).filter(k => k.key === 'score')[0] || {}).value, 10) || 0 }))
        .filter(u => u.n > 0).sort((a, b) => b.n - a.n);
      draw();
    },
    fail: () => { list = null; note = '排行榜暂时打不开，请稍后再试'; draw(); }
  });
});
