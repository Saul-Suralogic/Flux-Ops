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
    const res = db.exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    if (!res || !res.length) { console.log('No tables found'); process.exit(0) }
    const tables = res[0].values.map(r => r[0])
    console.log('Tables:', tables.join(', '))
    for (const t of tables) {
      const info = db.exec(`PRAGMA table_info(${t})`)
      if (info && info[0] && info[0].values) {
        const cols = info[0].values.map(c => c[1])
        console.log(`${t}: columns=${cols.join(', ')}`)
      }
    }
  } catch (e) { console.error(e && e.message) }
  process.exit(0)
}

run().catch(e=>{console.error(e); process.exit(1)})
