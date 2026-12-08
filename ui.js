async function loadBootstrap(){}
function renderAfterSave(){}
async function voidOp(txId){
  const reason=prompt('سبب الإلغاء (يُسجل في سجل التدقيق، وتبقى العملية ظاهرة كملغاة):');
  if(reason===null)return;
  try{ await apiPost('/void',{txId,reason}); }catch(e){ alert('⚠️ '+e.message); return; }
  const p=document.querySelector('.page.active').id.replace('page-',''); renderPage(p); renderDashboard();
}
const voidCell=x=>x.voided?'<span class="badge badge-danger">ملغاة</span>':`<button class="btn btn-danger btn-sm" onclick="voidOp(${Number(x.txId)})">إلغاء</button>`;
const rowCls=x=>x.voided?' style="opacity:.5;text-decoration:line-through"':'';

/* ===================== SHARED HELPERS ===================== */
function updateDate(){ document.getElementById('currentDate').textContent = new Date().toLocaleDateString('ar-YE',{weekday:'long',year:'numeric',month:'long',day:'numeric'}); }
function totalCashYER(){ return BOXES.reduce((s,k)=>{const b=DB.boxes[k]; return s+b.YER+b.USD*DB.settings.rates.usd+b.SAR*DB.settings.rates.sar;},0); }
function invBalance(type,asOf){ return r3(DB.inventory.filter(i=>i.type===type&&(!asOf||i.date<=asOf)).reduce((s,i)=>s+i.eq21,0)); }
/* موجب = للموزع (علينا) ، سالب = على الموزع */
function distBalance(distId,asOf){
  const d=DB.distributors.find(x=>x.id===distId)||{};
  const inOpen=!asOf||(d.openingDate||'')<=asOf;
  let gold=inOpen?(d.openingGold||0):0, fees=inOpen?(d.openingFees||0):0;
  live(DB.distMovements).forEach(m=>{ if(m.distributorId===distId&&(!asOf||m.date<=asOf)){ const f=distSign(m.type); gold+=m.eq21*f; fees+=m.fees*f; } });
  return {gold:r3(gold),fees:r2(fees)};
}
function distTotals(asOf){
  let totalDebit=0,totalCredit=0;
  DB.distributors.forEach(d=>{ const g=distBalance(d.id,asOf).gold; if(g<0) totalDebit+=-g; else totalCredit+=g; });
  return {totalDebit:r3(totalDebit),totalCredit:r3(totalCredit),totalGold:r3(totalCredit-totalDebit)};
}

/* ===================== NAVIGATION ===================== */
function goPage(page){
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.getElementById('page-'+page).classList.add('active');
  document.querySelectorAll('#bottomNav button').forEach(b=>b.classList.remove('active'));
  const btn = document.querySelector('#bottomNav button[data-page="'+page+'"]');
  if(btn) btn.classList.add('active');
  renderPage(page);
  window.scrollTo(0,0);
}
function showSub(page,sub,el){
  document.querySelectorAll('#page-'+page+' .subtab').forEach(s=>s.classList.remove('active'));
  document.getElementById(page+'-'+sub).classList.add('active');
  el.parentElement.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
  el.classList.add('active');
}
function renderPage(page){
  const map = {
    dashboard: renderDashboard, sales: sale_renderAll, purchases: pur_renderAll,
    addedgold: gold_renderAll, warehouse: wh_renderAll, opening: open_renderAll, cashbox: cash_renderAll,
    distributors: dist_renderAll, expenses: exp_renderAll, accounts: acc_renderAll,
    trialbalance: tb_renderAll, ledger: ldg_render, count: cnt_renderAll, period: per_render,
    reports: null, partners: par_renderAll, audit: aud_renderAll, closing: cls_renderAll, settings: set_renderAll
  };
  if(map[page]) map[page]();
}

/* ===================== DASHBOARD ===================== */
function renderDashboard(){
  const newGold = invBalance('جديد'), brokenGold = invBalance('كسر');
  document.getElementById('dash_newGold').textContent = newGold.toFixed(2)+'g';
  document.getElementById('dash_brokenGold').textContent = brokenGold.toFixed(2)+'g';
  document.getElementById('dash_cash').textContent = totalCashYER().toFixed(0)+' ر';
  const dt = distTotals();
  document.getElementById('dash_debts').textContent = dt.totalDebit.toFixed(2)+'g';
  const all=periodTotals(DB,'','');
  document.getElementById('dash_sales').textContent = all.sales.toFixed(0)+' ر';
  document.getElementById('dash_purchases').textContent = all.purchases.toFixed(0)+' ر';
  document.getElementById('dash_expenses').textContent = all.expenses.toFixed(0)+' ر';
  document.getElementById('dash_net').textContent = all.net.toFixed(0)+' ريال';
  const today = todayStr();
  const td=periodTotals(DB,today,today), todaySales=td.sales, todayPurchases=td.purchases, todayExpenses=td.expenses;
  document.getElementById('dash_todaySales').textContent = todaySales.toFixed(0)+' ريال';
  document.getElementById('dash_todayPurchases').textContent = todayPurchases.toFixed(0)+' ريال';
  document.getElementById('dash_todayExpenses').textContent = todayExpenses.toFixed(0)+' ريال';
  document.getElementById('dash_todayInvoices').textContent = live(DB.sales).filter(s=>s.date===today).length + live(DB.purchases).filter(p=>p.date===today).length;

  const alerts=[];
  if(newGold<0) alerts.push({t:'danger',m:'عجز في الذهب الجديد'});
  if(brokenGold<0) alerts.push({t:'danger',m:'عجز في الذهب الكسر'});
  if(dt.totalDebit>1000) alerts.push({t:'warning',m:'ذهب مرتفع على الموزعين: '+dt.totalDebit.toFixed(2)+'g'});
  if(totalCashYER()<10000) alerts.push({t:'info',m:'رصيد نقدي منخفض'});
  if(!DB.lastBackup||DB.lastBackup<daysAgo(1)) alerts.push({t:'warning',m:DB.lastBackup?'آخر نسخة احتياطية: '+DB.lastBackup:'لم تأخذ نسخة احتياطية بعد (الإعدادات ← النسخ)'});
  document.getElementById('dash_alertCount').textContent = alerts.length;
  document.getElementById('dash_alerts').innerHTML = alerts.map(a=>`<div class="alert alert-${a.t}">${esc(a.m)}</div>`).join('');
}

