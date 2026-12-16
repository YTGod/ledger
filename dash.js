/* 儀表板與帳戶頁：由 06 版搬來，先套新配色（下一期才重設計）。 */
function vAccounts(){
  const b=balances(),liq=['cash','taishin','jko','esun','ctbc','dep'].reduce((s,k)=>s+(b[k]||0),0),net=liq+(b.card||0)+(b.owe||0),usable=net-(b.dep||0);
  return `<h1>帳戶</h1>
  <div class="card"><div class="mute">可動用資金（不含存款，已扣信用卡與欠款）</div><div class="amt" style="font-size:32px">${money(usable)}</div>
  <div class="row sp" style="margin-top:6px"><span class="mute">流動資金 ${money(liq)}</span><span class="mute">淨資產 ${money(net)}</span></div>
  <div class="row sp"><span class="mute">信用卡待繳 ${money(Math.max(0,-(b.card||0)))}</span><span class="mute">欠人 ${money(Math.max(0,-(b.owe||0)))}</span></div>
  <div class="mute">應收款 ${money(b.recv||0)}（不確定能收回，未計入）· 證券 ${money(b.sec||0)}（只算現金進出）</div></div>
  ${S.accounts.map(a=>`<div class="card row sp"><div><b>${esc(a.name)}</b><div class="mute">起始 ${money(a.open||0)}</div></div><div class="row"><span class="amt" style="font-size:18px">${money(b[a.id])}</span>${a.id==='cash'?'<button class="btn sm" data-act="wallet">對錢包</button>':''}<button class="btn sm" data-act="setopen" data-id="${a.id}">改起始</button></div></div>`).join('')}
  <button class="btn" style="margin-top:8px" data-act="transfer">${ic('swap')} 領現金、街口儲值、互轉</button>
  <div class="mute" style="margin-top:8px">餘額 = 起始金額 ± 已確認紀錄。轉帳只在兩個帳戶間搬錢，不算花費。起始金額請輸入記帳開始那天各帳戶的實際餘額，之後對帳時差多少一目了然。</div>
  <div class="mute" style="margin-top:8px">信用卡餘額為負代表還沒還的金額。證券只算現金進出，不是市值。</div>`;
}

/* ---------- 儀表板（115.12.16.02 重做）----------
   定義：花費 = isLifeT（支出，不含墊款、投資；轉帳與餘額調整本來就不是支出）。
         收入 = type 為 income 且類別不是「墊款歸還」（那是墊款的回收，不是賺的錢）。
         日常 = bucketOf 不是「大額」（單筆 2,000 以上算大額）；預算只比日常，含固定支出。 */
let dm=today().slice(0,7),dx='',dxAll=false,tsel=today().slice(0,7);
const BC=['飲食','居住','交通','娛樂購物','其他'];
const COL={'飲食':'#4F7A5A','娛樂購物':'#9A7A28','居住':'#3E6A8A','交通':'#2F7C78','其他':'#75588A'};
const colOf=k=>COL[k]||'#8A929C';
const monthsBetween=(a,b)=>(+b.slice(0,4)-+a.slice(0,4))*12+(+b.slice(5)-+a.slice(5))+1;
const lifeOf=(OK,m)=>OK.filter(t=>isLifeT(t)&&t.date.startsWith(m));
const incomeOf=(OK,m)=>sumA(OK.filter(t=>t.type==='income'&&t.cat!=='墊款歸還'&&t.date.startsWith(m)));
const ymLabel=m=>m.slice(0,4)+'年'+(+m.slice(5))+'月';
function budgetSheet(){
  const B=S.budget;
  openSheet(`<div class="row sp"><b style="font-size:18px">設定預算（每月）</b><button class="btn sm" data-act="close">取消</button></div>
  <div class="mute">各分類預算含固定支出（例如居住的水電），不含大額。</div>
  ${BC.map(c=>`<label>${c}</label><input id="b_${c}" type="number" inputmode="numeric" value="${B.cats[c]||''}" placeholder="0">`).join('')}
  <label>大額基金（每月存入多少，大額支出從這裡扣）</label><input id="b_fund" type="number" inputmode="numeric" value="${B.fund||''}" placeholder="0">
  <button class="btn pri" style="width:100%;margin-top:14px;padding:13px" data-act="bsave">儲存</button>`);
}

