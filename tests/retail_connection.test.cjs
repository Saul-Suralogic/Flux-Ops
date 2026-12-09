const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {resolveRetailDatabase,validateRetailConnection}=require('../dist/main/retail_connection.js')
test('retail connection refuses missing database and invalid schema',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'flux-connect-'))
 const SQL=await require('sql.js')(),db=new SQL.Database()
 try{
 fs.writeFileSync(path.join(dir,'cafeteria.db'),'legacy')
 assert.throws(()=>resolveRetailDatabase(dir))
 assert.throws(()=>validateRetailConnection(db))
 for(const t of ['products','sales','product_variants','inventory_stock','inventory_movements','staff'])db.run('CREATE TABLE '+t+'(id INTEGER)')
 db.run("CREATE TABLE users(role TEXT);INSERT INTO users VALUES('admin')")
 validateRetailConnection(db)
 const file=path.join(dir,'flux-ops.db');fs.writeFileSync(file,db.export())
 assert.equal(resolveRetailDatabase(dir),file)
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true})}
})
