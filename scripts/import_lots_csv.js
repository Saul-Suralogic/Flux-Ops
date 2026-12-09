const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')

const csvArg = process.argv[2]
const csvFile = csvArg ? path.resolve(process.cwd(), csvArg) : path.join(process.cwd(), 'lots.csv')
if (!fs.existsSync(csvFile)) {
  console.error('CSV no encontrado:', csvFile)
  process.exit(1)
}

const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')
const repoDb = path.join(__dirname, '..', 'cafeteria.db')
const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)

if (!dbFile) {
  console.error('No se encontró cafeteria.db en %APPDATA% ni en el repo. Revisar la ruta.')
  process.exit(1)
}

const text = fs.readFileSync(csvFile, 'utf8')
const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0)
if (lines.length <= 1) {
  console.error('CSV vacío o sin filas')
  process.exit(1)
}

const splitCsv = (line) => line.split(/,(?=(?:[^\"]*\"[^\"]*\")*[^\"]*$)/)
const unquote = (v) => v === undefined ? '' : (v.startsWith('"') && v.endsWith('"') ? v.slice(1,-1).replace(/""/g,'"') : v)

const header = splitCsv(lines[0]).map(h => unquote(h).trim())
const rows = lines.slice(1).map(line => {
  const parts = splitCsv(line)
  const obj = {}
  for (let i = 0; i < header.length; i++) obj[header[i]] = unquote((parts[i] || '').trim())
  return obj
})

const db = new Database(dbFile)

const getById = db.prepare('SELECT id, cantidad, ingredient_id FROM lots WHERE id = ?')
const insertStmt = db.prepare('INSERT INTO lots (ingredient_id, lote, cantidad, caducidad, created_at) VALUES (?,?,?,?,?)')
const updateById = db.prepare('UPDATE lots SET ingredient_id=?, lote=?, cantidad=?, caducidad=?, updated_at=datetime(\'now\') WHERE id=?')

const apply = db.transaction((items) => {
  for (const r of items) {
    const id = r.id ? Number(r.id) : null
    const ingredient_id = r.ingredient_id ? Number(r.ingredient_id) : null
    const lote = r.lote || r.lot || ''
    const cantidad = r.cantidad !== undefined && r.cantidad !== '' ? Number(r.cantidad) : 0
    const caducidad = r.caducidad || r.expiry || null
    const created_at = r.created_at || null

    if (!ingredient_id) {
      // skip rows without ingredient reference
      continue
    }

    if (id) {
      const cur = getById.get(id)
      if (cur) {
        const oldQty = cur.cantidad || 0
        updateById.run(ingredient_id, lote, cantidad, caducidad, id)
        // adjust ingredient stock by delta
        const delta = (cantidad || 0) - (oldQty || 0)
        try { db.prepare('UPDATE ingredients SET stock_actual = stock_actual + ?, updated_at = datetime(\'now\') WHERE id = ?').run(delta, ingredient_id) } catch (e) {}
        continue
      }
    }

    // insert new lot and bump ingredient stock
    insertStmt.run(ingredient_id, lote, cantidad, caducidad, created_at)
    try { db.prepare('UPDATE ingredients SET stock_actual = stock_actual + ?, updated_at = datetime(\'now\') WHERE id = ?').run(cantidad || 0, ingredient_id) } catch (e) {}
  }
})

try {
  apply(rows)
  console.log('Import lots completo. Filas procesadas:', rows.length)
} catch (e) {
  console.error('Error en import lots:', e && e.message)
  process.exit(1)
} finally {
  db.close()
}
