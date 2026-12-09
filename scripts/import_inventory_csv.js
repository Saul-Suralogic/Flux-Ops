const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')
const admin = require('firebase-admin')

function initFirebase() {
  try {
    const sa = process.env.FIREBASE_SERVICE_ACCOUNT
    if (sa) {
      const parsed = JSON.parse(sa)
      admin.initializeApp({ credential: admin.credential.cert(parsed) })
      return
    }
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      admin.initializeApp()
      return
    }
    console.error('No se encontró credencial de Firebase. Configura FIREBASE_SERVICE_ACCOUNT o GOOGLE_APPLICATION_CREDENTIALS')
    process.exit(1)
  } catch (e) {
    console.error('Error inicializando Firebase:', e && e.message)
    process.exit(1)
  }
}

const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')
const repoDb = path.join(__dirname, '..', 'cafeteria.db')
const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)

if (!dbFile) {
  console.error('No se encontró cafeteria.db en %APPDATA% ni en el repo. Revisar la ruta.')
  process.exit(1)
}

// open DB with a timeout to reduce SQLITE_BUSY errors
const db = new Database(dbFile, { timeout: 5000 })
try { db.pragma('journal_mode = WAL') } catch (e) { /* ignore */ }

// ensure ingredients table has a `talla` column to store sizes
try {
  const ingCols = db.prepare("PRAGMA table_info(ingredients)").all()
  const colNames = ingCols.map(c => c.name)
  if (!colNames.includes('talla')) db.exec("ALTER TABLE ingredients ADD COLUMN talla TEXT DEFAULT ''")
} catch (e) { /* ignore if table missing */ }

const sleepSync = (ms) => { const start = Date.now(); while (Date.now() - start < ms) {} }
const runWithRetry = (sql, params) => {
  let attempts = 0
  while (true) {
    try { return db.prepare(sql).run(params) } catch (e) {
      if (e && (e.code === 'SQLITE_BUSY' || String(e).includes('database is locked'))) {
        attempts++
        if (attempts > 6) throw e
        sleepSync(100 + attempts * 50)
        continue
      }
      throw e
    }
  }
}

const argv = require('minimist')(process.argv.slice(2))
const csvPath = argv._[0] || process.argv[2] || path.join(process.cwd(), 'inventory.csv')
const uploadFirestore = !!argv['upload-firestore'] || !!argv['upload']
const dryRun = !!argv['dry-run'] || !!argv['dryrun']
const businessId = argv['business-id'] || process.env.FIREBASE_BUSINESS_ID || 'default-business'
const batchSize = Number(argv['batch-size'] || 500)

if (!fs.existsSync(csvPath)) {
  console.error('No existe', csvPath)
  process.exit(1)
}

const text = fs.readFileSync(csvPath, 'utf8').replace(/\r/g, '')
const lines = text.split('\n').map(l => l.trim()).filter(l => l.length)
if (lines.length < 2) { console.error('No hay filas en', csvPath); process.exit(1) }
const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
const rows = lines.slice(1)

// normalize header names to detect available columns
const normalizedHeaderMap = {}
for (const h of header) {
  const n = String(h).toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9_]/g, '')
  normalizedHeaderMap[n] = h
}
console.log('Detected inventory CSV headers:', Object.keys(normalizedHeaderMap).join(', '))
const req = ['id','nombre','name','stock_actual','stockminimo','stock_minimo']
if (!req.some(r => normalizedHeaderMap[r])) console.warn('Warning: inventory CSV may be missing key columns (nombre, stock_actual)')

