const sqlite3 = require('sqlite3').verbose();
const path = require('path');
require('dotenv').config();

const dbPath = path.resolve(__dirname, process.env.DB_PATH || './agrosync.db');

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Error connecting to SQLite database:', err.message);
  } else {
    console.log('Connected to the SQLite database at', dbPath);
    initializeDatabase();
  }
});

function initializeDatabase() {
  db.serialize(() => {
    // 1. Users Table
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // 2. Farmers Table
    db.run(`CREATE TABLE IF NOT EXISTS farmers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT,
      location TEXT,
      district TEXT,
      state TEXT,
      crop_type TEXT,
      land_acres REAL,
      status TEXT DEFAULT 'active',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // 2. Products Table
    db.run(`CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT,
      unit TEXT,
      price_per_unit REAL,
      stock_qty INTEGER
    )`);

    // Seed products if empty (so orders can be generated)
    db.get("SELECT COUNT(*) as count FROM products", (err, row) => {
      if (!err && row.count === 0) {
         const stmt = db.prepare("INSERT INTO products (name, category, unit, price_per_unit, stock_qty) VALUES (?, ?, ?, ?, ?)");
         stmt.run("Urea Fertilizer", "Fertilizer", "50kg bag", 1200, 500);
         stmt.run("Tractor Rental", "Service", "Days", 1500, 10);
         stmt.run("Hybrid Wheat Seeds", "Seeds", "10kg bag", 800, 200);
         stmt.finalize();
         console.log("Seeded basic products into the database.");
      }
    });

    // 3. Orders Table
    db.run(`CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      farmer_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      total_amount REAL NOT NULL,
      status TEXT DEFAULT 'pending',
      order_date DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(farmer_id) REFERENCES farmers(id),
      FOREIGN KEY(product_id) REFERENCES products(id)
    )`);

    // 4. Sales Table
    db.run(`CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER,
      farmer_id INTEGER NOT NULL,
      amount_paid REAL NOT NULL,
      payment_mode TEXT,
      payment_status TEXT DEFAULT 'pending',
      sale_date DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(order_id) REFERENCES orders(id),
      FOREIGN KEY(farmer_id) REFERENCES farmers(id)
    )`);

    // 5. Notes Table
    db.run(`CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      farmer_id INTEGER NOT NULL,
      note_text TEXT NOT NULL,
      tag TEXT,
      created_by TEXT DEFAULT 'Admin',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(farmer_id) REFERENCES farmers(id)
    )`);
    
    console.log("Database schema initialized and verified.");
  });
}

// Wrapper for easy Promise-based queries in Express
function query(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

module.exports = {
  db,
  query,
  run,
  get
};
