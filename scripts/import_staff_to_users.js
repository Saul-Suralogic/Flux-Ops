/*
  scripts/import_staff_to_users.js
  Import staff docs from Firestore into local `users` table (hash passwords)

  Usage (on client machine with Node installed):
    node scripts/import_staff_to_users.js

  The script will locate service account JSON via:
    - process.env.GOOGLE_APPLICATION_CREDENTIALS
    - resources/secrets/service-account.json (packaged path)
    - ./secrets/service-account.json

  And the DB path via (in order):
    - process.env.DB_PATH
    - %APPDATA%\flux-ops\cafeteria.db
    - %APPDATA%\cafeteria-pos\cafeteria.db
    - ./cafeteria.db
*/
const admin = require('firebase-admin')
const Database = require('better-sqlite3')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

function findServiceAccount() {
  const env = process.env.GOOGLE_APPLICATION_CREDENTIALS
  if (env && fs.existsSync(env)) return env
  const resCandidates = []
  try { resCandidates.push(path.join(process.resourcesPath || process.cwd(), 'secrets', 'service-account.json')) } catch (e) {}
  resCandidates.push(path.join(process.cwd(), 'secrets', 'service-account.json'))
  for (const c of resCandidates) if (fs.existsSync(c)) return c
  return null
}

function findDbPath() {
  if (process.env.DB_PATH && fs.existsSync(process.env.DB_PATH)) return process.env.DB_PATH
  const appdata = process.env.APPDATA || process.env.LocalAppData || null
  if (appdata) {
    const p1 = path.join(appdata, 'flux-ops', 'cafeteria.db')
    const p2 = path.join(appdata, 'cafeteria-pos', 'cafeteria.db')
    if (fs.existsSync(p1)) return p1
    if (fs.existsSync(p2)) return p2
  }
  const repoDb = path.join(process.cwd(), 'cafeteria.db')
  if (fs.existsSync(repoDb)) return repoDb
  return null
}

async function main() {
  const sa = findServiceAccount()
  if (!sa) {
    console.error('service account JSON not found. Set GOOGLE_APPLICATION_CREDENTIALS or place secrets/service-account.json')
    process.exit(1)
  }
  console.log('using service account:', sa)
  admin.initializeApp({ credential: admin.credential.cert(require(sa)) })

  const dbPath = findDbPath()
  if (!dbPath) {
    console.error('local DB not found. Set DB_PATH or ensure app installed with DB at %APPDATA%\\flux-ops\\cafeteria.db')
    process.exit(1)
  }
  console.log('using DB:', dbPath)
  const db = new Database(dbPath)

  const businessId = process.env.FIREBASE_BUSINESS_ID || 'default-business'
  const snap = await admin.firestore().collection(`businesses/${businessId}/staff`).get()
  console.log('found staff docs:', snap.size)

  const insertStmt = db.prepare('INSERT INTO users (username,password_hash,role,created_at) VALUES (?,?,?,datetime(\'now\'))')
  const updateStmt = db.prepare('UPDATE users SET password_hash = ?, role = ? WHERE username = ?')
  const selectStmt = db.prepare('SELECT id FROM users WHERE username = ?')

  let imported = 0
  for (const doc of snap.docs) {
    const s = doc.data() || {}
    const username = String(s.nombre || s.id || doc.id).trim()
    const rawPass = String(s.password || username || 'changeme')
    const role = String(s.role || 'operator')
    const hash = crypto.createHash('sha256').update(rawPass).digest('hex')
    try {
      const exists = selectStmt.get(username)
      if (exists) {
        updateStmt.run(hash, role, username)
      } else {
        insertStmt.run(username, hash, role)
      }
      console.log('imported user:', username)
      imported++
    } catch (e) {
      console.error('failed for', username, e && e.message)
    }
  }
  console.log('done. imported/updated:', imported)
  process.exit(0)
}

main().catch(e => { console.error('fatal', e && e.message); process.exit(1) })
