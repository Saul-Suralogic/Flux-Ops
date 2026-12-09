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
  if (lines.length < 2) return []
  const header = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/"/g,''))
  const idIdx = header.findIndex(h => ['id','_id','rowid'].includes(h))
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
    if (!rawId) continue
    const num = Number(rawId)
    if (!isNaN(num)) ids.push(num)
  }
  // dedupe
  return Array.from(new Set(ids))
}

function run() {
  const argv = require('minimist')(process.argv.slice(2))
  const csvPath = argv['csv-path'] || argv._[0] || path.join(process.cwd(), 'sales.csv')
  const ids = parseCsvIds(csvPath)
  if (!ids.length) {
    console.log('No IDs found in CSV:', csvPath); process.exit(0)
  }
  const dbFile = findDbFile()
  if (!dbFile) {
    console.error('No local cafeteria.db found. Checked APPDATA and repo.'); process.exit(1)
  }
  const db = new Database(dbFile)

  const selectStmt = db.prepare('SELECT id, synced FROM sales WHERE id = ?')
  const updateStmt = db.prepare('UPDATE sales SET synced = 1 WHERE id = ? AND (synced IS NULL OR synced != 1)')

  let updated = 0
  let already = 0

  const trx = db.transaction((list) => {
    for (const id of list) {
      const row = selectStmt.get([id])
      if (!row) continue
      if (row.synced === 1) { already += 1; continue }
      const res = updateStmt.run([id])
      if (res.changes && res.changes > 0) updated += res.changes
    }
  })

  trx(ids)

  console.log('IDs processed:', ids.length)
  console.log('Rows updated (set synced=1):', updated)
  console.log('Rows already synced:', already)
  process.exit(0)
}

run()
