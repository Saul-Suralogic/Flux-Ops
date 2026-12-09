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
const rows = db.prepare(`SELECT r.id, r.product_id, p.nombre as product_nombre, r.ingredient_id, i.nombre as ingredient_nombre, i.unidad as ingredient_unidad, r.cantidad_usada
  FROM recipes r
  LEFT JOIN products p ON r.product_id = p.id
  LEFT JOIN ingredients i ON r.ingredient_id = i.id
  ORDER BY r.product_id`).all()

const escape = (v) => {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return v
  return '"' + String(v).replace(/"/g,'""') + '"'
}

const header = ['id','product_id','product','ingredient_id','ingredient','unidad','cantidad_usada'].join(',')
const lines = rows.map(r => [r.id, r.product_id, r.product_nombre || r.product, r.ingredient_id, r.ingredient_nombre || r.ingredient, r.ingredient_unidad || r.unidad, r.cantidad_usada].map(escape).join(','))
const csv = [header, ...lines].join('\r\n')
const outPath = path.join(process.cwd(), 'recipes.csv')
fs.writeFileSync(outPath, csv)
console.log('Escrito', outPath, 'con', rows.length, 'filas')
db.close()
