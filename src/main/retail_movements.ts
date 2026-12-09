import crypto from 'crypto'
export function moveRetailStock(db: any, input: any, actor: {id:number;username:string}) {
  const id=input.variant_id, amount=input.cantidad, tipo=input.tipo
  const reason=typeof input.motivo==='string'?input.motivo.trim():''
  if (!actor || !Number.isSafeInteger(actor.id) || !actor.username) throw new Error('Sesión requerida')
  if (!Number.isSafeInteger(id)||id<=0||!Number.isSafeInteger(amount)||amount<0||!['entrada','salida','ajuste'].includes(tipo)||(!amount&&tipo!=='ajuste')||!reason||reason.length>500) throw new Error('Movimiento inválido: revisa cantidad y motivo')
  return db.transaction(()=>{
    const row=db.prepare('SELECT s.stock_actual FROM inventory_stock s JOIN product_variants v ON v.id=s.variant_id WHERE v.activo=1 AND v.id=?').get([id])
    if (!row) throw new Error('Variante no disponible')
    const before=row.stock_actual, after=tipo==='ajuste'?amount:before+(tipo==='entrada'?amount:-amount)
    if (!Number.isSafeInteger(after)||after<0) throw new Error('Existencias insuficientes o cantidad inválida')
    if (after===before) throw new Error('El ajuste no cambia las existencias')
    if (input.stock_esperado!==before) throw new Error('El stock cambió; actualiza antes de continuar')
    const uuid=crypto.randomUUID()
    db.prepare('UPDATE inventory_stock SET stock_actual=?,updated_at=CURRENT_TIMESTAMP WHERE variant_id=?').run([after,id])
    db.prepare('INSERT INTO inventory_movements(uuid,variant_id,tipo,cantidad,stock_anterior,stock_posterior,referencia) VALUES(?,?,?,?,?,?,?)').run([uuid,id,tipo,after-before,before,after,JSON.stringify({motivo:reason,user_id:actor.id,username:actor.username})])
    return {uuid,stock_anterior:before,stock_posterior:after}
  })()
}
export function retailMovementHistory(db:any,id:number) {
  if (!Number.isSafeInteger(id)||id<=0) throw new Error('Variante inválida')
  return db.prepare('SELECT id,tipo,cantidad,stock_anterior,stock_posterior,referencia,created_at FROM inventory_movements WHERE variant_id=? ORDER BY id DESC LIMIT 100').all([id]).map((r:any)=>{
    let motivo=r.referencia, responsable='—'
    try {const ref=JSON.parse(r.referencia);motivo=ref.motivo||r.referencia;responsable=ref.username||'—'}catch(_){}
    return {...r,motivo,responsable}
  })
}
