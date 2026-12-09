import crypto from 'crypto'
const str = (v: unknown) => typeof v === 'string' ? v.trim() : ''
const integer = (v: unknown) => { if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new Error('Cantidad inválida'); return v }
export function saveRetailProduct(db: any, input: any) {
  const nombre = str(input.nombre), category = str(input.category)
  const precio = input.precio
  if (!nombre || !category || typeof precio !== 'number' || !Number.isFinite(precio) || precio < 0 || precio > 100000000 || Math.abs(precio * 100 - Math.round(precio * 100)) > 0.00001) throw new Error('Nombre, categoría o precio inválido')
  return db.transaction(() => {
    if (input.id != null) {
      const id = integer(input.id)
      if (!db.prepare('SELECT id FROM products WHERE id=?').get([id])) throw new Error('Producto inexistente')
      db.prepare("UPDATE products SET nombre=?,precio=?,category=?,subcategory=?,descripcion=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run([nombre,precio,category,str(input.subcategory),str(input.descripcion),id])
      return {id}
    }
    const result = db.prepare('INSERT INTO products(uuid,nombre,precio,category,subcategory,descripcion) VALUES(?,?,?,?,?,?)').run([crypto.randomUUID(),nombre,precio,category,str(input.subcategory),str(input.descripcion)])
    return {id:result.lastInsertRowid}
  })()
}
export function saveRetailVariant(db: any, input: any) {
  const productId = integer(input.product_id), min = integer(input.stock_minimo)
  const talla = str(input.talla) || 'Unitalla', color = str(input.color)
  return db.transaction(() => {
    if (!db.prepare('SELECT id FROM products WHERE id=?').get([productId])) throw new Error('Producto inexistente')
    const id = input.id == null ? null : integer(input.id)
    const existing = db.prepare("SELECT id FROM product_variants WHERE product_id=? AND lower(trim(coalesce(talla,'Unitalla')))=lower(?) AND lower(trim(coalesce(color,'')))=lower(?) AND (? IS NULL OR id<>?)").get([productId,talla,color,id,id])
    if (existing) throw new Error('Ya existe esta talla y color')
    if (id !== null) {
      if (!db.prepare('SELECT id FROM product_variants WHERE id=? AND product_id=?').get([id,productId])) throw new Error('Variante inexistente')
      db.prepare('UPDATE product_variants SET talla=?,color=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run([talla,color,id])
      if (!db.prepare('UPDATE inventory_stock SET stock_minimo=?,updated_at=CURRENT_TIMESTAMP WHERE variant_id=?').run([min,id]).changes) throw new Error('Existencias no configuradas')
      return {id}
    }
    const uuid = crypto.randomUUID()
    const sku = 'PRD-'+productId+'-'+uuid.toUpperCase()
    const result = db.prepare('INSERT INTO product_variants(uuid,product_id,sku,talla,color) VALUES(?,?,?,?,?)').run([uuid,productId,sku,talla,color])
    db.prepare('INSERT INTO inventory_stock(variant_id,stock_actual,stock_minimo) VALUES(?,0,?)').run([result.lastInsertRowid,min])
    return {id:result.lastInsertRowid,sku}
  })()
}
