const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')

function normalize(s){
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

const repoImagesDir = process.argv[2] || path.join(process.cwd(), 'public', 'productos')
const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')
const repoDb = path.join(process.cwd(), 'cafeteria.db')
const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)

if (!dbFile) {
  console.error('No se encontró cafeteria.db en %APPDATA% ni en el repo. Revisar la ruta.')
  process.exit(1)
}

if (!fs.existsSync(repoImagesDir)) {
  console.error('No se encontró la carpeta de imágenes:', repoImagesDir)
  console.error('Pasa la ruta como primer argumento o coloca las imágenes en public/productos')
  process.exit(1)
}

const db = new Database(dbFile)
const products = db.prepare('SELECT id, nombre FROM products').all()
const nameMap = {}
for (const p of products) nameMap[normalize(p.nombre)] = p.id

function walkDir(dir){
  const files = []
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const e of entries){
    const full = path.join(dir, e.name)
    if (e.isDirectory()) files.push(...walkDir(full))
    else files.push(full)
  }
  return files
}

const allFiles = walkDir(repoImagesDir).filter(f => /\.(png|jpe?g|svg|webp)$/i.test(f))

const userData = appData ? path.join(appData, 'cafeteria-pos') : process.cwd()
const imagesRoot = path.join(userData, 'product_images')
fs.mkdirSync(imagesRoot, { recursive: true })

let matched = 0
const unmatched = []

for (const file of allFiles){
  const rel = path.relative(repoImagesDir, file)
  const parts = rel.split(path.sep)
  // prefer folder name as product name
  let candidate = parts.length > 1 ? parts[0] : null
  let productId = null
  if (candidate) {
    const maybe = normalize(candidate)
    if (nameMap[maybe]) productId = nameMap[maybe]
  }
  // fallback: filename without ext
  if (!productId) {
    const base = path.basename(file, path.extname(file))
    const maybe = normalize(base)
    if (nameMap[maybe]) productId = nameMap[maybe]
  }

  if (productId) {
    const destDir = path.join(imagesRoot, String(productId))
    fs.mkdirSync(destDir, { recursive: true })
    const destName = path.basename(file)
    const dest = path.join(destDir, destName)
    try {
      fs.copyFileSync(file, dest)
      matched++
      // optional: update products.image_url to empty or to filename (not required)
      try {
        db.prepare('UPDATE products SET image_url = ? WHERE id = ?').run(dest, productId)
      } catch (e) {}
    } catch (e) {
      console.error('Error copiando', file, e && e.message)
      unmatched.push({ file, reason: 'copy-failed' })
    }
  } else {
    unmatched.push({ file, reason: 'no-match' })
  }
}

console.log(`Import terminado. Archivos procesados: ${allFiles.length}. Matched: ${matched}. Unmatched: ${unmatched.length}`)
if (unmatched.length) {
  console.log('No emparejados:')
  for (const u of unmatched.slice(0,50)) console.log(' -', u.file)
}

db.close()
console.log('Nota: las imágenes fueron copiadas a', imagesRoot)
console.log('Ejecuta la app y ve a Punto de Venta; las imágenes se cargarán desde el directorio de userData.')
