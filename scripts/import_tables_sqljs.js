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

  const csvPath = path.join(appData || '.', 'cafeteria-pos', 'tables.csv')
  const altCsv = path.join(process.cwd(), 'tables.csv')
  const csvFile = fs.existsSync(csvPath) ? csvPath : (fs.existsSync(altCsv) ? altCsv : null)
  if (!csvFile) {
    console.error('No se encontró tables.csv en %APPDATA% ni en el repo. Coloca el CSV y vuelve a intentar.')
    process.exit(1)
  }

  try {
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm')
    const wasmBinary = fs.readFileSync(wasmPath)
    const SQL = await initSqlJs({ wasmBinary })
    const u8 = new Uint8Array(fs.readFileSync(dbFile))
    const db = new SQL.Database(u8)

    const text = fs.readFileSync(csvFile, 'utf8')
    const lines = text.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(l => l.length)
    if (lines.length < 2) {
      console.error('CSV vacío o sin filas')
      process.exit(1)
    }
    const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
    const rows = lines.slice(1).map(line => line.split(/,(?=(?:[^\"]*\"[^\"]*\")*[^\"]*$)/).map(p => p.replace(/^"|"$/g, '').trim()))

    db.run('BEGIN')
    let processed = 0, created = 0, updated = 0
    for (const parts of rows) {
      const obj = {}
      for (let i = 0; i < header.length; i++) obj[header[i]] = parts[i] || ''
      const id = obj.id ? Number(obj.id) : null
      const clave = (obj.clave || obj.key || obj.code || '').trim()
      const nombre = (obj.nombre || obj.name || '').trim()
      const seats = obj.seats !== undefined && obj.seats !== '' ? Number(obj.seats) : 1
      const status = obj.status || 'free'

      if (id) {
        const sel = db.exec('SELECT id FROM tables WHERE id = ?')
        // sql.js exec doesn't support params; use prepare
        const st = db.prepare('SELECT id FROM tables WHERE id = ?')
        let exists = false
        try { exists = st.getAsObject([id]).id !== undefined } catch (e) { exists = false }
        st.free()
        if (exists) {
          db.run('UPDATE tables SET clave = ?, nombre = ?, seats = ?, status = ?, updated_at = datetime(\'now\') WHERE id = ?', [clave, nombre, seats, status, id])
          updated++
        } else {
          db.run('INSERT INTO tables (clave, nombre, seats, status) VALUES (?,?,?,?)', [clave, nombre, seats, status])
          created++
        }
      } else {
        // try find by clave
        let foundId = null
        if (clave) {
          const st2 = db.prepare('SELECT id FROM tables WHERE clave = ?')
          try { const o = st2.getAsObject([clave]); if (o && o.id) foundId = o.id } catch (e) { foundId = null }
          st2.free()
        }
        if (foundId) {
          db.run('UPDATE tables SET nombre = ?, seats = ?, status = ?, updated_at = datetime(\'now\') WHERE id = ?', [nombre, seats, status, foundId])
          updated++
        } else {
          db.run('INSERT INTO tables (clave, nombre, seats, status) VALUES (?,?,?,?)', [clave, nombre, seats, status])
          created++
        }
      }
      processed++
    }
    db.run('COMMIT')

    const data = db.export()
    fs.writeFileSync(dbFile, Buffer.from(data))
    db.close()
    console.log('Import completed:', { processed, created, updated, dbFile })
    process.exit(0)
  } catch (e) {
    console.error('Error import sql.js', e && e.message ? e.message : e)
    process.exit(1)
  }
})()
