/* 記帳 PWA 主程式：快捷頁、明細頁、同步。儀表板與帳戶頁在 dash.js。 */
const QS=new URLSearchParams(location.search);
const DEMO=QS.get('demo')==='1';
const QUICK=QS.get('quick')||'';
const KEY=DEMO?'ledger-demo-v2':'ledger-v2';
const CFGKEY='ledger-cfg';
const $=s=>document.querySelector(s);
const g=id=>document.getElementById(id);
const pad2=n=>String(n).padStart(2,'0');
const ymdOf=d=>d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());
const today=()=>ymdOf(new Date());
const addDays=n=>{const d=new Date();d.setDate(d.getDate()+n);return ymdOf(d)};
const uid=()=>Math.random().toString(36).slice(2,10)+Date.now().toString(36).slice(-3);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>(n<0?'−':'')+'$'+Math.abs(Math.round(n)).toLocaleString('en-US');
const ic=n=>'<i class="ph ph-'+n+'"></i>';
const hm=ms=>{const d=new Date(ms);return pad2(d.getHours())+':'+pad2(d.getMinutes())};
const WD='日一二三四五六';
const PCOL=['#4F7A5A','#3E6A8A','#A65445','#9A7A28','#75588A','#56616E','#2F7C78','#B8664F'];
const INCC=['薪資','獎學金','家人給的','投資收益','墊款歸還','其他收入'];
const FIXEDSUB=['水電瓦斯','保險','訂閱','房租'];
const BC=['飲食','居住','交通','娛樂購物','其他'];
const DAILYC=['飲食','交通','其他'],ROLLC=['居住','娛樂購物'];

function defaults(){
  return {
    accounts:[{id:'cash',name:'現金',open:0},{id:'taishin',name:'台新',open:0},{id:'jko',name:'街口儲值',open:0},{id:'esun',name:'玉山',open:0},{id:'ctbc',name:'中信',open:0},{id:'card',name:'信用卡',open:0},{id:'dep',name:'存款',open:0},{id:'sec',name:'證券',open:0,na:true},{id:'recv',name:'欠我錢',open:0,na:true},{id:'owe',name:'欠錢（我欠人）',open:0}],
    cats:{'飲食':['早餐','午餐','晚餐','宵夜','飲料','聚餐','酒'],'居住':['水電瓦斯','房租'],'交通':['保險','罰單','停車','油資'],'娛樂購物':['學習深造','生產力','必需品','娛樂','電影','裝飾品','日用品','服飾','運動','寵物','保健','美容','雜支','社團','旅遊','禮物','請客','約會／送老婆'],'其他':['醫療','賠錢','稅金','手續費','不明損失','工作','交際','訂閱'],'投資':[],'墊款':[]},
    presets:[
      {id:uid(),name:'早餐店',from:'cash',cat:'飲食',sub:'早餐',note:'',color:PCOL[0],jko:false},
      {id:uid(),name:'夜市',from:'cash',cat:'飲食',sub:'',note:'',color:PCOL[1],jko:false},
      {id:uid(),name:'便利商店',from:'taishin',cat:'飲食',sub:'飲料',note:'',color:PCOL[2],jko:true}
    ],
    txs:[]
  };
}

/* ---------- 設定（API 網址與 token，只存在這支手機） ---------- */
let cfg={};try{cfg=JSON.parse(localStorage.getItem(CFGKEY))||{}}catch(e){cfg={}}
const hasApi=()=>!DEMO&&!!cfg.url&&!!cfg.token;

/* ---------- 狀態與儲存 ---------- */
let S=null,freshState=false;
try{S=JSON.parse(localStorage.getItem(KEY))}catch(e){}
if(!S||!S.accounts){S=defaults();freshState=true}
let ver=0;const touch=()=>{ver++};
function ensureS(){
  S.rev=S.rev||0;S.budget=S.budget||{cats:{},fund:0,since:''};S.budget.cats=S.budget.cats||{};S.budget.funds=S.budget.funds||[];S.deleted=S.deleted||[];S.presets=S.presets||[];S.txs=S.txs||[];
  S.presets.forEach((p,i)=>{if(p.note==null)p.note='';if(!p.color)p.color=PCOL[i%PCOL.length];if(p.sub==null)p.sub=''});
}
ensureS();
S.txs.forEach(t=>{if(t.status==='pending')t.status='ok'});
function migrate(){
  if(S.accounts.some(a=>a.id==='recv'))return false;
  const w=defaults();
  S.accounts=w.accounts.map(a=>({...a,open:(S.accounts.find(x=>x.id===a.id)||{}).open||0}));
  S.cats=w.cats;S.txs=S.txs.filter(t=>!t.sample);return true;
}
migrate();

let persistErr='',dirtyMem=false,lastSync=0,syncedOnce=false,syncState='idle',pushing=false,again=false,pushT=null,retryT=null;
try{lastSync=Number(localStorage.getItem(KEY+'-sync'))||0}catch(e){}
function persist(){
  try{localStorage.setItem(KEY,JSON.stringify(S));if(persistErr){persistErr='';showBars()}return true}
  catch(e){persistErr=String(e&&e.name||e);showBars();return false}
}
const isDirty=()=>{if(dirtyMem)return true;try{return localStorage.getItem(KEY+'-dirty')==='1'}catch(e){return false}};
function setDirty(v){dirtyMem=v;try{v?localStorage.setItem(KEY+'-dirty','1'):localStorage.removeItem(KEY+'-dirty')}catch(e){persistErr=String(e&&e.name||e);showBars()}}
function markSynced(){lastSync=Date.now();syncedOnce=true;try{localStorage.setItem(KEY+'-sync',String(lastSync))}catch(e){}showBars()}
function setStat(s){syncState=s;showBars()}
function statText(){
  if(DEMO)return '示範資料，不連線';
  if(!hasApi())return '未連線，資料只存在這支手機';
  const ls=lastSync?'上次同步 '+hm(lastSync):'尚未同步';
  if(syncState==='sync')return '同步中，'+ls;
  if(syncState==='off')return '連不上，稍後重試，'+ls;
  if(syncState==='auth')return '金鑰不對，請到設定檢查';
  if(syncState==='cfgerr')return '網址或權限不對，請到設定檢查';
  return ls;
}
function agoText(ms){const m=Math.max(1,Math.round((Date.now()-ms)/60000));return m<120?m+' 分鐘':m<2880?Math.round(m/60)+' 小時':Math.round(m/1440)+' 天'}
function showBars(){
  const st=g('stat');if(st){st.textContent=statText();st.className=(syncState==='off'||syncState==='auth'||syncState==='cfgerr')&&hasApi()?'off':''}
  const b=g('bars');if(!b)return;let h='';
  if(persistErr)h+=`<div class="bar-msg">${ic('warning')}<span>這支手機存不下資料（儲存空間滿了或被瀏覽器擋住）。剛記的還在畫面上，請先連線同步，不要關掉頁面。</span></div>`;
  if(hasApi()&&!syncedOnce&&Date.now()-lastSync>10*60000){
    const tail=syncState==='off'?'，目前連不上，稍後重試':syncState==='auth'||syncState==='cfgerr'?'，同步失敗':'，同步中';
    h+=`<div class="bar-msg info"><span>${lastSync?'這是 '+agoText(lastSync)+'前的資料':'這份資料還沒和雲端同步過'}${tail}</span></div>`;
  }
  if(DEMO&&window._demoErr)h+=`<div class="bar-msg"><span>${esc(window._demoErr)}</span></div>`;
  b.innerHTML=h;
}
function save(){
  touch();persist();setDirty(true);
  if(hasApi()){setStat('sync');clearTimeout(pushT);pushT=setTimeout(push,500)}
}
function mergeFrom(srv){
  const del=new Set([...(srv.deleted||[]),...(S.deleted||[])]);
  const m=new Map((srv.txs||[]).map(t=>[t.id,t]));S.txs.forEach(t=>m.set(t.id,t));
  S.txs=[...m.values()].filter(t=>!del.has(t.id));S.deleted=[...del].slice(-500);S.rev=srv.rev||0;
  if(srv.budget&&!Object.keys((S.budget||{}).cats||{}).length){const lf=(S.budget||{}).funds;S.budget=srv.budget;S.budget.cats=S.budget.cats||{};if(lf&&lf.length&&!(srv.budget.funds||[]).length)S.budget.funds=lf}
  touch();
}
function delTx(id){S.txs=S.txs.filter(t=>t.id!==id);S.deleted=(S.deleted||[]).concat(id).slice(-500);save();render()}

