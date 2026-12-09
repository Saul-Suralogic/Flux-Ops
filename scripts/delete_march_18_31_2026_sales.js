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

// backup DB
try {
  const bak = dbPath + '.' + Date.now() + '.bak'
  fs.copyFileSync(dbPath, bak)
  console.log('Backup created:', bak)
} catch (e) {
  console.warn('Could not create backup:', e && e.message)
}

const db = new Database(dbPath)
try {
  const rows = db.prepare('SELECT id, created_at FROM sales').all()
  const idsToDelete = []
  for (const r of rows) {
    const s = (r.created_at || '') + ''
    // ISO-like: 2026-03-xx or 2026-03T...
    if (/^\s*2026-03-/.test(s) || /^\s*2026-03T/.test(s)) {
      // for ISO also check day >=18
      const mIso = s.match(/^\s*2026-03-(\d{2})/)
      if (mIso) {
        const day = Number(mIso[1])
        if (day >= 18 && day <= 31) idsToDelete.push(r.id)
      }
      continue
    }
    // dd/mm/yyyy or d/m/yyyy
    const m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})/) 
    if (m) {
      const day = Number(m[1])
      const month = Number(m[2])
      const year = Number(m[3])
      if (month === 3 && year === 2026 && day >= 18 && day <= 31) idsToDelete.push(r.id)
      continue
    }
    // fallback: date-like 'YYYY-MM-DD HH:MM:SS'
    const m2 = s.match(/^(\d{4})-(\d{2})-(\d{2})/) 
    if (m2) {
      const year = Number(m2[1])
      const month = Number(m2[2])
      const day = Number(m2[3])
      if (year === 2026 && month === 3 && day >= 18 && day <= 31) idsToDelete.push(r.id)
    }
  }

  if (!idsToDelete.length) {
    console.log('No March 18-31 2026 sales found in DB.')
    process.exit(0)
  }

  console.log('Found', idsToDelete.length, 'sales to delete. Deleting now...')
  const delStmt = db.prepare('DELETE FROM sales WHERE id = ?')
  const txn = db.transaction((ids) => {
    for (const id of ids) delStmt.run(id)
  })
  txn(idsToDelete)
  console.log('Deleted', idsToDelete.length, 'rows from sales table.')

  // rewrite sales.csv from DB to keep CSV in sync
  try {
    const outRows = db.prepare(`SELECT s.id, s.product_id, p.nombre as product, s.staff_id, st.nombre as staff, s.cantidad, s.total, s.created_at, s.synced
      FROM sales s
      LEFT JOIN products p ON s.product_id = p.id
      LEFT JOIN staff st ON s.staff_id = st.id
      ORDER BY s.id ASC`).all()
    const esc = v => v === null || v === undefined ? '' : (typeof v === 'number' ? String(v) : '"' + String(v).replace(/"/g,'""') + '"')
    const header = ['id','product_id','product','staff_id','staff','cantidad','total','created_at','synced'].join(',')
    const lines = outRows.map(r => [r.id, r.product_id, r.product || '', r.staff_id || '', r.staff || '', r.cantidad || 0, r.total || 0, r.created_at || '', r.synced || 0].map(esc).join(','))
    const csv = [header, ...lines].join('\r\n') + '\r\n'
    // write to userData and repo
    if (appData) {
      try { fs.writeFileSync(path.join(appData, 'cafeteria-pos', 'sales.csv'), csv); console.log('Updated userData sales.csv') } catch (e) { console.warn('Could not update userData sales.csv:', e && e.message) }
    }
    try { fs.writeFileSync(path.join(process.cwd(), 'sales.csv'), csv); console.log('Updated repo sales.csv') } catch (e) { console.warn('Could not update repo sales.csv:', e && e.message) }
  } catch (e) {
    console.warn('Could not rewrite sales.csv from DB:', e && e.message)
  }

} catch (e) {
  console.error('Error during deletion:', e && e.message)
  process.exit(3)
} finally {
  try { db.close() } catch (e) {}
}

console.log('Done.')
