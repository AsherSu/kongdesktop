// Browser copy of kong-plugin-sdk/src/settings.mjs validation for offline file:// use.
const packageSettings=(()=>{
const text = value => typeof value==='string' && value.length>0 && value.length<=96 && !/[\x00-\x1f]/.test(value)
const exact = (o,keys) => o && typeof o==='object' && !Array.isArray(o) && Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k))
function check(ok, key='schema') { if(!ok) throw Error('Invalid settings.json: '+key) }

function validateSettings(schema) {
  check(exact(schema,['version','groups']) && schema.version===1 && new TextEncoder().encode(JSON.stringify(schema)).length<=32768)
  check(Array.isArray(schema.groups) && schema.groups.length && schema.groups.length<=8)
  const defaults={}
  for(const group of schema.groups){
    check(exact(group,['title','fields']) && text(group.title) && Array.isArray(group.fields) && group.fields.length)
    for(const field of group.fields){
      const {key,type,label,default:v}=field
      check(typeof key==='string' && /^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(key) && key!=='prototype' && !(key in defaults) && text(label),key)
      const keys=['key','type','label','default']
      switch(type){
        case 'boolean': check(typeof v==='boolean',key); break
        case 'color': check(typeof v==='string' && /^#[A-Fa-f0-9]{6}$/.test(v),key); break
        case 'string':
          keys.push('maxLength')
          check(Number.isInteger(field.maxLength) && field.maxLength>0 && field.maxLength<=256 && typeof v==='string' && v.length<=field.maxLength,key)
          break
        case 'number': case 'range': {
          keys.push('min','max','step')
          const {min,max,step}=field
          check([min,max,step,v].every(n=>Number.isInteger(n)&&Math.abs(n)<=1000000) && min<=v && v<=max && step>0 && (v-min)%step===0,key)
          break
        }
        case 'select': case 'radio': {
          keys.push('options')
          const choices=new Set()
          check(Array.isArray(field.options)&&field.options.length<=32,key)
          for(const o of field.options){
            check(exact(o,['value','label'])&&text(o.label)&&text(o.value)&&!choices.has(o.value),key)
            choices.add(o.value)
          }
          check(choices.has(v),key)
          break
        }
        default: check(false,key)
      }
      check(exact(field,keys),key)
      defaults[key]=v
    }
  }
  check(Object.keys(defaults).length<=64)
  return defaults
}


  const fields=schema=>schema.groups.flatMap(group=>group.fields)
  function read(schema,prior){
    const values=validateSettings(schema)
    // Preserve compatible edits when upgrading, and use the new defaults for everything else.
    if(prior?.values)for(const field of fields(schema)){
      if(!Object.hasOwn(prior.values,field.key))continue
      const value=prior.values[field.key]
      try{
        validateSettings({version:1,groups:[{title:'Upgrade',fields:[{...field,default:value}]}]})
        values[field.key]=value
      }catch{/* An old value may no longer fit the updated schema. */}
    }
    return {settings:schema,values}
  }
  function control(field,value){
    const {key,label,type,min,max,step,options}=field
    const attrs=`data-param="${key}" aria-label="${esc(label)}"`
    if(type==='boolean')return `<button ${attrs} role="switch" class="power" aria-checked="${value}"></button>`
    if(type==='color')return `<div class="param-color"><output>${value}</output><input type="color" ${attrs} value="${value}"></div>`
    if(type==='string')return `<input type="text" ${attrs} maxlength="${field.maxLength}" value="${esc(value)}">`
    if(type==='select')return `<select ${attrs}>${options.map(o=>`<option value="${esc(o.value)}" ${value===o.value?'selected':''}>${esc(o.label)}</option>`).join('')}</select>`
    if(type==='radio')return `<div class="param-radio" role="radiogroup" aria-label="${esc(label)}">${options.map(o=>
      `<label><input type="radio" name="opt-${key}" data-param="${key}" value="${esc(o.value)}" ${value===o.value?'checked':''}>${esc(o.label)}</label>`).join('')}</div>`
    const limits=`min="${min}" max="${max}" step="${step}" value="${value}"`
    const number=`<input type="number" ${attrs} ${limits}>`
    if(type==='number')return number
    return `<div class="param-range dock-range"><input type="range" style="--progress:${(value-min)*100/(max-min||1)}%" ${attrs} ${limits}>${number}</div>`
  }
  function page(pkg){
    return pkg.settings.groups.map(group=>`<section class="dock-group package-fields"><h2>${esc(group.title)}</h2>
      <div>${group.fields.map(f=>`<div class="dock-line"><span>${esc(f.label)}</span>${control(f,pkg.values[f.key])}</div>`).join('')}</div>
      </section>`).join('')+'<small class="part-hint">参数来自安装包，修改后即时生效。</small>'
  }
  function update(e){
    const el=e.target.closest?.('.package-fields [data-param]')
    if(!el||!partDetail)return
    const pkg=localPackages.get(pick)
    const field=fields(pkg.settings).find(f=>f.key===el.dataset.param)
    if(field.type==='boolean'){
      if(e.type!=='click')return
      const on=!pkg.values[field.key]
      pkg.values[field.key]=on
      el.setAttribute('aria-checked',on)
      return
    }
    if(e.type==='click')return
    let value=el.value
    if(field.type==='range'||field.type==='number'){
      const {min,max,step}=field
      value=el.valueAsNumber
      if(e.type==='input'&&!el.validity.valid)return
      if(!Number.isFinite(value)){
        if(e.type!=='change')return
        value=pkg.values[field.key]
      }
      value=min+step*Math.max(0,Math.min(Math.floor((max-min)/step),Math.round((value-min)/step)))
      for(const input of el.parentNode.querySelectorAll('input')){
        if(input!==el||e.type==='change')input.value=value
        if(input.type==='range')input.style.setProperty('--progress',(value-min)*100/(max-min||1)+'%')
      }
    }
    if(field.type==='color')el.previousElementSibling.textContent=value.toUpperCase()
    pkg.values[field.key]=value
  }
  for(const type of ['input','change','click'])document.addEventListener(type,update)
  function reset(pkg){pkg.values=validateSettings(pkg.settings)}
  return {read,page,reset}
})()

