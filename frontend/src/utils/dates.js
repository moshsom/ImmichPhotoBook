/** 42 cells for a month page; 0 marks a cell outside the month. */
export function monthGrid(year, month, weekStart='sunday') {
  const first=new Date(Date.UTC(year,month,1)).getUTCDay()
  const offset=(first+(weekStart==='monday'?6:0))%7
  const count=new Date(Date.UTC(year,month+1,0)).getUTCDate()
  return Array.from({length:42},(_,i)=>i-offset+1>0&&i-offset+1<=count?i-offset+1:0)
}
export const eventKey=(year,month,day)=>[year,String(month+1).padStart(2,'0'),String(day).padStart(2,'0')].join('-')
