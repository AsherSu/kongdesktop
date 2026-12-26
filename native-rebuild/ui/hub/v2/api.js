// Community sessions are memory-only. The random device ID is the only auth value persisted.
function createHubApi(expired){
  const config=document.querySelector('meta[name=hub-api]')
  const module=import('../api.js')
  let account
  const client=module.then(({createApi})=>createApi({origin:config.content,expired:()=>{
    account=null
    expired()
  }}))
  const get=async(path,params)=>(await client).get(path,params)
  const post=async(path,data)=>(await client).post(path,data)
  const put=async(path,data)=>(await client).put(path,data)
  const del=async(path,params)=>(await client).del(path,params)
  const upload=async(file,purpose)=>(await client).upload(file,purpose)
  async function login(mobile,challengeId,code){
    const me=await (await client).login({mobile,challengeId,code})
    account=me.userId
    return me
  }
  async function logout(){
    account=null
    await (await client).logout()
  }
  const challenge=mobile=>post('/auth/challenges',{mobile})
  const release=()=>get('/releases/latest',{channel:'STABLE',arch:'X64',buildNo:Number(config.dataset.build)})
  // A cached, verified artifact is available for export. Native installation
  // remains a separate, user-initiated operation in the local library.
  function cacheForAccount(){
    if(!account)throw Error('请先登录')
    return caches.open('hub-artifacts-v1-'+account)
  }
  const cacheKey=id=>new URL('/hub-artifacts/'+id,location.origin).href
  async function localVersions(){
    const cache=await cacheForAccount()
    const keys=await cache.keys()
    const versions=new Map()
    for(const key of keys){
      const response=await cache.match(key)
      const version=response?.headers.get('X-Version')
      if(version)versions.set(key.url.split('/').pop(),version)
    }
    return versions
  }
  async function checkVersions(ids){
    const result=[]
    for(let i=0;i<ids.length;i+=100)result.push(...await post('/version-checks',{versionIds:ids.slice(i,i+100)}))
    return result
  }
  async function download(work){
    const user=account
    const cache=await cacheForAccount()
    const key=cacheKey(work.workId)
    const {digest,fetchArtifact,exportArtifact}=await module
    const old=await cache.match(key)
    let file
    if(old?.headers.get('X-Version')===work.versionId){
      const blob=await old.blob()
      if(await digest(blob)===work.sha256)file=blob
      else await cache.delete(key)
    }
    if(!file){
      file=await fetchArtifact(await client,work)
      if(user!==account)throw Error('登录状态已改变')
      await cache.put(key,new Response(file,{headers:{'X-Version':work.versionId,'Content-Type':file.type}}))
    }
    if(user!==account)throw Error('登录状态已改变')
    exportArtifact(work,file)
  }
  return {get,post,put,del,challenge,login,logout,release,upload,download,localVersions,checkVersions}
}
