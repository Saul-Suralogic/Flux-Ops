const Database = require('better-sqlite3')
const path = require('path')
const fs = require('fs')

const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')

console.log('Initializing DB at:', dbPath)
if (!fs.existsSync(path.dirname(dbPath))) fs.mkdirSync(path.dirname(dbPath), { recursive: true })

const db = new Database(dbPath)

// create schema
db.exec(`
CREATE TABLE IF NOT EXISTS ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  unidad TEXT,
  stock_actual REAL DEFAULT 0,
  stock_minimo REAL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  sync_status TEXT DEFAULT 'pending',
  synced INTEGER DEFAULT 0,
  last_synced_at TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  precio REAL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  sync_status TEXT DEFAULT 'pending',
  synced INTEGER DEFAULT 0,
  last_synced_at TEXT
);

CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  password TEXT DEFAULT '',
  role TEXT DEFAULT 'operator',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  sync_status TEXT DEFAULT 'pending',
  synced INTEGER DEFAULT 0,
  last_synced_at TEXT
);

CREATE TABLE IF NOT EXISTS recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  ingredient_id INTEGER NOT NULL,
  cantidad_usada REAL NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  sync_status TEXT DEFAULT 'pending',
  synced INTEGER DEFAULT 0,
  last_synced_at TEXT
);

CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  cantidad INTEGER DEFAULT 1,
  total REAL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  is_delivery INTEGER DEFAULT 0,
  staff_id INTEGER,
  sync_status TEXT DEFAULT 'pending',
  synced INTEGER DEFAULT 0,
  last_synced_at TEXT
);
`)

// add image_url if missing
const prodCols = db.prepare("PRAGMA table_info(products)").all()
if (!prodCols.find(c => c.name === 'image_url')) {
  db.exec("ALTER TABLE products ADD COLUMN image_url TEXT DEFAULT ''")
}

// seed products if empty
const prodCount = db.prepare('SELECT count(*) as c FROM products').get().c
if (prodCount === 0) {
  const insertProduct = db.prepare('INSERT INTO products (nombre, precio) VALUES (?,?)')
  const sampleProducts = [
    ['Latte', 2.5],
    ['Americano', 1.8],
    ['Capuchino', 2.8],
    ['Flat White', 2.6],
    ['Mocha', 3.2],
    ['Espresso', 1.2],
    ['Cortado', 1.7],
    ['Macchiato', 1.9],
    ['Iced Latte', 2.8],
    ['Chai Tea', 2.0],
    ['Matcha Latte', 3.0],
    ['Scone', 2.2],
    ['Bagel', 1.6],
    ['Croissant', 2.4],
    ['Ham Sandwich', 4.5],
    ['Vegan Wrap', 4.0]
  ]
  const ins = db.transaction((items) => {
    for (const p of items) insertProduct.run(p[0], p[1])
  })
  ins(sampleProducts)
  console.log('Seeded products:', sampleProducts.length)
} else {
  console.log('Products already present:', prodCount)
}

// seed ingredients if empty
const ingCount = db.prepare('SELECT count(*) as c FROM ingredients').get().c
if (ingCount === 0) {
  const insertIng = db.prepare('INSERT INTO ingredients (nombre, unidad, stock_actual, stock_minimo) VALUES (?,?,?,?)')
  const sampleIngs = [
    ['Leche', 'ml', 8000, 500],
    ['Cafe', 'g', 3000, 200],
    ['Azucar', 'g', 1500, 100],
    ['Chocolate', 'g', 1000, 50],
    ['Agua', 'ml', 10000, 1000],
    ['Hielo', 'g', 5000, 200],
    ['Leche condensada', 'ml', 2000, 100],
    ['Sirope de vainilla', 'ml', 1500, 100],
    ['Crema', 'ml', 1200, 100],
    ['Canela', 'g', 500, 20],
    ['Matcha', 'g', 500, 50],
    ['Pan', 'g', 2000, 200],
    ['Queso', 'g', 1500, 100],
    ['Jamon', 'g', 1500, 100],
    ['Mermelada', 'g', 800, 50],
    ['Mantequilla', 'g', 600, 50],
    ['Lechuga', 'g', 1000, 100],
    ['Tomate', 'g', 1200, 100]
  ]
  const ins2 = db.transaction((items) => {
    for (const i of items) insertIng.run(i[0], i[1], i[2], i[3])
  })
  ins2(sampleIngs)
  console.log('Seeded ingredients:', sampleIngs.length)
} else {
  console.log('Ingredients already present:', ingCount)
}

// simple recipes using name lookups
const recCount = db.prepare('SELECT count(*) as c FROM recipes').get().c
if (recCount === 0) {
  const insertRec = db.prepare('INSERT INTO recipes (product_id, ingredient_id, cantidad_usada) VALUES (?,?,?)')
  const getProdStmt = db.prepare('SELECT id FROM products WHERE nombre = ?')
  const getIngStmt = db.prepare('SELECT id FROM ingredients WHERE nombre = ?')
  const add = (pName, iName, amount) => {
    const p = getProdStmt.get(pName)
    const i = getIngStmt.get(iName)
    if (p && i) insertRec.run(p.id, i.id, amount)
  }
  add('Latte', 'Leche', 200)
  add('Latte', 'Cafe', 18)
  add('Latte', 'Azucar', 5)
  add('Americano', 'Cafe', 14)
  add('Americano', 'Agua', 120)
  add('Capuchino', 'Leche', 150)
  add('Capuchino', 'Cafe', 16)
  add('Capuchino', 'Crema', 30)
  add('Iced Latte', 'Hielo', 100)
  add('Matcha Latte', 'Matcha', 6)
  add('Ham Sandwich', 'Pan', 120)
  add('Ham Sandwich', 'Jamon', 40)
  add('Ham Sandwich', 'Queso', 30)
  add('Vegan Wrap', 'Lechuga', 30)
  console.log('Seeded basic recipes')
} else {
  console.log('Recipes already present:', recCount)
}

db.close()
console.log('Initialization complete')
