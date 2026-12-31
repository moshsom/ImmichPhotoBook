import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateRawSync} from 'node:zlib'
import {parseDates,mergeDates,readDateFile} from '../src/utils/importDates.js'

const words={birthday:n=>n+"'s birthday",anniversary:n=>n+"'s anniversary"}
const ics=(...events)=>'BEGIN:VCALENDAR\r\n'+events.map(e=>'BEGIN:VEVENT\r\n'+e.join('\r\n')+'\r\nEND:VEVENT\r\n').join('')+'END:VCALENDAR'
const found=(text,year=2027)=>parseDates(text,year,words).map(d=>d.date+' '+d.label)

test('contact birthdays work with, without, and with a placeholder year',()=>{
  const card=(...l)=>['BEGIN:VCARD','VERSION:3.0',...l,'END:VCARD',''].join('\r\n')
  assert.deepEqual(found(
    card('FN:Anna Rossi','BDAY:1985-04-12')+
    card('FN:Ben','BDAY;X-APPLE-OMIT-YEAR=1604:1604-02-29')+
    card('N:Lee;Cara;;;','BDAY;VALUE=date:--0703','item1.X-ABDATE;type=pref:2010-06-05','item1.X-ABLabel:_$!<Anniversary>!$_')+
    card('FN:No date')+card('FN:Bad','BDAY:1985-13-40')),
    ["2027-02-28 Ben's birthday","2027-04-12 Anna Rossi's birthday","2027-06-05 Cara Lee's anniversary","2027-07-03 Cara Lee's birthday"])
})
test('calendar files keep yearly dates and events of that year, not weekly routines',()=>{
  assert.deepEqual(found(ics(
    ['SUMMARY:Mom\\, Dad','DTSTART;VALUE=DATE:19900301','RRULE:FREQ=YEARLY','BEGIN:VALARM','SUMMARY:Alarm','END:VALARM'],
    ['SUMMARY:Thanks','DTSTART;VALUE=DATE:20201126','RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=4TH'],
    ['SUMMARY:A very long na','  me','DTSTART;TZID=Europe/Rome:20270510T230000'],
    ['SUMMARY:Gym','DTSTART:20270105T100000Z','RRULE:FREQ=WEEKLY'],
    ['SUMMARY:Ended','DTSTART;VALUE=DATE:20100101','RRULE:FREQ=YEARLY;UNTIL=20200101'],
    ['SUMMARY:Last year','DTSTART;VALUE=DATE:20260101'],
    ['SUMMARY:Off','STATUS:CANCELLED','DTSTART;VALUE=DATE:20270101'])),
    ['2027-03-01 Mom, Dad','2027-05-10 A very long na me','2027-11-25 Thanks'])
})
test('merging keeps existing text, skips repeats and respects the printed length',()=>{
  const before={'2027-03-01':'Picnic'}
  const add=[{date:'2027-03-01',label:"Anna's birthday"},{date:'2027-03-02',label:'x'.repeat(60)}]
  const once=mergeDates(before,add)
  assert.equal(once.events['2027-03-01'],"Picnic, Anna's birthday")
  assert.equal(once.events['2027-03-02'].length,40)
  assert.deepEqual(once.shortened,['2027-03-02'])
  assert.equal(mergeDates(once.events,add.slice(0,1)).events['2027-03-01'],"Picnic, Anna's birthday")
  assert.deepEqual(before,{'2027-03-01':'Picnic'})
})
test('a zipped Google Calendar export can be read directly',async()=>{
  const text=ics(['SUMMARY:Zipped','DTSTART;VALUE=DATE:20270909'])
  const name=Buffer.from('me.ics'),data=deflateRawSync(text)
  const local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22)
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(8,8);local.writeUInt16LE(name.length,26)
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(8,10);central.writeUInt32LE(data.length,20);central.writeUInt32LE(text.length,24);central.writeUInt16LE(name.length,28)
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,10);end.writeUInt32LE(30+name.length+data.length,16)
  assert.deepEqual(found(await readDateFile(new Blob([local,name,data,central,name,end]))),['2027-09-09 Zipped'])
})
