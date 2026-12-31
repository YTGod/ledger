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
const fixedOf=t=>t.fixed!=null?!!t.fixed:FIXEDSUB.includes(t.sub); // 固定支出：只存紀錄，依子分類自動判斷，畫面不再有勾選
/* 算下個月收入：存在收入的 pk='next'（不用改試算表欄位）。日期與帳戶餘額不變，只影響儀表板的每月收入。
   新的一筆沒手動改過（nx==null）時，25 號以後的「家人給的」自動勾。 */
const nxAuto=(cat,date)=>cat==='家人給的'&&+String(date).slice(8)>=25;
const nxOn=t=>t.nx!=null?t.nx:t.isNew?nxAuto(t.cat,t.date):t.pk==='next';
const incMonth=t=>t.pk==='next'?shiftM(t.date.slice(0,7),1):t.date.slice(0,7);
const nxLabel=d=>'算下個月收入（'+(+shiftM(d.slice(0,7),1).slice(5))+'月）';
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
  if(!Array.isArray(S.people))S.people=[];if(!S.legacy||typeof S.legacy!=='object')S.legacy={};if(!Array.isArray(S.legacy.items))S.legacy.items=[];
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
  if(!(S.people||[]).length&&(srv.people||[]).length)S.people=srv.people;
  if(!(S.legacy&&S.legacy.done)&&srv.legacy&&srv.legacy.done)S.legacy=srv.legacy;
  ensureS();touch();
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
    runAutopay();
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
let toastT=null,_undo=null,toastDrag=null,toastSwiped=false;
function hideToast(){const e=g('toast');clearTimeout(toastT);e.style.display='none';e.style.transform='';e.style.opacity='';e.classList.remove('out');_undo=null}
function toast(m,undo){
  const e=g('toast');e.innerHTML='<span>'+esc(m)+'</span>'+(undo?'<button data-act="undo">復原</button>':'');
  e.style.transform='';e.style.opacity='';e.classList.remove('out');toastDrag=null;toastSwiped=false;
  e.style.display='flex';e.classList.remove('in');void e.offsetWidth;e.classList.add('in');
  _undo=undo||null;clearTimeout(toastT);
  toastT=setTimeout(hideToast,undo?6000:2400);
}
/* 通知可以往上或往左右滑掉（滑動超過 40px 就收起），點「復原」仍然有效 */
(function(){
  const e=g('toast');
  e.addEventListener('pointerdown',ev=>{
    if(ev.pointerType==='mouse'&&ev.button!==0)return;
    toastDrag={x:ev.clientX,y:ev.clientY,dx:0,dy:0,id:ev.pointerId};toastSwiped=false;clearTimeout(toastT);
  });
  e.addEventListener('pointermove',ev=>{
    const d=toastDrag;if(!d||ev.pointerId!==d.id)return;
    d.dx=ev.clientX-d.x;d.dy=Math.min(0,ev.clientY-d.y);
    if(!toastSwiped&&Math.hypot(d.dx,d.dy)>10){toastSwiped=true;try{e.setPointerCapture(d.id)}catch(er){}}
    if(toastSwiped){e.style.transform='translate('+d.dx+'px,'+d.dy+'px)';e.style.opacity=String(Math.max(.25,1-Math.hypot(d.dx,d.dy)/160))}
  });
  const end=ev=>{
    const d=toastDrag;if(!d||(ev.pointerId!=null&&ev.pointerId!==d.id))return;toastDrag=null;
    if(Math.abs(d.dx)>40||-d.dy>40){
      e.classList.add('out');e.style.transform='translate('+(Math.abs(d.dx)>-d.dy?(d.dx>0?'110%':'-110%'):'0')+','+(Math.abs(d.dx)>-d.dy?'0':'-160%')+')';e.style.opacity='0';
      clearTimeout(toastT);toastT=setTimeout(hideToast,160);
    }else{e.style.transform='';e.style.opacity='';toastT=setTimeout(hideToast,_undo?4000:2000)}
  };
  e.addEventListener('pointerup',end);e.addEventListener('pointercancel',end);
})();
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

/* ---------- 信用卡自動扣款 ----------
   ac.autopay={from,close 結帳日,due 扣款日,since 開啟日}。到了扣款日自動記一筆轉帳，金額＝結帳日那天的欠款。
   id 固定為 ap-<卡>-<年月>：兩台裝置各建一次也會被 mergeFrom 去重，刪掉的（S.deleted）不重建。 */
const isCard=a=>grpOf(a)==='debt'&&a.id!=='recv'&&a.id!=='owe';
const dayIn=(m,d)=>m+'-'+pad2(Math.min(d,new Date(+m.slice(0,4),+m.slice(5),0).getDate())); // 超過月底就用月底
function balAt(id,date){ // 某天結束時的餘額；直接掃 S.txs，不用 ledger() 的快取
  let v=(S.accounts.find(a=>a.id===id)||{}).open||0;
  S.txs.forEach(t=>{
    if(t.status!=='ok'||t.date>date)return;
    if(t.type==='expense'){if(t.from===id)v-=t.amount}
    else if(t.type==='income'){if(t.to===id)v+=t.amount}
    else if(t.type==='transfer'){if(t.from===id)v-=t.amount;if(t.to===id)v+=t.amount}
    else if(t.type==='adjust'){if(t.from===id)v+=t.amount}
  });
  return v;
}
function runAutopay(){
  if(!S.txs.some(t=>t.status==='ok'))return; // 資料還沒載入
  const td=today(),made=[];
  S.accounts.forEach(a=>{
    const p=a.autopay;
    if(!p||!isCard(a)||!/^\d{4}-\d{2}-\d{2}$/.test(p.since)||!(p.close>=1)||!(p.due>=1)||!S.accounts.some(x=>x.id===p.from))return;
    for(let m=p.since.slice(0,7);m<=td.slice(0,7);m=shiftM(m,1)){
      const due=dayIn(m,p.due);
      if(due<p.since||due>td)continue;
      const id='ap-'+a.id+'-'+m;
      if(S.txs.some(t=>t.id===id)||(S.deleted||[]).includes(id))continue;
      const close=dayIn(p.close<p.due?m:shiftM(m,-1),p.close);
      if(S.txs.some(t=>t.status==='ok'&&t.type==='transfer'&&t.to===a.id&&t.date>close&&t.date<=due))continue; // 這期已手動記過
      const amt=Math.round(-balAt(a.id,close));
      if(!(amt>0))continue;
      const rec=mkT({id,date:due,type:'transfer',amount:amt,from:p.from,to:a.id,note:'自動扣款：'+a.name+' '+(+close.slice(5,7))+'月帳單',source:'auto'});
      S.txs.push(rec);made.push(rec);
    }
  });
  if(!made.length)return;
  save();render();toast('已自動記繳卡費 '+money(sumA(made))+'，記得和帳單核對');
}
const isLifeT=t=>t.type==='expense'&&t.cat!=='墊款'&&t.cat!=='投資';
/* ---------- 代墊與收回（欠我錢）----------
   代墊 = 轉帳：付款帳戶 → 欠我錢（cat 代墊，sub 人名）。收回 = 轉帳：欠我錢 → 收款帳戶（cat 收回，sub 人名；沒分人的舊帳 sub 為空）。
   轉帳不算花費也不算收入，所以預算、今日可花、走勢與圓餅都不受影響。
   每人待收 = 代墊合計 − 收回合計；舊帳 = 欠我錢餘額 − 所有有名字的待收。 */
const isDai=t=>t.type==='transfer'&&t.cat==='代墊'&&t.to==='recv';
const isShou=t=>t.type==='transfer'&&t.cat==='收回'&&t.from==='recv';
const parseRef=r=>String(r||'').split(',').map(x=>{const i=x.lastIndexOf(':');return i>0?{id:x.slice(0,i),a:Math.round(Number(x.slice(i+1)))||0}:null}).filter(x=>x&&x.a>0);
const mkRef=al=>al.filter(x=>x.a>0).map(x=>x.id+':'+x.a).join(',');
/* 每人的逐筆待收：項目 = 代墊轉帳 + 舊帳項目（S.legacy.items，只是拆開欠我錢的起始金額，不是交易）。
   收回有 ref（id:金額,…）就照 ref 沖；沒有 ref 的（或 ref 對不上的部分）從最舊的項目開始沖，只用來顯示。
   舊帳項目金額 0 = 金額待確認（unk）。 */
