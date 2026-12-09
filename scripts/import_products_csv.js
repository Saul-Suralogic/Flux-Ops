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

// Reduce chance of SQLITE_BUSY when other processes read/write the DB
try {
  db.pragma('journal_mode = WAL')
  db.pragma('busy_timeout = 5000')
} catch (e) { /* ignore pragma failures */ }

// ensure product columns exist in the actual sqlite DB used by these scripts
try {
  const prodCols = db.prepare("PRAGMA table_info(products)").all()
  const colNames = prodCols.map(c => c.name)
  if (!colNames.includes('category')) db.exec("ALTER TABLE products ADD COLUMN category TEXT DEFAULT ''")
  if (!colNames.includes('subcategory')) db.exec("ALTER TABLE products ADD COLUMN subcategory TEXT DEFAULT ''")
  if (!colNames.includes('descripcion')) db.exec("ALTER TABLE products ADD COLUMN descripcion TEXT DEFAULT ''")
  if (!colNames.includes('image_url')) db.exec("ALTER TABLE products ADD COLUMN image_url TEXT DEFAULT ''")
} catch (e) { /* ignore, table might not exist yet */ }

const argv = require('minimist')(process.argv.slice(2))
const csvPath = argv._[0] || process.argv[2] || path.join(process.cwd(), 'products.csv')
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
const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
const rows = lines.slice(1)

// normalize header names to detect available columns
const normalizedHeaderMap = {}
for (const h of header) {
  const n = String(h).toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9_]/g, '')
  normalizedHeaderMap[n] = h
}
console.log('Detected product CSV headers:', Object.keys(normalizedHeaderMap).join(', '))
// basic expectations
const expected = ['id','nombre','name','precio','price']
const hasAny = expected.some(e => normalizedHeaderMap[e])
if (!hasAny) console.warn('Warning: products CSV may be missing expected name/price columns')

const prods = db.prepare('SELECT id, nombre FROM products').all()
const idMap = {}
const nameMap = {}
for (const p of prods) { idMap[String(p.id)] = p; nameMap[p.nombre] = p }

let created = 0, updated = 0

// prepare statements once for performance and to avoid re-preparing under load
const selectByIdStmt = db.prepare('SELECT * FROM products WHERE id = ?')
const selectByNameStmt = db.prepare('SELECT * FROM products WHERE nombre = ?')
const updateStmt = db.prepare("UPDATE products SET nombre = ?, precio = ?, category = ?, subcategory = ?, descripcion = ?, image_url = ?, updated_at = datetime('now'), synced = 0 WHERE id = ?")
const insertStmt = db.prepare('INSERT INTO products (nombre, precio, category, subcategory, descripcion, image_url) VALUES (?,?,?,?,?,?)')

const applyRows = db.transaction((rows) => {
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
    for (const k of Object.keys(obj)) canonical[k.toLowerCase()] = obj[k]
    const idVal = canonical.id ? Number(canonical.id) : (obj.id ? Number(obj.id) : null)
    const nombre = (canonical.nombre || canonical.name || obj.nombre || obj.name || '').trim()
    let precioRaw = (canonical.precio || canonical.price || obj.precio || obj.price || '')
    precioRaw = String(precioRaw).replace(/\s/g, '').replace(/,/g, '.')
    const precio = precioRaw ? Number(precioRaw.replace(/[^0-9.\-]/g, '')) : 0
    const image_url = (canonical.image_url || canonical.image || obj.image_url || obj.image || '').trim()
    const category = (canonical.category || obj.category || '').trim()
    const subcategory = (canonical.subcategory || obj.subcategory || '').trim()
    const descripcion = (canonical.descripcion || canonical.description || obj.descripcion || obj.description || '').trim()

    const existingById = idVal ? selectByIdStmt.get([idVal]) : null
    const existingByName = (!existingById && nombre) ? selectByNameStmt.get([nombre]) : null

    if (existingById) {
      updateStmt.run([
        nombre || existingById.nombre,
        isNaN(precio) ? (existingById.precio || 0) : precio,
        category || (existingById.category || ''),
        subcategory || (existingById.subcategory || ''),
        descripcion || (existingById.descripcion || ''),
        image_url || (existingById.image_url || ''),
        idVal
      ])
      updated++
    } else if (existingByName) {
      updateStmt.run([
        nombre || existingByName.nombre,
        isNaN(precio) ? (existingByName.precio || 0) : precio,
        category || (existingByName.category || ''),
        subcategory || (existingByName.subcategory || ''),
        descripcion || (existingByName.descripcion || ''),
        image_url || (existingByName.image_url || ''),
        existingByName.id
      ])
      updated++
    } else {
      insertStmt.run([
        nombre || 'Unnamed',
        isNaN(precio) ? 0 : precio,
        category || '',
        subcategory || '',
        descripcion || '',
        image_url || ''
      ])
      created++
    }
  }
})

try {
  applyRows(rows)
  console.log('Import completo. Creado:', created, 'Actualizado:', updated)
} catch (err) {
  console.error('Error durante importación:', err && err.message || err)
  process.exitCode = 1
}
db.close()

// Optional: upload to Firestore using the parsed CSV rows
;(async function(){
  if (!uploadFirestore) return
  initFirebase()
  const firestore = admin.firestore()
  let batch = firestore.batch()
  let batchCount = 0
  let uploaded = 0
  // reuse header and rows parsed above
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
    payload.category = canonical.category || ''
    payload.subcategory = canonical.subcategory || ''
    payload.nombre = canonical.nombre || canonical.name || ''
    payload.precio = canonical.precio ? Number(String(canonical.precio).replace(/[^0-9.\-]/g,'')) : (canonical.price ? Number(String(canonical.price).replace(/[^0-9.\-]/g,'')) : 0)
    payload.descripcion = canonical.descripcion || canonical.description || ''
    payload.image_url = canonical.image_url || canonical.imageurl || canonical.image || ''
    payload.origin = process.env.SYNC_ORIGIN || 'import'
    payload.updated_at = admin.firestore.FieldValue.serverTimestamp()

    const docRef = firestore.doc(`businesses/${businessId}/products/${String(payload.id || idVal)}`)
    if (dryRun) {
      console.log('[dry-run] would upload product', String(payload.id || idVal), Object.keys(payload))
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
  console.log('Firestore upload (products) complete. dryRun=', dryRun, 'uploaded (approx):', dryRun ? 0 : uploaded)
})()
