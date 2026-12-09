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
const local = !!argv['local']
const businessId = argv['business-id'] || process.env.FIREBASE_BUSINESS_ID || 'default-business'

initFirebase()
const firestore = admin.firestore()

async function deleteFirestoreUnnamed() {
  try {
    const col = firestore.collection(`businesses/${businessId}/products`)
    const q = await col.where('nombre', '==', 'Unnamed').get()
    if (q.empty) {
      console.log('No Firestore documents with nombre == "Unnamed" found.')
      return { count: 0 }
    }
    let deleted = 0
    for (const doc of q.docs) {
      if (dryRun) {
        console.log('[dry-run] would delete doc', doc.id)
      } else {
        await doc.ref.delete()
        console.log('deleted doc', doc.id)
        deleted++
      }
    }
    return { count: q.size, deleted }
  } catch (e) {
    console.error('Error deleting from Firestore:', e && e.message)
    return { count: 0 }
  }
}

function deleteLocalUnnamed() {
  const dbFile = resolveDbFile()
  if (!dbFile) {
    console.warn('No local DB found; skipping local delete')
    return { affected: 0 }
  }
  const db = new Database(dbFile)
  try {
    const info = db.prepare('DELETE FROM products WHERE nombre = ?').run(['Unnamed'])
    db.close()
    return { affected: info.changes }
  } catch (e) {
    db.close()
    console.error('Local delete error', e && e.message)
    return { affected: 0 }
  }
}

(async function main(){
  console.log('delete_unnamed_products - dryRun=', dryRun, 'local=', local, 'businessId=', businessId)
  const res = await deleteFirestoreUnnamed()
  console.log('Firestore matched:', res.count, 'deleted:', res.deleted || 0)
  if (local) {
    if (dryRun) {
      console.log('[dry-run] would delete local products with nombre=Unnamed')
    } else {
      const r2 = deleteLocalUnnamed()
      console.log('Local rows deleted:', r2.affected)
    }
  }
  process.exit(0)
})()
