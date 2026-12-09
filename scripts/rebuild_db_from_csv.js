const fs = require('fs')
const path = require('path')
const child = require('child_process')

const repo = process.cwd()
const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')

function run(cmd, args = []) {
  return new Promise((resolve) => {
    console.log('> ', cmd, args.join(' '))
    const p = child.spawn(cmd, args, { stdio: 'inherit', windowsHide: true })
    p.on('close', (code) => resolve(code))
    p.on('error', (err) => { console.error('spawn error', err); resolve(1) })
  })
}

async function main() {
  try {
    // backup existing DB if present
    if (fs.existsSync(dbPath)) {
      const bak = dbPath + '.corrupt.' + Date.now()
      fs.copyFileSync(dbPath, bak)
      console.log('Backed up existing DB to', bak)
      try { fs.unlinkSync(dbPath); console.log('Removed old DB at', dbPath) } catch (e) { /* ignore */ }
    }

    // ensure scripts exist
    const scripts = [
      'init_db.js',
      'import_products_csv.js',
      'import_staff_csv.js',
      'import_inventory_csv.js',
      'import_recipes_csv.js',
      'import_sales_csv.js'
    ]
    for (const s of scripts) {
      const p = path.join(repo, 'scripts', s)
      if (!fs.existsSync(p)) {
        console.error('Required script not found:', p)
        process.exit(1)
      }
    }

    // run init_db to recreate schema
    let code = await run('node', [path.join('scripts','init_db.js')])
    if (code !== 0) { console.error('init_db failed'); process.exit(1) }

    // import products (from repo/products.csv if exists)
    const productsCsv = fs.existsSync(path.join(repo,'products.csv')) ? path.join(repo,'products.csv') : undefined
    code = await run('node', [path.join('scripts','import_products_csv.js'), productsCsv || ''])
    if (code !== 0) console.warn('import_products_csv exit code', code)

    // import staff
    const staffCsv = fs.existsSync(path.join(repo,'staff.csv')) ? path.join(repo,'staff.csv') : undefined
    code = await run('node', [path.join('scripts','import_staff_csv.js'), staffCsv || ''])
    if (code !== 0) console.warn('import_staff_csv exit code', code)

    // import inventory
    const invCsv = fs.existsSync(path.join(repo,'inventory.csv')) ? path.join(repo,'inventory.csv') : undefined
    code = await run('node', [path.join('scripts','import_inventory_csv.js'), invCsv || ''])
    if (code !== 0) console.warn('import_inventory_csv exit code', code)

    // import recipes
    const recCsv = fs.existsSync(path.join(repo,'recipes.csv')) ? path.join(repo,'recipes.csv') : undefined
    code = await run('node', [path.join('scripts','import_recipes_csv.js'), recCsv || ''])
    if (code !== 0) console.warn('import_recipes_csv exit code', code)

    // import sales last
    const salesCsv = fs.existsSync(path.join(repo,'sales.csv')) ? path.join(repo,'sales.csv') : undefined
    code = await run('node', [path.join('scripts','import_sales_csv.js'), salesCsv || ''])
    if (code !== 0) console.warn('import_sales_csv exit code', code)

    console.log('Rebuild complete. New DB at', dbPath)
  } catch (e) {
    console.error('Rebuild failed:', e && e.message)
    process.exit(1)
  }
}

main()
