const fs = require('fs')
const path = require('path')
const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const dbPaths = []
if (appData) dbPaths.push(path.join(appData, 'cafeteria-pos', 'cafeteria.db'))
dbPaths.push(path.join(process.cwd(), 'cafeteria.db'))
console.log('Checking DB paths:', dbPaths)
for (const p of dbPaths) {
  try {
    console.log('\nDB:', p, 'exists?', fs.existsSync(p))
    if (!fs.existsSync(p)) continue
    const Database = require('better-sqlite3')
    const db = new Database(p, { readonly: true })
    try {
      const info = db.prepare("PRAGMA table_info(ingredients)").all()
      console.log('ingredients columns in', p, ':', info.map(i => i.name))
      const rows = db.prepare("SELECT id,nombre,COALESCE(talla,'') as talla FROM ingredients LIMIT 10").all()
      console.log('sample rows:', rows)
    } catch (e) {
      console.log('error querying ingredients in', p, e && e.message)
    } finally {
      db.close()
    }
  } catch (e) {
    console.log('error accessing', p, e && e.message)
  }
}
