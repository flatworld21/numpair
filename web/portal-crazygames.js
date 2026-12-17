/* CrazyGames 平台适配（构建时插入 dist/crazygames/index.html，网页/微信/安卓版不用）
 * 官方文档：https://docs.crazygames.com/sdk/intro/
 * - 激励广告：SDK.ad.requestAd('rewarded')，只有 adFinished 才发奖励；adError 一律不发（平台规定）
 * - 广告播放时暂停声音；进入/离开游戏中调用 gameplayStart / gameplayStop
 * - 加载：SDK 准备好时 loadingStart，游戏启动完成时 loadingStop（平台用来统计加载耗时）
 * - 存档：走平台的 data 模块，玩家登录 CrazyGames 账号后换电脑也不丢进度；同时在本机留一份备份
 *   （投稿时要勾选「Progress Save」，否则平台不启用这个功能，游戏会自动只用本机存档）
 * - 语言、是不是电脑：优先用平台给的信息
 * - 不在 CrazyGames 网站上（environment = disabled）时退回本机存档和游戏自带的模拟广告页
 * 本文件在 各游戏仓库里内容相同。
 */
(function () {
  // 基础上线期（Basic Launch，新游戏上架后的头 7–21 天）：平台关闭广告，且不允许出现「点了没反应的看广告按钮」。
  // true = 奖励直接发、按钮不写「看广告」；CrazyGames 通知可以进入 Full Launch（开通广告分成）后改成 false 再 node build.js 重新上传。
  var BASIC_LAUNCH = true;
  var sdk = null, actx = null, adOn = false;
  var started = false, pending = null, cloud = false, loaded = false;
  function S() { return window.CrazyGames && window.CrazyGames.SDK; }
  function call(fn) { try { if (sdk) fn(sdk); } catch (e) {} }
  function sound(on) { try { if (actx) { if (on) actx.resume(); else actx.suspend(); } } catch (e) {} }
  // iOS：切到后台、来电话之后声音会被系统停掉（AudioContext 变成 interrupted），只有在手指抬起 / 点击时 resume 才有效，
  // 只听页面切回来不够（CrazyGames 技术要求）。放广告时不恢复，等广告结束再开
  function wake() { try { if (actx && !adOn && actx.state !== 'running') actx.resume(); } catch (e) {} }
  document.addEventListener('touchend', wake, true); document.addEventListener('click', wake, true);
  function info() { try { return (sdk && sdk.user && sdk.user.systemInfo) || null; } catch (e) { return null; } }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  // 等平台 SDK 准备好（它会把云存档读出来）再启动游戏；最多等 4 秒，等不到就用本机存档先开始
  function go() {
    if (started) return; started = true;
    cloud = !!(sdk && sdk.data && sdk.data.getItem); // 启动那一刻定下来，中途不换存档来源
    if (pending) pending();
  }
  window.__PORTAL_READY = function (start) { if (started) start(); else pending = start; };
  try {
    if (S()) S().init().then(function () {
      var env = S().environment;
      if (env === 'crazygames' || env === 'local') { sdk = S(); if (!loaded) call(function (s) { s.game.loadingStart(); }); }
      go();
    }).catch(go);
    else go();
  } catch (e) { go(); }
  setTimeout(go, location.protocol === 'file:' ? 0 : 4000); // 双击本地文件打开时不用等平台

  window.__PORTAL_PF = {
    name: 'cg',
    beta: false,
    freeRewards: BASIC_LAUNCH,
    directPlay: true, // 新玩家第一次打开直接开玩（平台要求），之后再来才看到主页
    get lang() {
      var i = info();
      return (location.search.match(/[?&]lang=(\w+)/) || [])[1] || (i && i.locale) || navigator.language || 'en';
    },
    get desktop() {
      var i = info();
      if (i && i.device && i.device.type) return i.device.type === 'desktop';
      return !!(window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches);
    },
    load: function (k) {
      var v = null;
      if (cloud) try { v = sdk.data.getItem(k); } catch (e) {}
      if (v == null) { // 云端没有：用本机的（老玩家更新后第一次打开时，把本机进度搬到云端）
        v = lsGet(k);
        if (v != null && cloud) try { sdk.data.setItem(k, v); } catch (e) {}
      }
      return v;
    },
    save: function (k, v) {
      lsSet(k, v);
      if (cloud) try { sdk.data.setItem(k, v); } catch (e) {}
    },
    audio: function () { var A = window.AudioContext || window.webkitAudioContext; actx = A ? new A() : null; return actx; },
    // 平台内不放网址，只复制战绩文字
    share: function (s, copied) {
      try { navigator.clipboard.writeText(s.text).then(function () { copied && copied(); }, function () {}); } catch (e) {}
    },
    rewardedAd: function (kind, cb) {
      if (!sdk) { cb(null); return; }
      adOn = true;
      sdk.ad.requestAd('rewarded', {
        adStarted: function () { sound(false); },
        adFinished: function () { adOn = false; sound(true); cb(true); },
        adError: function () { adOn = false; sound(true); cb('noad'); }
      });
    },
    happy: function () { call(function (s) { s.game.happytime(); }); }
  };

  // 进入 / 离开「游戏中」时通知平台
  window.__PORTAL_AFTER = function (game) {
    var playing = false;
    loaded = true; call(function (s) { s.game.loadingStop(); });
    setInterval(function () {
      var now = !adOn && !!game.state && game.state() === 'play';
      if (now === playing || !sdk) return;
      playing = now;
      call(function (s) { if (now) s.game.gameplayStart(); else s.game.gameplayStop(); });
    }, 300);
  };
})();