let _ri=null,_riv=-1;
function recvInfo(){
  if(_ri&&_riv===ver)return _ri;
  const per=new Map(),oldCols=[];
  const get=k=>{let p=per.get(k);if(!p){p={n:k,dai:0,leg:0,got:0,over:0,items:[],cols:[],alloc:new Map(),unk:[]};per.set(k,p)}return p};
  (S.people||[]).forEach(n=>{n=String(n||'').trim();if(n)get(n)});
  ledger().list.forEach((t,i)=>{
    const d=isDai(t);if(!d&&!isShou(t))return;
    const k=(t.sub||'').trim();
    if(!k){if(!d)oldCols.push(t);return}
    const p=get(k);
    if(d){p.dai+=t.amount;p.items.push({id:t.id,date:t.date,note:t.note||'',amount:t.amount,rem:t.amount,kind:'dai',seq:i})}
    else{p.got+=t.amount;p.cols.push(t)}
  });
  ((S.legacy&&S.legacy.items)||[]).forEach((x,i)=>{
    const k=(x.person||'').trim();if(!k)return;const p=get(k),a=Math.round(Number(x.amount))||0;
    const it={id:x.id,date:x.date||'',note:x.note||'',amount:a,rem:a,kind:'old',seq:-100000+i,unk:!!x.unk&&!a};
    p.leg+=a;p.items.push(it);if(it.unk)p.unk.push(it);
  });
  let named=0,legTouched=false;
  per.forEach(p=>{
    p.items.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.seq-b.seq);
    const by=new Map(p.items.map(x=>[x.id,x])),ex=new Map();
    p.cols.forEach(c=>{
      let e=0;const hit=[];
      parseRef(c.ref).forEach(r=>{const it=by.get(r.id);if(!it)return;const m=Math.min(r.a,it.rem,c.amount-e);if(m>0){it.rem-=m;e+=m;hit.push(it.id)}});
      ex.set(c.id,e);p.alloc.set(c.id,hit);
    });
    p.cols.forEach(c=>{
      let left=c.amount-ex.get(c.id);const hit=p.alloc.get(c.id);
      for(const it of p.items){if(left<=0)break;if(it.rem>0){const m=Math.min(left,it.rem);it.rem-=m;left-=m;if(!hit.includes(it.id))hit.push(it.id)}}
      if(left>0)p.over+=left;
    });
    p.open=p.items.filter(x=>x.rem>0);
    if(p.items.some(x=>x.kind==='old'&&x.rem<x.amount))legTouched=true;
    p.out=p.dai+p.leg-p.got;named+=p.out;
    p.first=p.open.length?(p.open[0].date||''):'';
  });
  const bal=balances().recv||0,all=[...per.values()],ord=n=>{const i=(S.people||[]).indexOf(n);return i<0?1e6:i};
  const zero=all.filter(p=>p.out<=0).sort((a,b)=>ord(a.n)-ord(b.n)||(a.n<b.n?-1:1));
  _ri={bal,old:bal-named,per,oldCols,legTouched,list:all.filter(p=>p.out>0).sort((a,b)=>b.out-a.out),paid:zero};
  _riv=ver;return _ri;
}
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
  const dai=isDai(t),shou=isShou(t),who=(t.sub||'').trim();
  const title=t.note||(dai?'代墊 '+who:shou?'收回 '+(who||'舊帳'):t.type==='transfer'?'轉帳':t.type==='adjust'?'餘額調整':t.cat);
  const sub=t.type==='adjust'?'餘額調整 · '+acct(t.from):dai?'代墊 '+who+' · '+acct(t.from)+' → '+acct(t.to):shou?'收回 '+(who||'舊帳')+' · '+acct(t.from)+' → '+acct(t.to):t.type==='transfer'?acct(t.from)+' → '+acct(t.to):t.type==='income'?(t.cat||'收入')+' · '+acct(t.to):(t.cat+(t.sub?'／'+t.sub:''))+' · '+acct(t.from)+(t.jko?'（街口）':'');
  const dpre=o.date?t.date.slice(5).replace('-','/')+' ':'';
  const pkl=t.type==='expense'?pkLabel(t.pk):t.type==='income'&&t.pk==='next'?'算 '+(+incMonth(t).slice(5))+'月收入':'';
  const tags=(pkl?`<span class="tag">${esc(pkl)}</span>`:'')+(t.sp?`<span class="tag w">女朋友 ${money(t.sp)}</span>`:'')+(t._src?`<span class="tag">原分類 ${esc(t._src)}</span>`:'')+(t._spOut?`<span class="tag">已扣女朋友 ${money(t._spOut)}</span>`:'');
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
  Q1={p,amt:'',date:addDays(off),sp:false,pk:'',oth:false,oths:[],note:''};PADT=Q1;renderQuick();
}
// 快捷鍵勾「女朋友」：花在她身上的金額，沒填就是一半，最多整筆
function qspRead(){if(g('qsp'))Q1.sp=g('qsp').checked;const e=g('qspa');if(e)Q1.spa=e.value.trim()}
function qspAmt(amt){if(!Q1.sp)return 0;const v=Math.round(Number(Q1.spa));return v>0?Math.min(v,amt):Math.round(amt/2)}
function renderQuick(){
  const p=Q1.p,hasNote=!!p.note;
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">${esc(p.name)}</b><button class="btn sm" data-act="close">取消</button></div>
  <div class="mute">${esc(acct(p.from))}${p.jko?'（經街口）':''}，${esc(p.cat)}${p.sub?'／'+esc(p.sub):''}${hasNote?'，備註「'+esc(p.note)+'」':''}</div>
  <div id="qa" class="big">$${Q1.amt?Number(Q1.amt).toLocaleString('en-US'):'0'}</div>
  ${padHtml()}
  <div class="row" id="qchips" style="gap:6px;margin:0 0 10px">${[[0,'今天'],[-1,'昨天'],[-2,'前天']].map(([o,n])=>`<button class="btn sm${addDays(o)===Q1.date?' pri':''}" data-act="qd" data-d="${addDays(o)}">${n} ${addDays(o).slice(5).replace('-','/')}</button>`).join('')}<label class="row mute" style="margin:0 0 0 auto;gap:6px"><input id="qsp" type="checkbox"${Q1.sp?' checked':''}> 女朋友</label></div>
  <div id="qspbox" class="row" style="display:${Q1.sp?'flex':'none'};flex-wrap:nowrap;gap:8px;align-items:center;margin:0 0 10px"><span class="mute" style="white-space:nowrap">花在她身上</span><input id="qspa" type="number" inputmode="numeric" placeholder="一半" value="${Q1.spa||''}" style="flex:1;min-width:0"><button class="btn sm" data-act="qsphalf">一半</button><button class="btn sm" data-act="qspall">全部</button></div>
  <div class="row pkrow"><span class="mute">口袋</span>${pkChips(Q1.pk,'qpk','qpkc')}</div>
  <label class="row mute" style="margin:0 0 10px;gap:6px"><input id="qoth" type="checkbox"${Q1.oth?' checked':''}> 含別人的份（下一步填是誰、多少）</label>
  <button class="btn pri" id="qgo" style="width:100%;font-size:17px;min-height:52px" data-act="${hasNote&&!Q1.oth?'qsave':'qnext'}">${hasNote&&!Q1.oth?'儲存':'下一步，填備註'}</button>`);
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
  Q1.amount=Number(Q1.amt)||0;
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">${esc(p.name)}</b><button class="btn sm" data-act="close">取消</button></div>
  <div class="big">${money(Number(Q1.amt))}</div>
  <label for="qn">備註${p.note?'（這個快捷鍵固定用「'+esc(p.note)+'」）':'（不填就用「'+esc(p.name)+'」）'}</label><input id="qn" placeholder="品項、店家" autocomplete="off" value="${esc(p.note?'':Q1.note||'')}"${p.note?' disabled':''}>
  ${notes.length&&!p.note?`<div class="mute" style="margin-top:10px">最近用過</div><div class="chips">${notes.map(n=>`<button data-act="qchip" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>`:''}
  ${othBody(Q1)}
  <div class="row" style="flex-wrap:nowrap;margin-top:8px"><button class="btn" style="flex:1" data-act="qback">上一步</button><button class="btn pri" style="flex:2;font-size:17px;min-height:52px" data-act="qsave">儲存</button></div>`);
  othUpd();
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
  if(g('eoth')){
    othRead();
    if(Q1.oth)return saveWithOthers({date:Q1.date,amount:amt,from:p.from,cat:p.cat,sub:p.sub||'',jko:!!p.jko,sp:qspAmt(amt),fixed:FIXEDSUB.includes(p.sub),est:false,note,source:'快捷',pk:Q1.pk||'',oths:Q1.oths});
  }
  const rec={id:uid(),ts:Date.now(),date:Q1.date,amount:amt,type:'expense',from:p.from,to:'',cat:p.cat,sub:p.sub||'',jko:!!p.jko,sp:qspAmt(amt),fixed:FIXEDSUB.includes(p.sub),est:false,note,source:'快捷',status:'ok',pk:Q1.pk||''};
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

/* ---------- 記一筆、轉帳、收入、代墊、收回 ---------- */
const TYPES=[['expense','支出'],['income','收入'],['transfer','轉帳'],['dai','代墊'],['shou','收回']];
const acctOk=id=>S.accounts.some(a=>a.id===id);
function lastAcct(pred,key,fb){
  const L=ledger().list;
  for(let i=L.length-1;i>=0;i--)if(pred(L[i])&&acctOk(L[i][key])&&L[i][key]!=='recv')return L[i][key];
  return acctOk(fb)?fb:(S.accounts.find(a=>a.id!=='recv')||{id:'cash'}).id;
}
function initDai(t){
  t.type='dai';t.cat='代墊';t.sub='';t.to='recv';t.people=t.people||[];t.mode=t.mode||'per';
  if(!t.from||t.from==='recv')t.from=lastAcct(isDai,'from','cash');
}
function initShou(t){
  t.type='shou';t.cat='收回';t.sub='';t.from='recv';
  if(!t.to||t.to==='recv')t.to=lastAcct(isShou,'to','taishin');
  if(t.person===undefined){const R=recvInfo();t.person=R.list[0]?R.list[0].n:''}
}
function entrySheet(t,type){
  const isNew=!t;
  t=t||{type:type||'expense',date:today(),from:'cash',to:'taishin',cat:type==='income'?'薪資':'飲食',sub:'',jko:false,note:'',amount:''};
  if(isNew&&type==='transfer'){t.from='taishin';t.to='cash'}
  if(!isNew){
    if(isDai(t))t={...t,type:'dai',people:[{n:(t.sub||'').trim(),a:String(t.amount)}],mode:'own'};
    else if(isShou(t))t={...t,type:'shou',person:(t.sub||'').trim()};
  }
  window._ed={...t,isNew};
  if(isNew&&type==='dai'){window._ed.from='';initDai(window._ed)}
  if(isNew&&type==='shou')initShou(window._ed);
  if(isNew){PADT={amt:''};renderEntryPad()}else renderEntry();
}
/* 從欠我錢頁直接收回：金額先帶入那個人的全部待收，可以改成部分收回 */
function openShou(name){
  const R=recvInfo(),p=name===''?null:R.per.get(name),out=name===''?R.old:(p?p.out:0);
  window._ed={type:'shou',isNew:true,date:today(),from:'recv',to:'',cat:'收回',sub:'',note:'',amount:Math.max(0,Math.round(out)),person:name,amtAuto:true};
  initShou(window._ed);renderEntry();
}
function openDai(name){
  entrySheet(null,'dai');
  if(name)window._ed.people=[{n:name,a:''}];
}
/* 新增一筆：先輸入金額（跟快捷鍵同一組數字鍵），再「下一步」填細節；修改舊的一筆直接進細節，點金額可重新輸入 */
function renderEntryPad(){
  const t=window._ed,nm={income:'收入',transfer:'轉帳',dai:'代墊',shou:'收回'}[t.type]||'記一筆';
  const hint={transfer:'轉帳金額',income:'收入金額',dai:'每人金額（下一步可改成各自填）',shou:'收回金額'}[t.type]||'金額';
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">${nm}</b><button class="btn sm" data-act="${t.isNew&&!t.padBack?'close':'eback'}">取消</button></div>
  <div class="mute">${hint}，輸入完按下一步</div>
  <div id="qa" class="big">$${PADT.amt?Number(PADT.amt).toLocaleString('en-US'):'0'}</div>
  ${padHtml()}
  <button class="btn pri" style="width:100%;font-size:17px;min-height:52px" data-act="enext">${t.padBack?'完成':'下一步'}</button>`);
}
const daiTotal=t=>t.mode==='per'?(t.people||[]).length*(Number(t.amount)||0):(t.people||[]).reduce((s,p)=>s+(Number(p.a)||0),0);
function daiNames(){
  const out=[],L=ledger().list;
  for(let i=L.length-1;i>=0&&out.length<12;i--){const t=L[i];if(isDai(t)&&t.sub&&!out.includes(t.sub))out.push(t.sub)}
  (S.people||[]).forEach(n=>{if(out.length<16&&!out.includes(n))out.push(n)});
  return out;
}
function updDaiTot(){
  const t=window._ed,n=(t.people||[]).length;
  if(g('dtot'))g('dtot').textContent=n?'共 '+n+' 人，合計 '+money(daiTotal(t)):'還沒有加入對象';
  if(g('dtot2'))g('dtot2').textContent=money(daiTotal(t));
}
function daiBody(t){
  const per=t.mode==='per',P=t.people||[],names=daiNames(),A=S.accounts.filter(a=>a.id!=='recv').map(a=>[a.id,a.name]);
  return `<div class="row" style="flex-wrap:nowrap"><div style="flex:1"><label for="ed">日期</label><input id="ed" type="date" value="${esc(t.date)}"></div><div style="flex:1"><label>${per?'每人金額':'合計'}</label>${per?`<button class="btn amtb" data-act="epad" aria-label="修改金額"><b class="amt">${money(Number(t.amount)||0)}</b>${ic('pencil-simple')}</button>`:`<div class="btn amtb" style="cursor:default"><b class="amt" id="dtot2">${money(daiTotal(t))}</b></div>`}</div></div>
  <label for="ef">付款帳戶</label><select id="ef">${opts(A,t.from)}</select>
  <label>代墊給誰（可以選好幾位）</label>
  ${names.length?`<div class="chips" style="margin:2px 0">${names.map(n=>`<button class="${P.some(p=>p.n===n)?'on':''}" data-act="dname" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>`:''}
  <div class="row" style="flex-wrap:nowrap"><input id="dpn" placeholder="輸入名字" autocomplete="off"><button class="btn" data-act="dadd" style="flex:none">加入</button></div>
  ${P.map((p,i)=>`<div class="row prs" style="flex-wrap:nowrap"><b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(p.n)}</b>${per?`<span class="mute">${money(Number(t.amount)||0)}</span>`:`<input class="dpa" data-i="${i}" type="number" inputmode="numeric" value="${esc(p.a)}" placeholder="金額" style="width:110px">`}<button class="btn ico" data-act="drm" data-i="${i}" aria-label="移除 ${esc(p.n)}">${ic('x')}</button></div>`).join('')}
  <div class="seg sm" style="margin-top:8px"><button class="${per?'on':''}" data-act="dmode" data-v="per">每人同額</button><button class="${per?'':'on'}" data-act="dmode" data-v="own">各自填</button></div>
  <div class="mute" id="dtot" style="margin-top:6px;font-size:14px">${P.length?'共 '+P.length+' 人，合計 '+money(daiTotal(t)):'還沒有加入對象'}</div>`;
}
/* 收回時勾選「還的是哪幾筆」：只在新增時出現；勾選合計會帶進金額，之後可以改小（部分收回） */
function shouItems(t){
  if(!t.isNew||!t.person)return {open:[],paid:[]};
  const p=recvInfo().per.get(t.person);
  return p?{open:p.open,paid:p.items.filter(x=>x.rem<=0&&x.amount>0)}:{open:[],paid:[]};
}
function shouPick(el){
  const t=window._ed,I=shouItems(t),ck=[...document.querySelectorAll('.eck')];
  if(el.id==='eall')ck.forEach(c=>{c.checked=el.checked});
  t.sel=ck.filter(c=>c.checked).map(c=>c.dataset.id);
  const a=g('eall');if(a)a.checked=ck.length>0&&ck.every(c=>c.checked);
  const sum=I.open.filter(x=>t.sel.includes(x.id)).reduce((s,x)=>s+x.rem,0);
  if(sum>0){t.amount=sum;t.amtAuto=false}
  else{const R=recvInfo(),p=R.per.get(t.person);t.amount=Math.max(0,Math.round(p?p.out:0));t.amtAuto=true}
  if(g('eamt'))g('eamt').textContent=money(Number(t.amount)||0);
}
function shouItemsHtml(t){
  const I=shouItems(t);if(!I.open.length&&!I.paid.length)return '';
  const sel=t.sel||[];
  const row=(x,ck)=>`<label class="psit"${ck?'':' style="opacity:.55"'}>${ck?`<input type="checkbox" class="eck" data-id="${esc(x.id)}"${sel.includes(x.id)?' checked':''}>`:''}<span class="l"><b>${esc(x.note||(x.kind==='old'?'舊帳':'代墊'))}</b><span class="mute">${x.date?esc(shortD(x.date)):'沒有日期'}${x.kind==='old'?' · 舊帳':''}${ck&&x.rem<x.amount?' · 原 '+money(x.amount):''}</span></span><span class="amt">${money(ck?x.rem:x.amount)}</span></label>`;
  return `${I.open.length?`<div class="row sp" style="margin-top:10px"><b>還的是哪幾筆（可不勾）</b><label class="row" style="margin:0;color:var(--ink);font-size:14px"><input type="checkbox" id="eall"${I.open.every(x=>sel.includes(x.id))?' checked':''}> 全選</label></div>${I.open.map(x=>row(x,true)).join('')}<div class="mute" style="font-size:13px">不勾就從最舊的一筆開始沖；勾了之後金額可以改小，只還一部分。</div>`:''}
  ${I.paid.length?`<details style="margin-top:8px"><summary class="mute">已還 ${I.paid.length} 筆</summary>${I.paid.map(x=>row(x,false)).join('')}</details>`:''}`;
}
function shouBody(t){
  const R=recvInfo(),A=S.accounts.filter(a=>a.id!=='recv').map(a=>[a.id,a.name]);
  const o=R.list.map(p=>[p.n,p.n+'（待收 '+money(p.out)+'）']);
  o.push(['','舊帳（沒分人）'+(R.old>0?'（待收 '+money(R.old)+'）':'')]);
  if(t.person&&!R.list.some(p=>p.n===t.person))o.unshift([t.person,t.person+'（已還清）']);
  return `<div class="row" style="flex-wrap:nowrap"><div style="flex:1"><label for="ed">日期</label><input id="ed" type="date" value="${esc(t.date)}"></div><div style="flex:1"><label>收回金額</label><button class="btn amtb" data-act="epad" aria-label="修改金額"><b class="amt" id="eamt">${money(Number(t.amount)||0)}</b>${ic('pencil-simple')}</button></div></div>
  <label for="epp">誰還的</label><select id="epp" data-act="epp">${opts(o,t.person||'')}</select>
  ${shouItemsHtml(t)}
  <label for="et">收進哪個帳戶</label><select id="et">${opts(A,t.to)}</select>`;
}
/* ---------- 含別人的份（115.12.19.01-d）：一筆支出拆成「我的份」＋每人一筆代墊 ---------- */
const othSum=t=>(t.oths||[]).reduce((s,p)=>s+(Math.round(Number(p.a))||0),0);
function othBody(t){
  const names=daiNames().slice(0,6),R=t.oths||[];
  return `<label class="row" style="margin-top:12px"><input id="eoth" type="checkbox" data-act="eoth"${t.oth?' checked':''}> 含別人的份（先幫別人付，之後收回）</label>`+(t.oth?`<div id="othbox">
  ${names.length?`<div class="chips" style="margin:6px 0 2px">${names.map(n=>`<button class="${R.some(p=>p.n.trim()===n)?'on':''}" data-act="ochip" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>`:''}
  ${R.map((p,i)=>`<div class="row prs" style="flex-wrap:nowrap"><input class="opn" data-i="${i}" value="${esc(p.n)}" placeholder="名字" autocomplete="off"><input class="opa" data-i="${i}" type="number" inputmode="numeric" value="${esc(p.a)}" placeholder="金額" style="width:100px;flex:none"><button class="btn ico" data-act="orm" data-i="${i}" aria-label="移除">${ic('x')}</button></div>`).join('')}
  <div class="row" style="margin-top:6px"><button class="btn sm" data-act="oadd">${ic('plus')} 再加一人</button></div>
  <div id="othsum" class="mute" style="margin-top:6px;font-size:14px"></div></div>`:'');
}
const othT=()=>g('qn')?Q1:window._ed; // 快捷鍵備註頁用 Q1，記一筆用 _ed
const readOthRows=t=>{document.querySelectorAll('.opn').forEach(e=>{t.oths[+e.dataset.i].n=e.value});document.querySelectorAll('.opa').forEach(e=>{t.oths[+e.dataset.i].a=e.value})};
function othRead(){if(g('qn')){Q1.note=g('qn').value;Q1.oth=g('eoth').checked;readOthRows(Q1)}else readEntry()}
const othRedraw=()=>g('qn')?renderQuickNote():renderEntry();
function othUpd(){
  const t=othT(),e=g('othsum');if(!e||!t)return;
  const tot=Number(t.amount)||0,o=othSum(t),own=tot-o;
  e.className=own<0?'low':'mute';
  e.textContent=own<0?'別人的份加起來 '+money(o)+'，比總額 '+money(tot)+' 多':own===0?'別人的份 '+money(o)+'，沒有我自己的份（全部代墊）':'我的份 '+money(own)+'，別人的份 '+money(o);
}
function othAdd(t,name){
  if(!t.oths)t.oths=[];
  const first=!t.oths.length,a=first&&t.amount?String(Math.round(Number(t.amount)/2)):'';
  const e=t.oths.find(p=>!p.n.trim());
  if(e){e.n=name||'';if(!e.a&&first)e.a=a}else t.oths.push({n:name||'',a});
}
function saveWithOthers(t){
  const tot=t.amount;
  const R=(t.oths||[]).map(p=>({n:(p.n||'').trim(),a:Math.round(Number(p.a))||0,raw:String(p.a||'').trim()})).filter(p=>p.n||p.raw);
  if(!R.length){toast('先填別人是誰、多少錢');return}
  if(R.some(p=>!p.n)){toast('每一列都要填名字');return}
  if(R.some(p=>p.a<=0)){toast('每個人都要填金額');return}
  if(new Set(R.map(p=>p.n)).size<R.length){toast('名字不能重複');return}
  if(t.from==='recv'){toast('付款帳戶不能是欠我錢');return}
  const o=R.reduce((s,p)=>s+p.a,0),own=tot-o;
  if(own<0){toast('別人的份加起來不能超過 '+money(tot));return}
  addPeople(R.map(p=>p.n));
  const recs=[];
  if(own>0)recs.push(mkT({date:t.date,amount:own,type:'expense',from:t.from,to:'',cat:t.cat,sub:t.sub,fixed:fixedOf(t),est:!!t.est,jko:!!t.jko,sp:t.sp?Math.min(t.sp,own):0,oneoff:!!t.oneoff,pk:t.pk||'',note:t.note,source:t.source||'手動',ts:Date.now()}));
  R.forEach((p,i)=>recs.push(mkT({type:'transfer',from:t.from,to:'recv',cat:'代墊',sub:p.n,note:t.note,date:t.date,amount:p.a,source:t.source||'手動',ts:Date.now()+1+i})));
  recs.forEach(r=>S.txs.push(r));
  const oth=R.map(p=>p.n+' '+money(p.a)).join('、');
  save();closeSheet();render();
  toast(own>0?'已記 我的份 '+money(own)+'＋代墊 '+oth:'已記 代墊 '+oth+'（沒有我自己的份）',()=>delTxs(recs.map(r=>r.id)));
}
/* 記一筆的「最近用過」備註：同類型、同分類（有選子分類就同子分類）用過的備註，新的在前，最多 6 個 */
function enChips(type,cat,sub){
  if(type!=='expense'&&type!=='income')return '';
  const seen=new Set(),out=[],L=ledger().list;
  for(let i=L.length-1;i>=0&&out.length<6;i--){
    const t=L[i];
    if(t.type!==type||t.cat!==cat||(sub&&t.sub!==sub)||t.source==='對帳')continue;
    const n=(t.note||'').trim();if(!n||seen.has(n))continue;
    seen.add(n);out.push(n);
  }
  return out.length?`<div class="mute" style="margin-top:8px">最近用過</div><div class="chips">${out.map(n=>`<button data-act="enchip" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>`:'';
}
function renderEntry(){
  const t=window._ed,A=S.accounts.map(a=>[a.id,a.name]),C=Object.keys(S.cats).map(c=>[c,c]);
  const dai=t.type==='dai',shou=t.type==='shou',std=!dai&&!shou;
  const title=t.isNew?(dai?'代墊':shou?'收回':'記一筆'):'修改';
  const conv=(!t.isNew&&t.id)?(t.type==='expense'&&t.cat==='墊款'?`<button class="btn" style="width:100%;margin-top:10px" data-act="split" data-id="${esc(t.id)}">${ic('users-three')} 拆成代墊（分給每個人）</button>`:t.type==='income'&&t.cat==='墊款歸還'?`<button class="btn" style="width:100%;margin-top:10px" data-act="tocol" data-id="${esc(t.id)}">${ic('arrow-u-down-left')} 改成收回（記到某個人）</button>`:''):'';
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">${title}</b><button class="btn sm" data-act="close">取消</button></div>
  <label>類型</label><div class="seg s5">${TYPES.map(([v,n])=>`<button class="${t.type===v?'on':''}" data-act="etype" data-v="${v}">${n}</button>`).join('')}</div>
  ${t.type==='transfer'?'<div class="note">轉帳（領現金、街口儲值、帳戶互轉）不會算進花費。</div>':''}
  ${dai?'<div class="note">代墊是先幫別人付錢，錢會記到「欠我錢」，不算花費。</div>':''}
  ${shou?'<div class="note">收回是別人還錢，不算收入。</div>':''}
  ${dai?daiBody(t):shou?shouBody(t):`<div class="row" style="flex-wrap:nowrap"><div style="flex:1"><label for="ed">日期</label><input id="ed" type="date" value="${esc(t.date)}"></div><div style="flex:1"><label>金額</label><button class="btn amtb" data-act="epad" aria-label="修改金額"><b class="amt">${money(Number(t.amount)||0)}</b>${ic('pencil-simple')}</button></div></div>`}
  ${std&&t.type!=='income'?`<label for="ef">${t.type==='transfer'?'從':'付款帳戶'}</label><select id="ef">${opts(A,t.from)}</select>`:''}
  ${std&&t.type!=='expense'?`<label for="et">${t.type==='transfer'?'到':'入帳帳戶'}</label><select id="et">${opts(A,t.to)}</select>`:''}
  ${t.type==='income'?`<label for="eic">收入類別</label><select id="eic">${opts(INCC.map(c=>[c,c]),INCC.includes(t.cat)?t.cat:'薪資')}</select>
  <label class="row" style="margin-top:12px"><input id="enx" type="checkbox"${nxOn(t)?' checked':''}> <span id="enxl">${nxLabel(t.date)}</span></label>
  <div class="mute">日期和帳戶餘額不變，只有儀表板的收入改算到下個月。</div>`:''}
  ${t.type==='expense'?`<div class="row" style="flex-wrap:nowrap"><div style="flex:1"><label for="ec">分類</label><select id="ec" data-act="ecat">${opts(C,t.cat)}</select></div><div style="flex:1"><label for="es">子分類</label><select id="es">${subOpts(t.cat,t.sub)}</select></div></div>
  <label class="row" style="margin-top:12px"><input id="ej" type="checkbox"${t.jko?' checked':''}> 經由街口付款</label>
  <label class="row" style="margin-top:6px"><input id="esp" type="checkbox"${t.sp?' checked':''}> 花在女朋友身上（算進娛樂購物）</label>
  <div id="spbox" style="display:${t.sp?'block':'none'}"><label for="espa">花在女朋友身上的金額（預設同價，可改）</label><input id="espa" type="number" inputmode="numeric" value="${esc(t.sp||'')}"></div>
  <label>口袋（預備金、專款的支出不算每月預算）</label>${pkChips(t.pk||'','epk','epkc')}
  <label class="row" style="margin-top:6px"><input id="eest" type="checkbox"${t.est?' checked':''}> 金額是估計的（補記總額）</label>${t.isNew?othBody(t):''}`:''}
  <label for="en">備註</label><input id="en" value="${esc(t.note)}" placeholder="品項、店家"><div id="enchips">${enChips(t.type,t.cat,t.sub)}</div>
  <button class="btn pri" style="width:100%;margin-top:14px;min-height:50px" data-act="esave">儲存</button>
  ${conv}
  ${t.isNew?'':'<button class="btn warn" style="width:100%;margin-top:10px" data-act="delcur">刪除這筆</button>'}`);
  othUpd();
}
function readEntry(){
  const t=window._ed;
  t.date=g('ed').value||today();t.note=g('en').value;
  if(g('ef'))t.from=g('ef').value;if(g('et'))t.to=g('et').value;
  if(g('ec'))t.cat=g('ec').value;if(g('eic'))t.cat=g('eic').value;if(g('es'))t.sub=g('es').value;if(g('ej'))t.jko=g('ej').checked;
  if(g('eest'))t.est=g('eest').checked;
  if(g('esp'))t.sp=g('esp').checked?(Number(g('espa').value)||Number(t.amount)||0):0;
  if(g('epp'))t.person=g('epp').value;
  if(g('eoth')){t.oth=g('eoth').checked;readOthRows(t)}
}
const mkT=o=>({id:uid(),ts:Date.now(),cat:'',fixed:false,est:false,jko:false,sp:0,oneoff:false,pk:'',source:'手動',status:'ok',note:'',sub:'',...o});
function delTxs(ids){S.txs=S.txs.filter(t=>!ids.includes(t.id));S.deleted=(S.deleted||[]).concat(ids).slice(-500);save();render()}
function addPerson(t,n){
  n=(n||'').trim();if(!n||t.people.some(p=>p.n===n))return;
  t.people.push({n,a:t.mode==='own'&&t.amount?String(t.amount):''});
}
function saveDai(){
  readEntry();const t=window._ed;
  const pn=g('dpn');if(pn&&pn.value.trim())addPerson(t,pn.value);
  const P=t.people||[],per=t.mode==='per';
  if(!P.length){toast('先加入代墊的對象');return}
  if(t.from==='recv'){toast('付款帳戶不能是欠我錢');return}
  const amts=P.map(p=>Math.round(per?Number(t.amount):Number(p.a)));
  if(amts.some(a=>!(a>0))){toast(per?'先輸入金額':'每個人都要填金額');return}
  addPeople(P.map(p=>p.n));
  const base=i=>mkT({ts:Date.now()+i,date:t.date,amount:amts[i],type:'transfer',from:t.from,to:'recv',cat:'代墊',sub:P[i].n,note:t.note});
  if(t.isNew){
    const recs=P.map((p,i)=>base(i));recs.forEach(r=>S.txs.push(r));
    const tot=amts.reduce((s,a)=>s+a,0);
    save();closeSheet();render();toast('已記代墊 '+P.length+' 人，共 '+money(tot),()=>{delTxs(recs.map(r=>r.id))});
  }else{
    const i0=S.txs.findIndex(x=>x.id===t.id);
    if(i0>=0){const r=base(0);S.txs[i0]={...S.txs[i0],...r,id:t.id,ts:S.txs[i0].ts||r.ts,source:S.txs[i0].source}}
    for(let i=1;i<P.length;i++)S.txs.push(base(i));
    save();closeSheet();render();toast('已更新');
  }
}
function saveShou(){
  readEntry();const t=window._ed;t.amount=Math.round(Number(t.amount))||0;
  if(!t.amount){toast('先輸入金額');return}
  if(!t.to||t.to==='recv'){toast('請選收款帳戶');return}
  const who=(t.person||'').trim();
  const rec=mkT({id:t.id||uid(),date:t.date,amount:t.amount,type:'transfer',from:'recv',to:t.to,cat:'收回',sub:who,note:t.note,source:t.isNew?'手動':t.source});
  if(t.isNew&&who&&(t.sel||[]).length){
    const sel=shouItems(t).open.filter(x=>t.sel.includes(x.id)),tot=sel.reduce((s,x)=>s+x.rem,0);
    if(t.amount>tot){toast('金額不能超過勾選合計 '+money(tot));return}
    const r=mkRef(allocSel(sel,t.amount));if(r)rec.ref=r;
  }
  addPeople([who]);
  if(t.isNew){S.txs.push(rec);afterAdd(rec,'已收回 '+money(t.amount)+(who?'（'+who+'）':''))}
  else{
    const i=S.txs.findIndex(x=>x.id===t.id),old=S.txs[i];
    S.txs[i]={...old,...rec,ts:old.ts||rec.ts};
    if(old.ref&&(old.amount!==rec.amount||(old.sub||'').trim()!==who))delete S.txs[i].ref; // 金額或人改了，原本的連結不準，改回從最舊的沖
    save();closeSheet();render();toast('已更新')}
}
function saveEntry(){
  if(window._ed.type==='dai')return saveDai();
  if(window._ed.type==='shou')return saveShou();
  readEntry();const t=window._ed;
  t.amount=Number(t.amount)||0;
  if(!t.amount){toast('先輸入金額');return}
  if(t.type==='transfer'&&t.from===t.to){toast('轉出和轉入不能是同一個帳戶');return}
  if(t.isNew&&t.type==='expense'&&t.oth)return saveWithOthers(t);
  const rec={id:t.id||uid(),date:t.date,amount:t.amount,type:t.type,from:t.type==='income'?'':t.from,to:t.type==='expense'?'':t.to,cat:(t.type==='expense'||t.type==='income')?t.cat:'',sub:t.type==='expense'?t.sub:'',fixed:t.type==='expense'&&fixedOf(t),est:!!t.est,jko:t.type==='expense'&&!!t.jko,sp:t.type==='expense'?(t.sp||0):0,oneoff:t.type==='expense'&&!!t.oneoff,pk:t.type==='expense'?(t.pk||''):t.type==='income'&&nxOn(t)?'next':'',note:t.note,source:t.isNew?'手動':t.source,status:'ok'};
  if(t.isNew){
    rec.ts=Date.now();S.txs.push(rec);
    afterAdd(rec,t.type==='income'?'已記 +'+money(t.amount):t.type==='transfer'?'已記轉帳 '+money(t.amount):'已記 −'+money(t.amount));
  }else{
    const i=S.txs.findIndex(x=>x.id===t.id);S.txs[i]={...S.txs[i],...rec};
    save();closeSheet();render();toast('已更新');
  }
}

