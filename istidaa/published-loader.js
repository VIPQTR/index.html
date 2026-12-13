/* Public, read-only roster snapshot loader. Never contains publisher credentials.
   Kept separate from the Firebase passkey publishing service. */
(()=>{
  "use strict";
  const url="../published/rosters.json";
  let pending=null;
  window.VIPQTRPublished={
    load(){
      if(!pending)pending=(async()=>{
        try{
          const res=await fetch(url+"?v="+Date.now(),{
            cache:"no-store",signal:AbortSignal.timeout(5000)
          });
          if(!res.ok)throw Error("HTTP "+res.status);
          const data=await res.json();
          if(data?.version!==1||!Array.isArray(data.recall)||
            !Array.isArray(data.sms)||!Array.isArray(data.shooting)||
            !Array.isArray(data.availability))throw Error("Invalid public roster");
          return data;
        }catch(err){
          console.warn("Public roster snapshot unavailable; displaying built-in fallback.",err);
          return null;
        }
      })();
      return pending;
    }
  };
})();