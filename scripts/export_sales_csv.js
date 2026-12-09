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

const rows = db.prepare(`SELECT s.id, s.product_id, p.nombre as product_nombre, s.staff_id, st.nombre as staff_nombre, s.cantidad, s.total, s.created_at
  FROM sales s
  LEFT JOIN products p ON s.product_id = p.id
  LEFT JOIN staff st ON s.staff_id = st.id
  ORDER BY s.created_at DESC`).all()

const escape = (v) => {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return v
  return '"' + String(v).replace(/"/g, '""') + '"'
}

const header = ['id','product_id','product_nombre','staff_id','staff_nombre','cantidad','total','created_at'].join(',')
const lines = rows.map(r => [r.id, r.product_id, r.product_nombre, r.staff_id, r.staff_nombre, r.cantidad, r.total, r.created_at].map(escape).join(','))
const csv = [header, ...lines].join('\r\n')
const outPath = path.join(process.cwd(), 'sales.csv')
fs.writeFileSync(outPath, csv)
console.log('Escrito', outPath, 'con', rows.length, 'filas')
db.close()
