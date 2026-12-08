/* ===================== حساب المالك المحلي وقفل التطبيق ===================== */
/* الحساب محفوظ على هذا الهاتف فقط، خارج النسخ الاحتياطية، وكلمة المرور مخزنة كبصمة PBKDF2 ولا تُحفظ نصاً */
const AUTH_KEY='auth', AUTHSTATE_KEY='authstate', LOCK_AFTER_MS=120000;
const RESET_WAIT_MS=24*3600*1000;
let AUTH=null, PENDING=null, hiddenAt=0, appUnlocked=false;
const $a=id=>document.getElementById(id);

function idbGet(key){return new Promise((ok,no)=>{const q=_idb.transaction('kv').objectStore('kv').get(key);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});}
function idbPut(key,val){return new Promise((ok,no)=>{const t=_idb.transaction('kv','readwrite');t.objectStore('kv').put(val,key);t.oncomplete=()=>ok();t.onerror=t.onabort=()=>no(new Error('تعذر الحفظ على الهاتف'));});}
const b64=u8=>btoa(String.fromCharCode.apply(null,u8));
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function kdf(secret,saltB64){
  if(!(window.crypto&&crypto.subtle)) throw new Error('المتصفح لا يدعم التشفير. افتح التطبيق من رابط https.');
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),'PBKDF2',false,['deriveBits']);
  return b64(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:unb64(saltB64),iterations:150000},key,256)));
}
async function hashSecret(secret){const salt=b64(crypto.getRandomValues(new Uint8Array(16)));return {salt,hash:await kdf(secret,salt)};}
async function checkSecret(secret,rec){return (await kdf(secret,rec.salt))===rec.hash;}
function newRecoveryCode(){
  const A='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',r=crypto.getRandomValues(new Uint8Array(16));
  return Array.from(r,b=>A[b%32]).join('');
}
const showCode=c=>c.match(/.{4}/g).join('-');
const normCode=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
function authMsg(id,m,ok){const e=$a(id);e.textContent=m||'';e.style.display=m?'block':'none';e.className='au-msg'+(ok?' ok':'');}
function userFrom(email,name){const base=String(email||'').split('@')[0]||name||'';return base.toLowerCase().replace(/[^a-z0-9._-]/g,'')||'user';}

function au_tab(t){
  ['signup','login','forgot','code'].forEach(x=>{ $a('au_'+x).style.display=(x===t)?'block':'none'; });
  $a('au_tabSignup').classList.toggle('on',t==='signup'); $a('au_tabLogin').classList.toggle('on',t==='login'||t==='forgot');
  ['au_m1','au_m2','au_m3'].forEach(i=>authMsg(i,''));
}
function au_auto(){
  $a('au_user').value=userFrom($a('au_email').value,$a('au_name').value)||'تلقائي';
  $a('au_stmt').value=$a('au_name').value.trim()||'تلقائي';
}
function au_pickTab(t){
  if(t==='signup'&&AUTH){ au_tab('login'); authMsg('au_m2','يوجد حساب على هذا الهاتف. سجّل الدخول.'); return; }
  if(t==='login'&&!AUTH){ au_tab('signup'); authMsg('au_m1','لا يوجد حساب بعد. أنشئ حسابك أولاً.'); return; }
  au_tab(t);
}

async function au_signup(){
  try{
    const v=id=>$a(id).value.trim();
    const name=v('au_name'),phone=v('au_phone'),email=v('au_email'),pass=$a('au_pass').value,age=v('au_age');
    if(name.length<3) throw new Error('اكتب الاسم الكامل');
    if(!/^\+?[0-9 ]{7,16}$/.test(phone)) throw new Error('رقم الهاتف غير صحيح');
    if(age&&!(+age>=18&&+age<=99)) throw new Error('العمر بين 18 و99');
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('البريد الإلكتروني غير صحيح');
    if(pass.length<8) throw new Error('كلمة المرور 8 خانات على الأقل');
    if(pass!==$a('au_pass2').value) throw new Error('تأكيد كلمة المرور غير مطابق');
    const code=newRecoveryCode();
    PENDING={v:1,createdAt:new Date().toISOString(),
      profile:{name,age,phone,email,country:v('au_country'),city:v('au_city'),region:v('au_region'),activity:v('au_activity'),username:$a('au_user').value,statementName:$a('au_stmt').value},
      pass:await hashSecret(pass),recovery:await hashSecret(code)};
    $a('au_codeText').textContent=showCode(code); $a('au_codeOk').checked=false; $a('au_codeBtn').disabled=true;
    $a('au_codeTitle').textContent='رمز استرجاع الحساب'; au_tab('code');
  }catch(e){ authMsg('au_m1',e.message); }
}
async function au_codeDone(){
  try{
    await idbPut(AUTH_KEY,PENDING); AUTH=PENDING; PENDING=null;
    const p=AUTH.profile,c=DB.settings.company;
    try{ await apiPost('/settings/company',{name:c.name,activity:p.activity||c.activity,phone:p.phone,email:p.email,address:[p.country,p.city,p.region].filter(Boolean).join('، ')||c.address}); }catch(e){}
    await enterApp(p.username);
  }catch(e){ authMsg('au_m1',e.message); au_tab('signup'); }
}

async function authLockState(){return (await idbGet(AUTHSTATE_KEY))||{fails:0,until:0};}

