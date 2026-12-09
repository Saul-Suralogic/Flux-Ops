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

try {
  db.prepare(`CREATE TABLE IF NOT EXISTS staff (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    role TEXT DEFAULT 'employee',
    created_at TEXT DEFAULT (datetime('now'))
  )`).run()

  // ensure sales has staff_id column
  const salesCols = db.prepare("PRAGMA table_info(sales)").all()
  if (!salesCols.find(c => c.name === 'staff_id')) {
    try { db.exec("ALTER TABLE sales ADD COLUMN staff_id INTEGER DEFAULT NULL") } catch(e) { }
  }

  const cnt = db.prepare('SELECT count(*) as c FROM staff').get().c || 0
  if (cnt === 0) {
    const ins = db.prepare('INSERT INTO staff (nombre, role) VALUES (?,?)')
    ins.run(['Admin', 'admin'])
    ins.run(['Juan', 'employee'])
    ins.run(['Jose', 'employee'])
    console.log('Seeded staff: Admin, Juan, Jose')
  } else {
    console.log('Staff table already has', cnt, 'rows')
  }
} catch (e) {
  console.error('Error ensuring staff table:', e && e.message)
  process.exit(1)
} finally {
  db.close()
}
