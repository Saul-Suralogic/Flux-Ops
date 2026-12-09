const fs = require('fs')
const path = require('path')
;(async () => {
  const initSqlJs = require('sql.js')
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
  const wasmBinary = fs.readFileSync(wasmPath)
  const SQL = await initSqlJs({ wasmBinary })
  const dbPath = process.env.DB_PATH || path.join(process.cwd(), 'cafeteria.db')
  // prefer APPDATA one
  try {
    const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
    const appDb = appData ? path.join(appData, 'cafeteria-pos', 'cafeteria.db') : null
    if (appDb && fs.existsSync(appDb)) {
      console.log('Using app DB:', appDb)
      dbPath = appDb
    }
  } catch (e) {}
  if (!fs.existsSync(dbPath)) { console.error('DB not found at', dbPath); process.exit(2) }
  const u8 = new Uint8Array(fs.readFileSync(dbPath))
  const db = new SQL.Database(u8)

  // params
  const productId = Number(process.argv[2] || 1)
  const cantidad = Number(process.argv[3] || 1)
  const total = Number(process.argv[4] || 9.99)
  const staffId = process.argv[5] ? Number(process.argv[5]) : null
  const created = new Date().toISOString()

  // discover sales columns and insert only those available
  const pi = db.exec("PRAGMA table_info(sales)")
  const cols = (pi && pi[0] && pi[0].values) ? pi[0].values.map(r => r[1]) : []
  const insertCols = []
  const values = []
  const add = (c, v) => { insertCols.push(c); values.push(v) }
  if (cols.includes('product_id')) add('product_id', productId)
  if (cols.includes('order_id')) add('order_id', null)
  if (cols.includes('cantidad')) add('cantidad', cantidad)
  if (cols.includes('total')) add('total', total)
  if (cols.includes('ticket_id')) add('ticket_id', null)
  if (cols.includes('is_delivery')) add('is_delivery', 0)
  if (cols.includes('staff_id')) add('staff_id', staffId)
  if (cols.includes('table_id')) add('table_id', null)
  if (cols.includes('ticket')) add('ticket', '')
  if (cols.includes('created_at')) add('created_at', created)

  const placeholders = insertCols.map(_=>'?').join(',')
  const insSql = `INSERT INTO sales (${insertCols.join(',')}) VALUES (${placeholders})`
  const ins = db.prepare(insSql)
  ins.run(values)

  const last = db.exec('SELECT * FROM sales ORDER BY id DESC LIMIT 1')
  const lastRow = last && last[0] && last[0].values && last[0].values[0] ? (() => {
    const cols = last[0].columns
    const vals = last[0].values[0]
    const o = {}
    for (let i=0;i<cols.length;i++) o[cols[i]] = vals[i]
    return o
  })() : null

  console.log('Inserted sale:', lastRow)

  // replicate syncSaleToCsv
  const pth = path
  const csvPath = (process.env.RUNTIME_USERDATA && process.env.RUNTIME_USERDATA.length) ? pth.join(process.env.RUNTIME_USERDATA, 'sales.csv') : pth.join(process.cwd(), 'sales.csv')
  const prodRowRes = db.exec('SELECT nombre FROM products WHERE id = '+productId)
  const prodNombre = prodRowRes && prodRowRes[0] && prodRowRes[0].values && prodRowRes[0].values[0] ? prodRowRes[0].values[0][0] : ''
  const normalize = (v) => { if (v === null || v === undefined) return ''; try { return String(v).normalize('NFD').replace(/\p{Diacritic}/gu, '').trim() } catch (e) { return String(v).trim() } }
  const productNombre = normalize(prodNombre || lastRow.product || '')
  const staffRowRes = lastRow.staff_id ? db.exec('SELECT nombre FROM staff WHERE id = '+lastRow.staff_id) : null
  const staffNombre = staffRowRes && staffRowRes[0] && staffRowRes[0].values && staffRowRes[0].values[0] ? normalize(staffRowRes[0].values[0][0]) : ''
  const escape = (v) => { if (v === null || v === undefined) return ''; if (typeof v === 'number') return String(v); return '"' + String(v).replace(/"/g, '""') + '"' }
  const header = ['id','order_id','ticket_id','product_id','product_nombre','staff_id','staff_nombre','cantidad','total','is_delivery','delivery_range','courtesy_percent','order_name','payment_method','ticket','created_at'].join(',')
  let createdField = lastRow.created_at || lastRow.createdAt || ''
  try { const dt = new Date(createdField || new Date()); createdField = ('0'+dt.getDate()).slice(-2) + '/' + ('0'+(dt.getMonth()+1)).slice(-2) + '/' + dt.getFullYear() } catch (e) {}
  const rowArr = [lastRow.id || '', lastRow.order_id || '', lastRow.ticket_id || '', lastRow.product_id || '', productNombre, lastRow.staff_id || '', staffNombre, Number(lastRow.cantidad || 0), Number(lastRow.total || 0), (lastRow.is_delivery ? 1 : 0), lastRow.delivery_range || '', Number(lastRow.courtesy_percent || 0), lastRow.order_name || '', lastRow.payment_method || 'efectivo', lastRow.ticket || '', createdField]
  const line = rowArr.map(escape).join(',')

  // write to csvPath (fallback to repo path if write fails)
  try {
    if (!fs.existsSync(csvPath)) fs.writeFileSync(csvPath, header + '\r\n' + line + '\r\n')
    else {
      const txt = fs.readFileSync(csvPath, 'utf8')
      const lines = txt.split(/\r?\n/)
      const head = lines[0] || header
      const body = lines.slice(1).filter((l) => l.trim() !== '')
      const idStr = String(lastRow.id || '')
      let replaced = false
      const newBody = body.map((l) => { const cols = l.split(','); if (cols[0] === idStr) { replaced = true; return line } return l })
      if (!replaced) newBody.push(line)
      fs.writeFileSync(csvPath, head + '\r\n' + newBody.join('\r\n') + '\r\n')
    }
    // also copy to repo
    const repoPath = pth.join(process.cwd(), 'sales.csv')
    if (repoPath !== csvPath) {
      try { fs.writeFileSync(repoPath, fs.readFileSync(csvPath)) } catch (e) { }
    }
  } catch (e) { console.error('sync write failed', e && e.message) }

  // save changes back to DB file (sql.js uses in-memory DB, so overwrite file)
  try {
    const data = db.export()
    fs.writeFileSync(dbPath, data)
    console.log('DB file saved to', dbPath)
  } catch (e) { console.error('Failed saving DB file', e && e.message) }

  db.close()
})().catch(e=>{console.error(e); process.exit(1)})