/* ---------- 通知 ---------- */
const READKEY=KEY+'-read';
function readSet(){try{return new Set(JSON.parse(localStorage.getItem(READKEY))||[])}catch(e){return new Set()}}
function markRead(ids){const s=readSet();ids.forEach(i=>s.add(i));try{localStorage.setItem(READKEY,JSON.stringify([...s].slice(-300)))}catch(e){}}
/* 提醒只看「本月」，每則有穩定 id：類型＋月份＋分類（或日期），同一件事不會重複變成新提醒 */
function computeAlerts(){
  const OK=S.txs.filter(t=>t.status==='ok'),curM=today().slice(0,7),out=[];
  const L=lifeOf(OK,curM),Bd=S.budget||{cats:{}};
  const budCats=BC.reduce((s,c)=>s+(Number(Bd.cats[c])||0),0);
  if(budCats>0)BC.forEach(c=>{
    const b=Number(Bd.cats[c])||0,u=sumA(L.filter(t=>t.cat===c&&bucketOf(t)!=='大額'));
    if(b&&u>=b)out.push({id:'over-'+curM+'-'+c,kind:'over',text:`${c}已超出預算 ${money(u-b)}（${money(u)} / ${money(b)}）`});
    else if(b&&u>=b*0.8)out.push({id:'near-'+curM+'-'+c,kind:'near',text:`${c}已用預算 ${Math.round(u/b*100)}%（${money(u)} / ${money(b)}）`});
  });
  const bb=balances(),debt=Math.max(0,-(bb.card||0));
  if(debt>0)out.push({id:'card-'+curM,kind:'card',text:`信用卡待繳 ${money(debt)}，約 16 到 19 號從玉山扣款。玉山餘額 ${money(bb.esun||0)}，${(bb.esun||0)>=debt?'夠':'不夠'}。`});
  const last=OK.filter(t=>t.type==='expense').map(t=>t.date).sort().pop();
  if(last){const gap=Math.round((new Date(today())-new Date(last))/864e5);if(gap>=3)out.push({id:'gap-'+last,kind:'gap',text:`已 ${gap} 天沒有記帳`})}
  const el=new Date().getDate(),days=new Set(L.map(t=>t.date)).size;
  if(el>=7&&days/el<0.7)out.push({id:'sparse-'+curM,kind:'sparse',text:`本月只記了 ${days}/${el} 天，數字可能偏低`});
  return out;
}
const unreadAlerts=()=>{const r=readSet();return computeAlerts().filter(a=>!r.has(a.id))};
function bellHtml(){
  const n=unreadAlerts().length;
  return `<button class="btn ico bell" data-act="bell" aria-label="提醒${n?'，'+n+' 則未讀':''}">${ic('bell')}${n?`<b class="bd">${n}</b>`:''}</button>`;
}
function noticeSheet(){
  const al=computeAlerts(),r=readSet();
  openSheet(`<div class="row sp" style="flex-wrap:nowrap"><b style="font-size:18px">提醒</b><button class="btn sm" data-act="close">關閉</button></div>
  <div style="margin-top:8px">${al.map(a=>`<div class="al${a.kind==='over'?'':' g'}">${r.has(a.id)?'':'<span class="tag w">新</span>'}${esc(a.text)}</div>`).join('')||'<div class="mute" style="padding:12px 0">目前沒有提醒</div>'}</div>
  <div class="mute" style="margin-top:8px">已讀狀態只存在這支手機。</div>`);
  markRead(al.map(a=>a.id));render();
}
let bnQ=[],bnShown=new Set(),bnBusy=false,bnT=null;
function checkNotices(){
  if(!S.txs.some(t=>t.status==='ok'))return; // 資料還沒載入（首次安裝或示範資料讀取中）時不提醒，以免數字是 0
  const un=unreadAlerts().filter(a=>!bnShown.has(a.id));
  un.forEach(a=>bnShown.add(a.id));
  bnQ=bnQ.concat(un.slice(0,3));bnNext();
}
function bnNext(){
  if(bnBusy)return;
  const r=readSet();
  while(bnQ.length&&r.has(bnQ[0].id))bnQ.shift();
  const a=bnQ.shift();if(!a)return;
  bnBusy=true;
  g('banner').innerHTML=`<div class="bn" role="status">${ic('bell-ringing')}<button class="t" data-act="bnopen">${esc(a.text)}</button><button class="x" data-act="bnx" aria-label="關閉提醒">${ic('x')}</button></div>`;
  clearTimeout(bnT);bnT=setTimeout(bnHide,5500);
}
function bnHide(){
  clearTimeout(bnT);g('banner').innerHTML='';
  setTimeout(()=>{bnBusy=false;bnNext()},350);
}

