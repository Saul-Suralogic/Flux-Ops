const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {build}=require('../scripts/create_retail_db.cjs')
test('clean retail database preserves access and leaves legacy untouched',async()=>{
 const SQL=await require('sql.js')(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'flux-clean-'))
 const old=new SQL.Database(),legacy=path.join(dir,'cafeteria.db'),target=path.join(dir,'flux-ops.db')
 try{
 old.run("CREATE TABLE users(id,username,password_hash,role,created_at);INSERT INTO users VALUES(1,'test','test-hash','admin','2026-01-01');CREATE TABLE staff(id,nombre,role,created_at);INSERT INTO staff VALUES(1,'test','admin','2026-01-01');CREATE TABLE sales(id);INSERT INTO sales VALUES(1)")
 fs.writeFileSync(legacy,old.export());const before=fs.readFileSync(legacy)
 const r=await build('products.csv','inventory.csv',legacy,target)
 assert.equal(r.products,20);assert.equal(r.variants,20);assert.equal(r.units,468);assert.equal(r.sales,0);assert.equal(r.users,1);assert.equal(r.activated,false)
 assert.deepEqual(fs.readFileSync(legacy),before)
 const saved=fs.readFileSync(target)
 await assert.rejects(build('products.csv','inventory.csv',legacy,target))
 assert.deepEqual(fs.readFileSync(target),saved)
 const db=new SQL.Database(saved);try{assert.equal(db.exec('SELECT password_hash FROM users')[0].values[0][0],'test-hash');assert.equal(db.exec('SELECT COUNT(*) FROM inventory_movements')[0].values[0][0],20)}finally{db.close()}
 }finally{old.close();fs.rmSync(dir,{recursive:true,force:true})}
})
