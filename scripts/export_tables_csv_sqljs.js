(async () => {
  const fs = require('fs')
  const path = require('path')
  const initSqlJs = require('sql.js')

  const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
  const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')
  const repoDb = path.join(__dirname, '..', 'cafeteria.db')
  const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)

  if (!dbFile) {
    console.error('No se encontró cafeteria.db en %APPDATA% ni en el repo. Revisar la ruta.')
    process.exit(1)
  }

  try {
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
    const wasmBinary = fs.readFileSync(wasmPath)
    const SQL = await initSqlJs({ wasmBinary })
    const u8 = new Uint8Array(fs.readFileSync(dbFile))
    const db = new SQL.Database(u8)
    const res = db.exec("SELECT id, clave, nombre, seats, status, current_sale_id FROM tables ORDER BY id")
    const rows = []
    if (res && res.length) {
      const cols = res[0].columns
      for (const r of res[0].values) {
        const obj = {}
        for (let i=0;i<cols.length;i++) obj[cols[i]] = r[i]
        rows.push(obj)
      }
    }

    const escape = (v) => {
      if (v === null || v === undefined) return ''
      if (typeof v === 'number') return String(v)
      return '"' + String(v).replace(/"/g, '""') + '"'
    }
    const header = ['id','clave','nombre','seats','status','current_sale_id'].join(',')
    const lines = rows.map(r => [r.id, r.clave, r.nombre, r.seats, r.status, r.current_sale_id].map(escape).join(','))
    const csv = [header, ...lines].join('\r\n')
    const outPath = path.join(process.cwd(), 'tables.csv')
    fs.writeFileSync(outPath, csv)
    console.log('Escrito', outPath, 'con', rows.length, 'filas')
    db.close()
  } catch (e) {
    console.error('error export sql.js', e && e.message ? e.message : e)
    process.exit(1)
  }
})()
