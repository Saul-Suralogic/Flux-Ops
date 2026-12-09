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

const db = new Database(dbFile)

// ensure sales table has a `talla` column to store sizes
try {
  const salesCols = db.prepare("PRAGMA table_info(sales)").all()
  const salesColNames = salesCols.map(c => c.name)
  if (!salesColNames.includes('talla')) db.exec("ALTER TABLE sales ADD COLUMN talla TEXT DEFAULT ''")
} catch (e) { /* ignore if table missing or alter fails */ }

const argv = require('minimist')(process.argv.slice(2))
const csvPath = argv._[0] || process.argv[2] || path.join(process.cwd(), 'sales.csv')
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
const header = lines[0].split(',').map(h => h.trim().replace(/^\"|\"$/g, ''))
const rows = lines.slice(1)

// detect headers
const normalizedHeaderMap = {}
for (const h of header) {
  const n = String(h).toLowerCase().replace(/\s+/g,'').replace(/[^a-z0-9_]/g,'')
  normalizedHeaderMap[n] = h
}
console.log('Detected sales CSV headers:', Object.keys(normalizedHeaderMap).join(', '))
const req = ['product_id','productnombre','product_nombre','cantidad','total']
if (!req.some(r => normalizedHeaderMap[r])) console.warn('Warning: sales CSV may be missing expected product/quantity/total columns')



const products = db.prepare('SELECT id, nombre FROM products').all()
const prodById = {}
const prodByName = {}
for (const p of products) { prodById[String(p.id)] = p; prodByName[p.nombre] = p }

const staffList = db.prepare('SELECT id, nombre FROM staff').all()
const staffByName = {}
for (const s of staffList) staffByName[s.nombre] = s

let inserted = 0, skipped = 0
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
  // normalize keys (accept variants from Excel)
  const canonical = {}
  for (const k of Object.keys(obj)) canonical[k.toLowerCase().replace(/\s+/g,'').replace(/\W+/g,'')] = obj[k]
  const pid = canonical.product_id ? Number(canonical.product_id) : null
  let productId = null
  if (pid && prodById[String(pid)]) productId = pid
  else {
    // accept product, product_nombre, product_nom, productname
    const prodName = canonical.product || canonical.productnombre || canonical.productnom || canonical.productname || ''
    if (prodName && prodByName[prodName]) productId = prodByName[prodName].id
  }
  if (!productId) { skipped++; continue }
  const cantidad = (canonical.cantidad ? Number(canonical.cantidad) : (canonical.quantity ? Number(canonical.quantity) : 1))
  const total = canonical.total ? Number(canonical.total) : 0
  const talla = canonical.talla || ''
  let staffId = null
  if (canonical.staff_id) staffId = Number(canonical.staff_id)
  else {
    const staffName = canonical.staff || canonical.staffnombre || canonical.staff_nombre || ''
    if (staffName && staffByName[staffName]) staffId = staffByName[staffName].id
  }
  // normalize dates: accept dd/mm/yyyy or ISO
  const rawDate = canonical.created_at || canonical.date || canonical.createdat || ''
  let createdAt = null
  if (rawDate) {
    // try ISO first
    const dIso = new Date(rawDate)
    if (!isNaN(dIso.getTime())) createdAt = dIso.toISOString()
    else {
      // try dd/mm/yyyy or d/m/yyyy
      const m = rawDate.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:.*)$/)
      if (m) {
        const dd = m[1].padStart(2,'0')
        const mm = m[2].padStart(2,'0')
        const yyyy = m[3]
        createdAt = new Date(`${yyyy}-${mm}-${dd}T00:00:00Z`).toISOString()
      } else {
        createdAt = rawDate
      }
    }
  }
  const isDelivery = (canonical.is_delivery || canonical.isdelivery || canonical.delivery) ? (Number(canonical.is_delivery || canonical.isdelivery || (canonical.delivery==='1' || canonical.delivery==='true' ? 1 : 0))) : 0
  // include talla when inserting into sqlite (table altered above if needed)
  try {
    db.prepare('INSERT INTO sales (product_id, cantidad, total, is_delivery, staff_id, created_at, talla) VALUES (?,?,?,?,?,?,?)').run([productId, cantidad, total, isDelivery ? 1 : 0, staffId, createdAt, talla])
  } catch (e) {
    // fallback to previous insert if schema not available for some reason
    db.prepare('INSERT INTO sales (product_id, cantidad, total, is_delivery, staff_id, created_at) VALUES (?,?,?,?,?,?)').run([productId, cantidad, total, isDelivery ? 1 : 0, staffId, createdAt])
  }
  inserted++
}

console.log('Import sales: insertadas', inserted, 'omitidas', skipped)
db.close()

// helper to convert values to Firestore Timestamps
function toTs(val) {
  if (!val && val !== 0) return null
  try { const d = new Date(val); if (isNaN(d.getTime())) return null; return admin.firestore.Timestamp.fromDate(d) } catch (e) { return null }
}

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

    const pid = canonical.product_id ? Number(canonical.product_id) : null
    let productId = null
    if (pid) productId = pid
    else {
      const prodName = canonical.product || canonical.productnombre || canonical.productnom || canonical.productname || ''
      if (prodName) {
        productId = prodName
      }
    }

    const payload = {}
    payload.id = canonical.id ? Number(canonical.id) : null
    payload.product_id = productId
    payload.product_nombre = canonical.product_nombre || canonical.productnombre || canonical.product || ''
    payload.talla = canonical.talla || ''
    payload.staff_id = canonical.staff_id ? Number(canonical.staff_id) : null
    payload.staff_nombre = canonical.staff_nombre || canonical.staffnombre || canonical.staff || ''
    payload.cantidad = canonical.cantidad ? Number(canonical.cantidad) : (canonical.quantity ? Number(canonical.quantity) : 1)
    payload.total = canonical.total ? Number(canonical.total) : 0
    payload.is_delivery = !!(canonical.is_delivery || canonical.isdelivery || canonical.delivery)
    payload.created_at = toTs(canonical.created_at || canonical.date || canonical.createdat || '')
    payload.origin = process.env.SYNC_ORIGIN || 'import'
    payload.updated_at = admin.firestore.FieldValue.serverTimestamp()

    // if talla empty, try to read it from the local `sales` row inserted above
    if ((!payload.talla || String(payload.talla).trim() === '') && payload.id) {
      try {
        const r = db.prepare('SELECT talla FROM sales WHERE id = ?').get([payload.id])
        if (r && r.talla) payload.talla = r.talla
      } catch (e) { /* ignore */ }
    }

    const docId = payload.id ? String(payload.id) : String(Math.floor(Math.random()*1e12))
    const docRef = firestore.doc(`businesses/${businessId}/sales/${docId}`)
    if (dryRun) {
      console.log('[dry-run] would upload sales', docId, Object.keys(payload))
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
  console.log('Firestore upload (sales) complete. dryRun=', dryRun, 'uploaded (approx):', dryRun ? 0 : uploaded)
})()
