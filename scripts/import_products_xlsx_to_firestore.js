const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')
const admin = require('firebase-admin')
const XLSX = require('xlsx')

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
const xlsxPath = argv['xlsx-path'] || argv._[0] || path.join(process.cwd(), 'Firebase', 'products.xlsx')
const businessId = argv['business-id'] || process.env.FIREBASE_BUSINESS_ID || 'default-business'
const batchSize = Number(argv['batch-size'] || 500)

if (!fs.existsSync(xlsxPath)) {
  console.error('XLSX no encontrado:', xlsxPath)
  process.exit(1)
}

initFirebase()
const dbPath = path.join(process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming')) || '.', 'cafeteria-pos', 'cafeteria.db')
const repoDb = path.join(__dirname, '..', 'cafeteria.db')
const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)
let db = null
if (dbFile) db = new Database(dbFile)

const firestore = admin.firestore()

function canonicalize(obj) {
  const canonical = {}
  for (const k of Object.keys(obj)) canonical[k.toLowerCase().replace(/\s+/g,'').replace(/\W+/g,'')] = obj[k]
  return canonical
}

async function run() {
  const wb = XLSX.readFile(xlsxPath, {cellDates:true})
  const sheetName = wb.SheetNames[0]
  const sheet = wb.Sheets[sheetName]
  const rows = XLSX.utils.sheet_to_json(sheet, {header:1, raw:false})
  if (!rows || rows.length === 0) { console.log('No rows in', xlsxPath); process.exit(0) }
  const header = rows[0].map(h => h == null ? '' : String(h).trim())
  const data = rows.slice(1).map(r => {
    const obj = {}
    for (let i = 0; i < header.length; i++) {
      const key = header[i] || ('col' + i)
      const val = (r && r[i] != null) ? r[i] : ''
      obj[key] = typeof val === 'string' ? val.trim() : val
    }
    return obj
  })

  console.log('Parsed rows:', data.length)

  let batch = firestore.batch()
  let batchCount = 0
  let total = 0

  for (const obj of data) {
    const canonical = canonicalize(obj)
    const id = canonical.id || canonical._id || null
    const payload = {}
    payload.id = id ? Number(id) : null
    payload.category = canonical.category || ''
    payload.subcategory = canonical.subcategory || ''
    payload.nombre = canonical.nombre || canonical.name || canonical.product_nombre || ''
    payload.price = canonical.precio ? Number(canonical.precio) : (canonical.price ? Number(canonical.price) : 0)
    payload.descripcion = canonical.descripcion || canonical.description || ''
    payload.image_url = canonical.image_url || canonical.imageurl || canonical.image || ''

    if (db) {
      try {
        if (payload.id && (!payload.nombre || payload.nombre === '')) {
          const r = db.prepare('SELECT nombre, name FROM products WHERE id = ?').get([payload.id])
          if (r) payload.nombre = r.nombre || r.name || ''
        }
      } catch (e) { }
    }

    const docId = payload.id ? String(payload.id) : String(Math.floor(Math.random()*1e12))
    payload.origin = process.env.SYNC_ORIGIN || 'import'
    payload.updated_at = admin.firestore.FieldValue.serverTimestamp()
    const docRef = firestore.doc(`businesses/${businessId}/products/${docId}`)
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
