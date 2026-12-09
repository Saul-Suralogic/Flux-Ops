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

const csvPath = process.argv[2] || path.join(process.cwd(), 'recipes.csv')
if (!fs.existsSync(csvPath)) {
  console.error('No existe', csvPath)
  process.exit(1)
}

const text = fs.readFileSync(csvPath, 'utf8').replace(/\r/g, '')
const lines = text.split('\n').map(l => l.trim()).filter(l => l.length)
if (lines.length < 2) { console.error('No hay filas en', csvPath); process.exit(1) }
const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
const rows = lines.slice(1)

let created = 0, updated = 0
for (const row of rows) {
  const cols = []
  let cur = '', inQ = false
  for (let i = 0; i < row.length; i++) {
    const ch = row[i]
    if (ch === '"') { inQ = !inQ; continue }
    if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
    cur += ch
  }
  if (cur.length || row.endsWith(',')) cols.push(cur)
  const obj = {}
  for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
  const id = obj.id ? Number(obj.id) : null
  const product_id = obj.product_id ? Number(obj.product_id) : null
  const ingredient_id = obj.ingredient_id ? Number(obj.ingredient_id) : null
  const cantidad_usada = obj.cantidad_usada ? Number(String(obj.cantidad_usada).replace(/[^0-9.\-]/g,'')) : 0

  if (!product_id || !ingredient_id) continue

  const existingById = id ? db.prepare('SELECT * FROM recipes WHERE id = ?').get([id]) : null
  if (existingById) {
    db.prepare('UPDATE recipes SET product_id = ?, ingredient_id = ?, cantidad_usada = ?, updated_at = datetime(\'now\'), synced = 0 WHERE id = ?').run([product_id, ingredient_id, cantidad_usada, id])
    updated++
  } else {
    // try to find similar row
    const dup = db.prepare('SELECT * FROM recipes WHERE product_id = ? AND ingredient_id = ?').get([product_id, ingredient_id])
    if (dup) {
      db.prepare('UPDATE recipes SET cantidad_usada = ?, updated_at = datetime(\'now\'), synced = 0 WHERE id = ?').run([cantidad_usada, dup.id])
      updated++
    } else {
      db.prepare('INSERT INTO recipes (product_id, ingredient_id, cantidad_usada) VALUES (?,?,?)').run([product_id, ingredient_id, cantidad_usada])
      created++
    }
  }
}

console.log('Import recipes completo. Creado:', created, 'Actualizado:', updated)
db.close()
