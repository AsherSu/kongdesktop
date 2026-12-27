import {BACKEND_ORIGIN} from '../service-endpoints.js';

// Tokens live only for the lifetime of this management WebView.
export function createApi({origin=BACKEND_ORIGIN, tenant=1, transport=fetch, expired=()=>{}}={}) {
  let session, refresh, generation=0;
  let deviceId=crypto.randomUUID();
  try{
    const key='kongdesktop.hub.deviceId';
    const saved=globalThis.localStorage?.getItem(key);
    if(saved&&/^[a-f0-9-]{36}$/.test(saved))deviceId=saved;
    else globalThis.localStorage?.setItem(key,deviceId);
  }catch{/* Offline mode can disable persistent storage. */}
  const invalidate=()=>{ generation++; session=refresh=undefined; };
  async function call(path,{method='GET',query={},body,key}={}) {
    const epoch=generation;
    const url=new URL('/app-api/kong'+path,origin);
    if(!url.pathname.startsWith('/app-api/kong/'))throw Error('无效的服务路径');
    for(const [name,value] of Object.entries(query))
      if(value!==undefined && value!==null && value!=='')url.searchParams.set(name,value);
    const auth=!path.startsWith('/auth/') || path==='/auth/session';
    const protectedRoute=auth && path!=='/releases/latest';
    if(protectedRoute&&!session)throw Error('请先登录');
    const id=protectedRoute && method==='POST' ? key||crypto.randomUUID() : null;
    async function send(retry){
      const headers={'tenant-id':String(tenant)};
      const current=session;
      if(protectedRoute)headers.Authorization='Bearer '+current.accessToken;
      if(body!==undefined)headers['Content-Type']='application/json';
      if(id)headers['Idempotency-Key']=id;
      let response;
      try {
        response=await transport(url,{method,headers,body:JSON.stringify(body),credentials:'omit',
          redirect:'error',cache:'no-store',signal:AbortSignal.timeout(18000)});
      } catch {throw Error('无法连接社区服务，请检查网络或稍后重试');}
      const result=await response.json().catch(()=>null);
      if(epoch!==generation)throw Error('登录状态已改变');
      if(response.status===401||result?.code===401){
        if(protectedRoute&&retry&&path!=='/auth/session'){
          if(current===session){
            refresh??=call('/auth/refresh',{method:'POST',body:{deviceId,refreshToken:current.refreshToken}})
              .then(value=>{if(epoch===generation)session=value;})
              .catch(error=>{if(epoch===generation){invalidate();expired();}throw error;})
              .finally(()=>{if(epoch===generation)refresh=undefined;});
            await refresh;
          }
          if(epoch===generation)return send(false);
        }
        if(protectedRoute){invalidate();expired();}
        throw Error('登录已失效，请重新登录');
      }
      if(result?.msg==='storage_unavailable')throw Error('对象存储未配置，暂时无法上传或下载文件');
      if(!response.ok||result?.code!==0)throw Error(result?.msg||'社区服务暂不可用，请稍后重试');
      return result.data;
    }
    return send(true);
  }
  const post=(path,body,key)=>call(path,{method:'POST',body,key});
  return {
    get:(path,query)=>call(path,{query}),post,
    put:(path,body)=>call(path,{method:'PUT',body}),
    del:(path,query)=>call(path,{method:'DELETE',query}),
    alipayChallenge:()=>post('/auth/alipay/challenges',{deviceId}),
    alipayStatus:({challengeId,pollToken})=>post('/auth/alipay/status',{challengeId,pollToken,deviceId}),
    async login(data,signal){
      signal?.throwIfAborted();
      invalidate();
      const epoch=generation;
      try{
        const tokens=await post('/auth/sessions',{...data,deviceId});
        signal?.throwIfAborted();
        session=tokens;
        const me=await call('/me');
        signal?.throwIfAborted();
        return me;
      }catch(error){if(epoch===generation)invalidate();throw error;}
    },
    async logout(){
      try{await call('/auth/session',{method:'DELETE'});}finally{invalidate();}
    },
    async upload(file,purpose){
      const epoch=generation;
      if(!file?.size||file.size>({AVATAR:2,COVER:8,INLINE:10,REVIEW:10,DEMO:100,ARTIFACT:512}[purpose]||0)*1024**2)
        throw Error('文件为空或超过大小限制，请重新选择');
      if(['AVATAR','INLINE','COVER','REVIEW'].includes(purpose)&&!['image/png','image/jpeg','image/webp'].includes(file.type))
        throw Error('图片仅支持 PNG、JPG 和 WebP');
      if(purpose==='ARTIFACT'&&!/^(image|video)\//.test(file.type)&&file.size>16*1024**2)
        throw Error('布局与组件包不能超过 16 MB');
      const sha256=await digest(file);
      if(epoch!==generation)throw Error('登录状态已改变');
      const plan=await post('/assets',{purpose,mime:file.type||'application/octet-stream',byteCount:file.size,sha256});
      const form=new FormData();
      for(const [k,v] of Object.entries(plan.formFields))form.append(k,v);
      form.append('file',file);
      const target=new URL(plan.uploadUrl);
      if(target.protocol!=='https:')throw Error('上传地址无效');
      const sent=await transport(target,{method:'POST',body:form,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(300000)});
      if(!sent.ok||epoch!==generation)throw Error('上传未完成，请重试');
      const path='/assets/'+encodeURIComponent(plan.assetId);
      let asset=await post(path+'/verification');
      for(let i=0;asset.state==='PENDING'&&i<25;i++){
        await new Promise(resolve=>setTimeout(resolve,Math.min(500*(i+1),4000)));
        if(epoch!==generation)throw Error('登录状态已改变');
        asset=await call(path);
      }
      if(asset.state!=='VERIFIED'||asset.sha256!==sha256||asset.purpose!==purpose)
        throw Error(asset.state==='PENDING'?'文件仍在核验，请稍后重试':'文件未通过核验，请更换文件');
      return plan.assetId;
    }
  };
}

export async function digest(blob){
  const value=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  return Array.from(new Uint8Array(value),b=>b.toString(16).padStart(2,'0')).join('');
}

export async function fetchArtifact(api,item){
  const ticket=await api.post('/versions/'+encodeURIComponent(item.versionId)+'/downloads');
  const url=new URL(ticket.downloadUrl);
  if(url.protocol!=='https:'||ticket.versionId!==item.versionId||ticket.sha256!==item.sha256||
     ticket.byteCount!==item.byteCount||ticket.byteCount>512*1024**2)throw Error('文件版本已改变，请重新打开详情');
  const response=await fetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(300000)});
  if(!response.ok)throw Error('下载失败，请重试');
  const blob=await response.blob();
  if(blob.size!==ticket.byteCount||await digest(blob)!==ticket.sha256)throw Error('文件完整性校验失败');
  return blob;
}

export async function download(api,item){
  const blob=await fetchArtifact(api,item);
  exportArtifact(item,blob);
}

export function exportArtifact(item,blob){
  const ext={WIDGET:'kong',SKIN:'kong',TEMPLATE:'json'}[item.kind]||
    ({'video/mp4':'mp4','video/webm':'webm','image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[blob.type]||'bin');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=item.title.replace(/[<>:"/\\|?*]/g,'_')+'.'+ext;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
