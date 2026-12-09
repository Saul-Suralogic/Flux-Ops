import fs from 'fs'
import path from 'path'
export function resolveRetailDatabase(userData: string): string {
  const file = path.join(userData, 'flux-ops.db')
  if (!fs.existsSync(file) || !fs.statSync(file).isFile() || fs.statSync(file).size === 0) throw new Error('Missing or empty flux-ops.db; create and validate it first')
  return file
}
export function validateRetailConnection(db: any): void {
  const scalar = (q: string) => db.exec(q)[0]?.values[0]?.[0]
  if (scalar('PRAGMA integrity_check') !== 'ok' || db.exec('PRAGMA foreign_key_check').length) throw new Error('Retail database integrity check failed')
  for (const table of ['products','sales','product_variants','inventory_stock','inventory_movements','users','staff']) scalar('SELECT COUNT(*) FROM '+table)
  if (!scalar("SELECT COUNT(*) FROM users WHERE role='admin'")) throw new Error('Retail database has no administrator')
}
