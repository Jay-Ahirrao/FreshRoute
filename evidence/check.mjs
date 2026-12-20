import {scoreShipment} from '../src/scoring.ts'
import {shipments} from '../src/shipments.ts'
import {writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const path = name => new URL(name,import.meta.url)
const digest = name => createHash('sha256').update(readFileSync(path(name))).digest('hex')

// Independent expression of the four documented routes, for sensitivity analysis only.
function compare(s,d,slot=true,price=s.mumbaiPerKg,freight=3000+9*s.kg,rate=1,temp=26) {
  const exposure = (hours,t)=>hours*0.005*2**((t-4)/10)
  const net = (p,loss,cost)=>Math.round(s.kg*p*(s.quality*Math.exp(-rate*loss)))-Math.round(cost)
  const flight=exposure(5,8)
  const values={
    wait:net(s.delhiPerKg,exposure(d,temp)+flight,4*s.kg),
    reefer:net(price,exposure(6,4),freight),
    storage:net(s.delhiPerKg,exposure(d,4)+flight,2500+(12+0.45*d)*s.kg),
    mandi:net(s.punePerKg,exposure(1,22),2*s.kg)
  }
  const order=Object.keys(values).filter(k=>slot||k!=='reefer').sort((a,b)=>values[b]-values[a])
  const best=order[0]
  return {best,values,order,gain:values[best]-values.wait,margin:values[best]-values[order[1]]}
}
const csv=['lot,delay_h,slot_available,case,price_inr_kg,freight_inr,rate_multiplier,wait_C,wait_inr,reefer_if_available_inr,storage_inr,mandi_inr,best,gain_vs_wait_inr,lead_inr']
let checks=0
const changes={}
for(const s of shipments) for(const slot of [true,false]) {
  const p=s.mumbaiPerKg,f=3000+9*s.kg
  for(let d=0;d<=48;d++){
    const actual=scoreShipment(s,d,slot), base=compare(s,d,slot)
    assert.equal(base.best,actual.recommended)
    assert.equal(base.gain,actual.gainVsWaitInr)
    for(const q of actual.ranked)assert.equal(base.values[q.option],q.netInr)
    checks++
    for(const [name,price,fee,rate=1,temp=26] of [
      ['baseline',p,f],['price_minus15',p*0.85,f],['price_plus15',p*1.15,f],
      ['freight_plus30',p,1.3*f],['rate_half',p,f,0.5],['rate_double',p,f,2],
      ['wait_cooler',p,f,1,16],['wait_chilled',p,f,1,4]
    ]){
      const r=compare(s,d,slot,price,fee,rate,temp)
      if(!slot)assert.notEqual(r.best,'reefer')
      if(slot)changes[name]=(changes[name]||0)+Number(base.best!==r.best)
      csv.push([s.id,d,Number(slot),name,price.toFixed(2),fee.toFixed(2),rate,temp,...Object.values(r.values),r.best,r.gain,r.margin].join(','))
    }
  }
}
const first=shipments[0]
assert.equal(first.id,'PNQ-01')
for(const [m,route] of [[284,'wait'],[285,'storage'],[383,'storage'],[384,'reefer']])
  assert.equal(scoreShipment(first,m/60).recommended,route)
for(const [p,route] of [[180,'storage'],[181,'reefer']])
  assert.equal(scoreShipment({...first,mumbaiPerKg:p},12).recommended,route)
const hash=digest('../src/scoring.ts')
writeFileSync(path('results.csv'),csv.join('\n')+'\n')
const report={data:'SIMULATED',node:process.version,scoringSHA256:hash,seedsSHA256:digest('../src/shipments.ts'),baselineCasesMatched:checks,rows:csv.length-1,availableCases:checks/2,changedRecommendationsWithSlot:changes}
console.log(report)
writeFileSync(path('checks.json'),JSON.stringify(report,null,2)+'\n')
writeFileSync(path('sensitivity.html'),readFileSync(path('view.template'),'utf8')
.replace('/*MODEL*/',()=>compare.toString()).replace('/*LOTS*/',()=>JSON.stringify(shipments)).replace('HASH_HERE',hash.slice(0,12)))
