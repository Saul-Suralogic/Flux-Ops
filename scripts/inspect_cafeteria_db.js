#!/usr/bin/env node
// Uso: node scripts/inspect_cafeteria_db.js [path/to/cafeteria.db]
// If no path provided, defaults to %APPDATA%/Flux Ops/cafeteria.db on Windows
const fs = require('fs')
const path = require('path')
;(async () => {
  try {
    const arg = process.argv[2]
    let dbPath = arg
    if (!dbPath) {
      const appData = process.env.APPDATA || process.env.HOME || process.cwd()
      dbPath = path.join(appData, 'Flux Ops', 'cafeteria.db')
    }
    if (!fs.existsSync(dbPath)) {
      console.error('No existe el fichero DB en:', dbPath)
      process.exit(2)
    }

    // load sql.js
    const initSqlJs = require('sql.js')
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
    const wasmBinary = fs.readFileSync(wasmPath)
    const SQL = await initSqlJs({ wasmBinary })
    const u8 = new Uint8Array(fs.readFileSync(dbPath))
    const db = new SQL.Database(u8)

    const stmt = db.prepare('SELECT id, username, password_hash, role, created_at FROM users ORDER BY id')
    const cols = stmt.getColumnNames()
    console.log('Usuarios en DB:', dbPath)
    while (stmt.step()) {
      const row = stmt.get()
      const obj = {}
      for (let i = 0; i < cols.length; i++) obj[cols[i]] = row[i]
      console.log(JSON.stringify(obj))
    }
    stmt.free()
  } catch (e) {
    console.error('Error leyendo DB:', e && e.message)
    process.exit(1)
  }
})()
