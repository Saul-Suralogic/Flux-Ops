const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto')
const {createSqliteStore}=require('../dist/main/sqlite_store.js')
const {migrateRetailSchema}=require('../dist/main/retail_schema.js')
const {checkoutRetail,prepareRetailCheckout}=require('../dist/main/retail_checkout.js')
test('retail checkout validates payment, deduplicates and rolls back failed writes',async()=>{
 const SQL=await require('sql.js')(),raw=new SQL.Database(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'flux-checkout-'))
 try{
 raw.run("CREATE TABLE products(id INTEGER PRIMARY KEY,nombre,precio);CREATE TABLE sales(id INTEGER PRIMARY KEY,product_id,cantidad,total,ticket_id,payment_method,staff_id);CREATE TABLE tickets(id INTEGER PRIMARY KEY,payment_method,items_count,total,products_snapshot);INSERT INTO products VALUES(1,'Gorra',450)")
 migrateRetailSchema(raw)
 raw.run("INSERT INTO product_variants(id,uuid,product_id,sku) VALUES(1,'12345678-1234-1234-1234-123456789012',1,'A');INSERT INTO inventory_stock VALUES(1,4,5,CURRENT_TIMESTAMP)")
 const {db}=createSqliteStore(SQL,raw,path.join(dir,'test.db'));prepareRetailCheckout(db)
 const actor={id:1,username:'admin'},input={uuid:crypto.randomUUID(),method:'mixto',cash:600,card:400,lines:[{variant_id:1,qty:2,price:450}]}
 const count=t=>db.prepare('SELECT COUNT(*) AS n FROM '+t).get().n
 assert.throws(()=>checkoutRetail(db,{...input,cash:1},actor))
 assert.throws(()=>checkoutRetail(db,{...input,lines:[{variant_id:1,qty:5,price:450}]},actor))
 assert.throws(()=>checkoutRetail(db,{...input,lines:[{variant_id:1,qty:2,price:449}]},actor))
 db.exec("CREATE TRIGGER fail_move BEFORE INSERT ON inventory_movements BEGIN SELECT RAISE(ABORT,'test failure'); END")
 assert.throws(()=>checkoutRetail(db,input,actor));assert.equal(count('tickets'),0);assert.equal(count('sales'),0);assert.equal(db.prepare('SELECT stock_actual FROM inventory_stock').get().stock_actual,4)
 db.exec('DROP TRIGGER fail_move')
 const r=checkoutRetail(db,input,actor);assert.equal(r.total,900);assert.equal(r.change,100);assert.deepEqual(checkoutRetail(db,input,actor),r)
 assert.throws(()=>checkoutRetail(db,{...input,cash:700},actor))
 assert.equal(count('tickets'),1);assert.equal(count('sales'),1);assert.equal(count('inventory_movements'),1);assert.equal(db.prepare('SELECT stock_actual FROM inventory_stock').get().stock_actual,2)
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})
