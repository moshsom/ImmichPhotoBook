export const CALENDAR_SIZES = {letter: [792,612], a4:[841.89,595.28],square:[864,864]}
export const CALENDAR_THEMES = {linen:['#faf7f0','#353d37','#7f8d74'], modern:['#ffffff','#222222','#50748c'], warm:['#fcf3e7','#513f35','#b16d52']}

export function newCalendar(year = new Date().getFullYear()+1, language='en') {
  return {name:String(year), year, week_start:'sunday', size:'letter',theme:'linen',layout:'top',
    language,photos:Array(12).fill(null),events:{}}
}

export function monthGrid(year, month, weekStart='sunday') {
  const first=new Date(Date.UTC(year,month,1)).getUTCDay()
  const offset=(first+(weekStart==='monday'?6:0))%7
  const count=new Date(Date.UTC(year,month+1,0)).getUTCDate()
  return Array.from({length:42},(_,i)=>i-offset+1>0&&i-offset+1<=count?i-offset+1:0)
}
export const eventKey=(year,month,day)=>[year,String(month+1).padStart(2,'0'),String(day).padStart(2,'0')].join('-')

export function fillCalendar(photos, assets) {
  const seen=new Set(photos.filter(Boolean))
  const available=assets.filter(a=>a.type==='IMAGE'&&a.id&&!seen.has(a.id))
    .sort((a,b)=>String(a.localDateTime||a.fileCreatedAt||'').localeCompare(String(b.localDateTime||b.fileCreatedAt||''))||a.id.localeCompare(b.id))
    .filter(a=>{if(seen.has(a.id))return false;seen.add(a.id);return true})
  const empty=photos.filter(p=>!p).length
  const picks=Array.from({length:Math.min(empty,available.length)},(_,i)=>
    available[Math.floor(i*available.length/Math.min(empty,available.length))].id)
  return photos.map(p=>p||picks.shift()||null)
}
