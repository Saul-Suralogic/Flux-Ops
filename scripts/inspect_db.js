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
  const tables = ['products','staff','recipes','ingredients','lots','stock_movements','sales']
  for (const t of tables) {
    try {
      const info = db.exec(`PRAGMA table_info(${t})`)
      if (!info || !info.length) { console.log(`${t}: table missing`); continue }
      const totalRes = db.exec(`SELECT COUNT(*) AS c FROM ${t}`)
      const total = totalRes && totalRes[0] && totalRes[0].values ? totalRes[0].values[0][0] : 0
      // only count unsynced if column exists
      let unsyn = 0
      try {
        const pi = db.exec(`PRAGMA table_info(${t})`)
        const hasSynced = pi && pi[0] && Array.isArray(pi[0].values) && pi[0].values.some(r => r[1] === 'synced')
        if (hasSynced) {
          const unsynRes = db.exec(`SELECT COUNT(*) AS c FROM ${t} WHERE synced = 0 OR synced IS NULL`)
          unsyn = unsynRes && unsynRes[0] && unsynRes[0].values ? unsynRes[0].values[0][0] : 0
        } else {
          unsyn = -1 // indicate column missing
        }
      } catch (e) { unsyn = -1 }
      console.log(`${t}: total=${total} unsynced=${unsyn}`)
      if (unsyn > 0) {
        const rows = db.exec(`SELECT * FROM ${t} WHERE synced = 0 OR synced IS NULL LIMIT 5`)
        console.log(' sample:', rows && rows[0] && rows[0].values ? rows[0].values.slice(0,5) : [])
      } else if (unsyn === -1) {
        console.log(' sample: synced column missing (run app or allow script to alter table)')
      }
    } catch (e) { console.log(`${t}: error`, e && e.message) }
  }
  process.exit(0)
}

run().catch(e=>{console.error(e); process.exit(1)})

