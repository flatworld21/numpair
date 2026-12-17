/* 凑十消消乐 · 微信小游戏入口（平台适配层）
 * 游戏主体在 js/np.js，由根目录 build.js 从 src/game.js 生成，请勿直接修改 np.js。
 * 改玩法：改 src/game.js → 运行 node build.js → 在开发者工具里点「编译」。
 */
const NP = require('./js/np.js');

/* ===== 上线前需要你改的配置 ===== */
// 1) 开通「流量主」后，在小游戏后台创建激励视频广告位，把 ID 填在这里（形如 'adunit-xxxxxxxxxxxx'）。
//    留空时没有广告：正式版里复活、翻倍、提示这些奖励直接发，按钮上写 🎁 而不是「看广告」（不能让玩家点了「看广告」却没有广告）。
const AD_UNIT_ID = '';
// 2) 内测开关：true 时主页有「复制内测数据」按钮、模拟广告写着“内测期间免费”。
//    正式提交审核前改成 false。
const BETA = false;
// 3) 好友排行榜开关。打开前要做三件事：① 用真机预览把榜单调通；② 在小游戏后台的「用户隐私保护指引」里声明“微信朋友关系”；
//    ③ 改成 true 后重新运行 node build.js（它会把 rank/openDataContext 拷进来，并在 game.json 里登记）。
const RANK = false;
/* ================================ */

const SHARE_IMG = 'images/share.png';
const SHARE_TITLE = '凑十消消乐：一样的、凑成 10 的两个数就消掉，你能过几关？';

const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
const canvas = wx.createCanvas(); // 第一次创建的是上屏画布

// 顶部避开刘海和右上角「胶囊」按钮，底部避开 iPhone 横条
let menuBtn = null;
try { menuBtn = wx.getMenuButtonBoundingClientRect(); } catch (e) {}
const sa = info.safeArea || { top: 0, bottom: info.windowHeight };
const safeTop = Math.max(sa.top || 0, menuBtn && menuBtn.bottom ? menuBtn.bottom + 6 : 0);
const safeBottom = Math.max(0, info.windowHeight - (sa.bottom || info.windowHeight));

/* ----- 激励视频广告 ----- */
let rewarded = null, rewardedCb = null;
function finishAd(ok) { const cb = rewardedCb; rewardedCb = null; if (cb) cb(ok); }
function initRewarded() {
  if (!AD_UNIT_ID || !wx.createRewardedVideoAd || rewarded) return;
  rewarded = wx.createRewardedVideoAd({ adUnitId: AD_UNIT_ID }); // 创建即开始预加载
  rewarded.onClose(res => finishAd(!res || res.isEnded));      // 看完才发奖励
  rewarded.onError(() => finishAd(null));                       // 没广告可播 -> 退回模拟页
}
function showRewarded(kind, cb) {
  initRewarded();
  if (!rewarded) { cb(null); return; }
  rewardedCb = cb;
  rewarded.show().catch(() => rewarded.load().then(() => rewarded.show()).catch(() => finishAd(null)));
}
initRewarded();

/* ----- 好友排行榜：这边只上传自己的成绩、通知「开放数据域」画榜单，再把它的画布交给游戏去贴 ----- */
const RANK_ON = RANK || !!wx.__smoke; // 自动体检时强制打开，保证这条路也被跑到
let odc = null;
function rankCtx() {
  if (!odc && RANK_ON && wx.getOpenDataContext) { try { odc = wx.getOpenDataContext(); odc.canvas.width = 680; odc.canvas.height = 880; } catch (e) { odc = null; } }
  return odc;
}
const rank = !RANK_ON ? null : {
  submit: n => { try { wx.setUserCloudStorage({ KVDataList: [{ key: 'score', value: String(Math.floor(n) || 0) }], fail: () => {} }); } catch (e) {} },
  show: unit => {
    const c = rankCtx(); if (!c) return;
    const go = () => c.postMessage({ type: 'show', unit });
    try { wx.authorize({ scope: 'scope.WxFriendInteraction', success: go, fail: () => c.postMessage({ type: 'deny' }) }); } catch (e) { go(); }
  },
  canvas: () => { const c = rankCtx(); return c ? c.canvas : null; }
};

