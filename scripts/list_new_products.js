const path = require('path')
const fs = require('fs')
const Database = require('better-sqlite3')

const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')
const repoDb = path.join(__dirname, '..', 'cafeteria.db')
const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)
if (!dbFile) { console.error('No se encontró cafeteria.db'); process.exit(1) }
const db = new Database(dbFile, { readonly: true })

// Try to find recent inserts by rowid using max id and last 10 rows
const rows = db.prepare('SELECT id, nombre, precio, category, subcategory, created_at, updated_at FROM products ORDER BY id DESC LIMIT 20').all()
console.log('Últimos productos (más recientes primero):')
rows.forEach(r => console.log(r.id, r.nombre, r.precio, r.category || '', r.subcategory || '', r.created_at || '', r.updated_at || ''))

db.close()