/* ---------- 舊紀錄轉換（一次一筆，使用者自己按）----------
   舊的「墊款」支出拆成代墊、「墊款歸還」收入改成收回：刪掉原本那筆（進 S.deleted，同步才不會復活），另建新的。
   復原時原紀錄會用新的 id 補回去，避免被同步的刪除清單擋掉。 */
let SP=null;
function restoreOrig(o,ids){
  S.txs=S.txs.filter(x=>!ids.includes(x.id));S.deleted=(S.deleted||[]).concat(ids).slice(-500);
  S.txs.push({...o,id:uid()});save();render();
}
function replaceOrig(o,news,msg){
  S.txs=S.txs.filter(x=>x.id!==o.id);S.deleted=(S.deleted||[]).concat(o.id).slice(-500);
  news.forEach(n=>S.txs.push(n));
  save();closeSheet();render();toast(msg,()=>restoreOrig(o,news.map(n=>n.id)));
}
function splitSheet(id){
  const o=S.txs.find(x=>x.id===id);if(!o)return;
  SP={id,o,people:[{n:'',a:''},{n:'',a:''}]};renderSplit();
}
function spRead(){
  document.querySelectorAll('.spn').forEach(e=>{SP.people[+e.dataset.i].n=e.value});
  document.querySelectorAll('.spa').forEach(e=>{SP.people[+e.dataset.i].a=e.value});
}
function spSum(){return SP.people.reduce((s,p)=>s+(Math.round(Number(p.a))||0),0)}
function spUpd(){
  const d=SP.o.amount-spSum(),e=g('spsum');if(!e)return;
  e.className=d===0?'mute':'low';
  e.textContent='合計 '+money(spSum())+'，原本 '+money(SP.o.amount)+(d===0?'，剛好':d>0?'，還差 '+money(d):'，多了 '+money(-d)); 
}
function renderSplit(){
  const o=SP.o,names=daiNames();
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">拆成代墊</b><button class="btn sm" data-act="spback">返回</button></div>
  <div class="note" style="background:var(--acc2);color:var(--ink)">${esc(o.date)}，${esc(acct(o.from))} 付了 ${money(o.amount)}${o.note?'，備註「'+esc(o.note)+'」':''}。拆好後，這筆會換成每人一筆代墊，帳戶餘額不變，只是錢記到「欠我錢」。</div>
  ${names.length?`<div class="chips" style="margin:2px 0">${names.map(n=>`<button data-act="spchip" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>`:''}
  ${SP.people.map((p,i)=>`<div class="row prs" style="flex-wrap:nowrap"><input class="spn" data-i="${i}" value="${esc(p.n)}" placeholder="名字" autocomplete="off"><input class="spa" data-i="${i}" type="number" inputmode="numeric" value="${esc(p.a)}" placeholder="金額" style="width:100px;flex:none"><button class="btn ico" data-act="sprm" data-i="${i}" aria-label="移除">${ic('x')}</button></div>`).join('')}
  <div class="row" style="margin-top:6px"><button class="btn sm" data-act="spadd">${ic('plus')} 加一人</button><button class="btn sm" data-act="speq">平均分</button>${spNames().length>=2?'<button class="btn sm" data-act="spnote">從備註帶入名字</button>':''}</div>
  <div id="spsum" class="mute" style="margin-top:8px;font-size:14px"></div>
  <button class="btn pri" style="width:100%;margin-top:12px;min-height:50px" data-act="spok">確定拆開</button>`);
  spUpd();
}
function spNames(){
  const o=SP&&SP.o;if(!o||!o.note)return [];
  return o.note.split(/[、,，;；\s\/＋+和及與]+/).map(s=>s.trim()).filter(s=>/^[\u4e00-\u9fa5]{2,4}$/.test(s));
}
function spEq(){
  const n=SP.people.length,tot=SP.o.amount,b=Math.floor(tot/n),r=tot-b*n;
  SP.people.forEach((p,i)=>{p.a=String(b+(i<r?1:0))});
}
function spOk(){
  spRead();const o=SP.o,P=SP.people.map(p=>({n:p.n.trim(),a:Math.round(Number(p.a))||0}));
  if(P.some(p=>!p.n)){toast('每一列都要填名字');return}
  if(new Set(P.map(p=>p.n)).size<P.length){toast('名字不能重複');return}
  if(P.some(p=>p.a<=0)){toast('每個人都要填金額');return}
  const tot=P.reduce((s,p)=>s+p.a,0);
  if(tot!==o.amount){toast('金額加起來要等於 '+money(o.amount));return}
  addPeople(P.map(p=>p.n));
  const news=P.map((p,i)=>mkT({ts:Date.now()+i,date:o.date,amount:p.a,type:'transfer',from:o.from,to:'recv',cat:'代墊',sub:p.n,note:o.note||''}));
  replaceOrig(o,news,'已拆成 '+P.length+' 筆代墊');
}
function tocolSheet(id){
  const o=S.txs.find(x=>x.id===id);if(!o)return;
  const R=recvInfo(),all=R.list.concat(R.paid);
  const hit=all.find(p=>o.note&&o.note.includes(p.n));
  SP={id,o,person:hit?hit.n:''};
  const opt=R.list.map(p=>[p.n,p.n+'（待收 '+money(p.out)+'）']).concat(R.paid.map(p=>[p.n,p.n+'（已還清）'])).concat([['','舊帳（沒分人）']]);
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">改成收回</b><button class="btn sm" data-act="spback">返回</button></div>
  <div class="note" style="background:var(--acc2);color:var(--ink)">${esc(o.date)}，${money(o.amount)} 進了 ${esc(acct(o.to))}${o.note?'，備註「'+esc(o.note)+'」':''}。改好後會變成「欠我錢」還來的錢，帳戶餘額不變，對方的待收會減少。</div>
  <label for="tcp">這是誰還的</label><select id="tcp">${opts(opt,SP.person)}</select>
  <label for="tcn">或直接輸入名字（有填就用這個）</label><input id="tcn" placeholder="名字" autocomplete="off">
  <button class="btn pri" style="width:100%;margin-top:14px;min-height:50px" data-act="tcok">確定改成收回</button>`);
}
function tcOk(){
  const o=SP.o,who=(g('tcn').value.trim()||g('tcp').value||'').trim();
  const to=o.to&&o.to!=='recv'&&acctOk(o.to)?o.to:lastAcct(()=>false,'to','taishin');
  const n=mkT({date:o.date,amount:o.amount,type:'transfer',from:'recv',to,cat:'收回',sub:who,note:o.note||''});
  if(who){ // ref：有金額剛好一樣的待收項目就連到它，沒有就不連（顯示時從最舊的沖）
    const p=recvInfo().per.get(who),hit=p&&p.open.find(x=>x.rem===o.amount);
    if(hit)n.ref=mkRef([{id:hit.id,a:o.amount}]);
    addPeople([who]);
  }
  replaceOrig(o,[n],'已改成收回'+(who?'（'+who+'）':'（舊帳）'));
}

/* ---------- 欠我錢：名單、逐筆收回、整理舊帳（115.12.19.01-c）----------
   S.people = 名單（有順序）。收回可以勾選項目，記一筆 收回 轉帳（sub=人，ref=沖掉哪些項目 id:金額,…）。
   舊帳項目 S.legacy.items 只是把欠我錢的起始金額拆開來看，不是交易，不改任何帳戶餘額；只有「沖銷」會記一筆調整。 */
function addPeople(names){
  let n=0;if(!Array.isArray(S.people))S.people=[];
  (names||[]).forEach(x=>{x=String(x||'').trim();if(x&&!S.people.includes(x)){S.people.push(x);n++}});
  return n;
}
const recvOpen=()=>{const a=S.accounts.find(x=>x.id==='recv');return Math.round((a&&a.open)||0)};
const oldLabel=()=>S.legacy&&S.legacy.done?'未分配舊帳':'舊帳（沒分人）';
function personData(name){
  const R=recvInfo();
  if(name==='')return {open:R.old>0?[{id:'unalloc',date:'',note:'',amount:R.old,rem:R.old,kind:'un'}]:[],out:R.old,cols:R.oldCols,alloc:new Map(),unk:[],items:[],R};
  const p=R.per.get(name)||{open:[],out:0,cols:[],alloc:new Map(),unk:[],items:[]};
  return {open:p.open,out:p.out,cols:p.cols,alloc:p.alloc,unk:p.unk,items:p.items,R};
}
let PS=null;
function openPerson(name){
  PS={name,sel:new Set(),wallet:lastAcct(isShou,'to','taishin'),date:today(),amtEdited:false};
  renderPerson();
}
function renderPerson(){
  const name=PS.name,D=personData(name),top=g('sheet').scrollTop;
  const A=S.accounts.filter(a=>a.id!=='recv').map(a=>[a.id,a.name]);
  PS.sel=new Set([...PS.sel].filter(id=>D.open.some(x=>x.id===id)));
  const items=D.open.map(x=>`<label class="psit"><input type="checkbox" class="psck" data-id="${esc(x.id)}"${PS.sel.has(x.id)?' checked':''}><span class="l"><b>${esc(x.note||(x.kind==='old'?'舊帳':x.kind==='un'?oldLabel():'代墊'))}</b><span class="mute">${x.date?esc(shortD(x.date)):'沒有日期'}${x.kind==='old'?' · 舊帳':''}${x.rem<x.amount?' · 原 '+money(x.amount):''}</span></span><span class="amt">${money(x.rem)}</span></label>`).join('');
  const unk=D.unk.map(x=>`<div class="psit"><span class="l"><b>${esc(x.note||'舊帳')}</b><span class="mute">金額待確認${x.date?' · '+esc(shortD(x.date)):''}</span></span><button class="btn sm" data-act="rp_fill" data-id="${esc(x.id)}">填金額</button></div>`).join('');
  const hist=D.cols.slice().reverse().map(t=>{const n=(D.alloc.get(t.id)||[]).length;return `<div class="tx" data-act="edit" data-id="${esc(t.id)}"><div class="l"><div class="t1">收回${n?'（'+n+' 筆）':''}${t.note?' · '+esc(t.note):''}</div><div class="t2">${esc(shortD(t.date))} · 欠我錢 → ${esc(acct(t.to))}</div></div><div class="r"><div class="amt pos">${money(t.amount)}</div></div></div>`}).join('');
  const noRec=name!==''&&!D.items.length&&!D.cols.length;
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">${esc(name===''?oldLabel():name)}</b><button class="btn sm" data-act="close">關閉</button></div>
  <div class="card"><div class="mute">${D.out<0?'多收':'待收'}</div><div class="amt" id="psout" style="font-size:30px">${money(Math.abs(D.out))}</div></div>
  ${D.open.length?`<div class="row sp" style="margin-top:6px"><b>待收項目</b><label class="row" style="margin:0;color:var(--ink);font-size:14px"><input type="checkbox" id="psall"> 全選</label></div>${items}`:'<div class="mute" style="padding:8px 0">目前沒有待收的項目</div>'}
  ${unk}
  ${D.open.length?`<div class="card"><div class="row sp"><span class="mute">勾選合計</span><b class="amt" id="pstot">$0</b></div>
  <div class="row" style="flex-wrap:nowrap"><div style="flex:1"><label for="psw">收進哪個帳戶</label><select id="psw">${opts(A,PS.wallet)}</select></div><div style="flex:1"><label for="psd">日期</label><input id="psd" type="date" value="${esc(PS.date)}"></div></div>
  <label for="psamt">收回金額（可改小，只收一部分）</label><input id="psamt" type="number" inputmode="numeric" placeholder="先勾選項目">
  <button class="btn pri" style="width:100%;margin-top:10px;min-height:50px" data-act="rp_collect">收回</button></div>`:''}
  <div class="recent-h" style="margin-top:10px">已收回紀錄</div>${hist||'<div class="mute" style="padding:8px 0">還沒有收回紀錄</div>'}
  <div class="row" style="gap:8px;margin-top:10px">${name!==''?`<button class="btn" style="flex:1" data-act="dainew" data-v="${esc(name)}">${ic('plus')} 再代墊</button><button class="btn" style="flex:1" data-act="rp_ren">改名</button>`:''}${noRec?'<button class="btn warn" style="flex:1" data-act="rp_del">刪除</button>':''}</div>`);
  g('sheet').scrollTop=top;psUpd();
}
function psUpd(){
  if(!PS||!g('pstot'))return;
  const D=personData(PS.name),tot=D.open.filter(x=>PS.sel.has(x.id)).reduce((s,x)=>s+x.rem,0);
  g('pstot').textContent=money(tot);
  if(!PS.amtEdited)g('psamt').value=tot||'';
  const all=g('psall');if(all)all.checked=D.open.length>0&&D.open.every(x=>PS.sel.has(x.id));
}
/* 把收回金額照順序（最舊的先）分到勾選的項目：[{id,a}]，給 mkRef 用 */
function allocSel(sel,amt){
  let left=amt;const al=[];
  for(const x of sel){if(left<=0)break;const m=Math.min(left,x.rem);al.push({id:x.id,a:m});left-=m}
  return al;
}
function psCollect(){
  const D=personData(PS.name),sel=D.open.filter(x=>PS.sel.has(x.id));
  if(!sel.length){toast('先勾選要收回的項目');return}
  const tot=sel.reduce((s,x)=>s+x.rem,0),amt=Math.round(Number(g('psamt').value))||0;
  if(amt<=0){toast('先輸入金額');return}
  if(amt>tot){toast('金額不能超過勾選合計 '+money(tot));return}
  const wal=g('psw').value,date=g('psd').value||today();
  if(!wal||wal==='recv'){toast('請選收款帳戶');return}
  const al=allocSel(sel,amt);
  const rec=mkT({date,amount:amt,type:'transfer',from:'recv',to:wal,cat:'收回',sub:PS.name,ref:PS.name===''?'':mkRef(al)});
  if(!rec.ref)delete rec.ref;
  S.txs.push(rec);addPeople([PS.name]);
  afterAdd(rec,'已收回 '+money(amt)+(PS.name?'（'+PS.name+'）':''));
}
function psRenameSheet(){
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">改名</b><button class="btn sm" data-act="rp_back">返回</button></div>
  <label for="rpn">新名字（這個人的所有紀錄都會一起改）</label><input id="rpn" value="${esc(PS.name)}" autocomplete="off">
  <button class="btn pri" style="width:100%;margin-top:14px;min-height:50px" data-act="rp_rensave">儲存</button>`);
}
function psRename(){
  const old=PS.name,nn=g('rpn').value.trim();
  if(!nn){toast('名字不能空白');return}
  if(nn===old){renderPerson();return}
  if(recvInfo().per.has(nn)){toast('名單裡已經有「'+nn+'」');return}
  S.txs.forEach(t=>{if((isDai(t)||isShou(t))&&(t.sub||'').trim()===old)t.sub=nn});
  S.legacy.items.forEach(x=>{if((x.person||'').trim()===old)x.person=nn});
  const i=S.people.indexOf(old);if(i>=0)S.people[i]=nn;else S.people.push(nn);
  PS.name=nn;save();render();renderPerson();toast('已改名');
}
function peopleSheet(){
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">加入名單</b><button class="btn sm" data-act="close">取消</button></div>
  <label for="ppt">一次貼好幾個名字也可以，用空白、逗號或換行分開</label><textarea id="ppt" rows="4" style="width:100%;padding:10px;border:1px solid var(--line);border-radius:var(--r-btn);background:var(--card)" placeholder="名字 名字 名字"></textarea>
  <button class="btn pri" style="width:100%;margin-top:14px;min-height:50px" data-act="rp_peoplesave">加入</button>`);
}
function fillSheet(id){
  const x=S.legacy.items.find(y=>y.id===id);if(!x)return;
  PS.fill=id;
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">填金額</b><button class="btn sm" data-act="rp_back">返回</button></div>
  <div class="note" style="background:var(--acc2);color:var(--ink)">${esc(x.person)}${x.note?'，'+esc(x.note):''}。填了之後從「未分配舊帳」拆出來，不會改變任何帳戶餘額。</div>
  <label for="rpf">金額</label><input id="rpf" type="number" inputmode="numeric" placeholder="金額">
  <button class="btn pri" style="width:100%;margin-top:14px;min-height:50px" data-act="rp_fillsave">確定</button>`);
}
function fillSave(force){
  const x=S.legacy.items.find(y=>y.id===PS.fill),n=Math.round(Number(g('rpf')&&g('rpf').value))||0;
  if(!x)return;
  const v=force?PS.fillN:n;
  if(!(v>0)){toast('先輸入金額');return}
  const R=recvInfo();
  if(!force&&(S.legacy.adjId||v>R.old)){
    PS.fillN=v;
    openSheet(`<b>${S.legacy.adjId?'剩下的舊帳已經沖銷過了':'金額超過「未分配舊帳」'}</b><div class="note">填 ${money(v)} 之後，「未分配舊帳」會變成 ${money(R.old-v)}（負的）。帳戶餘額不會變，但欠我錢會看起來比實際多。確定要填嗎？</div><div class="row" style="margin-top:14px;flex-wrap:nowrap"><button class="btn" style="flex:1" data-act="rp_back">返回</button><button class="btn pri" style="flex:1" data-act="rp_fillforce">仍然填入</button></div>`);
    return;
  }
  x.amount=v;delete x.unk;save();render();renderPerson();toast('已填 '+money(v));
}
/* --- 整理舊帳 --- */
let LG=null;
function lgDate(s){
  const m=/^(?:(\d{2,4})[-\/.])?(\d{1,2})[-\/.](\d{1,2})$/.exec(s||'');if(!m)return '';
  let y=m[1]?+m[1]:0;const mo=+m[2],d=+m[3];
  if(y&&y<100)y+=2000;else if(y&&y<1911)y+=1911;
  if(!y){y=new Date().getFullYear();if(y+'-'+pad2(mo)+'-'+pad2(d)>today())y--}
  const t=new Date(y,mo-1,d);if(t.getMonth()!==mo-1||t.getDate()!==d)return '';
  return y+'-'+pad2(mo)+'-'+pad2(d);
}
function lgParse(text){
  const cands=[],names=[],bad=[];
  String(text||'').split(/\r?\n/).forEach(line=>{
    line=line.trim();if(!line)return;
    const tk=line.split(/[\s\u3000]+/),nm=tk[0];
    if(tk.length===1){if(!names.includes(nm))names.push(nm);return}
    const raw=String(tk[1]);let unk=false,a=0;
    if(/^[?？]$/.test(raw))unk=true;else{a=Math.round(Number(raw.replace(/[$＄,，元]/g,'')));if(!(a>0)){bad.push(line);return}}
    let i=2,date='';
    if(tk[2]){const d=lgDate(tk[2]);if(d){date=d;i=3}}
    cands.push({on:true,person:nm,amount:a,unk,date,note:tk.slice(i).join(' ')});
  });
  return {cands,names,bad};
}
function openLegacy(prefill){
  LG={text:prefill||'',cands:[],names:[],bad:[],mode:'keep'};
  if(prefill){const r=lgParse(prefill);Object.assign(LG,r)}
  renderLegacy();
}
function lgSums(){
  const sel=LG.cands.filter(c=>c.on&&c.person.trim()&&(c.amount>0||c.unk));
  const X=sel.reduce((s,c)=>s+(c.amount>0?c.amount:0),0),open=recvOpen();
  return {sel,X,open,Y:open-X};
}
function renderLegacy(){
  const top=g('sheet').scrollTop;
  const rows=LG.cands.map((c,i)=>`<div class="lgrow"><div class="row" style="flex-wrap:nowrap;gap:6px"><input type="checkbox" class="lgck" data-i="${i}"${c.on?' checked':''} aria-label="勾選"><input class="lgp" data-i="${i}" value="${esc(c.person)}" aria-label="名字"><input class="lga" data-i="${i}" type="number" inputmode="numeric" value="${c.amount>0?c.amount:''}" placeholder="?" style="width:96px;flex:none" aria-label="金額"></div><div class="mute">${c.unk&&!(c.amount>0)?'金額待確認 · ':''}${c.date?esc(shortD(c.date))+' ':'沒有日期 '}${esc(c.note)}</div></div>`).join('');
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">整理舊帳</b><button class="btn sm" data-act="close">取消</button></div>
  <div class="note" style="background:var(--acc2);color:var(--ink)">舊帳是記帳前累積的一筆「欠我錢」，沒有明細。把它拆成每個人、每一筆。這裡只是分項，不會改變任何帳戶餘額。</div>
  <label for="lgt">貼上清單，每行：名字 金額 日期 備註（日期、備註可以不寫；金額不確定寫 ?）</label>
  <textarea id="lgt" rows="5" style="width:100%;padding:10px;border:1px solid var(--line);border-radius:var(--r-btn);background:var(--card)" placeholder="名字 金額 日期 備註">${esc(LG.text)}</textarea>
  <button class="btn" style="width:100%;margin-top:8px" data-act="rp_lgparse">整理成清單</button>
  ${LG.bad.length?`<div class="note">這幾行看不懂，沒有加入：${LG.bad.map(esc).join('；')}</div>`:''}
  ${LG.names.length?`<div class="mute" style="margin-top:8px">只有名字、會加入名單：${LG.names.map(esc).join('、')}</div>`:''}
  ${rows}
  <div class="card" id="lgsum"></div><div id="lgch"></div>
  <button class="btn pri" style="width:100%;margin-top:10px;min-height:50px" data-act="rp_lgok">確定整理</button>`);
  g('sheet').scrollTop=top;lgUpd();
}
function lgUpd(){
  if(!LG||!g('lgsum'))return;
  const S1=lgSums(),Y=S1.Y;
  g('lgsum').innerHTML=`<div class="row sp"><span class="mute">勾選合計</span><b class="amt">${money(S1.X)}</b></div><div class="row sp"><span class="mute">舊帳</span><b class="amt">${money(S1.open)}</b></div><div class="row sp"><span class="mute">差</span><b class="amt ${Y<0?'low':''}">${money(Y)}</b></div>`;
  g('lgch').innerHTML=Y>0?`<div class="mute" style="margin-top:8px">差的 ${money(Y)} 要怎麼處理？</div>
  <label class="psit"><input type="radio" name="lgmode" value="keep"${LG.mode==='keep'?' checked':''}><span class="l"><b>留一行「未分配舊帳」</b><span class="mute">欠我錢總額不變，之後可以再補</span></span></label>
  <label class="psit"><input type="radio" name="lgmode" value="off"${LG.mode==='off'?' checked':''}><span class="l"><b>沖銷</b><span class="mute">記一筆調整，欠我錢減少 ${money(Y)}</span></span></label>`:Y<0?`<div class="note">勾選的合計超過舊帳 ${money(-Y)}。照這樣整理的話，「未分配舊帳」會變成負的。</div>`:'';
}
function lgOk(force){
  const {sel,X,open,Y}=lgSums();
  if(!sel.length&&!LG.names.length){toast('沒有勾選任何項目');return}
  if(Y<0&&!force){
    openSheet(`<b>勾選合計 ${money(X)}，比舊帳 ${money(open)} 多 ${money(-Y)}</b><div class="note">照這樣整理，欠我錢的總額不會變，但「未分配舊帳」會變成 ${money(Y)}。確定嗎？</div><div class="row" style="margin-top:14px;flex-wrap:nowrap"><button class="btn" style="flex:1" data-act="rp_lgback">返回修改</button><button class="btn pri" style="flex:1" data-act="rp_lgforce">照這樣整理</button></div>`);
    return;
  }
  const prev=JSON.stringify(S.legacy),prevPeople=S.people.slice();
  const items=sel.map(c=>{const o={id:'L'+uid(),person:c.person.trim(),amount:c.amount>0?c.amount:0,date:c.date||'',note:c.note||''};if(!(c.amount>0))o.unk=true;return o});
  let adj=null;
  if(Y>0&&LG.mode==='off'){adj=mkT({type:'adjust',from:'recv',to:'',amount:-Y,date:today(),note:'舊帳沖銷',source:'整理舊帳'});S.txs.push(adj)}
  S.legacy={done:true,items,adjId:adj?adj.id:'',at:today(),open};
  addPeople(LG.names);addPeople(items.map(x=>x.person));
  save();closeSheet();render();
  toast('已整理舊帳 '+items.length+' 筆'+(adj?'，沖銷 '+money(Y):''),()=>{
    S.legacy=JSON.parse(prev);ensureS();S.people=prevPeople;
    if(adj)delTxs([adj.id]);else{save();render()}
  });
}
function lgReopen(){
  const L=S.legacy,text=L.items.map(x=>x.person+' '+(x.amount>0?x.amount:'?')+(x.date?' '+x.date:'')+(x.note?(x.date?'':' ')+' '+x.note:'')).join('\n');
  if(L.adjId){S.txs=S.txs.filter(t=>t.id!==L.adjId);S.deleted=(S.deleted||[]).concat(L.adjId).slice(-500)}
  S.legacy={items:[]};save();render();openLegacy(text);
}
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-act]');if(!el)return;
  const a=el.dataset.act,v=el.dataset.v;
  if(a==='rpers')openPerson(v);
  else if(a==='rp_collect')psCollect();
  else if(a==='rp_back')renderPerson();
  else if(a==='rp_ren')psRenameSheet();
  else if(a==='rp_rensave')psRename();
  else if(a==='rp_del')askConfirm('從名單刪除「'+PS.name+'」？',()=>{S.people=S.people.filter(n=>n!==PS.name);save();render();toast('已刪除')});
  else if(a==='rp_people')peopleSheet();
  else if(a==='rp_peoplesave'){const n=addPeople(g('ppt').value.split(/[\s\u3000,，、;；]+/));if(!n){toast('沒有新的名字');return}save();closeSheet();render();toast('已加入 '+n+' 人')}
  else if(a==='rp_fill'){PS=PS||{};fillSheet(el.dataset.id)}
  else if(a==='rp_fillsave')fillSave(false);
  else if(a==='rp_fillforce')fillSave(true);
  else if(a==='rp_legacy')openLegacy('');
  else if(a==='rp_lgparse'){LG.text=g('lgt').value;const r=lgParse(LG.text);Object.assign(LG,r);renderLegacy()}
  else if(a==='rp_lgok'){LG.text=g('lgt').value;lgOk(false)}
  else if(a==='rp_lgback')renderLegacy();
  else if(a==='rp_lgforce')lgOk(true);
  else if(a==='rp_lgreopen')askConfirm('重新整理舊帳？目前整理好的清單會放回貼上框，沖銷的調整也會取消。',lgReopen);
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.classList.contains('psck')){t.checked?PS.sel.add(t.dataset.id):PS.sel.delete(t.dataset.id);PS.amtEdited=false;psUpd()}
  else if(t.id==='psall'){const D=personData(PS.name);PS.sel=t.checked?new Set(D.open.map(x=>x.id)):new Set();PS.amtEdited=false;document.querySelectorAll('.psck').forEach(c=>c.checked=t.checked);psUpd()}
  else if(t.id==='psw')PS.wallet=t.value;
  else if(t.classList.contains('lgck')){LG.cands[+t.dataset.i].on=t.checked;lgUpd()}
  else if(t.name==='lgmode'){LG.mode=t.value;lgUpd()}
});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.id==='psamt')PS.amtEdited=true;
  else if(t.classList.contains('lgp')){LG.cands[+t.dataset.i].person=t.value;lgUpd()}
  else if(t.classList.contains('lga')){const c=LG.cands[+t.dataset.i];c.amount=Math.round(Number(t.value))||0;if(c.amount>0)c.unk=false;else if(t.value==='')c.unk=true;lgUpd()}
  else if(t.id==='lgt')LG.text=t.value;
});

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
document.addEventListener('input',e=>{
  if(e.target.id==='lq'){lq=e.target.value;g('lrows').innerHTML=listRows()}
  else if(e.target.classList.contains('opa')){othT().oths[+e.target.dataset.i].a=e.target.value;othUpd()}
  else if(e.target.classList.contains('dpa')){window._ed.people[+e.target.dataset.i].a=e.target.value;updDaiTot()}
  else if(e.target.classList.contains('spa')){SP.people[+e.target.dataset.i].a=e.target.value;spUpd()}
});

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
  else if(a==='qnext'){if(!Number(Q1.amt)){toast('先輸入金額');return}qspRead();if(g('qoth'))Q1.oth=g('qoth').checked;Q1.amount=Number(Q1.amt);if(Q1.oth&&!Q1.oths.length)othAdd(Q1,'');renderQuickNote()}
  else if(a==='qback'){if(g('eoth'))othRead();renderQuick()}
  else if(a==='qchip'){const n=g('qn');n.value=v;Q1.note=v;if(document.activeElement===n)n.blur()}
  else if(a==='enchip'){const n=g('en');n.value=v;if(document.activeElement===n)n.blur()}
  else if(a==='qpk'){Q1.pk=v;el.parentNode.querySelectorAll('button').forEach(b=>b.classList.toggle('pri',b===el))}
  else if(a==='epk'){window._ed.pk=v;el.parentNode.querySelectorAll('button').forEach(b=>b.classList.toggle('pri',b===el))}
  else if(a==='epad'){readEntry();const t=window._ed;PADT={amt:t.amount&&!t.amtAuto?String(Math.round(Number(t.amount))):''};t.padBack=true;renderEntryPad()}
  else if(a==='eback'){window._ed.padBack=false;renderEntry()}
  else if(a==='enext'){if(!Number(PADT.amt)){toast('先輸入金額');return}const t=window._ed;t.amount=Number(PADT.amt);t.padBack=false;t.amtAuto=false;renderEntry()}
  else if(a==='qsave'){qspRead();doQuick()}
  else if(a==='qsphalf'){const e=g('qspa');if(e){e.value='';Q1.spa=''}}
  else if(a==='qspall'){const e=g('qspa'),v=Number(Q1.amt)||0;if(e&&v){e.value=String(v);Q1.spa=String(v)}}
  else if(a==='undo'){if(toastSwiped){toastSwiped=false;return}const f=_undo;hideToast();f&&f();toast('已復原')}
  else if(a==='entry')entrySheet();
  else if(a==='income')entrySheet(null,'income');
  else if(a==='transfer')entrySheet(null,'transfer');
  else if(a==='etype'){
    readEntry();const t=window._ed;t.type=v;
    if(v==='dai')initDai(t);else if(v==='shou')initShou(t);
    else{
      if(t.from==='recv')t.from=v==='transfer'?'taishin':'cash';
      if(t.to==='recv')t.to=v==='transfer'?'cash':'taishin';
      if(v!=='income'&&t.pk==='next')t.pk='';
      if(v==='income'){if(!INCC.includes(t.cat))t.cat='薪資'}
      else if(v==='expense'&&(INCC.includes(t.cat)||t.cat==='代墊'||t.cat==='收回'||!S.cats[t.cat]))t.cat='飲食';
      if(v==='expense'&&!(S.cats[t.cat]||[]).includes(t.sub))t.sub='';
    }
    renderEntry();
  }
  else if(a==='dname'){readEntry();const t=window._ed,i=t.people.findIndex(p=>p.n===v);if(i>=0)t.people.splice(i,1);else addPerson(t,v);renderEntry()}
  else if(a==='dadd'){const x=g('dpn').value;readEntry();addPerson(window._ed,x);renderEntry()}
  else if(a==='drm'){readEntry();window._ed.people.splice(+el.dataset.i,1);renderEntry()}
  else if(a==='dmode'){readEntry();const t=window._ed;t.mode=v;if(v==='own')t.people.forEach(p=>{if(!p.a&&t.amount)p.a=String(t.amount)});renderEntry()}
  else if(a==='eoth'){othRead();const t=othT();if(t.oth&&!(t.oths||[]).length)othAdd(t,'');othRedraw()}
  else if(a==='ochip'){othRead();const t=othT(),i=(t.oths||[]).findIndex(p=>p.n.trim()===v);if(i>=0)t.oths.splice(i,1);else othAdd(t,v);if(!t.oths.length)othAdd(t,'');othRedraw()}
  else if(a==='oadd'){othRead();othT().oths.push({n:'',a:''});othRedraw()}
  else if(a==='orm'){othRead();const t=othT();t.oths.splice(+el.dataset.i,1);if(!t.oths.length)othAdd(t,'');othRedraw()}
  else if(a==='split')splitSheet(id);
  else if(a==='tocol')tocolSheet(id);
  else if(a==='spback'){const o=SP&&S.txs.find(x=>x.id===SP.id);SP=null;o?entrySheet(o):closeSheet()}
  else if(a==='spadd'){spRead();SP.people.push({n:'',a:''});renderSplit()}
  else if(a==='sprm'){spRead();if(SP.people.length>1)SP.people.splice(+el.dataset.i,1);renderSplit()}
  else if(a==='speq'){spRead();spEq();renderSplit()}
  else if(a==='spnote'){spRead();const ns=spNames();SP.people=ns.map(n=>({n,a:''}));spEq();renderSplit()}
  else if(a==='spchip'){spRead();const e=SP.people.find(p=>!p.n.trim());if(e)e.n=v;else if(!SP.people.some(p=>p.n.trim()===v))SP.people.push({n:v,a:''});renderSplit()}
  else if(a==='spok')spOk();
  else if(a==='tcok')tcOk();
  else if(a==='shouopen')openShou(v);
  else if(a==='dainew')openDai(v);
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
  if(t.id==='qsp'){Q1.sp=t.checked;const b=g('qspbox');if(b)b.style.display=t.checked?'flex':'none'}
  else if(t.dataset.act==='ecat'){readEntry();window._ed.sub='';window._ed.fixed=null;renderEntry()}
  else if(t.id==='epp'){readEntry();const e=window._ed;e.sel=[];if(e.amtAuto){const R=recvInfo(),p=e.person===''?null:R.per.get(e.person);e.amount=Math.max(0,Math.round(e.person===''?R.old:(p?p.out:0)))}renderEntry()}
  else if(t.id==='es'){window._ed.fixed=null;const ch=g('enchips');if(ch&&g('ec'))ch.innerHTML=enChips(window._ed.type,g('ec').value,t.value)}
  else if(t.id==='enx')window._ed.nx=t.checked;
  else if((t.id==='ed'||t.id==='eic')&&g('enx')){const e=window._ed,d=g('ed').value||today();if(e.isNew&&e.nx==null)g('enx').checked=nxAuto(g('eic').value,d);g('enxl').textContent=nxLabel(d)}
  else if(t.id==='qoth'){Q1.oth=t.checked;const b=g('qgo'),direct=Q1.p.note&&!t.checked;b.dataset.act=direct?'qsave':'qnext';b.textContent=direct?'儲存':'下一步，填備註'}
  else if(t.classList.contains('eck')||t.id==='eall')shouPick(t)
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
    S.txs=d.txs||[];ensureS();migrate();touch();persist();render();runAutopay();checkNotices();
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
  render();registerSW();
  if(!hasApi())runAutopay(); // 有雲端時等 pull() 讀到最新資料再跑
  checkNotices();
  const q=QUICK&&S.presets.find(x=>x.name===QUICK);if(q)quickSheet(q);
  if(DEMO){if(freshState||!S.txs.length)loadDemo();return}
  if(!hasApi()){if(!cfg.skip&&!q)settingsSheet();return}
  pull();
}
setInterval(()=>{if(hasApi()&&!syncedOnce)showBars()},60000);