async function api(action,extra){
  const ctl=new AbortController(),to=setTimeout(()=>ctl.abort(),30000);
  try{
    const r=await fetch(cfg.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({token:cfg.token,action,...extra}),signal:ctl.signal});
    let j;try{j=await r.json()}catch(e){const er=new Error('badresp');er.code='badresp';throw er}
    if(j&&j.error){const er=new Error(j.error);er.code=j.error==='unauthorized'?'unauthorized':'server';throw er}
    return j;
  }finally{clearTimeout(to)}
}
let authShown=false;
function syncErr(e,retry){
  if(e.code==='unauthorized'){setStat('auth');if(!authShown){authShown=true;settingsSheet('金鑰不對，請重新貼上 token。')}return}
  if(e.code==='badresp'){setStat('cfgerr');if(!authShown){authShown=true;settingsSheet('連到的不是記帳 API，請檢查網址，部署時「誰可以存取」要選「任何人」。')}return}
  setStat('off');clearTimeout(retryT);retryT=setTimeout(retry,15000);
}
async function push(){
  if(!hasApi())return;
  if(pushing){again=true;return}
  pushing=true;again=false;setStat('sync');
  try{
    const r=await api('save',{json:JSON.stringify(S),baseRev:S.rev});
    if(r.conflict){mergeFrom(JSON.parse(r.state));persist();render();pushing=false;return push()}
    S.rev=r.rev;persist();markSynced();pushing=false;
    if(again)return push();
    setDirty(false);setStat('ok');
  }catch(e){pushing=false;syncErr(e,push)}
}
async function pull(){
  if(!hasApi())return;
  setStat('sync');
  try{
    const r=await api('load');
    if(!r.state){push();return}
    const srv=JSON.parse(r.state);
    if(isDirty()){mergeFrom(srv);persist();markSynced();render();push()}
    else{S=srv;ensureS();touch();if(migrate())save();else persist();markSynced();setStat('ok');render()}
    checkNotices();
  }catch(e){syncErr(e,pull)}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&hasApi()&&!pushing){isDirty()?push():pull()}});
window.addEventListener('online',()=>{if(hasApi()&&!pushing){isDirty()?push():pull()}});

/* ---------- 對話框與提示 ---------- */
let sheetAt=0,pendingReload=false;
function openSheet(html){g('sheet').innerHTML=html;g('sheetbg').style.display='flex';sheetAt=Date.now()}
function closeSheet(){g('sheetbg').style.display='none';if(pendingReload)location.reload()}
const sheetOpen=()=>g('sheetbg').style.display==='flex';
g('sheetbg').addEventListener('click',e=>{if(e.target.id==='sheetbg'&&Date.now()-sheetAt>400)closeSheet()});
let toastT=null,_undo=null;
function toast(m,undo){
  const e=g('toast');e.innerHTML='<span>'+esc(m)+'</span>'+(undo?'<button data-act="undo">復原</button>':'');
  e.style.display='flex';_undo=undo||null;clearTimeout(toastT);
  toastT=setTimeout(()=>{e.style.display='none';_undo=null},undo?6000:2400);
}
let _cb=null;
function askConfirm(msg,cb){_cb=cb;openSheet(`<b>${esc(msg)}</b><div class="row" style="margin-top:14px;flex-wrap:nowrap"><button class="btn" style="flex:1" data-act="close">取消</button><button class="btn pri" style="flex:1" data-act="cbok">確定</button></div>`)}
function askNumber(msg,def,cb){_cb=cb;openSheet(`<b>${esc(msg)}</b><input id="an" class="big" type="number" inputmode="numeric" value="${esc(def)}"><div class="row" style="flex-wrap:nowrap"><button class="btn" style="flex:1" data-act="close">取消</button><button class="btn pri" style="flex:1" data-act="cbnum">確定</button></div>`)}
const acct=id=>(S.accounts.find(a=>a.id===id)||{name:'未知帳戶'}).name;
let tab='home';

/* ---------- 排序與餘額 ----------
   排序鍵 = (日期, ts；舊資料沒有 ts 就用原陣列順序)。每次資料變動才重算一次。 */
let _lg=null,_lgv=-1;
function ledger(){
  if(_lg&&_lgv===ver)return _lg;
  const arr=[];
  S.txs.forEach((t,i)=>{if(t.status==='ok')arr.push({t,k:Number(t.ts)||i})});
  arr.sort((a,b)=>a.t.date<b.t.date?-1:a.t.date>b.t.date?1:a.k-b.k);
  const end={};S.accounts.forEach(a=>end[a.id]=a.open||0);
  const add=(k,v)=>{end[k]=(end[k]||0)+v};
  const bal={};
  arr.forEach(({t})=>{
    if(t.type==='expense'){add(t.from,-t.amount);bal[t.id]={a:t.from,v:end[t.from]}}
    else if(t.type==='income'){add(t.to,t.amount);bal[t.id]={a:t.to,v:end[t.to]}}
    else if(t.type==='transfer'){add(t.from,-t.amount);add(t.to,t.amount);bal[t.id]={a:t.from,v:end[t.from]}}
    else if(t.type==='adjust'){add(t.from,t.amount);bal[t.id]={a:t.from,v:end[t.from]}}
  });
  _lg={list:arr.map(x=>x.t),bal,end};_lgv=ver;return _lg;
}
const balances=()=>ledger().end;
const pending=()=>S.txs.filter(t=>t.status==='pending');
const sumA=l=>l.reduce((s,t)=>s+t.amount,0);
const isLifeT=t=>t.type==='expense'&&t.cat!=='墊款'&&t.cat!=='投資';
const shiftM=(m,n)=>{let y=+m.slice(0,4),k=+m.slice(5)-1+n;y+=Math.floor(k/12);k=((k%12)+12)%12;return y+'-'+pad2(k+1)};

