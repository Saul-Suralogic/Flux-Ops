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

  const docIds = []
  snap.forEach(d => docIds.push(d.id))

  // locate local DB
  const dbPath = path.join(process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming')) || '.', 'cafeteria-pos', 'cafeteria.db')
  const repoDb = path.join(__dirname, '..', 'cafeteria.db')
  const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)
  if (!dbFile) {
    console.error('No local cafeteria.db found (checked APPDATA and repo). Aborting.')
    process.exit(1)
  }

  console.log('Opening local DB:', dbFile)
  const db = new Database(dbFile)

  const updateStmt = db.prepare('UPDATE sales SET synced = 1 WHERE id = ?')
  const selectStmt = db.prepare('SELECT id, synced FROM sales WHERE id = ?')

  let updated = 0
  for (const docId of docIds) {
    // try numeric id
    const num = Number(docId)
    if (!isNaN(num)) {
      const row = selectStmt.get([num])
      if (row && row.synced !== 1) {
        const res = updateStmt.run([num])
        if (res.changes && res.changes > 0) updated += res.changes
      }
    }
  }

  console.log('Rows marked as synced:', updated)
  process.exit(0)
}

run().catch(e => { console.error('Error:', e && e.message); process.exit(1) })
