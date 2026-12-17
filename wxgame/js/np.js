// 由 build.js 从 src/game.js 生成，请勿直接修改
/* 凑十消消乐 · 游戏主体（网页 / 微信小游戏 / CrazyGames 共用）
 * 不直接使用 DOM，所有平台差异通过 boot(PF) 传入的 PF 对象提供：
 *   canvas, createCanvas(), size()->{w,h,dpr,st,sb}, onResize(fn), load(k), save(k,v),
 *   audio(), vibrate(ms), share({title,text}), copy(text,ok), rewardedAd(kind,cb)|null,
 *   onHide(fn), raf(fn), now(), onTouch({start,move,end,cancel,cmd}), font, name, beta,
 *   desktop（可选，true 表示鼠标键盘设备；cmd('pause'|'left'|'right'|'up'|'down'|'enter'|'undo'|'hint'|'add') 由键盘触发）
 */
var NP = (function () {
//<core>
// 玩法：凑十。一排 9 格，格子里是 1–9。点两个数：一样的，或者加起来是 10 的，而且「连得上」，就消掉。
// 连得上 = 横、竖、斜挨着；或者中间只隔着已经消掉的空格（沿着横、竖、斜一条线）；或者按读书的顺序（一行读完接下一行开头）中间只隔着空格。
// 一整行消光了就收起来。没得消了点「加一批」：把剩下的数按顺序抄一遍，接在最后面（每关次数有限）。把盘面消光就过关。
const NC=9;
const okv=(a,b)=>a===b||a+b===10;
const rowsOf=n=>Math.ceil(n/NC);
function hash32(x){x=Math.imul(x^(x>>>16),0x45d9f3b);x=Math.imul(x^(x>>>16),0x45d9f3b);return(x^(x>>>16))>>>0}
function rng32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
// 所有能消的一对 [i,j]（i<j）：从每个数往后读、往下、往右下、往左下各找第一个没消的数
function moves(b){const out=[],n=b.length,seen={};
  const push=(i,j)=>{const k=i*8192+j;if(!seen[k]){seen[k]=1;out.push([i,j])}};
  for(let i=0;i<n;i++){const a=b[i];if(!a)continue;const c=i%NC;
    for(let j=i+1;j<n;j++)if(b[j]){if(okv(a,b[j]))push(i,j);break}
    for(let j=i+NC;j<n;j+=NC)if(b[j]){if(okv(a,b[j]))push(i,j);break}
    for(let k=1,j=i+NC+1;c+k<NC&&j<n;k++,j+=NC+1)if(b[j]){if(okv(a,b[j]))push(i,j);break}
    for(let k=1,j=i+NC-1;c-k>=0&&j<n;k++,j+=NC-1)if(b[j]){if(okv(a,b[j]))push(i,j);break}}
  return out}
const hasMove=b=>moves(b).length>0;
// 两格能不能消：0 能消；1 数不对（不一样，加起来也不是 10）；2 连不上（中间隔着别的数）；3 格子不对
function pairWhy(b,i,j){if(i===j||!(i>=0&&j>=0&&i<b.length&&j<b.length)||!b[i]||!b[j])return 3;if(i>j){const t=i;i=j;j=t}
  if(!okv(b[i],b[j]))return 1;
  const clear=s=>{for(let k=i+s;k<j;k+=s)if(b[k])return false;return true};
  if(clear(1))return 0;                                     // 按读书的顺序（同一行、上一行末尾接下一行开头）
  const ci=i%NC,cj=j%NC,dr=Math.floor(j/NC)-Math.floor(i/NC);
  if(ci===cj&&clear(NC))return 0;                           // 竖着
  if(dr>0&&cj-ci===dr&&clear(NC+1))return 0;                // 右下斜
  if(dr>0&&ci-cj===dr&&clear(NC-1))return 0;                // 左下斜
  return 2}
// 消掉一对：返回新盘面和收起来的行（原来的行号，从大到小）
function clearP(b,i,j){b=b.slice();b[i]=b[j]=0;const rs=[Math.floor(i/NC),Math.floor(j/NC)].sort((x,y)=>y-x),gone=[];
  for(const r of rs){if(gone.indexOf(r)>=0)continue;const s=r*NC,e=Math.min(b.length,s+NC);let z=true;for(let k=s;k<e;k++)if(b[k]){z=false;break}if(z){b.splice(s,e-s);gone.push(r)}}
  return{b,gone}}
// 加一批：剩下的数按顺序抄一遍接在最后
const addB=b=>b.concat(b.filter(x=>x));
const left=b=>{let n=0;for(const x of b)if(x)n++;return n};
// 细心的机器人挑一对（提示、自动玩、出题验证都用它，不用随机数，同一盘面永远挑同一对）：
// 能让一整行收起来的最好；其次是消完以后能消的对数最多的；一样好的挑靠前的
// 盘面很大（一直点加一批）时能消的对很多，只给按读书顺序的前 150 对打分，不然大盘面上要算好几秒
function botPick(b){const M=moves(b).slice(0,150);let best=null,bs=-1e9;
  for(const m of M){const r=clearP(b,m[0],m[1]),s=r.gone.length*40+moves(r.b).length*3;if(s>bs){bs=s;best=m}}
  return best}
// 一个机器人玩一盘：kind = 'rand' 乱点（随便挑一对）、'casual' 随手玩（从上往下看到的第一对，三成随便挑）、'careful' 细心玩（botPick）
// 有得消就消，没得消才加一批；加一批用完还没得消就输
function play(b,adds,kind,rng){let mv=0,used=0,peak=b.length;
  for(let step=0;step<4000;step++){if(!b.length)return{win:true,mv,used,peak};
    if(kind==='careful'){const m=botPick(b);if(!m){if(used>=adds)return{win:false,mv,used,peak,left:left(b)};b=addB(b);used++;peak=Math.max(peak,b.length);continue}b=clearP(b,m[0],m[1]).b;mv++;continue}
    const M=moves(b);if(!M.length){if(used>=adds)return{win:false,mv,used,peak,left:left(b)};b=addB(b);used++;peak=Math.max(peak,b.length);continue}
    const m=kind==='casual'&&rng()>=0.3?M[0]:M[Math.floor(rng()*M.length)];
    b=clearP(b,m[0],m[1]).b;mv++}
  return{win:false,mv,used,peak,left:left(b)}}
/* ---------- 出题：每一关由关数定一个种子，开局的数随机，但一定要「细心的机器人」用这一关的加一批次数能消光；
   再让乱点的机器人玩 10 次，赢的次数要在这一关的范围里（前面的关乱点也能赢，后面的关乱点常常输） ---------- */
const L1=[3,7,5,5,2,8,6,4,1,9,4,6,8,8,1,9,7,3]; // 第 1 关（新手引导）：挨着的都能凑，最后一个 1 和下一行开头的 9 也能凑
// 每一关：cnt 开局几个数，adds 加一批几次，lo..hi 乱点机器人玩 10 次赢几次
function lvParams(n){
  if(n<=1)return{cnt:18,adds:5,lo:0,hi:10};
  if(n<=5)return{cnt:[0,0,18,21,24,27][n],adds:5,lo:8,hi:10};
  if(n<=15)return{cnt:27+(n-6),adds:4,lo:5,hi:10};
  if(n<=30)return{cnt:36+Math.round((n-16)*9/14),adds:3,lo:2,hi:6};
  if(n<=60)return n%10===0?{cnt:45+Math.round((n-31)*9/29),adds:2,lo:0,hi:2}:{cnt:45+Math.round((n-31)*9/29),adds:3,lo:0,hi:3};
  const h=hash32(n*131+7);return{cnt:45+h%10,adds:3,lo:0,hi:4}}
const DAILY_P={cnt:45,adds:3,lo:1,hi:4};
function genBoard(seed,cnt){const r=rng32(seed),b=[];for(let i=0;i<cnt;i++)b.push(1+Math.floor(r()*9));return b}
const attSeed=(base,att,P)=>hash32(base*7919+att*104729+P.cnt*31+P.adds);
// 这个开局合格吗：细心的能消光，乱点的 10 次里赢 lo..hi 次
function judge(b,P){if(!play(b,P.adds,'careful').win)return false;let w=0;
  for(let k=0;k<10;k++){if(play(b,P.adds,'rand',rng32(9001+k*7777)).win)w++;if(w>P.hi||w+(9-k)<P.lo)return false}return w>=P.lo}
// 从第 att0 个种子开始找第一个合格的开局（最多试 200 个；都不合格就用第一个细心的能消光的）
function findBoard(base,P,att0){let fb=null;
  for(let att=att0||0;att<(att0||0)+200;att++){const b=genBoard(attSeed(base,att,P),P.cnt);if(judge(b,P))return{b,att};if(!fb&&play(b,P.adds,'careful').win)fb={b,att}}
  return fb||{b:genBoard(attSeed(base,att0||0,P),P.cnt),att:att0||0}}
//</core>
/*LEVELS*/
// 第 2–60 关用第几个种子（scripts/levels.js --write 找好写进来，别手改；改了出题规则要重新跑）
const LVATT=[0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,1,0,0,2,13,6,31,6,15,1,5,6,6,10,0,5,8,11,20,4,4,1,11,3,14,0,0,0,4,1,2,0,3,1];
/*/LEVELS*/
const NLV=60;
const dayIdx=dn=>Math.round(Date.UTC(Math.floor(dn/1e4),Math.floor(dn/100)%100-1,dn%100)/864e5);
const LVC={},LVQ=[];
function cacheLv(k,f){if(LVC[k])return LVC[k];const o=f();LVC[k]=o;LVQ.push(k);if(LVQ.length>8)delete LVC[LVQ.shift()];return o}
// 第 n 关：{n, b 开局的数, adds 加一批几次}
function levelInfo(n){n=Math.max(1,Math.min(99999,Math.floor(n)||1));
  return cacheLv('L'+n,()=>{const P=lvParams(n);if(n===1)return{n,b:L1.slice(),adds:P.adds};
    if(n<=NLV&&LVATT[n-2]!=null)return{n,b:genBoard(attSeed(n,LVATT[n-2],P),P.cnt),adds:P.adds};
    const f=findBoard(n,P,0);return{n,b:f.b,adds:P.adds}})}
// 每日挑战：全世界同一天同一个开局（种子按日子算，出题规则同上）
function dailyInfo(dn){return cacheLv('D'+dn,()=>{const f=findBoard(500000+dayIdx(dn),DAILY_P,0);return{n:0,b:f.b,adds:DAILY_P.adds}})}
// 星星：加一批用了 0–1 次 3 颗，2 次 2 颗，3 次以上 1 颗（复活送的那一次也算）
const starsFor=u=>u<=1?3:u===2?2:1;
//<art>
// 数字的颜色：能凑成一对的同一种颜色（1 和 9 红、2 和 8 橙、3 和 7 绿、4 和 6 蓝、5 紫），一样的数当然也同色
const DC=['#888','#d9363e','#e8590c','#2b8a3e','#1c6dd0','#7c3aed','#1c6dd0','#2b8a3e','#e8590c','#d9363e'];
const DCL=['#eee','#ffe3e3','#ffe8cc','#d3f9d8','#d0ebff','#ebdcff','#d0ebff','#d3f9d8','#ffe8cc','#ffe3e3'];
const TILE='#fffaf0',TILE_D='#d8ccb0';
function rrp(g,x,y,w,h,r){r=Math.max(0,Math.min(r,w/2,h/2));g.beginPath();g.moveTo(x+r,y);g.lineTo(x+w-r,y);g.arc(x+w-r,y+r,r,-Math.PI/2,0);
  g.lineTo(x+w,y+h-r);g.arc(x+w-r,y+h-r,r,0,Math.PI/2);g.lineTo(x+r,y+h);g.arc(x+r,y+h-r,r,Math.PI/2,Math.PI);g.lineTo(x,y+r);g.arc(x+r,y+r,r,Math.PI,Math.PI*1.5);g.closePath()}
// 一格数字：米白色的小方块（底下一条阴影），上面一个大大的粗体数字；sel 选中（黄底）
function paintTile(g,x,y,w,h,d,font,sel){const r=Math.min(w,h)*0.2;
  g.fillStyle=sel?'#c98a00':TILE_D;rrp(g,x,y+3,w,h-3,r);g.fill();
  const gr=g.createLinearGradient(0,y,0,y+h);gr.addColorStop(0,sel?'#fff3b0':'#ffffff');gr.addColorStop(1,sel?'#ffd84a':TILE);g.fillStyle=gr;rrp(g,x,y,w,h-3,r);g.fill();
  if(!sel){g.fillStyle=DCL[d];g.globalAlpha=0.55;rrp(g,x+w*0.12,y+h*0.1,w*0.76,(h-3)*0.8,r*0.8);g.fill();g.globalAlpha=1}
  g.font='bold '+Math.round(Math.min(w,h)*0.66)+'px '+font;g.textAlign='center';g.textBaseline='middle';g.fillStyle=DC[d];g.fillText(String(d),x+w/2,y+(h-3)/2+Math.min(w,h)*0.04)}
//</art>

const VER='0.1';

function boot(PF){
/* ================= 基础 ================= */
const W=420;let H=747,S=1,OX=0,OY=0,SW=420,SH=747,DPR=1;
const cv=PF.canvas;let ctx=cv.getContext('2d');
const FONT=PF.font||'sans-serif';
const F=(size,wt)=>((wt==='900'&&PF.name==='wx')?'bold':(wt||'bold'))+' '+Math.round(size*10)/10+'px '+FONT;
// 内测开关：true 显示「复制内测数据」和内测文案；正式提审前由各平台外壳传 beta:false
const BETA=PF.beta!==false,AD_WAIT=BETA?5:2;
function todayStr(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
/* ================= 存档 ================= */
const SKEY='csxxl_save_v1';
// lvl 过到第几关；best 每关最好几颗星；bt 每关最快几秒；cur / curD 没玩完的关卡 / 每日挑战（各留一盘）
let save={st:{first:'',days:[],wins:0,win3:0,dailyWins:0,fails:0,restarts:0,pairs:0,tens:0,sames:0,rows:0,adds:0,wrong:0,undos:0,undoPaid:0,hints:0,hintPaid:0,revives:0,sec:0,ads:{},adSkip:0},
  lvl:0,coins:30,daily:{d:'',done:false},mute:false,tut:false,best:{},bt:{},chalPaid:[],cur:null,curD:null,tips:{}};
let FRESH=true;
const SAVE_DEF=JSON.parse(JSON.stringify(save));
try{const s=JSON.parse(PF.load(SKEY)||'null');if(s&&typeof s==='object'&&!Array.isArray(s)){FRESH=false;const st=Object.assign({},save.st,s.st&&typeof s.st==='object'?s.st:{});save=Object.assign(save,s);save.st=st}}catch(e){}
(function fixSave(o,d){for(const k in d){const dv=d[k],v=o[k];if(Array.isArray(dv)){if(!Array.isArray(v))o[k]=JSON.parse(JSON.stringify(dv))}else if(dv&&typeof dv==='object'){if(!v||typeof v!=='object'||Array.isArray(v))o[k]=JSON.parse(JSON.stringify(dv));else fixSave(v,dv)}else if(typeof dv==='number'&&(typeof v!=='number'||!isFinite(v)))o[k]=dv}})(save,SAVE_DEF);
if(save.gift&&(typeof save.gift!=='object'||typeof save.gift.d!=='string'||!(save.gift.n>=0)))save.gift=null;else if(save.gift)save.gift.n=Math.floor(save.gift.n);
if(!(save.coins>=0))save.coins=0;save.coins=Math.min(1e7,Math.floor(save.coins));if(!(save.lvl>=0))save.lvl=0;save.lvl=Math.min(99999,Math.floor(save.lvl));
if(typeof save.daily.d!=='string')save.daily={d:'',done:false};save.daily.done=!!save.daily.done;if(save.daily.s!=null&&!(save.daily.s>=0&&save.daily.s<1e6))delete save.daily.s;
if(save.lang!=null&&save.lang!=='zh'&&save.lang!=='en')delete save.lang;
save.tut=!!save.tut;save.mute=!!save.mute;
save.st.days=save.st.days.filter(d=>typeof d==='string').slice(-60);
save.chalPaid=save.chalPaid.filter(n=>typeof n==='string'&&/^L\d{1,5}_\d{1,5}$/.test(n)).slice(-200);
for(const k in save.st.ads)if(!(save.st.ads[k]>=0))delete save.st.ads[k];
for(const k of ['chal','chalWin','gifts'])if(save.st[k]!=null&&!(save.st[k]>=0))save.st[k]=0;
for(const k in save.best){const v=save.best[k];if(!/^\d{1,5}$/.test(k)||!(v>=1&&v<=3))delete save.best[k];else save.best[k]=Math.floor(v)}
for(const k in save.bt){const v=save.bt[k];if(!/^\d{1,5}$/.test(k)||!(v>=0&&v<1e6))delete save.bt[k];else save.bt[k]=Math.floor(v)}
for(const k in save.tips)if(save.tips[k]!==1)delete save.tips[k];
// 没玩完的一盘：k 哪一关、b 盘面（0 是消掉的空格）、al 加一批还剩几次、au 用了几次、pr 消了几对、t 用了几秒、hn 用了几次提示、hf 免费提示还剩、uf 免费撤回还剩、rv 复活过没有、h 撤回记录。格式不对就丢掉
const okB=b=>Array.isArray(b)&&b.length<=9000&&b.every(v=>Number.isInteger(v)&&v>=0&&v<=9)&&(b.length===0||b.some(v=>v>0));
const okN=v=>Number.isInteger(v)&&v>=0&&v<1e7;
function okCur(c,re){if(!(c&&typeof c==='object'&&typeof c.k==='string'&&re.test(c.k)&&okB(c.b)&&c.b.length>0&&okN(c.al)&&c.al<=20&&okN(c.au)&&okN(c.pr)&&c.t>=0&&c.t<1e7&&Array.isArray(c.h)))return false;
  for(const h of c.h)if(!(h&&okB(h.b)&&h.b.length>0&&okN(h.al)&&h.al<=20&&okN(h.au)&&okN(h.pr)))return false;return true}
for(const k of ['cur','curD']){const c=save[k];if(!okCur(c,k==='cur'?/^L\d{1,5}$/:/^D\d{4}-\d\d-\d\d$/))save[k]=null;else{c.t=Math.floor(c.t);c.hn=okN(c.hn)?c.hn:0;c.hf=okN(c.hf)?Math.min(3,c.hf):0;c.uf=okN(c.uf)?Math.min(1,c.uf):0;c.rv=!!c.rv;c.h=c.h.slice(-20)}}
function persist(){try{PF.save(SKEY,JSON.stringify(save))}catch(e){}}
const stat=()=>save.st;
function markDay(){const d=todayStr(),s=stat();if(!s.first)s.first=d;if(s.days.indexOf(d)<0){s.days.push(d);if(s.days.length>60)s.days.shift()}}
const UNDO_PRICE=10,HINT_PRICE=5,HINT_FREE=3;
/* ================= 语言 ================= */
let ZH=true;
function applyLang(){ZH=save.lang?save.lang==='zh':/^zh/i.test(String(PF.lang||'zh'));try{PF.onLang&&PF.onLang(ZH)}catch(e){}}
const tr=(zh,en)=>ZH?zh:en;
applyLang();
const NAME=()=>tr('凑十消消乐','Ten Pair');
/* ================= 音效（合成音，无需素材） ================= */
let AC=null,audioOK=true;
function ac(){
  if(!audioOK)return null;
  if(!AC){try{AC=PF.audio()}catch(e){AC=null}if(!AC||!AC.createOscillator){audioOK=false;return null}}
  try{if(AC.state!=='running'&&AC.resume)AC.resume()}catch(e){}
  return AC;
}
function tone(f,d,type,vol,f2,delay){
  if(save.mute)return;const a=ac();if(!a)return;
  try{
    const t=a.currentTime+(delay||0),o=a.createOscillator(),g=a.createGain();
    o.type=type||'sine';o.frequency.setValueAtTime(f,t);if(f2)o.frequency.exponentialRampToValueAtTime(f2,t+d);
    g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(vol||0.2,t+0.012);g.gain.exponentialRampToValueAtTime(0.0001,t+d);
    o.connect(g);g.connect(a.destination);o.start(t);o.stop(t+d+0.03);
  }catch(e){audioOK=false}
}
const sClick=()=>tone(700,0.06,'triangle',0.1);
const sPick=()=>tone(620,0.06,'triangle',0.09,820);
const sPair=n=>{tone(660+n*20,0.09,'triangle',0.13,990+n*20);tone(1320,0.1,'sine',0.07,1580,0.05)};
const sRow=()=>[784,988,1175].forEach((f,i)=>tone(f,0.14,'triangle',0.13,null,i*0.07));
const sAdd=()=>{for(let i=0;i<4;i++)tone(440+i*110,0.07,'triangle',0.08,null,i*0.05)};
const sNo=()=>tone(300,0.12,'triangle',0.08,240);
const sBack=()=>tone(600,0.1,'triangle',0.09,420);
const sSoft=()=>[523,440,392].forEach((f,i)=>tone(f,0.25,'triangle',0.12,null,i*0.13));
const sWin=()=>[523,659,784,1047,1319].forEach((f,i)=>tone(f,0.25,'triangle',0.2,null,i*0.1));
function vib(ms){if(!save.mute)try{PF.vibrate(ms)}catch(e){}}
function happy(){try{PF.happy&&PF.happy()}catch(e){}}
/* ================= 状态 ================= */
// b 盘面（0 是消掉的空格）；al 加一批还剩几次；au 用了几次；pr 消了几对；sel 选中的格子；sy 往下翻了多少
const GM={state:'menu',mode:'level',lvl:1,chal:null,day:'',L:null,b:[],al:0,au:0,pr:0,hist:[],sel:-1,sy:0,syT:null,
  t:0,started:false,paid:false,end:null,ad:null,toast:null,tip:null,win:null,usedH:0,hf:HINT_FREE,uf:1,rv:false,overT:0,stuck:false,idle:0,nudge:null,hint:null,shake:null,
  fx:[],slide:null,addFx:null,askT:0,askH:0,page:0,moves:0,kc:-1,drag:null};
let TOP=92,TY=615,TIPY=683,TIPH=58;
const BD={x0:8,y0:92,x1:412,y1:607};
function layout(){
  const z=PF.size();SW=z.w;SH=z.h;DPR=z.dpr;
  const avail=Math.max(100,SH-z.st-z.sb);
  H=Math.max(747,Math.min(940,Math.round(W*avail/SW)));
  S=Math.min(SW/W,avail/H);KB=S<0.8?Math.min(1.3,0.8/S):1;OX=(SW-W*S)/2;OY=z.st+(avail-H*S)/2;
  TIPH=Math.round(Math.max(58,Math.min(92,58+(H-747)*0.25)));TIPY=H-6-TIPH;TY=TIPY-8-62;TOP=88+Math.round(Math.min(12,Math.max(0,(H-747)*0.1)));
  BD.x0=8;BD.x1=W-8;BD.y0=TOP;BD.y1=TY-10;
  const cw=Math.round(SW*DPR),ch=Math.round(SH*DPR);
  if(cv.width!==cw)cv.width=cw;if(cv.height!==ch)cv.height=ch;
}
// 盘面的格子：每格宽 44 左右；行多了格子变矮（最矮 34），再多就要往下翻
const MINCH=34;
function geo(){const x0=BD.x0+6,cw=(BD.x1-BD.x0-12)/NC,vh=BD.y1-BD.y0-12,rows=rowsOf(GM.b.length),ch=Math.max(MINCH,Math.min(cw*1.0,vh/Math.max(4,rows)));
  const full=rows*ch,y0=BD.y0+6+(full<vh&&rows<=4?(vh-full)/2*0:0);return{x0,y0,cw,ch,vh,rows,maxSy:Math.max(0,full-vh)}}
function cellRect(i,g){g=g||geo();const r=Math.floor(i/NC),c=i%NC;return{x:g.x0+c*g.cw,y:g.y0+r*g.ch-GM.sy,w:g.cw,h:g.ch,r,c}}
// 手指点在哪一格：按画出来的位置算（收起行的动画里下面的行还没挪上来；加一批新冒出来、还没画出来的数点不到）
function cellAt(x,y){const g=geo();if(x<BD.x0||x>BD.x1||y<BD.y0||y>BD.y1)return -1;const c=Math.floor((x-g.x0)/g.cw);if(c<0||c>=NC)return -1;
  const sl=GM.slide,sk=sl?1-ease(sl.t/0.3):0;let r=-1;
  if(!sl)r=Math.floor((y-g.y0+GM.sy)/g.ch);
  else for(let k=0;k<g.rows;k++){const ty=g.y0+k*g.ch-GM.sy+slideRows(k)*sl.ch*sk;if(y>=ty&&y<ty+g.ch){r=k;break}}
  if(r<0)return -1;const i=r*NC+c;if(i>=GM.b.length)return -1;
  const AF=GM.addFx;if(AF&&i>=AF.from&&AF.t-(i-AF.from)*Math.min(0.03,0.9/AF.n)<=0.05)return -1;
  return i}
// 让第 i 格露出来（提示、键盘挪到看不见的地方时自动往下翻）
function showCell(i){const g=geo(),y=Math.floor(i/NC)*g.ch;if(y<GM.sy)GM.syT=Math.max(0,y-g.ch*0.5);else if(y+g.ch>GM.sy+g.vh)GM.syT=Math.min(g.maxSy,y+g.ch*1.5-g.vh)}
const TOOLS=['undo','hint','add','restart'];
function toolRect(k){const u=(W-16-3*6)/4.5,ws={undo:u,hint:u,add:u*1.5,restart:u};let x=8;for(const t of TOOLS){if(t===k)return{x,y:TY,w:ws[t],h:62};x+=ws[t]+6}return{x:8,y:TY,w:u,h:62}}
const tipY=()=>TIPY;
/* ================= 贴图缓存 ================= */
const sprites={};
function emo(e,size){
  const k=e+'|'+size;if(sprites[k])return sprites[k];
  const q=2.5,P=Math.ceil(size*0.15),c=PF.createCanvas();c.width=c.height=Math.ceil((size+P*2)*q);
  const g=c.getContext('2d');g.scale(q,q);g.font=size+'px '+FONT;g.textAlign='center';g.textBaseline='middle';g.fillStyle='#000';
  g.fillText(e,size/2+P,size/2+P+size*0.06);c.S=size+P*2;return sprites[k]=c;
}
function drawEmo(e,x,y,size,rot,alpha){
  const base=size<=24?24:size<=44?44:size<=64?64:110,sp=emo(e,base),w=sp.S*size/base;
  ctx.save();ctx.translate(x,y);if(rot)ctx.rotate(rot);if(alpha!=null)ctx.globalAlpha=alpha;
  ctx.drawImage(sp,-w/2,-w/2,w,w);ctx.restore();
}
const SQ=()=>Math.max(2,Math.min(3,Math.round(DPR*S*2)/2));
// 一格数字的贴图（按数字、选没选中、格子大小缓存；换了大小就把旧的扔掉）
let tileU='';
function tileSp(d,sel,w,h){const q=SQ(),wi=Math.round(w*4)/4,hi=Math.round(h*4)/4,u=wi+'x'+hi+'|'+q,k='t'+d+(sel?'s':'')+'|'+u;if(sprites[k])return sprites[k];
  if(tileU!==u){tileU=u;for(const key in sprites)if(key[0]==='t'&&key[1]!=='x')delete sprites[key]}
  const c=PF.createCanvas();c.width=Math.ceil((wi+4)*q);c.height=Math.ceil((hi+4)*q);const g=c.getContext('2d');g.scale(q,q);paintTile(g,2,2,wi-4,hi-4,d,FONT,sel);c.w0=wi+4;c.h0=hi+4;return sprites[k]=c}
/* ================= 特效 ================= */
let parts=[],texts=[],amb=[];
function burst(x,y,col,n,spd){for(let i=0;i<n;i++){const a=Math.random()*6.28,v=spd*(0.3+Math.random()*0.7);
  parts.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,life:0,max:0.5+Math.random()*0.4,col,size:2+Math.random()*3.5})}}
function floatText(x,y,str,size,col,big){if(big)texts=texts.filter(f=>!(f.big&&Math.abs(f.y-y)<24));texts.push({x,y,str,size,col,life:0,max:big?1.8:0.9,big:!!big})}
function initAmb(){amb=[];for(let i=0;i<10;i++)amb.push({x:Math.random()*W,y:Math.random()*940,s:0.6+Math.random()*0.9,v:5+Math.random()*9,ph:Math.random()*6,d:1+Math.floor(Math.random()*9)})}
function toast(s){GM.toast={s:String(s),t:0}}

/* ================= 流程 ================= */
function goMenu(){endBg=null;GM.askT=0;GM.askH=0;if((GM.state==='play'||GM.state==='pause')&&!GM.overT){saveCur();persist()}GM.state='menu';GM.end=null;GM.drag=null;GM.sel=-1;layout();parts=[];texts=[];GM.win=null;GM.tip=null}
function parseChal(q){const m=q&&typeof q.c==='string'&&q.c.match(/^L(\d{1,5})_(\d{1,5})$/);if(!m)return null;const lvl=+m[1],sec=+m[2];return lvl>=1&&lvl<=99999&&sec>=1?{lvl,sec,id:'L'+lvl+'_'+sec}:null}
// 链接里的 c= 坏了（如 ?c=%E0%A4%A，外壳解码时出错）就当没有挑战，不能整个游戏起不来
const chalSeen={};let pendChal=null;try{pendChal=PF.query?parseChal(PF.query()):null}catch(e){}
if(PF.onQuery)PF.onQuery(q=>{const c=parseChal(q);if(c&&!chalSeen[c.id])pendChal=c});
const dayNum=s=>parseInt(String(s).replace(/-/g,''),10);
function curDeal(){return GM.mode==='daily'?dailyInfo(dayNum(GM.day||todayStr())):levelInfo(GM.lvl)}
const curKey=()=>GM.chal?'':GM.mode==='daily'?'D'+GM.day:'L'+GM.lvl;
const slot=()=>GM.mode==='daily'?'curD':'cur';
function clearCur(){const k=curKey();if(k&&save[slot()]&&save[slot()].k===k)save[slot()]=null}
function startGame(mode,lvl,chal){
  endBg=null;GM.askT=0;GM.askH=0; // 暂停里点过一下的「再点一次」不带到新的一局
  mode=mode==='daily'?'daily':'level';
  GM.mode=mode;GM.lvl=mode==='daily'?0:Math.max(1,Math.min(99999,Math.floor(lvl)||save.lvl+1));GM.state='play';GM.end=null;
  GM.chal=mode==='level'&&chal&&chal.sec?{sec:chal.sec,id:chal.id||('L'+GM.lvl+'_'+chal.sec)}:null;if(GM.chal)stat().chal=(stat().chal||0)+1;
  GM.day=todayStr();GM.paid=false;GM.page=Math.floor((GM.lvl-1)/20);
  markDay();
  const c=save[slot()],L=curDeal();
  resetBoard(L);
  if(c&&c.k===curKey()&&restoreCur(c)){toast(tr('接着上次玩 · 还剩 '+left(GM.b)+' 个数','Resumed · '+left(GM.b)+' numbers left'));checkStuck(true)}
  else intro();
  persist();
}
function resetBoard(L){
  L=L||curDeal();GM.L=L;GM.b=L.b.slice();GM.al=L.adds;GM.au=0;GM.pr=0;GM.hist=[];GM.sel=-1;GM.sy=0;GM.syT=null;GM.moves=0;GM.kc=-1;GM.drag=null;
  GM.t=0;GM.started=false;GM.tip=null;GM.win=null;GM.usedH=0;GM.hf=HINT_FREE;GM.uf=1;GM.rv=false;GM.overT=0;GM.stuck=false;GM.idle=0;GM.nudge=null;GM.hint=null;GM.shake=null;
  GM.fx=[];GM.slide=null;GM.addFx=null;GM.toast=null;parts=[];texts=[];
}
function restoreCur(c){GM.b=c.b.slice();GM.al=c.al;GM.au=c.au;GM.pr=c.pr;GM.t=c.t;GM.usedH=c.hn||0;GM.hf=c.hf;GM.uf=c.uf;GM.rv=!!c.rv;
  GM.hist=c.h.map(h=>({b:h.b.slice(),al:h.al,au:h.au,pr:h.pr}));GM.started=true;GM.moves=GM.pr+GM.au;return true}
// 只有正在打的「下一关」（save.lvl+1）和每日挑战留存档；重玩过的关、好友挑战不保存（不然会盖掉下一关的存档）
const savable=()=>!GM.chal&&(GM.mode==='daily'||GM.lvl===save.lvl+1);
function saveCur(){const k=curKey();if(!k||!savable()||GM.paid||!GM.L||GM.win||!GM.started||GM.state==='end'||!GM.b.length)return;
  save[slot()]={k,b:GM.b.slice(),al:GM.al,au:GM.au,pr:GM.pr,t:Math.floor(GM.t),hn:GM.usedH,hf:GM.hf,uf:GM.uf,rv:GM.rv,h:GM.hist.slice(-20).map(h=>({b:h.b,al:h.al,au:h.au,pr:h.pr}))}}
function intro(){
  const y=BD.y0+(BD.y1-BD.y0)*0.45,big=(s,col)=>floatText(W/2,y,s,ZH?19:16,col||'#ffe36e',true);
  if(GM.chal)big(tr('好友挑战：同一关，比比谁快','Friend challenge: same puzzle, beat the time'));
  else if(GM.mode==='daily')big(tr('每日挑战：今天全世界同一关','Daily: the same puzzle for everyone today'));
  else if(GM.lvl>1&&GM.lvl%5===0)big(tr('第 '+GM.lvl+' 关 · 奖励加倍','Level '+GM.lvl+' · double reward'),'#bfffd6');
  else if(GM.lvl>1)big(tr('第 '+GM.lvl+' 关 · 加一批 '+GM.al+' 次','Level '+GM.lvl+' · '+GM.al+' refills'),'#bfffd6');
  if(GM.mode!=='level'||GM.chal)return;
  if(GM.lvl===2)once('gap','消掉的地方变成空格。隔着空格也能连：横、竖、斜一条线上，中间只有空格就行','Cleared cells become gaps. You can pair across gaps along a row, column or diagonal');
  else if(GM.lvl===3)once('wrap','一行最后一个数，和下一行第一个数也算挨着（像读书一样接着读）','The last number of a row and the first of the next row also count as neighbours');
  else if(GM.lvl===6)once('stars','加一批用得越少，星星越多：用 0–1 次三颗星','Use fewer refills for more stars: 0–1 refills = 3 stars');
}
function once(k,zh,en,sec){if(save.tips[k])return false;save.tips[k]=1;showTip([tr(zh,en)],sec||10);return true}
function showTip(lines,sec){GM.tip={lines,t:0,max:sec||10}}
function restart(){if(GM.win)return;if(GM.state!=='play'&&GM.state!=='pause'&&GM.state!=='end')return;
  GM.state='play';GM.end=null;stat().restarts++;clearCur();resetBoard(GM.L);persist();toast(tr('重新开始这一关','Puzzle restarted'))}
const canPlay=()=>GM.state==='play'&&!GM.win&&!GM.overT&&!!GM.L;
/* ================= 动作 ================= */
function snap(){GM.hist.push({b:GM.b.slice(),al:GM.al,au:GM.au,pr:GM.pr});if(GM.hist.length>30)GM.hist.shift()}
function touched(){GM.started=true;GM.idle=0;GM.nudge=null;GM.moves++;if(GM.tip&&!GM.tip.keep&&GM.tip.t>2)GM.tip=null}
// 点一格：先点一个（变黄），再点一个能凑的就消掉；凑不上就晃一下、说为什么，改成选中后点的这个
function tapCell(i){
  if(!canPlay()||i<0||i>=GM.b.length)return false;GM.idle=0;
  if(!GM.b[i]){if(GM.sel>=0){GM.sel=-1;sClick()}return false}
  if(GM.sel<0||GM.sel>=GM.b.length||!GM.b[GM.sel]){GM.sel=i;sPick();return false}
  if(GM.sel===i){GM.sel=-1;sClick();return false}
  const a=GM.sel,why=pairWhy(GM.b,a,i);
  if(why===0){doPair(a,i);return true}
  GM.shake={i:a,j:i,t:0};sNo();vib(20);stat().wrong++;
  if(why===1)toast(tr('这两个数不一样，加起来也不是 10\n（颜色一样的两个数才能消）','Not equal and they don\'t add up to 10\n(only numbers of the same colour pair up)'));
  else toast(tr('中间隔着别的数，连不上\n（要挨着，或者中间只隔着空格）','Something is in the way\n(they must touch, or have only gaps between them)'));
  GM.sel=i;sPick();return false}
function doPair(i,j){const g=geo(),a=GM.b[i],b2=GM.b[j];snap();touched();
  for(const k of[i,j]){const r=cellRect(k,g);GM.fx.push({x:r.x+r.w/2,y:r.y+r.h/2,w:r.w,h:r.h,d:GM.b[k],t:0});burst(r.x+r.w/2,r.y+r.h/2,DC[GM.b[k]],8,130)}
  const r=clearP(GM.b,i,j);GM.b=r.b;GM.pr++;GM.sel=-1;GM.hint=null;GM.shake=null;GM.stuck=false;
  const s=stat();s.pairs++;if(a===b2)s.sames++;else s.tens++;sPair(Math.min(10,GM.pr%12));vib(12);
  if(r.gone.length){s.rows+=r.gone.length;GM.slide={gone:r.gone.slice().sort((x,y)=>x-y),t:0,ch:g.ch};sRow();
    const c=cellRect(Math.min(GM.b.length-1,Math.max(0,r.gone[r.gone.length-1]*NC)),g);
    floatText(W/2,Math.max(BD.y0+30,Math.min(BD.y1-30,c.y)),r.gone.length>1?tr(r.gone.length+' 行一起收起来！','Cleared '+r.gone.length+' rows!'):tr('一整行消光了！','Row cleared!'),20,'#ffe36e',true);
    if(!save.tips.row&&GM.b.length){save.tips.row=1;showTip([tr('一整行都消光了，这一行就收起来，下面的往上挪','A fully cleared row disappears and the rows below move up')],7)}}
  if(!GM.b.length){win();return}
  // 盘面变短了：往下翻的位置别超出去
  const g2=geo();if(GM.sy>g2.maxSy)GM.syT=g2.maxSy;
  checkStuck();saveCur();persist()}
// 没得消了：还能加一批就让按钮闪起来（第一次说一句），加一批也用完了就输
function checkStuck(quiet){if(GM.state!=='play'||GM.win||!GM.b.length)return;
  if(hasMove(GM.b)){GM.stuck=false;return}
  if(GM.al>0){GM.stuck=true;if(!once('add','没有能消的了：点下面绿色的「加一批」，把剩下的数按顺序抄一遍接在后面','No pairs left: tap the green Refill button to copy the remaining numbers to the end',12)&&!quiet)toast(tr('没有能消的了，点「加一批」','No pairs left. Tap Refill'));return}
  GM.overT=0.001;GM.sel=-1;toast(tr('没有能消的了，加一批也用完了','No pairs left and no refills'))}
function addMore(){if(!canPlay())return;
  if(GM.al<=0){sNo();toast(tr('这一关的「加一批」用完了','No refills left'));return}
  snap();touched();const n0=GM.b.length;GM.b=addB(GM.b);GM.al--;GM.au++;GM.sel=-1;GM.hint=null;GM.stuck=false;stat().adds++;
  GM.addFx={from:n0,n:GM.b.length-n0,t:0};sAdd();vib(15);
  const g=geo();GM.syT=Math.min(g.maxSy,Math.max(0,Math.floor(n0/NC)*g.ch-g.ch));
  floatText(W/2,BD.y0+30,tr('加了 '+(GM.b.length-n0)+' 个数','+'+(GM.b.length-n0)+' numbers'),20,'#bfffd6',true);
  checkStuck();saveCur();persist()}
function win(){GM.win={t:0};GM.tip=null;GM.sel=-1;GM.hint=null;clearCur();GM.res=settleWin();sWin();vib(60);happy();persist();
  for(let i=0;i<5;i++)burst(W*(0.15+Math.random()*0.7),BD.y0+60+Math.random()*(BD.y1-BD.y0-120),DC[1+Math.floor(Math.random()*9)],22,240)}
/* ================= 撤回 / 提示 / 复活 ================= */
// 撤回：每关免费 1 次，之后 ⭐10 一次，星星不够看广告。一次撤回一下（消一对、加一批都算一下）
function undoCost(){return GM.uf>0?'free':save.coins>=UNDO_PRICE?'coins':'ad'}
function undo(fromEnd){
  if(!GM.L||!(canPlay()||GM.overT&&GM.state==='play'||fromEnd&&GM.state==='end'))return;
  if(!GM.hist.length){sNo();toast(tr('还没有可以撤回的','Nothing to undo yet'));return}
  const go=()=>{const h=GM.hist.pop();if(!h)return;GM.b=h.b;GM.al=h.al;GM.au=h.au;GM.pr=h.pr;GM.sel=-1;GM.hint=null;GM.overT=0;GM.stuck=false;GM.fx=[];GM.slide=null;GM.addFx=null;
    if(GM.state==='end'){GM.state='play';GM.end=null;endBg=null}stat().undos++;sBack();toast(tr('撤回了一下','Undone'));const g=geo();if(GM.sy>g.maxSy)GM.syT=g.maxSy;checkStuck(true);saveCur();persist()};
  const c=undoCost();
  if(c==='free'){GM.uf=0;go();return}
  if(c==='coins'){save.coins-=UNDO_PRICE;stat().undoPaid++;go();toast(tr('撤回了一下 · 花费 ⭐'+UNDO_PRICE,'Undone · spent ⭐'+UNDO_PRICE));return}
  if(FREE){toast(tr('星星不够啦（过关和每日礼包都会送）','Not enough stars (clear puzzles or claim the daily gift)'));return}
  showAd('undo',go)}
// 提示：每关免费 3 次，之后 ⭐5 一次，星星不够看广告。细心的机器人挑一对，两格亮绿圈
function hintCost(){return GM.hf>0?'free':save.coins>=HINT_PRICE?'coins':'ad'}
function hint(){
  if(!canPlay())return;
  const m=botPick(GM.b);
  if(!m){if(GM.al>0){GM.stuck=true;toast(tr('没有能消的了，点「加一批」（不花提示）','No pairs left. Tap Refill (no hint used)'))}return}
  const go=()=>{if(!canPlay())return;GM.hint={i:m[0],j:m[1],t:0};GM.sel=-1;GM.usedH++;stat().hints++;showCell(m[1]);showCell(m[0]);tone(880,0.12,'triangle',0.1,1320);
    toast(tr('亮绿圈的这两个能消','The two glowing numbers make a pair'))};
  const c=hintCost();
  if(c==='free'){GM.hf--;go();return}
  if(c==='coins'){save.coins-=HINT_PRICE;stat().hintPaid++;go();return}
  if(FREE){toast(tr('星星不够啦（过关和每日礼包都会送）','Not enough stars (clear puzzles or claim the daily gift)'));return}
  showAd('hint',go)}
// 复活（每关一次，看广告）：再给一次「加一批」
function revive(){const E=GM.end;if(!E||!E.fail||GM.rv)return;
  GM.rv=true;GM.state='play';GM.end=null;endBg=null;GM.overT=0;GM.al+=1;for(const h of GM.hist)h.al++;GM.stuck=true;stat().revives++; // 撤回记录里的也加上：撤回到复活以前，送的那次加一批还在GM.started=true;
  tone(500,0.08,'triangle',0.08,800);tone(700,0.1,'triangle',0.08,1000,0.08);saveCur();persist();
  toast(tr('又能「加一批」一次了，接着玩！','One more refill. Keep going!'))}
function fail(){if(GM.state!=='play')return;GM.overT=0;GM.state='end';texts=[];GM.toast=null;GM.sel=-1;stat().fails++;clearCur();persist();sSoft();vib(50);
  GM.end={fail:true,title:tr('没有能消的了','No more pairs'),canRevive:!GM.rv,canUndo:GM.hist.length>0,left:left(GM.b)}}
/* ================= 结算 ================= */
// 结算：消光那一刻（win）就把过关、星星、奖励记下来存好（庆祝动画那 1.8 秒里切走、关掉也不丢），finish 只是出结算页
function finish(){
  if(GM.state!=='play')return;
  GM.state='end';GM.win=null;texts=[];GM.fx=[];GM.slide=null;GM.addFx=null;clearCur();
  GM.end=GM.res||settleWin();GM.res=null}
function settleWin(){
  const stars=starsFor(GM.au),sec=Math.max(1,Math.floor(GM.t));
  let earn=0,first=false,rec=false,title=stars===3?tr('太棒了！','Brilliant!'):tr('消光啦！','Cleared!'),beat=null;
  if(!GM.paid){GM.paid=true;const s=stat();s.wins++;if(stars===3)s.win3++;
    if(GM.mode==='daily'){title=tr('挑战完成！','Challenge done!');s.dailyWins++;const d=GM.day||todayStr();if(!(save.daily.d===d&&save.daily.done)){save.daily={d,done:true,s:sec};earn=30;first=true}
      else{const ps=save.daily.s;earn=!(ps>0)||sec<ps?5:0;if(earn&&ps>0)rec=true;if(!(ps<=sec))save.daily.s=sec}}
    else if(GM.chal){s.chalWin=(s.chalWin||0)+(sec<GM.chal.sec?1:0);beat=sec<GM.chal.sec;title=beat?tr('赢了好友！','You beat your friend!'):tr('消光啦！','Cleared!');
      const id=GM.chal.id,paid=save.chalPaid.indexOf(id)>=0;earn=paid?0:beat?10:5;if(!paid){save.chalPaid.push(id);if(save.chalPaid.length>200)save.chalPaid.shift()}}
    else{first=GM.lvl>save.lvl;const pb=save.best[GM.lvl]||0;earn=first?(GM.lvl%5===0?20:10)+(stars===3?5:0):stars>pb?3:0;save.lvl=Math.max(save.lvl,GM.lvl);if(!save.tut)save.tut=true;
      if(!(pb>=stars))save.best[GM.lvl]=stars;const pt=save.bt[GM.lvl];if(!(pt<=sec)){rec=pt>0;save.bt[GM.lvl]=sec}rankUp()}
  }
  save.coins+=earn;persist();
  return{title,earn,dbl:earn>0,sec,stars,au:GM.au,pr:GM.pr,next:GM.mode==='level'&&!GM.chal,first,rec,beat,chalSec:GM.chal?GM.chal.sec:0,
    bt:GM.chal?0:GM.mode==='daily'?(save.daily.d===(GM.day||todayStr())&&save.daily.s)||0:save.bt[GM.lvl]};
}
function mmss(s){s=Math.max(0,Math.floor(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
function shareInfo(){const s=shareInfo0();if(!s.query&&!(GM.mode==='daily'&&GM.end)&&save.lvl>=2)s.query='c=L'+save.lvl+'_'+(save.bt[save.lvl]||300);try{const c=shareCardInfo();s.paint=(g,w,h)=>paintShare(g,w,h,c)}catch(e){}return s}
// 微信转发卡片上的图（5:4）：左边一小块盘面（亮着一对 3 和 7），右边游戏名和成绩
function paintMini(g,x,y,w,h){const rows=[[3,7,5,0,8],[0,6,4,2,1],[9,0,5,5,8]],cw=w/5,ch=h/3;
  rows.forEach((r,ri)=>r.forEach((d,ci)=>{if(!d){g.fillStyle='rgba(255,255,255,.18)';g.beginPath();g.arc(x+ci*cw+cw/2,y+ri*ch+ch/2,Math.min(cw,ch)*0.08,0,6.3);g.fill();return}
    paintTile(g,x+ci*cw+cw*0.05,y+ri*ch+ch*0.05,cw*0.9,ch*0.9,d,FONT,ri===0&&ci<2)}))}
function paintShare(g,w,h,c){
  const tx=(s,x,y,sz,col)=>{g.font='bold '+sz+'px '+FONT;g.textAlign='center';g.textBaseline='middle';g.lineJoin='round';g.lineWidth=Math.max(4,sz*0.16);g.strokeStyle='rgba(20,20,60,.85)';g.strokeText(s,x,y,w*0.5);g.fillStyle=col;g.fillText(s,x,y,w*0.5)};
  const bg=g.createLinearGradient(0,0,0,h);bg.addColorStop(0,BG0);bg.addColorStop(1,BG1);g.fillStyle=bg;g.fillRect(0,0,w,h);
  g.fillStyle='rgba(10,10,40,.35)';rrp(g,w*0.04,h*0.2,w*0.44,h*0.62,20);g.fill();paintMini(g,w*0.06,h*0.23,w*0.4,h*0.56);
  const cx=w*0.74;tx(c.name,cx,h*0.2,34,'#fffbe0');tx(c.line,cx,h*0.4,24,'#fff');tx(c.big,cx,h*0.58,c.big.length>6?36:46,'#ffe36e');tx(c.cta,cx,h*0.8,22,'#fff');
}
function shareCardInfo(){
  if(GM.mode==='daily'&&GM.end)return{name:NAME(),line:tr('今天的每日挑战','Daily challenge'),big:mmss(GM.end.sec||0),cta:tr('你能更快吗？','Can you beat it?')};
  if(GM.end&&GM.mode==='level'&&!GM.end.fail)return{name:NAME(),line:tr('第 '+GM.lvl+' 关消光了','Cleared level '+GM.lvl),big:mmss(GM.end.sec),cta:tr('同一关你要多久？','Same puzzle. Your time?')};
  const n=save.lvl;return{name:NAME(),line:n?tr('我已经过了','I have cleared'):tr('凑成 10 就消掉','Make 10 to clear'),big:n?tr(n+' 关',n+' levels'):'3 + 7',cta:n?tr('你能过几关？','How many can you?'):tr('一起来玩！','Come and play!')};
}
function shareInfo0(){
  if(GM.end&&GM.mode==='level'&&!GM.end.fail){const L=GM.lvl,q='c=L'+L+'_'+GM.end.sec,t=mmss(GM.end.sec);
    if(!ZH)return{query:q,title:'I cleared Ten Pair level '+L+' in '+t+'. Can you beat my time?',text:'🔟 Ten Pair\nLevel '+L+' cleared in '+t+'. Open the link to try the same puzzle!'};
    return{query:q,title:'凑十消消乐第 '+L+' 关我用了 '+t+' 消光，你要多久？',text:'🔟《凑十消消乐》\n第 '+L+' 关用了 '+t+'。点开链接，挑战同一关！'}}
  if(GM.mode==='daily'&&GM.end&&!GM.end.fail){const t=mmss(GM.end.sec);
    if(!ZH)return{title:'I cleared today\'s Ten Pair daily puzzle in '+t+'. Can you beat it?',text:'🔟 Ten Pair\nDaily puzzle: '+t};
    return{title:'今天的凑十消消乐每日挑战我用了 '+t+'，你能更快吗？',text:'🔟《凑十消消乐》\n每日挑战 '+t+'\n你能更快吗？'}}
  const n=save.lvl;
  if(n<1){const t=tr('来玩凑十消消乐：一样的、凑成 10 的两个数就消掉！','Play Ten Pair: match equal numbers or pairs that make 10!');return{title:t,text:'🔟 '+t}}
  if(!ZH)return{title:'I have cleared '+n+' levels in Ten Pair. How many can you?',text:'🔟 Ten Pair\nCleared '+n+' levels\nHow many can you?'};
  return{title:'我在凑十消消乐过了 '+n+' 关，你能过几关？',text:'🔟《凑十消消乐》\n过了 '+n+' 关\n一样的、凑成 10 的两个数就消掉。你能过几关？'};
}
/* ================= 每日礼包 ================= */
const GIFT=[20,30,40,50,60,80,120];
function dayDiff(a,b){return Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/864e5)}
function giftInfo(){const g=save.gift||{d:'',n:0},t=todayStr(),claimed=g.d===t,n=claimed?g.n:(g.d&&dayDiff(g.d,t)===1?g.n:0);
  return{claimed,day:n+1,amt:GIFT[Math.min(n,GIFT.length-1)]}}
function claimGift(){const i=giftInfo();if(i.claimed)return;save.gift={d:todayStr(),n:i.day};save.coins+=i.amt;stat().gifts=(stat().gifts||0)+1;persist();
  tone(660,0.12,'triangle',0.15,990);tone(990,0.2,'triangle',0.15,1320,0.1);
  toast(tr('每日礼包 ⭐+'+i.amt+'！连续第 '+i.day+' 天，明天更多','Daily gift ⭐+'+i.amt+'! Day '+i.day+' streak, more tomorrow'))}
const FREE=!!PF.freeRewards;
function adLab(s){if(!FREE)return s;s=s.replace(/^📺 (看广告 · |看广告|Watch ad · |Watch ad: )/,'');return '🎁 '+s.charAt(0).toUpperCase()+s.slice(1)}
/* ================= 激励广告 ================= */
function showAd(kind,cb){
  if(FREE){stat().ads[kind+'_free']=(stat().ads[kind+'_free']||0)+1;persist();if(cb)cb();return}
  GM.drag=null;GM.ad={kind,cb,prev:GM.state,t:0,sim:false};GM.state='ad';
  stat().ads[kind+'_show']=(stat().ads[kind+'_show']||0)+1;persist();
  if(PF.rewardedAd){
    try{PF.rewardedAd(kind,ok=>{if(!GM.ad)return;if(ok===null)GM.ad.sim=true;else if(ok==='noad')closeAd(false,true);else closeAd(ok)});return}catch(e){}
  }
  GM.ad.sim=true;
}
function closeAd(ok,noad){
  const a=GM.ad;if(!a)return;GM.ad=null;GM.state=a.prev;
  if(ok)stat().ads[a.kind]=(stat().ads[a.kind]||0)+1;else stat().adSkip++;persist();
  if(noad){toast(tr('暂时没有广告，请稍后再试','No ad available right now, try again later'));return}
  if(ok&&a.cb)a.cb();else if(!ok)toast(BETA||a.sim?tr('已取消，没有领取奖励','Cancelled, no reward'):tr('没看完广告，不能领取奖励哦','Watch the full ad to get the reward'));
}
/* ================= 内测数据 ================= */
function feedbackText(){
  const s=stat(),a=s.ads,f=k=>(a[k]||0)+'/'+(a[k+'_show']||0);
  return ['【凑十消消乐 内测数据 '+VER+' '+(PF.name||'')+'】',
    '首次游玩 '+(s.first||'-')+' · 共玩 '+s.days.length+' 天（'+s.days.slice(-7).join(' ')+'）',
    '过到第 '+save.lvl+' 关 · 过关 '+s.wins+' 次（三星 '+s.win3+'，每日挑战 '+s.dailyWins+'）· 没得消输了 '+s.fails+' 次 · 好友挑战 '+(s.chal||0)+' 次（赢 '+(s.chalWin||0)+'）',
    '重来 '+s.restarts+' · 总时长 '+Math.round(s.sec/60)+' 分钟 · 消了 '+s.pairs+' 对（凑十 '+s.tens+'，一样 '+s.sames+'）· 收起 '+s.rows+' 行 · 加一批 '+s.adds+' 次 · 点错 '+s.wrong,
    '撤回 '+s.undos+'（花星星 '+s.undoPaid+'）· 提示 '+s.hints+'（花星星 '+s.hintPaid+'）· 复活 '+s.revives,
    '各关用时（秒）：'+Object.keys(save.bt).slice(-12).map(k=>k+':'+save.bt[k]).join(' '),
    '看广告(看完/打开)：撤回 '+f('undo')+' · 提示 '+f('hint')+' · 复活 '+f('revive')+' · 翻倍 '+f('double')+' · 中途放弃 '+s.adSkip,
    '剩余星星 '+save.coins+' · 语言 '+(ZH?'中文':'英文')].join('\n');
}

/* ================= 画布界面组件 ================= */
let UI=[],press=null;
function rr(x,y,w,h,r){rrp(ctx,x,y,w,h,r)}
let KB=1;
const TS2=z=>KB>1?z*(1+(KB-1)*Math.max(0,Math.min(1,(22-z)/8))):z;
function label(s,x,y,size,col,wt,align,maxW){ctx.font=F(TS2(size),wt);ctx.textAlign=align||'center';ctx.textBaseline='middle';ctx.fillStyle=col||'#fff';
  if(KB>1&&!maxW){const av=align==='left'?W-x-6:align==='right'?x-6:2*Math.min(x,W-x)-8;if(av>20&&ctx.measureText(s).width>av)maxW=av}
  if(maxW)ctx.fillText(s,x,y,maxW);else ctx.fillText(s,x,y)}
function txt(s,x,y,size,col,alpha){
  ctx.save();ctx.globalAlpha=alpha==null?1:Math.max(0,alpha);ctx.font=F(TS2(size));
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';ctx.lineWidth=Math.max(3,size*0.18);ctx.strokeStyle='rgba(20,20,60,.85)';
  const mw=W-16;ctx.strokeText(s,x,y,mw);ctx.fillStyle=col;ctx.fillText(s,x,y,mw);ctx.restore();
}
const STY={orange:['#ffc15e','#ff8a3d','#b3471a'],blue:['#5fc8ff','#2a85e0','#145a9c'],green:['#8ee88a','#35b56a','#1b7a40'],pink:['#ff9cc2','#f0558f','#a82a5c'],
  prop:['#7a78d0','#5552b0','#33307a']};
function button(id,x,y,w,h,text,o){
  o=o||{};const pr=press&&press.b.id===id&&press.inside,r=o.r!=null?o.r:h/2;
  ctx.save();if(o.dim)ctx.globalAlpha=0.5;
  if(o.ghost){
    if(pr)ctx.translate(0,2);
    rr(x,y,w,h,r);ctx.fillStyle=o.on?'rgba(255,255,255,.36)':pr?'rgba(255,255,255,.3)':'rgba(255,255,255,.16)';ctx.fill();ctx.lineWidth=o.on?3:1.5;ctx.strokeStyle=o.on?'#ffe36e':'rgba(255,255,255,.5)';ctx.stroke();
  }else{
    const c=STY[o.style||'orange'],d=pr?4:0;
    rr(x,y+5,w,h,r);ctx.fillStyle=c[2];ctx.fill();
    const g=ctx.createLinearGradient(0,y+d,0,y+d+h);g.addColorStop(0,o.on?'#ffd86b':c[0]);g.addColorStop(1,o.on?'#f0a020':c[1]);
    rr(x,y+d,w,h,r);ctx.fillStyle=g;ctx.fill();
    if(o.border){ctx.lineWidth=2;ctx.strokeStyle=o.on?'#fff6c4':'rgba(255,255,255,.35)';if(o.on)ctx.lineWidth=3;ctx.stroke()}
    if(o.glow){ctx.lineWidth=4;ctx.strokeStyle='rgba(255,255,170,'+o.glow+')';rr(x-3,y+d-3,w+6,h+6,r+3);ctx.stroke()}
    ctx.translate(0,d);
  }
  const cx=x+w/2,cy=y+h/2,fs=o.size||20;
  if(o.icon){drawEmo(o.icon,cx,cy-11,22);label(text,cx,cy+15,o.lsz||14,o.color||'#fff',null,null,w-8)}
  else if(o.sub){label(text,cx,cy-8,fs,'#fff',null,null,w-16);label(o.sub,cx,cy+14,12.5,'rgba(255,255,255,.92)','normal',null,w-16)}
  else label(text,cx,cy+1,fs,o.color||'#fff',null,null,w-14);
  if(o.badge){ctx.font=F(13);const bw=Math.max(26,ctx.measureText(o.badge.t).width+12);
    rr(x+w-bw+7,y-9,bw,24,12);ctx.fillStyle=o.badge.c;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#fff';ctx.stroke();
    label(o.badge.t,x+w-bw/2+7,y+3,13,o.badge.tc||'#fff')}
  ctx.restore();
  UI.push({id,x,y,w,h,fn:o.fn,quiet:o.quiet});
}
function card(x,y,w,h){
  ctx.save();ctx.fillStyle='rgba(0,0,0,.3)';rr(x,y+10,w,h,26);ctx.fill();
  const g=ctx.createLinearGradient(0,y,0,y+h);g.addColorStop(0,'#6d6ad0');g.addColorStop(1,'#33317a');
  rr(x,y,w,h,26);ctx.fillStyle=g;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='rgba(230,230,255,.55)';ctx.stroke();ctx.restore();
}
function dim(a){ctx.fillStyle='rgba(12,10,40,'+a+')';ctx.fillRect(-OX/S,-OY/S,SW/S,SH/S)}
/* ================= 场景绘制 ================= */
// 背景：安静的蓝紫色，慢慢往上飘几个淡淡的数字
const BG0='#5d5fc4',BG1='#25265e';
function drawBg(t){
  const x0=-OX/S,y0=-OY/S,w0=SW/S,h0=SH/S;
  const g=ctx.createLinearGradient(0,y0,0,y0+h0);g.addColorStop(0,BG0);g.addColorStop(1,BG1);
  ctx.fillStyle=g;ctx.fillRect(x0,y0,w0,h0);
  if(GM.state==='menu'||GM.state==='levels'||GM.state==='rec'){ctx.save();ctx.globalAlpha=0.07;ctx.fillStyle='#fff';ctx.textAlign='center';ctx.textBaseline='middle';
    for(const a of amb){const y=y0+h0+20-(a.y%(h0+60)),x=a.x+Math.sin(t*0.5+a.ph)*16;ctx.font='bold '+Math.round(28*a.s)+'px '+FONT;ctx.fillText(String(a.d),x,y)}
    ctx.restore()}
}
const ease=k=>{k=Math.max(0,Math.min(1,k));return k*k*(3-2*k)};
// 收起行以后，新的第 r 行原来在第几行下面（往上挪了几行）
function slideRows(r){const S0=GM.slide;if(!S0)return 0;let k=0;for(const g of S0.gone)if(g<=r+k)k++;return k}
function drawBoard(t){
  if(!GM.L)return;
  ctx.save();rr(BD.x0,BD.y0,BD.x1-BD.x0,BD.y1-BD.y0,18);ctx.fillStyle='rgba(10,10,40,.38)';ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle='rgba(225,225,255,.28)';ctx.stroke();
  rr(BD.x0+2,BD.y0+2,BD.x1-BD.x0-4,BD.y1-BD.y0-4,16);ctx.clip();
  const g=geo(),b=GM.b,n=b.length,sl=GM.slide,sk=sl?1-ease(sl.t/0.3):0,AF=GM.addFx;
  const r0=Math.max(0,Math.floor((GM.sy-g.ch*3)/g.ch)),r1=Math.min(g.rows-1,Math.ceil((GM.sy+g.vh)/g.ch)+1);
  // 行和行之间淡淡的分隔线（一眼看得出哪是一行）
  ctx.fillStyle='rgba(255,255,255,.05)';for(let r=r0;r<=r1;r++)if(r%2===1){const y=g.y0+r*g.ch-GM.sy+(sl?slideRows(r)*g.ch*sk:0);ctx.fillRect(BD.x0+3,y,BD.x1-BD.x0-6,g.ch)}
  const hl=GM.hint,shk=GM.shake;
  for(let r=r0;r<=r1;r++){const dy=sl?slideRows(r)*sl.ch*sk:0;
    for(let c=0;c<NC;c++){const i=r*NC+c;if(i>=n)break;const x=g.x0+c*g.cw,y=g.y0+r*g.ch-GM.sy+dy,d=b[i];
      if(!d){ctx.fillStyle='rgba(255,255,255,.16)';ctx.beginPath();ctx.arc(x+g.cw/2,y+g.ch/2,Math.min(g.cw,g.ch)*0.07,0,6.3);ctx.fill();continue}
      let a=1,sc=1;if(AF&&i>=AF.from){const k=(AF.t-(i-AF.from)*Math.min(0.03,0.9/AF.n))/0.25;if(k<=0)continue;a=Math.min(1,k);sc=0.6+0.4*ease(k)}
      let ox=0;if(shk&&(i===shk.i||i===shk.j)&&shk.t<0.4)ox=Math.sin(shk.t*50)*5*(1-shk.t/0.4);
      const sel=i===GM.sel,sp=tileSp(d,sel,g.cw,g.ch);
      if(a<1||sc!==1){ctx.save();ctx.globalAlpha=a;ctx.translate(x+g.cw/2,y+g.ch/2);ctx.scale(sc,sc);ctx.drawImage(sp,-sp.w0/2,-sp.h0/2,sp.w0,sp.h0);ctx.restore()}
      else ctx.drawImage(sp,x-2+ox,y-2-(sel?2:0),sp.w0,sp.h0);
      if(hl&&(i===hl.i||i===hl.j)){const k=0.6+0.4*Math.sin(t*7);ctx.save();rr(x,y-1,g.cw,g.ch,Math.min(g.cw,g.ch)*0.24);ctx.fillStyle='rgba(90,255,150,'+(0.22*k)+')';ctx.fill();ctx.lineWidth=5;ctx.strokeStyle='rgba(60,235,130,'+k+')';ctx.stroke();ctx.restore()}
      if(i===GM.kc&&canPlay()){ctx.save();ctx.lineWidth=3;ctx.strokeStyle='#ffe36e';ctx.setLineDash([6,4]);rr(x,y-1,g.cw,g.ch,Math.min(g.cw,g.ch)*0.22);ctx.stroke();ctx.restore()}}}
  // 消掉的两格：缩小、淡出
  for(const f of GM.fx){const k=f.t/0.35;if(k>=1)continue;const sp=tileSp(f.d,true,f.w,f.h),s=1-0.6*k;ctx.save();ctx.globalAlpha=1-k;ctx.translate(f.x,f.y);ctx.scale(s,s);ctx.drawImage(sp,-sp.w0/2,-sp.h0/2,sp.w0,sp.h0);ctx.restore()}
  ctx.restore();
  // 能往下翻：右边一条滚动条，下面还有的话写一句
  if(g.maxSy>0){const vh=BD.y1-BD.y0-16,th=Math.max(30,vh*g.vh/(g.vh+g.maxSy)),ty=BD.y0+8+(vh-th)*(GM.sy/g.maxSy);
    ctx.save();rr(BD.x1-7,BD.y0+8,4,vh,2);ctx.fillStyle='rgba(255,255,255,.12)';ctx.fill();rr(BD.x1-8,ty,6,th,3);ctx.fillStyle='rgba(255,255,255,.6)';ctx.fill();ctx.restore();
    if(GM.sy<g.maxSy-4&&GM.state==='play'){ctx.save();rr(W/2-74,BD.y1-26,148,24,12);ctx.fillStyle='rgba(10,10,40,.75)';ctx.fill();ctx.restore();label(tr('▼ 下面还有，往上划','▼ More below, swipe up'),W/2,BD.y1-14,12.5,'#fff','normal',null,140)}}
  if(GM.overT>0){ctx.save();ctx.globalAlpha=Math.min(1,GM.overT/0.3);rr(W/2-150,BD.y0+(BD.y1-BD.y0)/2-28,300,56,20);ctx.fillStyle='rgba(20,16,60,.9)';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#ff9cc2';ctx.stroke();
    label(tr('没有能消的了','No more pairs'),W/2,BD.y0+(BD.y1-BD.y0)/2,22,'#fff',null,null,280);ctx.restore()}
  if(GM.win)drawWin(t);
}
function drawWin(t){const wt=GM.win.t;
  if(wt>0.2){const a=Math.min(1,(wt-0.2)/0.3),y=BD.y0+(BD.y1-BD.y0)*0.42;ctx.save();ctx.globalAlpha=a;rr(W/2-150,y-30,300,60,24);ctx.fillStyle='rgba(20,16,60,.9)';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#ffe36e';ctx.stroke();
    label(tr('🎉 全部消光了！','🎉 All cleared!'),W/2,y+1,24,'#ffe36e',null,null,280);ctx.restore()}}
function sidePanel(x,y,w,h,title){ctx.save();rr(x,y,w,h,18);ctx.fillStyle='rgba(10,10,40,.38)';ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle='rgba(225,225,255,.3)';ctx.stroke();ctx.restore();
  label(title,x+w/2,y+23,15,'#ffe36e',null,null,w-20)}
function drawSides(){
  const MG=OX/S,y0=-OY/S,h0=SH/S;if(MG<60)return;
  ctx.fillStyle='rgba(10,10,40,.22)';ctx.fillRect(-MG,y0,MG,h0);ctx.fillRect(W,y0,MG,h0);
  ctx.fillStyle='rgba(225,225,255,.35)';ctx.fillRect(-3,y0,3,h0);ctx.fillRect(W,y0,3,h0);
  if(MG<215)return;
  const pw=184,py=86,s=stat();let x=-pw-24;
  const panel=(x,y,title,rows)=>{const h=46+rows.length*30+8;sidePanel(x,y,pw,h,title);
    rows.forEach((r,i)=>{const cy=y+56+i*30;label(r[0],x+14,cy,13,'rgba(255,255,255,.85)','normal','left',pw-90);label(r[1],x+pw-14,cy,14,'#fff',null,'right',84)});return y+h+14};
  let y=panel(x,py,tr('成绩','Records'),[[tr('过到','Reached'),save.lvl?tr('第 '+save.lvl+' 关','#'+save.lvl):'—'],[tr('三星','3 stars'),String(s.win3)],[tr('每日挑战','Daily'),String(s.dailyWins)],[tr('星星','Stars'),String(save.coins)]]);
  if(GM.L&&GM.state!=='menu'&&GM.state!=='rec'&&GM.state!=='levels'){const bt=GM.mode==='level'&&!GM.chal?save.bt[GM.lvl]:0;
    panel(x,y,GM.mode==='daily'?tr('每日挑战','Daily Challenge'):tr('这一关','This puzzle'),[[tr('还剩','Left'),String(left(GM.b))],[tr('消了','Pairs'),String(GM.pr)],[tr('加一批','Refills'),tr('剩 '+GM.al+' 次',GM.al+' left')],[tr('用时','Time'),mmss(GM.t)],[tr('我最快','My best'),bt?mmss(bt):'—']])}
  x=W+24;
  const tips=[tr('点两个数：','Tap two numbers:'),tr('一样的，或者','equal, or adding'),tr('加起来是 10','up to 10'),tr('颜色一样就能凑','Same colour = a pair'),tr('要挨着（横竖斜）','They must touch'),tr('隔着空格也行','Gaps in between are OK'),tr('行尾接下一行开头','Row end links to next row'),tr('没得消就「加一批」','Stuck? Tap Refill'),tr('全部消光就过关','Clear all to win')];
  if(PF.desktop)tips.push(tr('方向键挪黄框','Arrows move the frame'),tr('空格 / 回车 选中','Space / Enter: pick'),tr('N 加一批 · Z 撤回','N refill · Z undo'),tr('H 提示 · Esc 暂停','H hint · Esc pause'));
  const tg=Math.round(26*KB),th=46+tips.length*tg+8;
  sidePanel(x,py,pw,th,tr('玩法','How to play'));
  tips.forEach((q,i)=>label(q,x+14,py+54+i*tg,13,'#fff','normal','left',pw-28));
}
let txN=0;
function textSp(str,size,col){const q=SQ(),k='x'+str+'|'+size+'|'+col+'|'+q;if(sprites[k])return sprites[k];
  if(++txN>40){txN=0;for(const key in sprites)if(key[0]==='x')delete sprites[key]}
  const g0=PF.createCanvas().getContext('2d');g0.font=F(TS2(size));const tw=Math.min(W-16,g0.measureText(str).width),pad=size*0.3,w=tw+pad*2,h=size*1.6;
  const c=PF.createCanvas();c.width=Math.ceil(w*q);c.height=Math.ceil(h*q);const g=c.getContext('2d');g.scale(q,q);
  g.font=F(TS2(size));g.textAlign='center';g.textBaseline='middle';g.lineJoin='round';g.lineWidth=Math.max(3,size*0.18);g.strokeStyle='rgba(20,20,60,.85)';g.strokeText(str,w/2,h/2,W-16);g.fillStyle=col;g.fillText(str,w/2,h/2,W-16);
  c.w0=w;c.h0=h;return sprites[k]=c}
function drawFx(){
  for(const p of parts){const k=p.life/p.max;ctx.globalAlpha=Math.max(0,1-k);
    const z=p.size*(1-k*0.6);ctx.fillStyle=p.col;ctx.fillRect(p.x-z,p.y-z,z*2,z*2)}
  ctx.globalAlpha=1;
  for(const f of texts){const k=f.life/f.max;
    const s=f.big?(k<0.12?0.4+k/0.12*0.75:k<0.2?1.15-(k-0.12)*1.9:1):1,sp=textSp(f.str,f.size,f.col),w=sp.w0*s,h=sp.h0*s;
    ctx.globalAlpha=f.big?(k>0.8?(1-k)*5:1):Math.max(0,1-k*k);ctx.drawImage(sp,f.x-w/2,f.y-(f.big?k*10:k*46)-h/2,w,h);ctx.globalAlpha=1}
}
// 顶上：暂停、第几关、星星；下面一条：还剩几个数、消了几对、星星（按加一批用了几次）、用时
function drawHud(t){
  button('pause',12,10,42,42,'⏸',{ghost:true,size:17,fn:pause});
  txt(GM.mode==='daily'?tr('每日挑战','Daily Challenge'):GM.chal?tr('好友挑战 · 第 '+GM.lvl+' 关','Challenge · #'+GM.lvl):tr('第 '+GM.lvl+' 关','Level '+GM.lvl),W/2,30,GM.chal?21:25,'#fff');
  const s=String(save.coins);ctx.font=F(15);const sw=Math.max(64,ctx.measureText(s).width+44);
  ctx.save();rr(W-12-sw,12,sw,36,18);ctx.fillStyle='rgba(10,10,40,.4)';ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle='rgba(255,255,255,.35)';ctx.stroke();ctx.restore();
  drawEmo('⭐',W-12-sw+20,30,16);label(s,W-12-sw/2+9,31,15,'#fff');
  const y=TOP-20;
  ctx.save();rr(10,y-15,W-20,30,15);ctx.fillStyle='rgba(10,10,40,.42)';ctx.fill();ctx.restore();
  label(tr('还剩 '+left(GM.b)+' 个',left(GM.b)+' left'),20,y+1,15,'#ffe9a8',null,'left',120);
  label(tr('消了 '+GM.pr+' 对',GM.pr+' pairs'),W*0.44,y+1,14,'#fff',null,null,110);
  const st=starsFor(GM.au);
  label(GM.chal?tr('好友 '+mmss(GM.chal.sec),'Friend '+mmss(GM.chal.sec)):'★'.repeat(st)+'☆'.repeat(3-st),W-70,y+1,14,'#ffe36e','normal','right',90);
  label(mmss(GM.t),W-20,y+1,14,'rgba(255,255,255,.88)','normal','right');
}
// 下面一排：撤回、提示、加一批（大、绿色）、重来（右上角写着还有几个 / 价格 / 📺）
function costBadge(free,price){return free>0?{t:String(free),c:'#ff5d6c'}:save.coins>=price?{t:'⭐'+price,c:'#ffb02e',tc:'#5a3200'}:{t:FREE?'⭐'+price:'📺',c:FREE?'#9aa7b5':'#ffb02e'}}
function drawControls(t){
  const r1=toolRect('undo'),r2=toolRect('hint'),r3=toolRect('add'),r4=toolRect('restart'),ask=GM.askT>0;
  button('tUndo',r1.x,r1.y,r1.w,r1.h,tr('撤回','Undo'),{icon:'↩️',r:16,style:'prop',border:true,lsz:15,dim:!GM.hist.length,badge:GM.hist.length?costBadge(GM.uf,UNDO_PRICE):null,fn:()=>undo()});
  button('tHint',r2.x,r2.y,r2.w,r2.h,tr('提示','Hint'),{icon:'💡',r:16,style:'prop',border:true,lsz:15,badge:costBadge(GM.hf,HINT_PRICE),fn:hint});
  button('tAdd',r3.x,r3.y,r3.w,r3.h,tr('加一批','Refill'),{icon:'➕',r:16,style:'green',border:true,lsz:16,dim:GM.al<=0,glow:GM.stuck&&GM.al>0?0.5+0.5*Math.sin(t*6):0,badge:{t:String(GM.al),c:GM.al>0?'#ff5d6c':'#9aa7b5'},fn:addMore});
  button('tRestart',r4.x,r4.y,r4.w,r4.h,ask?tr('再点一次','Tap again'):tr('重来','Restart'),{icon:'🔄',r:16,style:ask?'pink':'prop',border:true,lsz:15,fn:()=>{if((GM.moves>=8||GM.t>=30)&&!(GM.askT>0)){GM.askT=3;return}GM.askT=0;restart()}});
}
const WRAP={};let wrapN=0;
function wrapLines(lines,size,maxW){const key=lines.join('|')+'|'+size+'|'+maxW+'|'+KB;if(WRAP[key])return WRAP[key];if(++wrapN>60){wrapN=0;for(const k in WRAP)delete WRAP[k]}
  ctx.font=F(TS2(size),'normal');const o=[];WRAP[key]=o;
  for(const s of lines){let cur='';for(const ch of s.match(/[⺀-鿿＀-￯]|[^\s⺀-鿿＀-￯]+|\s+/g)||[]){const t=cur+ch;if(ctx.measureText(t).width>maxW&&cur.trim()&&!/^[，。：；、！？）」』,.!?:;)]/.test(ch)){const ob=cur.trim().length>1&&/[「『（(]$/.test(cur.trim())?cur.trim().slice(-1):'';o.push(ob?cur.trim().slice(0,-1):cur.trim());cur=ob+(ch.trim()?ch:'')}else cur=t}if(cur.trim())o.push(cur.trim())}return o}
function drawTipBox(lines,col,alpha){if(GM.toast&&GM.state==='play')return;const y=tipY(),room=H-6-y;let size=17,lw,lh;
  for(;;){lw=wrapLines(lines,size,W-52);lh=Math.round(size*1.34);if(lw.length*lh+12<=room||size<=14)break;size-=1}
  const h=Math.min(room,lw.length*lh+12);ctx.save();if(alpha!=null)ctx.globalAlpha=alpha;
  rr(14,y,W-28,h,14);ctx.fillStyle='rgba(12,10,44,.75)';ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle=col||'rgba(255,230,150,.6)';ctx.stroke();
  lw.forEach((l,i)=>label(l,W/2,y+6+lh/2+i*lh,size,'#fff','normal',null,W-44));ctx.restore()}
function drawTip(){const T=GM.tip;if(!T||GM.state!=='play')return;
  drawTipBox(T.lines,null,T.t<0.25?T.t/0.25:T.t>T.max-0.5?Math.max(0,(T.max-T.t)/0.5):1)}
// 新手引导（第 1 关前 3 对）：手指先点一个、再点和它凑的那个，下面写着规则
function tutOn(){return !save.tut&&GM.state==='play'&&GM.mode==='level'&&GM.lvl===1&&!GM.chal&&canPlay()&&GM.pr<3}
function tutPair(){const M=moves(GM.b);return M.find(m=>m[1]===m[0]+1)||M[0]||null}
function drawTut(t){
  if(!tutOn())return;const m=tutPair();if(!m)return;
  const tg=GM.sel===m[0]?m[1]:GM.sel===m[1]?m[0]:GM.sel>=0?-1:m[0];
  const g=geo();for(const i of[m[0],m[1]]){const r=cellRect(i,g);ctx.save();ctx.lineWidth=3;ctx.strokeStyle='rgba(255,227,110,'+(0.55+0.45*Math.sin(t*5))+')';rr(r.x-1,r.y-2,r.w+2,r.h+2,10);ctx.stroke();ctx.restore()}
  if(tg>=0){const r=cellRect(tg,g),e=(t*1.2)%1;drawEmo('👆',r.x+r.w/2+8,r.y+r.h/2+24+(e<0.5?e*10:(1-e)*10),40)}
  const a=GM.b[m[0]],b=GM.b[m[1]];
  drawTipBox([GM.pr===0?tr('点两个数，'+(a===b?'一样的（'+a+' 和 '+b+'）':'加起来是 10 的（'+a+' + '+b+' = 10）')+'就消掉。颜色一样的两个数就能凑',(a===b?'Tap two equal numbers ('+a+' and '+b+')':'Tap two numbers that add up to 10 ('+a+' + '+b+')')+' to clear them. Same colour = a pair'):
    tr('它们要挨着：横、竖、斜都行。一行最后一个和下一行第一个也算挨着','They must touch: across, down or diagonally. The end of a row touches the start of the next')],'#ffd166');
}
/* 好友排行榜：只有微信版会传进来 PF.rank */
function rankUp(){try{const n=save.lvl;if(PF.rank&&n>0)PF.rank.submit(n)}catch(e){}}
function openRank(){if(!PF.rank)return;GM.state='rank';try{PF.rank.show(tr(" 关"," levels"))}catch(e){}}
function drawRank(){
  dim(0.6);const x=(W-360)/2,y=Math.max(8,(H-600)/2);card(x,y,360,600);
  label(tr('好友排行榜','Friends Ranking'),W/2,y+38,28,'#fff','900');label(tr("比比谁过的关多","Who has cleared the most?"),W/2,y+70,14,'rgba(255,255,255,.85)','normal');
  try{const c=PF.rank.canvas();if(c)ctx.drawImage(c,x+10,y+90,340,440)}catch(e){}
  button('rClose',(W-200)/2,y+542,200,44,tr('关闭','Close'),{ghost:true,size:16,fn:goMenu});
}
/* ================= 选关：每页 20 关 ================= */
function openLevels(){GM.state='levels';GM.page=Math.floor(Math.max(0,Math.min(save.lvl,maxLv()-1))/20)}
const maxLv=()=>Math.max(NLV,Math.ceil((save.lvl+1)/20)*20);
function drawLevels(){
  const top=Math.max(8,(H-700)/2),pages=Math.ceil(maxLv()/20),pg=Math.max(0,Math.min(pages-1,GM.page));GM.page=pg;
  txt(tr('选关','Levels'),W/2,top+30,28,'#fff');label(tr('过了 '+save.lvl+' 关 · 三星 '+stat().win3+' · 第 '+(pg+1)+' / '+pages+' 页','Cleared '+save.lvl+' · 3-star '+stat().win3+' · page '+(pg+1)+' / '+pages),W/2,top+60,14,'rgba(255,255,255,.85)','normal');
  const cw=(W-24-3*10)/4,ch=Math.max(84,Math.min(108,Math.floor((H-top-80-66)/5)-8));
  for(let i=0;i<20;i++){const n=pg*20+i+1,x=12+(i%4)*(cw+10),y=top+80+Math.floor(i/4)*(ch+8),open=n<=save.lvl+1,done=!!save.best[n],cur=n===save.lvl+1;
    ctx.save();if(!open)ctx.globalAlpha=0.45;rr(x,y,cw,ch,14);ctx.fillStyle=cur?'rgba(255,227,110,.28)':'rgba(10,10,40,.35)';ctx.fill();ctx.lineWidth=cur?3:1.5;ctx.strokeStyle=cur?'#ffe36e':'rgba(255,255,255,.3)';ctx.stroke();
    // 一格米白色的数字块写关数
    const tw=Math.min(cw-24,ch-40),tx=x+cw/2-tw/2,ty=y+8;ctx.fillStyle=TILE_D;rr(tx,ty+3,tw,tw*0.8,12);ctx.fill();ctx.fillStyle=TILE;rr(tx,ty,tw,tw*0.8,12);ctx.fill();
    label(String(n),x+cw/2,ty+tw*0.4,n>99?20:26,DC[((n-1)%9)+1],null,null,tw-6);
    if(done){const st=save.best[n]||0;label('★'.repeat(st)+'☆'.repeat(3-st),x+cw/2,y+ch-16,15,'#ffe36e','normal')}
    else if(!open)drawEmo('🔒',x+cw/2,y+ch-17,16);
    else if(cur)label(tr('下一关','Next'),x+cw/2,y+ch-16,14,'#ffe36e');
    ctx.restore();
    if(open)UI.push({id:'lv'+n,x,y,w:cw,h:ch,fn:()=>startGame('level',n)})}
  const by=Math.min(H-56,top+80+5*(ch+8)+4);
  button('lPrev',12,by,112,48,tr('‹ 上一页','‹ Prev'),{ghost:true,size:16,dim:pg<=0,fn:()=>{if(GM.page>0)GM.page--}});
  button('lBack',134,by,152,48,tr('返回主页','Back'),{style:'blue',size:17,fn:goMenu});
  button('lNext',W-124,by,112,48,tr('下一页 ›','Next ›'),{ghost:true,size:16,dim:pg>=pages-1,fn:()=>{if(GM.page<pages-1)GM.page++}});
}
/* ================= 我的记录 ================= */
function openRec(){GM.state='rec'}
function drawRec(){
  const s=stat(),top=Math.max(10,(H-660)/2);
  txt(tr('我的记录','My Records'),W/2,top+34,28,'#fff');
  const x=22,w=W-44;let y=top+70;
  const big=[[String(save.lvl),tr('过的关','Cleared')],[String(s.win3),tr('三星','3 stars')],[String(s.dailyWins),tr('每日挑战','Daily')]];
  ctx.save();rr(x,y,w,96,18);ctx.fillStyle='rgba(10,10,40,.4)';ctx.fill();ctx.restore();
  big.forEach((b,i)=>{const cx=x+w*(i+0.5)/3;label(b[0],cx,y+40,30,'#ffe36e','900');label(b[1],cx,y+74,14,'rgba(255,255,255,.9)','normal')});
  y+=112;
  let tsum=0,tn=0;for(const k in save.bt){tsum+=save.bt[k];tn++}
  const rows=[[tr('过关次数','Wins'),String(s.wins)],[tr('平均每关用时','Average time'),tn?mmss(tsum/tn):'—'],[tr('一共消掉几对','Pairs cleared'),String(s.pairs)],[tr('凑十 / 一样','Make-10 / equal'),s.tens+' / '+s.sames],[tr('收起的行','Rows cleared'),String(s.rows)],[tr('加一批 / 提示','Refills / hints'),s.adds+' / '+s.hints],[tr('来玩了几天','Days played'),String(s.days.length)]];
  ctx.save();rr(x,y,w,16+rows.length*40,18);ctx.fillStyle='rgba(10,10,40,.4)';ctx.fill();ctx.restore();
  rows.forEach((r,i)=>{const cy=y+28+i*40;label(r[0],x+18,cy,16,'rgba(255,255,255,.9)','normal','left',w*0.6);label(r[1],x+w-18,cy,18,'#fff',null,'right',w*0.35)});
  y+=16+rows.length*40+18;
  button('rBack',(W-200)/2,Math.min(y,H-56),200,46,tr('返回主页','Back'),{ghost:true,size:17,fn:goMenu});
}
// 主页：一小块盘面（亮着一对 3 和 7）轻轻晃（缓存贴图）
function menuArt(){const q=SQ(),k='menuArt|'+q;if(sprites[k])return sprites[k];const z=230,hh=150,P=12,c=PF.createCanvas();c.width=Math.ceil((z+P*2)*q);c.height=Math.ceil((hh+P*2)*q);const g=c.getContext('2d');g.scale(q,q);
  g.fillStyle='rgba(10,10,40,.38)';rrp(g,P,P,z,hh,22);g.fill();paintMini(g,P+10,P+8,z-20,hh-16);c.w0=z+P*2;c.h0=hh+P*2;return sprites[k]=c}
function drawMenu(t){
  const top=Math.max(10,(H-700)/2),cx=W/2,cy=top+136;
  {const a=menuArt();ctx.save();ctx.translate(cx,cy+Math.sin(t*1.2)*4);ctx.rotate(-0.02+Math.sin(t*0.7)*0.01);ctx.drawImage(a,-a.w0/2,-a.h0/2,a.w0,a.h0);ctx.restore()}
  label('3 + 7 = 10',cx,top+232,18,'#ffe36e');
  const title=NAME();
  ctx.save();ctx.font=F(ZH?50:46,'900');ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle='rgba(10,10,40,.55)';ctx.fillText(title,W/2,top+290+4,W-24);
  const tg=ctx.createLinearGradient(0,top+266,0,top+316);tg.addColorStop(0,'#fffef0');tg.addColorStop(0.55,'#fff2a8');tg.addColorStop(1,'#ffcf4d');
  ctx.fillStyle=tg;ctx.fillText(title,W/2,top+290,W-24);ctx.restore();
  txt(tr('一样的、凑成 10 的两个数，点一下就消掉','Match equal numbers or pairs that make 10'),W/2,top+334,16,'#fff');
  button('mLang',12,14,64,34,ZH?'EN':'中文',{ghost:true,size:14,fn:()=>{save.lang=ZH?'en':'zh';persist();applyLang()}});
  {const gi=giftInfo();if(!gi.claimed)button('mGift',W-124,14,112,34,'🎁 ⭐+'+gi.amt,{style:'green',size:15,fn:claimGift});
    else label(tr('明天礼包 ⭐+','Tomorrow ⭐+')+gi.amt,W-14,31,13,'rgba(255,255,255,.85)','normal','right')}
  drawEmo('⭐',W/2-14,31,15);label(String(save.coins),W/2+2,31,15,'#fff',null,'left');
  const bx2=(W-280)/2,nl=Math.min(99999,save.lvl+1),c=save.cur;
  if(pendChal){const ch=pendChal;button('mPlay',bx2,top+362,280,64,tr('🏆 好友挑战 · 第 '+ch.lvl+' 关','🏆 Friend challenge · #'+ch.lvl),{size:21,sub:tr('同一关，好友用了 '+mmss(ch.sec)+'，你能更快吗？','Same puzzle. Beat '+mmss(ch.sec)+'!'),fn:()=>{pendChal=null;chalSeen[ch.id]=1;startGame('level',ch.lvl,ch)}})}
  else if(c&&c.k==='L'+nl)button('mPlay',bx2,top+362,280,64,tr('继续 · 第 '+nl+' 关','Continue · #'+nl),{size:23,sub:tr('还剩 '+left(c.b)+' 个数 · 加一批剩 '+c.al+' 次',left(c.b)+' left · '+c.al+' refills'),fn:()=>startGame('level',nl)});
  else button('mPlay',bx2,top+362,280,64,tr('开始 · 第 '+nl+' 关','Play · Level '+nl),{size:23,sub:nl===1?tr('先教你怎么玩','A quick tutorial first'):tr('消光盘面就过关','Clear the board to win'),fn:()=>startGame('level',nl)});
  const dd=save.daily.d===todayStr()&&save.daily.done,dc=save.curD&&save.curD.k==='D'+todayStr();
  button('mLevels',bx2,top+438,136,54,tr('🔢 选关','🔢 Levels'),{style:'green',size:19,fn:openLevels});
  button('mRec',bx2+144,top+438,136,54,tr('📊 记录','📊 Records'),{style:'green',size:19,fn:openRec});
  button('mDaily',bx2,top+504,280,58,dc?tr('继续每日挑战','Continue Daily'):tr('每日挑战','Daily Challenge'),{style:'blue',size:21,sub:dd?tr('今天已完成 ✓ 更快再 ⭐+5','Done today ✓ Faster: ⭐+5'):tr('全世界同一关 · 消光 ⭐+30','Same puzzle for all · ⭐+30'),fn:()=>startGame('daily')});
  let y=top+578;
  if(BETA){button('mFeedback',(W-200)/2,y,200,40,tr('📋 复制内测数据','📋 Copy beta data'),{ghost:true,size:15,fn:()=>{PF.copy(feedbackText(),()=>toast(tr('已复制！请粘贴发给开发者，谢谢 🙏','Copied! Please paste it to the developer. Thanks 🙏')))}});y+=50}
  if(PF.rank)button('mRank',(W-200)/2,y,200,40,tr('🏆 好友排行榜','🏆 Friends Ranking'),{ghost:true,size:15,fn:openRank});
  label(VER+(BETA?tr(' 内测版',' beta'):''),W-12,H-12,12,'rgba(255,255,255,.6)','normal','right');
}
function drawPause(){
  dim(0.6);const ch=372,y=(H-ch)/2,x=(W-330)/2,bx=(W-250)/2;
  card(x,y,330,ch);label(tr('暂停','Paused'),W/2,y+40,30,'#fff','900');
  label(tr('还剩 '+left(GM.b)+' 个数 · 加一批剩 '+GM.al+' 次',left(GM.b)+' numbers left · '+GM.al+' refills'),W/2,y+74,14,'rgba(255,255,255,.9)','normal',null,300);
  button('pResume',bx,y+96,250,52,tr('继续','Resume'),{fn:resume});
  const ask=GM.askT>0;
  button('pRestart',bx,y+160,250,52,ask?tr('再点一次：确定重来','Tap again to restart'):tr('重来这一关','Restart puzzle'),{style:ask?'pink':'blue',fn:()=>{if((GM.moves>=8||GM.t>=30)&&!(GM.askT>0)){GM.askT=3;return}GM.askT=0;restart()}});
  button('pMute',bx,y+226,250,42,save.mute?tr('🔇 音效：关','🔇 Sound: off'):tr('🔊 音效：开','🔊 Sound: on'),{ghost:true,size:16,fn:()=>{save.mute=!save.mute;persist()}});
  const askH=GM.askH>0;
  button('pHome',bx,y+280,250,42,askH?tr('再点一次：不保存，回主页','Tap again: leave without saving'):GM.chal?tr('返回主页（好友挑战不保存）','Main menu (not saved)'):!savable()?tr('返回主页（重玩的关不保存）','Main menu (replays are not saved)'):tr('返回主页（进度会保存）','Main menu (progress saved)'),askH?{style:'pink',size:16,fn:leaveHome}:{ghost:true,size:16,fn:leaveHome});
}
function drawEnd(){
  const E=GM.end;
  const btns=[];
  if(E.fail){
    if(E.canRevive)btns.push(['eRevive',adLab(tr('📺 看广告 · 再给一次「加一批」','📺 Watch ad · one more refill')),{style:'green',size:17,fn:()=>showAd('revive',revive)}]);
    if(E.canUndo&&GM.hist.length){const c=undoCost();btns.push(['eUndo',c==='free'?tr('撤回一下（免费）','Undo (free)'):c==='coins'?tr('撤回一下（⭐'+UNDO_PRICE+'）','Undo (⭐'+UNDO_PRICE+')'):adLab(tr('📺 看广告 · 撤回一下','📺 Watch ad · undo')),{ghost:true,size:16,fn:()=>undo(true)}])}
    btns.push(['eRetry',tr('重来这一关','Try again'),{style:'blue',size:18,fn:()=>{GM.end=null;GM.state='play';stat().restarts++;resetBoard(GM.L);persist();intro()}}]);
    btns.push(['eHome',tr('返回主页','Main menu'),{ghost:true,size:16,fn:goMenu}]);
    let bh=0;btns.forEach(b=>bh+=(b[2].ghost?42:52)+10);
    const ch=178+bh,x=(W-340)/2,y=Math.max(8,(H-ch)/2);card(x,y,340,ch);let cy=y+40;
    label(E.title,W/2,cy,30,'#fff','900',null,310);cy+=40;
    label(tr('还剩 '+E.left+' 个数，「加一批」也用完了','Still '+E.left+' numbers left and no refills'),W/2,cy,15,'rgba(255,255,255,.9)','normal',null,310);cy+=28;
    label(E.canRevive?tr('再加一批，说不定就能消光','One more refill might do it'):tr('换个顺序消，先消能让一整行收起来的','Try clearing whole rows first'),W/2,cy,14,'#ffe36e','normal',null,310);cy+=26;
    label(tr('消了 '+GM.pr+' 对 · 用时 '+mmss(GM.t),GM.pr+' pairs · '+mmss(GM.t)),W/2,cy,14,'rgba(255,255,255,.8)','normal',null,310);cy+=40;
    btns.forEach(b=>{const h=b[2].ghost?42:52;button(b[0],(W-280)/2,cy,280,h,b[1],b[2]);cy+=h+10});
    return}
  if(E.next)btns.push(['eNext',tr('下一关 ▶','Next level ▶'),{fn:()=>startGame('level',GM.lvl+1)}]);
  else if(GM.chal||GM.mode==='daily')btns.push(['eNext',tr('回到我的进度 · 第 '+(save.lvl+1)+' 关 ▶','My levels · #'+(save.lvl+1)+' ▶'),{fn:()=>startGame('level',save.lvl+1)}]);
  if(E.dbl)btns.push(['eDouble',adLab(tr('📺 看广告 · 星星翻倍（+'+E.earn+'）','📺 Watch ad · 2× stars (+'+E.earn+')')),{ghost:true,size:15,fn:()=>showAd('double',()=>{if(!E.dbl)return;save.coins+=E.earn;E.earn*=2;E.dbl=false;persist();toast(tr('获得 ⭐'+E.earn/2+'！','Got ⭐'+E.earn/2+'!'))})}]);
  if(E.stars<3&&GM.mode==='level'&&!GM.chal)btns.push(['eAgain',tr('再玩一次（争取三颗星）','Try again for 3 stars'),{ghost:true,size:15,fn:()=>startGame('level',GM.lvl)}]);
  btns.push(['eShare',GM.mode==='level'?tr('📣 发给好友挑战这一关','📣 Challenge a friend'):tr('📣 分享成绩','📣 Share result'),{ghost:true,size:16,fn:()=>{const s=shareInfo();PF.share(s,()=>toast(tr('成绩已复制，快去发给好友吧！','Copied! Send it to your friends!')))}}]);
  btns.push(['eHome',tr('返回主页','Main menu'),{ghost:true,size:16,fn:goMenu}]);
  let bh=0;btns.forEach(b=>bh+=(b[2].ghost?42:52)+10);
  const head=214,ch=head+bh+12,x=(W-340)/2,y=Math.max(8,(H-ch)/2);
  card(x,y,340,ch);let cy=y+36;
  label(E.title,W/2,cy,30,'#fff','900',null,310);cy+=30;
  label(GM.mode==='daily'?tr('每日挑战','Daily Challenge'):GM.chal?tr('好友挑战 · 第 '+GM.lvl+' 关（不影响你的进度）','Friend challenge · #'+GM.lvl+' (progress kept)'):tr('第 '+GM.lvl+' 关','Level '+GM.lvl),W/2,cy,15,'rgba(255,255,255,.88)','normal','center',310);cy+=14;
  for(let i=0;i<3;i++)drawEmo('⭐',W/2+(i-1)*50,cy+18-(i===1?4:0),i===1?38:30,0,i<E.stars?1:0.22);cy+=44;
  const cols=[[mmss(E.sec),tr('用时','Time')],[String(E.au),tr('加一批','Refills')],['+'+E.earn,tr('⭐ 星星','⭐ Stars')]];
  cols.forEach((c,i)=>{const cx=x+65+i*105;label(c[0],cx,cy+8,22,i===0&&E.rec?'#ffe36e':'#fff',null,null,100);label(c[1],cx,cy+31,13,'rgba(255,255,255,.9)','normal',null,100)});
  cy+=60;
  label(GM.chal?(E.beat?tr('比好友（'+mmss(E.chalSec)+'）快！','Faster than your friend ('+mmss(E.chalSec)+')!'):tr('好友用了 '+mmss(E.chalSec)+'，再试一次？','Your friend took '+mmss(E.chalSec)+'. Try again?')):
    E.stars<3?tr('加一批用 0–1 次就是 3 颗星','Use 0–1 refills for 3 stars'):E.rec?tr('新纪录！这一关最快 '+mmss(E.bt),'New best time: '+mmss(E.bt)):E.bt?tr('这一关最快 '+mmss(E.bt),'Best time '+mmss(E.bt)):tr('三颗星，了不起！','Three stars. Great!'),W/2,cy,14,E.rec||E.beat?'#ffe36e':'rgba(255,255,255,.85)','normal',null,316);cy+=24;
  btns.forEach(b=>{const h=b[2].ghost?42:52;button(b[0],(W-280)/2,cy,280,h,b[1],b[2]);cy+=h+10});
}
function drawAd(){
  const a=GM.ad;ctx.fillStyle='rgba(0,0,0,.88)';ctx.fillRect(-OX/S,-OY/S,SW/S,SH/S);
  if(!a.sim){if(a.t>8){closeAd(false,true);return}label(tr('广告加载中…','Loading ad…'),W/2,H/2,16,'rgba(255,255,255,.8)','normal');return}
  const left0=Math.max(0,AD_WAIT-a.t),cy=H*0.36;
  label(BETA?tr('— 广告位 —','— Ad slot —'):tr('— 福利 —','— Bonus —'),W/2,cy-90,14,'rgba(255,255,255,.6)','normal');
  ctx.beginPath();ctx.arc(W/2,cy,52,0,Math.PI*2);ctx.lineWidth=6;ctx.strokeStyle='rgba(255,255,255,.25)';ctx.stroke();
  ctx.beginPath();ctx.arc(W/2,cy,52,-Math.PI/2,-Math.PI/2+Math.PI*2*Math.min(1,a.t/AD_WAIT));ctx.strokeStyle='#ffb347';ctx.stroke();
  label(left0>0?String(Math.ceil(left0)):'✓',W/2,cy+2,44,'#fff','900');
  if(BETA){
    label(tr('内测期间免费','Free during beta'),W/2,cy+88,16,'#fff');
    label(tr('正式版这里会播放约 15 秒的视频广告','The full game shows a ~15s video ad here'),W/2,cy+116,14,'rgba(255,255,255,.85)','normal');
    label(tr('看完即可领取奖励','Watch it to claim the reward'),W/2,cy+138,14,'rgba(255,255,255,.85)','normal');
  }else label(tr('本次免费领取奖励','This reward is free'),W/2,cy+100,16,'#fff');
  ctx.save();if(left0>0)ctx.globalAlpha=0.4;
  button('adOk',(W-250)/2,cy+176,250,52,tr('领取奖励','Claim reward'),{fn:()=>{if(GM.ad&&GM.ad.t>=AD_WAIT)closeAd(true)}});ctx.restore();
  button('adNo',(W-160)/2,cy+244,160,42,tr('不要了','No thanks'),{ghost:true,size:16,fn:()=>closeAd(false)});
}
function drawToast(dt){
  const T=GM.toast;if(!T)return;T.t+=dt;if(T.t>2.8){GM.toast=null;return}
  const lines=T.s.split('\n'),a=T.t<0.2?T.t/0.2:T.t>2.5?(2.8-T.t)/0.3:1;
  ctx.font=F(16,'normal');let mw=0;lines.forEach(l=>mw=Math.max(mw,ctx.measureText(l).width));
  const w=Math.min(400,mw+36),h=lines.length*23+18,y=GM.state==='play'?tipY():H-100-h;
  ctx.save();ctx.globalAlpha=a;rr((W-w)/2,y,w,h,18);ctx.fillStyle='rgba(0,0,0,.82)';ctx.fill();
  lines.forEach((l,i)=>label(l,W/2,y+20+i*23,16,'#fff','normal',null,w-20));ctx.restore();
}

/* ================= 暂停 / 返回 ================= */
// 暂停里的「返回主页」、安卓返回键：好友挑战回主页不保存，玩了 30 秒以上第一次只问一下，3 秒内再按才真的回去
function askHome(){if(GM.askH>0||!(!savable()&&GM.t>=30)){GM.askH=0;return true}GM.askH=3;GM.askT=0;return false}
function leaveHome(){if(askHome())goMenu()}
function pause(){GM.askH=0;touchId=null;press=null;GM.askT=0;GM.drag=null;if(GM.state!=='play'||GM.win)return;GM.state='pause';saveCur();persist()}
function resume(){GM.askH=0;GM.askT=0;if(GM.state==='pause')GM.state='play'}
function back(){
  if(GM.state==='rank'||GM.state==='rec'||GM.state==='levels'){goMenu();return true}
  if(GM.state==='ad'){closeAd(false);return true}
  if(GM.state==='play'){pause();return true}
  if(GM.state==='pause'){leaveHome();return true}
  if(GM.state==='end'){goMenu();return true}
  return false;
}
/* ================= 输入 ================= */
const toL=(x,y)=>({x:(x-OX)/S,y:(y-OY)/S});
const inR=(b,p)=>p.x>=b.x-4&&p.x<=b.x+b.w+4&&p.y>=b.y-4&&p.y<=b.y+b.h+8;
let touchId=null;
function hitUI(p){for(let i=UI.length-1;i>=0;i--)if(inR(UI[i],p))return UI[i];return null}
PF.onTouch({
  start(id,x,y){
    ac();touchId=id;press=null;GM.drag=null;
    const p=toL(x,y),b=hitUI(p);
    if(b){press={b,inside:true};return}
    if(GM.win){finish();return}
    if(GM.state!=='play'||!GM.L)return;
    if(p.x>=BD.x0&&p.x<=BD.x1&&p.y>=BD.y0&&p.y<=BD.y1)GM.drag={x0:p.x,y0:p.y,sy0:GM.sy,scroll:false,cell:cellAt(p.x,p.y)};
  },
  move(id,x,y){if(id!==touchId)return;const p=toL(x,y);if(press){press.inside=inR(press.b,p);return}
    const d=GM.drag;if(!d)return;const g=geo();
    if(!d.scroll&&Math.abs(p.y-d.y0)>12&&g.maxSy>0)d.scroll=true;
    if(d.scroll){GM.syT=null;GM.sy=Math.max(0,Math.min(g.maxSy,d.sy0-(p.y-d.y0)))}},
  end(id,x,y){
    if(id!==touchId)return;touchId=null;const p=toL(x,y);
    if(press){const b=press.b;press=null;if(inR(b,p)&&b.fn){if(!b.quiet)sClick();b.fn()}return}
    const d=GM.drag;GM.drag=null;if(!d||d.scroll)return;
    // 点一下：按下去的那一格算数（手指挪出去一点也算）
    const i=d.cell;if(i>=0&&i<GM.b.length){GM.kc=-1;tapCell(i)}
  },
  cancel(id){if(id!==touchId)return;touchId=null;press=null;GM.drag=null},
  cmd(k){
    if(k==='pause'){if(GM.state==='play')pause();else if(GM.state==='pause')resume()}
    else if(k==='hint')hint();else if(k==='undo')undo();else if(k==='add')addMore();
    else if(k==='left'||k==='right'||k==='up'||k==='down'){if(!canPlay())return;const n=GM.b.length;if(GM.kc<0||GM.kc>=n){GM.kc=GM.sel>=0?GM.sel:Math.min(n-1,NC*Math.min(2,rowsOf(n)-1)+4);showCell(GM.kc);return}
      const r=Math.floor(GM.kc/NC),c=GM.kc%NC;let i=GM.kc;
      if(k==='left')i=c>0?GM.kc-1:GM.kc;else if(k==='right')i=c<NC-1&&GM.kc+1<n?GM.kc+1:GM.kc;else if(k==='up')i=r>0?GM.kc-NC:GM.kc;else i=GM.kc+NC<n?GM.kc+NC:GM.kc;
      GM.kc=i;showCell(i);sClick()}
    else if(k==='enter'){if(!canPlay())return;if(GM.kc<0||GM.kc>=GM.b.length){GM.kc=Math.min(GM.b.length-1,4);showCell(GM.kc);return}tapCell(GM.kc)}
  }
});

/* ================= 主循环 ================= */
function update(dt){
  for(const a of amb){a.y+=a.v*dt}
  if(GM.askT>0)GM.askT-=dt;if(GM.askH>0)GM.askH-=dt;
  for(const p of parts){p.life+=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=160*dt;p.vx*=0.97;p.vy*=0.97}
  parts=parts.filter(p=>p.life<p.max);if(parts.length>400)parts.splice(0,parts.length-400);
  for(const f of texts)f.life+=dt;texts=texts.filter(f=>f.life<f.max);
  if(GM.state==='ad'&&GM.ad)GM.ad.t+=dt;
  if(GM.state==='play'){
    const s0=stat().sec;stat().sec+=dt;if(Math.floor(s0/15)!==Math.floor(stat().sec/15))persist();
    if(GM.started&&!GM.win&&!GM.overT){const t0=GM.t;GM.t+=dt;if(Math.floor(t0/5)!==Math.floor(GM.t/5)){saveCur();persist()}}
    if(GM.tip){GM.tip.t+=dt;if(GM.tip.t>GM.tip.max)GM.tip=null}
    if(GM.hint){GM.hint.t+=dt;if(GM.hint.t>12)GM.hint=null}
    if(GM.shake){GM.shake.t+=dt;if(GM.shake.t>0.5)GM.shake=null}
    for(const f of GM.fx)f.t+=dt;GM.fx=GM.fx.filter(f=>f.t<0.35);
    if(GM.slide){GM.slide.t+=dt;if(GM.slide.t>0.3)GM.slide=null}
    if(GM.addFx){GM.addFx.t+=dt;if(GM.addFx.t>1.3)GM.addFx=null}
    if(GM.syT!=null){const g=geo(),tg=Math.max(0,Math.min(g.maxSy,GM.syT));GM.sy+=(tg-GM.sy)*Math.min(1,dt*10);if(Math.abs(tg-GM.sy)<0.5){GM.sy=tg;GM.syT=null}}
    {const g=geo();if(GM.sy>g.maxSy&&GM.syT==null&&!GM.drag)GM.sy=g.maxSy}
    if(GM.win){GM.win.t+=dt;if(GM.win.t>1.8)finish()}
    if(GM.overT>0){GM.overT+=dt;if(GM.overT>1.4)fail()}
    // 前 5 关：20 秒没动就免费亮一下能消的一对
    if(canPlay()&&GM.mode==='level'&&GM.lvl<=5&&!GM.chal&&save.tut&&!GM.hint){GM.idle+=dt;if(GM.idle>20){GM.idle=0;const m=botPick(GM.b);if(m){GM.hint={i:m[0],j:m[1],t:0};showCell(m[0]);showTip([tr('试试亮绿圈的这两个？','Try the two glowing numbers?')],6)}}}
  }
}
function draw(t,dt){
  UI=[];
  ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.fillStyle=BG1;ctx.fillRect(0,0,cv.width,cv.height);
  ctx.setTransform(DPR*S,0,0,DPR*S,DPR*OX,DPR*OY);
  drawBg(t);
  const st=GM.state,inGame=st==='play'||st==='pause'||st==='end'||(st==='ad'&&GM.ad&&GM.ad.prev!=='menu'&&GM.ad.prev!=='rec'&&GM.ad.prev!=='levels');
  const overEnd=st==='end'||(st==='ad'&&GM.ad&&GM.ad.prev==='end');
  // 结算页底下的盘、信息条不会再变：画一次存成一张图，每帧贴一张（慢手机上结算页也流畅）
  if(overEnd){ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(endScene(t),0,0);ctx.setTransform(DPR*S,0,0,DPR*S,DPR*OX,DPR*OY);drawFx()}
  else if(inGame){drawBoard(t);drawSides();drawHud(t);if(!GM.win){drawControls(t);if(tutOn())drawTut(t);else drawTip()}drawFx()}
  if(st==='menu'){drawSides();drawMenu(t);drawFx()}
  else if(st==='levels'){drawSides();drawLevels()}
  else if(st==='rec'){drawSides();drawRec()}
  else if(st==='rank'){drawMenu(t);UI=[];drawRank()}
  else if(st==='pause')drawPause();
  else if(st==='end'){drawEnd();drawFx()}
  else if(st==='ad'){if(GM.ad.prev==='end')drawEnd();UI=[];drawAd()}
  drawToast(dt);
}
let endBg=null;
function endScene(t){const key=cv.width+'x'+cv.height+'|'+GM.mode+GM.lvl+'|'+(GM.end&&(GM.end.sec+'|'+GM.end.fail))+'|'+GM.b.length+'|'+ZH+'|'+save.coins;if(endBg&&endBg.key===key)return endBg;
  const c=PF.createCanvas();c.width=cv.width;c.height=cv.height;const keep=ctx,keepUI=UI;ctx=c.getContext('2d');
  try{ctx.setTransform(DPR*S,0,0,DPR*S,DPR*OX,DPR*OY);drawBg(t);drawBoard(t);drawSides();drawHud(t);dim(0.55)}finally{ctx=keep;UI=keepUI}c.key=key;return endBg=c}
let last=0;
function frame(){
  PF.raf(frame);
  const t=PF.now()/1000;const dt=Math.min(0.05,Math.max(0,t-last)||0);last=t;
  try{update(dt);draw(t,dt)}catch(e){if(!frame.err){frame.err=1;console.error(e)}}
}

/* ================= 启动 ================= */
layout();initAmb();goMenu();
if(PF.directPlay&&FRESH)startGame('level',1);
if(PF.onResize)PF.onResize(layout);
if(PF.onHide)PF.onHide(pause);
PF.raf(frame);
rankUp();
// —— 以下仅供自动化测试 / 录视频 ——
// 机器人的下一步（和提示一样用细心的机器人，不花提示）：{add:true} 点「加一批」，或者 {i,j,a,b}：先点 a 再点 b（盘面上的坐标）；格子不在屏幕里时先把它翻出来
// 收起行、加一批的动画还没完时返回 null（等一下再来问），这时画出来的位置还在变
function botPlan(){if(!canPlay()||GM.slide||GM.addFx)return null;const m=botPick(GM.b);
  if(!m)return GM.al>0?{add:true}:null;
  const g=geo();let [i,j]=m;if(GM.sel===j){const t=i;i=j;j=t}
  const vis=k=>{const r=cellRect(k,g);return r.y>=BD.y0+2&&r.y+r.h<=BD.y1-2};
  const ri=Math.floor(i/NC)*g.ch,rj=Math.floor(j/NC)*g.ch,at=y=>{GM.sy=Math.max(0,Math.min(g.maxSy,y+g.ch/2-g.vh/2));GM.syT=null};
  if(Math.abs(rj-ri)+g.ch>g.vh-8){ // 两格隔得太远、一屏放不下：先翻到第一格点它（选中，only），下一步再翻到第二格
    if(GM.sel!==i){if(!vis(i))at(ri);const ra=cellRect(i,g),pa={x:ra.x+ra.w/2,y:ra.y+ra.h/2};return{i,j,a:pa,b:pa,selFirst:false,only:true}}
    if(!vis(j))at(rj)}
  else if(!vis(i)||!vis(j))at((ri+rj)/2);
  const ra=cellRect(i,g),rb=cellRect(j,g);return{i,j,a:{x:ra.x+ra.w/2,y:ra.y+ra.h/2},b:{x:rb.x+rb.w/2,y:rb.y+rb.h/2},selFirst:GM.sel!==i}}
// 机器人走一步（直接调游戏里的动作）
function botStep(){if(GM.win){GM.win.t=1.79;return true}const p=botPlan();if(!p)return false;if(p.add){addMore();return true}if(GM.sel!==p.i){GM.sel=-1;tapCell(p.i)}tapCell(p.j);return true}
function skipAnim(){GM.fx=[];GM.slide=null;GM.addFx=null;if(GM.syT!=null){const g=geo();GM.sy=Math.max(0,Math.min(g.maxSy,GM.syT));GM.syT=null}if(GM.win)GM.win.t=1.79;if(GM.overT>0)GM.overT=1.39}
return {back,pause,
  state:()=>GM.state,
  dbg:{chal:()=>pendChal,GM,BD,startGame,finish,fail,hint,undo,restart,revive,tapCell,addMore,showAd,closeAd,feedbackText,goMenu,openRec,openLevels,shareInfo,botPlan,botStep,skipAnim,geo,cellRect,cellAt,
    spots:()=>{if(GM.state!=='play'||!GM.b.length)return[];const g=geo(),o=[];for(let i=0;i<GM.b.length;i++){const r=cellRect(i,g);if(r.y>=BD.y0&&r.y+r.h<=BD.y1)o.push({x:r.x+r.w/2,y:r.y+r.h/2})}return o},
    getSave:()=>save,ui:()=>UI,tick:dt=>{update(dt||0.016);draw(PF.now()/1000,dt||0.016)},toScreen:(x,y)=>({x:x*S+OX,y:y*S+OY}),layout:()=>({H,S,OX,OY,SW,SH,TY,TIPY,TOP})}};
}

return {boot,VER,core:{NC,okv,rowsOf,hash32,rng32,moves,hasMove,pairWhy,clearP,addB,left,botPick,play,L1,lvParams,DAILY_P,genBoard,attSeed,judge,findBoard,LVATT,NLV,levelInfo,dailyInfo,dayIdx,starsFor,DC,DCL,TILE,TILE_D,rrp,paintTile}};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=NP;
