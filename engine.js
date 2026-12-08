/* ===================== المحرك المحلي: التخزين والقيود (بدون خادم) ===================== */
const KARATS=['24','22','21','18'], CURS=['YER','USD','SAR'], GTYPES=['جديد','كسر'], BOXES=['main','sales','expenses'];
const BOX_ACC={main:'1101',sales:'1102',expenses:'1103'};
const CONTROL=['1101','1102','1103','1201','1202','1302','2101','2102'];
const PTYPES=['عميل','مورد'], PACC={'عميل':'1302','مورد':'2102'};
const EXP_ACC={'مصاريف يومية':'5301','مصاريف تشغيلية':'5302','إيجار':'5303','كهرباء':'5304','علب وتغليف':'5305','زكاة':'5306','ضرائب':'5307','مسحوبات المالك':'3102','مسحوبات العمال':'1301'};
const SYS_ACCOUNTS=[['1101','الخزنة الرئيسية','أصل'],['1102','صندوق المبيعات','أصل'],['1103','صندوق المصروفات','أصل'],
 ['1201','مخزون ذهب جديد','مخزون'],['1202','مخزون ذهب كسر','مخزون'],['1301','سلف العمال','أصل'],['2101','حسابات الموزعين','التزام'],['1302','ذمم العملاء','أصل'],['2102','ذمم الموردين','التزام'],
 ['3101','رأس المال','حقوق ملكية'],['3102','مسحوبات المالك','حقوق ملكية'],['3103','إيداعات وسحوبات نقدية','حقوق ملكية'],['3201','مقابل حركة الذهب (بيع/شراء)','حقوق ملكية'],
 ['4101','المبيعات','إيراد'],['5101','المشتريات','مصروف'],['5201','أجور مصنعية الموزعين','مصروف'],['5301','مصاريف يومية','مصروف'],['5302','مصاريف تشغيلية','مصروف'],
 ['5303','إيجار','مصروف'],['5304','كهرباء','مصروف'],['5305','علب وتغليف','مصروف'],['5306','زكاة','مصروف'],['5307','ضرائب','مصروف'],['5401','فاقد التصفية','مصروف']];

function newDB(){
  return {schema:2,rev:0,partners:[],settlements:[],
    settings:{company:{name:'مكتب العباسي',activity:'ذهب ومجوهرات',phone:'',email:'',address:''},rates:{usd:1400,sar:400},goldPrice:{buy21:0,sell21:0},parties:[]},
    inventory:[],boxes:{main:{YER:0,USD:0,SAR:0},sales:{YER:0,USD:0,SAR:0},expenses:{YER:0,USD:0,SAR:0}},
    cashMovements:[],distributors:[],distMovements:[],sales:[],purchases:[],expenses:[],
    accounts:SYS_ACCOUNTS.map((a,i)=>({id:i+1,number:a[0],name:a[1],type:a[2],system:true,gold:0,cash:0})),
    journal:[],tx:[],counts:[],addedGoldOps:[],openingNetGold:0,openingConfirmed:false,openingCashTx:null,openingCash:null,
    audit:[],closings:[],counters:{sale:0,purchase:0,expense:0,receipt:0,payment:0},seq:1000,lastBackup:null};
}
let DB=newDB();

/* ---------- ترقية البيانات من إصدار أقدم ---------- */
function migrate(D){
  if(D.schema===2)return D;
  if(D.schema!==1)fail('إصدار بيانات غير مدعوم');
  D.partners=[];D.settlements=[];D.counters.receipt=0;D.counters.payment=0;
  [['1302','ذمم العملاء','أصل'],['2102','ذمم الموردين','التزام']].forEach(([number,name,type])=>{
    const clash=D.accounts.find(a=>a.number===number);
    if(clash)clash.number=number+'9'+clash.id; /* حساب أضافه المستخدم بنفس الرقم */
    D.accounts.push({id:++D.seq,number,name,type,system:true,gold:0,cash:0});
  });
  D.sales.concat(D.purchases).forEach(x=>{x.paid=x.total;});
  D.schema=2;return D;
}

/* ---------- الذمم: موجب = مبلغ مستحق على العميل أو للمورد ---------- */
function partnerLines(D,p){
  const lines=[];
  if(p.openTx)lines.push({date:p.openDate,ref:'رصيد افتتاحي',up:p.openingBal,down:0});
  const docs=p.type==='عميل'?D.sales:D.purchases;
  live(docs).filter(x=>x.partnerId===p.id).forEach(x=>lines.push({date:x.date,ref:x.invoiceNo,up:r2(x.total-x.paid),down:0}));
  live(D.settlements).filter(x=>x.partnerId===p.id).forEach(x=>lines.push({date:x.date,ref:x.voucherNo,up:0,down:x.amount}));
  return lines.sort((a,b)=>a.date.localeCompare(b.date));
}
function partnerBalance(D,p,asOf){return r2(partnerLines(D,p).filter(l=>!asOf||l.date<=asOf).reduce((s,l)=>s+l.up-l.down,0));}
function getPartner(D,type,name,phone){
  name=text(name,'الاسم',true);
  let p=D.partners.find(x=>x.type===type&&x.name===name);
  if(!p){p={id:++D.seq,type,name,phone:text(phone)};D.partners.push(p);}
  return p;
}

