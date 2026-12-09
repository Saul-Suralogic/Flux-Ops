const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')

const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')
const repoDb = path.join(__dirname, '..', 'cafeteria.db')
const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)

if (!dbFile) {
  console.error('No se encontró cafeteria.db en %APPDATA% ni en el repo. Revisar la ruta.')
  process.exit(1)
}

const db = new Database(dbFile)

// When set, block runtime scripts that insert into `sales` to enforce CSV-only imports
const SALES_IMPORT_ONLY = (process.env.SALES_IMPORT_ONLY === '1' || String(process.env.SALES_IMPORT_ONLY).toLowerCase() === 'true')
if (SALES_IMPORT_ONLY) {
  console.warn('SALES_IMPORT_ONLY enabled — aborting simulate_sales to avoid inserting into DB')
  process.exit(0)
}

// collect existing product ids and staff ids
const productIds = db.prepare('SELECT id FROM products').all().map(r => r.id)
const staffIds = db.prepare('SELECT id FROM staff').all().map(r => r.id)

if (!productIds.length) {
  console.error('No hay productos en la base de datos. Agrega productos antes de simular ventas.')
  process.exit(1)
}
if (!staffIds.length) {
  console.error('No hay staff en la base de datos. Ejecuta export_staff_csv o revisa seed.')
  process.exit(1)
}

const random = (arr) => arr[Math.floor(Math.random() * arr.length)]
const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min

// create N simulated sales over the last 14 days
const N = Number(process.argv[2] || 30)
const insert = db.prepare('INSERT INTO sales (product_id, cantidad, total, created_at, staff_id) VALUES (?,?,?,?,?)')

for (let i = 0; i < N; i++) {
  const pid = random(productIds)
  // read product price
  const prod = db.prepare('SELECT precio FROM products WHERE id = ?').get([pid])
  const qty = randInt(1, 3)
  const total = (prod?.precio || 0) * qty
  // random timestamp in last 14 days
  const daysAgo = randInt(0, 13)
  const hours = randInt(8, 20)
  const mins = randInt(0,59)
  const dt = new Date()
  dt.setDate(dt.getDate() - daysAgo)
  dt.setHours(hours, mins, 0, 0)
  const iso = dt.toISOString().replace('T',' ').split('.')[0]
  const sid = random(staffIds)
  insert.run([pid, qty, total, iso, sid])
}

console.log('Simuladas', N, 'ventas en', dbFile)
db.close()
