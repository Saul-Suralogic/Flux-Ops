const fs = require('fs')
const path = require('path')
async function load() {
  const initSqlJs = require('sql.js')
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
  const wasmBinary = fs.readFileSync(wasmPath)
  const SQL = await initSqlJs({ wasmBinary })
  const dbPath = process.env.DB_PATH || path.join(process.cwd(), 'cafeteria.db')
  if (!fs.existsSync(dbPath)) { console.error('DB not found at', dbPath); process.exit(2) }
  const u8 = new Uint8Array(fs.readFileSync(dbPath))
  const db = new SQL.Database(u8)
  return { db, dbPath }
}

async function run() {
  const { db, dbPath } = await load()
  console.log('Using DB:', dbPath)
  try {
    const res = db.exec("SELECT s.id, s.product_id, p.nombre AS product_nombre, s.cantidad, s.total, s.created_at FROM sales s LEFT JOIN products p ON p.id = s.product_id ORDER BY s.id ASC LIMIT 50")
    if (!res || !res.length) { console.log('No rows or query failed'); process.exit(0) }
    const cols = res[0].columns
    const vals = res[0].values
    console.log(cols.join('\t'))
    for (const v of vals) console.log(v.map(x => String(x)).join('\t'))
  } catch (e) { console.error('Query error', e && e.message) }
  process.exit(0)
}

run().catch(e=>{console.error(e); process.exit(1)})
