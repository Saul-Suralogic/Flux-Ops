import path from 'path'
import crypto from 'crypto'

let db: any = null
let runtimeUserDataPath: string | null = null

// When set to '1' or 'true', runtime inserts into `sales` are disabled.
// Use this to enforce that the DB is only populated from `sales.csv` imports.
const SALES_IMPORT_ONLY = (process.env.SALES_IMPORT_ONLY === '1' || String(process.env.SALES_IMPORT_ONLY).toLowerCase() === 'true')

const makeNoopDb = () => {
  const noopStmt = { all: () => [], get: () => undefined, run: () => ({ lastInsertRowid: 0, changes: 0 }) }
  return { prepare: () => noopStmt, exec: () => undefined, pragma: () => undefined, transaction: (fn: Function) => () => { try { fn() } catch (e) { console.error('[main][db] noop tx error', e && (e as Error).message) } } }
}

// Module-level helpers (hoisted so both initDatabase and dbApi can use them)
const pad = (n: number) => String(n).padStart(2, '0')
const formatDateDMY = (d: any) => {
  if (!d) return ''
  try {
    const dt = (d instanceof Date) ? d : new Date(d)
    if (Number.isNaN(dt.getTime())) return ''
    return `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()}`
  } catch (e) { return '' }
}

const sqlCreatedToIsoExpr = (col = 'created_at') => `CASE WHEN instr(${col}, '/')>0 THEN substr(${col},7,4)||'-'||substr(${col},4,2)||'-'||substr(${col},1,2) ELSE substr(${col},1,10) END`

