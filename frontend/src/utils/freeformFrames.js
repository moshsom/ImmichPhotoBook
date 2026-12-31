const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n))
const round=n=>Math.round(n*10000)/10000
const axes=['x','y','w','h']

export function frameGeometry(slot,minimum={w:4,h:4}){
  const minW=clamp(minimum.w,0.01,100),minH=clamp(minimum.h,0.01,100)
  const w=clamp(Number.isFinite(slot.w)?slot.w:100,minW,100)
  const h=clamp(Number.isFinite(slot.h)?slot.h:100,minH,100)
  return {...slot,x:round(clamp(Number.isFinite(slot.x)?slot.x:0,0,100-w)),
    y:round(clamp(Number.isFinite(slot.y)?slot.y:0,0,100-h)),w:round(w),h:round(h)}
}

export function snapTargets(items,selected){
  const xs=[0,50,100],ys=[0,50,100]
  items.forEach(({slot},i)=>{
    if(i===selected||!slot)return
    xs.push(slot.x,slot.x+slot.w/2,slot.x+slot.w)
    ys.push(slot.y,slot.y+slot.h/2,slot.y+slot.h)
  })
  return {xs,ys}
}
function snap(values,targets,tolerance){
  let best=null
  for(const value of values)for(const target of targets){
    const distance=target-value
    if(Math.abs(distance)<=tolerance&&(!best||Math.abs(distance)<Math.abs(best.distance)))
      best={distance,target}
  }
  return best
}

export function transformFrame(original,handle,dx,dy,{targets={xs:[],ys:[]},tolerance={x:1,y:1},minimum={w:4,h:4},snapping=true}={}){
  const start=frameGeometry(original,minimum)
  const minW=clamp(minimum.w,0.01,100),minH=clamp(minimum.h,0.01,100)
  let {x,y,w,h}=start
  let gx=null,gy=null
  if(handle==='move'){
    x=clamp(x+dx,0,100-w);y=clamp(y+dy,0,100-h)
    if(snapping){
      const sx=snap([x,x+w/2,x+w],targets.xs,tolerance.x)
      const sy=snap([y,y+h/2,y+h],targets.ys,tolerance.y)
      if(sx&&x+sx.distance>=0&&x+sx.distance+w<=100){x+=sx.distance;gx=sx.target}
      if(sy&&y+sy.distance>=0&&y+sy.distance+h<=100){y+=sy.distance;gy=sy.target}
    }
  }else{
    let left=x,right=x+w,top=y,bottom=y+h
    if(handle.includes('w')){
      left=clamp(left+dx,0,right-minW)
      const s=snapping?snap([left],targets.xs,tolerance.x):null
      if(s&&s.target>=0&&s.target<=right-minW){left=s.target;gx=s.target}
    }
    if(handle.includes('e')){
      right=clamp(right+dx,left+minW,100)
      const s=snapping?snap([right],targets.xs,tolerance.x):null
      if(s&&s.target>=left+minW&&s.target<=100){right=s.target;gx=s.target}
    }
    if(handle.includes('n')){
      top=clamp(top+dy,0,bottom-minH)
      const s=snapping?snap([top],targets.ys,tolerance.y):null
      if(s&&s.target>=0&&s.target<=bottom-minH){top=s.target;gy=s.target}
    }
    if(handle.includes('s')){
      bottom=clamp(bottom+dy,top+minH,100)
      const s=snapping?snap([bottom],targets.ys,tolerance.y):null
      if(s&&s.target>=top+minH&&s.target<=100){bottom=s.target;gy=s.target}
    }
    x=left;y=top;w=right-left;h=bottom-top
  }
  return {slot:frameGeometry({...original,x,y,w,h},minimum),guides:{x:gx,y:gy}}
}
export function changeFrame(items,index,slot){
  if(!items[index]||axes.every(k=>items[index].slot[k]===slot[k]))return items
  return items.map((entry,i)=>i===index?{...entry,slot}:entry)
}
export function moveLayer(items,index,destination){
  if(!items[index]||destination<0||destination>=items.length||destination===index)return items
  const copy=[...items],entry=copy.splice(index,1)[0]
  copy.splice(destination,0,entry)
  return copy
}
