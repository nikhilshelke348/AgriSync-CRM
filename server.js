const express = require('express');
const cors = require('cors');
const path = require('path');
const dotenv = require('dotenv');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { run, query, get } = require('./database');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'agrosync_secure_key_123';

app.use(cors());
app.use(express.json());

// ==========================================
// AUTHENTICATION MIDDLEWARE
// ==========================================
app.use((req, res, next) => {
  if (req.path === '/api/login' || req.path === '/api/register') return next();
  if (req.path.startsWith('/api/')) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Access Denied. Please log in.' });

    jwt.verify(token, JWT_SECRET, (err, user) => {
      if (err) return res.status(403).json({ error: 'Session expired or invalid token.' });
      req.user = user;
      next();
    });
  } else {
    next();
  }
});

// ==========================================
// AUTHENTICATION API
// ==========================================
app.post('/api/register', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: "Email and password are required" });

    const existing = await get('SELECT * FROM users WHERE email = ?', [email]);
    if (existing) return res.status(400).json({ error: "Email already registered" });

    const hashedPassword = await bcrypt.hash(password, 10);
    const result = await run(`INSERT INTO users (email, password_hash) VALUES (?, ?)`, [email, hashedPassword]);
    res.status(201).json({ message: "User registered successfully", id: result.id });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await get('SELECT * FROM users WHERE email = ?', [email]);
    if (!user) return res.status(400).json({ error: "Invalid email or password" });

    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) return res.status(400).json({ error: "Invalid email or password" });

    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '24h' });
    res.json({ token, email: user.email });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 1. FARMERS API
