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
  const rows = db.prepare(`SELECT s.id, s.product_id, p.nombre as product, s.staff_id, st.nombre as staff, s.cantidad, s.total, s.created_at, s.synced
    FROM sales s
    LEFT JOIN products p ON s.product_id = p.id
    LEFT JOIN staff st ON s.staff_id = st.id
    ORDER BY s.id ASC`).all()

  const escape = v => v === null || v === undefined ? '' : (typeof v === 'number' ? String(v) : '"' + String(v).replace(/"/g,'""') + '"')
  const header = ['id','product_id','product','staff_id','staff','cantidad','total','created_at','synced'].join(',')
  const lines = rows.map(r => [r.id, r.product_id, r.product || '', r.staff_id || '', r.staff || '', r.cantidad || 0, r.total || 0, r.created_at || '', r.synced || 0].map(escape).join(','))
  const csv = [header, ...lines].join('\r\n') + '\r\n'

  // write to userData if available (best-effort; ignore locked files)
  if (appData) {
    try {
      const outDir = path.join(appData, 'cafeteria-pos')
      try { fs.mkdirSync(outDir, { recursive: true }) } catch (e) {}
      const outPath = path.join(outDir, 'sales.csv')
      try { fs.writeFileSync(outPath, csv); console.log('Wrote', outPath) } catch (e) { console.warn('Could not write userData sales.csv:', e && e.message) }
    } catch (e) { console.warn('userData write error', e && e.message) }
  }

  // also write to repo for convenience
  try {
    const repoOut = path.join(process.cwd(), 'sales.csv')
    fs.writeFileSync(repoOut, csv)
    console.log('Wrote', repoOut)
  } catch (e) { console.error('repo write error', e && e.message) }
} catch (e) {
  console.error('export error', e && e.message)
  process.exit(3)
} finally {
  try { db.close() } catch (e) {}
}

console.log('Export complete')
