const fs = require('fs');
const path = require('path');

const inventoryPath = path.join(process.cwd(), 'inventory.csv');
if (!fs.existsSync(inventoryPath)) {
  console.error('inventory.csv no encontrado');
  process.exit(1);
}

const map = {
  'leche': 'Leche',
  'cafe': 'Cafe',
  'azucar': 'Azucar',
  'chocolate': 'Chocolate',
  'agua': 'Agua',
  'hielo': 'Hielo',
  'leche condensada': 'Leche condensada',
  'sirope de vainilla': 'Sirope de vainilla',
  'crema': 'Crema',
  'canela': 'Canela',
  'matcha': 'Matcha',
  'pan': 'Pan',
  'queso': 'Queso',
  'jamon': 'Jamon',
  'mermelada': 'Mermelada',
  'mantequilla': 'Mantequilla',
  'lechuga': 'Lechuga',
  'tomate': 'Tomate'
};

const text = fs.readFileSync(inventoryPath, 'utf8').replace(/\r/g, '');
const lines = text.split('\n').filter(l=>l.length);
const header = lines.shift();
const rows = lines.map(l => {
  // split only 7 columns
  const cols = l.split(',');
  return cols;
});

const norm = s => String(s||'').trim().normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/^\"|\"$/g,'').replace(/[^a-z0-9\s]/g,'').replace(/\s+/g,' ').trim();

let changed = 0;
for (let i = 0; i < rows.length; i++) {
  const cols = rows[i];
  const name = cols[1] || '';
  const k = norm(name);
  if (map[k] && (cols[1] !== map[k])) {
    cols[1] = map[k];
    changed++;
  }
  rows[i] = cols;
}

const out = [header].concat(rows.map(cols => cols.join(','))).join('\r\n') + '\r\n';
fs.writeFileSync(inventoryPath, out, 'utf8');
console.log('Aplicado mapeo. Nombres modificados:', changed);