/* ---------- 交易列 ---------- */
function txRow(t,o){
  o=(o&&typeof o==='object')?o:{};
  const b=o.bal!=null?{v:o.bal}:ledger().bal[t.id];
  let sign,cls;
  if(t.type==='income'){sign='+';cls='pos'}
  else if(t.type==='transfer'){sign=o.acc?(t.to===o.acc?'⇄ +':'⇄ −'):'⇄ ';cls='xfer'}
  else if(t.type==='adjust'){sign=t.amount>=0?'+':'−';cls=t.amount>=0?'pos':'neg'}
  else{sign='−';cls='neg'}
  const title=t.note||(t.type==='transfer'?'轉帳':t.type==='adjust'?'餘額調整':t.cat);
  const sub=t.type==='adjust'?'餘額調整 · '+acct(t.from):t.type==='transfer'?acct(t.from)+' → '+acct(t.to):t.type==='income'?(t.cat||'收入')+' · '+acct(t.to):(t.cat+(t.sub?'／'+t.sub:''))+' · '+acct(t.from)+(t.jko?'（街口）':'');
  const dpre=o.date?t.date.slice(5).replace('-','/')+' ':'';
  const pkl=t.type==='expense'?pkLabel(t.pk):'';
  const tags=(pkl?`<span class="tag">${esc(pkl)}</span>`:'')+(t.sp?`<span class="tag w">特別預算 ${money(t.sp)}</span>`:'')+(t.oneoff?'<span class="tag w">一次性</span>':'');
  return `<div class="tx" data-act="edit" data-id="${esc(t.id)}"><div class="l"><div class="t1">${esc(title)}</div><div class="t2">${esc(dpre+sub)}</div>${tags?`<div style="margin-top:2px">${tags}</div>`:''}</div>
  <div class="r"><div class="amt ${cls}">${sign}${t.est?'≈':''}${money(Math.abs(t.amount)).replace('−','')}</div><div class="t2">${b?'餘 '+money(b.v):''}</div></div></div>`;
}

/* ---------- 快捷頁 ---------- */
/* ---------- 預算引擎（快捷頁與儀表板共用）----------
   口袋 pk：'' = 每月預算，'reserve' = 預備金，'fund:<id>' = 專款。只有 pk==='' 的支出算進每月分類預算與今日可花。
   特別預算 sp：非「娛樂購物」分類的交易，sp 那一段從原分類扣掉、算進娛樂購物。
   居住、娛樂購物從 budget.rollFrom（預設 2027-01）起結轉；娛樂購物累計上限 budget.cap（預設 6000）。 */
