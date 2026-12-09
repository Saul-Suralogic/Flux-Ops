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

const argv = require('minimist')(process.argv.slice(2))
const dryRun = !!argv['dry-run'] || !!argv['dryrun']
const csvPath = argv['csv-path'] || argv._[0] || path.join(process.cwd(), 'sales.csv')
const businessId = argv['business-id'] || process.env.FIREBASE_BUSINESS_ID || 'default-business'
const batchSize = Number(argv['batch-size'] || 500)

if (!fs.existsSync(csvPath)) {
  console.error('CSV no encontrado:', csvPath)
  process.exit(1)
}

initFirebase()
const dbPath = path.join(process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming')) || '.', 'cafeteria-pos', 'cafeteria.db')
const repoDb = path.join(__dirname, '..', 'cafeteria.db')
const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)
let db = null
if (dbFile) db = new Database(dbFile)

const firestore = admin.firestore()

function parseCsvText(text) {
  const lines = text.replace(/\r/g,'').split('\n').filter(l => l.trim().length)
  const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
  const rows = lines.slice(1)
  const parsed = []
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
    parsed.push({ raw: row, obj, header })
  }
  return { header, parsed }
}

function canonicalize(obj) {
  const canonical = {}
  for (const k of Object.keys(obj)) canonical[k.toLowerCase().replace(/\s+/g,'').replace(/\W+/g,'')] = obj[k]
  return canonical
}

function toTs(val) {
  if (!val && val !== 0) return null
  try { const d = new Date(val); if (isNaN(d.getTime())) return null; return admin.firestore.Timestamp.fromDate(d) } catch (e) { return null }
}

async function run() {
  const text = fs.readFileSync(csvPath, 'utf8')
  const { parsed } = parseCsvText(text)
  console.log('Parsed rows:', parsed.length)

  const batches = []
  let batch = firestore.batch()
  let batchCount = 0
  let total = 0

  for (const p of parsed) {
    const obj = p.obj
    const canonical = canonicalize(obj)
    const id = canonical.id || canonical._id || canonical.rowid || null
    const payload = {}
    payload.id = id ? Number(id) : null
    payload.product_id = canonical.product_id ? Number(canonical.product_id) : (canonical.product ? Number(canonical.product) : null)
    payload.product_nombre = canonical.product_nombre || canonical.productnombre || canonical.productnom || canonical.product || ''
    payload.staff_id = canonical.staff_id ? Number(canonical.staff_id) : null
    payload.staff_nombre = canonical.staff_nombre || canonical.staffnombre || canonical.staff || ''
    payload.cantidad = canonical.cantidad ? Number(canonical.cantidad) : (canonical.quantity ? Number(canonical.quantity) : 1)
    payload.total = canonical.total ? Number(canonical.total) : 0
    payload.is_delivery = !!(canonical.is_delivery || canonical.isdelivery || canonical.delivery)
    payload.created_at = toTs(canonical.created_at || canonical.date || canonical.createdat || '')

    // if ids exist, try to lookup names from local DB
    if (db) {
      try {
        if (payload.product_id && (!payload.product_nombre || payload.product_nombre === '')) {
          const r = db.prepare('SELECT nombre, name FROM products WHERE id = ?').get([payload.product_id])
          if (r) payload.product_nombre = r.nombre || r.name || ''
        }
        if (payload.staff_id && (!payload.staff_nombre || payload.staff_nombre === '')) {
          const s = db.prepare('SELECT nombre, name FROM staff WHERE id = ?').get([payload.staff_id])
          if (s) payload.staff_nombre = s.nombre || s.name || ''
        }
      } catch (e) { /* ignore DB lookup errors */ }
    }

    const docId = payload.id ? String(payload.id) : String(Math.floor(Math.random()*1e12))
    // mark origin and updated_at for idempotency and listener filtering
    payload.origin = process.env.SYNC_ORIGIN || 'import'
    payload.updated_at = admin.firestore.FieldValue.serverTimestamp()
    const docRef = firestore.doc(`businesses/${businessId}/sales/${docId}`)
    if (dryRun) {
      console.log('[dry-run] would upload', docId, Object.keys(payload))
    } else {
      batch.set(docRef, payload, { merge: true })
      batchCount++
      if (batchCount >= batchSize) {
        try { await batch.commit() } catch (e) { console.error('Batch commit error:', e && e.message) }
        total += batchCount
        batch = firestore.batch()
        batchCount = 0
      }
    }
  }

  if (!dryRun && batchCount > 0) {
    try { await batch.commit() } catch (e) { console.error('Final batch commit error:', e && e.message) }
    total += batchCount
  }

  console.log('Done. uploaded (approx):', dryRun ? 0 : total)
  process.exit(0)
}

run().catch(e => { console.error('Error:', e && e.message); process.exit(1) })
