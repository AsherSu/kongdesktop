// Pages outside Settings render Simplified Chinese, and their state keys and comparisons depend on it.
// Translate at the DOM boundary so that logic keeps a single source language.
function createHubLocale(){
  const attributes=['title','placeholder','aria-label','alt']
  // Settings and the caption buttons declare their own language and already render it.
  const skipped='script,style,textarea,pre,[translate=no],[contenteditable],body [lang]'
  const han=/[\u3400-\u9fff]/
  const western={'，':', ','。':'. ','：':': ','；':'; ','、':', ','（':' (','）':') ','「':'“','」':'”','！':'! ','？':'? '}
  const texts=new WeakMap(),marks=new WeakMap(),cache=new Map(),patterns=[]
  let language=0,used=false,longest=0
  for(const key of Object.keys(hubMessages)){
    if(!key.includes('{')){longest=Math.max(longest,key.length);continue}
    const order=[]
    const source=key.replace(/[.*+?^$()|[\]\\]/g,'\\$&').replace(/\{(\d)\}/g,(_,i)=>(order.push(+i),'(.+?)'))
    patterns.push({key,order,test:new RegExp('^'+source+'$'),weight:key.replace(/\{\d\}/g,'').length})
  }
  patterns.sort((a,b)=>b.weight-a.weight)
  const known=key=>Object.hasOwn(hubMessages,key)
  // Each entry lists English, Traditional Chinese, Japanese, Korean, French and Russian.
  const column=[,1,0,2,3,4,5]
  const pick=key=>hubMessages[key][column[language]]??hubMessages[key][0]
  // English, Korean, French and Russian separate words; Chinese and Japanese do not.
  const spaced=()=>language===2||language>3
  const punctuate=plain=>spaced()?plain.replace(/[，。：；、（）「」！？]/g,mark=>western[mark]):plain
  // A name typed by a user keeps its own characters; only the brackets around it follow the language.
  const quote=name=>spaced()?name.replace(/^「([\s\S]*)」$/,'“$1”'):name

  // Join adjacent labels only when every Chinese character belongs to a known phrase, so names typed by users stay intact.
  function compose(body){
    const parts=[]
    let plain=''
    for(let i=0;i<body.length;){
      if(!han.test(body[i])){plain+=body[i++];continue}
      let size=Math.min(longest,body.length-i)
      while(size>1&&!known(body.slice(i,i+size)))size--
      const alone=!han.test(body[i-1]||'')&&!han.test(body[i+1]||'')
      if(size<2&&!(alone&&known(body[i])))return
      if(plain)parts.push(punctuate(plain))
      plain=''
      parts.push(pick(body.slice(i,i+size)))
      i+=size
    }
    if(plain)parts.push(punctuate(plain))
    if(!spaced())return parts.join('')
    return parts.reduce((line,part)=>line+(!line||/[\s(“]$/.test(line)||/^[\s,.;:!?)”%]/.test(part)?'':' ')+part,'').replace(/\s+/g,' ').trim()
  }
  function resolve(body){
    if(known(body))return pick(body)
    for(const {key,order,test,weight} of patterns){
      const found=test.exec(body)
      if(!found)continue
      const parts=found.slice(1).map(part=>han.test(part)?resolve(part):punctuate(part))
      // A short pattern such as "查看{0}" also matches names typed by users, so its values must be known.
      if(weight<3&&parts.includes(undefined))continue
      return pick(key).replace(/\{(\d)\}/g,(_,i)=>parts[order.indexOf(+i)]??quote(found[order.indexOf(+i)+1]))
    }
    if(body.includes(' · ')){
      const labels=body.split(' · '),next=labels.map(label=>resolve(label)??label)
      return next.some((label,i)=>label!==labels[i])?next.join(' · '):undefined
    }
    return compose(body)
  }
  function translate(source){
    if(!language||!han.test(source))return source
    if(cache.has(source))return cache.get(source)
    const [,lead,body,tail]=source.match(/^(\s*)([\s\S]*?)(\s*)$/)
    const out=lead+(resolve(body.replace(/\s+/g,' '))??body)+tail
    if(cache.size>4000)cache.clear()
    cache.set(source,out)
    return out
  }

  function text(node){
    const parent=node.parentElement
    if(!parent||parent.closest(skipped))return
    const last=texts.get(node)
    const source=last?.out===node.data?last.source:node.data
    if(!han.test(source))return
    const out=translate(source)
    if(out===source&&!last)return
    // An option without a value submits its label; keep the Chinese value the page logic expects.
    if(parent.localName==='option'&&!parent.hasAttribute('value'))parent.setAttribute('value',parent.value)
    texts.set(node,{source,out})
    if(node.data!==out)node.data=out
  }
  function attribute(element,name){
    const value=element.getAttribute(name)
    if(value===null)return
    const last=marks.get(element)?.[name]
    const source=last?.out===value?last.source:value
    if(!han.test(source))return
    const out=translate(source)
    if(out===source&&!last)return
    marks.set(element,{...marks.get(element),[name]:{source,out}})
    if(out!==value)element.setAttribute(name,out)
  }
  function scan(root){
    if(root.nodeType===Node.TEXT_NODE)return text(root)
    if(root.nodeType!==Node.ELEMENT_NODE||root.closest(skipped))return
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,
      node=>node.nodeType===Node.ELEMENT_NODE&&node.matches(skipped)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT)
    for(let node=root;node;node=walker.nextNode()){
      if(node.nodeType===Node.TEXT_NODE)text(node)
      else for(const name of attributes)if(node.hasAttribute(name))attribute(node,name)
    }
  }
  new MutationObserver(records=>{
    if(!used)return
    for(const record of records){
      if(record.type==='childList')record.addedNodes.forEach(scan)
      else if(record.type==='characterData')text(record.target)
      else attribute(record.target,record.attributeName)
    }
  }).observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:attributes})

  return {
    get language(){return language},
    text:translate,
    set(index){
      if(index===language||!preferenceLocales[index])return
      language=index;used=true;cache.clear()
      document.documentElement.lang=preferenceLocales[index][0]
      // Generated content in hub.css cannot be reached through the DOM.
      document.documentElement.style.setProperty('--replace-video-label',JSON.stringify(translate('更换视频')))
      scan(document.documentElement)
    }
  }
}
const hubLocale=createHubLocale()