export const normalizeCreatedAt = (raw: any) => {
  if (!raw) return ''
  const s = String(raw).trim()
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (m) {
    const dd = pad(Number(m[1])); const mm = pad(Number(m[2])); const yy = m[3]
    return `${dd}/${mm}/${yy}`
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`
  try { const d = new Date(s); if (!Number.isNaN(d.getTime())) return formatDateDMY(d) } catch (e) {}
  return s
}

const syncSaleToCsv = (sale: any) => {
  try {
    const fs = require('fs')
    const p = require('path')
    // Prefer userData sales.csv when available, fallback to repo cwd
    const csvPath = runtimeUserDataPath ? p.join(runtimeUserDataPath, 'sales.csv') : p.join(process.cwd(), 'sales.csv')
    const prodRow = sale.product_id ? db.prepare('SELECT nombre FROM products WHERE id = ?').get([sale.product_id]) : null
    const staffRow = sale.staff_id ? db.prepare('SELECT nombre FROM staff WHERE id = ?').get([sale.staff_id]) : null
    const normalize = (v: any) => { if (v === null || v === undefined) return ''; try { return String(v).normalize('NFD').replace(/\p{Diacritic}/gu, '').trim() } catch (e) { return String(v).trim() } }
    const productNombre = normalize((prodRow && prodRow.nombre) || sale.product || '')
    const staffNombre = normalize((staffRow && staffRow.nombre) || sale.staff || '')
    const escape = (v: any) => { if (v === null || v === undefined) return ''; if (typeof v === 'number') return String(v); return '"' + String(v).replace(/"/g, '""') + '"' }
    const header = ['id','order_id','ticket_id','product_id','product_nombre','staff_id','staff_nombre','cantidad','total','is_delivery','delivery_range','courtesy_percent','order_name','payment_method','ticket','created_at'].join(',')
    let created = sale.created_at || sale.createdAt || ''
    try { const dval = formatDateDMY(created || new Date()); if (dval) created = dval } catch (e) { }
    const rowArr = [sale.id || sale.sale_id || '', sale.order_id || '', sale.ticket_id || '', sale.product_id || '', productNombre, sale.staff_id || '', staffNombre, Number(sale.cantidad || sale.qty || sale.quantity || 0), Number(sale.total || 0), (sale.is_delivery ? 1 : 0), sale.delivery_range || '', Number(sale.courtesy_percent || 0), sale.order_name || '', sale.payment_method || 'efectivo', sale.ticket || '', created]
    const line = rowArr.map(escape).join(',')
    if (!fs.existsSync(csvPath)) fs.writeFileSync(csvPath, header + '\r\n' + line + '\r\n')
    else {
      const txt = fs.readFileSync(csvPath, 'utf8')
      const lines = txt.split(/\r?\n/)
      const head = lines[0] || header
      const body = lines.slice(1).filter((l: string) => l.trim() !== '')
      const idStr = String(sale.id || sale.sale_id || '')
      let replaced = false
      const newBody = body.map((l: string) => { const cols = l.split(','); if (cols[0] === idStr) { replaced = true; return line } return l })
      if (!replaced) newBody.push(line)
      fs.writeFileSync(csvPath, head + '\r\n' + newBody.join('\r\n') + '\r\n')
    }
    try {
      // Also write a copy into the app folder for convenience (non-fatal)
      const repoPath = p.join(process.cwd(), 'sales.csv')
      if (repoPath !== csvPath) {
        try { fs.writeFileSync(repoPath, fs.readFileSync(csvPath)) } catch (e) { /* ignore */ }
      }
    } catch (ee) { /* ignore */ }
  } catch (e) { console.error('[syncSaleToCsv] error', e && (e as Error).message) }
}

const readSalesCsv = () => {
  try {
    const fs = require('fs')
    const p = require('path')
    const csvPath = runtimeUserDataPath ? p.join(runtimeUserDataPath, 'sales.csv') : p.join(process.cwd(), 'sales.csv')
    if (!fs.existsSync(csvPath)) return []
    const text = fs.readFileSync(csvPath, 'utf8').replace(/\r/g, '')
    const lines = text.split('\n').map((l: string) => l.trim()).filter((l: string) => l.length)
    if (!lines.length) return []
    const header = lines[0].split(',').map((h: string) => h.trim().replace(/^\"|\"$/g, ''))
    const rows = [] as any[]
    for (const row of lines.slice(1)) {
      // simple CSV parser that handles quoted fields
      const cols: string[] = []
      let cur = '', inQ = false
      for (let i = 0; i < row.length; i++) {
        const ch = row[i]
        if (ch === '"') { inQ = !inQ; continue }
        if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
        cur += ch
      }
      if (cur.length || row.endsWith(',')) cols.push(cur)
      const obj: any = {}
      for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim().replace(/^"|"$/g, '')
      // normalize numeric fields
      if (obj.cantidad !== undefined) obj.cantidad = Number(obj.cantidad || 0)
      if (obj.total !== undefined) obj.total = Number(obj.total || 0)
      if (obj.is_delivery !== undefined) obj.is_delivery = Number(obj.is_delivery || 0)
      rows.push(obj)
    }
    return rows
  } catch (e) {
    return []
  }
}

const readCsvGeneric = (name: string) => {
  try {
    const fs = require('fs')
    const p = require('path')

    const candidates: string[] = []
    if (runtimeUserDataPath) candidates.push(p.join(runtimeUserDataPath, name))
    candidates.push(p.join(process.cwd(), name))
    try { if (process.resourcesPath) candidates.push(p.join(process.resourcesPath, name)) } catch (e) { }
    // packaged app layout fallbacks
    try { candidates.push(p.join(__dirname, '..', name)) } catch (e) { }
    try { candidates.push(p.join(__dirname, '..', '..', name)) } catch (e) { }

    let foundPath: string | null = null
    for (const c of candidates) {
      try { console.log('[main][db] readCsvGeneric candidate=', c, 'exists=', fs.existsSync(c)) } catch (e) { }
      if (fs.existsSync(c)) { foundPath = c; break }
    }
    if (!foundPath) return []

    try { console.log('[main][db] readCsvGeneric using=', foundPath) } catch (e) { }
    const text = fs.readFileSync(foundPath, 'utf8')

    // Robust CSV parser that supports quoted fields with embedded newlines
    const rows: string[][] = []
    let curCell = ''
    let curRow: string[] = []
    let inQuotes = false
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]
      if (ch === '"') {
        // handle escaped double quotes ""
        const next = text[i+1]
        if (next === '"') {
          curCell += '"'
          i++
          continue
        }
        inQuotes = !inQuotes
        continue
      }
      if ((ch === '\n' || ch === '\r') && !inQuotes) {
        // end of row (ignore lone CR)
        if (ch === '\r') continue
        curRow.push(curCell)
        rows.push(curRow)
        curRow = []
        curCell = ''
        continue
      }
      if (ch === ',' && !inQuotes) {
        curRow.push(curCell)
        curCell = ''
        continue
      }
      curCell += ch
    }
    // push last cell/row if any
    if (curCell.length || curRow.length) {
      curRow.push(curCell)
      rows.push(curRow)
    }

    if (!rows.length) return []
    // normalize header
    const header = rows[0].map((h: string) => String(h || '').trim().replace(/^"|"$/g, ''))
    const out: any[] = []
    for (let r = 1; r < rows.length; r++) {
      const cols = rows[r]
      if (!cols || cols.length === 0) continue
      const obj: any = {}
      for (let i = 0; i < header.length; i++) {
        obj[header[i]] = String((cols[i] || '')).trim().replace(/^"|"$/g, '')
      }
      out.push(obj)
    }
    return out
  } catch (e) { return [] }
}

const readProductsCsv = () => {
  const rows = readCsvGeneric('products.csv')
  return rows.map((r: any) => ({ id: r.id ? Number(r.id) : undefined, nombre: r.nombre || r.product_nombre || r.name || '', precio: typeof r.precio !== 'undefined' ? Number(r.precio) : (r.price ? Number(r.price) : 0), category: r.category || '', subcategory: r.subcategory || '', descripcion: r.descripcion || r.description || '', image_url: r.image_url || r.imageUrl || '' }))
}

const readStaffCsv = () => {
  const rows = readCsvGeneric('staff.csv')
  return rows.map((r: any) => ({ id: r.id ? Number(r.id) : undefined, nombre: r.nombre || r.name || '', role: r.role || r.rol || 'employee', password: typeof r.password !== 'undefined' ? String(r.password) : (typeof r.contrasena !== 'undefined' ? String(r.contrasena) : undefined) }))
}

const normalizePersonName = (value: any) => String(value || '')
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .trim()
  .toLowerCase()

export const readInventoryCsv = () => {
  const rows = readCsvGeneric('inventory.csv')
  return rows.map((r: any) => ({ id: r.id ? Number(r.id) : undefined, nombre: r.nombre || r.name || '', talla: typeof r.talla !== 'undefined' ? String(r.talla) : '', unidad: r.unidad || r.unit || '', stock_actual: typeof r.stock_actual !== 'undefined' ? Number(r.stock_actual) : (r.stockActual ? Number(r.stockActual) : 0), stock_minimo: typeof r.stock_minimo !== 'undefined' ? Number(r.stock_minimo) : (r.stockMinimo ? Number(r.stockMinimo) : 0) }))
}

const readRecipesCsv = () => {
  const rows = readCsvGeneric('recipes.csv')
  return rows.map((r: any) => ({ id: r.id ? Number(r.id) : undefined, product_id: r.product_id ? Number(r.product_id) : (r.productId ? Number(r.productId) : null), ingredient_id: r.ingredient_id ? Number(r.ingredient_id) : (r.ingredientId ? Number(r.ingredientId) : null), cantidad_usada: typeof r.cantidad_usada !== 'undefined' ? Number(r.cantidad_usada) : (r.cantidad_usada ? Number(r.cantidad_usada) : 0) }))
}

const rewriteSalesCsvFromDb = () => {
  try {
    const fs = require('fs')
    const p = require('path')
    const out = runtimeUserDataPath ? p.join(runtimeUserDataPath, 'sales.csv') : p.join(process.cwd(), 'sales.csv')
    const rows = db.prepare('SELECT id, order_id, ticket_id, product_id, created_at, staff_id, cantidad, total, is_delivery, delivery_range, courtesy_percent, order_name, payment_method, ticket FROM sales ORDER BY id ASC').all()
    const header = ['id','order_id','ticket_id','product_id','product_nombre','staff_id','staff_nombre','cantidad','total','is_delivery','delivery_range','courtesy_percent','order_name','payment_method','ticket','created_at']
    const lines: string[] = []
    for (const r of rows) {
      const prod = r.product_id ? db.prepare('SELECT nombre FROM products WHERE id = ?').get([r.product_id]) : null
      const staff = r.staff_id ? db.prepare('SELECT nombre FROM staff WHERE id = ?').get([r.staff_id]) : null
      const productNombre = (prod && prod.nombre) || ''
      const staffNombre = (staff && staff.nombre) || ''
      const createdIso = normalizeCreatedAt(r.created_at)
      const esc = (v: any) => v === null || v === undefined ? '' : '"' + String(v).replace(/"/g,'""') + '"'
      const row = [r.id, r.order_id || '', r.ticket_id || '', r.product_id, productNombre, r.staff_id || '', staffNombre, Number(r.cantidad||0), Number(r.total||0), (r.is_delivery ? 1 : 0), r.delivery_range || '', Number(r.courtesy_percent || 0), r.order_name || '', r.payment_method || 'efectivo', r.ticket || '', createdIso].map(esc).join(',')
      lines.push(row)
    }
    fs.writeFileSync(out, header.join(',') + '\r\n' + lines.join('\r\n') + '\r\n')
    try {
      // Also copy to repo for convenience
      const repoOut = p.join(process.cwd(), 'sales.csv')
      if (repoOut !== out) try { fs.writeFileSync(repoOut, fs.readFileSync(out)) } catch (e) { /* ignore */ }
    } catch (ee) { /* ignore */ }
  } catch (e) { console.error('[rewriteSalesCsvFromDb] error', e && (e as Error).message) }
}

export const initDatabase = async (userDataPath: string) => {
  const fs = require('fs')
  const file = path.join(userDataPath, 'cafeteria.db')

  try {
    // Load sql.js (WASM)
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const initSqlJs = require('sql.js')
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
    const wasmBinary = fs.readFileSync(wasmPath)
    const SQL = await initSqlJs({ wasmBinary })

    const fileExists = fs.existsSync(file)
    const u8 = fileExists ? new Uint8Array(fs.readFileSync(file)) : undefined
    const sqlDb = u8 ? new SQL.Database(u8) : new SQL.Database()

    const persist = () => {
      try {
        const data = Buffer.from(sqlDb.export())
        fs.mkdirSync(path.dirname(file), { recursive: true })
        const tmp = file + '.tmp'
        fs.writeFileSync(tmp, data)
        try {
          fs.renameSync(tmp, file)
        } catch (err) {
          // On Windows `rename` can fail with EPERM/EACCES if target is locked.
          // Try safe fallbacks: remove target then rename, else copy over and remove tmp.
          try {
            if (fs.existsSync(file)) {
              try { fs.unlinkSync(file) } catch (_) { /* ignore unlink failure */ }
            }
            fs.renameSync(tmp, file)
          } catch (err2) {
            try {
              fs.copyFileSync(tmp, file)
              try { fs.unlinkSync(tmp) } catch (_) { /* ignore */ }
            } catch (err3) {
              // rethrow the most relevant error
              throw err3 || err2 || err
            }
          }
        }
      } catch (e) {
        console.error('[main][db] persist error', e && (e as Error).message)
      }
    }

    const makeStmt = (sql: string) => ({
      all: (params: any[] = []) => {
        const stmt = sqlDb.prepare(sql)
        try {
          if (params && params.length) stmt.bind(params)
          const cols = stmt.getColumnNames ? stmt.getColumnNames() : []
          const out: any[] = []
          while (stmt.step()) {
            const row = stmt.get()
            const obj: any = {}
            for (let i = 0; i < cols.length; i++) obj[cols[i]] = row[i]
            out.push(obj)
          }
          return out
        } finally { stmt.free() }
      },
      get: (params: any[] = []) => {
        const stmt = sqlDb.prepare(sql)
        try {
          if (params && params.length) stmt.bind(params)
          const cols = stmt.getColumnNames ? stmt.getColumnNames() : []
          const ok = stmt.step()
          if (!ok) return undefined
          const row = stmt.get()
          const obj: any = {}
          for (let i = 0; i < cols.length; i++) obj[cols[i]] = row[i]
          return obj
        } finally { stmt.free() }
      },
      run: (params: any[] = []) => {
        const stmt = sqlDb.prepare(sql)
        try {
          if (params && params.length) stmt.bind(params)
          stmt.step()
          persist()
          return { lastInsertRowid: 0, changes: 1 }
        } finally { stmt.free() }
      }
    })

    db = {
      prepare: (sql: string) => makeStmt(sql),
      exec: (s: string) => { sqlDb.run(s); persist() },
      pragma: (_: string) => undefined,
      transaction: (fn: Function) => () => { try { fn(); persist() } catch (e) { console.error('[main][db] tx error', e && (e as Error).message) } }
    }

    

    // Ensure schema
    db.exec(`CREATE TABLE IF NOT EXISTS ingredients (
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
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      precio REAL DEFAULT 0,
      category TEXT DEFAULT '',
      subcategory TEXT DEFAULT '',
      descripcion TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      sync_status TEXT DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      ingredient_id INTEGER NOT NULL,
      cantidad_usada REAL NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      sync_status TEXT DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      order_id INTEGER DEFAULT NULL,
      cantidad INTEGER DEFAULT 1,
      total REAL DEFAULT 0,
      ticket_id INTEGER DEFAULT NULL,
      is_delivery INTEGER DEFAULT 0,
      delivery_range TEXT DEFAULT '',
      courtesy_percent REAL DEFAULT 0,
      order_name TEXT DEFAULT '',
      payment_method TEXT DEFAULT 'efectivo',
      ticket TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      sync_status TEXT DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_name TEXT DEFAULT '',
      payment_method TEXT DEFAULT 'efectivo',
      is_delivery INTEGER DEFAULT 0,
      delivery_range TEXT DEFAULT '',
      delivery_fee REAL DEFAULT 0,
      discount_percent REAL DEFAULT 0,
      original_total REAL DEFAULT 0,
      total REAL DEFAULT 0,
      table_id INTEGER DEFAULT NULL,
      status TEXT DEFAULT 'pending',
      items_snapshot TEXT DEFAULT '[]',
      ticket_id INTEGER DEFAULT NULL,
      confirmed_at TEXT DEFAULT NULL,
      attended_seconds INTEGER DEFAULT 0,
      cancelled_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      sync_status TEXT DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_name TEXT DEFAULT '',
      payment_method TEXT DEFAULT 'efectivo',
      is_delivery INTEGER DEFAULT 0,
      delivery_range TEXT DEFAULT '',
      courtesy_percent REAL DEFAULT 0,
      delivery_fee REAL DEFAULT 0,
      items_count INTEGER DEFAULT 0,
      total REAL DEFAULT 0,
      printed_ticket TEXT DEFAULT '',
      products_snapshot TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      sync_status TEXT DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      role TEXT DEFAULT 'employee',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT DEFAULT 'operator',
      created_at TEXT DEFAULT (datetime('now'))
    );`)

    // additional tables for lots and stock movements
    db.exec(`CREATE TABLE IF NOT EXISTS lots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ingredient_id INTEGER NOT NULL,
      lote TEXT DEFAULT '',
      cantidad REAL DEFAULT 0,
      caducidad TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ingredient_id INTEGER NOT NULL,
      lot_id INTEGER DEFAULT NULL,
      tipo TEXT NOT NULL,
      cantidad REAL NOT NULL,
      referencia TEXT DEFAULT '',
      staff_id INTEGER DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );`)

    // tables map for seating/layout
    db.exec(`CREATE TABLE IF NOT EXISTS tables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clave TEXT NOT NULL UNIQUE,
      nombre TEXT DEFAULT '',
      seats INTEGER DEFAULT 1,
      status TEXT DEFAULT 'free',
      current_sale_id INTEGER DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );`)

    // ensure product columns exist (category, subcategory, descripcion, image_url)
    const prodCols = db.prepare("PRAGMA table_info(products)").all()
    if (!prodCols.find((c: any) => c.name === 'category')) db.exec("ALTER TABLE products ADD COLUMN category TEXT DEFAULT ''")
    if (!prodCols.find((c: any) => c.name === 'subcategory')) db.exec("ALTER TABLE products ADD COLUMN subcategory TEXT DEFAULT ''")
    if (!prodCols.find((c: any) => c.name === 'descripcion')) db.exec("ALTER TABLE products ADD COLUMN descripcion TEXT DEFAULT ''")
    if (!prodCols.find((c: any) => c.name === 'image_url')) db.exec("ALTER TABLE products ADD COLUMN image_url TEXT DEFAULT ''")

    const orderCols = db.prepare("PRAGMA table_info(orders)").all()
    if (!orderCols.find((c: any) => c.name === 'attended_seconds')) db.exec("ALTER TABLE orders ADD COLUMN attended_seconds INTEGER DEFAULT 0")
    if (!orderCols.find((c: any) => c.name === 'firestore_doc_id')) db.exec("ALTER TABLE orders ADD COLUMN firestore_doc_id TEXT DEFAULT NULL")

    

    // perform normalization: update DB rows to ISO where needed
    try {
      const all = db.prepare('SELECT id, created_at FROM sales').all()
      for (const r of all) {
        const iso = normalizeCreatedAt(r.created_at)
        if (iso && String(iso) !== String(r.created_at)) {
          try { db.prepare('UPDATE sales SET created_at = ? WHERE id = ?').run([iso, r.id]) } catch (e) { /* ignore per-row errors */ }
        }
      }
      // rewrite CSV to reflect normalized DB (skip when running in CSV-only read mode)
      if (!SALES_IMPORT_ONLY) {
        try {
          rewriteSalesCsvFromDb()
        } catch (e) { /* ignore */ }
      } else {
        console.log('[main][db] SALES_IMPORT_ONLY enabled — skipping rewriteSalesCsvFromDb')
      }
    } catch (e) {
      console.error('[normalize created_at] error', e && (e as Error).message)
    }

    // ensure ingredients has stock_maximo and caducidad columns
    try {
      const ingCols = db.prepare("PRAGMA table_info(ingredients)").all()
      if (!ingCols.find((c: any) => c.name === 'stock_maximo')) db.exec("ALTER TABLE ingredients ADD COLUMN stock_maximo REAL DEFAULT 0")
      if (!ingCols.find((c: any) => c.name === 'caducidad')) db.exec("ALTER TABLE ingredients ADD COLUMN caducidad TEXT DEFAULT NULL")
    } catch (e) { /* ignore */ }

    // ensure sales has staff_id column
    try {
      const salesCols = db.prepare("PRAGMA table_info(sales)").all()
      if (!salesCols.find((c: any) => c.name === 'staff_id')) db.exec("ALTER TABLE sales ADD COLUMN staff_id INTEGER DEFAULT NULL")
    } catch (e) {
      // ignore
    }
    // ensure sales has table_id column
    try {
      const salesCols4 = db.prepare("PRAGMA table_info(sales)").all()
      if (!salesCols4.find((c: any) => c.name === 'order_id')) db.exec("ALTER TABLE sales ADD COLUMN order_id INTEGER DEFAULT NULL")
      if (!salesCols4.find((c: any) => c.name === 'ticket_id')) db.exec("ALTER TABLE sales ADD COLUMN ticket_id INTEGER DEFAULT NULL")
      if (!salesCols4.find((c: any) => c.name === 'table_id')) db.exec("ALTER TABLE sales ADD COLUMN table_id INTEGER DEFAULT NULL")
      // ensure sales has is_delivery column
      if (!salesCols4.find((c: any) => c.name === 'is_delivery')) db.exec("ALTER TABLE sales ADD COLUMN is_delivery INTEGER DEFAULT 0")
      if (!salesCols4.find((c: any) => c.name === 'delivery_range')) db.exec("ALTER TABLE sales ADD COLUMN delivery_range TEXT DEFAULT ''")
      if (!salesCols4.find((c: any) => c.name === 'courtesy_percent')) db.exec("ALTER TABLE sales ADD COLUMN courtesy_percent REAL DEFAULT 0")
      if (!salesCols4.find((c: any) => c.name === 'order_name')) db.exec("ALTER TABLE sales ADD COLUMN order_name TEXT DEFAULT ''")
      if (!salesCols4.find((c: any) => c.name === 'payment_method')) db.exec("ALTER TABLE sales ADD COLUMN payment_method TEXT DEFAULT 'efectivo'")
      if (!salesCols4.find((c: any) => c.name === 'ticket')) db.exec("ALTER TABLE sales ADD COLUMN ticket TEXT DEFAULT ''")
    } catch (e) { }

    // ensure sales has synced column for Firestore sync (0 = not synced, 1 = synced)
    try {
      const salesCols2 = db.prepare("PRAGMA table_info(sales)").all()
      if (!salesCols2.find((c: any) => c.name === 'synced')) db.exec("ALTER TABLE sales ADD COLUMN synced INTEGER DEFAULT 0")
    } catch (e) {
      // ignore
    }
    // ensure sales has last_synced_at
    try {
      const salesCols3 = db.prepare("PRAGMA table_info(sales)").all()
      if (!salesCols3.find((c: any) => c.name === 'last_synced_at')) db.exec("ALTER TABLE sales ADD COLUMN last_synced_at TEXT DEFAULT NULL")
    } catch (e) { }

    // ensure other tables have synced and last_synced_at columns
    const tablesToEnsure = ['products','staff','recipes','ingredients','lots','stock_movements','orders']
    for (const t of tablesToEnsure) {
      try {
        const cols = db.prepare(`PRAGMA table_info(${t})`).all()
        if (!cols.find((c: any) => c.name === 'synced')) db.exec(`ALTER TABLE ${t} ADD COLUMN synced INTEGER DEFAULT 0`)
        if (!cols.find((c: any) => c.name === 'last_synced_at')) db.exec(`ALTER TABLE ${t} ADD COLUMN last_synced_at TEXT DEFAULT NULL`)
      } catch (e) { /* ignore */ }
    }
    try {
      const ticketCols = db.prepare("PRAGMA table_info(tickets)").all()
      if (!ticketCols.find((c: any) => c.name === 'synced')) db.exec("ALTER TABLE tickets ADD COLUMN synced INTEGER DEFAULT 0")
      if (!ticketCols.find((c: any) => c.name === 'last_synced_at')) db.exec("ALTER TABLE tickets ADD COLUMN last_synced_at TEXT DEFAULT NULL")
    } catch (e) { /* ignore */ }
    // seed minimal data if empty
    const prodCount = db.prepare('SELECT count(*) as c FROM products').get()?.c || 0
    if (prodCount === 0) {
      const insert = db.prepare('INSERT INTO products (nombre, precio) VALUES (?,?)')
      const sample = [['Latte', 2.5], ['Americano', 1.8], ['Scone', 2.2]] as Array<[string, number]>
      for (const p of sample) insert.run([p[0], p[1]])
    }

    // seed an Admin user if none, and normalize legacy lowercase admin username
    try {
      const userCount = db.prepare('SELECT count(*) as c FROM users').get()?.c || 0
      if (userCount === 0) {
        const hash = crypto.createHash('sha256').update('admin').digest('hex')
        db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?,?,?)').run(['Admin', hash, 'admin'])
        console.log('[main][db] seeded admin user (username: Admin / password: admin)')
      } else {
        try {
          const legacyAdmin = db.prepare('SELECT id FROM users WHERE username = ?').get(['admin'])
          const properAdmin = db.prepare('SELECT id FROM users WHERE username = ?').get(['Admin'])
          if (legacyAdmin && legacyAdmin.id && !properAdmin) {
            db.prepare('UPDATE users SET username = ? WHERE id = ?').run(['Admin', legacyAdmin.id])
            console.log('[main][db] migrated legacy admin username to Admin')
          }
        } catch (inner) {
          // ignore normalization failures
        }
      }
    } catch (e) {
      // ignore if users table missing etc
    }

    // seed staff catalog (admin + two employees) if empty
    try {
      const staffCount = db.prepare('SELECT count(*) as c FROM staff').get()?.c || 0
      if (staffCount === 0) {
        const ins = db.prepare('INSERT INTO staff (nombre, role) VALUES (?,?)')
        ins.run(['Admin', 'admin'])
        ins.run(['Juan', 'employee'])
        ins.run(['Jose', 'employee'])
        console.log('[main][db] seeded staff: Admin, Juan, Jose')
      }
    } catch (e) {
      // ignore
    }

    persist()
    console.log('[main][db] sql.js ready')
    return
  } catch (err) {
    console.error('[main][db] sql.js init failed', err && (err as Error).message)
    db = makeNoopDb()
    return
  }
}

export const dbApi = {
  getProducts: () => {
    if (SALES_IMPORT_ONLY) return readProductsCsv()
    return db.prepare('SELECT id, nombre, precio, category, subcategory, descripcion, image_url FROM products').all()
  },
  getInventory: () => {
    if (SALES_IMPORT_ONLY) return readInventoryCsv()
    return db.prepare('SELECT * FROM ingredients ORDER BY nombre').all()
  },
  getLots: (ingredientId: number) => db.prepare(`SELECT * FROM lots WHERE ingredient_id = ? ORDER BY ${sqlCreatedToIsoExpr('created_at')} DESC`).all([ingredientId]),
  getAllLots: () => db.prepare(`SELECT * FROM lots ORDER BY ingredient_id, ${sqlCreatedToIsoExpr('created_at')} DESC`).all(),
  updateLot: (id: number, lote: string, cantidad: number, caducidad: string | null) => {
    // adjust ingredient.stock_actual by delta
    try {
      const cur = db.prepare('SELECT cantidad, ingredient_id FROM lots WHERE id = ?').get([id])
      if (!cur) return { changes: 0 }
      const oldQty = cur.cantidad || 0
      const ingId = cur.ingredient_id
      const delta = (cantidad || 0) - oldQty
      const res = db.prepare('UPDATE lots SET lote = ?, cantidad = ?, caducidad = ?, synced = 0, updated_at = datetime(\'now\') WHERE id = ?').run([lote || '', cantidad || 0, caducidad, id])
      try { db.prepare('UPDATE ingredients SET stock_actual = stock_actual + ?, updated_at = datetime(\'now\') WHERE id = ?').run([delta, ingId]) } catch (e) { }
      return db.prepare('SELECT * FROM lots WHERE id = ?').get([id])
    } catch (e) { return { changes: 0 } }
  },
  deleteLot: (id: number) => {
    try {
      const cur = db.prepare('SELECT cantidad, ingredient_id FROM lots WHERE id = ?').get([id])
      if (cur) {
        const qty = cur.cantidad || 0
        const ingId = cur.ingredient_id
        db.prepare('DELETE FROM lots WHERE id = ?').run([id])
        try { db.prepare('UPDATE ingredients SET stock_actual = stock_actual - ?, updated_at = datetime(\'now\') WHERE id = ?').run([qty, ingId]) } catch (e) { }
        return { changes: 1 }
      }
      return { changes: 0 }
    } catch (e) { return { changes: 0 } }
  },
  createLot: (ingredientId: number, lote: string, cantidad: number, caducidad: string | null) => {
    db.prepare('INSERT INTO lots (ingredient_id, lote, cantidad, caducidad) VALUES (?,?,?,?)').run([ingredientId, lote || '', cantidad || 0, caducidad])
    // update aggregate stock on ingredient
    try { db.prepare('UPDATE ingredients SET stock_actual = stock_actual + ?, updated_at = datetime(\'now\') WHERE id = ?').run([cantidad, ingredientId]) } catch (e) { }
    return db.prepare('SELECT * FROM lots ORDER BY id DESC LIMIT 1').get()
  },
  getStockMovements: (ingredientId: number) => db.prepare(`SELECT * FROM stock_movements WHERE ingredient_id = ? ORDER BY ${sqlCreatedToIsoExpr('created_at')} DESC`).all([ingredientId]),
  createStockMovement: (ingredientId: number, lotId: number | null, tipo: string, cantidad: number, referencia: string | null, staffId: number | null) => {
    db.prepare('INSERT INTO stock_movements (ingredient_id, lot_id, tipo, cantidad, referencia, staff_id) VALUES (?,?,?,?,?,?)').run([ingredientId, lotId, tipo, cantidad, referencia || '', staffId])
    try { db.prepare('UPDATE ingredients SET stock_actual = stock_actual + ?, updated_at = datetime(\'now\') WHERE id = ?').run([cantidad, ingredientId]) } catch (e) { }
    return db.prepare('SELECT * FROM stock_movements ORDER BY id DESC LIMIT 1').get()
  },
  createIngredient: (n: string, u: string, sa: number, sm: number) => {
    if (SALES_IMPORT_ONLY) { console.warn('[dbApi][createIngredient] blocked by SALES_IMPORT_ONLY; CSV read-only'); return { success: false, error: 'csv_mode_read_only' } }
    db.prepare('INSERT INTO ingredients (nombre, unidad, stock_actual, stock_minimo) VALUES (?,?,?,?)').run([n, u, sa, sm])
    return db.prepare('SELECT * FROM ingredients ORDER BY id DESC LIMIT 1').get()
  },
  updateIngredient: (id: number, n: string, u: string, sa: number, sm: number) => {
    if (SALES_IMPORT_ONLY) { console.warn('[dbApi][updateIngredient] blocked by SALES_IMPORT_ONLY; CSV read-only'); return { success: false, error: 'csv_mode_read_only' } }
    db.prepare('UPDATE ingredients SET nombre=?, unidad=?, stock_actual=?, stock_minimo=?, updated_at=datetime(\'now\'), synced = 0 WHERE id=?').run([n, u, sa, sm, id])
    return db.prepare('SELECT * FROM ingredients WHERE id = ?').get([id])
  },
  deleteIngredient: (id: number) => {
    if (SALES_IMPORT_ONLY) { console.warn('[dbApi][deleteIngredient] blocked by SALES_IMPORT_ONLY; CSV read-only'); return { changes: 0, error: 'csv_mode_read_only' } }
    return db.prepare('DELETE FROM ingredients WHERE id = ?').run([id])
  },
  getRecipes: () => {
    if (SALES_IMPORT_ONLY) return readRecipesCsv()
    return db.prepare('SELECT * FROM recipes').all()
  },
  createProduct: (n: string, p: number) => {
    if (SALES_IMPORT_ONLY) { console.warn('[dbApi][createProduct] blocked by SALES_IMPORT_ONLY; CSV read-only'); return { success: false, error: 'csv_mode_read_only' } }
    db.prepare('INSERT INTO products (nombre, precio) VALUES (?,?)').run([n, p])
    return db.prepare('SELECT * FROM products ORDER BY id DESC LIMIT 1').get()
  },
  updateProduct: (id: number, n: string, p: number) => {
    if (SALES_IMPORT_ONLY) { console.warn('[dbApi][updateProduct] blocked by SALES_IMPORT_ONLY; CSV read-only'); return { success: false, error: 'csv_mode_read_only' } }
    db.prepare('UPDATE products SET nombre=?, precio=?, updated_at=datetime(\'now\'), synced = 0 WHERE id=?').run([n, p, id])
    return db.prepare('SELECT * FROM products WHERE id = ?').get([id])
  },
  deleteProduct: (id: number) => {
    if (SALES_IMPORT_ONLY) { console.warn('[dbApi][deleteProduct] blocked by SALES_IMPORT_ONLY; CSV read-only'); return { changes: 0, error: 'csv_mode_read_only' } }
    return db.prepare('DELETE FROM products WHERE id = ?').run([id])
  },
  createSale: (productId: number, cantidad: number, total: number, staffId: number | null = null, tableId: number | null = null, isDelivery: number | null = 0, created_at: string | null = null, ticket: string | null = null, ticketId: number | null = null, orderId: number | null = null) => {
    const created = created_at || formatDateDMY(new Date())
    db.prepare('INSERT INTO sales (product_id, order_id, cantidad, total, ticket_id, is_delivery, staff_id, table_id, ticket, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run([productId, orderId, cantidad, total, ticketId, isDelivery ? 1 : 0, staffId, tableId, ticket || '', created])
    const last = db.prepare('SELECT * FROM sales ORDER BY id DESC LIMIT 1').get()
    try { syncSaleToCsv(last) } catch (e) { /* ignore */ }
    return last
  },
  replaceSalesFromArray: (rows: any[]) => {
    try {
      if (SALES_IMPORT_ONLY) {
        console.warn('[dbApi][replaceSalesFromArray] blocked by SALES_IMPORT_ONLY; only import from sales.csv allowed')
        return { success: false, error: 'sales_import_restricted' }
      }
      db.transaction(() => {
        try { db.exec('DELETE FROM sales') } catch (e) { /* ignore */ }
        const ins = db.prepare('INSERT INTO sales (product_id, order_id, cantidad, total, ticket_id, is_delivery, staff_id, table_id, ticket, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        for (const r of rows) {
          const pid = r.product_id || r.productId || null
          const orderId = r.order_id || r.orderId || null
          const ticketId = r.ticket_id || r.ticketId || null
          const cantidad = Number(r.cantidad || r.qty || r.quantity || 1)
          const total = Number(r.total || 0)
          const staffId = r.staff_id || r.staffId || null
          const tableId = r.table_id || r.tableId || null
          const isDelivery = r.is_delivery || r.isDelivery || r.delivery || 0
          const ticket = String(r.ticket || '')
          let created = typeof r.created_at !== 'undefined' ? r.created_at : (r.createdAt || r.date || '')
          try { created = normalizeCreatedAt(created) } catch (e) { /* keep raw */ }
          ins.run([pid, orderId, cantidad, total, ticketId, isDelivery ? 1 : 0, staffId, tableId, ticket, created])
        }
      })()
      try { rewriteSalesCsvFromDb() } catch (e) { /* ignore */ }
      return { success: true, inserted: rows.length }
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  },
  getOrders: () => {
    try {
      // Exclude soft-deleted orders from normal listing
      const rows = db.prepare(`SELECT * FROM orders WHERE status IS NULL OR status <> 'deleted' ORDER BY ${sqlCreatedToIsoExpr('created_at')} ASC, id ASC`).all()
      return rows.map((row: any) => ({
        ...row,
        items: (() => {
          try { return JSON.parse(String(row.items_snapshot || '[]')) } catch (e) { return [] }
        })()
      }))
    } catch (e) { return [] }
  },
  createOrder: (payload: any = {}) => {
    const customerName = String(payload.customer_name || payload.customerName || payload.order_name || payload.orderName || '')
    const paymentMethod = String(payload.payment_method || payload.paymentMethod || 'efectivo')
    const isDelivery = payload.is_delivery || payload.isDelivery ? 1 : 0
    const deliveryRange = String(payload.delivery_range || payload.deliveryRange || '')
    const deliveryFee = Number(payload.delivery_fee || 0)
    const discountPercent = Number(payload.discount_percent || 0)
    const originalTotal = Number(payload.original_total || 0)
    const total = Number(payload.total || 0)
    const tableId = payload.table_id ? Number(payload.table_id) : null
    const status = String(payload.status || 'pending')
    const itemsSnapshot = typeof payload.items_snapshot === 'string' ? payload.items_snapshot : JSON.stringify(payload.items_snapshot || payload.items || [])
    const confirmedAt = payload.confirmed_at ? String(payload.confirmed_at) : null
    const cancelledAt = payload.cancelled_at ? String(payload.cancelled_at) : null
    const ticketId = payload.ticket_id ? Number(payload.ticket_id) : null
    db.prepare('INSERT INTO orders (customer_name, payment_method, is_delivery, delivery_range, delivery_fee, discount_percent, original_total, total, table_id, status, items_snapshot, ticket_id, confirmed_at, cancelled_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run([customerName, paymentMethod, isDelivery, deliveryRange, deliveryFee, discountPercent, originalTotal, total, tableId, status, itemsSnapshot, ticketId, confirmedAt, cancelledAt, new Date().toISOString()])
    const last = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 1').get()
    return {
      ...last,
      items: (() => { try { return JSON.parse(String(last.items_snapshot || '[]')) } catch (e) { return [] } })()
    }
  },
  updateOrder: (orderId: number, patch: any = {}) => {
    try {
      const cols: string[] = []
      const vals: any[] = []
      if (patch.customer_name !== undefined || patch.customerName !== undefined || patch.order_name !== undefined || patch.orderName !== undefined) {
        const cn = patch.customer_name ?? patch.customerName ?? patch.order_name ?? patch.orderName
        cols.push('customer_name = ?'); vals.push(String(cn ?? ''))
      }
      if (patch.payment_method !== undefined) { cols.push('payment_method = ?'); vals.push(String(patch.payment_method || 'efectivo')) }
      if (patch.is_delivery !== undefined) { cols.push('is_delivery = ?'); vals.push(patch.is_delivery ? 1 : 0) }
      if (patch.delivery_range !== undefined) { cols.push('delivery_range = ?'); vals.push(String(patch.delivery_range || '')) }
      if (patch.delivery_fee !== undefined) { cols.push('delivery_fee = ?'); vals.push(Number(patch.delivery_fee || 0)) }
      if (patch.discount_percent !== undefined) { cols.push('discount_percent = ?'); vals.push(Number(patch.discount_percent || 0)) }
      if (patch.original_total !== undefined) { cols.push('original_total = ?'); vals.push(Number(patch.original_total || 0)) }
      if (patch.total !== undefined) { cols.push('total = ?'); vals.push(Number(patch.total || 0)) }
      if (patch.table_id !== undefined) { cols.push('table_id = ?'); vals.push(patch.table_id ? Number(patch.table_id) : null) }
      if (patch.status !== undefined) { cols.push('status = ?'); vals.push(String(patch.status || 'pending')) }
      if (patch.items_snapshot !== undefined || patch.items !== undefined) {
        cols.push('items_snapshot = ?')
        vals.push(typeof patch.items_snapshot === 'string' ? patch.items_snapshot : JSON.stringify(patch.items_snapshot || patch.items || []))
      }
      if (patch.ticket_id !== undefined) { cols.push('ticket_id = ?'); vals.push(patch.ticket_id ? Number(patch.ticket_id) : null) }
      if (patch.confirmed_at !== undefined) { cols.push('confirmed_at = ?'); vals.push(patch.confirmed_at ? String(patch.confirmed_at) : null) }
      if (patch.attended_seconds !== undefined) { cols.push('attended_seconds = ?'); vals.push(Number(patch.attended_seconds || 0)) }
      if (patch.cancelled_at !== undefined) { cols.push('cancelled_at = ?'); vals.push(patch.cancelled_at ? String(patch.cancelled_at) : null) }
      if (!cols.length) return { success: true }
      vals.push(orderId)
      db.prepare(`UPDATE orders SET ${cols.join(', ')}, synced = 0, updated_at = datetime('now') WHERE id = ?`).run(vals)
      const row = db.prepare('SELECT * FROM orders WHERE id = ?').get([orderId])
      return { success: true, order: { ...row, items: (() => { try { return JSON.parse(String(row.items_snapshot || '[]')) } catch (e) { return [] } })() } }
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  },
  deleteOrder: (orderId: number) => {
    try {
      // check if deleted_at column exists; if not, only set status and synced flag
      try {
        const cols = db.prepare("PRAGMA table_info('orders')").all() || []
        const hasDeletedAt = cols.some((c: any) => String(c.name) === 'deleted_at')
        if (hasDeletedAt) {
          db.prepare("UPDATE orders SET status = ?, deleted_at = datetime('now'), synced = 0, updated_at = datetime('now') WHERE id = ?").run(['deleted', orderId])
        } else {
          db.prepare("UPDATE orders SET status = ?, synced = 0, updated_at = datetime('now') WHERE id = ?").run(['deleted', orderId])
        }
      } catch (e) {
        // fallback: attempt minimal update
        db.prepare("UPDATE orders SET status = ?, synced = 0, updated_at = datetime('now') WHERE id = ?").run(['deleted', orderId])
      }
      const row = db.prepare('SELECT * FROM orders WHERE id = ?').get([orderId])
      return { success: true, order: row }
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  },
  /** Remote document was deleted in Firestore — mark local row deleted without re-queueing a remote delete. */
  markOrderDeletedFromFirestore: (orderId: number) => {
    try {
      const existing = db.prepare('SELECT id FROM orders WHERE id = ?').get([orderId])
      if (!existing) return { success: true }
      try {
        const cols = db.prepare("PRAGMA table_info('orders')").all() || []
        const hasDeletedAt = cols.some((c: any) => String(c.name) === 'deleted_at')
        if (hasDeletedAt) {
          db.prepare("UPDATE orders SET status = ?, deleted_at = datetime('now'), synced = 1, last_synced_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(['deleted', orderId])
        } else {
          db.prepare("UPDATE orders SET status = ?, synced = 1, last_synced_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(['deleted', orderId])
        }
      } catch (e) {
        db.prepare("UPDATE orders SET status = ?, synced = 1, last_synced_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(['deleted', orderId])
      }
      return { success: true }
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  },
  markOrderDeletedByFirestoreDocId: (firestoreDocId: string) => {
    try {
      const docId = String(firestoreDocId || '').trim()
      if (!docId) return { success: true }
      try {
        const cols = db.prepare("PRAGMA table_info('orders')").all() || []
        const hasDeletedAt = cols.some((c: any) => String(c.name) === 'deleted_at')
        if (hasDeletedAt) {
          db.prepare("UPDATE orders SET status = ?, deleted_at = datetime('now'), synced = 1, last_synced_at = datetime('now'), updated_at = datetime('now') WHERE firestore_doc_id = ?").run(['deleted', docId])
        } else {
          db.prepare("UPDATE orders SET status = ?, synced = 1, last_synced_at = datetime('now'), updated_at = datetime('now') WHERE firestore_doc_id = ?").run(['deleted', docId])
        }
      } catch (e) {
        db.prepare("UPDATE orders SET status = ?, synced = 1, last_synced_at = datetime('now'), updated_at = datetime('now') WHERE firestore_doc_id = ?").run(['deleted', docId])
      }
      return { success: true }
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  },
  createTicket: (payload: any = {}) => {
    const customerName = String(payload.customer_name || payload.customerName || '')
    const paymentMethod = String(payload.payment_method || payload.paymentMethod || 'efectivo')
    const isDelivery = payload.is_delivery || payload.isDelivery ? 1 : 0
    const deliveryRange = String(payload.delivery_range || payload.deliveryRange || '')
    const courtesyPercent = Number(payload.courtesy_percent || 0)
    const deliveryFee = Number(payload.delivery_fee || 0)
    const itemsCount = Number(payload.items_count || 0)
    const total = Number(payload.total || 0)
    const printedTicket = String(payload.printed_ticket || '')
    const productsSnapshot = typeof payload.products_snapshot === 'string'
      ? payload.products_snapshot
      : JSON.stringify(payload.products_snapshot || [])
    db.prepare('INSERT INTO tickets (customer_name, payment_method, is_delivery, delivery_range, courtesy_percent, delivery_fee, items_count, total, printed_ticket, products_snapshot, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run([customerName, paymentMethod, isDelivery, deliveryRange, courtesyPercent, deliveryFee, itemsCount, total, printedTicket, productsSnapshot, formatDateDMY(new Date())])
    return db.prepare('SELECT * FROM tickets ORDER BY id DESC LIMIT 1').get()
  },
  updateTicket: (ticketId: number, patch: any = {}) => {
    try {
      const cols: string[] = []
      const vals: any[] = []
      if (patch.customer_name !== undefined) { cols.push('customer_name = ?'); vals.push(String(patch.customer_name || '')) }
      if (patch.payment_method !== undefined) { cols.push('payment_method = ?'); vals.push(String(patch.payment_method || 'efectivo')) }
      if (patch.delivery_range !== undefined) { cols.push('delivery_range = ?'); vals.push(String(patch.delivery_range || '')) }
      if (patch.courtesy_percent !== undefined) { cols.push('courtesy_percent = ?'); vals.push(Number(patch.courtesy_percent || 0)) }
      if (patch.delivery_fee !== undefined) { cols.push('delivery_fee = ?'); vals.push(Number(patch.delivery_fee || 0)) }
      if (patch.items_count !== undefined) { cols.push('items_count = ?'); vals.push(Number(patch.items_count || 0)) }
      if (patch.total !== undefined) { cols.push('total = ?'); vals.push(Number(patch.total || 0)) }
      if (patch.printed_ticket !== undefined) { cols.push('printed_ticket = ?'); vals.push(String(patch.printed_ticket || '')) }
      if (patch.products_snapshot !== undefined) {
        cols.push('products_snapshot = ?')
        vals.push(typeof patch.products_snapshot === 'string' ? patch.products_snapshot : JSON.stringify(patch.products_snapshot || []))
      }
      if (!cols.length) return { success: true }
      vals.push(ticketId)
      db.prepare(`UPDATE tickets SET ${cols.join(', ')}, synced = 0, updated_at = datetime('now') WHERE id = ?`).run(vals)
      return { success: true, ticket: db.prepare('SELECT * FROM tickets WHERE id = ?').get([ticketId]) }
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  },
  sellProduct: (productId: number, qty = 1, staffId: number | null = null, tableId: number | null = null, isDelivery: boolean | number = false, metadata: any = null) => {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get([productId])
    if (!product) throw new Error('Producto no encontrado')

    const orderId = metadata?.order_id ? Number(metadata.order_id) : null
    const ticketId = metadata?.ticket_id ? Number(metadata.ticket_id) : null
    const deliveryRange = String(metadata?.delivery_range || '')
    const courtesyPercent = Number(metadata?.courtesy_percent || 0)
    const orderName = String(metadata?.order_name || '')
    const paymentMethod = String(metadata?.payment_method || 'efectivo')

    // include staff_id if provided
    const insertSale = db.prepare('INSERT INTO sales (product_id, order_id, cantidad, total, ticket_id, is_delivery, delivery_range, courtesy_percent, order_name, payment_method, staff_id, table_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    const txn = db.transaction(() => {
      insertSale.run([productId, orderId, qty, (product.precio || 0) * qty, ticketId, isDelivery ? 1 : 0, deliveryRange, courtesyPercent, orderName, paymentMethod, staffId, tableId, formatDateDMY(new Date())])
    })
    txn()

    // fetch the sale we just inserted (sql.js doesn't provide lastInsertRowid reliably)
    const lastSale = db.prepare('SELECT * FROM sales ORDER BY id DESC LIMIT 1').get()

    // assign table if provided
    if (tableId && lastSale && lastSale.id) {
      try {
        db.prepare('UPDATE tables SET current_sale_id = ?, status = ?, updated_at = datetime(\'now\') WHERE id = ?').run([lastSale.id, 'occupied', tableId])
        db.prepare('UPDATE sales SET table_id = ? WHERE id = ?').run([tableId, lastSale.id])
      } catch (e) { /* ignore */ }
    }

    try { syncSaleToCsv(lastSale) } catch (e) { /* ignore */ }
    return { success: true, saleId: lastSale?.id }
  },
  updateSaleTotal: (saleId: number, total: number) => {
    try {
      db.prepare('UPDATE sales SET total = ?, updated_at = datetime(\'now\') WHERE id = ?').run([total, saleId])
      try { syncSaleToCsv(db.prepare('SELECT * FROM sales WHERE id = ?').get([saleId])) } catch (e) { /* ignore */ }
      return { success: true }
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  },
  // Aggregated availability check for entire order
  checkCombinedOrderAvailability: (items: Array<{ product_id: number; qty: number }>) => {
    return { sufficient: true, insufficient: [] }
  },
  createUser: (username: string, password: string, role = 'operator') => {
    const h = crypto.createHash('sha256').update(password).digest('hex')
    return db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?,?,?)').run([username, h, role])
  },
  getUsers: () => db.prepare('SELECT id, username, role, created_at FROM users ORDER BY username').all(),
  authenticateUser: (username: string, password: string) => {
    const h = crypto.createHash('sha256').update(password).digest('hex')
    const user = db.prepare('SELECT id, username, role FROM users WHERE username = ? AND password_hash = ?').get([username, h])
    if (!user) {
      try {
        // fallback: try matching against staff.csv (plaintext passwords in CSV)
        const staffListCsv = readStaffCsv()
        const wantedName = normalizePersonName(username)
        const matched = (staffListCsv || []).find((s: any) => normalizePersonName(s.nombre) === wantedName && (typeof s.password !== 'undefined' ? String(s.password) === String(password) : false))
        if (matched) {
          return { id: null, username: matched.nombre, role: matched.role || 'operator', staff_id: matched.id ?? null, staff_nombre: matched.nombre ?? null }
        }
      } catch (e) {
        /* ignore fallback errors */
      }
      return null
    }
    try {
      const wanted = normalizePersonName(user.username)
      const staffList = SALES_IMPORT_ONLY
        ? readStaffCsv()
        : db.prepare('SELECT id, nombre, role FROM staff ORDER BY id').all()
      const matchedStaff = (staffList || []).find((staff: any) => normalizePersonName(staff.nombre) === wanted)
      return { ...user, staff_id: matchedStaff?.id ?? null, staff_nombre: matchedStaff?.nombre ?? null }
    } catch (e) {
      return { ...user, staff_id: null, staff_nombre: null }
    }
  },
  createStaff: (nombre: string, role = 'employee') => {
    if (SALES_IMPORT_ONLY) { console.warn('[dbApi][createStaff] blocked by SALES_IMPORT_ONLY; CSV read-only'); return { success: false, error: 'csv_mode_read_only' } }
    db.prepare('INSERT INTO staff (nombre, role) VALUES (?,?)').run([nombre || '', role || 'employee'])
    return db.prepare('SELECT * FROM staff ORDER BY id DESC LIMIT 1').get()
  },
  updateStaff: (id: number, nombre: string, role: string) => {
    if (SALES_IMPORT_ONLY) { console.warn('[dbApi][updateStaff] blocked by SALES_IMPORT_ONLY; CSV read-only'); return { success: false, error: 'csv_mode_read_only' } }
    db.prepare('UPDATE staff SET nombre = ?, role = ?, updated_at = datetime(\'now\') WHERE id = ?').run([nombre || '', role || 'employee', id])
    return db.prepare('SELECT * FROM staff WHERE id = ?').get([id])
  },
  createRecipe: (product_id: number, ingredient_id: number, cantidad_usada: number) => {
    if (SALES_IMPORT_ONLY) { console.warn('[dbApi][createRecipe] blocked by SALES_IMPORT_ONLY; CSV read-only'); return { success: false, error: 'csv_mode_read_only' } }
    db.prepare('INSERT INTO recipes (product_id, ingredient_id, cantidad_usada) VALUES (?,?,?)').run([product_id, ingredient_id, cantidad_usada || 0])
    return db.prepare('SELECT * FROM recipes ORDER BY id DESC LIMIT 1').get()
  },
  updateRecipe: (id: number, product_id: number, ingredient_id: number, cantidad_usada: number) => {
    if (SALES_IMPORT_ONLY) { console.warn('[dbApi][updateRecipe] blocked by SALES_IMPORT_ONLY; CSV read-only'); return { success: false, error: 'csv_mode_read_only' } }
    db.prepare('UPDATE recipes SET product_id = ?, ingredient_id = ?, cantidad_usada = ?, updated_at = datetime(\'now\'), synced = 0 WHERE id = ?').run([product_id, ingredient_id, cantidad_usada || 0, id])
    return db.prepare('SELECT * FROM recipes WHERE id = ?').get([id])
  },
  deleteRecipe: (id: number) => {
    if (SALES_IMPORT_ONLY) { console.warn('[dbApi][deleteRecipe] blocked by SALES_IMPORT_ONLY; CSV read-only'); return { changes: 0, error: 'csv_mode_read_only' } }
    return db.prepare('DELETE FROM recipes WHERE id = ?').run([id])
  },
  getReports: () => {
    if (SALES_IMPORT_ONLY) {
      const rows = readSalesCsv()
      // build simple aggregates from CSV
        const salesByDayMap: Record<string, { day: string; total_sales: number; total_revenue: number; ticketIds: Set<string> }> = {}
      let totalCount = 0, totalRevenue = 0
      const salesByEmployeeMap: Record<string, any> = {}
      const topProductsMap: Record<string, any> = {}
      const recentSales = rows.map((r: any) => ({ id: r.id || '', product_id: r.product_id || '', product: r.product_nombre || r.product || '', staff_id: r.staff_id || '', staff: r.staff_nombre || r.staff || '', cantidad: Number(r.cantidad||0), total: Number(r.total||0), created_at: r.created_at || '' }))
        .sort((a: any,b: any) => (String(b.created_at) > String(a.created_at) ? 1 : -1)).slice(0,20)
      for (const r of rows) {
        const day = String(r.created_at || '').split('T')[0] || normalizeCreatedAt(r.created_at || '')
        const cnt = Number(r.cantidad || 0); const rev = Number(r.total || 0)
        totalCount++
        totalRevenue += rev
        if (!salesByDayMap[day]) salesByDayMap[day] = { day, total_sales: 0, total_revenue: 0, ticketIds: new Set<string>() }
        salesByDayMap[day].ticketIds.add(String(r.ticket_id || r.id || ''))
        salesByDayMap[day].total_sales = salesByDayMap[day].ticketIds.size
        salesByDayMap[day].total_revenue += rev
        const st = r.staff_nombre || r.staff || 'unknown'
        if (!salesByEmployeeMap[st]) salesByEmployeeMap[st] = { id: null, nombre: st, total_sales: 0, total_revenue: 0 }
        salesByEmployeeMap[st].total_sales += 1
        salesByEmployeeMap[st].total_revenue += rev
        const prod = r.product_nombre || r.product || 'unknown'
        if (!topProductsMap[prod]) topProductsMap[prod] = { id: null, nombre: prod, sold: 0, revenue: 0 }
        topProductsMap[prod].sold += cnt
        topProductsMap[prod].revenue += rev
      }
      const salesByDay = Object.values(salesByDayMap).map((row: any) => ({ day: row.day, total_sales: row.total_sales, total_revenue: row.total_revenue })).sort((a:any,b:any)=> b.day.localeCompare(a.day)).slice(0,30)
      const totalTickets = new Set(rows.map((r: any) => String(r.ticket_id || r.id || ''))).size
      const totals = { total_sales_count: totalTickets, total_revenue: totalRevenue }
      const salesByEmployee = Object.values(salesByEmployeeMap).sort((a:any,b:any)=> b.total_revenue - a.total_revenue)
      const topProducts = Object.values(topProductsMap).sort((a:any,b:any)=> b.sold - a.sold).slice(0,10)
      const consumption: any[] = []
      return { salesByDay, totals, salesByEmployee, topProducts, consumption, recentSales }
    }

    const salesByDay = db.prepare(`SELECT date(${sqlCreatedToIsoExpr('created_at')}) as day, COUNT(DISTINCT COALESCE(ticket_id, id)) as total_sales, SUM(total) as total_revenue FROM sales GROUP BY date(${sqlCreatedToIsoExpr('created_at')}) ORDER BY day DESC LIMIT 30`).all()

    const totals = db.prepare('SELECT COUNT(DISTINCT COALESCE(ticket_id, id)) as total_sales_count, IFNULL(SUM(total),0) as total_revenue FROM sales').get()

    const salesByEmployee = db.prepare(`SELECT st.id, st.nombre, COUNT(*) as total_sales, IFNULL(SUM(s.total),0) as total_revenue
      FROM sales s
      LEFT JOIN staff st ON s.staff_id = st.id
      GROUP BY st.id
      ORDER BY total_revenue DESC`).all()

    const topProducts = db.prepare(`SELECT p.id, p.nombre, COUNT(*) as sold, IFNULL(SUM(s.total),0) as revenue
      FROM sales s
      LEFT JOIN products p ON s.product_id = p.id
      GROUP BY p.id
      ORDER BY sold DESC
      LIMIT 10`).all()

    const consumption = db.prepare(`SELECT i.id, i.nombre, i.unidad, IFNULL(SUM(r.cantidad_usada * s.cantidad),0) as consumed
      FROM sales s
      JOIN recipes r ON s.product_id = r.product_id
      JOIN ingredients i ON r.ingredient_id = i.id
      GROUP BY i.id
      ORDER BY consumed DESC`).all()

    const recentSales = db.prepare(`SELECT s.id, s.product_id, p.nombre as product, s.staff_id, st.nombre as staff, s.cantidad, s.total, s.created_at
      FROM sales s
      LEFT JOIN products p ON s.product_id = p.id
      LEFT JOIN staff st ON s.staff_id = st.id
      ORDER BY ${sqlCreatedToIsoExpr('s.created_at')} DESC
      LIMIT 20`).all()

    return { salesByDay, totals, salesByEmployee, topProducts, consumption, recentSales }
  }
  ,
  getStaff: () => {
      if (SALES_IMPORT_ONLY) return readStaffCsv()
      return db.prepare('SELECT id, nombre, role FROM staff ORDER BY id').all()
    },
    getAllSales: () => {
      if (SALES_IMPORT_ONLY) {
        const rows = readSalesCsv()
        return rows.map((r: any) => ({ id: r.id || r.sale_id || '', product_id: r.product_id || '', product: r.product_nombre || r.product || '', staff_id: r.staff_id || '', staff: r.staff_nombre || r.staff || '', cantidad: Number(r.cantidad||0), total: Number(r.total||0), is_delivery: Number(r.is_delivery || 0), delivery_range: r.delivery_range || '', courtesy_percent: Number(r.courtesy_percent || 0), order_name: r.order_name || '', payment_method: r.payment_method || 'efectivo', created_at: r.created_at || '', synced: 1 }))
      }
      return db.prepare(`SELECT s.id, s.order_id, s.ticket_id, s.product_id, p.nombre as product, s.staff_id, st.nombre as staff, s.cantidad, s.total, s.is_delivery, s.delivery_range, s.courtesy_percent, s.order_name, s.payment_method, s.ticket, s.created_at, s.synced
      FROM sales s
      LEFT JOIN products p ON s.product_id = p.id
      LEFT JOIN staff st ON s.staff_id = st.id
      ORDER BY ${sqlCreatedToIsoExpr('s.created_at')} ASC`).all()
    }

    ,
    getSaleWithNames: (id: number) => {
      try {
        return db.prepare(`SELECT s.id, s.order_id, s.ticket_id, s.product_id, p.nombre as product, s.staff_id, st.nombre as staff, s.cantidad, s.total, s.is_delivery, s.delivery_range, s.courtesy_percent, s.order_name, s.payment_method, s.ticket, s.created_at, s.synced FROM sales s LEFT JOIN products p ON s.product_id = p.id LEFT JOIN staff st ON s.staff_id = st.id WHERE s.id = ?`).get([id])
      } catch (e) { return null }
    }

    ,
    markSaleSynced: (id: number) => db.prepare("UPDATE sales SET synced = 1, last_synced_at = datetime('now') WHERE id = ?").run([id]),
    getUnsynced: (table: string) => {
      try { return db.prepare(`SELECT * FROM ${table} WHERE synced = 0 ORDER BY id ASC`).all() } catch (e) { return [] }
    },
    markSynced: (table: string, id: number) => {
      try { return db.prepare(`UPDATE ${table} SET synced = 1, last_synced_at = datetime('now') WHERE id = ?`).run([id]) } catch (e) { return { changes: 0 } }
    }
    ,
    updateSaleMetadata: (saleId: number, patch: any) => {
      try {
        const cols: string[] = []
        const vals: any[] = []
        if (patch.courtesy_percent !== undefined) { cols.push('courtesy_percent = ?'); vals.push(Number(patch.courtesy_percent || 0)) }
        if (patch.delivery_range !== undefined) { cols.push('delivery_range = ?'); vals.push(String(patch.delivery_range || '')) }
        if (patch.order_name !== undefined) { cols.push('order_name = ?'); vals.push(String(patch.order_name || '')) }
        if (patch.payment_method !== undefined) { cols.push('payment_method = ?'); vals.push(String(patch.payment_method || 'efectivo')) }
        if (patch.ticket !== undefined) { cols.push('ticket = ?'); vals.push(String(patch.ticket || '')) }
        if (!cols.length) return { success: true }
        vals.push(saleId)
        db.prepare(`UPDATE sales SET ${cols.join(', ')}, synced = 0, updated_at = datetime('now') WHERE id = ?`).run(vals)
        try { syncSaleToCsv(db.prepare('SELECT * FROM sales WHERE id = ?').get([saleId])) } catch (e) { /* ignore */ }
        return { success: true }
      } catch (e) {
        return { success: false, error: (e && (e as Error).message) || 'unknown' }
      }
    }
    ,
    // Upsert helpers used by Firestore realtime listeners
    upsertProductFromRemote: (id: number, payload: any) => {
      try {
        const existing = db.prepare('SELECT id FROM products WHERE id = ?').get([id])
        const nombre = payload.nombre || payload.product_nombre || payload.name || ''
        const precio = typeof payload.precio !== 'undefined' ? Number(payload.precio) : (payload.price ? Number(payload.price) : 0)
        const category = payload.category || ''
        const subcategory = payload.subcategory || ''
        const descripcion = payload.descripcion || payload.description || ''
        const image_url = payload.image_url || payload.imageUrl || ''
        const updated_at = payload.updated_at ? String(payload.updated_at) : undefined
        if (existing && existing.id) {
          const params: any[] = [nombre, precio, category, subcategory, descripcion, image_url]
          let sql = 'UPDATE products SET nombre = ?, precio = ?, category = ?, subcategory = ?, descripcion = ?, image_url = ?, synced = 1, last_synced_at = datetime(\'now\')'
          if (updated_at) { sql += ', updated_at = ?'; params.push(updated_at) }
          sql += ' WHERE id = ?'
          params.push(id)
          db.prepare(sql).run(params)
          return db.prepare('SELECT * FROM products WHERE id = ?').get([id])
        } else {
          // insert with explicit id
          if (typeof id === 'number' && id > 0) {
            db.prepare('INSERT OR REPLACE INTO products (id, nombre, precio, category, subcategory, descripcion, image_url, synced, last_synced_at) VALUES (?,?,?,?,?,?,?,1,datetime(\'now\'))').run([id, nombre, precio, category, subcategory, descripcion, image_url])
            return db.prepare('SELECT * FROM products WHERE id = ?').get([id])
          } else {
            db.prepare('INSERT INTO products (nombre, precio, category, subcategory, descripcion, image_url, synced, last_synced_at) VALUES (?,?,?,?,?,?,1,datetime(\'now\'))').run([nombre, precio, category, subcategory, descripcion, image_url])
            return db.prepare('SELECT * FROM products ORDER BY id DESC LIMIT 1').get()
          }
        }
      } catch (e) { console.error('[main][db] upsertProductFromRemote error', e && (e as Error).message); return null }
    },
    upsertTicketFromRemote: (id: number, payload: any) => {
      try {
        const existing = db.prepare('SELECT id FROM tickets WHERE id = ?').get([id])
        const customer_name = String(payload.customer_name || payload.customerName || '')
        const payment_method = String(payload.payment_method || payload.paymentMethod || 'efectivo')
        const is_delivery = payload.is_delivery || payload.isDelivery ? 1 : 0
        const delivery_range = String(payload.delivery_range || payload.deliveryRange || '')
        const courtesy_percent = Number(payload.courtesy_percent || 0)
        const delivery_fee = Number(payload.delivery_fee || 0)
        const items_count = Number(payload.items_count || 0)
        const total = Number(payload.total || 0)
        const printed_ticket = String(payload.printed_ticket || '')
        const products_snapshot = typeof payload.products_snapshot === 'string' ? payload.products_snapshot : JSON.stringify(payload.products_snapshot || [])
        let created_at: any = payload.created_at || payload.createdAt || null
        try {
          if (created_at && typeof created_at === 'object' && typeof (created_at as any).toDate === 'function') {
            created_at = (created_at as any).toDate().toISOString()
          }
        } catch (e) { /* ignore */ }
        try { if (created_at) created_at = normalizeCreatedAt(created_at) } catch (e) { /* ignore */ }
        if (existing && existing.id) {
          db.prepare('UPDATE tickets SET customer_name = ?, payment_method = ?, is_delivery = ?, delivery_range = ?, courtesy_percent = ?, delivery_fee = ?, items_count = ?, total = ?, printed_ticket = ?, products_snapshot = ?, created_at = ?, synced = 1, last_synced_at = datetime(\'now\') WHERE id = ?').run([customer_name, payment_method, is_delivery, delivery_range, courtesy_percent, delivery_fee, items_count, total, printed_ticket, products_snapshot, created_at || '', id])
          return db.prepare('SELECT * FROM tickets WHERE id = ?').get([id])
        }
        db.prepare('INSERT OR REPLACE INTO tickets (id, customer_name, payment_method, is_delivery, delivery_range, courtesy_percent, delivery_fee, items_count, total, printed_ticket, products_snapshot, created_at, synced, last_synced_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,datetime(\'now\'))').run([id, customer_name, payment_method, is_delivery, delivery_range, courtesy_percent, delivery_fee, items_count, total, printed_ticket, products_snapshot, created_at || ''])
        return db.prepare('SELECT * FROM tickets WHERE id = ?').get([id])
      } catch (e) { console.error('[main][db] upsertTicketFromRemote error', e && (e as Error).message); return null }
    },
    upsertStaffFromRemote: (id: number, payload: any) => {
      try {
        const existing = db.prepare('SELECT id FROM staff WHERE id = ?').get([id])
        const nombre = String(payload.nombre || payload.name || payload.staff_nombre || '')
        const role = String(payload.role || payload.user_role || 'employee')
        const updated_at = payload.updated_at ? String(payload.updated_at) : undefined
        if (existing && existing.id) {
          const params: any[] = [nombre, role]
          let sql = 'UPDATE staff SET nombre = ?, role = ?, synced = 1, last_synced_at = datetime(\'now\')'
          if (updated_at) { sql += ', updated_at = ?'; params.push(updated_at) }
          sql += ' WHERE id = ?'
          params.push(id)
          db.prepare(sql).run(params)
          return db.prepare('SELECT * FROM staff WHERE id = ?').get([id])
        } else {
          if (typeof id === 'number' && id > 0) {
            db.prepare('INSERT OR REPLACE INTO staff (id, nombre, role, synced, last_synced_at) VALUES (?,?,?,?,datetime(\'now\'))').run([id, nombre, role, 1])
            return db.prepare('SELECT * FROM staff WHERE id = ?').get([id])
          } else {
            db.prepare('INSERT INTO staff (nombre, role, synced, last_synced_at) VALUES (?,?,1,datetime(\'now\'))').run([nombre, role])
            return db.prepare('SELECT * FROM staff ORDER BY id DESC LIMIT 1').get()
          }
        }
      } catch (e) { console.error('[main][db] upsertStaffFromRemote error', e && (e as Error).message); return null }
    },
    upsertIngredientFromRemote: (id: number, payload: any) => {
      try {
        const existing = db.prepare('SELECT id FROM ingredients WHERE id = ?').get([id])
        const nombre = String(payload.nombre || payload.name || payload.ingredient_nombre || '')
        const unidad = String(payload.unidad || payload.unit || '')
        const stock_actual = typeof payload.stock_actual !== 'undefined' ? Number(payload.stock_actual) : (payload.stockActual ? Number(payload.stockActual) : 0)
        const stock_minimo = typeof payload.stock_minimo !== 'undefined' ? Number(payload.stock_minimo) : (payload.stockMinimo ? Number(payload.stockMinimo) : 0)
        const stock_maximo = typeof payload.stock_maximo !== 'undefined' ? Number(payload.stock_maximo) : (payload.stockMaximo ? Number(payload.stockMaximo) : 0)
        const caducidad = payload.caducidad || payload.expiry || null
        const updated_at = payload.updated_at ? String(payload.updated_at) : undefined
        if (existing && existing.id) {
          const params: any[] = [nombre, unidad, stock_actual, stock_minimo, stock_maximo, caducidad]
          let sql = 'UPDATE ingredients SET nombre = ?, unidad = ?, stock_actual = ?, stock_minimo = ?, stock_maximo = ?, caducidad = ?, synced = 1, last_synced_at = datetime(\'now\')'
          if (updated_at) { sql += ', updated_at = ?'; params.push(updated_at) }
          sql += ' WHERE id = ?'
          params.push(id)
          db.prepare(sql).run(params)
          return db.prepare('SELECT * FROM ingredients WHERE id = ?').get([id])
        } else {
          if (typeof id === 'number' && id > 0) {
            db.prepare('INSERT OR REPLACE INTO ingredients (id, nombre, unidad, stock_actual, stock_minimo, stock_maximo, caducidad, synced, last_synced_at) VALUES (?,?,?,?,?,?,?,?,datetime(\'now\'))').run([id, nombre, unidad, stock_actual, stock_minimo, stock_maximo, caducidad, 1])
            return db.prepare('SELECT * FROM ingredients WHERE id = ?').get([id])
          } else {
            db.prepare('INSERT INTO ingredients (nombre, unidad, stock_actual, stock_minimo, stock_maximo, caducidad, synced, last_synced_at) VALUES (?,?,?,?,?,?,1,datetime(\'now\'))').run([nombre, unidad, stock_actual, stock_minimo, stock_maximo, caducidad])
            return db.prepare('SELECT * FROM ingredients ORDER BY id DESC LIMIT 1').get()
          }
        }
      } catch (e) { console.error('[main][db] upsertIngredientFromRemote error', e && (e as Error).message); return null }
    },
    upsertOrderFromRemote: (firestoreDocumentId: string, payload: any) => {
      try {
        const docIdStr = String(firestoreDocumentId || '').trim()
        let sqlId: number | null = null
        if (/^\d+$/.test(docIdStr)) {
          const n = parseInt(docIdStr, 10)
          if (n > 0) sqlId = n
        }
        if (sqlId == null) {
          const p = Number(payload?.id ?? payload?.order_id ?? payload?.orderId)
          if (Number.isFinite(p) && p > 0) sqlId = Math.trunc(p)
        }
        if (sqlId == null) {
          console.warn('[main][db] upsertOrderFromRemote: could not resolve local order id', { docIdStr, payloadId: payload?.id })
          return null
        }
        const storeFirestoreDocId = /^\d+$/.test(docIdStr) && parseInt(docIdStr, 10) === sqlId ? null : docIdStr

        const existing = db.prepare('SELECT id, status, firestore_doc_id FROM orders WHERE id = ?').get([sqlId]) as { id: number; status: string; firestore_doc_id?: string | null } | undefined
        // if the local copy is marked deleted, skip upserting from remote to avoid resurrecting it
        if (existing && existing.status === 'deleted') {
          console.log('[main][db] skipping upsert of remote order because local order is deleted', sqlId)
          const row = db.prepare('SELECT * FROM orders WHERE id = ?').get([sqlId])
          return { ...row, items: (() => { try { return JSON.parse(String(row.items_snapshot || '[]')) } catch (e) { return [] } })() }
        }
        const fidForDb = storeFirestoreDocId != null ? storeFirestoreDocId : (existing?.firestore_doc_id != null && String(existing.firestore_doc_id).trim() ? String(existing.firestore_doc_id).trim() : null)

        const customer_name = String(payload.customer_name || payload.customerName || payload.order_name || payload.orderName || '')
        const payment_method = String(payload.payment_method || payload.paymentMethod || 'efectivo')
        const is_delivery = payload.is_delivery || payload.isDelivery ? 1 : 0
        const delivery_range = String(payload.delivery_range || payload.deliveryRange || '')
        const delivery_fee = Number(payload.delivery_fee || 0)
        const discount_percent = Number(payload.discount_percent || 0)
        const original_total = Number(payload.original_total || 0)
        const total = Number(payload.total || 0)
        const table_id = payload.table_id ? Number(payload.table_id) : null
        const status = String(payload.status || 'pending')
        const items_snapshot = typeof payload.items_snapshot === 'string' ? payload.items_snapshot : JSON.stringify(payload.items_snapshot || payload.items || [])
        const ticket_id = payload.ticket_id ? Number(payload.ticket_id) : null
        const attended_seconds = Number(payload.attended_seconds ?? payload.attendedSeconds ?? 0)
        let confirmed_at: any = payload.confirmed_at || null
        let cancelled_at: any = payload.cancelled_at || null
        try {
          if (confirmed_at && typeof confirmed_at === 'object' && typeof (confirmed_at as any).toDate === 'function') confirmed_at = (confirmed_at as any).toDate().toISOString()
        } catch (e) { /* ignore */ }
        try {
          if (cancelled_at && typeof cancelled_at === 'object' && typeof (cancelled_at as any).toDate === 'function') cancelled_at = (cancelled_at as any).toDate().toISOString()
        } catch (e) { /* ignore */ }
        confirmed_at = confirmed_at ? String(confirmed_at) : null
        cancelled_at = cancelled_at ? String(cancelled_at) : null
        let created_at: any = payload.created_at || payload.createdAt || null
        try {
          if (created_at && typeof created_at === 'object' && typeof (created_at as any).toDate === 'function') created_at = (created_at as any).toDate().toISOString()
        } catch (e) { /* ignore */ }
        try { if (created_at) created_at = normalizeCreatedAt(created_at) } catch (e) { /* ignore */ }
        if (existing && existing.id) {
          db.prepare('UPDATE orders SET customer_name = ?, payment_method = ?, is_delivery = ?, delivery_range = ?, delivery_fee = ?, discount_percent = ?, original_total = ?, total = ?, table_id = ?, status = ?, items_snapshot = ?, ticket_id = ?, confirmed_at = ?, attended_seconds = ?, cancelled_at = ?, created_at = ?, firestore_doc_id = ?, synced = 1, last_synced_at = datetime(\'now\') WHERE id = ?').run([customer_name, payment_method, is_delivery, delivery_range, delivery_fee, discount_percent, original_total, total, table_id, status, items_snapshot, ticket_id, confirmed_at, attended_seconds, cancelled_at, created_at || '', fidForDb, sqlId])
        } else {
          db.prepare('INSERT OR REPLACE INTO orders (id, customer_name, payment_method, is_delivery, delivery_range, delivery_fee, discount_percent, original_total, total, table_id, status, items_snapshot, ticket_id, confirmed_at, attended_seconds, cancelled_at, created_at, firestore_doc_id, synced, last_synced_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,datetime(\'now\'))').run([sqlId, customer_name, payment_method, is_delivery, delivery_range, delivery_fee, discount_percent, original_total, total, table_id, status, items_snapshot, ticket_id, confirmed_at, attended_seconds, cancelled_at, created_at || '', fidForDb])
        }
        const row = db.prepare('SELECT * FROM orders WHERE id = ?').get([sqlId])
        return { ...row, items: (() => { try { return JSON.parse(String(row.items_snapshot || '[]')) } catch (e) { return [] } })() }
      } catch (e) { console.error('[main][db] upsertOrderFromRemote error', e && (e as Error).message); return null }
    },
    upsertSaleFromRemote: (id: number, payload: any) => {
      try {
        if (SALES_IMPORT_ONLY) {
          console.warn('[dbApi][upsertSaleFromRemote] blocked by SALES_IMPORT_ONLY; remote upserts disabled')
          return null
        }
        const existing = db.prepare('SELECT id FROM sales WHERE id = ?').get([id])
        // normalize incoming payload fields and handle Firestore Timestamp objects
        let product_id = payload.product_id || payload.productId || null
        const order_id = payload.order_id || payload.orderId || null
        const ticket_id = payload.ticket_id || payload.ticketId || null
        const cantidad = Number(payload.cantidad || payload.qty || payload.quantity || 1)
        const total = Number(payload.total || 0)
        let staff_id = payload.staff_id || payload.staffId || null
        const table_id = payload.table_id || payload.tableId || null
        const is_delivery = (payload.is_delivery || payload.isDelivery || payload.delivery) ? 1 : 0
        const delivery_range = String(payload.delivery_range || payload.deliveryRange || '')
        const courtesy_percent = Number(payload.courtesy_percent ?? payload.discount_percent ?? 0)
        const order_name = String(payload.order_name || payload.customer_name || payload.customerName || '')
        const payment_method = String(payload.payment_method || payload.paymentMethod || 'efectivo')
        const ticket = String(payload.ticket || '')
        let created_at: any = payload.created_at || payload.createdAt || payload.date || null

        // If created_at is a Firestore Timestamp object, convert to ISO string
        try {
          if (created_at && typeof created_at === 'object' && typeof (created_at as any).toDate === 'function') {
            const d = (created_at as any).toDate()
            created_at = d.toISOString()
          }
        } catch (e) { /* ignore */ }

        // If product_id missing but a product name is provided, try to map to local product id
        try {
          if ((!product_id || product_id === null) && (payload.product_nombre || payload.product || payload.productName)) {
            const pname = String(payload.product_nombre || payload.product || payload.productName).trim().toLowerCase()
            if (pname) {
              const found = db.prepare('SELECT id FROM products WHERE lower(nombre) = ? LIMIT 1').get([pname])
              if (found && found.id) product_id = found.id
            }
          }
        } catch (e) { /* ignore mapping errors */ }

        // If staff_id missing but staff name provided, try to map to local staff id
        try {
          if ((!staff_id || staff_id === null) && (payload.staff_nombre || payload.staff || payload.staffName)) {
            const sname = String(payload.staff_nombre || payload.staff || payload.staffName).trim().toLowerCase()
            if (sname) {
              const foundS = db.prepare('SELECT id FROM staff WHERE lower(nombre) = ? LIMIT 1').get([sname])
              if (foundS && foundS.id) staff_id = foundS.id
            }
          }
        } catch (e) { /* ignore mapping errors */ }

        try { if (created_at) created_at = normalizeCreatedAt(created_at) } catch (e) { /* ignore */ }
        if (existing && existing.id) {
          db.prepare('UPDATE sales SET product_id = ?, order_id = ?, cantidad = ?, total = ?, ticket_id = ?, is_delivery = ?, delivery_range = ?, courtesy_percent = ?, order_name = ?, payment_method = ?, ticket = ?, staff_id = ?, table_id = ?, created_at = ?, synced = 1, last_synced_at = datetime(\'now\') WHERE id = ?').run([product_id, order_id, cantidad, total, ticket_id, is_delivery ? 1 : 0, delivery_range, courtesy_percent, order_name, payment_method, ticket, staff_id, table_id, created_at || '', id])
          return db.prepare('SELECT * FROM sales WHERE id = ?').get([id])
        } else {
          if (typeof id === 'number' && id > 0) {
            db.prepare('INSERT OR REPLACE INTO sales (id, product_id, order_id, cantidad, total, ticket_id, is_delivery, delivery_range, courtesy_percent, order_name, payment_method, ticket, staff_id, table_id, created_at, synced, last_synced_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,datetime(\'now\'))').run([id, product_id, order_id, cantidad, total, ticket_id, is_delivery ? 1 : 0, delivery_range, courtesy_percent, order_name, payment_method, ticket, staff_id, table_id, created_at || ''])
            return db.prepare('SELECT * FROM sales WHERE id = ?').get([id])
          } else {
            db.prepare('INSERT INTO sales (product_id, order_id, cantidad, total, ticket_id, is_delivery, delivery_range, courtesy_percent, order_name, payment_method, ticket, staff_id, table_id, created_at, synced, last_synced_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,datetime(\'now\'))').run([product_id, order_id, cantidad, total, ticket_id, is_delivery ? 1 : 0, delivery_range, courtesy_percent, order_name, payment_method, ticket, staff_id, table_id, created_at || ''])
            return db.prepare('SELECT * FROM sales ORDER BY id DESC LIMIT 1').get()
          }
        }
      } catch (e) { console.error('[main][db] upsertSaleFromRemote error', e && (e as Error).message); return null }
    }
    ,
    // Tables (seating) API
    getTables: () => db.prepare('SELECT * FROM tables ORDER BY id').all(),
    getTable: (id: number) => db.prepare('SELECT * FROM tables WHERE id = ?').get([id]),
    createTable: (clave: string, nombre: string, seats = 1) => {
      db.prepare('INSERT INTO tables (clave, nombre, seats) VALUES (?,?,?)').run([clave, nombre || '', seats])
      return db.prepare('SELECT * FROM tables ORDER BY id DESC LIMIT 1').get()
    },
    updateTable: (id: number, patch: any) => {
      const cols = [] as string[]
      const vals: any[] = []
      if (patch.nombre !== undefined) { cols.push('nombre = ?'); vals.push(patch.nombre) }
      if (patch.seats !== undefined) { cols.push('seats = ?'); vals.push(patch.seats) }
      if (patch.status !== undefined) { cols.push('status = ?'); vals.push(patch.status) }
      if (cols.length === 0) return db.prepare('SELECT * FROM tables WHERE id = ?').get([id])
      vals.push(id)
      db.prepare(`UPDATE tables SET ${cols.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(vals)
      return db.prepare('SELECT * FROM tables WHERE id = ?').get([id])
    },
    assignTable: (tableId: number, saleId: number) => {
      try {
        db.prepare('UPDATE tables SET current_sale_id = ?, status = ? , updated_at = datetime(\'now\') WHERE id = ?').run([saleId, 'occupied', tableId])
        db.prepare('UPDATE sales SET table_id = ? WHERE id = ?').run([tableId, saleId])
        return db.prepare('SELECT * FROM tables WHERE id = ?').get([tableId])
      } catch (e) { return { error: (e && (e as Error).message) || 'failed' } }
    },
    releaseTable: (tableId: number) => {
      try { db.prepare('UPDATE tables SET current_sale_id = NULL, status = ?, updated_at = datetime(\'now\') WHERE id = ?').run(['free', tableId]); return db.prepare('SELECT * FROM tables WHERE id = ?').get([tableId]) } catch (e) { return { error: (e && (e as Error).message) || 'failed' } }
  }
}

