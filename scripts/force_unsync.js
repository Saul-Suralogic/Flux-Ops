#!/usr/bin/env node
const fs = require('fs')
const path = require('path')

async function loadSqlite(dbPath) {
  const initSqlJs = require('sql.js')
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
  const wasmBinary = fs.readFileSync(wasmPath)
  const SQL = await initSqlJs({ wasmBinary })
  const u8 = fs.existsSync(dbPath) ? new Uint8Array(fs.readFileSync(dbPath)) : undefined
  const db = u8 ? new SQL.Database(u8) : new SQL.Database()
  return { SQL, db }
}

async function run() {
  const dbPath = process.env.DB_PATH || path.join(process.cwd(),'cafeteria.db')
  console.log('Using DB at', dbPath)
  const { db } = await loadSqlite(dbPath)
  const tables = ['products','staff','recipes','ingredients','lots','stock_movements','sales']
  for (const t of tables) {
    try {
      const pi = db.exec(`PRAGMA table_info(${t})`)
      if (!pi || !pi.length) continue
      // ensure synced column exists
      try { db.run(`ALTER TABLE ${t} ADD COLUMN synced INTEGER DEFAULT 0`) } catch(e){}
      try { db.run(`UPDATE ${t} SET synced = 0`) ; console.log(t + ': marked unsynced') } catch(e){ console.error('failed update', t, e && e.message) }
    } catch(e){ console.error('table check failed', t, e && e.message) }
  }
  const data = Buffer.from(db.export())
  fs.writeFileSync(dbPath, data)
  console.log('DB persisted to', dbPath)
}

run().catch(e=>{console.error('error', e && e.message); process.exit(1)})