const funds=()=>(S.budget&&S.budget.funds)||[];
function pkLabel(pk){
  if(!pk)return '';if(pk==='reserve')return '預備金';
  if(pk.startsWith('fund:')){const f=funds().find(x=>'fund:'+x.id===pk);return f?f.name:'專款'}
  return '';
}
function budUse(pred){
  const u={};BC.forEach(c=>u[c]=0);
  S.txs.forEach(t=>{
    if(t.status!=='ok'||!isLifeT(t)||t.pk||!pred(t))return;
    const sp=t.cat!=='娛樂購物'?Math.min(Number(t.sp)||0,t.amount):0;
    u[t.cat]=(u[t.cat]||0)+t.amount-sp;u['娛樂購物']+=sp;
  });
  return u;
}
let _mu={v:-1,m:{}};
function monthUse(m){
  if(_mu.v!==ver){_mu={v:ver,m:{}}}
  return _mu.m[m]||(_mu.m[m]=budUse(t=>t.date.startsWith(m)));
}
const rollFrom=()=>(S.budget&&S.budget.rollFrom)||'2027-01';
const capOf=()=>{const c=Number(S.budget&&S.budget.cap);return c>0?c:6000};
/* 某分類在 m 月的預算狀態：eff = 本月預算 + 上月結轉；avail = eff − 本月已用；prevRaw = 上月底「未封頂」的累計 */
function rollState(c,m){
  const b=Number((S.budget.cats||{})[c])||0,used=monthUse(m)[c]||0,rf=rollFrom();
  if(!ROLLC.includes(c)||m<rf)return {b,prev:0,prevRaw:null,eff:b,used,avail:b-used,roll:false};
  let prev=0,raw=null;
  for(let k=rf;k<m;k=shiftM(k,1)){
    const u=monthUse(k)[c]||0;raw=prev+b-u;
    prev=(c==='娛樂購物'&&raw>capOf())?capOf():raw;
  }
  return {b,prev,prevRaw:raw,eff:prev+b,used,avail:prev+b-used,roll:true};
}
/* 今日可花：(日常預算 − 今天以前已花) ÷ 剩餘天數(含今天) − 今天已花 */
function todayInfo(){
  const td=today(),cm=td.slice(0,7),d=new Date(),dim=new Date(d.getFullYear(),d.getMonth()+1,0).getDate(),left=dim-d.getDate()+1;
  const day=(m,f)=>{const u=budUse(t=>t.date.startsWith(m)&&(!f||f(t)));return DAILYC.reduce((s,c)=>s+(u[c]||0),0)};
  const bud=DAILYC.reduce((s,c)=>s+(Number((S.budget.cats||{})[c])||0),0);
  let limit=null,est=false;
  if(bud>0)limit=bud;
  else{
    const OK=S.txs.filter(t=>t.status==='ok');
    const months=[...new Set(OK.map(t=>t.date.slice(0,7)))].filter(m=>m<cm&&new Set(OK.filter(t=>isLifeT(t)&&t.date.startsWith(m)).map(t=>t.date)).size>=15);
    if(months.length){limit=months.reduce((s,m)=>s+day(m),0)/months.length;est=true}
  }
  const before=day(cm,t=>t.date<td),spentToday=day(cm,t=>t.date===td);
  if(limit==null)return {limit:null,est,before,spentToday,left,quota:null,todayLeft:null};
  const quota=(limit-before)/left;
  return {limit,est,before,spentToday,left,quota,todayLeft:quota-spentToday};
}
function vHome(){
  const sm=todayInfo(),lg=ledger();
  const rec=lg.list.slice(-20).reverse().map(t=>txRow(t,{date:true})).join('')||'<div class="card mute">還沒有紀錄，按下面的快捷鍵或「記一筆」開始</div>';
  const pb=S.presets.map(p=>`<button class="pbtn" data-act="quick" data-id="${esc(p.id)}" style="background:${esc(p.color)}">${esc(p.name)}<small>${esc(acct(p.from))}</small></button>`).join('')||'<div class="mute">還沒有快捷鍵，點右上「管理」新增</div>';
  const n=S.presets.length,pc=n<=4?Math.max(n,1):Math.min(4,Math.ceil(n/2)); // ≤4 個排成一列；5–8 個平均分兩列；再多就每列 4 個
  const tl=sm.todayLeft;
  return `<div class="home"><div class="sum"><div><div class="mute">今天已花</div><div class="v">${money(sm.spentToday)}</div></div>
  <div><div class="mute">今天還能花${sm.est?'（估算）':''}</div><div class="v${tl!=null&&tl<0?' over':''}">${tl==null?'未設定':money(tl)}</div><div class="mute" style="font-size:12px">${sm.quota==null?'到儀表板設定預算':'今日額度 '+money(sm.quota)}</div></div></div>
  <div class="recent-h">最近</div><div class="recent">${rec}</div>
  <div class="dock"><div class="dock-h"><span class="mute">快捷鍵，長按可編輯</span><button class="btn sm" data-act="manage">${ic('sliders-horizontal')} 管理</button></div>
  <div class="pgrid" id="pgrid" style="grid-template-columns:repeat(${pc},1fr)">${pb}</div>
  <div class="acts"><button class="btn pri main" data-act="entry">${ic('pencil-simple')} 記一筆</button><button class="btn" data-act="transfer">${ic('swap')} 轉帳</button><button class="btn" data-act="income">${ic('plus')} 收入</button></div></div></div>`;
}
let Q1=null;
function quickSheet(p){
  const off=new Date().getHours()<5?-1:0;
  Q1={p,amt:'',date:addDays(off),sp:false,pk:''};PADT=Q1;renderQuick();
}
function renderQuick(){
  const p=Q1.p,hasNote=!!p.note;
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">${esc(p.name)}</b><button class="btn sm" data-act="close">取消</button></div>
  <div class="mute">${esc(acct(p.from))}${p.jko?'（經街口）':''}，${esc(p.cat)}${p.sub?'／'+esc(p.sub):''}${hasNote?'，備註「'+esc(p.note)+'」':''}</div>
  <div id="qa" class="big">$${Q1.amt?Number(Q1.amt).toLocaleString('en-US'):'0'}</div>
  ${padHtml()}
  <div class="row" id="qchips" style="gap:6px;margin:0 0 10px">${[[0,'今天'],[-1,'昨天'],[-2,'前天']].map(([o,n])=>`<button class="btn sm${addDays(o)===Q1.date?' pri':''}" data-act="qd" data-d="${addDays(o)}">${n} ${addDays(o).slice(5).replace('-','/')}</button>`).join('')}<label class="row mute" style="margin:0 0 0 auto;gap:6px"><input id="qsp" type="checkbox"${Q1.sp?' checked':''}> 特別預算</label></div>
  <div class="row pkrow"><span class="mute">口袋</span>${pkChips(Q1.pk,'qpk','qpkc')}</div>
  <button class="btn pri" style="width:100%;font-size:17px;min-height:52px" data-act="${hasNote?'qsave':'qnext'}">${hasNote?'儲存':'下一步，填備註'}</button>`);
}
let PADT=null;
const padHtml=()=>`<div class="pad">${['1','2','3','4','5','6','7','8','9','00','0','⌫'].map(k=>`<button data-act="k" data-v="${k}" aria-label="${k==='⌫'?'倒退':k}">${k==='⌫'?ic('backspace'):k}</button>`).join('')}</div>`;
function pkChips(cur,act,cid){
  const o=[['','每月預算'],['reserve','預備金']].concat(funds().filter(f=>!f.closed||cur==='fund:'+f.id).map(f=>['fund:'+f.id,f.name]));
  if(cur&&!o.some(x=>x[0]===cur))o.push([cur,'專款']);
  return `<div class="row pkc" id="${cid}">${o.map(([v,n])=>`<button class="btn sm${v===cur?' pri':''}" data-act="${act}" data-v="${esc(v)}">${esc(n)}</button>`).join('')}</div>`;
}
function recentNotes(cat){
  const seen=new Set(),out=[],L=ledger().list;
  for(let i=L.length-1;i>=0&&out.length<60;i--){
    const t=L[i];if(t.type!=='expense'||!t.note||t.source==='對帳'||seen.has(t.note))continue;
    seen.add(t.note);out.push(t);
  }
  const a=out.filter(t=>t.cat===cat),b=out.filter(t=>t.cat!==cat);
  return a.concat(b).slice(0,8).map(t=>t.note);
}
function renderQuickNote(){
  const p=Q1.p,notes=recentNotes(p.cat);
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">${esc(p.name)}</b><button class="btn sm" data-act="close">取消</button></div>
  <div class="big">${money(Number(Q1.amt))}</div>
  <label for="qn">備註（不填就用「${esc(p.name)}」）</label><input id="qn" placeholder="品項、店家" autocomplete="off">
  ${notes.length?`<div class="mute" style="margin-top:10px">最近用過</div><div class="chips">${notes.map(n=>`<button data-act="qchip" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>`:''}
  <div class="row" style="flex-wrap:nowrap;margin-top:8px"><button class="btn" style="flex:1" data-act="qback">上一步</button><button class="btn pri" style="flex:2;font-size:17px;min-height:52px" data-act="qsave">儲存</button></div>`);
}
function afterAdd(rec,label){
  save();closeSheet();render();
  toast(label,()=>{delTx(rec.id)});
}
function doQuick(){
  const p=Q1.p,amt=Number(Q1.amt);
  if(!amt){toast('先輸入金額');return}
  const typed=g('qn')?g('qn').value.trim():'';
  const note=p.note?p.note:(typed||p.name);
  const rec={id:uid(),ts:Date.now(),date:Q1.date,amount:amt,type:'expense',from:p.from,to:'',cat:p.cat,sub:p.sub||'',jko:!!p.jko,sp:Q1.sp?amt:0,fixed:FIXEDSUB.includes(p.sub),est:false,note,source:'快捷',status:'ok',pk:Q1.pk||''};
  S.txs.push(rec);afterAdd(rec,'已記 −'+money(amt));
}
function qkey(v){
  const o=PADT;if(!o||!g('qa'))return;
  let a=o.amt||'';
  if(v==='⌫')a=a.slice(0,-1);
  else if(a.length<8){a+=v;a=a.replace(/^0+/,'')}
  o.amt=a;g('qa').textContent='$'+(a?Number(a).toLocaleString('en-US'):'0');
}
document.addEventListener('keydown',e=>{
  if(!g('qa')||!sheetOpen()||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName||''))return;
  if(/^\d$/.test(e.key))qkey(e.key);else if(e.key==='Backspace')qkey('⌫');
  else if(e.key==='Enter'){const b=document.querySelector('[data-act=qsave],[data-act=qnext],[data-act=enext]');b&&b.click()}
});

/* ---------- 快捷鍵管理 ---------- */
function manageSheet(){
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">管理快捷鍵</b><button class="btn sm" data-act="close">完成</button></div>
  <div class="mute" style="font-size:13px">長按後上下拖動調整順序，首頁由左到右、由上到下照這個順序排</div>
  <div id="plist" style="margin-top:6px">${S.presets.map((p,i)=>`<div class="prow" data-id="${esc(p.id)}"><span class="c" style="background:${esc(p.color)}"></span><div class="n"><b>${esc(p.name)}</b><div class="mute">${esc(acct(p.from))}，${esc(p.cat)}${p.sub?'／'+esc(p.sub):''}${p.note?'，'+esc(p.note):''}</div></div>
  <button class="btn ico" data-act="pup" data-id="${esc(p.id)}" aria-label="上移"${i===0?' disabled':''}>${ic('arrow-up')}</button><button class="btn ico" data-act="pdn" data-id="${esc(p.id)}" aria-label="下移"${i===S.presets.length-1?' disabled':''}>${ic('arrow-down')}</button><button class="btn ico" data-act="pedit" data-id="${esc(p.id)}" aria-label="編輯">${ic('pencil-simple')}</button></div>`).join('')||'<div class="mute">還沒有快捷鍵</div>'}</div>
  <button class="btn" style="width:100%;margin-top:14px" data-act="pnew">${ic('plus')} 新增快捷鍵</button>`);
}
let _pe=null,_peFrom=false;
function presetSheet(p,fromManage){
  _peFrom=!!fromManage;
  _pe=p?{...p,isNew:false}:{id:uid(),name:'',from:'cash',cat:'飲食',sub:'',note:'',color:PCOL[S.presets.length%PCOL.length],jko:false,isNew:true};
  const A=S.accounts.map(a=>[a.id,a.name]),C=Object.keys(S.cats).map(c=>[c,c]);
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">${_pe.isNew?'新增快捷鍵':'編輯快捷鍵'}</b><button class="btn sm" data-act="${_peFrom?'manage':'close'}">${_peFrom?'返回':'取消'}</button></div>
  <label for="pn">名稱（按鈕上的字）</label><input id="pn" value="${esc(_pe.name)}" placeholder="例如：早餐店">
  <label for="pf">付款帳戶</label><select id="pf">${opts(A,_pe.from)}</select>
  <div class="row" style="flex-wrap:nowrap"><div style="flex:1"><label for="pc">分類</label><select id="pc" data-act="pcat">${opts(C,_pe.cat)}</select></div><div style="flex:1"><label for="ps">子分類</label><select id="ps">${subOpts(_pe.cat,_pe.sub)}</select></div></div>
  <label for="pno">預設備註（有填的話，輸入金額後直接存）</label><input id="pno" value="${esc(_pe.note)}" placeholder="可不填">
  <label class="row" style="margin-top:12px"><input id="pj" type="checkbox"${_pe.jko?' checked':''}> 經由街口付款</label>
  <label>顏色</label><div class="sw">${PCOL.map((c,i)=>`<label style="background:${c}"><input type="radio" name="pcol" value="${c}"${c===_pe.color?' checked':''} aria-label="顏色 ${i+1}"><i></i></label>`).join('')}</div>
  <button class="btn pri" style="width:100%;margin-top:16px;min-height:50px" data-act="psave">儲存</button>
  ${_pe.isNew?'':'<button class="btn warn" style="width:100%;margin-top:10px" data-act="pdel">刪除這個快捷鍵</button>'}`);
}
function subOpts(cat,sub){
  const l=(S.cats[cat]||[]).slice();if(sub&&!l.includes(sub))l.push(sub);
  return opts([['','（無）']].concat(l.map(s=>[s,s])),sub||'');
}
function opts(list,sel){return list.map(([v,n])=>`<option value="${esc(v)}"${v===sel?' selected':''}>${esc(n)}</option>`).join('')}
let lpT=null,lpFired=false;
document.addEventListener('pointerdown',e=>{
  const b=e.target.closest('.pbtn');lpFired=false;if(!b)return;
  clearTimeout(lpT);
  lpT=setTimeout(()=>{lpFired=true;const p=S.presets.find(x=>x.id===b.dataset.id);if(p){if(navigator.vibrate)navigator.vibrate(15);presetSheet(p,false)}},550);
});
['pointerup','pointercancel','pointerleave','scroll'].forEach(ev=>document.addEventListener(ev,()=>clearTimeout(lpT),true));
document.addEventListener('contextmenu',e=>{if(e.target.closest('.pbtn'))e.preventDefault()});

/* ---------- 長按拖動排序（帳戶頁與快捷鍵管理共用）----------
   按住約 0.45 秒列會浮起來，再上下拖動；還沒浮起前手指移動超過 8px 就當作捲動，取消。 */
let LP=null,lpSup=0;
const LPK={
  acc:{row:'.arow[data-id]',lists:()=>[...document.querySelectorAll('.gl')],scroll:()=>g('app'),empty:'.aempty',box:l=>l.closest('.grp')||l},
  pre:{row:'#plist .prow',lists:()=>[g('plist')],scroll:()=>g('sheet'),empty:null,box:l=>l}
};
document.addEventListener('pointerdown',e=>{
  if(LP||(e.pointerType==='mouse'&&e.button!==0))return;
  if(e.target.closest('.btn,input,select,a'))return;
  const row=e.target.closest('.arow[data-id],#plist .prow');if(!row)return;
  const kind=row.classList.contains('arow')?'acc':'pre';
  LP={row,kind,cfg:LPK[kind],x0:e.clientX,y0:e.clientY,y:e.clientY,pid:e.pointerId,lifted:false,tm:setTimeout(lpLift,450)};
});
function lpLift(){
  const L=LP;if(!L||L.lifted)return;
  const r=L.row.getBoundingClientRect(),ph=document.createElement('div');
  L.lifted=true;L.top=r.top;
  ph.className='aph';ph.style.height=r.height+'px';L.row.parentNode.insertBefore(ph,L.row);L.ph=ph;
  L.row.classList.add(L.kind==='acc'?'dragging':'pdragging');
  L.row.style.cssText=`position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px`;
  try{L.row.setPointerCapture(L.pid)}catch(er){}
  if(navigator.vibrate)navigator.vibrate(10);
  L.iv=setInterval(lpUpdate,40);
}
function lpUpdate(){
  const L=LP;if(!L||!L.lifted)return;
  const sc=L.cfg.scroll(),sr=sc.getBoundingClientRect(),y=L.y;
  if(y<sr.top+56)sc.scrollTop-=10;else if(y>sr.bottom-56)sc.scrollTop+=10;
  L.row.style.top=(L.top+y-L.y0)+'px';
  const rr=L.row.getBoundingClientRect(),cy=rr.top+rr.height/2;
  let best=null,bd=1e9;
  L.cfg.lists().forEach(l=>{const r=L.cfg.box(l).getBoundingClientRect(),d=cy<r.top?r.top-cy:cy>r.bottom?cy-r.bottom:0;if(d<bd){bd=d;best=l}});
  if(!best)return;
  const rows=[...best.children].filter(c=>c!==L.row&&c!==L.ph&&c.matches(L.cfg.row));
  const next=rows.find(r=>{const q=r.getBoundingClientRect();return q.top+q.height/2>cy});
  const want=next||(L.cfg.empty?best.querySelector(L.cfg.empty):null);
  if(L.ph.parentNode!==best||L.ph.nextSibling!==want)best.insertBefore(L.ph,want);
}
function lpEnd(ok){
  const L=LP;if(!L)return;LP=null;clearTimeout(L.tm);
  if(!L.lifted)return;
  clearInterval(L.iv);lpSup=Date.now()+500;
  if(L.kind==='acc'){
    if(!ok){render();return}
    const o={spend:[],save:[],debt:[]};
    document.querySelectorAll('.grp').forEach(c=>[...c.querySelectorAll('.gl>*')].forEach(el=>{
      if(el===L.ph)o[c.dataset.grp].push(L.row.dataset.id);
      else if(el.classList.contains('arow')&&el!==L.row)o[c.dataset.grp].push(el.dataset.id);
    }));
    accApply(o);
  }else{
    if(ok){
      const m=new Map(S.presets.map(p=>[p.id,p]));
      const n=[...g('plist').children].map(el=>el===L.ph?m.get(L.row.dataset.id):el.classList.contains('prow')&&el!==L.row?m.get(el.dataset.id):null).filter(Boolean);
      if(n.length===S.presets.length&&n.some((p,i)=>p!==S.presets[i])){S.presets=n;save();render()}
    }
    manageSheet();
  }
}
document.addEventListener('pointermove',e=>{
  const L=LP;if(!L)return;
  if(!L.lifted){if(Math.hypot(e.clientX-L.x0,e.clientY-L.y0)>8){clearTimeout(L.tm);LP=null}return}
  L.y=e.clientY;lpUpdate();
});
document.addEventListener('pointerup',()=>lpEnd(true));
document.addEventListener('pointercancel',()=>lpEnd(false));
document.addEventListener('touchmove',e=>{if(LP&&LP.lifted&&e.cancelable)e.preventDefault()},{passive:false});
document.addEventListener('click',e=>{if(Date.now()<lpSup){e.stopImmediatePropagation();e.preventDefault()}},true);
document.addEventListener('contextmenu',e=>{if(e.target.closest('.arow,.prow'))e.preventDefault()});

/* ---------- 記一筆、轉帳、收入 ---------- */
function entrySheet(t,type){
  const isNew=!t;
  t=t||{type:type||'expense',date:today(),from:'cash',to:'taishin',cat:type==='income'?'薪資':'飲食',sub:'',jko:false,note:'',amount:''};
  if(isNew&&type==='transfer'){t.from='taishin';t.to='cash'}
  window._ed={...t,isNew};
  if(isNew){PADT={amt:''};renderEntryPad()}else renderEntry();
}
/* 新增一筆：先輸入金額（跟快捷鍵同一組數字鍵），再「下一步」填細節；修改舊的一筆直接進細節，點金額可重新輸入 */
function renderEntryPad(){
  const t=window._ed,nm=t.type==='income'?'收入':t.type==='transfer'?'轉帳':'記一筆';
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">${nm}</b><button class="btn sm" data-act="${t.isNew&&!t.padBack?'close':'eback'}">取消</button></div>
  <div class="mute">${t.type==='transfer'?'轉帳金額':t.type==='income'?'收入金額':'金額'}，輸入完按下一步</div>
  <div id="qa" class="big">$${PADT.amt?Number(PADT.amt).toLocaleString('en-US'):'0'}</div>
  ${padHtml()}
  <button class="btn pri" style="width:100%;font-size:17px;min-height:52px" data-act="enext">${t.padBack?'完成':'下一步'}</button>`);
}
function renderEntry(){
  const t=window._ed,A=S.accounts.map(a=>[a.id,a.name]),C=Object.keys(S.cats).map(c=>[c,c]);
  const fixedOn=t.fixed!=null?!!t.fixed:FIXEDSUB.includes(t.sub);
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">${t.isNew?'記一筆':'修改'}</b><button class="btn sm" data-act="close">取消</button></div>
  <label>類型</label><div class="seg">${[['expense','支出'],['income','收入'],['transfer','轉帳']].map(([v,n])=>`<button class="${t.type===v?'on':''}" data-act="etype" data-v="${v}">${n}</button>`).join('')}</div>
  ${t.type==='transfer'?'<div class="note">轉帳（領現金、街口儲值、帳戶互轉）不會算進花費。</div>':''}
  <div class="row" style="flex-wrap:nowrap"><div style="flex:1"><label for="ed">日期</label><input id="ed" type="date" value="${esc(t.date)}"></div><div style="flex:1"><label>金額</label><button class="btn amtb" data-act="epad" aria-label="修改金額"><b class="amt">${money(Number(t.amount)||0)}</b>${ic('pencil-simple')}</button></div></div>
  ${t.type!=='income'?`<label for="ef">${t.type==='transfer'?'從':'付款帳戶'}</label><select id="ef">${opts(A,t.from)}</select>`:''}
  ${t.type!=='expense'?`<label for="et">${t.type==='transfer'?'到':'入帳帳戶'}</label><select id="et">${opts(A,t.to)}</select>`:''}
  ${t.type==='income'?`<label for="eic">收入類別</label><select id="eic">${opts(INCC.map(c=>[c,c]),INCC.includes(t.cat)?t.cat:'薪資')}</select>`:''}
  ${t.type==='expense'?`<div class="row" style="flex-wrap:nowrap"><div style="flex:1"><label for="ec">分類</label><select id="ec" data-act="ecat">${opts(C,t.cat)}</select></div><div style="flex:1"><label for="es">子分類</label><select id="es">${subOpts(t.cat,t.sub)}</select></div></div>
  <label class="row" style="margin-top:12px"><input id="ej" type="checkbox"${t.jko?' checked':''}> 經由街口付款</label>
  <label class="row" style="margin-top:6px"><input id="esp" type="checkbox"${t.sp?' checked':''}> 也算特別預算</label>
  <div id="spbox" style="display:${t.sp?'block':'none'}"><label for="espa">特別預算金額（預設同價，可改；算進娛樂購物預算）</label><input id="espa" type="number" inputmode="numeric" value="${esc(t.sp||'')}"></div>
  <label>口袋（預備金、專款的支出不算每月預算）</label>${pkChips(t.pk||'','epk','epkc')}
  <label class="row" style="margin-top:6px"><input id="eo" type="checkbox"${t.oneoff?' checked':''}> 一次性</label>
  <label class="row" style="margin-top:6px"><input id="efx" type="checkbox"${fixedOn?' checked':''}> 固定支出</label>
  <label class="row" style="margin-top:6px"><input id="eest" type="checkbox"${t.est?' checked':''}> 金額是估計的（補記總額）</label>`:''}
  <label for="en">備註</label><input id="en" value="${esc(t.note)}" placeholder="品項、店家">
  <button class="btn pri" style="width:100%;margin-top:14px;min-height:50px" data-act="esave">儲存</button>
  ${t.isNew?'':'<button class="btn warn" style="width:100%;margin-top:10px" data-act="delcur">刪除這筆</button>'}`);
}
function readEntry(){
  const t=window._ed;
  t.date=g('ed').value||today();t.note=g('en').value;
  if(g('ef'))t.from=g('ef').value;if(g('et'))t.to=g('et').value;
  if(g('ec'))t.cat=g('ec').value;if(g('eic'))t.cat=g('eic').value;if(g('es'))t.sub=g('es').value;if(g('ej'))t.jko=g('ej').checked;
  if(g('eest'))t.est=g('eest').checked;if(g('eo'))t.oneoff=g('eo').checked;if(g('efx'))t.fixed=g('efx').checked;
  if(g('esp'))t.sp=g('esp').checked?(Number(g('espa').value)||Number(t.amount)||0):0;
}
function saveEntry(){
  readEntry();const t=window._ed;
  t.amount=Number(t.amount)||0;
  if(!t.amount){toast('先輸入金額');return}
  if(t.type==='transfer'&&t.from===t.to){toast('轉出和轉入不能是同一個帳戶');return}
  const rec={id:t.id||uid(),date:t.date,amount:t.amount,type:t.type,from:t.type==='income'?'':t.from,to:t.type==='expense'?'':t.to,cat:(t.type==='expense'||t.type==='income')?t.cat:'',sub:t.type==='expense'?t.sub:'',fixed:t.type==='expense'&&!!t.fixed,est:!!t.est,jko:t.type==='expense'&&!!t.jko,sp:t.type==='expense'?(t.sp||0):0,oneoff:t.type==='expense'&&!!t.oneoff,pk:t.type==='expense'?(t.pk||''):'',note:t.note,source:t.isNew?'手動':t.source,status:'ok'};
  if(t.isNew){
    rec.ts=Date.now();S.txs.push(rec);
    afterAdd(rec,t.type==='income'?'已記 +'+money(t.amount):t.type==='transfer'?'已記轉帳 '+money(t.amount):'已記 −'+money(t.amount));
  }else{
    const i=S.txs.findIndex(x=>x.id===t.id);S.txs[i]={...S.txs[i],...rec};
    save();closeSheet();render();toast('已更新');
  }
}

/* ---------- 明細頁 ---------- */
let lm=today().slice(0,7),lv='list',lq='',lsel='';
function dayBlock(d,rows){
  const dt=new Date(d+'T00:00:00'),sp=sumA(rows.filter(isLifeT));
  return `<div class="dayh"><span>${d.slice(5).replace('-','/')} 週${WD[dt.getDay()]}${d===today()?' <span class="tag">今天</span>':''}</span><span class="mute">${sp?'支出 '+money(sp):''}</span></div>`+rows.map(t=>txRow(t)).join('');
}
function monthTxs(){
  const q=lq.trim().toLowerCase();
  return ledger().list.filter(t=>t.date.startsWith(lm)&&(!q||(t.note+t.cat+t.sub+acct(t.from)+acct(t.to)+t.amount).toLowerCase().includes(q))).reverse();
}
function listRows(){
  const L=monthTxs();
  if(!L.length)return '<div class="card mute">這個月沒有紀錄</div>';
  const days=new Map();L.forEach(t=>{if(!days.has(t.date))days.set(t.date,[]);days.get(t.date).push(t)});
  return [...days.entries()].map(([d,rows])=>dayBlock(d,rows)).join('');
}
function calHtml(){
  const L=ledger().list.filter(t=>t.date.startsWith(lm)),per={};
  L.filter(isLifeT).forEach(t=>per[t.date]=(per[t.date]||0)+t.amount);
  const mx=Math.max(1,...Object.values(per));
  const [Y,M]=lm.split('-').map(Number),dim=new Date(Y,M,0).getDate(),first=new Date(Y,M-1,1).getDay(),td=today();
  if(!lsel||!lsel.startsWith(lm))lsel=td.startsWith(lm)?td:(Object.keys(per).sort().pop()||'');
  let h='<div class="cal">'+[...WD].map(w=>`<div class="wd">${w}</div>`).join('');
  for(let i=0;i<first;i++)h+='<div class="c e"></div>';
  for(let d=1;d<=dim;d++){
    const ds=lm+'-'+pad2(d),n=per[ds]||0,a=n?0.1+0.6*Math.sqrt(n/mx):0;
    const lab=n?(n>=100000?(Math.round(n/1000)/10)+'萬':n.toLocaleString('en-US')):'';
    h+=`<button class="c${ds===lsel?' on':''}${ds===td?' today':''}" data-act="lday" data-v="${ds}" style="${n?`background:rgba(36,90,122,${a.toFixed(2)});color:${a>0.42?'#fff':'var(--ink)'}`:''}"><b>${d}</b><span>${lab}</span></button>`;
  }
  h+='</div>';
  const rows=L.filter(t=>t.date===lsel).reverse();
  h+=lsel?(rows.length?dayBlock(lsel,rows):`<div class="card mute">${lsel.slice(5).replace('-','/')} 沒有紀錄</div>`):'<div class="card mute">點日期看當天明細</div>';
  return h;
}
function vList(){
  const [Y,M]=lm.split('-');
  const tot=sumA(ledger().list.filter(t=>t.date.startsWith(lm)&&isLifeT(t)));
  return `<div class="mhead"><button class="btn ico" data-act="lm" data-v="-1" aria-label="上個月">${ic('caret-left')}</button><h1>${Y}年${+M}月</h1><button class="btn ico" data-act="lm" data-v="1" aria-label="下個月">${ic('caret-right')}</button>
  <div class="seg sm"><button class="${lv==='list'?'on':''}" data-act="lview" data-v="list">清單</button><button class="${lv==='cal'?'on':''}" data-act="lview" data-v="cal">日曆</button></div></div>
  <div class="mute" style="margin:0 2px 6px">本月支出 ${money(tot)}</div>
  ${lv==='list'?`<input id="lq" placeholder="搜尋備註、分類、金額" value="${esc(lq)}" style="margin-bottom:4px"><div id="lrows">${listRows()}</div>`:`<div id="lrows">${calHtml()}</div>`}`;
}
document.addEventListener('input',e=>{if(e.target.id==='lq'){lq=e.target.value;g('lrows').innerHTML=listRows()}});

/* ---------- 設定 ---------- */
function settingsSheet(msg){
  if(DEMO){openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">設定</b><button class="btn sm" data-act="close">關閉</button></div><div class="note">目前是示範模式，只用本機的示範資料，不會連線，也不會上傳。</div><button class="btn warn" style="width:100%;margin-top:10px" data-act="demoreset">重設示範資料</button><a class="btn" style="width:100%;margin-top:10px;text-decoration:none" href="./">離開示範模式</a>`);return}
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">連線設定</b>${hasApi()||cfg.skip?'<button class="btn sm" data-act="close">關閉</button>':''}</div>
  ${msg?`<div class="note">${esc(msg)}</div>`:''}
  <div class="mute" style="margin-top:8px">填入 Apps Script 部署後的網址與 token。這些只存在這支手機，不會上傳到任何地方。</div>
  <label for="cu">API 網址（結尾是 /exec）</label><input id="cu" value="${esc(cfg.url||'')}" placeholder="https://script.google.com/macros/s/…/exec" autocapitalize="off" autocomplete="off" spellcheck="false">
  <label for="ct">Token</label><input id="ct" value="${esc(cfg.token||'')}" autocapitalize="off" autocomplete="off" spellcheck="false">
  <button class="btn pri" style="width:100%;margin-top:14px;min-height:50px" data-act="cfgsave">儲存並同步</button>
  ${hasApi()?'<button class="btn" style="width:100%;margin-top:10px" data-act="cfgsync">立即同步</button>':''}
  ${!hasApi()&&!cfg.skip?'<button class="btn" style="width:100%;margin-top:10px" data-act="cfgskip">先不連線，只存在這支手機</button>':''}`);
}

/* ---------- 版面 ---------- */
function render(){
  const app=g('app'),keep=app.scrollTop;
  app.classList.toggle('home',tab==='home');
  app.innerHTML={home:vHome,list:vList,accounts:vAccounts,dash:vDash}[tab]();
  app.scrollTop=keep;
  g('tabs').innerHTML=[['home','lightning','快捷'],['list','list-bullets','明細'],['accounts','bank','帳戶'],['dash','chart-bar','儀表板']].map(([k,i,l])=>`<button class="${tab===k?'on':''}" data-act="tab" data-v="${k}">${ic(i)}<span>${l}</span></button>`).join('');
  const tb=g('topbell');if(tb)tb.innerHTML=tab==='home'?bellHtml():'';
  showBars();
}
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches&&e.target.matches('g[data-act]')){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}))}});

document.addEventListener('click',e=>{
  const el=e.target.closest('[data-act]');if(!el)return;
  const a=el.dataset.act,id=el.dataset.id,v=el.dataset.v;
  if(el.classList.contains('pbtn')&&lpFired){lpFired=false;return}
  const tx=()=>S.txs.find(t=>t.id===id);
  if(a==='tab'){if(v==='accounts'&&tab==='accounts')accSel=null;tab=v;render();g('app').scrollTop=0}
  else if(a==='close')closeSheet();
  else if(a==='k')qkey(v);
  else if(a==='quick')quickSheet(S.presets.find(p=>p.id===id));
  else if(a==='qd'){Q1.date=el.dataset.d;document.querySelectorAll('#qchips [data-act=qd]').forEach(b=>b.classList.toggle('pri',b===el))}
  else if(a==='qnext'){if(!Number(Q1.amt)){toast('先輸入金額');return}Q1.sp=!!(g('qsp')&&g('qsp').checked);renderQuickNote()}
  else if(a==='qback'){renderQuick()}
  else if(a==='qchip'){const n=g('qn');n.value=v;if(document.activeElement===n)n.blur()}
  else if(a==='qpk'){Q1.pk=v;el.parentNode.querySelectorAll('button').forEach(b=>b.classList.toggle('pri',b===el))}
  else if(a==='epk'){window._ed.pk=v;el.parentNode.querySelectorAll('button').forEach(b=>b.classList.toggle('pri',b===el))}
  else if(a==='epad'){readEntry();const t=window._ed;PADT={amt:t.amount?String(Math.round(Number(t.amount))):''};t.padBack=true;renderEntryPad()}
  else if(a==='eback'){window._ed.padBack=false;renderEntry()}
  else if(a==='enext'){if(!Number(PADT.amt)){toast('先輸入金額');return}const t=window._ed;t.amount=Number(PADT.amt);t.padBack=false;renderEntry()}
  else if(a==='qsave'){if(g('qsp'))Q1.sp=g('qsp').checked;doQuick()}
  else if(a==='undo'){const f=_undo;g('toast').style.display='none';_undo=null;f&&f();toast('已復原')}
  else if(a==='entry')entrySheet();
  else if(a==='income')entrySheet(null,'income');
  else if(a==='transfer')entrySheet(null,'transfer');
  else if(a==='etype'){readEntry();window._ed.type=v;if(v==='income'&&!INCC.includes(window._ed.cat))window._ed.cat='薪資';if(v==='expense'&&INCC.includes(window._ed.cat))window._ed.cat='飲食';renderEntry()}
  else if(a==='esave')saveEntry();
  else if(a==='edit'){const t0=tx();if(!t0)return;if(t0.type==='adjust')askConfirm('餘額調整 '+money(t0.amount)+'（'+acct(t0.from)+'）。要刪除這筆嗎？',()=>{delTx(id)});else entrySheet(t0)}
  else if(a==='delcur')askConfirm('刪除這筆？',()=>{delTx(window._ed.id)});
  else if(a==='cbok'){const f=_cb;closeSheet();f&&f()}
  else if(a==='cbnum'){const x=g('an').value;if(x===''||isNaN(Number(x)))return;const f=_cb;closeSheet();f&&f(Number(x))}
  else if(a==='manage')manageSheet();
  else if(a==='pnew')presetSheet(null,true);
  else if(a==='pedit')presetSheet(S.presets.find(p=>p.id===id),true);
  else if(a==='pup'||a==='pdn'){const i=S.presets.findIndex(p=>p.id===id),j=a==='pup'?i-1:i+1;if(i>=0&&j>=0&&j<S.presets.length){[S.presets[i],S.presets[j]]=[S.presets[j],S.presets[i]];save();manageSheet();render()}}
  else if(a==='psave'){
    const name=g('pn').value.trim();if(!name){g('pn').focus();return}
    const col=document.querySelector('input[name=pcol]:checked');
    const rec={id:_pe.id,name,from:g('pf').value,cat:g('pc').value,sub:g('ps').value,note:g('pno').value.trim(),color:col?col.value:_pe.color,jko:g('pj').checked};
    const i=S.presets.findIndex(p=>p.id===rec.id);if(i>=0)S.presets[i]=rec;else S.presets.push(rec);
    save();render();_peFrom?manageSheet():closeSheet();
  }
  else if(a==='pdel')askConfirm('刪除快捷鍵「'+_pe.name+'」？',()=>{S.presets=S.presets.filter(p=>p.id!==_pe.id);save();render();if(_peFrom)manageSheet()});
  else if(a==='lm'){lm=shiftM(lm,Number(v));lq='';lsel='';render()}
  else if(a==='lview'){lv=v;render()}
  else if(a==='lday'){lsel=v;render()}
  else if(a==='settings')settingsSheet();
  else if(a==='cfgsave'){
    const u=g('cu').value.trim(),t=g('ct').value.trim();
    if(!/^https:\/\//.test(u)){toast('網址要以 https:// 開頭');return}
    if(!t){toast('請貼上 token');return}
    cfg={url:u,token:t};
    try{localStorage.setItem(CFGKEY,JSON.stringify(cfg))}catch(er){persistErr=String(er&&er.name||er)}
    authShown=false;syncedOnce=false;closeSheet();render();pull();
  }
  else if(a==='cfgskip'){cfg={...cfg,skip:true};try{localStorage.setItem(CFGKEY,JSON.stringify(cfg))}catch(er){}closeSheet();render()}
  else if(a==='cfgsync'){closeSheet();authShown=false;isDirty()?push():pull()}
  else if(a==='demoreset'){try{localStorage.removeItem(KEY)}catch(er){}location.reload()}
  else if(a==='wallet')askNumber('錢包現在實際有多少現金？',Math.round(balances().cash),n=>{
    const diff=Math.round(balances().cash-n);
    if(diff>0){S.txs.push({id:uid(),ts:Date.now(),date:today(),amount:diff,type:'expense',from:'cash',to:'',cat:'其他',sub:'未記現金',jko:false,sp:0,fixed:false,est:true,note:'未記現金（≈，對錢包差額）',source:'對帳',status:'ok'});toast('記了 ≈'+money(diff)+' 未記現金')}
    else if(diff<0){S.txs.push({id:uid(),ts:Date.now(),date:today(),amount:-diff,type:'adjust',from:'cash',to:'',cat:'',sub:'',jko:false,sp:0,fixed:false,est:false,note:'對錢包：實際比紀錄多',source:'對帳',status:'ok'});toast('現金調整 +'+money(-diff))}
    else toast('現金剛好對上');
    save();render()});
  else if(a==='setopen'){const ac=S.accounts.find(x=>x.id===id);askNumber(ac.name+' 的起始金額',ac.open||0,n=>{ac.open=n;save();render()})}
  else if(a==='budget')budgetSheet();
  else if(a==='bsave'){const q=i=>Number(g(i).value)||0;BC.forEach(c=>S.budget.cats[c]=q('b_'+c));S.budget.cap=q('b_cap')||6000;if(!S.budget.since)S.budget.since=today().slice(0,7);save();closeSheet();render()}
  else if(a==='dx'){dx=dx===v?'':v;dxAll=false;render()}
  else if(a==='dmore'){dxAll=!dxAll;render()}
  else if(a==='dtrend'){tsel=v;render()}
  else if(a==='dmset'){dm=v;dx='';dxAll=false;render();g('app').scrollTop=0}
  else if(a==='bell')noticeSheet();
  else if(a==='bnx')bnHide();
  else if(a==='bnopen'){bnQ=[];bnHide();noticeSheet()}
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.dataset.act==='ecat'){readEntry();window._ed.sub='';window._ed.fixed=null;renderEntry()}
  else if(t.id==='es'){const c=g('efx');if(c)c.checked=FIXEDSUB.includes(t.value)}
  else if(t.dataset.act==='pcat'){g('ps').innerHTML=subOpts(t.value,'')}
  else if(t.id==='esp'){const b=g('spbox');b.style.display=t.checked?'block':'none';const x=g('espa');if(t.checked&&!x.value)x.value=window._ed.amount||''}
});

/* ---------- 啟動 ---------- */
async function loadDemo(){
  try{
    const r=await fetch('./dev-data.json',{cache:'no-store'});
    if(!r.ok)throw new Error('http '+r.status);
    const d=await r.json();
    S=defaults();S.accounts.forEach(a=>{if(d.open&&d.open[a.id]!=null)a.open=d.open[a.id]});
    S.txs=d.txs||[];ensureS();migrate();touch();persist();render();checkNotices();
  }catch(e){window._demoErr='找不到示範資料 dev-data.json（這個檔案只在你的電腦上）';showBars()}
}
function registerSW(){
  if(!('serviceWorker' in navigator))return;
  let had=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(!had){had=true;return}
    if(sheetOpen())pendingReload=true;else location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then(r=>{window._swReg=r}).catch(e=>console.error('SW 註冊失敗',e));
}
function boot(){
  render();registerSW();checkNotices();
  const q=QUICK&&S.presets.find(x=>x.name===QUICK);if(q)quickSheet(q);
  if(DEMO){if(freshState||!S.txs.length)loadDemo();return}
  if(!hasApi()){if(!cfg.skip&&!q)settingsSheet();return}
  pull();
}
setInterval(()=>{if(hasApi()&&!syncedOnce)showBars()},60000);
