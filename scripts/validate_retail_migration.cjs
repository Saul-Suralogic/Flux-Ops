const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

function parseCsv(text, required) {
  text = text.replace(/^\uFEFF/, '')
  const rows = []; let row = [], cell = '', state = 'plain'
  const push = () => { row.push(cell); cell = ''; state = 'plain' }
  const end = () => { push(); if (row.some(v => v.trim())) rows.push(row); row = [] }
  for (let i=0;i<text.length;i++) {
    const c=text[i]
    if (state==='quoted') {
      if(c==='"' && text[i+1]==='"'){cell+='"';i++}
      else if(c==='"') state='closed'
      else cell+=c
    } else if(c===',') push()
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;end()}
    else if(state==='closed') throw Error('Unexpected character after quoted field')
    else if(c==='"'){if(cell.length)throw Error('Unexpected quote');state='quoted'}
    else cell+=c
  }
  if(state==='quoted')throw Error('Unclosed quoted field')
  if(cell.length||row.length||state==='closed')end()
  const header=(rows.shift()||[]).map(v=>v.trim())
  if(new Set(header).size!==header.length||required.some(k=>!header.includes(k)))throw Error('Invalid CSV header')
  return rows.map((r,i)=>{if(r.length!==header.length)throw Error('Invalid column count at record '+(i+2));return Object.fromEntries(header.map((k,j)=>[k,r[j].trim()]))})
}
const norm = s => String(s??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase().replace(/\s+/g,' ')
const integer = s => /^\d+$/.test(String(s)) && Number.isSafeInteger(Number(s))
function plan(products, inventory, existing=[]) {
  const errors=[], warnings=[], ids=new Set(), names=new Map(), variants=[], keys=new Set(), inventoryIds=new Set()
  for(const p of products){
    if(!integer(p.id)||Number(p.id)<1||ids.has(Number(p.id)))errors.push('Invalid or duplicate product ID: '+p.id)
    ids.add(Number(p.id))
    if(!norm(p.nombre)||!/^\d+(\.\d{1,2})?$/.test(p.precio)||!Number.isSafeInteger(Math.round(Number(p.precio)*100)))errors.push('Invalid product: '+p.id)
    const n=norm(p.nombre);names.set(n,[...(names.get(n)||[]),p])
  }
  for(const [n,ps] of names)if(ps.length>1)errors.push('Ambiguous catalog name: '+n)
  for(const r of inventory){
    if(!integer(r.id)||Number(r.id)<1||inventoryIds.has(Number(r.id)))errors.push('Invalid or duplicate inventory ID: '+r.id)
    inventoryIds.add(Number(r.id))
    const matches=names.get(norm(r.nombre))||[]
    if(matches.length!==1){errors.push('Unmatched or ambiguous inventory ID: '+r.id);continue}
    if(!integer(r.stock_actual)||!integer(r.stock_minimo)){errors.push('Invalid stock at inventory ID: '+r.id);continue}
    if(!['pcs','pieza','piezas','unidad','unidades','uds'].includes(norm(r.unidad)))errors.push('Unsupported unit at inventory ID: '+r.id)
    const p=matches[0], talla=norm(r.talla), suffix=(!talla||talla==='unitalla')?'UNI':talla.toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-|-$/g,'')
    if(!suffix){errors.push('Invalid size at inventory ID: '+r.id);continue}
    const sku='PRD-'+String(Number(p.id)).padStart(4,'0')+'-'+suffix
    if(keys.has(sku))errors.push('Duplicate variant SKU: '+sku)
    keys.add(sku)
    variants.push({product_id:Number(p.id),sku,talla:r.talla||null,stock_actual:Number(r.stock_actual),stock_minimo:Number(r.stock_minimo)})
  }
  for(const p of products){
    for(const e of existing){
      if(Number(e.id)===Number(p.id)&&norm(e.nombre)!==norm(p.nombre))errors.push('SQLite ID conflict: '+p.id)
      if(Number(e.id)!==Number(p.id)&&norm(e.nombre)===norm(p.nombre))errors.push('SQLite name with different ID: '+p.id)
    }
  }
  const missing=products.filter(p=>!variants.some(v=>v.product_id===Number(p.id))).map(p=>({id:Number(p.id),nombre:p.nombre}))
  if(missing.length)warnings.push('Products without stock records must remain blocked: '+missing.length)
  return {products:products.length,variants:variants.length,units:variants.reduce((a,v)=>a+v.stock_actual,0),withoutInventory:missing,errors,warnings,variantPlan:variants}
}
async function inspect(productsFile, inventoryFile, dbFile){
  const files=[productsFile,inventoryFile,dbFile].map(p=>path.resolve(p))
  const bytes=files.map(p=>fs.readFileSync(p))
  const products=parseCsv(bytes[0].toString('utf8'),['id','nombre','precio','category','subcategory','descripcion','image_url'])
  const inventory=parseCsv(bytes[1].toString('utf8'),['id','nombre','talla','unidad','stock_actual','stock_minimo'])
  if(!products.length||!inventory.length)throw Error('Empty source CSV')
  const SQL=await require('sql.js')()
  const db=new SQL.Database(bytes[2])
  try{
    const query=s=>{const r=db.exec(s)[0];return r?r.values.map(v=>Object.fromEntries(r.columns.map((k,i)=>[k,v[i]]))):[]}
    const tables=new Set(query("SELECT name FROM sqlite_master WHERE type='table'").map(r=>r.name))
    for(const t of ['products','sales','product_variants','inventory_stock','inventory_movements'])if(!tables.has(t))throw Error('Missing SQLite table: '+t)
    const result=plan(products,inventory,query('SELECT id,nombre FROM products'))
    const counts=Object.fromEntries(['products','sales','product_variants','inventory_stock','inventory_movements'].map(t=>[t,query('SELECT COUNT(*) AS n FROM '+t)[0].n]))
    if(counts.product_variants||counts.inventory_stock||counts.inventory_movements)result.errors.push('Retail inventory already populated; reconciliation required')
    const orphanSales=query('SELECT COUNT(*) AS n FROM sales s LEFT JOIN products p ON p.id=s.product_id WHERE p.id IS NULL')[0].n
    if(orphanSales)result.errors.push('Historical sales without SQLite product: '+orphanSales)
    const integrity=query('PRAGMA integrity_check')
    if(integrity.some(r=>Object.values(r)[0]!=='ok'))result.errors.push('SQLite integrity check failed')
    if(query('PRAGMA foreign_key_check').length)result.errors.push('SQLite foreign key violations')
    return {...result,sqliteCounts:counts,orphanSales,sourceFiles:files.map((p,i)=>({path:p,bytes:bytes[i].length,sha256:crypto.createHash('sha256').update(bytes[i]).digest('hex')})),writes:0,mode:'dry-run',readyForReview:result.errors.length===0}
  }finally{db.close()}
}
module.exports={parseCsv,plan,inspect}
if(require.main===module){
  const args=process.argv.slice(2)
  if(args.length!==3){console.error('Usage: node scripts/validate_retail_migration.cjs <products.csv> <inventory.csv> <cafeteria.db>');process.exitCode=2}
  else inspect(...args).then(r=>{console.log(JSON.stringify(r,null,2));if(r.errors.length)process.exitCode=2}).catch(e=>{console.error(e.message);process.exitCode=2})
}
