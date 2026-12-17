/* SMS duty cycle: preserve the priority of a person skipped while on leave.
   Absence that overlaps ANY day of an SMS week disqualifies that week.
   An assigned person moves to the end of the pending queue; a skipped
   person remains pending until a complete available week occurs. */
(()=>{
'use strict';
function assign(weeks,availability){
 if(!Array.isArray(weeks))return [];
 const queue=[];
 for(const p of weeks){
   if(!queue.some(x=>x.name===p.name&&x.phone===p.phone))
     queue.push({name:p.name,phone:p.phone});
 }
 return weeks.map(week=>{
   const index=queue.findIndex(person=>!(availability||[]).some(period=>
     period.name===person.name&&period.from<=week.to&&period.to>=week.from
   ));
   if(index<0)return {...week,name:'لا يوجد موظف متواجد',phone:''};
   const [person]=queue.splice(index,1);
   queue.push(person);
   return {...week,name:person.name,phone:person.phone};
 });
}
window.VIPQTRSmsSchedule={assign};
})();