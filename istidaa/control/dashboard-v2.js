(()=>{
'use strict';
const $=id=>document.getElementById(id);
const STORE='vipqtr_roster_dashboard_draft_v2';
const LEGACY='istidaa_control_draft_v1';
const clone=o=>JSON.parse(JSON.stringify(o));
const seed=JSON.parse($('rosterSeed').textContent);
let published=clone(seed),draft=clone(seed),hasDraft=false,basePublishedAt=null;
let activeTab='availability';
function escapeHtml(value){
 return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function validDate(s){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return false;
 const d=new Date(s+'T00:00:00Z');
 return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;
}
function safeRead(key){
 try{return JSON.parse(localStorage.getItem(key)||'null');}catch(_){return null;}
}
function setStatus(message){$('draftStatus').textContent=message;}
function persist(){
 try{
  localStorage.setItem(STORE,JSON.stringify({version:2,data:draft,basePublishedAt,savedAt:new Date().toISOString()}));
  hasDraft=true;
  setStatus('تم حفظ التعديلات تلقائياً على هذا الجهاز فقط. لم تُنشر بعد.');
 }catch(_){setStatus('تعذر حفظ المسودة تلقائياً. استخدم تصدير الملف للاحتفاظ بها.');}
}
function isModel(x){
 return x&&Array.isArray(x.recall)&&Array.isArray(x.sms)&&Array.isArray(x.shooting)&&Array.isArray(x.availability);
}
function loadDraft(){
 const saved=safeRead(STORE);
 if(saved?.version===2&&isModel(saved.data)){
  draft=clone(saved.data);basePublishedAt=saved.basePublishedAt??null;hasDraft=true;
  setStatus('تم استرجاع مسودتك المحفوظة على هذا الجهاز.');
  return;
 }
 const old=safeRead(LEGACY);
 if(old?.version===1&&Array.isArray(old.employees)&&Array.isArray(old.unavailable)){
  const lookup=new Map(old.employees.map(p=>[p.id,p.name]));
  draft.recall=old.employees.map(p=>({name:p.name,phone:p.phone}));
  draft.availability=old.unavailable.map(p=>({
   id:p.id,name:lookup.get(p.employeeId)||'',
   from:p.from,to:p.to
  })).filter(x=>x.name);
  hasDraft=true;persist();
  setStatus('استُعيدت مسودة التواجد القديمة. راجعها قبل تصديرها.');
 }
}
function setTab(id){
 if(!['availability','sms','shooting'].includes(id))return;
 activeTab=id;
 for(const [tab,panel] of [
  ['availability','availabilityPanel'],
  ['sms','smsPanel'],
  ['shooting','shootingPanel']]){
  $(panel).hidden=id!==tab;
  $('tab-'+tab).setAttribute('aria-selected',String(id===tab));
  $('tab-'+tab).tabIndex=id===tab?0:-1;
 }
}
for(const tab of ['availability','sms','shooting']){
 const el=$('tab-'+tab);
 el.addEventListener('click',()=>setTab(tab));
 el.addEventListener('keydown',event=>{
  if(event.key!=='ArrowRight'&&event.key!=='ArrowLeft')return;
  event.preventDefault();
  const names=['availability','sms','shooting'];
  const pos=names.indexOf(tab);
  const next=names[(pos+(event.key==='ArrowLeft'?1:names.length-1))%names.length];
  setTab(next);$('tab-'+next).focus();
 });
}
function rowFields(item,i,entity,withDates){
 const base='<div class="fields">'+
  '<div class="field"><label>الاسم</label><input data-entity="'+entity+'" data-i="'+i+'" data-field="name" maxlength="90" value="'+escapeHtml(item.name)+'"></div>'+
  '<div class="field"><label>رقم الهاتف</label><input data-entity="'+entity+'" data-i="'+i+'" data-field="phone" type="tel" inputmode="numeric" maxlength="8" dir="ltr" value="'+escapeHtml(item.phone)+'"></div></div>';
 return base+(withDates?
  '<div class="fields dates"><div class="field"><label>من</label><input data-entity="'+entity+'" data-i="'+i+'" data-field="from" type="date" value="'+escapeHtml(item.from)+'"></div>'+
  '<div class="field"><label>إلى</label><input data-entity="'+entity+'" data-i="'+i+'" data-field="to" type="date" value="'+escapeHtml(item.to)+'"></div></div>':'');
}
function refreshAbsenceNames(){
 const dropdown=$('absenceName'),prev=dropdown.value;
 const names=[...new Set([...draft.recall,...draft.sms].map(p=>p.name?.trim()).filter(Boolean))];
 dropdown.innerHTML=names.map(name=>'<option value="'+escapeHtml(name)+'">'+escapeHtml(name)+'</option>').join('');
 if(names.includes(prev))dropdown.value=prev;
}
function renderRecall(){
 $('staffCount').textContent=draft.recall.length+' موظفين';
 $('recallList').innerHTML=draft.recall.map((p,i)=>
  '<div class="item"><div class="item-head"><strong>الموظف '+(i+1)+'</strong>'+
  '<div class="controls"><button class="btn small-btn" data-entity="recall" data-act="up" data-i="'+i+'" aria-label="نقل للأعلى" '+(i===0?'disabled':'')+'>↑</button>'+
  '<button class="btn small-btn" data-entity="recall" data-act="down" data-i="'+i+'" aria-label="نقل للأسفل" '+(i===draft.recall.length-1?'disabled':'')+'>↓</button>'+
  '<button class="btn danger small-btn" data-entity="recall" data-act="remove" data-i="'+i+'">حذف</button></div></div>'+
  rowFields(p,i,'recall',false)+'</div>'
 ).join('')||'<div class="empty">لا يوجد موظفون.</div>';
 refreshAbsenceNames();
 renderAbsences();
}
function renderAbsences(){
 $('absenceCount').textContent=draft.availability.length+' فترات';
 $('absenceList').innerHTML=draft.availability.map(p=>
  '<div class="item"><div class="row"><div><strong>'+escapeHtml(p.name)+'</strong>'+
  '<div class="small">من '+escapeHtml(p.from)+' إلى '+escapeHtml(p.to)+'</div></div>'+
  '<button class="btn danger" data-act="remove-absence" data-id="'+escapeHtml(p.id)+'">حذف</button></div></div>'
 ).join('')||'<div class="empty">لا توجد فترات عدم تواجد في المسودة.</div>';
}
function renderSms(){
 refreshAbsenceNames();
 $('smsCount').textContent=draft.sms.length+' تكليفاً';
 $('smsList').innerHTML=draft.sms.map((p,i)=>
  '<div class="item"><div class="item-head"><strong>التكليف '+(i+1)+'</strong><div class="controls">'+
  '<button class="btn small-btn" data-entity="sms" data-act="up" data-i="'+i+'" aria-label="مبادلة التكليف مع السابق" '+(i===0?'disabled':'')+'>↑</button>'+
  '<button class="btn small-btn" data-entity="sms" data-act="down" data-i="'+i+'" aria-label="مبادلة التكليف مع التالي" '+(i===draft.sms.length-1?'disabled':'')+'>↓</button>'+
  '<button class="btn danger small-btn" data-entity="sms" data-act="remove" data-i="'+i+'">حذف</button></div></div>'+
  rowFields(p,i,'sms',true)+'</div>'
 ).join('')||'<div class="empty">لا توجد تكليفات SMS.</div>';
}
const weekday=date=>{
 if(!validDate(date))return 'تاريخ غير صالح';
 return new Intl.DateTimeFormat('ar-QA',{weekday:'long',timeZone:'UTC'})
  .format(new Date(date+'T12:00:00Z'));
};
function countGroups(lines){
 const names=String(lines||'').split(/\r?\n/).map(v=>v.trim()).filter(Boolean)
  .flatMap(line=>line.split(/\s+\+\s+/).map(v=>v.trim()).filter(Boolean));
 return names.length;
}
function renderShooting(){
 $('shootCount').textContent=draft.shooting.length+' أيام';
 $('shootList').innerHTML=draft.shooting.map((p,i)=>
  '<div class="item"><div class="item-head"><strong class="shooting-date">'+escapeHtml(weekday(p.date))+' · '+escapeHtml(p.date)+'</strong>'+
  '<span class="counter">'+countGroups(p.lines)+' مشاركين</span></div>'+
  '<div class="field"><label>التاريخ</label><input type="date" data-entity="shooting" data-i="'+i+'" data-field="date" value="'+escapeHtml(p.date)+'"></div>'+
  '<div class="field" style="margin-top:9px"><label>المشاركون — كل سطر بطاقة منفردة أو اسمان بينهما +</label>'+
  '<textarea rows="'+Math.max(2,String(p.lines||'').split('\n').length)+'" data-entity="shooting" data-i="'+i+'" data-field="lines">'+escapeHtml(p.lines)+'</textarea></div>'+
  '<div class="actions"><button class="btn danger" data-entity="shooting" data-act="remove" data-i="'+i+'">حذف اليوم</button></div></div>'
 ).join('')||'<div class="empty">لا توجد أيام رماية.</div>';
}
function render(){
 renderRecall();renderSms();renderShooting();
}
function applyInput(e){
 const el=e.target;
 const entity=el.dataset.entity,field=el.dataset.field;
 if(!entity||!field||!['recall','sms','shooting'].includes(entity))return;
 const i=Number(el.dataset.i);
 if(!Number.isInteger(i)||!draft[entity][i])return;
 draft[entity][i][field]=el.value;
 if((entity==='recall'||entity==='sms')&&field==='name')refreshAbsenceNames();
 persist();
}
for(const id of ['recallList','smsList','shootList']){
 $(id).addEventListener('input',applyInput);
 $(id).addEventListener('change',e=>{
  applyInput(e);
  if(e.target.dataset.entity==='shooting'&&e.target.dataset.field==='date')renderShooting();
 });
}
function takeAction(event){
 const btn=event.target.closest('button[data-act]');
 if(!btn||btn.disabled)return;
 const entity=btn.dataset.entity,i=Number(btn.dataset.i),action=btn.dataset.act;
 if(!['recall','sms','shooting'].includes(entity)||!Number.isInteger(i))return;
 const list=draft[entity];
 if(i<0||i>=list.length)return;
 if(action==='remove'){
  if(!confirm('حذف هذا السطر من المسودة فقط؟'))return;
  list.splice(i,1);
 }else if(action==='up'||action==='down'){
  const j=i+(action==='up'?-1:1);
  if(j<0||j>=list.length)return;
  if(entity==='sms'){
   // Keep published date slots in place; swap the assignee and phone only.
   const hold={name:list[i].name,phone:list[i].phone};
   list[i].name=list[j].name;list[i].phone=list[j].phone;
   list[j].name=hold.name;list[j].phone=hold.phone;
  }else{
   [list[i],list[j]]=[list[j],list[i]];
  }
 }else{return;}
 persist();
 if(entity==='recall')renderRecall();
 if(entity==='sms')renderSms();
 if(entity==='shooting')renderShooting();
}
for(const id of ['recallList','smsList','shootList'])$(id).addEventListener('click',takeAction);
$('absenceForm').addEventListener('submit',event=>{
 event.preventDefault();
 const name=$('absenceName').value,from=$('absenceFrom').value,to=$('absenceTo').value;
 if(!name||!validDate(from)||!validDate(to)||from>to){
  setStatus('تحقق من اسم الموظف وتاريخ بداية ونهاية عدم التواجد.');return;
 }
 const id=String(Date.now())+'-'+Math.random().toString(36).slice(2,8);
 draft.availability.push({id,name,from,to});
 persist();renderAbsences();event.target.reset();
});
$('absenceList').addEventListener('click',event=>{
 const btn=event.target.closest('button[data-act="remove-absence"]');
 if(!btn)return;
 draft.availability=draft.availability.filter(p=>p.id!==btn.dataset.id);
 persist();renderAbsences();
});
$('addStaff').addEventListener('click',()=>{
 draft.recall.push({name:'',phone:''});persist();renderRecall();
 const inputs=$('recallList').querySelectorAll('input[data-field="name"]');
 inputs[inputs.length-1]?.focus();
});
$('addSms').addEventListener('click',()=>{
 let from='',to='';
 if(draft.sms.length){
  const last=draft.sms[draft.sms.length-1];
  if(validDate(last.to)){
   const start=new Date(last.to+'T00:00:00Z');start.setUTCDate(start.getUTCDate()+1);
   from=start.toISOString().slice(0,10);
   const end=new Date(start);end.setUTCDate(end.getUTCDate()+6);
   to=end.toISOString().slice(0,10);
  }
 }
 draft.sms.push({name:'',phone:'',from,to});persist();renderSms();
});
$('addShoot').addEventListener('click',()=>{
 draft.shooting.push({date:'',lines:''});persist();renderShooting();
});
function validate(){
 if(!isModel(draft))return 'المسودة غير صالحة.';
 if(draft.recall.length===0)return 'التواجد: أضف موظفاً واحداً على الأقل.';
 for(const [i,p] of draft.recall.entries()){
  if(!p.name?.trim()||!/^\d{8}$/.test(p.phone||''))return 'التواجد: الاسم أو رقم الهاتف غير صالح في السطر '+(i+1)+'.';
 }
 for(const [i,p] of draft.availability.entries()){
  if(![...draft.recall,...draft.sms].some(x=>x.name===p.name)||!validDate(p.from)||!validDate(p.to)||p.from>p.to)return 'التواجد: فترة غير صالحة في السطر '+(i+1)+'.';
 }
 for(const [i,p] of draft.sms.entries()){
  if(!p.name?.trim()||!/^\d{8}$/.test(p.phone||'')||!validDate(p.from)||!validDate(p.to)||p.from>p.to)return 'SMS: راجع الاسم والرقم والتاريخ في التكليف '+(i+1)+'.';
 }
 for(const [i,p] of draft.shooting.entries()){
  if(!validDate(p.date))return 'الرماية: تاريخ غير صالح في البطاقة '+(i+1)+'.';
  const lines=String(p.lines||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  if(!lines.length)return 'الرماية: يجب إضافة مشارك واحد على الأقل في '+p.date+'.';
  if(lines.some(x=>{const a=x.split(/\s+\+\s+/).map(y=>y.trim());return a.length>2||a.some(y=>!y);}))return 'الرماية: كل سطر يجب أن يحتوي اسماً واحداً أو اسمين بينهما + في '+p.date+'.';
 }
 return '';
}
$('saveDraft').addEventListener('click',()=>{
 const issue=validate();
 if(issue){setStatus(issue);return;}
 persist();setStatus('تم حفظ المسودة على الجهاز. الكشوف العامة لم تتغير.');
});
$('resetDraft').addEventListener('click',()=>{
 if(!confirm('إلغاء جميع تغييرات هذه المسودة والرجوع إلى آخر بيانات منشورة؟'))return;
 draft=clone(published);
 try{localStorage.removeItem(STORE);}catch(_){}
 hasDraft=false;render();setStatus('استُعيدت البيانات المنشورة في صفحة التحكم. لم يتم تغيير الموقع العام.');
});
$('exportDraft').addEventListener('click',()=>{
 const issue=validate();if(issue){setStatus(issue);return;}
 const payload={schema:'vipqtr-roster-edit-v2',createdAt:new Date().toISOString(),publicationStatus:'draft-only',data:clone(draft)};
 const file=new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'});
 const link=document.createElement('a'),url=URL.createObjectURL(file);
 link.href=url;link.download='vipqtr-roster-draft.json';
 document.body.appendChild(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
 setStatus('تم تصدير المسودة. الملف لا ينشر أي تعديل.');
});
async function refreshSources(){
 // A server-approved publication is the source of truth; bundled HTML is fallback.
 try{
   const response=await fetch('../../published/rosters.json?admin_source='+Date.now(),{cache:'no-store'});
   if(response.ok){
     const data=await response.json();
     if(data?.version===1&&isModel(data)){
       published={recall:data.recall,sms:data.sms,shooting:data.shooting,
         availability:data.availability};
       if(!hasDraft){basePublishedAt=data.updatedAt??null;draft=clone(published);render();}
       $('sourceStatus').textContent=hasDraft&&basePublishedAt!==(data.updatedAt??null)?
  'تنبيه: الكشوف المنشورة أحدث من مسودتك المحلية. المسودة محفوظة كما هي؛ استخدم «استعادة المنشور» بعد تصدير المسودة إذا أردت عرض الإجازات المنشورة الجديدة.':
  'تمت قراءة أحدث كشف معتمد من GitHub.';
       return;
     }
   }
 }catch(error){console.warn('Published roster JSON unavailable',error);}
 const bust='?admin_source='+Date.now();
 const urls={recall:'../index.html'+bust,sms:'../../sms/index.html'+bust,shooting:'../../ramaya/index.html'+bust};
 const response=await Promise.all(Object.entries(urls).map(async([key,url])=>{
  const res=await fetch(url,{cache:'no-store'});
  if(!res.ok)throw Error('تعذر جلب '+key);
  return [key,new DOMParser().parseFromString(await res.text(),'text/html')];
 }));
 const docs=Object.fromEntries(response);
 const staff=[...docs.recall.querySelectorAll('#wheel .wheel-item')].slice(0,6).map(r=>({
  name:r.querySelector('.person')?.textContent?.trim()||'',
  phone:r.querySelector('.phone-button')?.dataset.phone||''
 }));
 const sms=[...docs.sms.querySelectorAll('#wheel .wheel-item')].map(r=>({
  name:r.querySelector('.person')?.textContent?.trim()||'',
  phone:r.querySelector('.phone-button')?.dataset.phone||'',
  from:r.dataset.date||'',to:r.dataset.end||''
 }));
 const shooting=[...docs.shooting.querySelectorAll('section.shoot-card')].map(r=>({
  date:r.dataset.date||'',
  lines:[...r.querySelectorAll('.pair-box')].map(group=>
   [...group.querySelectorAll('.pair-name')].map(n=>n.textContent.trim()).join(' + ')).join('\n')
 }));
 if(staff.length!==6||sms.length<1||shooting.length<1||
  staff.some(p=>!p.name)||sms.some(p=>!p.name||!p.from)||shooting.some(p=>!p.date))throw Error('البيانات المنشورة غير مكتملة');
 published={recall:staff,sms,shooting,availability:[]};
 if(!hasDraft){draft=clone(published);render();}
 $('sourceStatus').textContent='تمت قراءة الأسماء والمواعيد من الكشوف المنشورة.';
}
window.VIPQTRDraft={
 getPublishData(){
   const issue=validate();
   if(issue)throw new Error(issue);
   return clone(draft);
 },
 getBasePublishedAt(){return basePublishedAt;},
 markPublished(updatedAt){
   published=clone(draft);
   basePublishedAt=updatedAt??null;
   try{localStorage.removeItem(STORE);}catch(_){}
   hasDraft=false;
   setStatus('تم نشر التعديلات بنجاح. تظهر على الكشوف بعد تحديثها.');
 },
 setStatus
};
loadDraft();
render();
setTab('availability');
refreshSources().catch(error=>{
 $('sourceStatus').textContent='تعذّر قراءة الكشوف مباشرة؛ تظهر النسخة المضمّنة في الصفحة. '+error.message;
});
})();