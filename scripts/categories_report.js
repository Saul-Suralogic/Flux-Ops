const path = require('path')
const fs = require('fs')
const Database = require('better-sqlite3')
const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')
const repoDb = path.join(__dirname, '..', 'cafeteria.db')
const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)
if (!dbFile) { console.error('No se encontró cafeteria.db'); process.exit(1) }
const db = new Database(dbFile, { readonly: true })
const rows = db.prepare('SELECT category, COUNT(*) as c FROM products GROUP BY category ORDER BY c DESC').all()
console.log('Distinct categories and counts:')
rows.forEach(r => console.log(JSON.stringify(r)))

console.log('\nSample Bebidas rows:')
const beb = db.prepare("SELECT id, nombre, category, subcategory FROM products WHERE lower(category) LIKE '%bebid%' ORDER BY id ASC").all()
console.log(beb)

db.close()
