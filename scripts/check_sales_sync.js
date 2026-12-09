const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')

const repoRoot = process.cwd()
const csvPath = path.join(repoRoot, 'sales.csv')
// Prefer app data DB used by the running app, fallback to repo DB
const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const appDb = appData ? path.join(appData, 'cafeteria-pos', 'cafeteria.db') : null
const repoDb = path.join(repoRoot, 'cafeteria.db')
const dbPath = (appDb && require('fs').existsSync(appDb)) ? appDb : repoDb

if (!fs.existsSync(csvPath)) {
  console.error('sales.csv not found at', csvPath)
  process.exit(2)
}
if (!fs.existsSync(dbPath)) {
  console.error('cafeteria.db not found at', dbPath)
  process.exit(2)
}

const csv = fs.readFileSync(csvPath, 'utf8').split(/\r?\n/).filter(Boolean)
const headers = csv[0]
const csvRows = {}

const parseCsvLine = (line) => {
  const res = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i+1] === '"') { cur += '"'; i++; continue }
      inQuotes = !inQuotes
      continue
    }
    if (ch === ',' && !inQuotes) { res.push(cur); cur = ''; continue }
    cur += ch
  }
  res.push(cur)
  return res
}

for (let i = 1; i < csv.length; i++) {
  const cols = parseCsvLine(csv[i])
  const id = cols[0]
  csvRows[id] = csvRows[id] || []
  csvRows[id].push(cols)
}

const db = new Database(dbPath, { readonly: true })
const rows = db.prepare('SELECT id, product_id, cantidad, total, staff_id, created_at FROM sales ORDER BY id ASC').all()

let mismatches = 0
let missingInCsv = 0
const examples = []

for (const r of rows) {
  const id = String(r.id)
  if (!csvRows[id]) {
    missingInCsv++
    if (examples.length < 10) examples.push({ type: 'missing', id, row: r })
    continue
  }
  const candidates = csvRows[id]
  // compare first candidate
  const c = candidates[0]
  const csvProduct = c[1]
  const csvQty = Number(c[5])
  const csvTotal = Number(c[6])
  const csvCreated = c[7]

  if (String(r.product_id) !== String(csvProduct) || Number(r.cantidad) !== csvQty || Number(r.total) !== csvTotal || String(r.created_at) !== String(csvCreated)) {
    mismatches++
    if (examples.length < 10) examples.push({ type: 'mismatch', id, db: r, csv: c })
  }
}

const csvIds = Object.keys(csvRows).map(x => x).sort((a,b)=>Number(a)-Number(b))
const dbIds = rows.map(r => String(r.id))
const extraInCsv = csvIds.filter(id => !dbIds.includes(id))

console.log('DB rows:', rows.length)
console.log('CSV rows (excluding header):', csv.length - 1)
console.log('Missing in CSV (present in DB):', missingInCsv)
console.log('Mismatched rows:', mismatches)
console.log('Rows present in CSV but not in DB:', extraInCsv.length)
if (extraInCsv.length && extraInCsv.length <= 20) console.log('Extra IDs in CSV:', extraInCsv.slice(0,50).join(','))
if (examples.length) console.log('Examples:', JSON.stringify(examples, null, 2))

db.close()
if (missingInCsv || mismatches || extraInCsv.length) process.exit(1)
process.exit(0)
