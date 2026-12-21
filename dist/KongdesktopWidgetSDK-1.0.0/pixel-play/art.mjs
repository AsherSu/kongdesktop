// The same seed, tree outlines and pigment clusters drive both renderers.
// Each plant has a fixed layer, lower boughs, and a lighter moving crown.
export function orchard(){
  let seed=47352
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const int=n=>Math.floor(rand()*n)
  const layers=Array.from({length:7},()=>new Map())
  let plane=0
  function dot(x,y,c){
    x=Math.round(x);y=Math.round(y)
    if(x>=0&&y>=0&&x<232&&y<80) layers[plane].set(y*232+x,c)
  }
  function dab(x,y,w,h,c){
    for(let j=0;j<h;j++)for(let i=0;i<w;i++)dot(x+i,y+j,c)
  }
  function line(a,b,c,d,r,t,color){
    let n=Math.max(1,Math.abs(a-c),Math.abs(b-d))
    for(let k=0;k<=n;k++){
      let f=k/n,width=Math.round(r+(t-r)*f)
      dab(a+(c-a)*f-Math.floor(width/2),b+(d-b)*f-Math.floor(width/2),width,width,color)
    }
  }
  function limb(p,colors){
    for(let i=3;i<p.length;i+=3){
      let [a,b,r,c,d,t]=p.slice(i-3,i+3)
      line(a,b,c,d,r,t,colors[0])
      if(r>=3)line(a+1,b,c+1,d,r-2,Math.max(1,t-2),colors[1])
      if(r>=5)line(a+2,b,c+1,d,1,1,colors[2])
    }
  }
  const pink=['#a84b66','#bb596f','#d48194','#e88da3','#f3a7b5','#f5bbc5','#f5d1d0','#ffe3db','#fff1e5']
  const moss=['#22351c','#304923','#435e26','#567623','#69892f','#87a939','#9dbc40','#b8d152','#d5e97a']
  const amber=['#803126','#9e4122','#b76135','#d16927','#e5802a','#ec9a37','#f5b652','#f2cc84','#ffe4a2']
  const cherryWood=['#3a2224','#653840','#905054'],mapleWood=['#4c2921','#703c28','#ac5b2d']
  for(const [x,r,pal] of [[40,31,pink],[108,28,moss],[184,38,amber]]){
    for(let j=-2;j<=2;j++){
      let b=Math.round(r*Math.sqrt(1-j*j/6))
      dab(x-b,70+j,2*b,1,'#76615a24')
    }
    for(let i=0;i<r*3;i++){
      let u=rand()*2-1
      dab(x+u*r,70+(rand()-.47)*6*Math.sqrt(1-u*u),1+int(3),1,pal[2+int(6)])
    }
  }
  limb([41,68,7,39,62,6,40,57,5,44,51,4,43,42,2,39,33,1],cherryWood)
  limb([41,57,4,34,53,3,30,48,2,22,47,2,18,41,1],cherryWood)
  limb([38,55,3,35,47,2,36,36,1],cherryWood)
  limb([43,54,4,52,50,3,56,45,2,63,42,1],cherryWood)
  limb([52,50,2,51,45,1,47,40,1],cherryWood)
  limb([41,65,5,36,69,2,32,70,1],cherryWood)
  limb([41,65,5,45,69,2,49,70,1],cherryWood)
  limb([184,67,9,184,60,7,182,55,6,176,51,4,165,49,3,157,42,1],mapleWood)
  limb([175,51,3,171,43,2,162,39,1],mapleWood)
  limb([182,56,5,187,49,4,188,37,2],mapleWood)
  limb([184,58,5,192,53,3,201,51,3,206,45,2,211,42,1],mapleWood)
  limb([195,52,2,198,44,1],mapleWood)
  limb([184,65,7,177,69,3,173,70,1],mapleWood)
  limb([184,65,7,191,69,3,196,70,1],mapleWood)
  // Draw lobes back to front. Clustered strokes shade each lobe independently.
  function cloud(kind,layer,tufts){
    plane=layer
    const pal=[pink,moss,amber][kind]
    for(let [x,y,w,h,light] of tufts){
      const tone=(a,b)=>Math.max(0,Math.min(8,Math.round(light+1.2*a/w-2.15*b/h)))
      const pigment=(v)=>pal[Math.max(0,Math.min(8,v))]
      for(let b=-h;b<=h;b++){
        let half=w*Math.sqrt(1-(b/(h+.3))**2)
        for(let a=Math.ceil(-half);a<=half;a++){
          if(kind===1&&y+b>69)continue
          dot(x+a,y+b,pigment(tone(a,b)-1))
        }
      }
      for(let i=0;i<w*h*1.25;i++){
        let a=int(w*2+1)-w,b=int(h*2+1)-h
        if((a/w)**2+(b/h)**2>1.08||kind===1&&y+b>68)continue
        let c=tone(a,b)+int(3)-1
        let X=x+a,Y=y+b,s=int(5)
        dab(X,Y,1+int(3),1,pigment(c))
        if(s===0)dab(X-1,Y-1,2,1,pigment(c+1))
        if(s===1||s===3)dot(X+1,Y-1,pigment(c+1))
        if(s===2)dab(X-1,Y+1,2,1,pigment(c-1))
        if(s===4&&kind===0){
          dab(X-1,Y,3,1,pigment(c+1))
          dab(X,Y-1,1,3,pigment(c+1))
          dot(X,Y,pigment(c-1))
        }
      }
    }
  }
  cloud(0,1,[[20,40,9,7,2],[28,42,9,7,2],[39,39,11,8,2],[49,40,8,8,2],[59,38,8,7,3],[15,36,5,6,3],[63,32,6,7,4],[29,31,14,10,3],[48,30,13,10,3]])
  cloud(0,2,[[23,31,9,7,4],[31,24,10,9,5],[41,18,10,8,5],[53,24,10,8,5],[59,30,7,6,5],[43,28,11,9,5],[35,36,8,7,4],[18,35,6,5,4],[50,38,6,6,4],[26,40,5,4,3]])
  cloud(1,3,[[108,62,25,14,1],[91,59,9,9,2],[86,65,6,5,2],[125,62,10,9,3],[106,54,17,11,3],[117,61,12,8,3],[99,65,9,6,2]])
  cloud(1,4,[[92,53,6,6,3],[100,47,9,8,4],[111,43,10,8,5],[122,49,8,8,5],[104,53,8,8,4],[128,57,6,7,5],[116,55,8,7,4],[91,60,5,5,3]])
  plane=3
  limb([95,69,2,92,64,1,88,63,1],cherryWood)
  cloud(2,5,[[157,39,9,8,2],[167,42,9,7,2],[182,38,11,9,2],[193,44,9,7,2],[206,41,10,7,2],[214,36,6,6,3],[166,31,12,9,3],[186,28,12,12,3],[200,31,10,10,3]])
  cloud(2,6,[[156,33,7,6,3],[161,26,8,7,4],[173,22,10,8,5],[184,17,10,8,5],[196,21,9,9,5],[208,28,9,7,5],[191,29,10,8,5],[175,33,10,9,4],[202,36,8,8,4],[187,39,6,6,3],[163,40,6,5,3]])
  for(let [x,y,c] of [[149,37,4],[154,24,6],[165,18,5],[177,13,6],[191,11,7],[203,17,6],[215,25,5],[219,34,5],[211,44,4],[198,47,4],[174,46,3],[158,45,4],[181,29,6],[196,36,6],[167,33,5]]){
    const star=['...x...','x..x..x','.xxxxx.','..xxx..','xxxxxxx','..xxx..','...x...']
    star.forEach((row,b)=>[...row].forEach((v,a)=>{if(v==='x')dot(x+a-3,y+b-3,amber[c+(b<3?1:b>4?-1:0)])}))
  }
  return layers
}
