import fs from 'fs'
import path from 'path'
import crypto from 'crypto'

export function createSqliteStore(SQL: any, initial: any, file: string, replaceFile = fs.renameSync) {
  let sqlDb = initial
  let active = false
  let broken = false
  const ensure = () => { if (broken) throw new Error('SQLite unavailable; restart required') }
  const snapshot = () => {
    const bytes = sqlDb.export()
    sqlDb.run('PRAGMA foreign_keys = ON')
    return bytes
  }
  const persist = () => {
    ensure()
    const bytes = snapshot()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = file + '.' + crypto.randomUUID() + '.tmp'
    try {
      const fd = fs.openSync(tmp, 'wx')
      try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
      replaceFile(tmp, file)
    } finally {
      try { fs.unlinkSync(tmp) } catch (_) { /* already renamed or unavailable */ }
    }
  }
  const restore = (bytes: Uint8Array) => {
    try {
      sqlDb.close()
      sqlDb = new SQL.Database(bytes)
      sqlDb.run('PRAGMA foreign_keys = ON')
    } catch (error) { broken = true; throw error }
  }
  const transaction = (fn: Function) => (...args: any[]) => {
    ensure()
    if (active) throw new Error('Nested SQLite transaction not supported')
    const before = snapshot()
    sqlDb.run('BEGIN IMMEDIATE')
    active = true
    let committed = false
    try {
      const result = fn(...args)
      if (result && typeof result.then === 'function') throw new Error('SQLite transaction must be synchronous')
      sqlDb.run('COMMIT')
      committed = true
      persist()
      return result
    } catch (error) {
      if (!committed) {
        try { sqlDb.run('ROLLBACK') } catch (_) { restore(before) }
      } else restore(before)
      throw error
    } finally { active = false }
  }
  const write = (fn: () => any) => active ? fn() : transaction(fn)()
  const read = (sql: string, params: any[], one: boolean) => {
    ensure()
    const stmt = sqlDb.prepare(sql)
    try {
      if (params.length) stmt.bind(params)
      const cols = stmt.getColumnNames()
      const out: any[] = []
      while (stmt.step()) {
        const row = stmt.get()
        const obj: any = {}
        cols.forEach((col: string, i: number) => { obj[col] = row[i] })
        if (one) return obj
        out.push(obj)
      }
      return one ? undefined : out
    } finally { stmt.free() }
  }
  const db = {
    prepare: (sql: string) => ({
      all: (params: any[] = []) => read(sql, params, false),
      get: (params: any[] = []) => read(sql, params, true),
      run: (params: any[] = []) => write(() => {
        const stmt = sqlDb.prepare(sql)
        try {
          if (params.length) stmt.bind(params)
          stmt.step()
          const changes = sqlDb.getRowsModified()
          const lastInsertRowid = sqlDb.exec('SELECT last_insert_rowid()')[0].values[0][0]
          return { changes, lastInsertRowid }
        } finally { stmt.free() }
      })
    }),
    exec: (sql: string) => write(() => sqlDb.run(sql)),
    pragma: (sql: string) => { ensure(); return sqlDb.exec('PRAGMA '+sql) },
    transaction
  }
  return { db, persist, raw: () => sqlDb }
}
