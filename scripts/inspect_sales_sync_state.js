const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')

function findDbFile() {
  const dbPath = path.join(process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming')) || '.', 'cafeteria-pos', 'cafeteria.db')
  const repoDb = path.join(__dirname, '..', 'cafeteria.db')
  return fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)
}

function parseCsvIds(csvPath) {
  if (!fs.existsSync(csvPath)) return []
  const text = fs.readFileSync(csvPath, 'utf8')
  const lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim())
  const header = lines[0].split(',').map(h => h.trim().toLowerCase())
  const idIdx = header.findIndex(h => ['id','_id','rowid'].includes(h.replace(/"/g, '')))
  if (idIdx === -1) return []
  const ids = []
  for (let i = 1; i < lines.length; i++) {
    const row = lines[i]
    const cols = []
    let cur = '', inQ = false
    for (let j = 0; j < row.length; j++) {
      const ch = row[j]
      if (ch === '"') { inQ = !inQ; continue }
      if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
      cur += ch
    }
    if (cur.length || row.endsWith(',')) cols.push(cur)
    const rawId = (cols[idIdx] || '').trim()
    if (rawId) ids.push(String(Number(rawId)))
  }
  return ids
}

function run() {
  const csvPath = process.argv[2] || path.join(process.cwd(), 'sales.csv')
  const dbFile = findDbFile()
  if (!dbFile) {
    console.error('No local cafeteria.db found. Checked APPDATA and repo.')
    process.exit(1)
  }
  const db = new Database(dbFile, { readonly: true })

  const totalRows = db.prepare('SELECT COUNT(*) as c FROM sales').get().c
  const syncedRows = db.prepare('SELECT COUNT(*) as c FROM sales WHERE synced = 1').get().c
  const notSyncedRows = db.prepare('SELECT COUNT(*) as c FROM sales WHERE synced != 1 OR synced IS NULL').get().c

  const sampleSynced = db.prepare('SELECT id, created_at, total FROM sales WHERE synced = 1 LIMIT 10').all()
  const sampleNotSynced = db.prepare('SELECT id, created_at, total FROM sales WHERE synced != 1 OR synced IS NULL LIMIT 10').all()

  const csvIds = parseCsvIds(csvPath)

  // check CSV vs DB existence
  const missingInDb = []
  const stmt = db.prepare('SELECT id FROM sales WHERE id = ?')
  for (const cid of csvIds) {
    const row = stmt.get([Number(cid)])
    if (!row) missingInDb.push(cid)
  }

  console.log('Local DB file:', dbFile)
  console.log('Total rows in sales table:', totalRows)
  console.log('Rows with synced=1:', syncedRows)
  console.log('Rows not synced:', notSyncedRows)
  console.log('CSV rows parsed:', csvIds.length)
  console.log('CSV ids missing in DB (count):', missingInDb.length)
  if (missingInDb.length) console.log('Sample missing ids:', missingInDb.slice(0,10))
  console.log('\nSample rows with synced=1:')
  console.log(sampleSynced)
  console.log('\nSample rows not synced:')
  console.log(sampleNotSynced)
  process.exit(0)
}

run()
