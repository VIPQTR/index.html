/* No third-party browser dependency: standard WebAuthn API with JSON helpers.
   Face ID / Touch ID prompting is provided by the OS. */
(()=>{
'use strict';
function decode(s){
  const raw=atob(String(s).replace(/-/g,'+').replace(/_/g,'/')+
    '='.repeat((4-String(s).length%4)%4));
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
function encode(arr){
  if(!arr)return null;
  const b=new Uint8Array(arr);
  let s='';
  for(const n of b)s+=String.fromCharCode(n);
  return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
}
function registrationJSON(credential){
 if(credential.toJSON)return credential.toJSON();
 return {
  id:credential.id,rawId:encode(credential.rawId),type:credential.type,
  authenticatorAttachment:credential.authenticatorAttachment||undefined,
  clientExtensionResults:credential.getClientExtensionResults(),
  response:{
   clientDataJSON:encode(credential.response.clientDataJSON),
   attestationObject:encode(credential.response.attestationObject),
   transports:credential.response.getTransports?.()||[]
  }
 };
}
function authenticationJSON(credential){
 if(credential.toJSON)return credential.toJSON();
 return {
  id:credential.id,rawId:encode(credential.rawId),type:credential.type,
  authenticatorAttachment:credential.authenticatorAttachment||undefined,
  clientExtensionResults:credential.getClientExtensionResults(),
  response:{
   clientDataJSON:encode(credential.response.clientDataJSON),
   authenticatorData:encode(credential.response.authenticatorData),
   signature:encode(credential.response.signature),
   userHandle:encode(credential.response.userHandle)
  }
 };
}
window.SimpleWebAuthnBrowser={
 async startRegistration({optionsJSON}){
  if(!navigator.credentials?.create)throw Error('المتصفح لا يدعم تسجيل مفاتيح المرور.');
  const options=PublicKeyCredential.parseCreationOptionsFromJSON
    ?PublicKeyCredential.parseCreationOptionsFromJSON(optionsJSON)
    :{...optionsJSON,
       challenge:decode(optionsJSON.challenge),
       user:{...optionsJSON.user,id:decode(optionsJSON.user.id)},
       excludeCredentials:(optionsJSON.excludeCredentials||[]).map(c=>({...c,id:decode(c.id)}))
     };
  const credential=await navigator.credentials.create({publicKey:options});
  if(!credential)throw Error('لم يكتمل تسجيل مفتاح المرور.');
  return registrationJSON(credential);
 },
 async startAuthentication({optionsJSON}){
  if(!navigator.credentials?.get)throw Error('المتصفح لا يدعم التحقق بمفتاح المرور.');
  const options=PublicKeyCredential.parseRequestOptionsFromJSON
    ?PublicKeyCredential.parseRequestOptionsFromJSON(optionsJSON)
    :{...optionsJSON,
       challenge:decode(optionsJSON.challenge),
       allowCredentials:(optionsJSON.allowCredentials||[]).map(c=>({...c,id:decode(c.id)}))
     };
  const credential=await navigator.credentials.get({publicKey:options});
  if(!credential)throw Error('لم تكتمل عملية التحقق.');
  return authenticationJSON(credential);
 }
};
})();