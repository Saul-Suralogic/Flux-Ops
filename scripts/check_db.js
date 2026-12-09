const Database = require('better-sqlite3')
const path = require('path')
const fs = require('fs')

const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')

console.log('Checking DB path:', dbPath)
if (!fs.existsSync(dbPath)) {
  console.error('Database file not found at', dbPath)
  process.exit(2)
}

try {
  const db = new Database(dbPath, { readonly: true })
  const rows = db.prepare('SELECT id, nombre, precio, image_url FROM products').all()
  console.log('Products count:', rows.length)
  console.table(rows)
  db.close()
} catch (err) {
  console.error('Error opening DB:', err.message)
  process.exit(3)
}
