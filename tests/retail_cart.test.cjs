const {test}=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),path=require('node:path')
const source=fs.readFileSync(path.join(__dirname,'../src/renderer/retail_cart.ts'),'utf8')
const mod={exports:{}}
new Function('exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(mod.exports)
const {remainingStock,canSetQuantity}=mod.exports
test('cart stock is isolated by variant and accumulated quantities are limited',()=>{
 const v={id:1,product_id:9,stock_actual:4},lines=[{variant_id:1,qty:3},{variant_id:2,qty:20}]
 assert.equal(remainingStock(v,lines),1)
 assert.equal(canSetQuantity(v,lines,2),false)
 assert.equal(canSetQuantity(v,lines,1),true)
 assert.equal(canSetQuantity(undefined,[],1),false)
 assert.equal(canSetQuantity(undefined,[],0),true)
 assert.equal(canSetQuantity(v,[],1.5),false)
})
