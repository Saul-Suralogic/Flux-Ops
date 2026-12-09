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
// ensure columns exist (migration for older DB files)
try {
  const prodCols = db.prepare("PRAGMA table_info(products)").all()
  const colNames = prodCols.map(c => c.name)
  if (!colNames.includes('category')) db.exec("ALTER TABLE products ADD COLUMN category TEXT DEFAULT ''")
  if (!colNames.includes('subcategory')) db.exec("ALTER TABLE products ADD COLUMN subcategory TEXT DEFAULT ''")
  if (!colNames.includes('descripcion')) db.exec("ALTER TABLE products ADD COLUMN descripcion TEXT DEFAULT ''")
  if (!colNames.includes('image_url')) db.exec("ALTER TABLE products ADD COLUMN image_url TEXT DEFAULT ''")
} catch (e) { /* ignore */ }

const rows = db.prepare('SELECT id, category, subcategory, nombre, precio, descripcion, image_url FROM products ORDER BY nombre').all()

const escape = (v) => {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return v
  return '"' + String(v).replace(/"/g, '""') + '"'
}

const header = ['id','category','subcategory','nombre','precio','descripcion','image_url'].join(',')
const lines = rows.map(r => [r.id, r.category, r.subcategory, r.nombre, r.precio, r.descripcion, r.image_url].map(escape).join(','))
const csv = [header, ...lines].join('\r\n')
const outPath = path.join(process.cwd(), 'products.csv')
fs.writeFileSync(outPath, csv)
console.log('Escrito', outPath, 'con', rows.length, 'filas')
db.close()
