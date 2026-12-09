#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const admin = require('firebase-admin')

async function initFirebase() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    const parsed = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
    admin.initializeApp({ credential: admin.credential.cert(parsed) })
  } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    admin.initializeApp()
  } else {
    console.error('No service account configured. Set FIREBASE_SERVICE_ACCOUNT (JSON) or GOOGLE_APPLICATION_CREDENTIALS (path).')
    process.exit(2)
  }
}

async function loadSqlite(dbPath) {
  // load sql.js WASM and open DB
  const initSqlJs = require('sql.js')
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
  const wasmBinary = fs.readFileSync(wasmPath)
  const SQL = await initSqlJs({ wasmBinary })
  const u8 = fs.existsSync(dbPath) ? new Uint8Array(fs.readFileSync(dbPath)) : undefined
  const db = u8 ? new SQL.Database(u8) : new SQL.Database()
  return { SQL, db }
}

function exportDb(sqlDb, outPath) {
  const data = Buffer.from(sqlDb.export())
  fs.writeFileSync(outPath, data)
}

function rowToObj(cols, row) {
  const obj = {}
  for (let i = 0; i < cols.length; i++) obj[cols[i]] = row[i]
  return obj
}

async function run() {
  const dbPath = process.env.DB_PATH || path.join(process.cwd(), 'cafeteria.db')
  const businessId = process.env.FIREBASE_BUSINESS_ID || process.env.GCLOUD_PROJECT || process.env.GCLOUD_PROJECT_ID
  if (!businessId) { console.error('Set FIREBASE_BUSINESS_ID env var'); process.exit(2) }

  await initFirebase()
  const { db } = await loadSqlite(dbPath)

  const tables = ['products','staff','recipes','ingredients','lots','stock_movements','sales']
  const firestore = admin.firestore()
  // build lookup maps for denormalization
  const prodRows = db.exec('SELECT id, nombre FROM products')
  const prodMap = {}
  try {
    if (prodRows && prodRows[0] && prodRows[0].values) {
      const cols = prodRows[0].columns
      for (const r of prodRows[0].values) {
        const obj = {}
        for (let i = 0; i < cols.length; i++) obj[cols[i]] = r[i]
        prodMap[obj.id] = obj.nombre
      }
    }
  } catch (e) { }
  const staffRows = db.exec('SELECT id, nombre FROM staff')
  const staffMap = {}
  try {
    if (staffRows && staffRows[0] && staffRows[0].values) {
      const cols = staffRows[0].columns
      for (const r of staffRows[0].values) {
        const obj = {}
        for (let i = 0; i < cols.length; i++) obj[cols[i]] = r[i]
        staffMap[obj.id] = obj.nombre
      }
    }
  } catch (e) { }

  for (const table of tables) {
    try {
      // ensure 'synced' and 'last_synced_at' columns exist
      try {
        const pi = db.exec(`PRAGMA table_info(${table})`)
        if (pi && pi[0] && Array.isArray(pi[0].values)) {
          const hasSynced = pi[0].values.some(r => r[1] === 'synced')
          const hasLast = pi[0].values.some(r => r[1] === 'last_synced_at')
          if (!hasSynced) {
            try { db.run(`ALTER TABLE ${table} ADD COLUMN synced INTEGER DEFAULT 0`) } catch (e) { }
          }
          if (!hasLast) {
            try { db.run(`ALTER TABLE ${table} ADD COLUMN last_synced_at TEXT DEFAULT NULL`) } catch (e) { }
          }
        }
      } catch (e) { /* ignore */ }
      // check table exists
      const info = db.exec(`PRAGMA table_info(${table})`)
      if (!info || !info.length) continue
      // query unsynced
      const stmt = db.prepare ? db.prepare(`SELECT * FROM ${table} WHERE synced = 0 OR synced IS NULL ORDER BY id ASC`) : null
      let rows = []
      if (stmt) {
        while (stmt.step()) {
          const row = stmt.get()
          const cols = stmt.getColumnNames()
          rows.push(rowToObj(cols, row))
        }
        stmt.free()
      } else {
        // fallback
        try { rows = db.exec(`SELECT * FROM ${table} WHERE synced = 0 OR synced IS NULL ORDER BY id ASC`)[0].values || [] } catch (e) { rows = [] }
      }

      if (!rows || rows.length === 0) continue
      console.log(`[sync] ${table}: ${rows.length} pending`)

      if (table === 'recipes') {
        // group by product_id and write one doc per product
        const groups = {}
        for (const rr of rows) {
          const id = rr.id || rr[0]
          const product_id = rr.product_id
          groups[product_id] = groups[product_id] || []
          groups[product_id].push(rr)
        }
        for (const pidStr of Object.keys(groups)) {
          const pid = Number(pidStr)
          const group = groups[pid]
          const ingredientes = group.map((g) => ({ ingredient_id: g.ingredient_id, ingredient_nombre: g.ingredient_nombre || '', unidad: g.unidad || '', cantidad_usada: g.cantidad_usada }))
          const payload = {
            product_id: pid,
            product_nombre: prodMap[pid] || '',
            ingredientes,
            synced_at: admin.firestore.FieldValue.serverTimestamp()
          }
          try {
            const docRef = firestore.doc(`businesses/${businessId}/recipes/${pid}`)
            await docRef.set(payload, { merge: true })
            for (const g of group) {
              try { db.run(`UPDATE recipes SET synced = 1, last_synced_at = datetime('now') WHERE id = ${g.id}`) } catch (e) { }
            }
            console.log(`[sync] recipes/${pid} -> ok`)
          } catch (err) { console.error(`[sync] recipes/${pid} -> error:`, err && err.message) }
        }
        continue
      }

      for (const r of rows) {
        try {
          const id = r.id || r[0]
          const obj = (Array.isArray(r) ? (() => {
            // convert row array to object if needed
            return {};
          })() : r)
          const payload = { ...r }
          // denormalize sales
          if (table === 'sales') {
            payload.product_nombre = prodMap[r.product_id] || ''
            payload.staff_nombre = staffMap[r.staff_id] || ''
          }
          // convert timestamps
          for (const k of ['created_at','updated_at','caducidad']) {
            if (payload[k]) {
              try { payload[k] = admin.firestore.Timestamp.fromDate(new Date(payload[k])) } catch (e) { }
            }
          }
          delete payload.synced
          delete payload.last_synced_at
          payload.synced_at = admin.firestore.FieldValue.serverTimestamp()
          const docRef = firestore.doc(`businesses/${businessId}/${table}/${String(id)}`)
          await docRef.set(payload, { merge: true })
          try { db.run(`UPDATE ${table} SET synced = 1, last_synced_at = datetime('now') WHERE id = ${id}`) } catch (e) { }
          console.log(`[sync] ${table}/${id} -> ok`)
        } catch (err) {
          console.error(`[sync] ${table}/${r.id || r[0]} -> error:`, err && err.message)
        }
      }
    } catch (e) {
      console.error('[sync] table error', table, e && e.message)
    }
  }

  // persist DB back to file
  try { exportDb(db, dbPath); console.log('[sync] DB persisted to', dbPath) } catch (e) { console.error('[sync] failed to persist DB', e && e.message) }
  process.exit(0)
}

run().catch((e) => { console.error('Sync script error', e && e.message); process.exit(1) })
