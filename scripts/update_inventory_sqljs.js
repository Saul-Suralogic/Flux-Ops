const fs = require('fs')
const path = require('path')

async function main() {
  try {
    const initSqlJs = require('sql.js')
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
    const wasmBinary = fs.readFileSync(wasmPath)
    const SQL = await initSqlJs({ wasmBinary })

    const repoRoot = path.join(__dirname, '..')
    const csvPath = path.join(repoRoot, 'inventory.csv')
    const dbPath = path.join(repoRoot, 'cafeteria.db')

    if (!fs.existsSync(csvPath)) {
      console.error('No se encontró inventory.csv en el repo:', csvPath)
      process.exit(1)
    }

    const csv = fs.readFileSync(csvPath, 'utf8')
    const lines = csv.split(/\r?\n/).filter(l => l.trim().length > 0)
    if (lines.length < 2) {
      console.error('CSV vacío o sin filas')
      process.exit(1)
    }

    const header = parseCsvLine(lines[0])
    const rows = lines.slice(1).map(parseCsvLine)

    // compute date +30 days
    const now = new Date()
    const expDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
    const pad = (n) => String(n).padStart(2, '0')
    const expIso = `${expDate.getFullYear()}-${pad(expDate.getMonth()+1)}-${pad(expDate.getDate())}`

    // simple perishables list
    const perishables = new Set(['Leche','Crema','Leche condensada','Lechuga','Tomate','Pan','Jamon','Mantequilla'])

    // parse rows into objects based on header
    const parsed = rows.map(cols => {
      const obj = {}
      for (let i = 0; i < header.length; i++) obj[header[i]] = cols[i] || ''
      return obj
    })

    // compute new columns
    for (const r of parsed) {
      const sm = Number(r.stock_minimo) || 0
      const sa = Number(r.stock_actual) || 0
      r.stock_maximo = sm > 0 ? sm * 3 : sa * 2
      r.caducidad = perishables.has((r.nombre || '').trim()) ? expIso : ''
    }

    // open or create DB
    const u8 = fs.existsSync(dbPath) && fs.statSync(dbPath).size > 0 ? new Uint8Array(fs.readFileSync(dbPath)) : undefined
    const sqlDb = u8 ? new SQL.Database(u8) : new SQL.Database()

    // ensure ingredients table contains the new columns
    sqlDb.run(`CREATE TABLE IF NOT EXISTS ingredients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      unidad TEXT,
      stock_actual REAL DEFAULT 0,
      stock_minimo REAL DEFAULT 0,
      stock_maximo REAL DEFAULT 0,
      caducidad TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      sync_status TEXT DEFAULT 'pending'
    );`)

    // clear existing ingredients and insert CSV rows
    try { sqlDb.run('DELETE FROM ingredients') } catch (e) { /* ignore */ }

    const insertStmt = sqlDb.prepare('INSERT OR REPLACE INTO ingredients (id,nombre,unidad,stock_actual,stock_minimo,stock_maximo,caducidad) VALUES (?,?,?,?,?,?,?)')
    for (const r of parsed) {
      const id = r.id ? Number(r.id) : null
      const nombre = r.nombre || ''
      const unidad = r.unidad || ''
      const stock_actual = Number(r.stock_actual) || 0
      const stock_minimo = Number(r.stock_minimo) || 0
      const stock_maximo = Number(r.stock_maximo) || 0
      const caducidad = r.caducidad || null
      if (id) insertStmt.run([id, nombre, unidad, stock_actual, stock_minimo, stock_maximo, caducidad])
      else insertStmt.run([null, nombre, unidad, stock_actual, stock_minimo, stock_maximo, caducidad])
    }
    insertStmt.free && insertStmt.free()

    // write db back
    const out = Buffer.from(sqlDb.export())
    fs.writeFileSync(dbPath, out)
    console.log('Actualizado', dbPath, 'con', parsed.length, 'ingredientes')
  } catch (err) {
    console.error('Error:', err && err.message)
    process.exit(1)
  }
}

function parseCsvLine(line) {
  const re = /(\s*"((?:[^"]|"")*)"\s*|\s*([^,]+)\s*|\s*,\s*)/g
  const out = []
  let match
  // simpler parser: split by comma, then unquote
  const parts = line.split(',')
  for (let p of parts) {
    p = p.trim()
    if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1).replace(/""/g, '"')
    out.push(p)
  }
  return out
}

main()
