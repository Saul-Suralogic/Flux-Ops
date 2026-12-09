const admin = require('firebase-admin')
const Database = require('better-sqlite3')
const path = require('path')
const fs = require('fs')

function formatTimestampLike(value) {
  if (!value) return null
  try {
    if (typeof value === 'object' && typeof value.toDate === 'function') return value.toDate().toISOString()
  } catch (e) {}
  return String(value)
}

async function main() {
  const businessId = process.env.FIREBASE_BUSINESS_ID || 'default-business'
  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(process.cwd(), 'secrets', 'service-account.json')
  if (!fs.existsSync(credPath)) throw new Error(`Missing credential file: ${credPath}`)
  admin.initializeApp({ credential: admin.credential.cert(require(credPath)) })

  const snap = await admin.firestore().collection(`businesses/${businessId}/orders`).orderBy('updated_at', 'desc').limit(10).get()
  console.log('REMOTE_COUNT', snap.size)
  for (const doc of snap.docs) {
    const data = doc.data() || {}
    console.log('REMOTE_DOC', doc.id, {
      status: data.status || null,
      cancelled_at: formatTimestampLike(data.cancelled_at),
      updated_at: formatTimestampLike(data.updated_at),
      created_at: formatTimestampLike(data.created_at),
    })
  }

  const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
  const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')
  if (!fs.existsSync(dbPath)) {
    console.log('LOCAL_DB_MISSING', dbPath)
    return
  }

  const db = new Database(dbPath)
  try {
    const rows = db.prepare('SELECT id, status, cancelled_at, updated_at, created_at FROM orders ORDER BY id ASC').all()
    console.log('LOCAL_COUNT', rows.length)
    for (const row of rows.slice(-10)) console.log('LOCAL_ROW', row)
  } finally {
    db.close()
  }
}

main().catch((error) => {
  console.error('debug_orders_state failed:', error && error.message)
  process.exit(1)
})