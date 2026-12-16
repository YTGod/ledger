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
let dm=today().slice(0,7),dtab='share',dd={cat:'',sub:''};
const bucket=t=>t.est?'日常':(t.fixed?'固定':(t.amount>=2000?'大額':'日常'));
const BC=['飲食','居住','交通','娛樂購物','其他'];
const COL={'飲食':'#4F7A5A','娛樂購物':'#9A7A28','居住':'#3E6A8A','交通':'#2F7C78','其他':'#75588A'};
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const monthsBetween=(a,b)=>(+b.slice(0,4)-+a.slice(0,4))*12+(+b.slice(5)-+a.slice(5))+1;
function budgetSheet(){
  const B=S.budget;
  openSheet(`<div class="row sp"><b style="font-size:18px">設定預算（每月）</b><button class="btn sm" data-act="close">取消</button></div>
  <div class="mute">各分類預算含固定支出（例如居住的水電），不含大額。</div>
  ${BC.map(c=>`<label>${c}</label><input id="b_${c}" type="number" inputmode="numeric" value="${B.cats[c]||''}" placeholder="0">`).join('')}
  <label>大額基金（每月存入多少，大額支出從這裡扣）</label><input id="b_fund" type="number" inputmode="numeric" value="${B.fund||''}" placeholder="0">
  <button class="btn pri" style="width:100%;margin-top:14px;padding:13px" data-act="bsave">儲存</button>`);
}
function vDash(){
  const OK=S.txs.filter(t=>t.status==='ok'),curM=today().slice(0,7);
  const months=[...new Set(OK.map(t=>t.date.slice(0,7)).concat([curM,dm]))].sort();
  const life=m=>OK.filter(t=>isLifeT(t)&&t.date.startsWith(m));
  const dayOf=m=>new Set(life(m).map(t=>t.date)).size;
  const okM=months.filter(m=>m!==dm&&m!==curM&&dayOf(m)>=15);
  const avgBy=f=>okM.length?okM.reduce((s,m)=>s+f(life(m)),0)/okM.length:0;
  const isReg=t=>bucket(t)!=='大額',isBig=t=>bucket(t)==='大額';
  const Bd=S.budget||{cats:{},fund:0,since:''};
  const budCats=BC.reduce((s,c)=>s+(Number(Bd.cats[c])||0),0),fund=Number(Bd.fund)||0,hasB=budCats>0;
  const L=life(dm),reg=sumA(L.filter(isReg)),big=sumA(L.filter(isBig)),spentM=reg+big;
  const limit=hasB?budCats+fund:avgBy(sumA);
  const [Y,M]=dm.split('-').map(Number),dim=new Date(Y,M,0).getDate(),isCur=dm===curM,elapsed=isCur?new Date().getDate():dim;
  const now=new Date(),dow=(now.getDay()+6)%7,mon=new Date(now);mon.setDate(now.getDate()-dow);const sun=new Date(mon);sun.setDate(mon.getDate()+6);
  const w0=ymd(mon),w1=ymd(sun),dimNow=new Date(now.getFullYear(),now.getMonth()+1,0).getDate();
  const wSpent=sumA(OK.filter(t=>isLifeT(t)&&t.date>=w0&&t.date<=w1&&bucket(t)==='日常'));
  const wDays=new Set(OK.filter(t=>isLifeT(t)&&t.date>=w0&&t.date<=today()).map(t=>t.date)).size,wEl=dow+1;
  const wQuota=hasB?budCats*7/dimNow:avgBy(l=>sumA(l.filter(t=>bucket(t)==='日常')))*7/30.4;
  const estM=sumA(L.filter(t=>t.est));
  const since=Bd.since||curM,nM=dm<since?0:monthsBetween(since,dm);
  const bigAll=sumA(OK.filter(t=>isLifeT(t)&&isBig(t)&&t.date>=since+'-01'&&t.date.slice(0,7)<=dm));
  const fundBal=fund*nM-bigAll;
  const mx=Math.max(spentM,limit,1);
  const bad=spentM>limit,left=limit-spentM;
  const moneyL=v=>v>=0?money(v):'超出 '+money(-v);
  const wLeft=wQuota-wSpent;
  // alerts
  const al=[];
  if(isCur){
    const bb=balances(),debt=Math.max(0,-(bb.card||0));
    if(debt>0)al.push(['',`信用卡待繳 ${money(debt)}，約 16 到 19 號從玉山扣款。玉山餘額 ${money(bb.esun||0)}，${(bb.esun||0)>=debt?'夠':'不夠'}。`]);
    if(hasB)BC.forEach(c=>{const b=Number(Bd.cats[c])||0,u=sumA(L.filter(t=>t.cat===c&&isReg(t)));if(b&&u>=b*0.8)al.push(['',`${c}已用預算 ${Math.round(u/b*100)}%（${money(u)} / ${money(b)}）`])});
    const last=OK.filter(t=>t.type==='expense').map(t=>t.date).sort().pop();
    if(last){const gap=Math.round((new Date(today())-new Date(last))/864e5);if(gap>=3)al.push(['',`已 ${gap} 天沒有記帳`])}
    if(dayOf(dm)/elapsed<0.7)al.push(['',`本月只記了 ${dayOf(dm)}/${elapsed} 天，數字可能偏低。`])
  }
  const alHtml=al.slice(0,2).map(a=>`<div class="al">${a[1]}</div>`).join('')+(al.length>2?`<details><summary class="mute">還有 ${al.length-2} 則提醒</summary>${al.slice(2).map(a=>`<div class="al">${a[1]}</div>`).join('')}</details>`:'');
  // insight
  let ins='';
  if(isCur){
    ins=wQuota?(wLeft>=0?`本週日常還剩 ${money(wLeft)}，平均每天可花 ${money(wLeft/Math.max(1,8-wEl))}`:`本週日常已超出 ${money(-wLeft)}`):'';
    if(hasB){const hot=BC.map(c=>[c,(Number(Bd.cats[c])||0)?sumA(L.filter(t=>t.cat===c&&isReg(t)))/Number(Bd.cats[c]):0]).sort((a,b)=>b[1]-a[1])[0];if(hot&&hot[1]>=0.5)ins+=`；${hot[0]}已用 ${Math.round(hot[1]*100)}%`}
    ins+='。'
  }else ins=`${Y}年${M}月共花 ${money(spentM)}，其中大額 ${money(big)}。`;
  // hero
  const barW=v=>Math.min(100,v/mx*100);
  const weekCard=isCur?`<div class="card" style="margin:0"><div class="mute">本週日常還剩</div><div class="amt" style="${wLeft<0?'color:var(--warn)':''}">${moneyL(wLeft)}</div>
    <div class="mute">已花 ${money(wSpent)} / ${hasB?'額度':'平均'} ${money(wQuota)}</div>
    <div class="mute ${wDays<wEl*0.7?'low':''}">本週記了 ${wDays}/${wEl} 天</div></div>`:'';
  const monthCard=`<div class="card" style="margin:0;${isCur?'':'grid-column:1/-1'}"><div class="mute">${isCur?'本月':'當月'}還剩（含大額）</div><div class="amt" style="${bad?'color:var(--warn)':''}">${moneyL(left)}</div>
    <div style="position:relative;height:14px;background:#E4E6EA;border-radius:7px;margin:8px 0 4px;overflow:visible"><div style="display:flex;height:100%;border-radius:7px;overflow:hidden;width:${barW(spentM)}%"><i style="width:${spentM?reg/spentM*100:0}%;background:var(--acc)"></i><i style="width:${spentM?big/spentM*100:0}%;background:#B4541E"></i></div>
    <span style="position:absolute;left:${limit/mx*100}%;top:-3px;width:3px;height:20px;background:#1E2630"></span>${isCur&&limit?`<span style="position:absolute;left:${limit*elapsed/dim/mx*100}%;top:0;width:1px;height:14px;background:#888"></span>`:''}</div>
    <div class="mute"><span class="dot" style="background:var(--acc)"></span>日常 ${money(reg)} <span class="dot" style="background:#B4541E;margin-left:6px"></span>大額 ${money(big)}</div>
    <div class="mute">${hasB?'預算':'月平均'} ${money(limit)}${hasB&&fund?'（含大額基金 '+money(fund)+'）':''}</div></div>`;
  const fundLine=hasB&&fund?`<div class="mute" style="margin:2px 2px 6px">大額基金累積餘額 <b>${money(fundBal)}</b>（每月存 ${money(fund)}，從 ${since} 起算）</div>`:'';
  // tabs
  const tabs=[['share','占比'],['change','變化'],['top','大筆'],['trend','走勢']];
  const tabHtml=`<div class="dtabs">${tabs.map(([k,n])=>`<button class="${dtab===k?'on':''}" data-act="dtab" data-v="${k}">${n}</button>`).join('')}</div>`;
  const grp=(l,f)=>{const o={};l.forEach(t=>{const k=f(t);o[k]=(o[k]||0)+t.amount});return o};
  let body='';
  if(dtab==='share'){
    const cur=grp(L,t=>t.cat),tot=sumA(L);
    if(!dd.cat){
      const cats=Object.entries(cur).sort((a,b)=>b[1]-a[1]);let a0=0;
      const grad=cats.map(([k,v])=>{const s=a0/tot*100;a0+=v;return `${COL[k]||'#ccc'} ${s}% ${a0/tot*100}%`}).join(',');
      body=`<div class="card"><div class="donut" style="background:conic-gradient(${grad||'#eee 0 100%'})"><div class="pc"><span class="mute" style="font-weight:400">共</span>${money(tot)}</div></div>
      ${cats.map(([k,v])=>{const b=Number(Bd.cats[k])||0,u=sumA(L.filter(t=>t.cat===k&&isReg(t)));return `<div class="lgr" data-act="dcat" data-v="${esc(k)}"><span><span class="dot" style="background:${COL[k]||'#ccc'}"></span>${esc(k)}</span><span><b class="amt">${money(v)}</b> <span class="mute">${tot?Math.round(v/tot*100):0}%</span></span></div>${b?`<div class="bar" style="margin:-2px 4px 4px"><i style="width:${Math.min(100,u/b*100)}%;background:${u>b?'#B4541E':'var(--acc)'}"></i></div><div class="mute" style="margin:0 4px 4px">預算 ${money(b)}，日常已用 ${money(u)}</div>`:''}`}).join('')||'<div class="mute">這個月沒有紀錄</div>'}
      <div class="mute">點分類看子分類，再點看每筆明細（可修改）。</div></div>`;
    }else if(!dd.sub){
      const subs=Object.entries(grp(L.filter(t=>t.cat===dd.cat),t=>t.sub||'未分')).sort((a,b)=>(a[0]==='未分')-(b[0]==='未分')||b[1]-a[1]),st=subs.reduce((s,x)=>s+x[1],0);
      body=`<div class="card"><button class="btn sm" data-act="dback">${ic('caret-left')} 全部分類</button><h2 style="margin:8px 0 4px">${esc(dd.cat)} ${money(st)}</h2>${subs.map(([k,v])=>`<div class="lgr" data-act="dsub" data-v="${esc(k)}"><span>${esc(k)}</span><span><b class="amt">${money(v)}</b> <span class="mute">${Math.round(v/st*100)}%</span></span></div>`).join('')||'<div class="mute">沒有紀錄</div>'}</div>`;
    }else{
      const rows=L.filter(t=>t.cat===dd.cat&&(t.sub||'未分')===dd.sub).sort((a,b)=>b.date.localeCompare(a.date));
      body=`<button class="btn sm" data-act="dback">${ic('caret-left')} ${esc(dd.cat)}</button><h2 style="margin:8px 0 4px">${esc(dd.cat)}／${esc(dd.sub)} ${money(sumA(rows))}</h2>${rows.map(txRow).join('')||'<div class="mute">沒有紀錄</div>'}`;
    }
  }else if(dtab==='change'){
    const cur=grp(L,t=>t.cat),avgC={};okM.forEach(m=>{Object.entries(grp(life(m),t=>t.cat)).forEach(([k,v])=>avgC[k]=(avgC[k]||0)+v/okM.length)});
    const names=[...new Set([...Object.keys(cur),...Object.keys(avgC)])],diffs=names.map(k=>[k,(cur[k]||0)-(avgC[k]||0),cur[k]||0,avgC[k]||0]).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));
    const m2=Math.max(1,...diffs.map(d=>Math.abs(d[1])));
    body=`<div class="card"><div class="mute">跟月平均比（右＝比平常多，左＝比平常少）</div>${diffs.map(([k,d,c,a])=>`<div style="margin:10px 0"><div class="row sp"><span>${esc(k)}</span><span><b class="amt" style="color:${d>0?'var(--warn)':'var(--acc)'}">${d>=0?'+':'−'}${money(Math.abs(d))}</b> <span class="mute">${money(c)} / 平均 ${money(a)}</span></span></div>
    <div style="position:relative;height:10px;background:#E4E6EA;border-radius:5px"><i style="position:absolute;top:0;height:100%;${d>=0?'left:50%':'right:50%'};width:${Math.abs(d)/m2*50}%;background:${d>0?'#B4541E':'var(--acc)'};border-radius:5px"></i><i style="position:absolute;left:50%;top:-2px;width:2px;height:14px;background:#1E2630"></i></div></div>`).join('')}<div class="mute">平均只計其他紀錄 ≥15 天的完整月份（${okM.length} 個月）。</div></div>`;
  }else if(dtab==='top'){
    body=`<div class="card" style="padding:4px 10px"><div class="mute" style="margin:6px 0">本月最大的 10 筆（點進去可修改）</div></div>`+[...L].sort((a,b)=>b.amount-a.amount).slice(0,10).map(txRow).join('')||'<div class="card mute">沒有紀錄</div>';
  }else{
    const last12=months.slice(-12),mt=last12.map(m=>{const l=life(m);return {m,r:sumA(l.filter(isReg)),b:sumA(l.filter(isBig)),days:dayOf(m)}});
    const cap=Math.max(1,...mt.map(x=>x.r))*1.5;
    const chart=mt.map(x=>{const h=v=>Math.min(v/cap,1)*100;const tr=x.r+x.b>cap;return `<div class="${x.m===dm?'sel':''}" data-act="dmset" data-v="${x.m}" style="${x.days<15?'opacity:.5':''}"><div class="st"><u class="k3" style="height:${h(x.b)}px"></u><u class="k1" style="height:${h(x.r)}px"></u></div>${tr?'↑':''}${x.m.slice(2).replace('-','/')}<br><span class="${x.days<15?'low':''}">${x.days<15?'?':x.days+'天'}</span></div>`}).join('');
    const cumAct=[],cumAvg=[];let c0=0;
    for(let d=1;d<=dim;d++){c0+=sumA(L.filter(t=>+t.date.slice(8)===d&&isReg(t)));cumAct.push(c0)}
    for(let d=1;d<=dim;d++){cumAvg.push(okM.length?okM.reduce((s,m)=>s+sumA(life(m).filter(t=>+t.date.slice(8)<=d&&isReg(t))),0)/okM.length:0)}
    const cmx=Math.max(1,...cumAct,...cumAvg),px=(d,v)=>`${(d/(dim-1))*280+10},${110-v/cmx*100}`;
    const lim=isCur?elapsed:dim;
    const svg=`<svg viewBox="0 0 300 120" style="width:100%"><polyline fill="none" stroke="#6B7380" stroke-width="2" stroke-dasharray="4 3" points="${cumAvg.map((v,i)=>px(i,v)).join(' ')}"/><polyline fill="none" stroke="#245A7A" stroke-width="2.5" points="${cumAct.slice(0,lim).map((v,i)=>px(i,v)).join(' ')}"/></svg>`;
    const sm=BC.map(c=>{const v=months.slice(-6).map(m=>sumA(life(m).filter(t=>t.cat===c)));const mm=Math.max(1,...v);return `<div class="card" style="margin:0;padding:8px 10px"><div class="row sp"><b style="font-size:13px">${c}</b><span class="mute" style="font-size:11px">最高 ${money(mm)}</span></div><div style="display:flex;gap:3px;align-items:flex-end;height:44px">${v.map(x=>`<i style="flex:1;background:${COL[c]};border-radius:2px;height:${Math.max(x?2:0,x/mm*44)}px"></i>`).join('')}</div></div>`}).join('');
    body=`<div class="card"><div class="mute">每月走勢（藍＝日常＋固定，橘＝大額；淡色加「?」＝紀錄少於 15 天；「↑」＝大額超出圖高）</div><div class="mc">${chart}</div></div>
    <div class="card"><div class="mute">本月累積日常花費（實線）vs 平均（虛線）</div>${svg}<div class="mute">不含大額，避免一筆大額把線拉歪。</div></div>
    <div class="mute" style="margin:8px 2px 4px">各分類近 6 個月</div><div class="grid">${sm}</div>`;
  }
  return `<div class="row sp"><button class="btn sm" data-act="dmset" data-v="${shiftM(dm,-1)}">${ic('caret-left')}</button><h1 style="margin:0">${Y}年${M}月</h1><button class="btn sm" data-act="dmset" data-v="${shiftM(dm,1)}"${dm>=curM?' disabled style="opacity:.3"':''}>${ic('caret-right')}</button></div>
  <div class="hero" style="margin-top:12px">${weekCard}${monthCard}</div>${fundLine}
  ${hasB?'':'<div class="note">還沒設定預算，目前用你的月平均當基準。<button class="btn sm" data-act="budget" style="margin-left:6px">設定預算</button></div>'}
  ${estM?`<div class="mute" style="margin:2px">其中 ≈${money(estM)} 為估計值</div>`:''}
  ${alHtml}<div class="al g"><b>重點：</b>${ins}</div>
  ${tabHtml}${body}
  <div style="margin-top:12px"><button class="btn sm" data-act="budget">${hasB?'修改預算':'設定預算'}</button></div>
  <div class="mute" style="margin-top:8px">轉帳與餘額調整不計入花費。本週＝週一到週日，只算日常（不含固定、大額）。</div>`;
}
