// Additive retail schema. No legacy rows are copied or changed here.
export function migrateRetailSchema(sqlDb: any): boolean {
  sqlDb.run('CREATE TABLE IF NOT EXISTS flux_schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)')
  if (sqlDb.exec('SELECT version FROM flux_schema_migrations WHERE version = 1').length) return false
  sqlDb.run('BEGIN IMMEDIATE')
  try {
    sqlDb.run(`
      CREATE TABLE IF NOT EXISTS product_variants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uuid TEXT NOT NULL UNIQUE CHECK(length(uuid)=36),
        product_id INTEGER NOT NULL REFERENCES products(id),
        sku TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(trim(sku))>0),
        talla TEXT, color TEXT, barcode TEXT,
        activo INTEGER NOT NULL DEFAULT 1 CHECK(activo IN (0,1)),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_variants_barcode ON product_variants(barcode) WHERE barcode IS NOT NULL AND barcode <> '';
      CREATE TABLE IF NOT EXISTS inventory_stock (
        variant_id INTEGER PRIMARY KEY REFERENCES product_variants(id),
        stock_actual INTEGER NOT NULL DEFAULT 0 CHECK(typeof(stock_actual)='integer' AND stock_actual>=0),
        stock_minimo INTEGER NOT NULL DEFAULT 0 CHECK(typeof(stock_minimo)='integer' AND stock_minimo>=0),
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS inventory_movements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uuid TEXT NOT NULL UNIQUE CHECK(length(uuid)=36),
        variant_id INTEGER NOT NULL REFERENCES product_variants(id),
        sale_id INTEGER REFERENCES sales(id),
        tipo TEXT NOT NULL CHECK(tipo IN ('inicial','entrada','salida','ajuste','venta','devolucion')),
        cantidad INTEGER NOT NULL CHECK(typeof(cantidad)='integer' AND cantidad<>0),
        stock_anterior INTEGER NOT NULL CHECK(typeof(stock_anterior)='integer' AND stock_anterior>=0),
        stock_posterior INTEGER NOT NULL CHECK(typeof(stock_posterior)='integer' AND stock_posterior>=0),
        staff_id INTEGER,
        referencia TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CHECK(stock_posterior=stock_anterior+cantidad),
        CHECK(tipo<>'venta' OR (cantidad<0 AND sale_id IS NOT NULL)),
        CHECK(tipo NOT IN ('inicial','entrada','devolucion') OR cantidad>0),
        CHECK(tipo<>'salida' OR cantidad<0)
      );
      CREATE INDEX IF NOT EXISTS idx_movements_variant_date ON inventory_movements(variant_id,created_at);
      CREATE INDEX IF NOT EXISTS idx_movements_sale ON inventory_movements(sale_id);
    `)
    for (const table of ['products','sales']) {
      const cols = sqlDb.exec('PRAGMA table_info('+table+')')[0].values
      if (!cols.some((c: any[]) => c[1] === 'uuid')) sqlDb.run('ALTER TABLE '+table+' ADD COLUMN uuid TEXT CHECK(uuid IS NULL OR length(uuid)=36)')
      sqlDb.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_'+table+'_uuid ON '+table+'(uuid)')
    }
    const salesCols = sqlDb.exec('PRAGMA table_info(sales)')[0].values
    if (!salesCols.some((c: any[]) => c[1] === 'variant_id')) sqlDb.run('ALTER TABLE sales ADD COLUMN variant_id INTEGER REFERENCES product_variants(id)')
    sqlDb.run('CREATE INDEX IF NOT EXISTS idx_sales_variant ON sales(variant_id)')
    sqlDb.run(`CREATE TRIGGER IF NOT EXISTS retail_sale_variant_insert BEFORE INSERT ON sales
      WHEN NEW.variant_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM product_variants WHERE id=NEW.variant_id AND product_id=NEW.product_id)
      BEGIN SELECT RAISE(ABORT,'Invalid sale variant'); END;
      CREATE TRIGGER IF NOT EXISTS retail_sale_variant_update BEFORE UPDATE OF variant_id,product_id ON sales
      WHEN NEW.variant_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM product_variants WHERE id=NEW.variant_id AND product_id=NEW.product_id)
      BEGIN SELECT RAISE(ABORT,'Invalid sale variant'); END;`)
    sqlDb.run('INSERT INTO flux_schema_migrations(version) VALUES (1)')
    sqlDb.run('COMMIT')
    return true
  } catch (error) {
    sqlDb.run('ROLLBACK')
    throw error
  }
}
