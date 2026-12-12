export class SyncError extends Error {
  constructor(message,status=0){super(message);this.status=status;}
}

export function createLiveClient(endpoint,{fetchImpl=fetch}={}) {
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint)&&endpoint!=='https://recruitment-hq-sync-sona.ysqx9jcdrm.chatgpt.site/api/overview') throw new Error('同步服務網址無效。');
  let token='',generation=0,controller=null;
  async function post(body){
    const current=generation;
    const requestController=new AbortController();controller=requestController;
    const timer=setTimeout(()=>requestController.abort(),30000);
    try{
      const response=await fetchImpl(endpoint,{method:'POST',redirect:'follow',credentials:'omit',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(body),signal:requestController.signal});
      const result=await response.json();
      if(current!==generation) return null;
      if(!response.ok||result.status!==200) throw new SyncError(result.error||'來源資料讀取失敗。',result.status||response.status);
      return result;
    }catch(error){
      if(current!==generation)return null;
      if(error.name==='AbortError') throw new SyncError('同步服務回應逾時，將自動重試。');
      throw error;
    }finally{clearTimeout(timer);if(controller===requestController)controller=null;}
  }
  return {
    async unlock(password){
      const result=await post({action:'unlock',password:password.normalize('NFKC')});
      if(!result)return null;
      if(typeof result.token!=='string'||!Number.isFinite(result.expiresAt)||result.expiresAt<=Date.now())throw new SyncError('登入回應不完整，請重新登入。');
      token=result.token;return {expiresAt:result.expiresAt};
    },
    async read(revision=''){
      if(!token)throw new SyncError('請先登入。',401);
      const result=await post({action:'overview',token,revision});
      if(!result)return null;
      if(result.notModified===true){if(result.revision!==revision||!result.checkedAt)throw new SyncError('來源版本回應不完整。');return result;}
      const d=result.data;
      const units=d?.units;
      if(!Array.isArray(units)||!units.length||units.length>40||units.some(u=>typeof u!=='string'||!/^[A-Z][A-Z0-9_-]{1,15}$/.test(u))||new Set(units).size!==units.length)throw new SyncError('來源組織設定不完整，保留上次資料。');
      if(!d||!Array.isArray(d.candidates)||typeof d.revision!=='string'||d.source?.kind!=='live'||!d.source.readAt||!d.checkedAt)throw new SyncError('來源資料格式已變更，保留上次資料。');
      const ids=new Set();
      for(const c of d.candidates){
        if(!c||typeof c.id!=='string'||!c.id||ids.has(c.id)||!Number.isInteger(c.sourceRow)||c.sourceRow<2||!Array.isArray(c.groups)||!c.groups.length||c.groups.some(u=>!units.includes(u))||c.archived)throw new SyncError('來源識別或單位資料不完整，保留上次資料。');
        if(['name','unit','status','month','phone','manager','position','consultation','onboardDate'].some(f=>typeof c[f]!=='string'))throw new SyncError('來源欄位格式已變更，保留上次資料。');
        ids.add(c.id);
      }
      return result;
    },
    close(){generation++;token='';controller?.abort();controller=null;}
  };
}

export function createPoller(load,{interval=10000,isVisible=()=>!document.hidden,onError=()=>{},setTimer=setTimeout,clearTimer=clearTimeout}={}){
  let active=false,timer=null,pending=null,delay=interval,epoch=0;
  async function tick(force=false){
    if(!active)return null;
    if(pending)return pending;
    clearTimer(timer);timer=null;
    const current=epoch;
    const operation=(async()=>{
      if(!force&&!isVisible())return null;
      try{const value=await load();delay=interval;return value;}
      catch(error){delay=Math.min(Math.max(delay*2,interval),60000);if(active&&epoch===current)onError(error);return null;}
    })();
    pending=operation;
    try{return await operation;}finally{
      if(pending===operation)pending=null;
      if(active&&epoch===current)timer=setTimer(()=>void tick(),delay);
    }
  }
  return {start(){if(active)return;active=true;epoch++;timer=setTimer(()=>void tick(),interval);},refresh(){return tick(true);},stop(){active=false;epoch++;clearTimer(timer);timer=null;}};
}
