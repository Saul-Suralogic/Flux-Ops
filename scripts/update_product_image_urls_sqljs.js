const fs = require('fs')
const path = require('path')
const initSqlJs = require('sql.js')

function normalize(s){ return String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'') }

(async ()=>{
  try {
    const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
    const repoDb = path.join(process.cwd(), 'cafeteria.db')
    const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')
    const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)
    if (!dbFile) { console.error('No se encontró cafeteria.db en %APPDATA% ni en el repo.'); process.exit(1) }

    // init sql.js and locate wasm
    const SQL = await initSqlJs({ locateFile: file => path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', file) })
    const filebuffer = fs.readFileSync(dbFile)
    const db = new SQL.Database(filebuffer)

    const rows = db.exec("SELECT id, nombre FROM products")
    if (!rows || !rows.length) { console.error('No products table or no rows'); process.exit(1) }
    const values = rows[0].values // array of [id, nombre]

    // build name map normalized -> id
    const nameMap = {}
    for (const r of values) {
      const id = r[0]
      const nombre = r[1]
      nameMap[normalize(nombre)] = id
    }

    const userData = appData ? path.join(appData, 'cafeteria-pos') : process.cwd()
    const imagesRoot = path.join(userData, 'product_images')

    function walk(dir){
      const out = []
      if (!fs.existsSync(dir)) return out
      const entries = fs.readdirSync(dir, { withFileTypes: true })
      for (const e of entries){
        const full = path.join(dir, e.name)
        if (e.isDirectory()) out.push(...walk(full))
        else out.push(full)
      }
      return out
    }

    const allFiles = walk(imagesRoot).filter(f=>/\.(png|jpe?g|svg|webp)$/i.test(f))
    let updated = 0
    const unmatched = []
    for (const file of allFiles){
      const rel = path.relative(imagesRoot, file)
      const parts = rel.split(path.sep)
      let candidate = parts.length > 1 ? parts[0] : null
      let productId = null
      if (candidate) {
        const maybe = normalize(candidate)
        if (nameMap[maybe]) productId = nameMap[maybe]
      }
      if (!productId){
        const base = path.basename(file, path.extname(file))
        const maybe = normalize(base)
        if (nameMap[maybe]) productId = nameMap[maybe]
      }
      if (productId){
        const dest = file
        const stmt = db.prepare("UPDATE products SET image_url = ? WHERE id = ?")
        stmt.bind([dest, productId])
        stmt.step()
        stmt.free()
        updated++
      } else unmatched.push(file)
    }

    // export DB
    const data = db.export()
    const out = Buffer.from(data)
    fs.writeFileSync(dbFile, out)
    db.close()
    console.log('Update terminado. Filas actualizadas:', updated, 'DB:', dbFile)
  } catch (e) {
    console.error('Error:', e && e.message)
    process.exit(1)
  }
})()