/* ===================== SALES ===================== */
function sale_calc(){
  const w=+document.getElementById('sale_weight').value||0, p=+document.getElementById('sale_price').value||0;
  const m=+document.getElementById('sale_manuf').value||0, k=document.getElementById('sale_karat').value;
  const goldValue=w*p, total=goldValue+m, eq=eq21(w,k);
  document.getElementById('sale_total').value=total.toFixed(2);
  document.getElementById('sale_eq21').textContent=eq.toFixed(3)+'g';
  document.getElementById('sale_sumGold').textContent=goldValue.toFixed(2)+' ريال';
  document.getElementById('sale_sumManuf').textContent=m.toFixed(2)+' ريال';
  document.getElementById('sale_sumTotal').textContent=total.toFixed(2)+' ريال';
}
async function sale_save(){
  const customer=document.getElementById('sale_customer').value, employee=document.getElementById('sale_employee').value;
  const category=document.getElementById('sale_category').value, goldType=document.getElementById('sale_goldType').value;
  const karat=document.getElementById('sale_karat').value, weight=+document.getElementById('sale_weight').value||0;
  const price=+document.getElementById('sale_price').value||0, manuf=+document.getElementById('sale_manuf').value||0;
  if(!customer||!employee||!category||weight<=0||price<=0){ alert('يرجى تعبئة الحقول المطلوبة بقيم صحيحة (أكبر من صفر)'); return; }
  const date=document.getElementById('sale_date').value||todayStr();
  const total=weight*price+manuf;
  const notes=document.getElementById('sale_notes').value;
  try{
    await apiPost('/sales', {paid:document.getElementById('sale_paid').value,date,customer,employee,category,goldType,karat,weight,price,manuf,total,notes});
    await loadBootstrap(); // إعادة تحميل البيانات من الخادم بعد نجاح العملية
  }catch(e){ alert('⚠️ '+e.message); return; }
  sale_renderAll(); renderDashboard();
  ['sale_customer','sale_employee','sale_category','sale_weight','sale_price','sale_paid','sale_notes'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('sale_manuf').value='0'; document.getElementById('sale_total').value='';
  document.getElementById('sale_eq21').textContent='0.000g';
  document.getElementById('sale_no').value=genNoPeek('SAL','sale');
  alert('✅ تم حفظ الفاتورة وترحيل القيود تلقائياً');
}
function genNoPeek(prefix,key){ const n=new Date(); return `${prefix}-${n.getFullYear()}${String(n.getMonth()+1).padStart(2,'0')}${String(n.getDate()).padStart(2,'0')}-${String((DB.counters[key]||0)+1).padStart(4,'0')}`; }
function sale_renderLog(){
  const from=document.getElementById('sale_logFrom').value, to=document.getElementById('sale_logTo').value;
  let rows=DB.sales.slice().reverse();
  
  if(from) rows=rows.filter(s=>s.date>=from);
  if(to) rows=rows.filter(s=>s.date<=to);
  document.getElementById('sale_table').innerHTML = rows.map(s=>`<tr${rowCls(s)}><td>${esc(s.invoiceNo)}</td><td>${esc(s.date)}</td><td>${esc(s.customer)}</td><td>${esc(s.category)}</td><td>${esc(s.karat)}</td><td>${s.weight}g</td><td>${s.eq.toFixed(3)}g</td><td>${s.total.toFixed(2)}</td><td>${(s.total-s.paid).toFixed(2)}</td><td>${voidCell(s)}</td></tr>`).join('');
}
function sale_renderSummary(){
  const ls=live(DB.sales), totalSales=ls.reduce((s,x)=>s+x.total,0), totalGold=ls.reduce((s,x)=>s+x.eq,0), count=ls.length;
  document.getElementById('sale_totS').textContent=totalSales.toFixed(2)+' ريال';
  document.getElementById('sale_totG').textContent=totalGold.toFixed(3)+'g';
  document.getElementById('sale_cnt').textContent=count;
  document.getElementById('sale_avg').textContent=(count>0?totalSales/count:0).toFixed(2)+' ريال';
}
function sale_renderAll(){
  par_names('عميل','sale_names');
  if(!document.getElementById('sale_no').value) document.getElementById('sale_no').value=genNoPeek('SAL','sale');
  if(!document.getElementById('sale_date').value) document.getElementById('sale_date').value=todayStr();
  if(!document.getElementById('sale_logFrom').value){ document.getElementById('sale_logFrom').value=todayStr(); document.getElementById('sale_logTo').value=todayStr(); }
  sale_renderLog(); sale_renderSummary();
}

/* ===================== PURCHASES ===================== */
function pur_calc(){
  const w=+document.getElementById('pur_weight').value||0, p=+document.getElementById('pur_price').value||0, k=document.getElementById('pur_karat').value;
  document.getElementById('pur_total').value=(w*p).toFixed(2);
  document.getElementById('pur_eq21').textContent=eq21(w,k).toFixed(3)+'g';
}
async function pur_save(){
  const seller=document.getElementById('pur_seller').value, employee=document.getElementById('pur_employee').value;
  const category=document.getElementById('pur_category').value, goldType=document.getElementById('pur_goldType').value;
  const karat=document.getElementById('pur_karat').value, weight=+document.getElementById('pur_weight').value||0, price=+document.getElementById('pur_price').value||0;
  if(!seller||!employee||!category||weight<=0||price<=0){ alert('يرجى تعبئة الحقول المطلوبة بقيم صحيحة (أكبر من صفر)'); return; }
  const date=document.getElementById('pur_date').value||todayStr(), total=weight*price, notes=document.getElementById('pur_notes').value;
  try{
    await apiPost('/purchases',{paid:document.getElementById('pur_paid').value,date,seller,employee,category,goldType,karat,weight,price,total,notes});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  pur_renderAll(); renderDashboard();
  ['pur_seller','pur_employee','pur_category','pur_weight','pur_price','pur_paid','pur_notes'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('pur_total').value=''; document.getElementById('pur_eq21').textContent='0.000g';
  document.getElementById('pur_no').value=genNoPeek('PUR','purchase');
  alert('✅ تم حفظ الفاتورة وترحيل القيود تلقائياً');
}
function pur_renderAll(){
  par_names('مورد','pur_names');
  if(!document.getElementById('pur_no').value) document.getElementById('pur_no').value=genNoPeek('PUR','purchase');
  if(!document.getElementById('pur_date').value) document.getElementById('pur_date').value=todayStr();
  document.getElementById('pur_table').innerHTML = DB.purchases.slice().reverse().map(p=>`<tr${rowCls(p)}><td>${esc(p.invoiceNo)}</td><td>${esc(p.date)}</td><td>${esc(p.seller)}</td><td>${esc(p.category)}</td><td>${esc(p.karat)}</td><td>${p.weight}g</td><td>${p.eq.toFixed(3)}g</td><td>${p.total.toFixed(2)}</td><td>${(p.total-p.paid).toFixed(2)}</td><td>${voidCell(p)}</td></tr>`).join('');
  const totS=live(DB.purchases).reduce((s,x)=>s+x.total,0), totG=live(DB.purchases).reduce((s,x)=>s+x.eq,0);
  document.getElementById('pur_totS').textContent=totS.toFixed(2)+' ريال';
  document.getElementById('pur_totG').textContent=totG.toFixed(3)+'g';
  document.getElementById('pur_cnt').textContent=live(DB.purchases).length;
}

/* ===================== ADDED GOLD ===================== */
function gold_calcNew(){ const w=+document.getElementById('gold_ngWeight').value||0,k=document.getElementById('gold_ngKarat').value; document.getElementById('gold_ngEq21').textContent=eq21(w,k).toFixed(3)+'g'; }
async function gold_addNew(){
  const weight=+document.getElementById('gold_ngWeight').value||0, karat=document.getElementById('gold_ngKarat').value;
  if(weight<=0) return;
  try{
    await apiPost('/inventory/add-new',{weight,karat,category:document.getElementById('gold_ngCategory').value,qty:+document.getElementById('gold_ngQty').value||1,date:document.getElementById('gold_ngDate').value||todayStr()});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  gold_renderAll(); renderDashboard();
  document.getElementById('gold_ngWeight').value=''; document.getElementById('gold_ngEq21').textContent='0.000g';
  alert('✅ تم وترحيل القيد تلقائياً');
}
function gold_calcFilter(){
  const w=+document.getElementById('gold_flWeight').value||0, y=+document.getElementById('gold_flYield').value||0, k=document.getElementById('gold_flKarat').value;
  const r=w*y/100;
  document.getElementById('gold_flResult').value=r.toFixed(3);
  document.getElementById('gold_flLoss').value=(w-r).toFixed(3);
  document.getElementById('gold_flEq21').textContent=eq21(r,k).toFixed(3)+'g';
}
async function gold_doFilter(){
  const weight=+document.getElementById('gold_flWeight').value||0, yieldPct=+document.getElementById('gold_flYield').value||0, karat=document.getElementById('gold_flKarat').value;
  if(weight<=0) return;
  try{
    await apiPost('/inventory/filter',{weight,yieldPct,karat,ref:document.getElementById('gold_flRef').value,date:document.getElementById('gold_flDate').value||todayStr()});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  gold_renderAll(); renderDashboard();
  document.getElementById('gold_flWeight').value=''; document.getElementById('gold_flResult').value=''; document.getElementById('gold_flLoss').value=''; document.getElementById('gold_flEq21').textContent='0.000g';
  alert('✅ تمت التصفية وترحيل القيد تلقائياً');
}
function gold_calcTr(){
  const w=+document.getElementById('gold_trWeight').value||0, k=document.getElementById('gold_trKarat').value, eq=eq21(w,k);
  document.getElementById('gold_trEq21').textContent=eq.toFixed(3)+'g';
  document.getElementById('gold_trOut').textContent=w.toFixed(3)+'g';
  document.getElementById('gold_trIn').textContent=w.toFixed(3)+'g';
}
async function gold_doTransfer(){
  const weight=+document.getElementById('gold_trWeight').value||0, karat=document.getElementById('gold_trKarat').value;
  if(weight<=0) return;
  try{
    await apiPost('/inventory/transfer',{weight,karat,ref:document.getElementById('gold_trRef').value,date:document.getElementById('gold_trDate').value||todayStr()});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  gold_renderAll(); renderDashboard();
  document.getElementById('gold_trWeight').value=''; document.getElementById('gold_trEq21').textContent='0.000g';
  document.getElementById('gold_trOut').textContent='0g'; document.getElementById('gold_trIn').textContent='0g';
  alert('✅ تم التحويل وترحيل القيد تلقائياً');
}
function gold_renderAll(){
  document.getElementById('gold_brokenBal').textContent=invBalance('كسر').toFixed(3)+'g';
  document.getElementById('gold_newBal').textContent=invBalance('جديد').toFixed(3)+'g';
  ['gold_ngDate','gold_flDate','gold_trDate'].forEach(id=>{ if(!document.getElementById(id).value) document.getElementById(id).value=todayStr(); });
  const badgeMap={'جديد':'badge-success','تصفية':'badge-info','تحويل':'badge-warning'};
  document.getElementById('gold_logTable').innerHTML = DB.addedGoldOps.slice().reverse().map(o=>`<tr${rowCls(o)}><td>${esc(o.date)}</td><td><span class="badge ${badgeMap[o.type]||'badge-success'}">${esc(o.type)}</span></td><td>${o.weight.toFixed(3)}g</td><td>${o.eq21.toFixed(3)}g</td><td>${esc(o.details)}</td><td>${voidCell(o)}</td></tr>`).join('');
}

/* ===================== OPENING BALANCE ===================== */
function open_calcInv(){ const w=+document.getElementById('open_invWeight').value||0,k=document.getElementById('open_invKarat').value; document.getElementById('open_invEq21').textContent=eq21(w,k).toFixed(3)+'g'; }
async function open_addInv(){
  const type=document.getElementById('open_invType').value, weight=+document.getElementById('open_invWeight').value||0, karat=document.getElementById('open_invKarat').value;
  if(weight<=0){ alert('أدخل وزناً أكبر من صفر'); return; }
  try{
    await apiPost('/opening/inventory',{type,weight,karat,category:document.getElementById('open_invCategory').value,qty:+document.getElementById('open_invQty').value||1});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  open_renderAll(); renderDashboard();
  document.getElementById('open_invWeight').value=''; document.getElementById('open_invCategory').value=''; document.getElementById('open_invEq21').textContent='0.000g';
  alert('✅ تم الإضافة وترحيل القيد تلقائياً');
}
function open_calcCash(){
  const yer=+document.getElementById('open_cashYER').value||0, usd=+document.getElementById('open_cashUSD').value||0, sar=+document.getElementById('open_cashSAR').value||0;
  document.getElementById('open_cashConverted').value=(yer+usd*DB.settings.rates.usd+sar*DB.settings.rates.sar).toFixed(2);
}
async function open_saveCash(){
  const YER=+document.getElementById('open_cashYER').value||0, USD=+document.getElementById('open_cashUSD').value||0, SAR=+document.getElementById('open_cashSAR').value||0;
  try{
    await apiPost('/opening/cash',{YER,USD,SAR});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  open_renderAll(); renderDashboard();
  alert('✅ تم الحفظ وترحيل القيد تلقائياً');
}
async function open_addDist(){
  const name=document.getElementById('open_distName').value;
  if(!name){ alert('أدخل اسم الموزع'); return; }
  try{
    await apiPost('/opening/distributor',{name,phone:document.getElementById('open_distPhone').value,eq:+document.getElementById('open_distEq21').value||0,fees:+document.getElementById('open_distFees').value||0});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  open_renderAll(); renderDashboard();
  document.getElementById('open_distName').value=''; document.getElementById('open_distPhone').value='';
  document.getElementById('open_distEq21').value='0'; document.getElementById('open_distFees').value='0';
  alert('✅ تم الإضافة');
}
async function open_confirm(){
  try{ const r=await apiPost('/opening/confirm',{}); DB.openingNetGold=r.openingNetGold; await loadBootstrap(); }catch(e){ alert('⚠️ '+e.message); return; }
  open_renderAll(); alert('✅ تم تأكيد واعتماد الرصيد الافتتاحي');
}
function open_renderAll(){
  document.getElementById('open_invTable').innerHTML = DB.inventory.filter(i=>i.isOpening&&!i.reversed&&!i.reversal).map(i=>`<tr><td>${esc(i.type)}</td><td>${i.weight}g</td><td>${esc(i.karat)}</td><td>${esc(i.category||'-')}</td><td>${i.eq21.toFixed(3)}g</td><td>${DB.openingConfirmed?'':voidCell(i)}</td></tr>`).join('');
  if(!document.getElementById('open_cashYER').value){ const oc=DB.openingCash||{YER:0,USD:0,SAR:0}; document.getElementById('open_cashYER').value=oc.YER; document.getElementById('open_cashUSD').value=oc.USD; document.getElementById('open_cashSAR').value=oc.SAR; open_calcCash(); }
  document.getElementById('open_distTable').innerHTML = DB.distributors.map(d=>{const b=distBalance(d.id); return `<tr><td>${esc(d.name)}</td><td>${esc(d.phone||'-')}</td><td>${b.gold.toFixed(3)}g</td><td>${b.fees.toFixed(2)}</td><td>${(!DB.openingConfirmed&&d.openTx)?voidCell({txId:d.openTx}):''}</td></tr>`;}).join('');
  const newGold=invBalance('جديد'), brokenGold=invBalance('كسر');
  document.getElementById('open_sumNewGold').textContent=newGold.toFixed(3)+'g';
  document.getElementById('open_sumBrokenGold').textContent=brokenGold.toFixed(3)+'g';
  document.getElementById('open_sumCash').textContent=totalCashYER().toFixed(2)+' ر';
  document.getElementById('open_sumDebts').textContent=distTotals().totalDebit.toFixed(2)+'g';
}

/* ===================== CASHBOX ===================== */
async function cash_addMovement(){
  const type=document.getElementById('cash_movType').value, currency=document.getElementById('cash_movCurrency').value, amount=+document.getElementById('cash_movAmount').value||0;
  if(amount<=0){ alert('أدخل مبلغاً أكبر من صفر'); return; }
  try{
    await apiPost('/cash/movements',{type,currency,amount,desc:document.getElementById('cash_movDesc').value});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  cash_renderAll(); renderDashboard();
  document.getElementById('cash_movAmount').value=''; document.getElementById('cash_movDesc').value='';
  alert('✅ تم التسجيل وترحيل القيد تلقائياً');
}
async function cash_doTransfer(){
  const from=document.getElementById('cash_fromBox').value, to=document.getElementById('cash_toBox').value, currency=document.getElementById('cash_trCurrency').value, amount=+document.getElementById('cash_trAmount').value||0;
  if(from===to){ alert('الصندوقان متطابقان'); return; }
  if(!amount){ alert('أدخل المبلغ'); return; }
  try{
    await apiPost('/cash/transfer',{from,to,currency,amount});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  cash_renderAll();
  document.getElementById('cash_trAmount').value='';
  alert('✅ تم التحويل');
}
function cash_checkCount(){
  const cYER=+document.getElementById('cash_cntYER').value||0, cUSD=+document.getElementById('cash_cntUSD').value||0, cSAR=+document.getElementById('cash_cntSAR').value||0;
  const diff = (cYER-DB.cashbox.YER) + (cUSD-DB.cashbox.USD)*DB.settings.rates.usd + (cSAR-DB.cashbox.SAR)*DB.settings.rates.sar;
  const box=document.getElementById('cash_countResult');
  if(diff===0){ box.className='alert-box alert-success'; box.textContent='✅ مطابق'; }
  else if(diff>0){ box.className='alert-box alert-warning'; box.textContent='⚠️ زيادة: '+diff.toFixed(2)+' ريال'; }
  else { box.className='alert-box alert-danger'; box.textContent='❌ عجز: '+Math.abs(diff).toFixed(2)+' ريال'; }
}
function cash_renderAll(){
  document.getElementById('cash_YER').textContent=DB.cashbox.YER.toFixed(2);
  document.getElementById('cash_USD').textContent=DB.cashbox.USD.toFixed(2);
  document.getElementById('cash_SAR').textContent=DB.cashbox.SAR.toFixed(2);
  document.getElementById('cash_total').textContent=totalCashYER().toFixed(2)+' ريال';
  const typeLabel={in:'قبض',out:'صرف'}, curLabel={YER:'ريال يمني',USD:'دولار',SAR:'ريال سعودي'};
  document.getElementById('cash_movTable').innerHTML = DB.cashMovements.slice().reverse().map(m=>`<tr${rowCls(m)}><td>${esc(m.date)}</td><td><span class="badge ${m.type==='in'?'badge-success':'badge-danger'}">${typeLabel[m.type]}</span></td><td>${curLabel[m.currency]}</td><td>${m.amount.toFixed(2)}</td><td>${esc(m.desc||'-')}</td><td>${voidCell(m)}</td></tr>`).join('');
}

/* ===================== DISTRIBUTORS ===================== */
async function dist_add(){
  const name=document.getElementById('dist_name').value;
  if(!name){ alert('أدخل الاسم'); return; }
  try{
    await apiPost('/distributors',{name,phone:document.getElementById('dist_phone').value});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  dist_renderAll();
  document.getElementById('dist_name').value=''; document.getElementById('dist_phone').value='';
}
function dist_calcMovEq(){ const w=+document.getElementById('dist_movWeight').value||0,k=document.getElementById('dist_movKarat').value; document.getElementById('dist_movEq21').textContent=eq21(w,k).toFixed(3)+'g'; }
async function dist_saveMovement(){
  const distId=+document.getElementById('dist_movDist').value;
  const type=document.getElementById('dist_movType').value, receipt=document.getElementById('dist_movReceipt').value, weight=+document.getElementById('dist_movWeight').value||0;
  if(!distId){ alert('اختر الموزع'); return; }
  if(!receipt){ alert('أدخل رقم السند'); return; }
  if(weight<=0){ alert('أدخل وزناً أكبر من صفر'); return; }
  const date=document.getElementById('dist_movDate').value||todayStr();
  const karat=document.getElementById('dist_movKarat').value, fees=+document.getElementById('dist_movFees').value||0;
  const goldType=document.getElementById('dist_movGoldType').value;
  const qty=+document.getElementById('dist_movQty').value||1;
  const notes=document.getElementById('dist_movNotes').value;
  try{
    await apiPost(`/distributors/${distId}/movements`, {type,date,receipt,goldType,karat,weight,qty,fees,notes});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  dist_renderAll(); renderDashboard();
  document.getElementById('dist_movReceipt').value=''; document.getElementById('dist_movWeight').value=''; document.getElementById('dist_movFees').value=''; document.getElementById('dist_movEq21').textContent='0.000g'; document.getElementById('dist_movNotes').value='';
  alert('✅ تم حفظ الحركة وترحيل القيد تلقائياً');
}
function dist_updateSelects(){
  const opts = DB.distributors.map(d=>`<option value="${Number(d.id)}">${esc(d.name)}</option>`).join('');
  document.getElementById('dist_movDist').innerHTML='<option value="">اختر الموزع</option>'+opts;
  document.getElementById('dist_filterDist').innerHTML='<option value="">الكل</option>'+opts;
  document.getElementById('dist_stmtDist').innerHTML='<option value="">اختر</option>'+opts;
}
const distTypeLabel={incoming:'وارد',outgoing:'صادر',return_in:'مرتجع وارد',return_out:'مرتجع صادر'};
function dist_filterMovements(){
  const distFilter=document.getElementById('dist_filterDist').value, typeFilter=document.getElementById('dist_filterType').value;
  let movs=DB.distMovements.slice();
  
  if(distFilter) movs=movs.filter(m=>m.distributorId===+distFilter);
  if(typeFilter) movs=movs.filter(m=>m.type===typeFilter);
  document.getElementById('dist_movTable').innerHTML = movs.slice().reverse().map(m=>{const d=DB.distributors.find(x=>x.id===m.distributorId); return `<tr${rowCls(m)}><td>${esc(m.date)}</td><td>${esc(m.receipt)}</td><td>${esc(d?d.name:'-')}</td><td>${distTypeLabel[m.type]}</td><td>${m.weight}g</td><td>${m.eq21.toFixed(3)}g</td><td>${m.fees.toFixed(2)}</td><td>${voidCell(m)}</td></tr>`;}).join('');
}
function dist_generateStatement(){
  const distId=+document.getElementById('dist_stmtDist').value;
  if(!distId){ document.getElementById('dist_stmtSummary').innerHTML=''; document.getElementById('dist_stmtTable').innerHTML=''; return; }
  const movs=live(DB.distMovements).filter(m=>m.distributorId===distId).sort((a,b)=>a.date.localeCompare(b.date)), bal=distBalance(distId);
  const od=DB.distributors.find(d=>d.id===distId)||{};
  document.getElementById('dist_stmtSummary').innerHTML = `<div class="summary-card gold"><div class="label">رصيد الذهب (م21)</div><div class="value">${bal.gold.toFixed(3)}g</div></div><div class="summary-card"><div class="label">رصيد الأجور</div><div class="value">${bal.fees.toFixed(2)} ريال</div></div>`;
  document.getElementById('dist_stmtTable').innerHTML = (od.openingDate?`<tr><td>${esc(od.openingDate)}</td><td>-</td><td>رصيد افتتاحي</td><td>-</td><td>${(od.openingGold||0).toFixed(3)}g</td><td>${(od.openingFees||0).toFixed(2)}</td></tr>`:'') + movs.map(m=>`<tr><td>${esc(m.date)}</td><td>${esc(m.receipt)}</td><td>${distTypeLabel[m.type]}</td><td>${m.weight}g</td><td>${m.eq21.toFixed(3)}g</td><td>${m.fees.toFixed(2)}</td></tr>`).join('');
}
function dist_renderAll(){
  const dt=distTotals();
  document.getElementById('dist_count').textContent=DB.distributors.length;
  document.getElementById('dist_totalGold').textContent=dt.totalGold.toFixed(3)+'g';
  document.getElementById('dist_totalDebit').textContent=dt.totalDebit.toFixed(3)+'g';
  document.getElementById('dist_totalCredit').textContent=dt.totalCredit.toFixed(3)+'g';
  document.getElementById('dist_table').innerHTML = DB.distributors.map(d=>{
    const b=distBalance(d.id); const status=b.gold>0?'دائن (له)':b.gold<0?'مدين (عليه)':'متوازن';
    const cls=b.gold<0?'badge-danger':b.gold>0?'badge-success':'badge-warning';
    return `<tr><td><strong>${esc(d.name)}</strong></td><td>${esc(d.phone||'-')}</td><td>${b.gold.toFixed(3)}g</td><td>${b.fees.toFixed(2)}</td><td><span class="badge ${cls}">${status}</span></td></tr>`;
  }).join('');
  dist_updateSelects();
  if(!document.getElementById('dist_movDate').value) document.getElementById('dist_movDate').value=todayStr();
  dist_filterMovements();
}

/* ===================== EXPENSES ===================== */
async function exp_save(){
  const amount=+document.getElementById('exp_amount').value||0;
  if(amount<=0){ alert('أدخل مبلغاً أكبر من صفر'); return; }
  const date=document.getElementById('exp_date').value||todayStr();
  const type=document.getElementById('exp_type').value;
  const beneficiary=document.getElementById('exp_beneficiary').value;
  const notes=document.getElementById('exp_notes').value;
  try{
    await apiPost('/expenses', {date,type,amount,beneficiary,notes});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  exp_renderAll(); renderDashboard();
  document.getElementById('exp_amount').value=''; document.getElementById('exp_beneficiary').value=''; document.getElementById('exp_notes').value='';
  document.getElementById('exp_no').value=genNoPeek('EXP','expense');
  alert('✅ تم تسجيل المصروف وترحيل القيد تلقائياً');
}
function exp_renderAll(){
  if(!document.getElementById('exp_no').value) document.getElementById('exp_no').value=genNoPeek('EXP','expense');
  if(!document.getElementById('exp_date').value) document.getElementById('exp_date').value=todayStr();
  document.getElementById('exp_table').innerHTML = DB.expenses.slice().reverse().map(e=>`<tr${rowCls(e)}><td>${esc(e.expenseNo)}</td><td>${esc(e.date)}</td><td>${esc(e.type)}</td><td>${e.beneficiary||'-'}</td><td>${e.amount.toFixed(2)}</td><td>${voidCell(e)}</td></tr>`).join('');
  const totalExpenses=live(DB.expenses).filter(e=>!e.type.includes('مسحوبات')).reduce((s,e)=>s+e.amount,0);
  const totalWithdrawals=live(DB.expenses).filter(e=>e.type.includes('مسحوبات')).reduce((s,e)=>s+e.amount,0);
  document.getElementById('exp_totE').textContent=totalExpenses.toFixed(2)+' ريال';
  document.getElementById('exp_totW').textContent=totalWithdrawals.toFixed(2)+' ريال';
  document.getElementById('exp_net').textContent=(totalExpenses+totalWithdrawals).toFixed(2)+' ريال';
  document.getElementById('exp_cnt').textContent=live(DB.expenses).length;
  const typeSummary={};
  live(DB.expenses).forEach(e=>{ if(!typeSummary[e.type]) typeSummary[e.type]={count:0,total:0}; typeSummary[e.type].count++; typeSummary[e.type].total+=e.amount; });
  document.getElementById('exp_typeSummary').innerHTML = Object.keys(typeSummary).map(t=>`<tr><td>${esc(t)}</td><td>${typeSummary[t].count}</td><td>${typeSummary[t].total.toFixed(2)}</td></tr>`).join('');
}

/* ===================== CHART OF ACCOUNTS ===================== */
const accTypeBadge={'أصل':'type-asset','التزام':'type-liability','حقوق ملكية':'type-equity','إيراد':'type-revenue','مصروف':'type-expense','مخزون':'type-inventory'};
function acc_suggestNumber(){
  const type=document.getElementById('acc_type').value; if(!type) return;
  const prefixes={'أصل':'13','التزام':'22','حقوق ملكية':'31','إيراد':'41','مصروف':'55','مخزون':'12'};
  let i=1, n;
  do{ n=(prefixes[type]||'99')+String(i++).padStart(2,'0'); }while(DB.accounts.some(a=>a.number===n));
  document.getElementById('acc_number').value=n;
}
async function acc_addAccount(){
  const number=document.getElementById('acc_number').value, name=document.getElementById('acc_name').value, type=document.getElementById('acc_type').value;
  if(!name){ alert('أدخل اسم الحساب'); return; } if(!type){ alert('اختر التصنيف'); return; }
  const gold=+document.getElementById('acc_gold').value||0, cash=+document.getElementById('acc_cash').value||0;
  try{
    await apiPost('/accounts', {number,name,type,gold,cash});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  acc_renderAll();
  document.getElementById('acc_number').value=''; document.getElementById('acc_name').value=''; document.getElementById('acc_type').value=''; document.getElementById('acc_gold').value='0'; document.getElementById('acc_cash').value='0';
  alert('✅ تم الحفظ');
}
async function acc_deleteAccount(id){
  if(!confirm('حذف هذا الحساب؟')) return;
  try{ await apiPost('/accounts/delete',{id}); }catch(e){ alert('⚠️ '+e.message); return; }
  acc_renderAll();
}
function acc_renderTree(){
  const searchTerm=(document.getElementById('acc_search').value||'').toLowerCase(), typeFilter=document.getElementById('acc_typeFilter').value;
  let accounts=DB.accounts;
  if(searchTerm) accounts=accounts.filter(a=>a.name.toLowerCase().includes(searchTerm)||a.number.includes(searchTerm));
  if(typeFilter) accounts=accounts.filter(a=>a.type===typeFilter);
  const groups={}; accounts.forEach(a=>{ (groups[a.type]=groups[a.type]||[]).push(a); });
  let html='';
  Object.keys(groups).forEach(type=>{
    const ga=groups[type];
    html+=`<div class="group-header"><span class="type-badge ${accTypeBadge[type]}">${type}</span> (${ga.length} حساب)</div>`;
    html+=`<div class="table-container"><table><thead><tr><th>رقم</th><th>الاسم</th><th>⚖️ ذهب</th><th>💰 ريال</th><th>—</th></tr></thead><tbody>`;
    ga.forEach(a=>{ html+=`<tr><td>${esc(a.number)}</td><td><strong>${esc(a.name)}</strong></td><td>${a.gold?a.gold.toFixed(3)+' جم':'—'}</td><td>${a.cash?a.cash.toFixed(2)+' ر':'—'}</td><td>${a.system?'🔒':`<button class="btn btn-danger btn-sm" onclick="acc_deleteAccount(${Number(a.id)})">🗑️</button>`}</td></tr>`; });
    html+='</tbody></table></div>';
  });
  document.getElementById('acc_treeContent').innerHTML=html;
}
function acc_renderAll(){
  acc_renderTree();
  let totalGold=0, totalCash=0;
  DB.accounts.forEach(a=>{ if(['أصل','مخزون'].includes(a.type)){ totalGold+=a.gold; totalCash+=a.cash; } });
  document.getElementById('acc_totalGold').textContent=totalGold.toFixed(3)+' جم';
  document.getElementById('acc_totalCash').textContent=totalCash.toFixed(2)+' ريال';
  const types=['أصل','التزام','حقوق ملكية','إيراد','مصروف','مخزون'];
  document.getElementById('acc_typeSummary').innerHTML = types.map(t=>{ const accs=DB.accounts.filter(a=>a.type===t); const g=accs.reduce((s,a)=>s+(a.gold||0),0), c=accs.reduce((s,a)=>s+(a.cash||0),0); return `<tr><td>${esc(t)}</td><td>${accs.length}</td><td>${g.toFixed(3)}</td><td>${c.toFixed(2)}</td></tr>`; }).join('');
}

/* ===================== TRIAL BALANCE ===================== */
async function tb_addEntry(){
  const debitAccountId=+document.getElementById('tb_debitAcc').value, creditAccountId=+document.getElementById('tb_creditAcc').value;
  const gold=+document.getElementById('tb_gold').value||0, cash=+document.getElementById('tb_cash').value||0;
  if(!debitAccountId||!creditAccountId){ alert('اختر الحسابين'); return; }
  if(debitAccountId===creditAccountId){ alert('لا يمكن أن يكون الحساب المدين والدائن نفس الحساب'); return; }
  const date=document.getElementById('tb_date').value||todayStr();
  const description=document.getElementById('tb_desc').value;
  const debitNumber=(DB.accounts.find(a=>a.id===debitAccountId)||{}).number;
  const creditNumber=(DB.accounts.find(a=>a.id===creditAccountId)||{}).number;
  try{
    await apiPost('/journal', {date,description,debitNumber,creditNumber,gold,cash});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  tb_renderAll();
  document.getElementById('tb_desc').value=''; document.getElementById('tb_gold').value='0'; document.getElementById('tb_cash').value='0';
  alert('✅ تم حفظ القيد');
}
const manualCell=j=>{const t=DB.tx.find(x=>x.id===j.txId);return(t&&t.kind==='manual'&&!j.reversal)?voidCell(t):'';};
function tb_renderAll(){
  document.getElementById('tb_debitAcc').innerHTML = DB.accounts.map(a=>`<option value="${Number(a.id)}">${esc(a.number)} - ${esc(a.name)}</option>`).join('');
  document.getElementById('tb_creditAcc').innerHTML = DB.accounts.map(a=>`<option value="${Number(a.id)}">${esc(a.number)} - ${esc(a.name)}</option>`).join('');
  if(!document.getElementById('tb_date').value) document.getElementById('tb_date').value=todayStr();
  let totalDebitGold=0,totalDebitCash=0,totalCreditGold=0,totalCreditCash=0, rows='';
  DB.accounts.forEach(acc=>{
    let dG=0,dC=0,cG=0,cC=0;
    DB.journal.forEach(m=>{ if(m.debitAccountId===acc.id){dG+=m.debitGold||0;dC+=m.debitCash||0;} if(m.creditAccountId===acc.id){cG+=m.creditGold||0;cC+=m.creditCash||0;} });
    totalDebitGold+=dG; totalDebitCash+=dC; totalCreditGold+=cG; totalCreditCash+=cC;
    rows+=`<tr><td><strong>${esc(acc.name)}</strong></td><td>${dG.toFixed(3)} جم</td><td>${dC.toFixed(2)}</td><td>${cG.toFixed(3)} جم</td><td>${cC.toFixed(2)}</td></tr>`;
  });
  document.getElementById('tb_table').innerHTML=rows;
  document.getElementById('tb_footer').innerHTML=`<tr class="total-row"><td><strong>الإجمالي</strong></td><td><strong>${totalDebitGold.toFixed(3)} جم</strong></td><td><strong>${totalDebitCash.toFixed(2)}</strong></td><td><strong>${totalCreditGold.toFixed(3)} جم</strong></td><td><strong>${totalCreditCash.toFixed(2)}</strong></td></tr>`;
  document.getElementById('tb_debitGold').textContent=totalDebitGold.toFixed(3)+' جم';
  document.getElementById('tb_creditGold').textContent=totalCreditGold.toFixed(3)+' جم';
  document.getElementById('tb_debitCash').textContent=totalDebitCash.toFixed(2);
  document.getElementById('tb_creditCash').textContent=totalCreditCash.toFixed(2);
  const goldDiff=Math.abs(totalDebitGold-totalCreditGold), cashDiff=Math.abs(totalDebitCash-totalCreditCash);
  const statusBox=document.getElementById('tb_status');
  if(goldDiff<0.001 && cashDiff<0.01){ statusBox.innerHTML='<div class="alert-box alert-success">🟢 متوازن - جميع المحاور متطابقة</div>'; }
  else { statusBox.innerHTML='<div class="alert-box alert-danger">🔴 يوجد فرق</div>'; }
  document.getElementById('tb_movTable').innerHTML = DB.journal.slice().reverse().map(m=>`<tr><td>${esc(m.date)}</td><td>${esc(m.description||'-')}</td><td>${m.debitGold?m.debitGold.toFixed(3):'—'}</td><td>${m.debitCash?m.debitCash.toFixed(2):'—'}</td><td>${m.creditGold?m.creditGold.toFixed(3):'—'}</td><td>${m.creditCash?m.creditCash.toFixed(2):'—'}</td><td>${manualCell(m)}</td></tr>`).join('');
}

/* ===================== WAREHOUSE (المخزن) ===================== */
function wh_renderAll(){
  document.getElementById('wh_newTotal').textContent = invBalance('جديد').toFixed(3)+'g';
  document.getElementById('wh_brokenTotal').textContent = invBalance('كسر').toFixed(3)+'g';
  const groups={};
  DB.inventory.forEach(i=>{
    const key=i.type+'|'+i.karat;
    if(!groups[key]) groups[key]={type:i.type,karat:i.karat,weight:0,eq21:0,count:0};
    groups[key].weight+=i.weight||0; groups[key].eq21+=i.eq21||0; groups[key].count++;
  });
  document.getElementById('wh_byKarat').innerHTML = Object.values(groups).sort((a,b)=>a.type.localeCompare(b.type)).map(g=>
    `<tr><td>${esc(g.type)}</td><td>${esc(g.karat)}</td><td>${g.weight.toFixed(3)}g</td><td>${g.eq21.toFixed(3)}g</td><td>${g.count}</td></tr>`
  ).join('');
  wh_renderItems();
}
function wh_renderItems(){
  const typeFilter=document.getElementById('wh_filterType').value, from=document.getElementById('wh_filterFrom').value;
  let items=DB.inventory.slice().reverse();
  if(typeFilter) items=items.filter(i=>i.type===typeFilter);
  if(from) items=items.filter(i=>i.date>=from);
  document.getElementById('wh_itemsTable').innerHTML = items.map(i=>{
    const dir = (i.weight||0)>=0 ? '<span class="badge badge-success">وارد</span>' : '<span class="badge badge-danger">صادر</span>';
    return `<tr><td>${esc(i.date||'-')}</td><td>${dir} ${esc(i.type)}</td><td>${esc(i.category||'-')}</td><td>${esc(i.karat)}</td><td>${(i.weight||0).toFixed(3)}g</td><td>${(i.eq21||0).toFixed(3)}g</td></tr>`;
  }).join('');
}

/* ===================== GENERAL LEDGER (الأستاذ العام) ===================== */
function ldg_render(){
  const sel=document.getElementById('ldg_account');
  const keep=sel.value; sel.innerHTML = DB.accounts.map(a=>`<option value="${Number(a.id)}">${esc(a.number)} - ${esc(a.name)}</option>`).join(''); if(keep) sel.value=keep;
  const accId=+sel.value || (DB.accounts[0] && DB.accounts[0].id);
  if(!accId){ document.getElementById('ldg_table').innerHTML=''; return; }
  const lines = DB.journal.filter(m=>m.debitAccountId===accId||m.creditAccountId===accId)
    .slice().sort((a,b)=>new Date(a.date)-new Date(b.date));
  let runningCash=0, runningGold=0, rows='';
  lines.forEach(m=>{
    const isDebit = m.debitAccountId===accId;
    const dG = isDebit ? (m.debitGold||0) : 0, dC = isDebit ? (m.debitCash||0) : 0;
    const cG = !isDebit ? (m.creditGold||0) : 0, cC = !isDebit ? (m.creditCash||0) : 0;
    runningCash += dC - cC; runningGold += dG - cG;
    rows += `<tr><td>${esc(m.date)}</td><td>${esc(m.description||'-')}</td><td>${dG?dG.toFixed(3):'—'}</td><td>${dC?dC.toFixed(2):'—'}</td><td>${cG?cG.toFixed(3):'—'}</td><td>${cC?cC.toFixed(2):'—'}</td><td>${runningCash.toFixed(2)}</td></tr>`;
  });
  document.getElementById('ldg_table').innerHTML = rows || '<tr><td colspan="7" style="text-align:center;color:#999;">لا توجد حركات على هذا الحساب</td></tr>';
  document.getElementById('ldg_balGold').textContent = runningGold.toFixed(3)+' جم';
  document.getElementById('ldg_balCash').textContent = runningCash.toFixed(2);
}

/* ===================== CLOSING (الإقفال) ===================== */
function cls_computePeriod(){
  const to=document.getElementById('cls_to').value, last=latestClosed(DB), from=last?nextDay(last):'';
  document.getElementById('cls_from').value=from;
  return Object.assign({from,to,newGold:invBalance('جديد',to),brokenGold:invBalance('كسر',to)},periodTotals(DB,from,to));
}
function cls_preview(){
  const r=cls_computePeriod();
  document.getElementById('cls_previewBox').innerHTML = `
  <div class="summary-grid">
    <div class="summary-card success"><div class="label">المبيعات</div><div class="value">${r.sales.toFixed(2)}</div></div>
    <div class="summary-card info"><div class="label">المشتريات</div><div class="value">${r.purchases.toFixed(2)}</div></div>
    <div class="summary-card danger"><div class="label">المصروفات</div><div class="value">${r.expenses.toFixed(2)}</div></div>
    <div class="summary-card gold"><div class="label">فائض الفترة</div><div class="value">${r.net.toFixed(2)}</div></div><div class="summary-card"><div class="label">أجور الموزعين</div><div class="value">${r.fees.toFixed(2)}</div></div><div class="summary-card gold"><div class="label">ذهب (م21) نهاية الفترة</div><div class="value">${(r.newGold+r.brokenGold).toFixed(3)}g</div></div>
  </div>`;
}
async function cls_execute(){
  const r=cls_computePeriod();
  if(!confirm('إقفال كل العمليات حتى '+r.to+'؟ لن يمكن بعده إضافة أو إلغاء أي عملية بهذا التاريخ أو قبله، ولا يمكن التراجع.')) return;
  try{
    await apiPost('/closings/execute',{from:r.from,to:r.to});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  cls_renderAll(); alert('✅ تم اعتماد إقفال الفترة');
}
function cls_renderAll(){
  if(!document.getElementById('cls_to').value) document.getElementById('cls_to').value=daysAgo(1);
  cls_computePeriod();
  document.getElementById('cls_table').innerHTML = DB.closings.slice().reverse().map(c=>
    `<tr><td>${esc(c.from||'-')}</td><td>${esc(c.to||'-')}</td><td>${c.net.toFixed(2)}</td><td>${c.newGold.toFixed(3)}g</td><td>${c.brokenGold.toFixed(3)}g</td><td>${new Date(c.closedAt).toLocaleString('ar-YE')}</td></tr>`
  ).join('');
}

/* ===================== INVENTORY COUNT ===================== */
function cnt_calcGoldDiff(){
  const system=+document.getElementById('cnt_netGold').value||0, actual=+document.getElementById('cnt_actualGold').value||0, diff=actual-system;
  const box=document.getElementById('cnt_goldDiffResult');
  if(diff===0){ box.className='alert-box alert-success'; box.textContent='✅ مطابق - لا يوجد فرق'; }
  else if(diff>0){ box.className='alert-box alert-warning'; box.textContent=`⚠️ زيادة: ${diff.toFixed(3)}g`; }
  else { box.className='alert-box alert-danger'; box.textContent=`❌ عجز: ${Math.abs(diff).toFixed(3)}g`; }
}
function cnt_calcCashDiff(){
  const aYER=+document.getElementById('cnt_actualYER').value||0, aUSD=+document.getElementById('cnt_actualUSD').value||0, aSAR=+document.getElementById('cnt_actualSAR').value||0;
  const diff=(aYER-DB.cashbox.YER)+(aUSD-DB.cashbox.USD)*DB.settings.rates.usd+(aSAR-DB.cashbox.SAR)*DB.settings.rates.sar;
  document.getElementById('cnt_cashDiff').value=diff.toFixed(2);
  const box=document.getElementById('cnt_cashDiffResult');
  if(diff===0){ box.className='alert-box alert-success'; box.textContent='✅ مطابق - لا يوجد فرق نقدي'; }
  else if(diff>0){ box.className='alert-box alert-warning'; box.textContent=`⚠️ زيادة نقدية: ${diff.toFixed(2)} ريال`; }
  else { box.className='alert-box alert-danger'; box.textContent=`❌ عجز نقدي: ${Math.abs(diff).toFixed(2)} ريال`; }
}
async function cnt_save(){
  const system=+document.getElementById('cnt_netGold').value||0, actual=document.getElementById('cnt_actualGold').value;
  if(actual===''){ alert('أدخل الوزن الفعلي'); return; }
  try{
    await apiPost('/counts',{type:document.getElementById('cnt_type').value,date:document.getElementById('cnt_date').value||todayStr(),system,actual});
    await loadBootstrap();
  }catch(e){ alert('⚠️ '+e.message); return; }
  cnt_renderAll(); alert('✅ تم حفظ الجرد');
}
function cnt_renderAll(){
  const newGold=invBalance('جديد'), brokenGold=invBalance('كسر'), totalGold=newGold+brokenGold;
  document.getElementById('cnt_sysNewGold').textContent=newGold.toFixed(3)+'g';
  document.getElementById('cnt_sysBrokenGold').textContent=brokenGold.toFixed(3)+'g';
  document.getElementById('cnt_sysTotalGold').textContent=totalGold.toFixed(3)+'g';
  document.getElementById('cnt_distNet').textContent=distTotals().totalGold.toFixed(3)+'g';
  document.getElementById('cnt_netGold').value=totalGold.toFixed(3);
  if(!document.getElementById('cnt_date').value) document.getElementById('cnt_date').value=todayStr();
  document.getElementById('cnt_table').innerHTML = DB.counts.slice().reverse().map(c=>{ const cls=c.status==='مطابق'?'badge-success':c.status==='زيادة'?'badge-warning':'badge-danger'; return `<tr><td>${esc(c.date)}</td><td>${({daily:'يومي',weekly:'أسبوعي',monthly:'شهري',periodic:'دوري',yearly:'سنوي'})[c.type]||esc(c.type)}</td><td>${c.system.toFixed(3)}g</td><td>${c.actual.toFixed(3)}g</td><td>${c.diff.toFixed(3)}g</td><td><span class="badge ${cls}">${esc(c.status)}</span></td></tr>`;}).join('');
}

/* ===================== PERIOD MOVEMENTS ===================== */
let per_current='daily';
function per_show(period,el){
  per_current=period;
  el.parentElement.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
  el.classList.add('active');
  const titles={daily:'📊 الحركة اليومية',weekly:'📊 الحركة الأسبوعية',monthly:'📊 الحركة الشهرية',quarterly:'📊 الحركة الدورية (كل 4 أشهر)',yearly:'📊 الحركة السنوية'};
  const days={daily:0,weekly:6,monthly:29,quarterly:119,yearly:364};
  document.getElementById('per_title').textContent=titles[period];
  document.getElementById('per_from').value=daysAgo(days[period]);
  document.getElementById('per_to').value=todayStr();
  per_render();
}
function per_collectAll(){
  const all=[];
  live(DB.sales).forEach(s=>all.push({date:s.date,type:'sale',label:'مبيعات',desc:`فاتورة ${esc(s.invoiceNo)} - ${esc(s.customer)}`,gold:0,cash:s.total||0}));
  live(DB.purchases).forEach(p=>all.push({date:p.date,type:'purchase',label:'مشتريات',desc:`فاتورة ${esc(p.invoiceNo)} - ${esc(p.seller)}`,gold:0,cash:p.total||0}));
  live(DB.expenses).forEach(e=>all.push({date:e.date,type:'expense',label:'مصروفات',desc:`${esc(e.type)} - ${e.beneficiary||''}`,gold:0,cash:e.amount||0}));
  live(DB.distMovements).forEach(m=>all.push({date:m.date,type:'distributor',label:'موزعون',desc:`${esc(m.receipt)} - ${distTypeLabel[m.type]}`,gold:m.eq21*distSign(m.type),cash:m.fees*distSign(m.type)}));
  return all;
}
function per_render(){
  const from=document.getElementById('per_from').value, to=document.getElementById('per_to').value, typeFilter=document.getElementById('per_typeFilter').value;
  let movs=per_collectAll();
  if(from) movs=movs.filter(m=>m.date>=from);
  if(to) movs=movs.filter(m=>m.date<=to);
  if(typeFilter) movs=movs.filter(m=>m.type===typeFilter);
  movs.sort((a,b)=>new Date(b.date)-new Date(a.date));
  const totalSales=movs.filter(m=>m.type==='sale').reduce((s,m)=>s+m.cash,0);
  const totalPurchases=movs.filter(m=>m.type==='purchase').reduce((s,m)=>s+m.cash,0);
  const totalExpenses=movs.filter(m=>m.type==='expense').reduce((s,m)=>s+m.cash,0);
  const goldIn=movs.filter(m=>m.type==='distributor'&&m.gold>0).reduce((s,m)=>s+m.gold,0);
  const goldOut=movs.filter(m=>m.type==='distributor'&&m.gold<0).reduce((s,m)=>s+Math.abs(m.gold),0);
  document.getElementById('per_sales').textContent=totalSales.toFixed(2)+' ر';
  document.getElementById('per_purchases').textContent=totalPurchases.toFixed(2)+' ر';
  document.getElementById('per_expenses').textContent=totalExpenses.toFixed(2)+' ر';
  document.getElementById('per_goldIn').textContent=goldIn.toFixed(3)+'g';
  document.getElementById('per_goldOut').textContent=goldOut.toFixed(3)+'g';
  document.getElementById('per_net').textContent=periodTotals(DB,from,to).net.toFixed(2)+' ر';
  const badge={sale:'badge-success',purchase:'badge-info',expense:'badge-danger',distributor:'badge-gold'};
  document.getElementById('per_table').innerHTML = movs.map(m=>`<tr><td>${esc(m.date)}</td><td><span class="badge ${badge[m.type]}">${m.label}</span></td><td>${esc(m.desc)}</td><td>${m.gold?m.gold.toFixed(3)+'g':'—'}</td><td>${m.cash?m.cash.toFixed(2):'—'}</td></tr>`).join('');
}

/* ===================== REPORTS ===================== */
let rep_type='daily';
function rep_setType(type,el){
  rep_type=type;
  el.parentElement.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
  el.classList.add('active');
  if(type==='custom') return;
  const days={daily:0,weekly:6,monthly:29,yearly:364};
  document.getElementById('rep_from').value=daysAgo(days[type]);
  document.getElementById('rep_to').value=todayStr();
}
function rep_generate(){
  const from=document.getElementById('rep_from').value, to=document.getElementById('rep_to').value;
  const inRange=d=> (!from||d>=from) && (!to||d<=to);
  const sales=live(DB.sales).filter(s=>inRange(s.date)), purchases=live(DB.purchases).filter(p=>inRange(p.date)), expenses=live(DB.expenses).filter(e=>inRange(e.date)&&!e.type.includes('مسحوبات'));
  const pt=periodTotals(DB,from,to), totalSales=pt.sales, totalPurchases=pt.purchases, totalExpenses=pt.expenses, net=pt.net;
  const newGold=invBalance('جديد',to), brokenGold=invBalance('كسر',to), dt=distTotals(to);
  const typeNames={daily:'يومي',weekly:'أسبوعي',monthly:'شهري',yearly:'سنوي',custom:'مخصص'};
  document.getElementById('rep_result').innerHTML = `
  <div class="card"><h2>📊 تقرير ${typeNames[rep_type]}</h2>
  <p style="font-size:.7em;color:#666;">الفترة: ${from||'بداية'} إلى ${to||'اليوم'}</p>
  <div class="summary-grid">
    <div class="summary-card success"><div class="label">المبيعات (${sales.length})</div><div class="value">${totalSales.toFixed(2)} ر</div></div>
    <div class="summary-card info"><div class="label">المشتريات (${purchases.length})</div><div class="value">${totalPurchases.toFixed(2)} ر</div></div>
    <div class="summary-card danger"><div class="label">المصروفات (${expenses.length})</div><div class="value">${totalExpenses.toFixed(2)} ر</div></div>
    <div class="summary-card gold"><div class="label">مبيعات − مشتريات − مصروفات − أجور (ليس ربحاً)</div><div class="value">${net.toFixed(2)} ر</div></div>
  </div>
  <p style="font-size:.7em">أجور الموزعين: ${pt.fees.toFixed(2)} ر — المسحوبات (خارج المصروفات): ${pt.withdrawals.toFixed(2)} ر</p>
  <h3>⚖️ الذهب (رصيد نهاية الفترة)</h3>
  <div class="summary-grid">
    <div class="summary-card gold"><div class="label">ذهب جديد (م21)</div><div class="value">${newGold.toFixed(3)}g</div></div>
    <div class="summary-card gold"><div class="label">ذهب كسر (م21)</div><div class="value">${brokenGold.toFixed(3)}g</div></div>
  </div>
  <h3>🤝 الموزعون</h3>
  <div class="summary-grid">
    <div class="summary-card"><div class="label">ذمم على العملاء (ريال)</div><div class="value">${par_total('عميل',to).toFixed(2)}</div></div><div class="summary-card"><div class="label">ذمم للموردين (ريال)</div><div class="value">${par_total('مورد',to).toFixed(2)}</div></div>
    <div class="summary-card"><div class="label">عدد الموزعين</div><div class="value">${DB.distributors.length}</div></div>
    <div class="summary-card warning"><div class="label">على الموزعين</div><div class="value">${dt.totalDebit.toFixed(3)}g</div></div><div class="summary-card"><div class="label">للموزعين</div><div class="value">${dt.totalCredit.toFixed(3)}g</div></div>
  </div></div>`;
  apiPost('/log/export',{module:'التقارير',details:`إنشاء تقرير ${typeNames[rep_type]}`}).catch(()=>{});
}

/* ===================== AUDIT ===================== */
const auditBadge={create:'badge-success',update:'badge-info',delete:'badge-danger',login:'badge-info',export:'badge-warning',error:'badge-danger'};
const auditLabel={create:'إنشاء',update:'تعديل',delete:'حذف',login:'تسجيل دخول',export:'تصدير',error:'خطأ'};
function aud_filter(){
  const from=document.getElementById('aud_from').value, to=document.getElementById('aud_to').value, action=document.getElementById('aud_actionFilter').value;
  let a=DB.audit.slice();
  if(from) a=a.filter(x=>x.date>=from);
  if(to) a=a.filter(x=>x.date<=to);
  if(action) a=a.filter(x=>x.action===action);
  document.getElementById('aud_table').innerHTML = a.slice().reverse().map(x=>`<tr><td>${new Date(x.timestamp).toLocaleString('ar-YE')}</td><td><span class="badge ${auditBadge[x.action]||'badge-info'}">${auditLabel[x.action]||esc(x.action)}</span></td><td>${esc(x.module)}</td><td>${esc(x.details)}</td></tr>`).join('');
}
function aud_verify(){
  const r=verifyAuditChain();
  const box=document.getElementById('aud_verifyResult');
  if(r.ok){ box.className='alert-box alert-success'; box.textContent='✅ السلسلة متسقة ('+DB.audit.length+' سجل). آخر بصمة: '+(DB.audit.length?DB.audit[DB.audit.length-1].hash.slice(0,16):'-'); }
  else { box.className='alert-box alert-danger'; box.textContent='❌ تم اكتشاف كسر في سلسلة التدقيق عند السجل رقم '+(r.brokenAt+1)+' — البيانات قد تكون عُدّلت خارج النظام'; }
}
function aud_renderAll(){
  if(!document.getElementById('aud_from').value){ document.getElementById('aud_from').value=todayStr(); document.getElementById('aud_to').value=todayStr(); }
  aud_filter();
  const today=todayStr(), weekAgo=daysAgo(6), monthAgo=daysAgo(29);
  document.getElementById('aud_total').textContent=DB.audit.length;
  document.getElementById('aud_today').textContent=DB.audit.filter(a=>a.date===today).length;
  document.getElementById('aud_week').textContent=DB.audit.filter(a=>a.date>=weekAgo).length;
  document.getElementById('aud_month').textContent=DB.audit.filter(a=>a.date>=monthAgo).length;
}

/* ===================== SETTINGS ===================== */
async function set_saveCompany(){
  const c={name:document.getElementById('set_compName').value,activity:document.getElementById('set_compActivity').value,phone:document.getElementById('set_compPhone').value,email:document.getElementById('set_compEmail').value,address:document.getElementById('set_compAddress').value};
  try{ await apiPost('/settings/company',c); }catch(e){ alert('⚠️ '+e.message); return; }
  alert('✅ تم الحفظ');
}
async function set_saveRates(){
  const usd=+document.getElementById('set_usdRate').value||1400, sar=+document.getElementById('set_sarRate').value||400;
  try{ await apiPost('/settings/rates',{usd,sar}); }catch(e){ alert('⚠️ '+e.message); return; }
  alert('✅ تم الحفظ');
}
async function set_saveGoldPrice(){
  const buy21=+document.getElementById('set_buy21').value||0, sell21=+document.getElementById('set_sell21').value||0;
  try{ await apiPost('/settings/gold-price',{buy21,sell21}); }catch(e){ alert('⚠️ '+e.message); return; }
  set_renderDerived(); alert('✅ تم الحفظ');
}
function set_renderDerived(){
  const buy21=DB.settings.goldPrice.buy21, sell21=DB.settings.goldPrice.sell21;
  document.getElementById('set_derivedPrices').innerHTML = [24,22,21,18].map(k=>`<tr><td>${k}</td><td>${k}/21</td><td>${(buy21*k/21).toFixed(2)}</td><td>${(sell21*k/21).toFixed(2)}</td></tr>`).join('');
}
async function set_addParty(){
  const name=document.getElementById('set_partyName').value; if(!name) return;
  try{ await apiPost('/settings/parties',{type:document.getElementById('set_partyType').value,name,phone:document.getElementById('set_partyPhone').value}); await loadBootstrap(); }catch(e){ alert('⚠️ '+e.message); return; }
  set_renderAll();
  document.getElementById('set_partyName').value=''; document.getElementById('set_partyPhone').value='';
}
function printPage(){ if(window.AndroidApp) AndroidApp.print(); else window.print(); }
/* يستدعيها التطبيق بعد كتابة ملف النسخة فعلياً */
async function backupSaved(ok){
  if(!ok){ alert('⚠️ لم تُحفظ النسخة الاحتياطية'); return; }
  try{ await apiPost('/log/export',{module:'الإعدادات',details:'تصدير نسخة احتياطية كاملة',backup:true}); }catch(e){ alert('⚠️ '+e.message); return; }
  renderDashboard(); alert('✅ حُفظت النسخة الاحتياطية');
}
async function set_exportData(){
  if(window.AndroidApp){ AndroidApp.saveBackup('Abbasi_Backup_'+todayStr()+'.json', JSON.stringify(DB)); return; }
  try{ await apiPost('/log/export',{module:'الإعدادات',details:'تصدير نسخة احتياطية كاملة',backup:true}); }catch(e){ alert('⚠️ '+e.message); return; }
  const url=URL.createObjectURL(new Blob([JSON.stringify(DB)],{type:'application/json'}));
  const a=document.createElement('a'); a.href=url; a.download='Abbasi_Backup_'+todayStr()+'.json'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),5000); renderDashboard();
}
function set_importData(event){
  const file=event.target.files[0]; event.target.value=''; if(!file) return;
  const fr=new FileReader();
  fr.onload=async()=>{
    try{
      const o=JSON.parse(fr.result); checkBackup(o);
      if(!confirm('سيتم استبدال كل البيانات الحالية بمحتوى النسخة. متابعة؟')) return;
      addAudit(o,'update','النسخ الاحتياطي','استعادة نسخة: '+file.name);
      await persist(o); alert('✅ تمت الاستعادة'); location.reload();
    }catch(e){ alert('⚠️ '+e.message); }
  };
  fr.readAsText(file);
}
async function set_clearData(){
  if(prompt('سيُمسح كل شيء نهائياً. خذ نسخة احتياطية أولاً. للتأكيد اكتب: مسح')!=='مسح') return;
  try{ await persist(newDB()); location.reload(); }catch(e){ alert('⚠️ '+e.message); }
}
function set_renderAll(){
  document.getElementById('set_compName').value=DB.settings.company.name||'';
  document.getElementById('set_compActivity').value=DB.settings.company.activity||'';
  document.getElementById('set_compPhone').value=DB.settings.company.phone||'';
  document.getElementById('set_compEmail').value=DB.settings.company.email||'';
  document.getElementById('set_compAddress').value=DB.settings.company.address||'';
  document.getElementById('set_usdRate').value=DB.settings.rates.usd;
  document.getElementById('set_sarRate').value=DB.settings.rates.sar;
  document.getElementById('set_buy21').value=DB.settings.goldPrice.buy21;
  document.getElementById('set_sell21').value=DB.settings.goldPrice.sell21;
  set_renderDerived();
  document.getElementById('set_partiesTable').innerHTML = DB.settings.parties.map(p=>`<tr><td>${esc(p.type)}</td><td>${esc(p.name)}</td><td>${esc(p.phone||'-')}</td></tr>`).join('');
}

/* ===================== العملاء والموردون ===================== */
const $id=id=>document.getElementById(id);
function par_total(type,asOf){ return r2(DB.partners.filter(p=>p.type===type).reduce((s,p)=>s+partnerBalance(DB,p,asOf),0)); }
function par_names(type,listId){ $id(listId).innerHTML=DB.partners.filter(p=>p.type===type).map(p=>`<option value="${esc(p.name)}">`).join(''); }
function par_renderAll(){
  $id('par_totC').textContent=par_total('عميل').toFixed(2)+' ريال';
  $id('par_totS').textContent=par_total('مورد').toFixed(2)+' ريال';
  $id('par_table').innerHTML=DB.partners.map(p=>`<tr><td>${p.type}</td><td>${esc(p.name)}</td><td>${esc(p.phone||'-')}</td><td>${partnerBalance(DB,p).toFixed(2)}</td><td>${(!DB.openingConfirmed&&p.openTx)?voidCell({txId:p.openTx}):''}</td></tr>`).join('');
  const opts='<option value="">اختر</option>'+DB.partners.map(p=>`<option value="${Number(p.id)}">${p.type} — ${esc(p.name)}</option>`).join('');
  ['par_vPartner','par_stPartner'].forEach(id=>{ const keep=$id(id).value; $id(id).innerHTML=opts; $id(id).value=keep; });
  if(!$id('par_vDate').value) $id('par_vDate').value=todayStr();
  $id('par_vTable').innerHTML=DB.settlements.slice().reverse().map(v=>{const p=DB.partners.find(x=>x.id===v.partnerId); return `<tr${rowCls(v)}><td>${esc(v.voucherNo)}</td><td>${esc(v.date)}</td><td>${esc(p?p.name:'-')}</td><td>${v.amount.toFixed(2)}</td><td>${voidCell(v)}</td></tr>`;}).join('');
  par_statement();
}
function par_statement(){
  const p=DB.partners.find(x=>x.id===+$id('par_stPartner').value);
  if(!p){ $id('par_stTitle').textContent=''; $id('par_stTable').innerHTML=''; return; }
  let bal=0;
  $id('par_stTable').innerHTML=partnerLines(DB,p).map(l=>{ bal=r2(bal+l.up-l.down); return `<tr><td>${esc(l.date)}</td><td>${esc(l.ref)}</td><td>${l.up?l.up.toFixed(2):'—'}</td><td>${l.down?l.down.toFixed(2):'—'}</td><td>${bal.toFixed(2)}</td></tr>`; }).join('');
  $id('par_stTitle').textContent=`${p.type}: ${p.name} — ${p.type==='عميل'?'المستحق عليه':'المستحق له'}: ${bal.toFixed(2)} ريال`;
}
async function par_post(path,body,clear){
  try{ await apiPost(path,body); }catch(e){ alert('⚠️ '+e.message); return; }
  clear.forEach(id=>$id(id).value=''); par_renderAll(); renderDashboard(); alert('✅ تم الحفظ');
}
function par_saveVoucher(){ return par_post('/settlements',{partnerId:+$id('par_vPartner').value,date:$id('par_vDate').value,amount:$id('par_vAmount').value,notes:$id('par_vNotes').value},['par_vAmount','par_vNotes']); }
function par_add(){
  const body={type:$id('par_type').value,name:$id('par_name').value,phone:$id('par_phone').value,amount:$id('par_opening').value};
  return par_post(body.amount?'/opening/partner':'/partners',body,['par_name','par_phone','par_opening']);
}

/* ===================== INIT ===================== */
async function init(){
  updateDate();
  try{ await loadDB(); }catch(e){ document.body.textContent='تعذر فتح قاعدة البيانات على هذا المتصفح. لا تستخدم وضع التصفح الخفي.'; return; }
  renderDashboard();
  if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
}
init();
