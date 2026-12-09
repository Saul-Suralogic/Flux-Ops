const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");
const appData = process.env.APPDATA || (process.env.USERPROFILE && path.join(process.env.USERPROFILE, "AppData", "Roaming"));
const dbPath = path.join(appData, "cafeteria-pos", "cafeteria.db");
if (!fs.existsSync(dbPath)) { console.log("NO_DB", dbPath); process.exit(0); }
const db = new Database(dbPath);
try {
  const rows = db.prepare("SELECT id, status, created_at, updated_at, confirmed_at, cancelled_at FROM orders ORDER BY id DESC LIMIT 5").all();
  console.log(JSON.stringify(rows, null, 2));
} finally { db.close(); }
