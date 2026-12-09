const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')
const admin = require('firebase-admin')

function parseArgs(argv) {
  const flags = new Set(argv.slice(2))
  return {
    localOnly: flags.has('--local-only'),
    remoteOnly: flags.has('--remote-only'),
    businessId: process.env.FIREBASE_BUSINESS_ID || 'default-business',
  }
}

function resolveCandidateDbFiles() {
  const out = []
  const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
  const appDb = appData ? path.join(appData, 'cafeteria-pos', 'cafeteria.db') : null
  const repoDb = path.join(process.cwd(), 'cafeteria.db')
  if (appDb && fs.existsSync(appDb)) out.push(appDb)
  if (fs.existsSync(repoDb) && !out.includes(repoDb)) out.push(repoDb)
  return out
}

function backupFile(filePath) {
  const backupPath = `${filePath}.${Date.now()}.bak`
  fs.copyFileSync(filePath, backupPath)
  return backupPath
}

function tableExists(db, tableName) {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get([tableName])
  return !!row
}

function rewriteSalesCsv(csvPath) {
  const header = ['id','order_id','ticket_id','product_id','product_nombre','staff_id','staff_nombre','cantidad','total','is_delivery','delivery_range','courtesy_percent','order_name','payment_method','ticket','created_at'].join(',')
  fs.writeFileSync(csvPath, header + '\r\n')
}

function clearLocalHistory() {
  const dbFiles = resolveCandidateDbFiles()
  if (!dbFiles.length) {
    console.log('No local DB files found. Skipping local cleanup.')
    return
  }

  for (const dbFile of dbFiles) {
    const backupPath = backupFile(dbFile)
    console.log('Backup created:', backupPath)

    const db = new Database(dbFile)
    try {
      const tx = db.transaction(() => {
        if (tableExists(db, 'sales')) db.prepare('DELETE FROM sales').run()
        if (tableExists(db, 'orders')) db.prepare('DELETE FROM orders').run()
        if (tableExists(db, 'tickets')) db.prepare('DELETE FROM tickets').run()
        try {
          db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('sales','orders','tickets')").run()
        } catch (e) {
          // sqlite_sequence may not exist depending on DB mode
        }
      })
      tx()
      console.log('Local cleanup completed for DB:', dbFile)
    } finally {
      db.close()
    }
  }

  const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
  const csvTargets = [path.join(process.cwd(), 'sales.csv')]
  if (appData) csvTargets.push(path.join(appData, 'cafeteria-pos', 'sales.csv'))
  for (const csvPath of csvTargets) {
    try {
      if (fs.existsSync(csvPath)) {
        const backupPath = backupFile(csvPath)
        console.log('CSV backup created:', backupPath)
      }
      rewriteSalesCsv(csvPath)
      console.log('Rewritten sales CSV:', csvPath)
    } catch (e) {
      console.warn('Could not rewrite sales CSV:', csvPath, e && e.message)
    }
  }
}

function initFirebase() {
  if (admin.apps.length) return

  const inlineServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT
  if (inlineServiceAccount) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(inlineServiceAccount)) })
    return
  }

  const explicitCredPath = process.env.GOOGLE_APPLICATION_CREDENTIALS
  if (explicitCredPath && fs.existsSync(explicitCredPath)) {
    admin.initializeApp({ credential: admin.credential.cert(require(explicitCredPath)) })
    return
  }

  const repoCredPath = path.join(process.cwd(), 'secrets', 'service-account.json')
  if (fs.existsSync(repoCredPath)) {
    admin.initializeApp({ credential: admin.credential.cert(require(repoCredPath)) })
    return
  }

  throw new Error('No Firebase credential found. Set GOOGLE_APPLICATION_CREDENTIALS or provide secrets/service-account.json')
}

async function deleteCollection(db, collectionPath) {
  let deleted = 0
  while (true) {
    const snap = await db.collection(collectionPath).limit(400).get()
    if (snap.empty) break
    const batch = db.batch()
    for (const doc of snap.docs) {
      batch.delete(doc.ref)
      deleted += 1
    }
    await batch.commit()
  }
  return deleted
}

async function clearRemoteHistory(businessId) {
  initFirebase()
  const db = admin.firestore()
  const collections = ['sales', 'orders', 'tickets']
  for (const name of collections) {
    const collectionPath = `businesses/${businessId}/${name}`
    const deleted = await deleteCollection(db, collectionPath)
    console.log(`Deleted ${deleted} docs from ${collectionPath}`)
  }
}

async function main() {
  const args = parseArgs(process.argv)
  if (!args.remoteOnly) clearLocalHistory()
  if (!args.localOnly) await clearRemoteHistory(args.businessId)
}

main().catch((error) => {
  console.error('reset_pos_history failed:', error && error.message)
  process.exit(1)
})