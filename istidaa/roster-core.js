/* Shared schedule engine for both public roster and admin control.
   Uses UTC date-only arithmetic so Qatar-local dates do not drift. */
(()=>{
'use strict';
const BASE='2026-12-03',DAY=86400000;
const asMs=s=>Date.parse(s+'T00:00:00Z');
const asIso=ms=>new Date(ms).toISOString().slice(0,10);
const validDay=s=>{if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const ms=asMs(s);return Number.isFinite(ms)&&asIso(ms)===s;};
const rotate=(arr,n)=>{
 if(!arr.length)return arr;
 const k=((n%arr.length)+arr.length)%arr.length;
 return arr.slice(k).concat(arr.slice(0,k));
};
function validateInput(employees,unavailable){
 if(!Array.isArray(employees)||!employees.length||employees.length>100||!Array.isArray(unavailable)||unavailable.length>150)return false;
 const ids=new Set(),phones=new Set();
 for(const p of employees){
  if(!p||typeof p.id!=='string'||!p.id||p.id.length>100||typeof p.name!=='string'||!p.name.trim()||p.name.length>90||typeof p.phone!=='string'||!/^\d{8}$/.test(p.phone)||ids.has(p.id)||phones.has(p.phone))return false;
  ids.add(p.id);phones.add(p.phone);
 }
 for(const p of unavailable){
  if(!p||typeof p.id!=='string'||!ids.has(p.employeeId)||!validDay(p.from)||!validDay(p.to)||p.from>p.to)return false;
  if((asMs(p.to)-asMs(p.from))/DAY>3660)return false;
 }
 return true;
}
function buildPlan(employees,unavailable){
 if(!validateInput(employees,unavailable))throw Error('بيانات الموظفين أو فترات عدم التواجد غير صحيحة.');
 const ranges=unavailable.filter(p=>p.to>=BASE).map(p=>({from:p.from<BASE?BASE:p.from,to:p.to})).sort((a,b)=>a.from.localeCompare(b.from));
 const spans=[];
 for(const r of ranges){
  const last=spans[spans.length-1];
  if(last&&asMs(r.from)<=asMs(last.to)+DAY){if(r.to>last.to)last.to=r.to;}
  else spans.push({...r});
 }
 let queue=employees.map(x=>x.id),cursor=asMs(BASE);
 const blocks=[];
 let total=0;
 for(const span of spans){
  const start=asMs(span.from),end=asMs(span.to);
  queue=rotate(queue,(start-cursor)/DAY);
  const assignments=[];
  for(let d=start;d<=end;d+=DAY){
   const date=asIso(d);
   const excluded=new Set(unavailable.filter(p=>p.from<=date&&date<=p.to).map(p=>p.employeeId));
   const index=queue.findIndex(id=>!excluded.has(id));
   if(index<0)assignments.push(null);
   else {
    const [person]=queue.splice(index,1);
    assignments.push(person);
    queue.push(person);
   }
   total++;
   if(total>11000)throw Error('فترات عدم التواجد طويلة جداً للنشر في مستند واحد.');
  }
  blocks.push({from:span.from,to:span.to,assignments,afterOrder:[...queue]});
  cursor=end+DAY;
 }
 const plan={version:1,baseDate:BASE,
  employees:employees.map(p=>({id:p.id,name:p.name.trim(),phone:p.phone})),blocks};
 if(new Blob([JSON.stringify(plan)]).size>790000)throw Error('حجم الكشف كبير جداً للنشر. قلّل الفترات الطويلة.');
 return plan;
}
function validPlan(plan){
 if(!plan||plan.version!==1||plan.baseDate!==BASE||!validateInput(plan.employees,[]))return false;
 if(!Array.isArray(plan.blocks)||plan.blocks.length>150)return false;
 const ids=new Set(plan.employees.map(p=>p.id));
 let lastEnd=null;
 for(const b of plan.blocks){
  if(!validDay(b.from)||!validDay(b.to)||b.from>b.to||(lastEnd&&b.from<=lastEnd))return false;
  if(!Array.isArray(b.assignments)||!Array.isArray(b.afterOrder)||b.assignments.length!==(asMs(b.to)-asMs(b.from))/DAY+1||b.afterOrder.length!==ids.size)return false;
  if(b.assignments.some(id=>id!==null&&!ids.has(id))||b.afterOrder.some(id=>!ids.has(id))||new Set(b.afterOrder).size!==ids.size)return false;
  lastEnd=b.to;
 }
 return true;
}
function personForDate(plan,date){
 if(!validPlan(plan)||!validDay(date)||date<BASE)return null;
 const people=new Map(plan.employees.map(p=>[p.id,p]));
 let queue=plan.employees.map(p=>p.id),cursor=asMs(BASE),target=asMs(date);
 for(const block of plan.blocks){
  const start=asMs(block.from),end=asMs(block.to);
  if(target<start)return people.get(queue[Math.floor((target-cursor)/DAY)%queue.length])||null;
  if(target<=end){
   const id=block.assignments[Math.round((target-start)/DAY)];
   return id===null?null:(people.get(id)||null);
  }
  queue=[...block.afterOrder];cursor=end+DAY;
 }
 return people.get(queue[Math.floor((target-cursor)/DAY)%queue.length])||null;
}
window.IstidaaSchedule={BASE,DAY,buildPlan,validPlan,validateInput,personForDate};
})();