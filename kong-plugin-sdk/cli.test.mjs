import { createServer } from "node:http"
import { generateKeyPairSync,sign } from "node:crypto"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { tmpdir } from "node:os"
import { join } from "node:path"

const cli = fileURLToPath(new URL("./cli.mjs",import.meta.url))
test("local author lifecycle, rollback and approval for new data", t=>{
  const dir=mkdtempSync(join(tmpdir(),"kong-plugin-test-"))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{encoding:"utf8",windowsHide:true})
  const ok=(...args)=>{const r=run(...args);assert.equal(r.status,0,r.stderr)}
  const id="org.sample.performance"
  const project=join(dir,"project"),file=join(dir,"test.kong")
  const installed=join(dir,"Plugins",id+".kong")
  const read=path=>JSON.parse(readFileSync(path,"utf8"))
  ok("init",project,id)
  ok("pack",project,file)
  const pack=read(file)
  pack.manifest.permissions=["system.cpu.read"]
  writeFileSync(file,JSON.stringify(pack))
  ok("install",file,dir)
  assert.equal(read(installed).manifest.id,id)
  pack.manifest.version="1.1.0"
  pack.manifest.permissions.push("system.memory.read")
  writeFileSync(file,JSON.stringify(pack))
  assert.notEqual(run("install",file,dir).status,0)
  ok("install",file,dir,"--allow-new-permissions")
  assert.equal(read(installed).manifest.version,"1.1.0")
  ok("rollback",id,dir)
  assert.equal(read(installed).manifest.version,"1.0.0")
  pack.manifest.id="../evil"
  writeFileSync(file,JSON.stringify(pack))
  assert.notEqual(run("install",file,dir).status,0)
  ok("uninstall",id,dir)
  assert.ok(!existsSync(installed))
})

test("signed store download pins the release and rejects tampering",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"kong-plugin-store-"))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const {publicKey,privateKey}=generateKeyPairSync("ed25519")
  const pem=join(dir,"store.pem"),out=join(dir,"verified.kong")
  writeFileSync(pem,publicKey.export({format:"pem",type:"spki"}))
  const id="11a11111-1111-1111-a111-111111111111"
  const manifest={id:"dev.example",name:"test",version:"1.0.0",target:"performance",apiVersion:1,permissions:[],point:"desktop:widget:create"}
  const bytes=Buffer.from(JSON.stringify({publicationId:id,manifest,script:"const widget={render(){return {type:'text',text:'OK'}}}"}))
  const result={payload:bytes.toString("base64"),signature:sign(null,bytes,privateKey).toString("base64")}
  const server=createServer((req,res)=>res.end(JSON.stringify(result)))
  await new Promise(done=>server.listen(0,"127.0.0.1",done))
  t.after(()=>server.close())
  const download=(release)=>promisify(execFile)(process.execPath,[cli,"download","http://127.0.0.1:"+server.address().port,release,out],
    {windowsHide:true,env:{...process.env,KONG_PUBLIC_KEY:pem}})
  await download(id)
  assert.deepEqual(JSON.parse(readFileSync(out)).manifest,manifest)
  await assert.rejects(download(id.replace("11","12")),/Wrong release/)
  result.payload=Buffer.from("tampered").toString("base64")
  await assert.rejects(download(id),/Invalid store signature/)
})
