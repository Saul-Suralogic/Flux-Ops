const {test}=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),path=require('node:path')
const source=fs.readFileSync(path.join(__dirname,'../src/renderer/reportMetrics.ts'),'utf8')
const mod={exports:{}}
new Function('module','exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(mod,mod.exports)
const {reportMetrics,saleDay}=mod.exports
test('commercial metrics reconcile multi-line tickets and local date filters',()=>{
 const receipt=JSON.stringify({cash:300,change:50,card:150})
 const rows=[{id:1,ticket_id:1,product_id:1,variant_id:1,cantidad:1,total:150,staff_id:2,retail_local_date:'2026-12-10 00:01:00',retail_receipt:receipt},{id:2,ticket_id:1,product_id:1,variant_id:2,cantidad:2,total:250,staff_id:2,retail_local_date:'2026-12-10 00:01:00',retail_receipt:receipt},{id:3,ticket_id:2,product_id:2,cantidad:1,total:100,staff_id:3,created_at:'09/12/2026'}]
 const r=reportMetrics(rows,[{id:1,nombre:'Gorra',category:'Accesorios'}],{start:'2026-12-10',end:'2026-12-10',staff:2})
 assert.equal(r.tickets,1);assert.equal(r.units,3);assert.equal(r.revenueCents,40000);assert.equal(r.cashCents,25000);assert.equal(r.cardCents,15000);assert.equal(r.unknownCents,0);assert.equal(r.variants.length,2);assert.equal(r.averageCents,40000)
 const all=reportMetrics(rows,[]);assert.equal(all.unknownCents,10000);assert.equal(all.cashCents+all.cardCents+all.unknownCents,all.revenueCents)
 assert.equal(saleDay({created_at:'31/02/2026'}),'')
 assert.throws(()=>reportMetrics(rows,[],{start:'2026-12-11',end:'2026-12-10'}))
})