/* ---------- SHA-256 (متزامن، يعمل دون اتصال) ---------- */
function sha256(str){
  const K=[],H=[];let n=2,c=0;
  const frac=x=>((x-Math.floor(x))*4294967296)>>>0;
  while(c<64){let p=true;for(let f=2;f*f<=n;f++)if(n%f===0){p=false;break;}if(p){if(c<8)H[c]=frac(Math.sqrt(n));K[c]=frac(Math.cbrt(n));c++;}n++;}
  const data=new TextEncoder().encode(str),len=((data.length+9+63)>>6)<<6,buf=new Uint8Array(len);
  buf.set(data);buf[data.length]=0x80;const dv=new DataView(buf.buffer);
  dv.setUint32(len-8,Math.floor(data.length/536870912));dv.setUint32(len-4,(data.length*8)>>>0);
  const w=new Uint32Array(64),rot=(x,r)=>(x>>>r)|(x<<(32-r));
  for(let o=0;o<len;o+=64){
    for(let i=0;i<16;i++)w[i]=dv.getUint32(o+i*4);
    for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=w[i-16]+(rot(a,7)^rot(a,18)^(a>>>3))+w[i-7]+(rot(b,17)^rot(b,19)^(b>>>10));}
    let[a,b,d,e,f,g,h,i2]=[H[0],H[1],H[2],H[3],H[4],H[5],H[6],H[7]];let cc=d,dd=e,ee=f,ff=g,gg=h,hh=i2;
    for(let i=0;i<64;i++){
      const t1=(hh+(rot(ee,6)^rot(ee,11)^rot(ee,25))+((ee&ff)^(~ee&gg))+K[i]+w[i])>>>0;
      const t2=((rot(a,2)^rot(a,13)^rot(a,22))+((a&b)^(a&cc)^(b&cc)))>>>0;
      hh=gg;gg=ff;ff=ee;ee=(dd+t1)>>>0;dd=cc;cc=b;b=a;a=(t1+t2)>>>0;
    }
    [a,b,cc,dd,ee,ff,gg,hh].forEach((v,i)=>H[i]=(H[i]+v)>>>0);
  }
  return H.map(x=>x.toString(16).padStart(8,'0')).join('');
}
const auditHash=e=>sha256(JSON.stringify([e.prevHash,e.timestamp,e.action,e.module,e.details]));
function addAudit(D,action,module,details){
  const prevHash=D.audit.length?D.audit[D.audit.length-1].hash:'0';
  const e={id:++D.seq,timestamp:new Date().toISOString(),date:todayStr(),action,module,details,prevHash};
  e.hash=auditHash(e);D.audit.push(e);
}
function verifyAuditChain(){
  let prev='0';
  for(let i=0;i<DB.audit.length;i++){const e=DB.audit[i];if(e.prevHash!==prev||e.hash!==auditHash(e))return{ok:false,brokenAt:i};prev=e.hash;}
  return{ok:true};
}

