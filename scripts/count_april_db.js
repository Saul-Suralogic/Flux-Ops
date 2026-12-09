const Database = require('better-sqlite3')
const path = require('path')
const fs = require('fs')

const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const appDb = appData ? path.join(appData, 'cafeteria-pos', 'cafeteria.db') : null
const repoDb = path.join(process.cwd(), 'cafeteria.db')
const dbPath = (appDb && fs.existsSync(appDb)) ? appDb : repoDb
if (!fs.existsSync(dbPath)) {
  console.error('DB not found:', dbPath)
  process.exit(2)
}
const db = new Database(dbPath, {readonly: true})
try {
  // Try matching ISO stored dates first
  let row = db.prepare("SELECT COUNT(*) as c FROM sales WHERE created_at LIKE '2026-04-%' OR created_at LIKE '2026-04T%'").get()
  console.log('DB file:', dbPath)
  console.log('Ventas abril 2026 (DB, ISO-like):', row.c)
  // fallback: parse created_at as dd/mm/yyyy and count month=04
  const rows = db.prepare('SELECT created_at FROM sales').all()
  let c2 = 0
  for (const r of rows) {
    const s = r.created_at + ''
    // match dd/mm/yyyy or d/m/yyyy
    const m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})/) || s.match(/(\d{4})-(\d{2})-(\d{2})/)
    if (m) {
      if (m.length === 4) {
        const month = Number(m[2])
        const year = Number(m[3])
        if (month === 4 && year === 2026) c2++
      } else if (m.length >= 3) {
        // ISO match
        const year = Number(m[1])
        const month = Number(m[2])
        if (month === 4 && year === 2026) c2++
      }
    }
  }
  console.log('Ventas abril 2026 (DB, parsed):', c2)
} catch (e) {
  console.error('Query error', e && e.message)
} finally {
  db.close()
}
