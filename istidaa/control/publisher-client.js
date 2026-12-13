(()=>{
'use strict';
const $=id=>document.getElementById(id);
const key='vipqtr_publisher_api_url';
let endpoint='',serviceReady=false,needsSetup=false,ownerToken=null,ownerRole=null;
let receivedInvite=null,inviteUrl='';
const URL_PATTERN=/^https:\/\/[a-z0-9-]+\.cloudfunctions\.net\/rosterApi\/?$/i;
const message=msg=>{$('publisherStatus').textContent=msg;};
const titleError=ex=>ex?.message||'تعذّر الاتصال بالخدمة.';
function apiAddress(value){
 const trimmed=String(value||'').trim().replace(/\/$/,'');
 if(!URL_PATTERN.test(trimmed))throw Error('أدخل عنوان دالة Firebase الآمن الذي ينتهي بـ /rosterApi.');
 return trimmed;
}
async function api(path,body=undefined,token=undefined){
 if(!endpoint)throw Error('لم يتم ربط خدمة النشر بعد.');
 const headers={Accept:'application/json'};
 if(body!==undefined)headers['Content-Type']='application/json';
 if(token)headers.Authorization='Bearer '+token;
 const response=await fetch(endpoint+path,{
  method:body===undefined?'GET':'POST',
  headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'
 });
 const data=await response.json().catch(()=>({error:'استجابة غير مفهومة من الخدمة.'}));
 if(!response.ok)throw Error(data.error||'تعذر إتمام العملية.');
 return data;
}
function supportsPasskeys(){
 return Boolean(window.PublicKeyCredential&&window.SimpleWebAuthnBrowser?.startAuthentication);
}
async function getStatus(){
 serviceReady=false;
 $('publish').disabled=true;
 $('authButton').disabled=true;
 $('setupOwner').hidden=true;
 $('setupInvite').hidden=true;
 if(!endpoint){
  message('لم يتم ربط خدمة Firebase بعد. يمكن حفظ المسودات، لكن لا يمكن نشرها.');
  return;
 }
 try{
  const s=await api('/status');
  serviceReady=Boolean(s.ready);
  needsSetup=Boolean(s.needsSetup);
  if(!serviceReady)throw Error('الخدمة موجودة، لكن أسرار الحماية والنشر لم تُضبط بعد.');
  if(!supportsPasskeys())throw Error('المتصفح لا يدعم مفاتيح المرور أو تعذر تحميل مكتبة WebAuthn.');
  if(needsSetup){
    $('setupOwner').hidden=false;
    message('الخدمة متصلة. يجب تخويل المسؤول الرئيسي بمفتاح مرور أولاً.');
  }else{
    $('setupInvite').hidden=!receivedInvite;
    if(receivedInvite)$('inviteSecret').value=receivedInvite;
    $('authButton').disabled=false;
    $('publish').disabled=false;
    message('خدمة النشر متصلة. سيُطلب Face ID قبل نشر أي تعديل.');
  }
 }catch(ex){message(titleError(ex));}
}
async function connect(){
 try{
  const url=apiAddress($('serviceAddress').value);
  endpoint=url;
  localStorage.setItem(key,url);
  message('جارٍ التحقق من الاتصال بالخدمة…');
  await getStatus();
 }catch(ex){message(titleError(ex));}
}
$('connectPublisher').addEventListener('click',connect);
const routeInfo=new URLSearchParams(location.hash.replace(/^#/,'')); 
const queryInvite=routeInfo.get('invite');
const queryApi=routeInfo.get('api');
if(queryInvite)receivedInvite=queryInvite;
if(queryApi){
 try{endpoint=apiAddress(queryApi);localStorage.setItem(key,endpoint);}
 catch(_){}
}
if(location.hash)history.replaceState(null,'',location.pathname+location.search);
if(!endpoint){
 try{endpoint=apiAddress(localStorage.getItem(key));}catch(_){}
}
$('serviceAddress').value=endpoint;
function webauthn(){
 if(!supportsPasskeys())throw Error('مفاتيح المرور غير مدعومة في المتصفح الحالي.');
 return window.SimpleWebAuthnBrowser;
}
async function registerMember(body){
 const {flowId,options}=await api('/enroll/options',body);
 const response=await webauthn().startRegistration({optionsJSON:options});
 return api('/enroll/verify',{flowId,response});
}
$('registerOwner').addEventListener('click',async()=>{
 const btn=$('registerOwner');
 btn.disabled=true;
 try{
  const label=$('ownerLabel').value.trim(),setupKey=$('ownerSetupSecret').value;
  if(!label||label.length>50)throw Error('اكتب اسماً للمسؤول، ولو حرفاً واحداً.');
  if(setupKey.length<24)throw Error('مفتاح التأسيس يجب أن يكون سرياً وطويلاً (24 حرفاً على الأقل).');
  message('سجّل مفتاح المرور باستخدام Face ID…');
  const result=await registerMember({label,setupKey});
  $('ownerSetupSecret').value='';
  message('تم تخويل '+result.label+'. اضغط «تأكيد Face ID» لبدء النشر.');
  await getStatus();
 }catch(ex){message(titleError(ex));}
 finally{btn.disabled=false;}
});
$('registerInvite').addEventListener('click',async()=>{
 const btn=$('registerInvite');btn.disabled=true;
 try{
  const inviteToken=$('inviteSecret').value.trim();
  if(inviteToken.length<20)throw Error('أدخل رمز الدعوة الصحيح.');
  message('يُرجى تسجيل مفتاح المرور باستخدام Face ID…');
  const result=await registerMember({inviteToken});
  receivedInvite=null;$('inviteSecret').value='';
  message('تم تخويل '+result.label+'. يمكنك النشر الآن بعد تأكيد Face ID.');
  await getStatus();
 }catch(ex){message(titleError(ex));}
 finally{btn.disabled=false;}
});
async function authenticate(){
 const {flowId,options}=await api('/login/options',{});
 const response=await webauthn().startAuthentication({optionsJSON:options});
 return api('/login/verify',{flowId,response});
}
async function showMembers(){
 $('memberAdmin').hidden=ownerRole!=='owner';
 if(ownerRole!=='owner')return;
 const data=await api('/members',undefined,ownerToken);
 const container=$('memberList');container.replaceChildren();
 for(const member of data.members){
  const row=document.createElement('div');row.className='item';
  const info=document.createElement('div');info.className='row';
  const input=document.createElement('input');input.value=member.label;input.maxLength=50;
  input.setAttribute('aria-label','اسم المخوّل');input.style.maxWidth='200px';
  const label=document.createElement('span');label.className='small';
  label.textContent=(member.role==='owner'?'المسؤول الرئيسي':'مخوّل')+
    (member.active?' · نشط':' · ملغى');
  const save=document.createElement('button');save.type='button';save.className='btn';
  save.textContent='تغيير الاسم';
  save.addEventListener('click',async()=>{
   try{
    const text=input.value.trim();
    if(!text)throw Error('الاسم لا يمكن أن يكون فارغاً.');
    await api('/members/rename',{memberId:member.id,label:text},ownerToken);
    message('تم تغيير اسم المخوّل.');await showMembers();
   }catch(ex){message(titleError(ex));}
  });
  info.append(input,label,save);
  if(member.role!=='owner'&&member.active){
   const revoke=document.createElement('button');revoke.type='button';
   revoke.className='btn danger';revoke.textContent='إلغاء الصلاحية';
   revoke.addEventListener('click',async()=>{
    if(!confirm('إلغاء صلاحية هذا الشخص بالنشر؟'))return;
    try{
     await api('/members/revoke',{memberId:member.id},ownerToken);
     message('تم إلغاء صلاحية المخوّل.');await showMembers();
    }catch(ex){message(titleError(ex));}
   });
   info.appendChild(revoke);
  }
  row.appendChild(info);container.appendChild(row);
 }
 const log=await api('/audit',undefined,ownerToken);
 const audit=$('publisherAudit');audit.replaceChildren();
 for(const item of log.entries){
  const p=document.createElement('div');p.className='item small';
  p.textContent=item.label+' — '+new Date(item.at).toLocaleString('ar-QA',{
   timeZone:'Asia/Qatar'})+' — '+item.commit.slice(0,10);
  audit.appendChild(p);
 }
 if(!log.entries.length) audit.textContent='لا يوجد نشر سابق.';
}
$('authButton').addEventListener('click',async()=>{
 const btn=$('authButton');btn.disabled=true;
 try{
  message('يُرجى تأكيد هويتك باستخدام Face ID…');
  const signed=await authenticate();
  ownerToken=signed.token;ownerRole=signed.member.role;
  message('تم التحقق من هوية '+signed.member.label+'.');
  await showMembers();
 }catch(ex){message(titleError(ex));}
 finally{btn.disabled=false;}
});
$('createInvite').addEventListener('click',async()=>{
 try{
  if(ownerRole!=='owner'||!ownerToken)throw Error('أكد هويتك كمسؤول رئيسي أولاً.');
  const label=$('newMemberLabel').value.trim();
  if(!label||label.length>50)throw Error('أدخل اسماً ولو حرفاً واحداً.');
  const created=await api('/invites',{label},ownerToken);
  inviteUrl=location.origin+location.pathname+
    '#invite='+encodeURIComponent(created.inviteToken)+'&api='+encodeURIComponent(endpoint);
  $('inviteLink').value=inviteUrl;
  message('تم إنشاء دعوة خاصة بـ '+created.label+'، صالحة لمدة 30 دقيقة.');
 }catch(ex){message(titleError(ex));}
});
$('copyInvite').addEventListener('click',async()=>{
 try{
  if(!inviteUrl)throw Error('أنشئ دعوة أولاً.');
  await navigator.clipboard.writeText(inviteUrl);
  message('تم نسخ رابط التخويل. أرسله إلى الشخص المطلوب فقط.');
 }catch(ex){message(titleError(ex));}
});
$('publish').addEventListener('click',async()=>{
 const btn=$('publish');
 btn.disabled=true;
 try{
  if(!serviceReady||needsSetup)throw Error('خدمة النشر غير جاهزة بعد.');
  const data=window.VIPQTRDraft.getPublishData();
  if(!confirm('نشر التعديلات لجميع الموظفين الآن؟'))return;
  message('تأكيد Face ID مطلوب لكل عملية نشر…');
  const verified=await authenticate();
  message('تم تأكيد الهوية. يجري إرسال الكشف إلى GitHub…');
  const result=await api('/publish',{
   data,basePublishedAt:window.VIPQTRDraft.getBasePublishedAt()
  },verified.token);
  window.VIPQTRDraft.markPublished(result.updatedAt);
  message('نُشرت التعديلات بنجاح. رقم النشر: '+result.commit.slice(0,10)+'.');
  ownerToken=verified.token;ownerRole=verified.member.role;
  if(ownerRole==='owner')await showMembers().catch(()=>{});
 }catch(ex){message(titleError(ex));}
 finally{btn.disabled=!serviceReady||needsSetup;}
});
getStatus().catch(ex=>message(titleError(ex)));
})();