/* ---------- أدوات ---------- */
const r2=x=>Math.round((x+Number.EPSILON)*100)/100;
const r3=x=>Math.round((x+Number.EPSILON)*1000)/1000;
function localDate(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function todayStr(){return localDate(new Date());}
function daysAgo(n){const d=new Date();d.setDate(d.getDate()-n);return localDate(d);}
function nextDay(s){const[y,m,d]=s.split('-').map(Number);return localDate(new Date(y,m-1,d+1));}
function eq21(weight,karat){return r3(weight*Number(karat)/21);}
const live=a=>a.filter(x=>!x.voided);
function esc(v){return String(v==null?'':v).replace(/[&<>"'`]/g,c=>'&#'+c.charCodeAt(0)+';');}
function fail(m){throw new Error(m);}
function num(v,label,{zero=false,neg=false}={}){
  const n=Number(v);
  if(!Number.isFinite(n)||Math.abs(n)>1e13)fail('قيمة غير صحيحة: '+label);
  if(!neg&&n<0)fail('لا تقبل القيمة السالبة: '+label);
  if(!zero&&n===0)fail('يجب أن تكون أكبر من صفر: '+label);
  return n;
}
function weightOf(v){const w=r3(num(v,'الوزن'));if(w<=0)fail('الوزن أصغر من دقة النظام (0.001 جم)');return w;}
function money(v,label,o){return r2(num(v,label,o));}
function text(v,label,required){const s=String(v==null?'':v).trim().slice(0,300);if(required&&!s)fail('الحقل مطلوب: '+label);return s;}
function pick(v,list,label){if(!list.includes(v))fail('اختيار غير صحيح: '+label);return v;}
function latestClosed(D){return D.closings.reduce((m,c)=>(!m||c.to>m)?c.to:m,null);}
function opDate(D,v){
  const d=v||todayStr();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d))fail('تاريخ غير صحيح');
  if(d>todayStr())fail('لا يمكن تسجيل عملية بتاريخ مستقبلي');
  const l=latestClosed(D);if(l&&d<=l)fail('الفترة مقفلة حتى '+l);
  return d;
}
const accBy=(D,n)=>D.accounts.find(a=>a.number===n)||fail('حساب غير موجود: '+n);
const stockKW=(D,type,karat)=>r3(D.inventory.filter(i=>i.type===type&&i.karat===karat).reduce((s,i)=>s+i.weight,0));

/* ---------- العملية المركبة: كل أثر مسجل تحت رقم واحد ليمكن عكسه ---------- */
function openTx(D,kind,date,label){const t={id:++D.seq,kind,date,label,inv:[],cash:[],jr:[],voided:false};D.tx.push(t);return t;}
function stock(D,t,type,karat,weight,category,extra){
  const row=Object.assign({id:++D.seq,txId:t.id,date:t.date,type,karat,category:category||'',weight:r3(weight),eq21:eq21(weight,karat)},extra||{});
  if(weight<0){
    const have=stockKW(D,type,karat);
    if(r3(have+weight)<0)fail(`رصيد ذهب ${type} عيار ${karat} لا يكفي (المتاح ${have.toFixed(3)} جم)`);
  }
  D.inventory.push(row);t.inv.push(row.id);return row;
}
function cashFx(D,t,box,cur,amount){
  const v=r2(D.boxes[box][cur]+amount);
  if(v<0)fail(`رصيد الصندوق (${cur}) لا يكفي. المتاح: ${D.boxes[box][cur].toFixed(2)}`);
  D.boxes[box][cur]=v;t.cash.push({box,cur,amount});
}
function post(D,t,desc,dr,cr,gold,cash){
  gold=r3(gold||0);cash=r2(cash||0);if(!gold&&!cash)return;
  if(gold<0||cash<0){[dr,cr]=[cr,dr];gold=Math.abs(gold);cash=Math.abs(cash);}
  const row={id:++D.seq,txId:t.id,date:t.date,description:desc,debitAccountId:accBy(D,dr).id,creditAccountId:accBy(D,cr).id,debitGold:gold,debitCash:cash,creditGold:gold,creditCash:cash};
  D.journal.push(row);t.jr.push(row.id);
}
const goldAcc=type=>type==='كسر'?'1202':'1201';
function reverseTx(D,txId){
  const t=D.tx.find(x=>x.id===txId)||fail('العملية غير موجودة');
  if(t.voided)fail('العملية ملغاة سابقاً');
  const l=latestClosed(D);if(l&&t.date<=l)fail('لا يمكن إلغاء عملية ضمن فترة مقفلة');
  if(D.openingConfirmed&&t.kind==='opening')fail('الرصيد الافتتاحي معتمد ولا يمكن إلغاؤه');
  const rows=D.inventory.filter(i=>t.inv.includes(i.id));
  rows.forEach(i=>{i.reversed=true;D.inventory.push(Object.assign({},i,{id:++D.seq,weight:-i.weight,eq21:-i.eq21,category:'عكس: '+i.category,reversal:true}));});
  rows.forEach(i=>{if(stockKW(D,i.type,i.karat)<0)fail('لا يمكن الإلغاء: الذهب الناتج عن العملية صُرف لاحقاً');});
  t.cash.forEach(c=>{D.boxes[c.box][c.cur]=r2(D.boxes[c.box][c.cur]-c.amount);});
  t.cash.forEach(c=>{if(D.boxes[c.box][c.cur]<0)fail('لا يمكن الإلغاء: رصيد الصندوق لا يكفي لعكس العملية');});
  D.journal.filter(j=>t.jr.includes(j.id)).forEach(j=>D.journal.push(Object.assign({},j,{id:++D.seq,description:'عكس: '+j.description,debitAccountId:j.creditAccountId,creditAccountId:j.debitAccountId,reversal:true})));
  t.voided=true;
  D.distributors.forEach(d=>{if(d.openTx===t.id){d.openingGold=0;d.openingFees=0;delete d.openTx;}});
  D.partners.forEach(p=>{if(p.openTx===t.id){delete p.openTx;delete p.openingBal;delete p.openDate;}});
  if(D.openingCashTx===t.id){D.openingCashTx=null;D.openingCash=null;}
  [D.settlements,D.sales,D.purchases,D.expenses,D.distMovements,D.cashMovements,D.addedGoldOps].forEach(a=>a.forEach(x=>{if(x.txId===t.id)x.voided=true;}));
  D.partners.forEach(p=>{
    let bal=0,min=0;partnerLines(D,p).sort((a,b)=>a.date.localeCompare(b.date)||b.up-a.up).forEach(l=>{bal=r2(bal+l.up-l.down);min=Math.min(min,bal);});
    if(min<0)fail('لا يمكن الإلغاء: على هذه الذمة سندات سداد. ألغ السندات أولاً');
  });
  return t;
}
function docNo(D,prefix,key,date){D.counters[key]=(D.counters[key]||0)+1;return `${prefix}-${date.replace(/-/g,'')}-${String(D.counters[key]).padStart(4,'0')}`;}
function openingGuard(D){if(D.openingConfirmed)fail('الرصيد الافتتاحي معتمد ولا يقبل التعديل');}
function periodTotals(D,from,to){
  const f=d=>(!from||d>=from)&&(!to||d<=to),sum=(a,k)=>r2(live(a).filter(x=>f(x.date)).reduce((s,x)=>s+x[k],0));
  const sales=sum(D.sales,'total'),purchases=sum(D.purchases,'total');
  const ex=live(D.expenses).filter(x=>f(x.date));
  const expenses=r2(ex.filter(e=>!e.type.includes('مسحوبات')).reduce((s,e)=>s+e.amount,0));
  const withdrawals=r2(ex.filter(e=>e.type.includes('مسحوبات')).reduce((s,e)=>s+e.amount,0));
  /* أجور الموزعين تكلفة على الفترة */
  const fees=r2(live(D.distMovements).filter(m=>f(m.date)).reduce((s,m)=>s+m.fees*distSign(m.type),0));
  return {sales,purchases,expenses,withdrawals,fees,net:r2(sales-purchases-expenses-fees)};
}
const distSign=type=>(type==='incoming'||type==='return_in')?1:-1;
function recomputeBalances(D){
  const by={};D.accounts.forEach(a=>{by[a.id]={g:0,c:0};});
  D.journal.forEach(j=>{const d=by[j.debitAccountId],c=by[j.creditAccountId];d.g+=j.debitGold;d.c+=j.debitCash;c.g-=j.creditGold;c.c-=j.creditCash;});
  D.accounts.forEach(a=>{const s=['التزام','حقوق ملكية','إيراد'].includes(a.type)?-1:1;a.gold=r3(by[a.id].g*s)||0;a.cash=r2(by[a.id].c*s)||0;});
  D.cashbox=D.boxes.main;
}

/* ---------- العمليات ---------- */
function saleOrPurchase(D,b,isSale){
  const date=opDate(D,b.date),weight=weightOf(b.weight),karat=pick(b.karat,KARATS,'العيار'),goldType=pick(b.goldType,GTYPES,'النوع');
  const price=money(b.price,'سعر الجرام'),manuf=isSale?money(b.manuf||0,'المصنعية',{zero:true}):0,total=r2(weight*price+manuf);
  const party=text(isSale?b.customer:b.seller,isSale?'العميل':'البائع',true),category=text(b.category,'الصنف',true),employee=text(b.employee,'الموظف',true);
  const paid=(b.paid===''||b.paid==null)?total:money(b.paid,'المدفوع',{zero:true});
  if(paid>total)fail('المدفوع أكبر من قيمة الفاتورة');
  const rest=r2(total-paid),ptype=isSale?'عميل':'مورد',partner=rest>0?getPartner(D,ptype,party):null;
  const no=docNo(D,isSale?'SAL':'PUR',isSale?'sale':'purchase',date),label=(isSale?'بيع ':'شراء ')+no;
  const t=openTx(D,isSale?'sale':'purchase',date,label);
  stock(D,t,goldType,karat,isSale?-weight:weight,category);
  if(paid>0)cashFx(D,t,'main','YER',isSale?paid:-paid);
  const eq=eq21(weight,karat);
  if(isSale){post(D,t,label,'1101','4101',0,paid);post(D,t,label+' — آجل','1302','4101',0,rest);post(D,t,label+' — صرف ذهب','3201',goldAcc(goldType),eq,0);}
  else{post(D,t,label,'5101','1101',0,paid);post(D,t,label+' — آجل','5101','2102',0,rest);post(D,t,label+' — استلام ذهب',goldAcc(goldType),'3201',eq,0);}
  const doc={id:++D.seq,txId:t.id,invoiceNo:no,date,employee,category,goldType,karat,weight,price,total,paid,partnerId:partner?partner.id:null,eq,notes:text(b.notes),voided:false};
  if(isSale){Object.assign(doc,{customer:party,manuf});D.sales.push(doc);}else{doc.seller=party;D.purchases.push(doc);}
  addAudit(D,'create',isSale?'المبيعات':'المشتريات',`${label} | ${party} | ${weight}جم ع${karat} | ${total.toFixed(2)} ر | الآجل ${rest.toFixed(2)}`);
}
function goldLog(D,t,type,weight,eq,details){D.addedGoldOps.push({id:++D.seq,txId:t.id,date:t.date,type,weight,eq21:eq,details,voided:false});addAudit(D,'create','عمليات الذهب',`${type} | ${weight}جم | ${details}`);}
function addDistributor(D,name,phone){
  name=text(name,'اسم الموزع',true);
  if(D.distributors.some(d=>d.name===name))fail('يوجد موزع بنفس الاسم');
  const d={id:++D.seq,name,phone:text(phone)};D.distributors.push(d);return d;
}
const ROUTES={
  '/sales':(D,b)=>saleOrPurchase(D,b,true),
  '/purchases':(D,b)=>saleOrPurchase(D,b,false),
  '/inventory/add-new':(D,b)=>{
    const date=opDate(D,b.date),w=weightOf(b.weight),k=pick(b.karat,KARATS,'العيار'),t=openTx(D,'gold',date,'إضافة ذهب جديد');
    stock(D,t,'جديد',k,w,text(b.category));post(D,t,t.label,'1201','3101',eq21(w,k),0);
    goldLog(D,t,'جديد',w,eq21(w,k),`عيار ${k} — ${text(b.category)||'-'} — العدد ${num(b.qty,'العدد')}`);
  },
  '/inventory/filter':(D,b)=>{
    const date=opDate(D,b.date),w=weightOf(b.weight),k=pick(b.karat,KARATS,'العيار'),y=num(b.yieldPct,'نسبة التصفية');
    if(y>100)fail('نسبة التصفية لا تتجاوز 100%');
    const out=r3(w*y/100),t=openTx(D,'gold',date,'تصفية كسر');
    stock(D,t,'كسر',k,-w,'تصفية');stock(D,t,'جديد',k,out,'ناتج تصفية');
    post(D,t,'تصفية — ناتج','1201','1202',eq21(out,k),0);post(D,t,'تصفية — فاقد','5401','1202',r3(eq21(w,k)-eq21(out,k)),0);
    goldLog(D,t,'تصفية',w,eq21(w,k),`عيار ${k} — الناتج ${out.toFixed(3)}جم — الفاقد ${r3(w-out).toFixed(3)}جم ${text(b.ref)}`);
  },
  '/inventory/transfer':(D,b)=>{
    const date=opDate(D,b.date),w=weightOf(b.weight),k=pick(b.karat,KARATS,'العيار'),t=openTx(D,'gold',date,'تحويل كسر إلى جديد');
    stock(D,t,'كسر',k,-w,'تحويل');stock(D,t,'جديد',k,w,'تحويل');post(D,t,t.label,'1201','1202',eq21(w,k),0);
    goldLog(D,t,'تحويل',w,eq21(w,k),`عيار ${k} — كسر ← جديد ${text(b.ref)}`);
  },
  '/opening/inventory':(D,b)=>{
    openingGuard(D);
    const type=pick(b.type,GTYPES,'النوع'),w=weightOf(b.weight),k=pick(b.karat,KARATS,'العيار'),t=openTx(D,'opening',opDate(D),'رصيد افتتاحي ذهب '+type);
    stock(D,t,type,k,w,text(b.category),{isOpening:true});post(D,t,t.label,goldAcc(type),'3101',eq21(w,k),0);
    addAudit(D,'create','الرصيد الافتتاحي',`${type} ${w}جم ع${k}`);
  },
  '/opening/cash':(D,b)=>{
    openingGuard(D);
    const v={};CURS.forEach(c=>v[c]=money(b[c]||0,c,{zero:true}));
    const date=opDate(D);
    /* نضيف الجديد أولاً ثم نعكس السابق حتى لا يمر الرصيد بقيمة سالبة */
    const t=openTx(D,'opening',date,'رصيد افتتاحي نقدي');
    CURS.forEach(c=>cashFx(D,t,'main',c,v[c]));
    post(D,t,t.label,'1101','3101',0,v.YER+v.USD*D.settings.rates.usd+v.SAR*D.settings.rates.sar);
    if(D.openingCashTx)reverseTx(D,D.openingCashTx);
    D.openingCashTx=t.id;D.openingCash=v;
    addAudit(D,'update','الرصيد الافتتاحي',`النقدية: ${v.YER} ر.ي، ${v.USD} $، ${v.SAR} ر.س`);
  },
  '/opening/distributor':(D,b)=>{
    openingGuard(D);
    const eq=r3(num(b.eq||0,'الذهب',{zero:true,neg:true})),fees=money(b.fees||0,'الأجور',{zero:true,neg:true});
    const old=D.distributors.find(x=>x.name===text(b.name));
    if(old){ROUTES['/opening/distributor/set'](D,{id:old.id,eq:b.eq,fees:b.fees});return;}
    const d=addDistributor(D,b.name,b.phone),t=openTx(D,'opening',opDate(D),'رصيد افتتاحي موزع '+d.name);
    d.openTx=t.id;d.openingGold=eq;d.openingFees=fees;d.openingDate=t.date;
    post(D,t,t.label,'3101','2101',eq,0);post(D,t,t.label,'3101','2101',0,fees);
    addAudit(D,'create','الرصيد الافتتاحي',`موزع ${esc(d.name)}: ${eq}جم م21، ${fees} ر`);
  },
  '/opening/distributor/set':(D,b)=>{
    openingGuard(D);
    const d=D.distributors.find(x=>x.id===b.id)||fail('الموزع غير موجود');
    if(d.openTx)fail('لهذا الموزع رصيد افتتاحي. ألغه أولاً');
    const eq=r3(num(b.eq||0,'الذهب',{zero:true,neg:true})),fees=money(b.fees||0,'الأجور',{zero:true,neg:true});
    const t=openTx(D,'opening',opDate(D),'رصيد افتتاحي موزع '+d.name);
    d.openTx=t.id;d.openingGold=eq;d.openingFees=fees;d.openingDate=t.date;
    post(D,t,t.label,'3101','2101',eq,0);post(D,t,t.label,'3101','2101',0,fees);
    addAudit(D,'create','الرصيد الافتتاحي',`موزع ${esc(d.name)}: ${eq}جم م21، ${fees} ر`);
  },
  '/opening/partner':(D,b)=>{
    openingGuard(D);
    const type=pick(b.type,PTYPES,'النوع'),amount=money(b.amount,'الرصيد'),p=getPartner(D,type,b.name,b.phone);
    if(p.openTx)fail('لهذا الاسم رصيد افتتاحي. ألغه أولاً');
    const t=openTx(D,'opening',opDate(D),`رصيد افتتاحي ${type} ${p.name}`);
    if(type==='عميل')post(D,t,t.label,'1302','3101',0,amount);else post(D,t,t.label,'3101','2102',0,amount);
    p.openTx=t.id;p.openingBal=amount;p.openDate=t.date;
    addAudit(D,'create','الرصيد الافتتاحي',`${type} ${p.name}: ${amount.toFixed(2)} ر`);
  },
  '/partners':(D,b)=>{
    const type=pick(b.type,PTYPES,'النوع'),name=text(b.name,'الاسم',true);
    if(D.partners.some(p=>p.type===type&&p.name===name))fail('الاسم مسجل مسبقاً');
    getPartner(D,type,name,b.phone);addAudit(D,'create','الذمم',`إضافة ${type} ${name}`);
  },
  '/settlements':(D,b)=>{
    const p=D.partners.find(x=>x.id===b.partnerId)||fail('اختر الحساب');
    const date=opDate(D,b.date),amount=money(b.amount,'المبلغ'),isC=p.type==='عميل';
    const due=Math.min(partnerBalance(D,p),partnerBalance(D,p,date));
    if(amount>due)fail(`المبلغ أكبر من المستحق بتاريخ السند (${due.toFixed(2)})`);
    const no=docNo(D,isC?'RCV':'PAY',isC?'receipt':'payment',date),t=openTx(D,'settlement',date,`${isC?'سند قبض':'سند صرف'} ${no} — ${p.name}`);
    cashFx(D,t,'main','YER',isC?amount:-amount);
    if(isC)post(D,t,t.label,'1101','1302',0,amount);else post(D,t,t.label,'2102','1101',0,amount);
    D.settlements.push({id:++D.seq,txId:t.id,voucherNo:no,partnerId:p.id,date,amount,notes:text(b.notes),voided:false});
    addAudit(D,'create','الذمم',`${t.label}: ${amount.toFixed(2)} ر`);
  },
  '/opening/confirm':(D)=>{
    openingGuard(D);
    D.openingConfirmed=true;D.openingNetGold=r3(D.inventory.filter(i=>i.isOpening&&!i.reversed&&!i.reversal).reduce((s,i)=>s+i.eq21,0));
    addAudit(D,'update','الرصيد الافتتاحي','اعتماد الرصيد الافتتاحي');
  },
  '/cash/movements':(D,b)=>{
    const type=pick(b.type,['in','out'],'النوع'),cur=pick(b.currency,CURS,'العملة'),amount=money(b.amount,'المبلغ');
    const date=opDate(D),t=openTx(D,'cash',date,(type==='in'?'قبض ':'صرف ')+(text(b.desc)||'نقدي'));
    cashFx(D,t,'main',cur,type==='in'?amount:-amount);
    const yer=r2(amount*(cur==='YER'?1:D.settings.rates[cur.toLowerCase()]));
    if(type==='in')post(D,t,t.label,'1101','3103',0,yer);else post(D,t,t.label,'3103','1101',0,yer);
    D.cashMovements.push({id:++D.seq,txId:t.id,date,type,currency:cur,amount,desc:text(b.desc),voided:false});
    addAudit(D,'create','الصندوق',`${t.label}: ${amount} ${cur}`);
  },
  '/cash/transfer':(D,b)=>{
    const from=pick(b.from,BOXES,'من'),to=pick(b.to,BOXES,'إلى'),cur=pick(b.currency,CURS,'العملة'),amount=money(b.amount,'المبلغ');
    if(from===to)fail('الصندوقان متطابقان');
    const t=openTx(D,'cash',opDate(D),'تحويل بين الصناديق');
    cashFx(D,t,from,cur,-amount);cashFx(D,t,to,cur,amount);
    post(D,t,t.label,BOX_ACC[to],BOX_ACC[from],0,amount*(cur==='YER'?1:D.settings.rates[cur.toLowerCase()]));
    addAudit(D,'create','الصندوق',`تحويل ${amount} ${cur} من ${from} إلى ${to}`);
  },
  '/distributors':(D,b)=>{const d=addDistributor(D,b.name,b.phone);addAudit(D,'create','الموزعون','إضافة موزع '+d.name);},
  '/dist-movement':(D,b)=>{
    const d=D.distributors.find(x=>x.id===b.distId)||fail('الموزع غير موجود');
    const type=pick(b.type,['incoming','outgoing','return_in','return_out'],'نوع الحركة'),date=opDate(D,b.date),receipt=text(b.receipt,'رقم السند',true);
    if(live(D.distMovements).some(m=>m.distributorId===d.id&&m.receipt===receipt&&m.type===type))fail('رقم السند مكرر لهذا الموزع');
    const w=weightOf(b.weight),k=pick(b.karat,KARATS,'العيار'),goldType=pick(b.goldType,GTYPES,'النوع'),fees=money(b.fees||0,'الأجور',{zero:true}),s=distSign(type),eq=eq21(w,k);
    const label=`${distTypeLabel[type]} — ${esc(d.name)} — سند ${receipt}`,t=openTx(D,'dist',date,label);
    stock(D,t,goldType,k,s*w,'موزع: '+d.name);
    post(D,t,label,goldAcc(goldType),'2101',s*eq,0);post(D,t,label+' — أجور','5201','2101',0,s*fees);
    D.distMovements.push({id:++D.seq,txId:t.id,distributorId:d.id,date,type,receipt,goldType,karat:k,weight:w,eq21:eq,qty:num(b.qty||1,'العدد'),fees,notes:text(b.notes),voided:false});
    addAudit(D,'create','الموزعون',`${label} | ${w}جم ع${k} | أجور ${fees}`);
  },
  '/expenses':(D,b)=>{
    const date=opDate(D,b.date),type=pick(b.type,Object.keys(EXP_ACC),'نوع المصروف'),amount=money(b.amount,'المبلغ');
    const no=docNo(D,'EXP','expense',date),t=openTx(D,'expense',date,`${type} ${no}`);
    cashFx(D,t,'main','YER',-amount);post(D,t,t.label,EXP_ACC[type],'1101',0,amount);
    D.expenses.push({id:++D.seq,txId:t.id,expenseNo:no,date,type,amount,beneficiary:text(b.beneficiary),notes:text(b.notes),voided:false});
    addAudit(D,'create','المصروفات',`${t.label}: ${amount.toFixed(2)} ر`);
  },
  '/accounts':(D,b)=>{
    const number=text(b.number,'رقم الحساب',true),name=text(b.name,'اسم الحساب',true),type=pick(b.type,['أصل','التزام','حقوق ملكية','إيراد','مصروف','مخزون'],'التصنيف');
    if(!/^\d{1,12}$/.test(number))fail('رقم الحساب أرقام فقط');
    if(D.accounts.some(a=>a.number===number))fail('رقم الحساب مستخدم');
    const gold=r3(num(b.gold||0,'الذهب',{zero:true})),cash=money(b.cash||0,'النقد',{zero:true});
    D.accounts.push({id:++D.seq,number,name,type,system:false,gold:0,cash:0});
    if(gold||cash){
      const t=openTx(D,'manual',opDate(D),'رصيد افتتاحي للحساب '+name),debit=['أصل','مصروف','مخزون'].includes(type);
      post(D,t,t.label,debit?number:'3101',debit?'3101':number,gold,cash);
    }
    addAudit(D,'create','الحسابات',`${number} ${name}`);
  },
  '/accounts/delete':(D,b)=>{
    const a=D.accounts.find(x=>x.id===b.id)||fail('الحساب غير موجود');
    if(a.system)fail('حساب أساسي في النظام ولا يُحذف');
    if(D.journal.some(j=>j.debitAccountId===a.id||j.creditAccountId===a.id))fail('على الحساب قيود ولا يمكن حذفه');
    D.accounts=D.accounts.filter(x=>x!==a);addAudit(D,'delete','الحسابات',`${esc(a.number)} ${esc(a.name)}`);
  },
  '/journal':(D,b)=>{
    const dr=text(b.debitNumber,'المدين',true),cr=text(b.creditNumber,'الدائن',true);
    if(dr===cr)fail('الحسابان متطابقان');
    if(CONTROL.includes(dr)||CONTROL.includes(cr))fail('حسابات الصناديق والمخزون والموزعين تُحرَّك من شاشاتها فقط حتى تبقى مطابقة للأرصدة الفعلية');
    const gold=r3(num(b.gold||0,'الذهب',{zero:true})),cash=money(b.cash||0,'النقد',{zero:true});
    if(!gold&&!cash)fail('أدخل مبلغاً أو وزناً');
    const t=openTx(D,'manual',opDate(D,b.date),text(b.description,'البيان',true));
    post(D,t,t.label,dr,cr,gold,cash);addAudit(D,'create','القيود',`${t.label}: ${dr}/${cr}`);
  },
  '/void':(D,b)=>{const reason=text(b.reason,'سبب الإلغاء',true),t=reverseTx(D,b.txId);addAudit(D,'delete','إلغاء عملية',`${t.label} | السبب: ${reason}`);},
  '/closings/execute':(D,b)=>{
    const to=b.to,last=latestClosed(D);
    if(!to||to>todayStr())fail('تاريخ نهاية الفترة غير صحيح');
    if(last&&to<=last)fail('الفترة مقفلة مسبقاً حتى '+last);
    const from=last?nextDay(last):'';
    const tot=periodTotals(D,from,to),t=openTx(D,'closing',to,'إقفال حتى '+to);
    D.accounts.filter(a=>a.type==='إيراد'||a.type==='مصروف').forEach(a=>{
      let g=0,c=0;
      D.journal.filter(j=>j.date<=to).forEach(j=>{if(j.debitAccountId===a.id){g+=j.debitGold;c+=j.debitCash;}if(j.creditAccountId===a.id){g-=j.creditGold;c-=j.creditCash;}});
      /* رصيد مدين موجب: يقفل بجعل الحساب دائناً */
      post(D,t,t.label,'3101',a.number,r3(g),0);post(D,t,t.label,'3101',a.number,0,r2(c));
    });
    const bal=type=>r3(D.inventory.filter(i=>i.type===type&&i.date<=to).reduce((s,i)=>s+i.eq21,0));
    D.closings.push({id:++D.seq,from,to,net:tot.net,newGold:bal('جديد'),brokenGold:bal('كسر'),closedAt:new Date().toISOString()});
    addAudit(D,'update','الإقفال',`إقفال حتى ${to} — الفائض ${tot.net}`);
  },
  '/counts':(D,b)=>{
    const date=b.date||todayStr(),system=r3(D.inventory.reduce((s,i)=>s+i.eq21,0)),actual=r3(num(b.actual,'الوزن الفعلي',{zero:true}));
    const diff=r3(actual-system);
    D.counts.push({id:++D.seq,date,type:text(b.type),system,actual,diff,status:diff===0?'مطابق':diff>0?'زيادة':'عجز'});
    addAudit(D,'create','الجرد',`دفتري ${system} فعلي ${actual} فرق ${diff}`);
  },
  '/settings/company':(D,b)=>{D.settings.company={name:text(b.name),activity:text(b.activity),phone:text(b.phone),email:text(b.email),address:text(b.address)};addAudit(D,'update','الإعدادات','بيانات المنشأة');},
  '/settings/rates':(D,b)=>{D.settings.rates={usd:num(b.usd,'سعر الدولار'),sar:num(b.sar,'سعر الريال السعودي')};addAudit(D,'update','الإعدادات',`الصرف: $=${b.usd} ر.س=${b.sar}`);},
  '/settings/gold-price':(D,b)=>{D.settings.goldPrice={buy21:money(b.buy21,'سعر الشراء',{zero:true}),sell21:money(b.sell21,'سعر البيع',{zero:true})};addAudit(D,'update','الإعدادات',`سعر 21: شراء ${b.buy21} بيع ${b.sell21}`);},
  '/settings/parties':(D,b)=>{D.settings.parties.push({type:pick(b.type,['عميل','بائع','موزع'],'النوع'),name:text(b.name,'الاسم',true),phone:text(b.phone)});addAudit(D,'create','الأطراف',b.name);},
  '/log/reset':(D,b)=>{addAudit(D,'update','الدخول','إعادة تعيين حساب الدخول بعد فقدان كلمة المرور والرمز (البيانات محفوظة)');},
  '/log/login':(D,b)=>{addAudit(D,'login','الدخول','تسجيل دخول: '+text(b.user));},
  '/log/export':(D,b)=>{if(b.backup)D.lastBackup=todayStr();addAudit(D,'export',b.module,b.details);}
};

/* ---------- التخزين الدائم IndexedDB ---------- */
let _idb=null;
function openStore(){
  return new Promise((ok,no)=>{const q=indexedDB.open('goldpro',1);q.onupgradeneeded=()=>q.result.createObjectStore('kv');q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
}
function readDB(){return new Promise((ok,no)=>{const q=_idb.transaction('kv').objectStore('kv').get('db');q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});}
/* كتابة ذرّية مع رفض الكتابة فوق نسخة أحدث (فتح التطبيق في نافذتين) */
function writeDB(D,expectedRev){
  return new Promise((ok,no)=>{
    const t=_idb.transaction('kv','readwrite'),s=t.objectStore('kv');let conflict=false;
    const q=s.get('db');
    q.onsuccess=()=>{if(q.result&&q.result.rev!==expectedRev){conflict=true;t.abort();}else s.put(D,'db');};
    t.oncomplete=()=>ok();
    t.onabort=t.onerror=()=>no(new Error(conflict?'عُدّلت البيانات في نافذة أخرى. أغلق التطبيق وافتحه من جديد.':'تعذر الحفظ على الهاتف (تحقق من المساحة)'));
  });
}
let _busy=false;
async function persist(D){const rev=DB.rev;D.rev=rev+1;recomputeBalances(D);await writeDB(D,rev);DB=D;DB.cashbox=DB.boxes.main;}
async function apiPost(path,body){
  if(_busy)fail('جارٍ حفظ العملية السابقة');
  _busy=true;
  try{
    const D=structuredClone(DB),m=path.match(/^\/distributors\/(\d+)\/movements$/);
    if(m)ROUTES['/dist-movement'](D,Object.assign({distId:+m[1]},body));
    else (ROUTES[path]||fail('عملية غير معروفة'))(D,body||{});
    await persist(D);
    return {openingNetGold:D.openingNetGold};
  }finally{_busy=false;}
}
async function loadDB(){
  _idb=await openStore();
  const saved=await readDB();
  if(saved){
    DB=migrate(saved);
  }
  recomputeBalances(DB);
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist();
}

/* ---------- النسخ الاحتياطي ---------- */
function checkBackup(o){
  const base=newDB();
  if(!o||![1,2].includes(o.schema))fail('الملف ليس نسخة احتياطية من هذا التطبيق');
  migrate(o);
  Object.keys(base).forEach(k=>{if(Array.isArray(base[k])&&!Array.isArray(o[k]))fail('نسخة ناقصة: '+k);});
  /* الحقول الرقمية يجب أن تبقى أرقاماً */
  const numeric=/^(id|txId|distributorId|debitAccountId|creditAccountId|weight|eq21|eq|total|price|amount|fees|manuf|gold|cash|net|newGold|brokenGold|system|actual|diff|debitGold|debitCash|creditGold|creditCash|YER|USD|SAR|usd|sar|buy21|sell21|rev|seq|qty|openingGold|openingFees|paid|openingBal|partnerId)$/;
  (function walk(v){if(v&&typeof v==='object')Object.entries(v).forEach(([k,x])=>{if(numeric.test(k)&&x!==null&&typeof x!=='object'&&typeof x!=='boolean'&&!Number.isFinite(x))fail('قيمة تالفة في الحقل '+k);walk(x);});})(o);
  const keep=DB;DB=o;const a=verifyAuditChain();DB=keep;
  if(!a.ok)fail('سلسلة التدقيق في الملف غير سليمة');
}

