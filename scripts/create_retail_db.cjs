const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const {parseCsv,plan}=require('./validate_retail_migration.cjs')
const {migrateRetailSchema}=require('../dist/main/retail_schema.js')
const schema="CREATE TABLE IF NOT EXISTS ingredients (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      nombre TEXT NOT NULL,\n      unidad TEXT,\n      stock_actual REAL DEFAULT 0,\n      stock_minimo REAL DEFAULT 0,\n      stock_maximo REAL DEFAULT 0,\n      caducidad TEXT DEFAULT NULL,\n      created_at TEXT DEFAULT (datetime('now')),\n      updated_at TEXT DEFAULT (datetime('now')),\n      sync_status TEXT DEFAULT 'pending'\n    );\n\n    CREATE TABLE IF NOT EXISTS products (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      nombre TEXT NOT NULL,\n      precio REAL DEFAULT 0,\n      category TEXT DEFAULT '',\n      subcategory TEXT DEFAULT '',\n      descripcion TEXT DEFAULT '',\n      image_url TEXT DEFAULT '',\n      created_at TEXT DEFAULT (datetime('now')),\n      updated_at TEXT DEFAULT (datetime('now')),\n      sync_status TEXT DEFAULT 'pending'\n    );\n\n    CREATE TABLE IF NOT EXISTS recipes (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      product_id INTEGER NOT NULL,\n      ingredient_id INTEGER NOT NULL,\n      cantidad_usada REAL NOT NULL,\n      created_at TEXT DEFAULT (datetime('now')),\n      updated_at TEXT DEFAULT (datetime('now')),\n      sync_status TEXT DEFAULT 'pending'\n    );\n\n    CREATE TABLE IF NOT EXISTS sales (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      product_id INTEGER NOT NULL,\n      order_id INTEGER DEFAULT NULL,\n      cantidad INTEGER DEFAULT 1,\n      total REAL DEFAULT 0,\n      ticket_id INTEGER DEFAULT NULL,\n      is_delivery INTEGER DEFAULT 0,\n      delivery_range TEXT DEFAULT '',\n      courtesy_percent REAL DEFAULT 0,\n      order_name TEXT DEFAULT '',\n      payment_method TEXT DEFAULT 'efectivo',\n      ticket TEXT DEFAULT '',\n      created_at TEXT DEFAULT (datetime('now')),\n      updated_at TEXT DEFAULT (datetime('now')),\n      sync_status TEXT DEFAULT 'pending'\n    );\n\n    CREATE TABLE IF NOT EXISTS orders (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      customer_name TEXT DEFAULT '',\n      payment_method TEXT DEFAULT 'efectivo',\n      is_delivery INTEGER DEFAULT 0,\n      delivery_range TEXT DEFAULT '',\n      delivery_fee REAL DEFAULT 0,\n      discount_percent REAL DEFAULT 0,\n      original_total REAL DEFAULT 0,\n      total REAL DEFAULT 0,\n      table_id INTEGER DEFAULT NULL,\n      status TEXT DEFAULT 'pending',\n      items_snapshot TEXT DEFAULT '[]',\n      ticket_id INTEGER DEFAULT NULL,\n      confirmed_at TEXT DEFAULT NULL,\n      attended_seconds INTEGER DEFAULT 0,\n      cancelled_at TEXT DEFAULT NULL,\n      created_at TEXT DEFAULT (datetime('now')),\n      updated_at TEXT DEFAULT (datetime('now')),\n      sync_status TEXT DEFAULT 'pending'\n    );\n\n    CREATE TABLE IF NOT EXISTS tickets (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      customer_name TEXT DEFAULT '',\n      payment_method TEXT DEFAULT 'efectivo',\n      is_delivery INTEGER DEFAULT 0,\n      delivery_range TEXT DEFAULT '',\n      courtesy_percent REAL DEFAULT 0,\n      delivery_fee REAL DEFAULT 0,\n      items_count INTEGER DEFAULT 0,\n      total REAL DEFAULT 0,\n      printed_ticket TEXT DEFAULT '',\n      products_snapshot TEXT DEFAULT '',\n      created_at TEXT DEFAULT (datetime('now')),\n      updated_at TEXT DEFAULT (datetime('now')),\n      sync_status TEXT DEFAULT 'pending'\n    );\n\n    CREATE TABLE IF NOT EXISTS staff (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      nombre TEXT NOT NULL,\n      role TEXT DEFAULT 'employee',\n      created_at TEXT DEFAULT (datetime('now'))\n    );\n\n    CREATE TABLE IF NOT EXISTS users (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      username TEXT NOT NULL UNIQUE,\n      password_hash TEXT NOT NULL,\n      role TEXT DEFAULT 'operator',\n      created_at TEXT DEFAULT (datetime('now'))\n    );\nCREATE TABLE IF NOT EXISTS lots (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      ingredient_id INTEGER NOT NULL,\n      lote TEXT DEFAULT '',\n      cantidad REAL DEFAULT 0,\n      caducidad TEXT DEFAULT NULL,\n      created_at TEXT DEFAULT (datetime('now'))\n    );\n\n    CREATE TABLE IF NOT EXISTS stock_movements (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      ingredient_id INTEGER NOT NULL,\n      lot_id INTEGER DEFAULT NULL,\n      tipo TEXT NOT NULL,\n      cantidad REAL NOT NULL,\n      referencia TEXT DEFAULT '',\n      staff_id INTEGER DEFAULT NULL,\n      created_at TEXT DEFAULT (datetime('now'))\n    );\nCREATE TABLE IF NOT EXISTS tables (\n      id INTEGER PRIMARY KEY AUTOINCREMENT,\n      clave TEXT NOT NULL UNIQUE,\n      nombre TEXT DEFAULT '',\n      seats INTEGER DEFAULT 1,\n      status TEXT DEFAULT 'free',\n      current_sale_id INTEGER DEFAULT NULL,\n      created_at TEXT DEFAULT (datetime('now')),\n      updated_at TEXT DEFAULT (datetime('now'))\n    );"
async function build(productsFile,inventoryFile,legacyFile,targetFile){
  const files=[productsFile,inventoryFile,legacyFile,targetFile].map(f=>path.resolve(f))
  if(path.basename(files[3])!=='flux-ops.db'||new Set(files).size!==4||fs.existsSync(files[3]))throw Error('Target must be a new flux-ops.db')
  const products=parseCsv(fs.readFileSync(files[0],'utf8'),['id','nombre','precio','category','subcategory','descripcion','image_url'])
  const inventory=parseCsv(fs.readFileSync(files[1],'utf8'),['id','nombre','talla','unidad','stock_actual','stock_minimo'])
  const p=plan(products,inventory)
  if(!products.length||!inventory.length||p.errors.length)throw Error('Invalid source: '+p.errors.join('; '))
  const SQL=await require('sql.js')()
  const old=new SQL.Database(fs.readFileSync(files[2]))
  const db=new SQL.Database()
  const tmp=files[3]+'.'+crypto.randomUUID()+'.tmp'
  const rows=(d,q)=>{const r=d.exec(q)[0];return r?r.values:[]}
  try{
    db.run(schema)
    migrateRetailSchema(db)
    db.run('PRAGMA foreign_keys=ON')
    db.run('ALTER TABLE orders ADD COLUMN firestore_doc_id TEXT')
    for(const c of ['staff_id','table_id'])db.run('ALTER TABLE sales ADD COLUMN '+c+' INTEGER')
    for(const t of ['products','staff','recipes','ingredients','lots','stock_movements','orders','sales','tickets']){
      db.run('ALTER TABLE '+t+' ADD COLUMN synced INTEGER DEFAULT 0')
      db.run('ALTER TABLE '+t+' ADD COLUMN last_synced_at TEXT')
    }
    db.run('BEGIN IMMEDIATE')
    for(const r of products)db.run('INSERT INTO products(id,uuid,nombre,precio,category,subcategory,descripcion,image_url) VALUES(?,?,?,?,?,?,?,?)',[Number(r.id),crypto.randomUUID(),r.nombre,Number(r.precio),r.category,r.subcategory,r.descripcion,r.image_url])
    for(const v of p.variantPlan){
      db.run('INSERT INTO product_variants(uuid,product_id,sku,talla) VALUES(?,?,?,?)',[crypto.randomUUID(),v.product_id,v.sku,v.talla])
      const id=rows(db,'SELECT last_insert_rowid()')[0][0]
      db.run('INSERT INTO inventory_stock(variant_id,stock_actual,stock_minimo) VALUES(?,?,?)',[id,v.stock_actual,v.stock_minimo])
      if(v.stock_actual>0)db.run("INSERT INTO inventory_movements(uuid,variant_id,tipo,cantidad,stock_anterior,stock_posterior,referencia) VALUES(?,?,'inicial',?,0,?,'CSV inicial')",[crypto.randomUUID(),id,v.stock_actual,v.stock_actual])
    }
    const users=rows(old,'SELECT id,username,password_hash,role,created_at FROM users')
    if(!users.some(r=>r[3]==='admin'))throw Error('No existing administrator; access review required')
    for(const r of users)db.run('INSERT INTO users(id,username,password_hash,role,created_at) VALUES(?,?,?,?,?)',r)
    const staff=rows(old,'SELECT id,nombre,role,created_at FROM staff')
    for(const r of staff)db.run('INSERT INTO staff(id,nombre,role,created_at) VALUES(?,?,?,?)',r)
    db.run('COMMIT')
    const count=t=>rows(db,'SELECT COUNT(*) FROM '+t)[0][0]
    const result={products:count('products'),variants:count('product_variants'),units:rows(db,'SELECT SUM(stock_actual) FROM inventory_stock')[0][0],movements:count('inventory_movements'),sales:count('sales'),users:count('users'),staff:count('staff'),withoutInventory:p.withoutInventory.length}
    if(result.products!==p.products||result.variants!==p.variants||result.units!==p.units||result.sales!==0||rows(db,'PRAGMA foreign_key_check').length||rows(db,'PRAGMA integrity_check')[0][0]!=='ok')throw Error('Reconciliation failed')
    const bytes=db.export()
    const fd=fs.openSync(tmp,'wx',0o600)
    try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
    fs.linkSync(tmp,files[3])
    return {...result,target:files[3],activated:false}
  }finally{old.close();db.close();try{fs.unlinkSync(tmp)}catch(_){}}
}
module.exports={build}
if(require.main===module){
  const args=process.argv.slice(2)
  if(args.length!==4){console.error('Usage: node scripts/create_retail_db.cjs products.csv inventory.csv legacy.db flux-ops.db');process.exitCode=2}
  else build(...args).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exitCode=2})
}