/* ----- 分享图：画一张带本局成绩的卡片（500×400），画不出来就用固定的 images/share.png ----- */
let cardCv = null;
function shareCard(s) {
  try {
    if (!s.paint) return SHARE_IMG;
    if (!cardCv) { cardCv = wx.createCanvas(); cardCv.width = 500; cardCv.height = 400; }
    if (!cardCv.toTempFilePathSync) return SHARE_IMG;
    const g = cardCv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 500, 400);
    s.paint(g, 500, 400);
    return cardCv.toTempFilePathSync({ x: 0, y: 0, width: 500, height: 400, destWidth: 500, destHeight: 400, fileType: 'png' }) || SHARE_IMG;
  } catch (e) { return SHARE_IMG; }
}

/* ----- 剪贴板：后台隐私指引未声明「剪切板」时会失败，改为弹窗显示内容 ----- */
function copy(text, ok) {
  wx.setClipboardData({
    data: text,
    success: () => ok && ok(),
    fail: () => wx.showModal({ title: '请截图发给开发者', content: text.slice(0, 600), showCancel: false })
  });
}

/* ----- 音效：基础库 2.19+ 才有 WebAudio，没有就静音运行 ----- */
function audio() {
  if (!wx.createWebAudioContext) return null;
  const a = wx.createWebAudioContext();
  return a && a.createOscillator ? a : null;
}

const game = NP.boot({
  name: 'wx',
  beta: BETA,
  freeRewards: !BETA && !AD_UNIT_ID, // 正式版但还没有广告位：奖励直接发
  lang: (() => { try { return (wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync()).language || 'zh_CN'; } catch (e) { return 'zh_CN'; } })(),
  canvas,
  font: 'sans-serif',
  createCanvas: () => wx.createCanvas(),
  size: () => ({ w: info.windowWidth, h: info.windowHeight, dpr: Math.min(info.pixelRatio || 2, 2), st: safeTop, sb: safeBottom }),
  onResize: null,
  load: k => { try { return wx.getStorageSync(k) || null; } catch (e) { return null; } },
  save: (k, v) => { try { wx.setStorageSync(k, v); } catch (e) {} },
  audio,
  vibrate: ms => {
    if (ms >= 60) wx.vibrateLong({});
    else wx.vibrateShort({ type: ms > 25 ? 'medium' : 'light' });
  },
  // 结算页「分享战绩」：转发给好友，标题带上本局成绩
  share: s => wx.shareAppMessage({ title: s.title, imageUrl: shareCard(s), query: s.query || '' }),
  // 从好友的分享卡片打开：卡片里的 query（好友挑战）
  query: () => { try { return (wx.getLaunchOptionsSync && wx.getLaunchOptionsSync().query) || {}; } catch (e) { return {}; } },
  onQuery: fn => { if (wx.onShow) wx.onShow(r => fn((r && r.query) || {})); },
  copy,
  rewardedAd: AD_UNIT_ID ? showRewarded : null,
  rank,
  onHide: fn => wx.onHide(fn),
  raf: f => requestAnimationFrame(f),
  now: () => Date.now(),
  onTouch: h => {
    const each = (e, fn) => { const ts = e.changedTouches || []; for (let i = 0; i < ts.length; i++) fn(ts[i]); };
    wx.onTouchStart(e => each(e, t => h.start(t.identifier, t.clientX, t.clientY)));
    wx.onTouchMove(e => each(e, t => h.move(t.identifier, t.clientX, t.clientY)));
    wx.onTouchEnd(e => each(e, t => h.end(t.identifier, t.clientX, t.clientY)));
    wx.onTouchCancel(e => each(e, t => h.cancel(t.identifier)));
  }
});
GameGlobal.__NPGAME = game; // 方便在开发者工具控制台调试

// 右上角「…」菜单：转发给好友 / 分享到朋友圈
wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] });
wx.onShareAppMessage(() => ({ title: SHARE_TITLE, imageUrl: SHARE_IMG }));
if (wx.onShareTimeline) wx.onShareTimeline(() => ({ title: '凑十消消乐：数字大、不计时，凑成 10 就消掉，慢慢玩！', imageUrl: SHARE_IMG }));
wx.setKeepScreenOn({ keepScreenOn: true });
