const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')
const admin = require('firebase-admin')

function resolveDbFile() {
  const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
  const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')
  const repoDb = path.join(__dirname, '..', 'cafeteria.db')
  return fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)
}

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
const markSynced = !!argv['mark-synced'] || !!argv['marksynced']
const businessId = argv['business-id'] || process.env.FIREBASE_BUSINESS_ID || 'default-business'
const tablesArg = argv['tables'] || argv['table'] || ''
const selectedTables = tablesArg ? String(tablesArg).split(',').map(s => s.trim()).filter(Boolean) : null

const dbFile = resolveDbFile()
if (!dbFile) {
  console.error('No se encontró cafeteria.db en %APPDATA% ni en el repo. Revisar la ruta.')
  process.exit(1)
}

initFirebase()
const db = new Database(dbFile, { readonly: false })
const firestore = admin.firestore()

const defaultTables = ['products','staff','sales','recipes','ingredients','lots','stock_movements']
const tables = selectedTables || defaultTables

async function uploadTable(table) {
  try {
    const rows = db.prepare(`SELECT * FROM ${table}`).all()
    console.log(`Table ${table}: rows=${rows.length}`)
    let uploaded = 0
    for (const row of rows) {
      const id = row.id || row.ID || row._id
      if (id === undefined || id === null) continue

      // helper to convert values to Firestore Timestamps
      const toTs = (val) => {
        if (!val && val !== 0) return null
        try { const d = new Date(val); if (isNaN(d.getTime())) return null; return admin.firestore.Timestamp.fromDate(d) } catch (e) { return null }
      }

      // Build a filtered payload with only requested fields.
      // Use a different mapping for `sales` vs product-like tables.
      const payload = {}
      if (table === 'sales') {
        payload.id = Number(id)
        payload.product_id = row.product_id || row.productId || row.product || null
        payload.product_nombre = row.product_nombre || row.product_name || row.nombre || ''
        payload.staff_id = row.staff_id || row.staffId || null
        payload.staff_nombre = row.staff_nombre || row.staff_name || row.staff || ''
        // If ids are present, try to look up canonical names from local tables
        try {
          const pid = payload.product_id != null ? Number(payload.product_id) : null
          if (pid) {
            const p = db.prepare('SELECT nombre, name FROM products WHERE id = ?').get([pid])
            if (p && (!payload.product_nombre || String(payload.product_nombre).trim() === '')) {
              payload.product_nombre = p.nombre || p.name || ''
            }
          }
        } catch (e) { /* ignore lookup errors */ }
        try {
          const sid = payload.staff_id != null ? Number(payload.staff_id) : null
          if (sid) {
            const s = db.prepare('SELECT nombre, name FROM staff WHERE id = ?').get([sid])
            if (s && (!payload.staff_nombre || String(payload.staff_nombre).trim() === '')) {
              payload.staff_nombre = s.nombre || s.name || ''
            }
          }
        } catch (e) { /* ignore lookup errors */ }
        if (row.cantidad !== undefined && row.cantidad !== null) payload.cantidad = Number(row.cantidad)
        if (row.total !== undefined && row.total !== null) payload.total = Number(row.total)
        payload.is_delivery = !!(row.is_delivery || row.isDelivery || row.delivery)
        payload.created_at = toTs(row.created_at || row.createdAt || row['created at'])
      } else {
        // strings
        payload.category = row.category || ''
        payload.subcategory = row.subcategory || ''
        payload.nombre = row.nombre || row.name || ''
        payload.descripcion = row.descripcion || row.description || ''
        payload.image_url = row.image_url || row.image || ''
        payload.sync_status = row.sync_status || (row.synced ? (row.synced ? 'synced' : 'pending') : 'pending')
        // numeric
        if (row.precio !== undefined && row.precio !== null) payload.precio = Number(row.precio)
        // ids
        payload.id = Number(id)

        // timestamps: created_at and updated_at (keep updated_at even if null)
        payload.created_at = toTs(row.created_at || row.createdAt || row['created at'])
        payload.updated_at = toTs(row.updated_at || row.updatedAt || row['updated at'])
      }

      // write to Firestore under businesses/<id>/products (table name used below)
      const docRef = firestore.doc(`businesses/${businessId}/${table}/${String(id)}`)
      if (dryRun) {
        console.log('[dry-run] would upload', table, id, Object.keys(payload))
      } else {
        try {
          await docRef.set(payload, { merge: true })
          uploaded++
          if (markSynced) {
            try { db.prepare(`UPDATE ${table} SET synced = 1, last_synced_at = datetime('now') WHERE id = ?`).run([id]) } catch (e) { /* ignore if columns missing */ }
          }
        } catch (e) {
          console.error('Error uploading table', table, id, e && e.message)
        }
      }
    }
    return { count: rows.length, uploaded }
  } catch (e) {
    console.error('Error uploading table', table, e && e.message)
    return { count: 0, uploaded: 0 }
  }
}

(async function main(){
  console.log('Import to Firestore - dryRun=', dryRun, 'markSynced=', markSynced, 'businessId=', businessId)
  const summary = {}
  for (const t of tables) {
    const res = await uploadTable(t)
    summary[t] = res
  }
  console.log('Done. Summary:', summary)
  db.close()
  process.exit(0)
})()
