const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const init = require('sql.js')
const { createSqliteStore } = require('../dist/main/sqlite_store.js')

test('SQLite transaction, rollback, persistence and failed replacement', async () => {
  const SQL = await init()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flux-test-'))
  const file = path.join(dir, 'test.db')
  let writes = 0, fail = false
  const store = createSqliteStore(SQL, new SQL.Database(), file, (a,b) => {
    if (fail) throw new Error('simulated disk failure')
    fs.renameSync(a,b); writes++
  })
  const db = store.db
  try {
    db.exec('CREATE TABLE stock(id INTEGER PRIMARY KEY, qty INTEGER CHECK(qty>=0))')
    const before = writes
    db.transaction(() => {
      assert.equal(db.prepare('INSERT INTO stock VALUES (?,?)').run([1,10]).changes,1)
      assert.equal(db.prepare('UPDATE stock SET qty=9 WHERE id=1').run().changes,1)
      assert.equal(db.prepare('UPDATE stock SET qty=9 WHERE id=2').run().changes,0)
    })()
    assert.equal(writes,before+1)
    assert.throws(() => db.transaction(() => {
      db.exec('UPDATE stock SET qty=5')
      db.exec('UPDATE stock SET qty=-1')
    })())
    assert.equal(db.prepare('SELECT qty FROM stock').get().qty,9)
    const saved = fs.readFileSync(file)
    fail = true
    assert.throws(() => db.exec('UPDATE stock SET qty=3'), /simulated disk failure/)
    assert.deepEqual(fs.readFileSync(file),saved)
    assert.equal(db.prepare('SELECT qty FROM stock').get().qty,9)
    fail = false
    db.exec('UPDATE stock SET qty=8')
    const reopened = new SQL.Database(fs.readFileSync(file))
    assert.equal(reopened.exec('SELECT qty FROM stock')[0].values[0][0],8)
    reopened.close()
  } finally { store.raw().close(); fs.rmSync(dir,{recursive:true,force:true}) }
})
