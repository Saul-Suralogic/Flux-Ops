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
    console.error('No Firebase credential found. Set FIREBASE_SERVICE_ACCOUNT or GOOGLE_APPLICATION_CREDENTIALS')
    process.exit(1)
  } catch (e) {
    console.error('Error initializing Firebase:', e && e.message)
    process.exit(1)
  }
}

async function run() {
  const argv = require('minimist')(process.argv.slice(2))
  const businessId = argv['business-id'] || process.env.FIREBASE_BUSINESS_ID || 'default-business'

  initFirebase()
  const firestore = admin.firestore()

  console.log('Fetching remote sales docs for business:', businessId)
  const snap = await firestore.collection(`businesses/${businessId}/sales`).get()
  console.log('Remote docs fetched:', snap.size)

  // open local DB
  const dbPath = path.join(process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming')) || '.', 'cafeteria-pos', 'cafeteria.db')
  const repoDb = path.join(__dirname, '..', 'cafeteria.db')
  const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)
  if (!dbFile) {
    console.error('No local cafeteria.db found (checked APPDATA and repo). Aborting.')
    process.exit(1)
  }

  const db = new Database(dbFile, { readonly: true })
  const selectStmt = db.prepare('SELECT id FROM sales WHERE id = ?')

  const missing = []
  snap.forEach(doc => {
    const docId = doc.id
    const num = Number(docId)
    let exists = false
    if (!isNaN(num)) {
      const row = selectStmt.get([num])
      exists = !!row
    }
    if (!exists) {
      missing.push({ id: docId, data: doc.data() })
    }
  })

  console.log('Missing remote docs count (no local row):', missing.length)

  const reportsDir = path.join(process.cwd(), 'reports')
  if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir)
  const outPath = path.join(reportsDir, `missing_remote_sales_${Date.now()}.json`)
  fs.writeFileSync(outPath, JSON.stringify({ businessId, missingCount: missing.length, missing }, null, 2), 'utf8')
  console.log('Report written to', outPath)

  const sample = missing.slice(0, 10).map(m => ({ id: m.id, sample: m.data }))
  console.log('Sample missing (first 10):')
  console.log(sample)
  process.exit(0)
}

run().catch(e => { console.error('Error:', e && e.message); process.exit(1) })