let created = 0, updated = 0
for (const row of rows) {
  const cols = []
  let cur = '', inQ = false
  for (let i = 0; i < row.length; i++) {
    const ch = row[i]
    if (ch === '"') { inQ = !inQ; continue }
    if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
    cur += ch
  }
  if (cur.length || row.endsWith(',')) cols.push(cur)
  const obj = {}
  for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
  const id = obj.id ? Number(obj.id) : null
  const nombre = obj.nombre || obj.name || ''
  const talla = obj.talla || ''
  const unidad = obj.unidad || ''
  const stock_actual = obj.stock_actual ? Number(String(obj.stock_actual).replace(/[^0-9.\-]/g,'')) : 0
  const stock_minimo = obj.stock_minimo ? Number(String(obj.stock_minimo).replace(/[^0-9.\-]/g,'')) : 0

  const existingById = id ? db.prepare('SELECT * FROM ingredients WHERE id = ?').get([id]) : null
  const existingByName = (!existingById && nombre) ? db.prepare('SELECT * FROM ingredients WHERE nombre = ?').get([nombre]) : null
  if (existingById) {
    runWithRetry('UPDATE ingredients SET nombre = ?, unidad = ?, stock_actual = ?, stock_minimo = ?, talla = ?, updated_at = datetime(\'now\'), synced = 0 WHERE id = ?', [nombre || existingById.nombre, unidad || existingById.unidad, stock_actual, stock_minimo, talla || existingById.talla, id])
    updated++
  } else if (existingByName) {
    runWithRetry('UPDATE ingredients SET nombre = ?, unidad = ?, stock_actual = ?, stock_minimo = ?, talla = ?, updated_at = datetime(\'now\'), synced = 0 WHERE id = ?', [nombre || existingByName.nombre, unidad || existingByName.unidad, stock_actual, stock_minimo, talla || existingByName.talla, existingByName.id])
    updated++
  } else {
    runWithRetry('INSERT INTO ingredients (nombre, unidad, stock_actual, stock_minimo, talla) VALUES (?,?,?,?,?)', [nombre || 'Unnamed', unidad || '', stock_actual || 0, stock_minimo || 0, talla || ''])
    created++
  }
}

console.log('Import inventory completo. Creado:', created, 'Actualizado:', updated)
db.close()

// optional upload to Firestore
;(async function(){
  if (!uploadFirestore) return
  initFirebase()
  const firestore = admin.firestore()
  let batch = firestore.batch()
  let batchCount = 0
  let uploaded = 0

  for (const row of rows) {
    const cols = []
    let cur = '', inQ = false
    for (let i = 0; i < row.length; i++) {
      const ch = row[i]
      if (ch === '"') { inQ = !inQ; continue }
      if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
      cur += ch
    }
    if (cur.length || row.endsWith(',')) cols.push(cur)
    const obj = {}
    for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
    const canonical = {}
    for (const k of Object.keys(obj)) canonical[k.toLowerCase().replace(/\s+/g,'').replace(/\W+/g,'')] = obj[k]

    const idVal = canonical.id ? String(canonical.id) : (obj.id ? String(obj.id) : String(Math.floor(Math.random()*1e12)))
    const payload = {}
    payload.id = idVal ? Number(idVal) : null
    payload.nombre = canonical.nombre || canonical.name || ''
    payload.talla = canonical.talla || ''
    payload.unidad = canonical.unidad || ''
    // if talla is blank, try to read existing value from local DB
    if ((!payload.talla || String(payload.talla).trim() === '') && payload.id) {
      try {
        const r = db.prepare('SELECT talla FROM ingredients WHERE id = ?').get([payload.id])
        if (r && r.talla) payload.talla = r.talla
      } catch (e) { /* ignore */ }
    }
    payload.stock_actual = canonical.stock_actual ? Number(String(canonical.stock_actual).replace(/[^0-9.\-]/g,'')) : 0
    payload.stock_minimo = canonical.stock_minimo ? Number(String(canonical.stock_minimo).replace(/[^0-9.\-]/g,'')) : 0
    payload.origin = process.env.SYNC_ORIGIN || 'import'
    payload.updated_at = admin.firestore.FieldValue.serverTimestamp()

    const docRef = firestore.doc(`businesses/${businessId}/inventory/${String(payload.id || idVal)}`)
    if (dryRun) {
      console.log('[dry-run] would upload ingredient', String(payload.id || idVal), Object.keys(payload))
    } else {
      batch.set(docRef, payload, { merge: true })
      batchCount++
      uploaded++
      if (batchCount >= batchSize) {
        try { await batch.commit() } catch (e) { console.error('Batch commit error:', e && e.message) }
        batch = firestore.batch()
        batchCount = 0
      }
    }
  }

  if (!dryRun && batchCount > 0) {
    try { await batch.commit() } catch (e) { console.error('Final batch commit error:', e && e.message) }
  }
  console.log('Firestore upload (inventory) complete. dryRun=', dryRun, 'uploaded (approx):', dryRun ? 0 : uploaded)
})()
