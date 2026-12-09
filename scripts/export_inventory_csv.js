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

const db = new Database(dbFile, { readonly: true })
const rows = db.prepare('SELECT id, nombre, unidad, stock_actual, stock_minimo, stock_maximo, caducidad FROM ingredients ORDER BY nombre').all()

const escape = (v) => {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return v
  return '"' + String(v).replace(/"/g, '""') + '"'
}

const header = ['id','nombre','unidad','stock_actual','stock_minimo','stock_maximo','caducidad'].join(',')
const lines = rows.map(r => [r.id, r.nombre, r.unidad, r.stock_actual, r.stock_minimo, r.stock_maximo, r.caducidad].map(escape).join(','))
const csv = [header, ...lines].join('\r\n')
const outPath = path.join(process.cwd(), 'inventory.csv')
fs.writeFileSync(outPath, csv)
console.log('Escrito', outPath, 'con', rows.length, 'filas')
db.close()