// ==========================================
app.get('/api/farmers', async (req, res) => {
  try {
    // Pagination placeholder
    const limit = parseInt(req.query.limit) || 50;
    const offset = parseInt(req.query.offset) || 0;
    const farmers = await query('SELECT * FROM farmers ORDER BY id DESC LIMIT ? OFFSET ?', [limit, offset]);
    res.json(farmers);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/farmers', async (req, res) => {
  try {
    const { name, phone, location, district, state, crop_type, land_acres, status } = req.body;
    if (!name) return res.status(400).json({ error: "Name is required" });
    
    const result = await run(
      `INSERT INTO farmers (name, phone, location, district, state, crop_type, land_acres, status) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, phone, location, district, state, crop_type, land_acres, status || 'active']
    );
    const newFarmer = await get('SELECT * FROM farmers WHERE id = ?', [result.id]);
    res.status(201).json(newFarmer);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/farmers/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, phone, location, district, state, crop_type, land_acres, status } = req.body;
    
    await run(
      `UPDATE farmers SET name = ?, phone = ?, location = ?, district = ?, state = ?, crop_type = ?, land_acres = ?, status = ? WHERE id = ?`,
      [name, phone, location, district, state, crop_type, land_acres, status, id]
    );
    const updatedFarmer = await get('SELECT * FROM farmers WHERE id = ?', [id]);
    res.json(updatedFarmer);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/farmers/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await run('DELETE FROM farmers WHERE id = ?', [id]);
     // Also cascade delete notes/orders/sales in a real scenario, handled via foreign keys if setup, 
     // but SQLite needs PRAGMA foreign_keys = ON; for it to work. We'll stick to basic delete.
    res.json({ success: true, message: "Farmer deleted successfully" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// PRODUCTS API (Helper for FK logic)
// ==========================================
app.get('/api/products', async (req, res) => {
  try {
    const products = await query('SELECT * FROM products');
    res.json(products);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/products', async (req, res) => {
  try {
    const { name, category, unit, price_per_unit, stock_qty } = req.body;
    if (!name) return res.status(400).json({ error: "Name is required" });
    const result = await run(
      `INSERT INTO products (name, category, unit, price_per_unit, stock_qty) VALUES (?, ?, ?, ?, ?)`,
      [name, category, unit, price_per_unit || 0, stock_qty || 0]
    );
    const product = await get('SELECT * FROM products WHERE id = ?', [result.id]);
    res.status(201).json(product);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 2. ORDERS API
// ==========================================
app.get('/api/orders', async (req, res) => {
  try {
    const { farmer_id } = req.query;
    let sql = `
      SELECT o.*, f.name as farmer_name, p.name as product_name 
      FROM orders o
      LEFT JOIN farmers f ON o.farmer_id = f.id
      LEFT JOIN products p ON o.product_id = p.id
      ORDER BY o.order_date DESC
    `;
    let params = [];
    
    if (farmer_id) {
      sql = `
        SELECT o.*, f.name as farmer_name, p.name as product_name 
        FROM orders o
        LEFT JOIN farmers f ON o.farmer_id = f.id
        LEFT JOIN products p ON o.product_id = p.id
        WHERE o.farmer_id = ?
        ORDER BY o.order_date DESC
      `;
      params = [farmer_id];
    }
    
    const orders = await query(sql, params);
    res.json(orders);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/orders', async (req, res) => {
  try {
    const { farmer_id, product_id, quantity, total_amount, status } = req.body;
    if (!farmer_id || !product_id || !quantity) {
      return res.status(400).json({ error: "farmer_id, product_id, and quantity are required" });
    }
    
    const result = await run(
      `INSERT INTO orders (farmer_id, product_id, quantity, total_amount, status) VALUES (?, ?, ?, ?, ?)`,
      [farmer_id, product_id, quantity, total_amount, status || 'pending']
    );
    const order = await get('SELECT * FROM orders WHERE id = ?', [result.id]);
    res.status(201).json(order);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/orders/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    await run(`UPDATE orders SET status = ? WHERE id = ?`, [status, id]);
    res.json({ success: true, status });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 3. SALES API
// ==========================================
app.get('/api/sales', async (req, res) => {
  try {
    const { month, year } = req.query;
    let sql = `
       SELECT s.*, f.name as farmer_name 
       FROM sales s
       LEFT JOIN farmers f ON s.farmer_id = f.id
    `;
    let params = [];
    
    // Very basic filter matching (using LIKE on datetimes in SQLite)
    if (month && year) {
       sql += ` WHERE s.sale_date LIKE ? `;
       const formattedMonth = month.padStart(2, '0');
       params.push(`${year}-${formattedMonth}-%`);
    }
    
    sql += ` ORDER BY s.sale_date DESC`;
    const sales = await query(sql, params);
    res.json(sales);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/sales', async (req, res) => {
  try {
    const { order_id, farmer_id, amount_paid, payment_mode, payment_status } = req.body;
    if (!farmer_id || amount_paid === undefined) {
      return res.status(400).json({ error: "farmer_id and amount_paid are required" });
    }
    
    const result = await run(
      `INSERT INTO sales (order_id, farmer_id, amount_paid, payment_mode, payment_status) VALUES (?, ?, ?, ?, ?)`,
      [order_id || null, farmer_id, amount_paid, payment_mode, payment_status || 'pending']
    );
    const sale = await get('SELECT * FROM sales WHERE id = ?', [result.id]);
    res.status(201).json(sale);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 4. NOTES API
// ==========================================
app.get('/api/notes', async (req, res) => {
  try {
    const { farmer_id } = req.query;
    let sql = `
      SELECT n.*, f.name as farmer_name 
      FROM notes n
      LEFT JOIN farmers f ON n.farmer_id = f.id
      ORDER BY n.created_at DESC
    `;
    let params = [];
    
    if (farmer_id) {
       sql = `
        SELECT n.*, f.name as farmer_name 
        FROM notes n
        LEFT JOIN farmers f ON n.farmer_id = f.id
        WHERE n.farmer_id = ?
        ORDER BY n.created_at DESC
       `;
       params = [farmer_id];
    }
    const notes = await query(sql, params);
    res.json(notes);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/notes', async (req, res) => {
  try {
    const { farmer_id, note_text, tag, created_by } = req.body;
    if (!farmer_id || !note_text) {
      return res.status(400).json({ error: "farmer_id and note_text are required" });
    }
    
    const result = await run(
      `INSERT INTO notes (farmer_id, note_text, tag, created_by) VALUES (?, ?, ?, ?)`,
      [farmer_id, note_text, tag || 'info', created_by || 'Admin']
    );
    const note = await get('SELECT * FROM notes WHERE id = ?', [result.id]);
    res.status(201).json(note);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/notes/:id/tag', async (req, res) => {
  try {
    const { id } = req.params;
    const { tag } = req.body;
    await run(`UPDATE notes SET tag = ? WHERE id = ?`, [tag, id]);
    res.json({ success: true, tag });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 5. DASHBOARD SUMMARY
// ==========================================
app.get('/api/dashboard', async (req, res) => {
  try {
    // farmer count
    const farmerRes = await get('SELECT COUNT(*) as count FROM farmers WHERE status="active"');
    
    // active orders (pending or in_transit)
    const activeOrdersRes = await get('SELECT COUNT(*) as count FROM orders WHERE status="pending" OR status="in_transit"');
    
    // monthly revenue (current month logic using SQLite string capabilities)
    const currentMonth = new Date().toISOString().slice(0, 7) + '%';
    const revenueRes = await get('SELECT SUM(amount_paid) as total FROM sales WHERE sale_date LIKE ?', [currentMonth]);
    
    // pending notes (urgent or follow-up)
    const pendingNotesRes = await get('SELECT COUNT(*) as count FROM notes WHERE tag="urgent" OR tag="follow-up"');
    
    res.json({
      farmer_count: farmerRes.count,
      active_orders: activeOrdersRes.count,
      monthly_revenue: revenueRes.total || 0,
      pending_notes: pendingNotesRes.count
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Serve the static React Frontend Application
app.use(express.static(path.join(__dirname))); 

app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'AgroSync.html'));
});

app.listen(PORT, () => {
  console.log(`===============================================`);
  console.log(`🌾 AgroSync Full-Stack CRM Engine Started`);
  console.log(`===============================================`);
  console.log(`🚀 REST API layer running on   : http://localhost:${PORT}/api/`);
  console.log(`📄 Application served at       : http://localhost:${PORT}/`);
  console.log(`===============================================`);
});