/* فقدان كلمة المرور ورمز الاسترجاع: إعادة تعيين الحساب فقط مع إبقاء كل البيانات، بعد انتظار 24 ساعة */
async function au_resetBox(){
  const st=await authLockState(),box=$a('au_resetBox'),now=Date.now();
  if(!st.resetAt){ box.style.display='none'; return; }
  const left=st.resetAt-now; box.style.display='block';
  if(left>0){
    const h=Math.floor(left/3600000),m=Math.ceil((left%3600000)/60000);
    $a('au_resetText').textContent=`طلب إعادة تعيين الحساب قائم. يمكن التنفيذ بعد ${h} ساعة و${m} دقيقة. بياناتك المحاسبية لا تتأثر. إن دخلت بكلمة مرورك قبل ذلك يُلغى الطلب.`;
    $a('au_resetGo').style.display='none';
  }else{
    $a('au_resetText').textContent='انتهت مدة الانتظار. تنفيذ إعادة التعيين يمسح حساب الدخول فقط وتبقى كل بياناتك، ثم تنشئ حساباً جديداً.';
    $a('au_resetGo').style.display='block';
  }
}
async function au_requestReset(){
  try{
    const st=await authLockState();
    if(!st.resetAt){ st.resetAt=Date.now()+RESET_WAIT_MS; await idbPut(AUTHSTATE_KEY,st); }
    au_tab('login'); await au_resetBox();
  }catch(e){ authMsg('au_m3',e.message); }
}
async function au_doReset(){
  try{
    const st=await authLockState();
    if(!st.resetAt||st.resetAt>Date.now()) throw new Error('لم تنته مدة الانتظار');
    try{ await apiPost('/log/reset',{}); }catch(e){}
    const tx=_idb.transaction('kv','readwrite'); tx.objectStore('kv').delete(AUTH_KEY); tx.objectStore('kv').delete(AUTHSTATE_KEY);
    await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onerror=tx.onabort=()=>no(new Error('تعذر الحفظ على الهاتف'));});
    AUTH=null; au_tab('signup'); authMsg('au_m1','تمت إعادة التعيين وبياناتك سليمة. أنشئ حسابك الجديد.',true);
  }catch(e){ authMsg('au_m2',e.message); }
}
async function au_login(){
  try{
    const st=await authLockState(),now=Date.now();
    if(st.until>now) throw new Error('محاولات كثيرة. انتظر '+Math.ceil((st.until-now)/1000)+' ثانية');
    const id=$a('li_user').value.trim().toLowerCase(),p=AUTH.profile;
    const known=[p.username,p.email,p.phone].map(x=>String(x).toLowerCase());
    const ok=known.includes(id)&&await checkSecret($a('li_pass').value,AUTH.pass);
    if(!ok){
      st.fails++; if(st.fails>=5) st.until=now+Math.min(600000,30000*Math.pow(2,st.fails-5));
      await idbPut(AUTHSTATE_KEY,st); throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
    }
    await idbPut(AUTHSTATE_KEY,{fails:0,until:0}); /* الدخول الصحيح يلغي أي طلب إعادة تعيين */
    $a('li_pass').value='';
    try{ await apiPost('/log/login',{user:p.username}); }catch(e){}
    await enterApp(p.username);
  }catch(e){ authMsg('au_m2',e.message); }
}
async function au_reset(){
  try{
    const st=await authLockState(),now=Date.now();
    if(st.until>now) throw new Error('محاولات كثيرة. انتظر '+Math.ceil((st.until-now)/1000)+' ثانية');
    const pass=$a('fg_pass').value;
    if(pass.length<8) throw new Error('كلمة المرور 8 خانات على الأقل');
    if(pass!==$a('fg_pass2').value) throw new Error('تأكيد كلمة المرور غير مطابق');
    if(!await checkSecret(normCode($a('fg_code').value),AUTH.recovery)){
      st.fails++; if(st.fails>=5) st.until=now+Math.min(600000,30000*Math.pow(2,st.fails-5));
      await idbPut(AUTHSTATE_KEY,st); throw new Error('رمز الاسترجاع غير صحيح');
    }
    const code=newRecoveryCode();
    PENDING=Object.assign({},AUTH,{pass:await hashSecret(pass),recovery:await hashSecret(code)});
    await idbPut(AUTHSTATE_KEY,{fails:0,until:0});
    $a('au_codeText').textContent=showCode(code); $a('au_codeOk').checked=false; $a('au_codeBtn').disabled=true;
    $a('au_codeTitle').textContent='رمز الاسترجاع الجديد (القديم لم يعد يعمل)'; au_tab('code');
    $a('fg_code').value=$a('fg_pass').value=$a('fg_pass2').value='';
  }catch(e){ authMsg('au_m3',e.message); }
}

async function enterApp(username){
  appUnlocked=true;
  $a('authScreen').style.display='none'; $a('appRoot').style.display='block';
  $a('userBar').textContent='👤 '+AUTH.profile.statementName; 
  renderDashboard(); goPage('dashboard');
}
function authLock(){
  if(!AUTH) return;
  appUnlocked=false; $a('appRoot').style.display='none'; $a('authScreen').style.display='flex';
  $a('li_pass').value=''; $a('li_user').value=''; au_tab('login'); au_resetBox();
}
async function authGate(){
  AUTH=(await idbGet(AUTH_KEY))||null;
  $a('appRoot').style.display='none'; $a('authScreen').style.display='flex';
  au_tab(AUTH?'login':'signup'); if(AUTH) au_resetBox();
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){ hiddenAt=Date.now(); }
    else if(appUnlocked&&hiddenAt&&Date.now()-hiddenAt>LOCK_AFTER_MS){ authLock(); }
  });
}
