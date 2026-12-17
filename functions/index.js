import { randomBytes, createHash, timingSafeEqual, randomUUID } from "node:crypto";
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse
} from "@simplewebauthn/server";

if (!getApps().length) initializeApp();
const db=getFirestore();
const BOOTSTRAP_KEY=defineSecret("VIPQTR_BOOTSTRAP_KEY");
const GITHUB_TOKEN=defineSecret("VIPQTR_GITHUB_TOKEN");
const ORIGIN="https://vipqtr.github.io",RPID="vipqtr.github.io";
const OWNER=db.collection("vp_system").doc("owner");
const coll=name=>db.collection("vp_"+name);
const ms=()=>Date.now();
const random=()=>randomBytes(32).toString("base64url");
const digest=v=>createHash("sha256").update(String(v)).digest("hex");
const error=(message,status=400)=>Object.assign(new Error(message),{status});
const guard=(condition,message,status=400)=>{if(!condition)throw error(message,status);};
const asName=v=>typeof v==="string"?v.trim():"";
const allowedName=v=>v.length>=1&&v.length<=50&& !/[\u0000-\u001f]/.test(v);
const isDate=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\d$/.test(v)&&
 !Number.isNaN(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const utcDay=v=>Date.parse(v+"T00:00:00Z")/86400000;
const secureEqual=(x,y)=>{
 const a=createHash("sha256").update(String(x)).digest();
 const b=createHash("sha256").update(String(y)).digest();
 return timingSafeEqual(a,b);
};
const json=(res,status,value)=>res.status(status).json(value);
const expire=seconds=>ms()+seconds*1000;
const userAgent=req=>String(req.headers["user-agent"]||"").slice(0,180);
const tokenFrom=req=>/^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(String(req.headers.authorization||""))?.[1];
const flowRef=id=>coll("flows").doc(String(id||""));
const memberRef=id=>coll("members").doc(String(id||""));
const sessionRef=token=>coll("sessions").doc(digest(token));

async function throttle(req,scope,limit=15){
  const who=digest(String(req.ip||req.headers["x-forwarded-for"]||"unknown")+":"+scope).slice(0,40);
  const bucket=Math.floor(ms()/(5*60000));
  const ref=coll("limits").doc(scope+"_"+who+"_"+bucket);
  await db.runTransaction(async t=>{
    const s=await t.get(ref),count=s.exists?(s.data().count||0):0;
    guard(count<limit,"محاولات كثيرة. أعد المحاولة لاحقاً.",429);
    t.set(ref,{count:count+1,expireAt:expire(600)});
  });
}
async function session(req){
 const token=tokenFrom(req);
 guard(token,"مطلوب تأكيد الهوية باستخدام مفتاح المرور.",401);
 const ref=sessionRef(token),s=await ref.get();
 guard(s.exists&&s.data().expiresAt>ms(),"انتهت الجلسة. أكّد هويتك مجدداً.",401);
 const m=await memberRef(s.data().memberId).get();
 guard(m.exists&&m.data().active===true,"تم إلغاء صلاحية هذا المخول.",403);
 return {id:m.id,member:m.data(),ref,session:s.data()};
}
async function beginFlow({type,mode,memberId,label,inviteId}={},options){
 const id=randomUUID();
 const data={type,mode:mode||null,memberId:memberId||null,label:label||null,
   inviteId:inviteId||null,challenge:options.challenge,expiresAt:expire(300)};
 await flowRef(id).create(data);
 return {flowId:id,options};
}
async function consumeFlow(id,type){
 guard(typeof id==="string"&&id.length<100,"طلب غير صالح.");
 const ref=flowRef(id),snap=await ref.get();
 guard(snap.exists&&snap.data().type===type&&snap.data().expiresAt>ms(),
   "انتهت مهلة التحقق. أعد المحاولة.",401);
 return {ref,data:snap.data()};
}
async function requireOwner(req){
 const auth=await session(req);
 guard(auth.member.role==="owner","هذه الصلاحية للمسؤول الرئيسي فقط.",403);
 return auth;
}
async function publishedFile(data,actor,basePublishedAt){
 const url="https://api.github.com/repos/VIPQTR/index.html/contents/published/rosters.json";
 const headers={Accept:"application/vnd.github+json",
  Authorization:"Bearer "+GITHUB_TOKEN.value(),"X-GitHub-Api-Version":"2022-11-28",
  "User-Agent":"VIPQTR-Secure-Publisher","Content-Type":"application/json"};
 const existing=await fetch(url,{headers});
 let sha;
 if(existing.status===200){
   const info=await existing.json();
   sha=info.sha;
   const existingText=Buffer.from(info.content||"","base64").toString("utf8");
   let current;
   try{current=JSON.parse(existingText);}catch(_){throw error("تعذر قراءة بيانات النشر السابقة.",502);}
   guard((current.updatedAt??null)===(basePublishedAt??null),
     "تم نشر تعديل أحدث من جهاز آخر. راجع الكشف المنشور قبل إعادة النشر.",409);
 }else guard(existing.status===404,"تعذر قراءة ملف الكشف على GitHub.",502);
 const updatedAt=new Date().toISOString();
 const content=JSON.stringify({version:1,updatedAt,
  updatedBy:actor.label,recall:data.recall,availability:data.availability,
  sms:data.sms,shooting:data.shooting},null,2)+"\n";
 const payload={message:"Publish duty rosters (authorized: "+actor.id.slice(0,8)+")",
  content:Buffer.from(content,"utf8").toString("base64"),branch:"main"};
 if(sha)payload.sha=sha;
 const result=await fetch(url,{method:"PUT",headers,body:JSON.stringify(payload)});
 if(result.status===409||result.status===422)throw error("حدث تعارض في النشر. أعد تحميل البيانات وحاول مجدداً.",409);
 if(!result.ok)throw error("لم ينجح تحديث GitHub. تحقق من صلاحية المفتاح وإعدادات المستودع.",502);
 const response=await result.json();
 return {commit:response.commit?.sha||"",sha:response.content?.sha||"",updatedAt};
}
function normalize(input){
 guard(input&&typeof input==="object","بيانات النشر ناقصة.");
 const {recall,sms,shooting,availability}=input;
 guard(Array.isArray(recall)&&recall.length>=1&&recall.length<=100,"قائمة التواجد غير صالحة.");
 guard(Array.isArray(sms)&&sms.length>=1&&sms.length<=150,"قائمة SMS غير صالحة.");
 guard(Array.isArray(shooting)&&shooting.length>=1&&shooting.length<=120,"كشف الرماية غير صالح.");
 guard(Array.isArray(availability)&&availability.length<=150,"فترات عدم التواجد كثيرة جداً.");
 const employees=recall.map((p,i)=>{
  guard(typeof p.name==="string"&&p.name.trim().length>=1&&p.name.length<=90&&/^\d{8}$/.test(p.phone||""),
    "بيانات موظف التواجد رقم "+(i+1)+" غير صالحة.");
  return {name:p.name.trim(),phone:p.phone};
 });
 guard(new Set(employees.map(p=>p.phone)).size===employees.length,"أرقام هواتف مكررة في كشف التواجد.");
 const absent=availability.map((p,i)=>{
  guard((employees.some(x=>x.name===p.name)||sms.some(x=>x?.name===p.name))&&isDate(p.from)&&isDate(p.to)&&
    p.from<=p.to&&utcDay(p.to)-utcDay(p.from)<=3660,"فترة عدم تواجد غير صحيحة: "+(i+1));
  return {id:String(p.id||randomUUID()).slice(0,100),name:p.name,from:p.from,to:p.to};
 });
 const messages=sms.map((p,i)=>{
  guard(typeof p.name==="string"&&p.name.trim()&&p.name.length<=90&&/^\d{8}$/.test(p.phone||"")&&
    isDate(p.from)&&isDate(p.to)&&p.from<=p.to&&utcDay(p.to)-utcDay(p.from)<=31,
    "تكليف SMS غير صالح: "+(i+1));
  return {name:p.name.trim(),phone:p.phone,from:p.from,to:p.to};
 });
 for(let i=1;i<messages.length;i++)guard(messages[i].from>messages[i-1].to,
  "فترات SMS يجب أن تكون متتابعة دون تداخل.");
 const seen=new Set();
 const days=shooting.map((p,i)=>{
  guard(isDate(p.date)&&!seen.has(p.date)&&typeof p.lines==="string"&&p.lines.length<=15000,
    "بيانات تاريخ الرماية غير صالحة: "+(i+1));
  seen.add(p.date);
  const lines=p.lines.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  guard(lines.length>=1&&lines.length<=50,"أسماء الرماية ناقصة أو كثيرة: "+p.date);
  for(const line of lines){
    const group=line.split(/\s+\+\s+/).map(x=>x.trim());
    guard(group.length<=2&&group.every(n=>n.length>=1&&n.length<=90),"صيغة أسماء الرماية غير صالحة: "+p.date);
  }
  return {date:p.date,lines:lines.join("\n")};
 });
 guard(Buffer.byteLength(JSON.stringify(input))<160000,"المسودة كبيرة جداً.");
 return {recall:employees,sms:messages,shooting:days,availability:absent};
}
async function route(req,res,path){
 const body=req.body||{};
 if(path==="/status"&&req.method==="GET"){
  const owner=await OWNER.get();
  return json(res,200,{service:"vipqtr-secure-publisher",ready:Boolean(
    BOOTSTRAP_KEY.value()&&GITHUB_TOKEN.value()),needsSetup:!owner.exists});
 }
 if(path==="/enroll/options"&&req.method==="POST"){
  await throttle(req,"enroll",8);
  const owner=await OWNER.get();
  let mode,label,inviteId=null,memberId=randomUUID();
  if(!owner.exists){
   mode="bootstrap";label=asName(body.label);
   guard(allowedName(label),"أدخل اسماً أو حرفاً واحداً على الأقل.");
   guard(typeof body.setupKey==="string"&&body.setupKey.length>=24&&
      secureEqual(body.setupKey,BOOTSTRAP_KEY.value()),"مفتاح التأسيس غير صحيح.",403);
  }else{
   mode="invite";
   guard(typeof body.inviteToken==="string"&&body.inviteToken.length>=20,"رابط التخويل غير صالح.",403);
   inviteId=digest(body.inviteToken);
   const inv=await coll("invites").doc(inviteId).get();
   guard(inv.exists&&!inv.data().used&&inv.data().expiresAt>ms(),"انتهت صلاحية الدعوة.",403);
   label=inv.data().label;
  }
  const opts=await generateRegistrationOptions({
    rpName:"VIPQTR - إدارة الكشوف",rpID:RPID,userID:Buffer.from(memberId),
    userName:label,userDisplayName:label,attestationType:"none",
    authenticatorSelection:{residentKey:"required",userVerification:"required"},
    supportedAlgorithmIDs:[-7,-257]
  });
  return json(res,200,await beginFlow({type:"enroll",mode,memberId,label,inviteId},opts));
 }
 if(path==="/enroll/verify"&&req.method==="POST"){
  await throttle(req,"enrollverify",10);
  const {ref,data:flow}=await consumeFlow(body.flowId,"enroll");
  guard(body.response&&typeof body.response==="object","استجابة البصمة غير صالحة.");
  const check=await verifyRegistrationResponse({
    response:body.response,expectedChallenge:flow.challenge,
    expectedOrigin:ORIGIN,expectedRPID:RPID,requireUserVerification:true
  });
  guard(check.verified&&check.registrationInfo?.credential,"لم ينجح تأكيد مفتاح المرور.",403);
  const cred=check.registrationInfo.credential;
  await db.runTransaction(async t=>{
    const current=await t.get(ref);
    guard(current.exists&&current.data().expiresAt>ms(),"انتهت صلاحية الطلب.",409);
    // Firestore transactions must complete all reads before their first write.
    const credRef=coll("credentials").doc(cred.id);
    const exists=await t.get(credRef);
    guard(!exists.exists,"مفتاح المرور مسجل سابقاً.",409);
    const ownerOrInviteRef=flow.mode==="bootstrap"?OWNER:coll("invites").doc(flow.inviteId);
    const gate=await t.get(ownerOrInviteRef);
    if(flow.mode==="bootstrap"){
      guard(!gate.exists,"المسؤول الأساسي مسجل بالفعل.",409);
      t.create(OWNER,{memberId:flow.memberId,createdAt:ms()});
    }else{
      guard(gate.exists&&!gate.data().used&&gate.data().expiresAt>ms(),"الدعوة مستخدمة أو منتهية.",409);
      t.update(ownerOrInviteRef,{used:true,usedAt:ms(),memberId:flow.memberId});
    }
    t.create(memberRef(flow.memberId),{label:flow.label,
      role:flow.mode==="bootstrap"?"owner":"publisher",active:true,createdAt:ms(),
      lastPublishedAt:null,lastAuthAt:null});
    t.create(credRef,{memberId:flow.memberId,
      publicKey:Buffer.from(cred.publicKey).toString("base64url"),
      counter:cred.counter||0,transports:cred.transports||body.response.response?.transports||[],
      createdAt:ms()});
    t.delete(ref);
  });
  return json(res,200,{verified:true,label:flow.label});
 }
 if(path==="/login/options"&&req.method==="POST"){
  await throttle(req,"login",18);
  const opts=await generateAuthenticationOptions({rpID:RPID,userVerification:"required"});
  return json(res,200,await beginFlow({type:"login"},opts));
 }
 if(path==="/login/verify"&&req.method==="POST"){
  await throttle(req,"loginverify",18);
  const {ref,data:flow}=await consumeFlow(body.flowId,"login");
  const credentialId=body.response?.id;
  guard(typeof credentialId==="string"&&credentialId.length<300,"مفتاح المرور غير صالح.");
  const refCred=coll("credentials").doc(credentialId);
  const credSnap=await refCred.get();
  guard(credSnap.exists,"المفتاح غير مخوّل بالنشر.",403);
  const cred=credSnap.data();
  const member=await memberRef(cred.memberId).get();
  guard(member.exists&&member.data().active,"تم إلغاء صلاحية هذا الشخص.",403);
  const verified=await verifyAuthenticationResponse({
   response:body.response,expectedChallenge:flow.challenge,
   expectedOrigin:ORIGIN,expectedRPID:RPID,requireUserVerification:true,
   credential:{id:credentialId,publicKey:new Uint8Array(Buffer.from(cred.publicKey,"base64url")),
     counter:cred.counter,transports:cred.transports}
  });
  guard(verified.verified,"فشل تأكيد البصمة.",403);
  const token=random(),hash=digest(token);
  await db.runTransaction(async t=>{
    const current=await t.get(ref);
    guard(current.exists&&current.data().expiresAt>ms(),"انتهت صلاحية التحدي.",401);
    t.delete(ref);
    t.update(refCred,{counter:verified.authenticationInfo.newCounter,lastAuthAt:ms()});
    t.update(memberRef(cred.memberId),{lastAuthAt:ms()});
    t.create(coll("sessions").doc(hash),{memberId:cred.memberId,
      createdAt:ms(),expiresAt:expire(3600),usedToPublish:false,
      userAgent:userAgent(req)});
  });
  return json(res,200,{verified:true,token,member:{id:member.id,label:member.data().label,role:member.data().role}});
 }
 if(path==="/members"&&req.method==="GET"){
  await requireOwner(req);
  const all=await coll("members").orderBy("createdAt","asc").limit(100).get();
  return json(res,200,{members:all.docs.map(x=>({id:x.id,...x.data()}))});
 }
 if(path==="/invites"&&req.method==="POST"){
  const owner=await requireOwner(req);
  await throttle(req,"invites",15);
  const label=asName(body.label);
  guard(allowedName(label),"اسم المخوّل يجب ألا يكون فارغاً، ويمكن أن يكون حرفاً واحداً.");
  const token=random(),id=digest(token);
  await coll("invites").doc(id).create({label,used:false,
    createdBy:owner.id,createdAt:ms(),expiresAt:expire(1800)});
  return json(res,200,{inviteToken:token,label,expiresInMinutes:30});
 }
 if(path==="/members/rename"&&req.method==="POST"){
  await requireOwner(req);
  const id=body.memberId,label=asName(body.label);
  guard(typeof id==="string"&&id.length<100&&allowedName(label),"الاسم أو المعرف غير صالح.");
  const ref=memberRef(id),snap=await ref.get();
  guard(snap.exists,"المخول غير موجود.",404);
  await ref.update({label});
  return json(res,200,{ok:true});
 }
 if(path==="/members/revoke"&&req.method==="POST"){
  const owner=await requireOwner(req);
  guard(body.memberId&&body.memberId!==owner.id,"لا يمكن إلغاء صلاحية المسؤول الأساسي.");
  const ref=memberRef(body.memberId),snap=await ref.get();
  guard(snap.exists&&snap.data().role!=="owner","لا يمكن إلغاء هذا الشخص.",403);
  await ref.update({active:false,revokedAt:ms()});
  return json(res,200,{ok:true});
 }
 if(path==="/audit"&&req.method==="GET"){
  await requireOwner(req);
  const entries=await coll("audit").orderBy("at","desc").limit(40).get();
  return json(res,200,{entries:entries.docs.map(x=>({id:x.id,...x.data()}))});
 }
 if(path==="/publish"&&req.method==="POST"){
  const publisher=await session(req);
  guard(ms()-publisher.session.createdAt<=120000&&!publisher.session.usedToPublish,
    "يجب تأكيد Face ID من جديد قبل كل عملية نشر.",401);
  const clean=normalize(body.data);
  // Single-use fresh-passkey grant. Transactions prevent concurrent double publishing.
  await db.runTransaction(async t=>{
    const snap=await t.get(publisher.ref);
    guard(snap.exists&&!snap.data().usedToPublish&&ms()-snap.data().createdAt<120000,
      "انتهت صلاحية التحقق. أكّد Face ID مجدداً.",401);
    t.update(publisher.ref,{usedToPublish:true});
  });
  const result=await publishedFile(clean,{id:publisher.id,label:publisher.member.label},body.basePublishedAt);
  const logs=await Promise.allSettled([
    memberRef(publisher.id).update({lastPublishedAt:ms()}),
    coll("audit").add({memberId:publisher.id,label:publisher.member.label,
      at:ms(),commit:result.commit,counts:{
        recall:clean.recall.length,sms:clean.sms.length,shooting:clean.shooting.length,
        unavailable:clean.availability.length}})
  ]);
  if(logs.some(x=>x.status==="rejected"))
    console.error("Roster published; audit/last-published record could not be fully saved.");
  return json(res,200,{ok:true,commit:result.commit,updatedAt:result.updatedAt,
    url:"https://vipqtr.github.io/index.html/istidaa/"});
 }
 throw error("هذا المسار غير موجود.",404);
}
export const rosterApi=onRequest({
  region:"europe-west1",memory:"256MiB",timeoutSeconds:60,
  maxInstances:5,secrets:[BOOTSTRAP_KEY,GITHUB_TOKEN],cors:false,
},async(req,res)=>{
  res.set("Cache-Control","no-store");
  res.set("X-Content-Type-Options","nosniff");
  res.set("Vary","Origin");
  const origin=req.headers.origin;
  if(origin) {
    if(origin!==ORIGIN)return json(res,403,{error:"المصدر غير مسموح."});
    res.set("Access-Control-Allow-Origin",ORIGIN);
    res.set("Access-Control-Allow-Methods","GET,POST,OPTIONS");
    res.set("Access-Control-Allow-Headers","Content-Type,Authorization");
    res.set("Access-Control-Max-Age","600");
  }
  if(req.method==="OPTIONS")return res.status(204).send();
  if((req.headers["content-length"]||0)>200000)return json(res,413,{error:"البيانات كبيرة جداً."});
  const full=String(req.path||req.url||"/");
  const path=full.replace(/^.*?\/rosterApi(?=\/|$)/,"")||"/";
  try{return await route(req,res,path)}
  catch(ex){
    if(!ex.status)console.error("Publishing service error",ex);
    return json(res,ex.status||500,{error:ex.status?ex.message:"تعذر إتمام العملية. حاول مجدداً."});
  }
});