const fs = require('fs')
const path = require('path')
const Database = require('better-sqlite3')
const crypto = require('crypto')

const csvArg = process.argv[2]
const csvFile = csvArg ? path.resolve(process.cwd(), csvArg) : path.join(process.cwd(), 'staff.csv')
if (!fs.existsSync(csvFile)) {
  console.error('CSV no encontrado:', csvFile)
  process.exit(1)
}

const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'AppData', 'Roaming'))
const dbPath = path.join(appData || '.', 'cafeteria-pos', 'cafeteria.db')
const repoDb = path.join(__dirname, '..', 'cafeteria.db')
const dbFile = fs.existsSync(dbPath) ? dbPath : (fs.existsSync(repoDb) ? repoDb : null)

if (!dbFile) {
  console.error('No se encontró cafeteria.db en %APPDATA% ni en el repo. Revisar la ruta.')
  process.exit(1)
}

const text = fs.readFileSync(csvFile, 'utf8')
const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0)
if (lines.length <= 1) {
  console.error('CSV vacío o sin filas')
  process.exit(1)
}

const splitCsv = (line) => line.split(/,(?=(?:[^\"]*\"[^\"]*\")*[^\"]*$)/)
const unquote = (v) => v === undefined ? '' : (v.startsWith('"') && v.endsWith('"') ? v.slice(1,-1).replace(/""/g,'"') : v)

const header = splitCsv(lines[0]).map(h => unquote(h).trim())
const rows = lines.slice(1).map(line => {
  const parts = splitCsv(line)
  const obj = {}
  for (let i = 0; i < header.length; i++) obj[header[i]] = unquote((parts[i] || '').trim())
  return obj
})

const db = new Database(dbFile)
const getById = db.prepare('SELECT id FROM staff WHERE id = ?')
const getByName = db.prepare('SELECT id FROM staff WHERE nombre = ?')
const insertStmt = db.prepare('INSERT INTO staff (nombre, role, created_at) VALUES (?,?,?)')
const updateById = db.prepare('UPDATE staff SET nombre=?, role=?, created_at=? WHERE id=?')
const updateByName = db.prepare('UPDATE staff SET role=?, created_at=? WHERE nombre=?')
const getUserByUsername = db.prepare('SELECT id FROM users WHERE username = ?')
const insertUser = db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?,?,?)')
const updateUser = db.prepare('UPDATE users SET password_hash = ?, role = ? WHERE username = ?')

function hashPassword(password) {
  return crypto.createHash('sha256').update(String(password || '')).digest('hex')
}

const apply = db.transaction((items) => {
  for (const r of items) {
    const id = r.id ? Number(r.id) : null
    const nombre = String(r.nombre || r.name || '').trim()
    const role = r.role || r.rol || 'employee'
    const created_at = r.created_at || null
    const password = String(r.password || r.contrasena || r['contraseña'] || nombre).trim() || nombre

    if (id) {
      const found = getById.get(id)
      if (found) {
        updateById.run(nombre, role, created_at, id)
      } else {
        const byName = getByName.get(nombre)
        if (byName) {
          updateByName.run(role, created_at, nombre)
        } else {
          insertStmt.run(nombre, role, created_at)
        }
      }

      const userFound = getUserByUsername.get(nombre)
      if (userFound) {
        updateUser.run(hashPassword(password), role, nombre)
      } else {
        insertUser.run(nombre, hashPassword(password), role)
      }
      continue
    }

    const byName = getByName.get(nombre)
    if (byName) {
      updateByName.run(role, created_at, nombre)
    } else {
      insertStmt.run(nombre, role, created_at)
    }

    const userFound = getUserByUsername.get(nombre)
    if (userFound) {
      updateUser.run(hashPassword(password), role, nombre)
    } else {
      insertUser.run(nombre, hashPassword(password), role)
    }
  }
})

try {
  apply(rows)
  console.log('Import staff completo. Filas procesadas:', rows.length)
} catch (e) {
  console.error('Error en import staff:', e && e.message)
  process.exit(1)
} finally {
  db.close()
}
