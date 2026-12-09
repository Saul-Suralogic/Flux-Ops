const admin = require('firebase-admin')
const fs = require('fs')
const path = require('path')

function init() {
  try {
    const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(__dirname, '..', 'secrets', 'service-account.json')
    if (!fs.existsSync(saPath)) {
      console.error('Service account JSON not found at', saPath)
      process.exit(1)
    }
    const sa = require(saPath)
    admin.initializeApp({ credential: admin.credential.cert(sa) })
    return admin.firestore()
  } catch (e) {
    console.error('init error', e && e.message)
    process.exit(1)
  }
}

async function main() {
  const db = init()
  try {
    const businessId = process.argv[2] || process.env.FIREBASE_BUSINESS_ID || 'test-business'
    const docRef = db.doc(`businesses/${businessId}/diagnostic/connection_test`)
    await docRef.set({ ok: true, ts: admin.firestore.FieldValue.serverTimestamp() })
    console.log('Wrote test document to businesses/' + businessId + '/__diagnostic__/connection_test')
    process.exit(0)
  } catch (e) {
    console.error('Write failed:', e && e.code, e && e.message)
    process.exit(2)
  }
}

main()