/* ---------- 儀表板各區塊 ---------- */
const rtop=(x,y,w,h,r)=>{r=Math.min(r,h,w/2);return `M${x},${y+h}V${y+r}Q${x},${y} ${x+r},${y}H${x+w-r}Q${x+w},${y} ${x+w},${y+r}V${y+h}Z`};
const pct=(v,t)=>{const p=Math.round(v/t*100);return p===0&&v>0?'<1%':p+'%'};
function trendHtml(OK,curM){
  const first=OK.reduce((m,t)=>t.date<m?t.date:m,'9999').slice(0,7);
  const ms=[];for(let i=11;i>=0;i--)ms.push(shiftM(curM,-i));
  const D=ms.map(m=>m<first?null:{m,sp:sumA(lifeOf(OK,m)),inc:incomeOf(OK,m)});
  if(!D.some(Boolean))return `<div class="card"><div class="sec-t">收支走勢</div><div class="mute">還沒有紀錄</div></div>`;
  const mx=Math.max(1,...D.filter(Boolean).map(d=>Math.max(d.sp,d.inc)))/10000;
  const st=[.5,1,2,5,10,20,50,100].find(s=>mx/s<=5)||200,top=Math.ceil(mx/st)*st;
  const W=340,H=214,L0=38,R0=8,yT=22,y0=170,sw=(W-L0-R0)/12,bw=12;
  const y=v=>y0-(v/10000)/top*(y0-yT),cx=i=>L0+sw*i+sw/2;
  let s=`<svg viewBox="0 0 ${W} ${H}" class="cht" role="img" aria-label="近 12 個月收支走勢，長條是花費，折線是收入">`;
  s+=`<text x="2" y="11" class="ax">金額（萬元）</text>`;
  for(let v=0;v<=top+1e-9;v+=st){const yy=y(v*10000);s+=`<line x1="${L0}" x2="${W-R0}" y1="${yy}" y2="${yy}" class="${v===0?'bl':'gr'}"/><text x="${L0-5}" y="${yy+4}" text-anchor="end" class="ax">${+v.toFixed(1)}</text>`}
  const sel=D.find(d=>d&&d.m===tsel)?tsel:curM,si=ms.indexOf(sel);
  s+=`<rect x="${L0+sw*si}" y="${yT-6}" width="${sw}" height="${y0-yT+6+34}" class="selb" rx="6"/>`;
  D.forEach((d,i)=>{if(d&&d.sp>0){const h=Math.max(2,y0-y(d.sp));s+=`<path d="${rtop(cx(i)-bw/2,y0-h,bw,h,4)}" fill="var(--ink)" fill-opacity="${d.m===sel?1:.72}"/>`}});
  let seg='',pts=[];
  D.forEach((d,i)=>{if(d){pts.push(cx(i)+','+y(d.inc))}else if(pts.length){seg+=`<polyline points="${pts.join(' ')}" class="ln"/>`;pts=[]}});
  if(pts.length)seg+=`<polyline points="${pts.join(' ')}" class="ln"/>`;
  s+=seg;
  D.forEach((d,i)=>{if(d)s+=`<circle cx="${cx(i)}" cy="${y(d.inc)}" r="${d.m===sel?5:4}" class="pt"/>`});
  ms.forEach((m,i)=>{
    const mo=+m.slice(5);
    s+=`<text x="${cx(i)}" y="${y0+16}" text-anchor="middle" class="ax${m===sel?' on':''}">${mo}</text>`;
    if(i===0||mo===1)s+=`<text x="${cx(i)}" y="${y0+30}" text-anchor="middle" class="ax">${m.slice(0,4)}</text>`;
  });
  s+=`<text x="${W-R0}" y="${H-3}" text-anchor="end" class="ax">月份，最右是本月</text>`;
  D.forEach((d,i)=>{
    const lab=ymLabel(ms[i])+(d?`，收入 ${money(d.inc)}，花費 ${money(d.sp)}`:'，沒有紀錄');
    s+=`<g data-act="dtrend" data-v="${ms[i]}" tabindex="0" role="button" aria-label="${esc(lab)}"><rect x="${L0+sw*i}" y="${yT-6}" width="${sw}" height="${y0-yT+40}" fill="transparent"/></g>`;
  });
  s+='</svg>';
  const sd=D.find(d=>d&&d.m===sel),cd=D[11];
  const net=cd?cd.inc-cd.sp:0;
  const read=sd?`<div class="rd"><b>${ymLabel(sel)}</b><span>收入 <b class="amt" style="color:var(--in)">${money(sd.inc)}</b></span><span>花費 <b class="amt">${money(sd.sp)}</b></span><span>${sd.inc>=sd.sp?'存下':'超支'} <b class="amt">${money(Math.abs(sd.inc-sd.sp))}</b></span></div>`:`<div class="rd"><b>${ymLabel(sel)}</b><span class="mute">沒有紀錄</span></div>`;
  const tbl=`<details class="tbl"><summary>用表格看數字</summary><table><tr><th>月份</th><th>收入</th><th>花費</th><th>差額</th></tr>${D.map((d,i)=>d?`<tr><td>${ymLabel(ms[i])}</td><td>${money(d.inc)}</td><td>${money(d.sp)}</td><td>${d.inc-d.sp<0?'−':'+'}${money(Math.abs(d.inc-d.sp)).replace('−','')}</td></tr>`:'').join('')}</table></details>`;
  return `<div class="card"><div class="sec-t">收支走勢</div><div class="sec-s">近 12 個月，長條是花費，折線是收入，單位萬元</div>
  <div class="lgd"><span><i class="lk bar"></i>花費</span><span><i class="lk line"></i>收入</span></div>${s}${read}
  <div class="cap ${net>=0?'ok':'bad'}">${net>=0?'本月存下 '+money(net):'本月超支 '+money(-net)}<span class="mute">（本月至今，收入減花費）</span></div>${tbl}</div>`;
}
function todayHtml(){
  const sm=summary(),hasLim=sm.limit!=null,over=sm.can!=null&&sm.can<0;
  return `<div class="card tcard"><div class="sec-t">今日可花${dm!==today().slice(0,7)?'<span class="mute">（看的是本月，不隨上面月份變）</span>':''}</div>
  <div class="big2${over?' over':''}">${sm.can==null?'未設定':money(sm.can)}</div>
  <div class="mute">${hasLim?`本月日常預算 ${money(sm.limit)}${sm.est?'（月平均估算）':''}，已花 ${money(sm.reg)}，剩 ${sm.left} 天`:'還沒有預算，也沒有足夠的歷史月份可估算'}</div>
  ${over?'<div class="mute" style="color:var(--warn)">本月日常已超出預算</div>':''}</div>`;
}
function budgetHtml(L,hasB,Bd){
  if(!hasB)return `<div class="card"><div class="sec-t">本月預算進度</div><div class="mute">還沒有設定預算。</div><button class="btn pri" style="margin-top:8px" data-act="budget">設定預算</button></div>`;
  const rows=BC.map(c=>{
    const b=Number(Bd.cats[c])||0,u=sumA(L.filter(t=>t.cat===c&&bucketOf(t)!=='大額'));
    return {c,b,u};
  }).filter(r=>r.b||r.u);
  const tb=rows.reduce((s,r)=>s+r.b,0),tu=rows.reduce((s,r)=>s+(r.b?r.u:0),0);
  const row=(name,u,b,color,strong)=>{
    if(!b)return `<div class="pr"><div class="row sp" style="flex-wrap:nowrap"><span>${esc(name)}</span><span class="amt">${money(u)}<span class="mute" style="font-weight:400"> 未設預算</span></span></div></div>`;
    const over=u>b,sc=Math.max(u,b),left=b-u;
    return `<div class="pr${strong?' st':''}"><div class="row sp" style="flex-wrap:nowrap"><span>${esc(name)}</span><span class="amt"><span${over?' style="color:var(--warn)"':''}>${money(u)}</span><span class="mute" style="font-weight:400"> / ${money(b)}</span></span></div>
    <div class="pl"><i style="width:${(u/sc*100).toFixed(1)}%;background:${over?'var(--warn)':color}"></i><u style="left:calc(${(b/sc*100).toFixed(1)}% - 1px)"></u></div>
    <div class="mute">${over?`超出 ${money(-left)}`:`已用 ${Math.round(u/b*100)}%，還剩 ${money(left)}`}</div></div>`;
  };
  return `<div class="card"><div class="sec-t">本月預算進度</div><div class="sec-s">已花 / 預算，單位元；短直線是預算位置</div>
  ${row('日常合計',tu,tb,'var(--ink)',true)}${rows.map(r=>row(r.c,r.u,r.b,colOf(r.c))).join('')}
  <div class="mute" style="margin-top:6px">預算含固定支出，不含大額（單筆 $2,000 以上）。</div></div>`;
}
function donutSvg(cats,tot){
  const cx=170,cy=108,R=62,r=40;
  let a0=-Math.PI/2,s=`<svg viewBox="0 0 340 216" class="cht" role="img" aria-label="本月花費占比甜甜圈圖">`;
  const P=(rad,a)=>[cx+rad*Math.cos(a),cy+rad*Math.sin(a)];
  const labs=[];
  cats.forEach(([k,v])=>{
    const a1=a0+v/tot*Math.PI*2,am=(a0+a1)/2,dim=dx&&dx!==k;
    if(cats.length===1)s+=`<circle cx="${cx}" cy="${cy}" r="${(R+r)/2}" fill="none" stroke="${colOf(k)}" stroke-width="${R-r}" data-act="dx" data-v="${esc(k)}"/>`;
    else{
      const [x0,y0]=P(R,a0),[x1,y1]=P(R,a1),[x2,y2]=P(r,a1),[x3,y3]=P(r,a0),big=a1-a0>Math.PI?1:0;
      s+=`<path d="M${x0},${y0}A${R},${R} 0 ${big} 1 ${x1},${y1}L${x2},${y2}A${r},${r} 0 ${big} 0 ${x3},${y3}Z" fill="${colOf(k)}" fill-opacity="${dim?.45:1}" stroke="var(--card)" stroke-width="2" data-act="dx" data-v="${esc(k)}" style="cursor:pointer"/>`;
    }
    const side=Math.cos(am)>=0?1:-1,[px,py]=P(R+2,am),[ex,ey]=P(R+14,am);
    labs.push({k,v,side,px,py,ex,ey,ty:ey});
    a0=a1;
  });
  [-1,1].forEach(sd=>{
    const L=labs.filter(l=>l.side===sd).sort((a,b)=>a.ty-b.ty);
    for(let i=1;i<L.length;i++)if(L[i].ty-L[i-1].ty<15)L[i].ty=L[i-1].ty+15;
    const over=L.length?L[L.length-1].ty-206:0;if(over>0)L.forEach(l=>l.ty-=over);
    L.forEach((l,i)=>{if(i&&l.ty-L[i-1].ty<15)l.ty=L[i-1].ty+15});
    L.forEach(l=>{
      const tx=cx+sd*(R+22),ex=l.ex;
      s+=`<polyline points="${l.px},${l.py} ${ex},${l.ey} ${cx+sd*(R+16)},${l.ty}" class="lead"/>`;
      s+=`<text x="${tx}" y="${l.ty+4}" text-anchor="${sd>0?'start':'end'}" class="dl"><tspan>${esc(l.k)}</tspan><tspan class="dp" dx="4">${pct(l.v,tot)}</tspan></text>`;
    });
  });
  s+=`<text x="${cx}" y="${cy-3}" text-anchor="middle" class="ax">共花</text><text x="${cx}" y="${cy+14}" text-anchor="middle" class="dc">${money(tot)}</text></svg>`;
  return s;
}
function shareHtml(L){
  const tot=sumA(L);
  if(!tot)return `<div class="card"><div class="sec-t">花在哪（占比）</div><div class="mute">這個月沒有紀錄</div></div>`;
  const by={};L.forEach(t=>by[t.cat]=(by[t.cat]||0)+t.amount);
  const cats=Object.entries(by).sort((a,b)=>b[1]-a[1]);
  const acc=cats.map(([k,v])=>{
    const open=dx===k,rows=L.filter(t=>t.cat===k);
    let body='';
    if(open){
      const subs={};rows.forEach(t=>{const n=t.sub||'未分';subs[n]=(subs[n]||0)+t.amount});
      const sl=Object.entries(subs).sort((a,b)=>(a[0]==='未分')-(b[0]==='未分')||b[1]-a[1]);
      const det=rows.slice().sort((a,b)=>b.date.localeCompare(a.date)||(Number(b.ts)||0)-(Number(a.ts)||0));
      const shown=dxAll?det:det.slice(0,15);
      body=`<div class="accb"><div class="sub-h">子分類</div>${sl.map(([n,x])=>`<div class="sr"><span>${esc(n)}</span><span><b class="amt">${money(x)}</b> <span class="mute">${Math.round(x/v*100)}%</span></span></div>`).join('')}
      <div class="sub-h">${esc(k)}的本月明細（${det.length} 筆）</div>${shown.map(t=>txRow(t,{date:true})).join('')}
      ${det.length>15?`<button class="btn sm" style="width:100%" data-act="dmore">${dxAll?'只看前 15 筆':'顯示全部 '+det.length+' 筆'}</button>`:''}</div>`;
    }
    return `<div class="acc"><button class="lgr" data-act="dx" data-v="${esc(k)}" aria-expanded="${open}"><span class="row" style="gap:0;flex-wrap:nowrap"><i class="sw2" style="background:${colOf(k)}"></i>${esc(k)}</span><span class="row" style="gap:8px;flex-wrap:nowrap"><b class="amt">${money(v)}</b><span class="mute" style="min-width:34px;text-align:right">${pct(v,tot)}</span>${ic(open?'caret-up':'caret-down')}</span></button>${body}</div>`;
  }).join('');
  return `<div class="card"><div class="sec-t">花在哪（占比）</div><div class="sec-s">含大額，點圖或下面的分類可展開明細</div>${donutSvg(cats,tot)}<div style="margin-top:4px">${acc}</div></div>`;
}
function compareHtml(OK,curM,L){
  const first=OK.reduce((m,t)=>t.date<m?t.date:m,'9999').slice(0,7);
  const isCur=dm===curM,e=isCur?new Date().getDate():31;
  const pm=[1,2,3].map(k=>shiftM(dm,-k)).filter(m=>m>=first);
  const head=`<div class="sec-t">跟平常比</div>`;
  if(!pm.length)return `<div class="card">${head}<div class="mute">前面還沒有月份可以比</div></div>`;
  const inD=t=>+t.date.slice(8)<=e;
  const cur={},avg={};
  L.filter(inD).forEach(t=>cur[t.cat]=(cur[t.cat]||0)+t.amount);
  pm.forEach(m=>lifeOf(OK,m).filter(inD).forEach(t=>avg[t.cat]=(avg[t.cat]||0)+t.amount/pm.length));
  const names=[...new Set([...Object.keys(cur),...Object.keys(avg)])];
  const rows=names.map(k=>({k,c:cur[k]||0,a:avg[k]||0,d:(cur[k]||0)-(avg[k]||0)})).filter(r=>Math.round(r.c)||Math.round(r.a)).sort((a,b)=>Math.abs(b.d)-Math.abs(a.d));
  const m2=Math.max(1,...rows.map(r=>Math.abs(r.d)));
  const basis=isCur?`本月至今（1 到 ${e} 日）對照前 ${pm.length} 個月各自的 1 到 ${e} 日平均`:`${ymLabel(dm)}全月對照前 ${pm.length} 個月的月平均`;
  const tc=rows.reduce((s,r)=>s+r.c,0),ta=rows.reduce((s,r)=>s+r.a,0);
  return `<div class="card">${head}<div class="sec-s">${basis}，含大額</div>
  <div class="cax"><span>${ic('arrow-left')} 比平常少</span><span>比平常多 ${ic('arrow-right')}</span></div>
  ${rows.map(r=>{const w=Math.abs(r.d)/m2*48,lab=Math.round(r.d)===0?'持平':(r.d>0?'多 ':'少 ')+money(Math.abs(r.d));
    return `<div class="cmp"><div class="row sp" style="flex-wrap:nowrap"><span>${esc(r.k)}</span><b class="amt">${lab}</b></div>
    <div class="cb"><u></u>${Math.round(r.d)===0?'':`<i class="${r.d>0?'more':'less'}" style="${r.d>0?'left:50%':'right:50%'};width:${w.toFixed(1)}%"></i>`}</div>
    <div class="mute">${isCur?'本月至今':'當月'} ${money(r.c)}，平均 ${money(r.a)}</div></div>`}).join('')}
  <div class="cmp tot"><div class="row sp" style="flex-wrap:nowrap"><span>合計</span><b class="amt">${Math.round(tc-ta)===0?'持平':(tc>ta?'多 ':'少 ')+money(Math.abs(tc-ta))}</b></div><div class="mute">${isCur?'本月至今':'當月'} ${money(tc)}，平均 ${money(ta)}</div></div></div>`;
}
function vDash(){
  const OK=S.txs.filter(t=>t.status==='ok'),curM=today().slice(0,7);
  const L=lifeOf(OK,dm),isBig=t=>bucketOf(t)==='大額';
  const Bd=S.budget||{cats:{},fund:0,since:''};
  const budCats=BC.reduce((s,c)=>s+(Number(Bd.cats[c])||0),0),fund=Number(Bd.fund)||0,hasB=budCats>0;
  const [Y,M]=dm.split('-').map(Number),isCur=dm===curM;
  // 後段：大額、特別預算、本週、前幾大
  const big=sumA(L.filter(isBig)),spTot=L.reduce((s,t)=>s+(Number(t.sp)||0),0),estM=sumA(L.filter(t=>t.est));
  const since=Bd.since||curM,nM=dm<since?0:monthsBetween(since,dm);
  const bigAll=sumA(OK.filter(t=>isLifeT(t)&&isBig(t)&&t.date>=since+'-01'&&t.date.slice(0,7)<=dm));
  let week='';
  if(isCur&&hasB){
    const now=new Date(),dow=(now.getDay()+6)%7,mon=new Date(now);mon.setDate(now.getDate()-dow);const sun=new Date(mon);sun.setDate(mon.getDate()+6);
    const w0=ymdOf(mon),w1=ymdOf(sun),dimNow=new Date(now.getFullYear(),now.getMonth()+1,0).getDate();
    const ws=sumA(OK.filter(t=>isLifeT(t)&&t.date>=w0&&t.date<=w1&&bucketOf(t)==='日常')),q=budCats*7/dimNow,wl=q-ws;
    week=`<div class="sr"><span>本週日常</span><b class="amt"${wl<0?' style="color:var(--warn)"':''}>${wl>=0?'剩 '+money(wl):'超出 '+money(-wl)}</b></div><div class="mute">已花 ${money(ws)}，額度 ${money(q)}</div>`;
  }
  const top=[...L].sort((a,b)=>b.amount-a.amount).slice(0,5);
  const more=`<div class="card"><div class="sec-t">大額與其他</div>
    <div class="sr"><span>大額（單筆 $2,000 以上）</span><b class="amt">${money(big)}</b></div>
    ${hasB&&fund?`<div class="sr"><span>大額基金累積餘額</span><b class="amt">${money(fund*nM-bigAll)}</b></div><div class="mute">每月存 ${money(fund)}，從 ${since} 起算</div>`:''}
    ${spTot?`<div class="sr"><span>特別預算已用</span><b class="amt">${money(spTot)}</b></div>`:''}
    ${week}${estM?`<div class="sr"><span>其中估計值</span><b class="amt">≈${money(estM)}</b></div>`:''}
    <div class="sub-h">${Y}年${M}月最大的 5 筆，點進去可修改</div>${top.map(t=>txRow(t,{date:true})).join('')||'<div class="mute">沒有紀錄</div>'}
    <div class="mute" style="margin-top:8px">轉帳與餘額調整不計入花費，墊款與投資也不算。</div></div>`;
  return `<div class="dhead"><div class="row sp" style="flex-wrap:nowrap"><h1 style="margin:0">儀表板</h1><div class="row" style="flex-wrap:nowrap;gap:6px">${bellHtml()}<button class="btn" data-act="budget">${ic('sliders-horizontal')} ${hasB?'修改預算':'設定預算'}</button></div></div>
  <div class="mnav"><button class="btn ico" data-act="dmset" data-v="${shiftM(dm,-1)}" aria-label="上個月">${ic('caret-left')}</button><b>${Y}年${M}月</b><button class="btn ico" data-act="dmset" data-v="${shiftM(dm,1)}" aria-label="下個月"${dm>=curM?' disabled':''}>${ic('caret-right')}</button></div></div>
  ${trendHtml(OK,curM)}${todayHtml()}${budgetHtml(L,hasB,Bd)}${shareHtml(L)}${compareHtml(OK,curM,L)}${more}`;
}
