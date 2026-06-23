const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 5000;

app.use(cors());
app.use(express.json());
// ADD THESE LINES TO SERVER.JS TO SERVE YOUR FRONTEND FILES
app.use(express.static(__dirname));

// Pointing to a clean v2 file inside your database folder to force-refresh columns
const dbPath = path.join(__dirname, 'database', 'billing.db');
const db = new sqlite3.Database(dbPath);

// ==========================================================================
// BUSINESS SETTINGS STORAGE ENGINE & BACKEND APIS
// ==========================================================================

db.serialize(() => {
    // 1. Create settings schema registry if missing
    db.run(`CREATE TABLE IF NOT EXISTS store_profile_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        shop_name TEXT DEFAULT 'Shraddha Krishi Kendra',
        address TEXT DEFAULT 'At.Post. Sawad TQ. DIST. Hingoli',
        phone TEXT DEFAULT 'N/A',
        gstin TEXT DEFAULT 'URD'
    )`);

    // 2. Insert out-of-the-box defaults to handle initialization states
    db.run(`INSERT OR IGNORE INTO store_profile_settings (id, shop_name, address, phone, gstin) 
            VALUES (1, 'Shraddha Krishi Kendra', 'At.Post. Sawad TQ. DIST. Hingoli', 'N/A', 'URD')`);
});

// GET Route: Pull profile details
app.get('/api/settings/profile', (req, res) => {
    db.get(`SELECT * FROM store_profile_settings WHERE id = 1`, (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(row);
    });
});

// POST Route: Update profile details on disk
app.post('/api/settings/profile', (req, res) => {
    const { shop_name, address, phone, gstin } = req.body;
    db.run(
        `UPDATE store_profile_settings SET shop_name = ?, address = ?, phone = ?, gstin = ? WHERE id = 1`,
        [shop_name.trim(), address.trim(), phone.trim(), gstin.trim()],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ success: true });
        }
    );
});

// 1. Create Business Profile Info Table if it doesn't exist
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS business_profile (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company_name TEXT,
        address TEXT,
        phone TEXT,
        gstin TEXT
    )`);
});

// 2. API Endpoint to Get Saved Business Profile Info
app.get('/api/business-profile', (req, res) => {
    db.get("SELECT * FROM business_profile ORDER BY id DESC LIMIT 1", [], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(row || null); // Returns null if no profile exists yet
    });
});

// 3. API Endpoint to Save/Update Business Profile Info
app.post('/api/business-profile', (req, res) => {
    const { company_name, address, phone, gstin } = req.body;
    db.run(`INSERT INTO business_profile (company_name, address, phone, gstin) VALUES (?, ?, ?, ?)`,
        [company_name, address, phone, gstin],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ success: true, id: this.lastID });
        }
    );
});

// Define global structural architecture schema rule tables
db.serialize(() => {

    //db.run("DROP TABLE IF EXISTS items");

    // 1. Create Parties Table
    db.run(`CREATE TABLE IF NOT EXISTS parties (
        id INTEGER PRIMARY KEY AUTOINCREMENT, 
        name TEXT UNIQUE,   
        type TEXT, 
        phone TEXT, 
        gstin TEXT, 
        address TEXT
    )`);

    // 2. Create Sales Orders Master Table
    db.run(`CREATE TABLE IF NOT EXISTS sales_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bill_no TEXT UNIQUE,
        date TEXT,
        party_name TEXT,
        phone TEXT,
        address TEXT,
        total_tax REAL DEFAULT 0,
        grand_total REAL
    )`);

    // 3. Create Sales Items Child Breakdown Table
    db.run(`CREATE TABLE IF NOT EXISTS sales_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER,
        item_name TEXT,
        rate REAL,
        qty INTEGER,
        gst_rate TEXT,
        gst_amount REAL DEFAULT 0,
        total REAL,
        FOREIGN KEY(order_id) REFERENCES sales_orders(id)
    )`);

    
    // 4. Create Items Inventory Table (With fixed stock & min_stock column names)
    db.run(`CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE,
        net_weight TEXT,
        purchase_price REAL DEFAULT 0,
        sale_price REAL DEFAULT 0,
        stock INTEGER DEFAULT 0,
        min_stock INTEGER DEFAULT 0,
        status TEXT DEFAULT 'Active'
    )`);
    
    // 5. NEW: Purchase Ledger Head Table (Moved inside serialize)
    db.run(`CREATE TABLE IF NOT EXISTS purchase_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bill_no TEXT UNIQUE,
        date TEXT,
        party_name TEXT,
        phone TEXT,
        address TEXT,
        total_taxable REAL,
        total_tax REAL,
        grand_total REAL
    )`);

    // 6. NEW: Purchase Line Breakdown Child Table (Moved inside serialize)
    db.run(`CREATE TABLE IF NOT EXISTS purchase_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_id INTEGER,
        item_name TEXT,
        rate REAL,
        quantity REAL,
        taxable_amount REAL,
        gst_rate REAL,
        total REAL,
        FOREIGN KEY(purchase_id) REFERENCES purchase_orders(id) ON DELETE CASCADE
    )`);

}); 

// Upgraded Dashboard Summary API with Detailed Low Stock List (FIXED)
app.get('/api/dashboard/summary', (req, res) => {
    const todayStr = new Date().toISOString().split('T')[0];
    
    // 1. Calculate today's sales
    db.get(`SELECT SUM(grand_total) as ts, COUNT(*) as ic FROM sales_orders WHERE date = ?`, [todayStr], (e, sRow) => {
        if (e) console.error("Sales summary query error:", e.message);

        // 2. Calculate today's purchases
        db.get(`SELECT SUM(grand_total) as tp, COUNT(*) as pc FROM purchase_orders WHERE date = ?`, [todayStr], (e, pRow) => {
            if (e) console.error("Purchases summary query error:", e.message);

            // 3. Fetch list mapping correct structural columns (stock & min_stock)
            const lowStockSql = `
                SELECT name, 
                       stock AS current_stock, 
                       min_stock AS min_required, 
                       net_weight AS unit 
                FROM items 
                WHERE stock <= min_stock AND status = 'Active' 
                ORDER BY stock ASC`;

            db.all(lowStockSql, [], (e, lowStockItems) => {
                if (e) {
                    console.error("❌ Low stock list fetch error:", e.message);
                    return res.status(500).json({ error: "Failed to compile dashboard stock parameters." });
                }
                
                // Returns exact structural keys expected by your frontend dashboard app
                res.json({ 
                    todaySales: sRow?.ts || 0, 
                    invoiceCount: sRow?.ic || 0, 
                    todayPurchases: pRow?.tp || 0, 
                    purchaseCount: pRow?.pc || 0,
                    lowStockCount: lowStockItems ? lowStockItems.length : 0,
                    lowStockList: lowStockItems || [] 
                });
            });
        });
    });
});

// Core API endpoints mapping configurations
app.get('/api/items', (req, res) => db.all(`SELECT * FROM items ORDER BY name ASC`, [], (e, r) => res.json(r)));
// ==========================================================================
// DELETE PARTICULAR PRODUCT ITEM ROUTE
// ==========================================================================
app.delete('/api/items/:id', (req, res) => {
    const itemId = req.params.id;

    // Remove the item from your inventory database table
    db.run("DELETE FROM items WHERE id = ?", [itemId], function(err) {
        if (err) {
            console.error("Failed to delete item from database:", err.message);
            return res.status(500).json({ error: "Failed to remove item from database." });
        }
        
        return res.status(200).json({ message: "Item removed cleanly from inventory." });
    });
});
// ==========================================================================
// 1. ROUTE: SAVE A NEW ITEM TO INVENTORY
// ==========================================================================
// 🟢 FIXED: Add New Item Route
app.post('/api/items', (req, res) => {
    const { name, net_weight, purchase_price, sale_price, stock, min_stock, status } = req.body;

    const sql = `INSERT INTO items (name, net_weight, purchase_price, sale_price, stock, min_stock, status) 
                 VALUES (?, ?, ?, ?, ?, ?, ?)`;

    db.run(sql, [name, net_weight, purchase_price || 0, sale_price || 0, stock || 0, min_stock || 0, status || 'Active'], function(err) {
        if (err) {
            console.error("❌ SQL Insert Error:", err.message);
            return res.status(500).json({ error: err.message });
        }
        res.json({ id: this.lastID, message: "Item saved successfully into V2 schema!" });
    });
});

// 🟢 FIXED: Update Existing Item Route
app.put('/api/items/:id', (req, res) => {
    const { id } = req.params;
    const { name, net_weight, purchase_price, sale_price, stock, min_stock, status } = req.body;

    const sql = `UPDATE items 
                 SET name = ?, net_weight = ?, purchase_price = ?, sale_price = ?, stock = ?, min_stock = ?, status = ? 
                 WHERE id = ?`;

    db.run(sql, [name, net_weight, purchase_price || 0, sale_price || 0, stock || 0, min_stock || 0, status || 'Active', id], function(err) {
        if (err) {
            console.error("❌ SQL Update Error:", err.message);
            return res.status(500).json({ error: err.message });
        }
        res.json({ message: "Item updated flawlessly!", changes: this.changes });
    });
});

// ==========================================================================
// ROUTE: UPDATE EXISTING ITEM DATA LINES FROM EDIT MODAL
// ==========================================================================
app.put('/api/items/:id', (req, res) => {
    const id = req.params.id;
    // min_stock captures the "Minimum Stock Required" field
    const { name, net_weight, purchase_price, sale_price, stock, min_stock, status } = req.body;

    const sql = `UPDATE items 
                 SET name = ?, 
                     net_weight = ?, 
                     purchase_price = ?, 
                     sale_price = ?, 
                     stock = ?, 
                     min_stock = ?, 
                     status = ? 
                 WHERE id = ?`;

    const params = [
        name, 
        net_weight || '', 
        purchase_price || 0, 
        sale_price || 0, 
        stock || 0, 
        min_stock || 0, 
        status || 'Active', 
        id
    ];

    db.run(sql, params, function(err) {
        if (err) {
            console.error("❌ SQL Update Error:", err.message);
            return res.status(500).json({ error: "Failed to update item values." });
        }
        res.json({ success: true, message: "Stock values saved successfully!" });
    });
});
// ==========================================================================
// 2. ROUTE: FETCH ALL ITEMS TO SHOW IN THE TABLE
// ==========================================================================
app.get('/api/items', (req, res) => {
    db.all("SELECT * FROM items ORDER BY id DESC", [], (err, rows) => {
        if (err) {
            console.error("❌ SQL Select Error on items:", err.message);
            return res.status(500).json({ error: "Failed to read data lines from inventory storage." });
        }
        res.json(rows);
    });
});

app.post('/api/parties', (req, res) => {
    const { name, type, phone, gstin, address } = req.body;
    db.run(`INSERT INTO parties (name, type, phone, gstin, address) VALUES (?,?,?,?,?)`, [name, type, phone, gstin, address], () => res.json({}));
});
app.put('/api/parties/:id', (req, res) => {
    const { name, type, phone, gstin, address } = req.body;
    db.run(`UPDATE parties SET name=?, type=?, phone=?, gstin=?, address=? WHERE id=?`, [name, type, phone, gstin, address, req.params.id], () => res.json({}));
});

// ==========================================================================
// DELETE PARTICULAR PARTY PROFILE ROUTE
// ==========================================================================
app.delete('/api/parties/:id', (req, res) => {
    const partyId = req.params.id;

    db.run("DELETE FROM parties WHERE id = ?", [partyId], function(err) {
        if (err) {
            console.error("Database deletion failure:", err.message);
            return res.status(500).json({ error: "Failed to remove the party profile from database." });
        }
        return res.status(200).json({ message: "Party record deleted successfully." });
    });
});

// ==========================================================================
// 1. GET: FETCH ALL SALES HISTORY
// ==========================================================================
app.get('/api/sales/history', (req, res) => {
    db.all(`SELECT * FROM sales_orders ORDER BY id DESC`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: "Failed to fetch sales history entries." });
        res.json(rows || []);
    });
});

// ==========================================================================
// 2. GET: FETCH SINGLE SALES INVOICE WITH CHILD ITEMS
// ==========================================================================
app.get('/api/sales/orders/:id', (req, res) => {
    db.get(`SELECT * FROM sales_orders WHERE id = ?`, [req.params.id], (err, order) => {
        if (err) return res.status(500).json({ error: "Failed to read order record data." });
        if (!order) return res.status(404).json({ error: "Invoice record not found." });

        db.all(`SELECT * FROM sales_items WHERE order_id = ?`, [req.params.id], (itemErr, items) => {
            if (itemErr) return res.status(500).json({ error: "Failed to read linked invoice line items." });
            res.json({ order, items });
        });
    });
});

// ==========================================================================
// 3. POST: CREATE & SAVE NEW SALES INVOICE (CRASH-PROOF VERSION)
// ==========================================================================
app.post('/api/sales/orders', (req, res) => {
    const { bill_no, date, party_name, phone, address, total_tax, grand_total, items } = req.body;

    db.get("SELECT id FROM sales_orders WHERE bill_no = ?", [bill_no], (err, row) => {
        if (err) return res.status(500).json({ error: "Database verification read error." });
        if (row) return res.status(400).json({ error: `Bill number '${bill_no}' is already used.` });

        const insertMaster = `INSERT INTO sales_orders (bill_no, date, party_name, phone, address, total_tax, grand_total) VALUES (?, ?, ?, ?, ?, ?, ?)`;
        
        db.run(insertMaster, [bill_no, date, party_name, phone || '', address || '', total_tax || 0, grand_total], function(txErr) {
            if (txErr) {
                console.error("SQL Master Insert Error:", txErr.message);
                return res.status(500).json({ error: "Failed to save master sales records header info." });
            }

            const orderId = this.lastID;

            if (!items || items.length === 0) {
                return res.status(200).json({ message: "Invoice saved without item rows.", id: orderId });
            }

            db.all("PRAGMA table_info(sales_items)", (pragmaErr, columns) => {
                if (pragmaErr || !columns || columns.length === 0) {
                    return res.status(200).json({ message: "Invoice metadata saved, but sales_items schema needs validation." });
                }

                const columnNames = columns.map(c => c.name);
                const qtyCol = columnNames.includes('qty') ? 'qty' : 'quantity';
                const hasGstRate = columnNames.includes('gst_rate');
                const hasGstAmt = columnNames.includes('gst_amount');

                let insertQuery = `INSERT INTO sales_items (order_id, item_name, rate, ${qtyCol}`;
                if (hasGstRate) insertQuery += `, gst_rate`;
                if (hasGstAmt) insertQuery += `, gst_amount`;
                insertQuery += `, total) VALUES (?, ?, ?, ?, `;
                if (hasGstRate) insertQuery += `?, `;
                if (hasGstAmt) insertQuery += `?, `;
                insertQuery += `?)`;

                db.serialize(() => {
                    db.run("BEGIN TRANSACTION");
                    try {
                        const stmt = db.prepare(insertQuery);
                        const stockUpdate = db.prepare(`UPDATE items SET stock = stock - ? WHERE name = ?`);

                        items.forEach(item => {
                            let params = [orderId, item.item_name, item.rate, item.qty];
                            if (hasGstRate) params.push(item.gst_rate || '0%');
                            if (hasGstAmt) params.push(item.gst_amount || 0);
                            params.push(item.total);

                            stmt.run(params);
                            stockUpdate.run(item.qty, item.item_name);
                        });

                        stmt.finalize();
                        stockUpdate.finalize();
                        db.run("COMMIT");
                        return res.status(200).json({ message: "Invoice saved completely!", id: orderId });
                    } catch (runErr) {
                        db.run("ROLLBACK");
                        console.error("Transaction processing error:", runErr);
                        return res.status(500).json({ error: "Failed to loop save items records seamlessly." });
                    }
                });
            });
        });
    });
});

// ==========================================================================
// 4. PUT: UPDATE EXISTING INVOICE AND MANAGE INVENTORY LEDGER BALANCES
// ==========================================================================
app.put('/api/sales/orders/:id', (req, res) => {
    const id = req.params.id;
    const { bill_no, date, party_name, phone, address, total_tax, grand_total, items } = req.body;

    // Fetch original items to safely restock items before saving the modified bill changes
    db.all(`SELECT item_name, qty, quantity FROM sales_items WHERE order_id = ?`, [id], (err, oldItems) => {
        if (err) return res.status(500).json({ error: "Failed to parse historical tracking records." });

        db.serialize(() => {
            db.run("BEGIN TRANSACTION");

            // Revert stock back into inventory ledger layout matrix safely
            if (oldItems) {
                oldItems.forEach(oi => {
                    const oldQty = oi.qty !== undefined ? oi.qty : oi.quantity;
                    db.run(`UPDATE items SET stock = stock + ? WHERE name = ?`, [oldQty, oi.item_name]);
                });
            }

            // Wipe historic matching item rows cleanly
            db.run(`DELETE FROM sales_items WHERE order_id = ?`, [id], (delErr) => {
                if (delErr) {
                    db.run("ROLLBACK");
                    return res.status(500).json({ error: "Failed to reset sales detail breakdown tracks." });
                }

                // Inject updated parent headers layout strings properties tracking
                const updateMaster = `UPDATE sales_orders SET bill_no=?, date=?, party_name=?, phone=?, address=?, total_tax=?, grand_total=? WHERE id=?`;
                db.run(updateMaster, [bill_no, date, party_name, phone || '', address || '', total_tax || 0, grand_total, id], (masterErr) => {
                    if (masterErr) {
                        db.run("ROLLBACK");
                        return res.status(500).json({ error: "Failed to write changes into database master rows." });
                    }

                    // Save new row changes and deduct updated quantities cleanly
                    if (items && items.length > 0) {
                        try {
                            const stmt = db.prepare(`INSERT INTO sales_items (order_id, item_name, rate, qty, gst_rate, gst_amount, total) VALUES (?, ?, ?, ?, ?, ?, ?)`);
                            const stockUpdate = db.prepare(`UPDATE items SET stock = stock - ? WHERE name = ?`);

                            items.forEach(item => {
                                stmt.run(id, item.item_name, item.rate, item.qty, item.gst_rate || '0%', item.gst_amount || 0, item.total);
                                stockUpdate.run(item.qty, item.item_name);
                            });

                            // Finalize the statements to clear memory allocations
                            stmt.finalize();
                            stockUpdate.finalize();
                        } catch (itemErr) {
                            db.run("ROLLBACK");
                            console.error("Item processing crash:", itemErr);
                            return res.status(500).json({ error: "Failed to save updated invoice row items securely." });
                        }
                    }

                    // Commit the transaction to save all changes safely
                    db.run("COMMIT", (commitErr) => {
                        if (commitErr) {
                            db.run("ROLLBACK");
                            return res.status(500).json({ error: "Failed to finalize database transaction changes." });
                        }
                        return res.json({ success: true, message: "Invoice updated and stock values balanced perfectly!" });
                    });
                });
            });
        });
    });
});

// ==========================================================================
// 5. DELETE: REMOVE SALES INVOICE AND CLEANUP LINKED ROWS
// ==========================================================================
app.delete('/api/sales/orders/:id', (req, res) => {
    const invoiceId = req.params.id;

    // Fetch items before deleting so we can add the stock back to the inventory
    db.all("SELECT item_name, qty, quantity FROM sales_items WHERE order_id = ?", [invoiceId], (err, items) => {
        db.serialize(() => {
            db.run("BEGIN TRANSACTION");
            
            if (items) {
                items.forEach(item => {
                    const itemQty = item.qty !== undefined ? item.qty : item.quantity;
                    db.run("UPDATE items SET stock = stock + ? WHERE name = ?", [itemQty, item.item_name]);
                });
            }
            
            db.run("DELETE FROM sales_items WHERE order_id = ?", [invoiceId], (delErr) => {
                if (delErr) {
                    db.run("ROLLBACK");
                    return res.status(500).json({ error: "Failed to remove linked invoice item rows." });
                }

                db.run("DELETE FROM sales_orders WHERE id = ?", [invoiceId], function(masterErr) {
                    if (masterErr) {
                        db.run("ROLLBACK");
                        return res.status(500).json({ error: "Failed to remove invoice master record." });
                    }
                    
                    db.run("COMMIT");
                    return res.status(200).json({ message: "Invoice removed cleanly and stock inventory returned!" });
                });
            });
        });
    });
});

// ==========================================================================
// NEW: PURCHASE MODULE SYSTEM API ROUTES
// ==========================================================================

// Get Full Purchase Voucher Log Summary list
app.get('/api/purchase/history', (req, res) => {
    db.all(`SELECT * FROM purchase_orders ORDER BY id DESC`, [], (err, rows) => res.json(rows || []));
});

// Get Specific Purchase Invoice details for pre-fill mutations
app.get('/api/purchase/orders/:id', (req, res) => {
    db.get(`SELECT * FROM purchase_orders WHERE id = ?`, [req.params.id], (err, order) => {
        db.all(`SELECT * FROM purchase_items WHERE purchase_id = ?`, [req.params.id], (err, items) => {
            res.json({ order, items });
        });
    });
});

// 1. MASTER SALES REPORT ENGINE WITH BREAKDOWNS
app.get('/api/reports/sales', (req, res) => {
    const query = `
        SELECT 
            so.id as order_id, so.bill_no, so.date, so.party_name, so.phone, so.total_tax, so.grand_total,
            si.item_name, si.rate, si.quantity, si.gst_rate, si.gst_amount, si.total as item_total
        FROM sales_orders so
        LEFT JOIN sales_items si ON so.id = si.order_id
        ORDER BY so.date DESC, so.id DESC
    `;
    db.all(query, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

const ExcelJS = require('exceljs'); // <-- Injects package at top of file
const { table } = require('console');

// ==========================================================================
// 🟢 EXCEL DATA REGISTRY STREAM ENDPOINTS
// ==========================================================================

// 1. Export Customer Sales Report Spreadsheet
app.get('/api/reports/download/sales', async (req, res) => {
    try {
        // Fetch raw ledger logs directly out of SQLite database parameters
        // (Modify this query string if your database columns have different names)
        db.all(`SELECT date, bill_no, party_name, phone, item_name, rate, quantity, gst_amount, item_total FROM sales_ledger ORDER BY date DESC`, async (err, rows) => {
            if (err) return res.status(500).send("Database extraction error: " + err.message);

            let workbook = new ExcelJS.Workbook();
            let worksheet = workbook.addWorksheet('Sales Ledger Summary');

            // Apply global column structural headers matching your screen UI
            worksheet.columns = [
                { header: 'DATE', key: 'date', width: 14 },
                { header: 'BILL NO', key: 'bill_no', width: 14 },
                { header: 'CUSTOMER IDENTITY', key: 'party_name', width: 28 },
                { header: 'PRODUCT TRADED', key: 'item_name', width: 28 },
                { header: 'SALE PRICE', key: 'rate', width: 15 },
                { header: 'QTY SOLD', key: 'quantity', width: 12 },
                { header: 'GST TAX POOL', key: 'gst_amount', width: 15 },
                { header: 'GROSS SETTLEMENT', key: 'item_total', width: 18 }
            ];

            // Style the Header Row (Dark Blue, Bold White text)
            worksheet.getRow(1).font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FFFFFF' } };
            worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '1B365D' } };
            worksheet.getRow(1).alignment = { horizontal: 'center', vertical: 'middle' };

            // Injected dynamic database row records data parameters
            rows.forEach(row => {
                let r = worksheet.addRow(row);
                // Number column alignment and formatting hooks
                r.getCell('rate').numberFormat = '₹#,##0.00';
                r.getCell('gst_amount').numberFormat = '₹#,##0.00';
                r.getCell('item_total').numberFormat = '₹#,##0.00';
            });

            // Set content stream headers inside the response to trigger an instant download dialog
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', 'attachment; filename=Customer_Sales_Report_' + Date.now() + '.xlsx');

            await workbook.xlsx.write(res);
            res.end();
        });
    } catch (e) {
        res.status(500).send("Excel generation pipeline failed.");
    }
});

// 2. Export Supplier Purchases Report Spreadsheet
app.get('/api/reports/download/purchases', async (req, res) => {
    try {
        db.all(`SELECT date, invoice_no, supplier_name, item_name, cost_rate, quantity, taxable_base, gst_paid, total_outflow FROM purchase_ledger ORDER BY date DESC`, async (err, rows) => {
            if (err) return res.status(500).send("Database extraction error");

            let workbook = new ExcelJS.Workbook();
            let worksheet = workbook.addWorksheet('Purchase Audit Summary');

            worksheet.columns = [
                { header: 'DATE', key: 'date', width: 14 },
                { header: 'INVOICE NO', key: 'invoice_no', width: 16 },
                { header: 'SUPPLIER VENDOR', key: 'supplier_name', width: 28 },
                { header: 'PRODUCT RETAINED', key: 'item_name', width: 28 },
                { header: 'COST RATE', key: 'cost_rate', width: 15 },
                { header: 'QTY PROCURED', key: 'quantity', width: 14 },
                { header: 'GST PAID', key: 'gst_paid', width: 15 },
                { header: 'TOTAL OUTLAY', key: 'total_outflow', width: 18 }
            ];

            worksheet.getRow(1).font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FFFFFF' } };
            worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '2E7D32' } }; // Dark Green palette accent header line
            worksheet.getRow(1).alignment = { horizontal: 'center', vertical: 'middle' };

            rows.forEach(row => {
                let r = worksheet.addRow(row);
                r.getCell('cost_rate').numberFormat = '₹#,##0.00';
                r.getCell('gst_paid').numberFormat = '₹#,##0.00';
                r.getCell('total_outflow').numberFormat = '₹#,##0.00';
            });

            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', 'attachment; filename=Supplier_Purchase_Report_' + Date.now() + '.xlsx');

            await workbook.xlsx.write(res);
            res.end();
        });
    } catch (e) {
        res.status(500).send("Excel generation pipeline failed.");
    }
});

// 2. MASTER PURCHASE REPORT ENGINE WITH BREAKDOWNS
app.get('/api/reports/purchase', (req, res) => {
    const query = `
        SELECT 
            po.id as order_id, po.bill_no, po.date, po.party_name, po.total_taxable, po.total_tax, po.grand_total,
            pi.item_name, pi.rate, pi.quantity, pi.taxable_amount, pi.gst_rate, pi.total as item_total
        FROM purchase_orders po
        LEFT JOIN purchase_items pi ON po.id = pi.order_id
        ORDER BY po.date DESC, po.id DESC
    `;
    db.all(query, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// LOG A NEW PURCHASE VOUCHER (POST)
app.post('/api/purchase/orders', (req, res) => {
    const { bill_no, date, party_name, phone, address, total_taxable, total_tax, grand_total, items } = req.body;

    db.run(`INSERT INTO purchase_orders (bill_no, date, party_name, phone, address, total_taxable, total_tax, grand_total) VALUES (?,?,?,?,?,?,?,?)`,
        [bill_no, date, party_name, phone, address, total_taxable, total_tax, grand_total], function(err) {
            if (err) return res.status(400).json({ error: "Purchase Bill No. must be globally unique! Entry already exists." });
            const purchaseId = this.lastID;

            const stmt = db.prepare(`INSERT INTO purchase_items (purchase_id, item_name, rate, quantity, taxable_amount, gst_rate, total) VALUES (?,?,?,?,?,?,?)`);
            items.forEach(item => stmt.run(purchaseId, item.item_name, item.rate, item.quantity, item.taxable_amount, item.gst_rate, item.total));
            stmt.finalize();

            // CRITICAL: Purchases INCREASE core inventory balances (+ Stock)
            items.forEach(item => {
                db.run(`UPDATE items SET current_stock = current_stock + ? WHERE name = ?`, [item.quantity, item.item_name]);
            });

            res.json({ success: true });
    });
});

// EDIT EXISTING PURCHASE VOUCHER RECORD (PUT)
app.put('/api/purchase/orders/:id', (req, res) => {
    const { id } = req.params;
    const { bill_no, date, party_name, phone, address, total_taxable, total_tax, grand_total, items } = req.body;

    // 1. Rollback previous stock additions by deducting them out first
    db.all(`SELECT item_name, quantity FROM purchase_items WHERE purchase_id = ?`, [id], (err, oldItems) => {
        if (oldItems) {
            oldItems.forEach(oi => db.run(`UPDATE items SET current_stock = current_stock - ? WHERE name = ?`, [oi.quantity, oi.item_name]));
        }

        // 2. Wipe clean older relational line item dependencies mapping arrays
        db.run(`DELETE FROM purchase_items WHERE purchase_id = ?`, [id], () => {
            // 3. Apply modern configuration values to core ledger parent entry
            db.run(`UPDATE purchase_orders SET bill_no=?, date=?, party_name=?, phone=?, address=?, total_taxable=?, total_tax=?, grand_total=? WHERE id=?`,
                [bill_no, date, party_name, phone, address, total_taxable, total_tax, grand_total, id], (err) => {
                    if (err) return res.status(400).json({ error: err.message });

                    // 4. Append newborn parameters tracking rows array values
                    const stmt = db.prepare(`INSERT INTO purchase_items (purchase_id, item_name, rate, quantity, taxable_amount, gst_rate, total) VALUES (?,?,?,?,?,?,?)`);
                    items.forEach(item => stmt.run(id, item.item_name, item.rate, item.quantity, item.taxable_amount, item.gst_rate, item.total));
                    stmt.finalize();

                    // 5. Append addition levels to active storage balances (+ Stock)
                    items.forEach(item => db.run(`UPDATE items SET current_stock = current_stock + ? WHERE name = ?`, [item.quantity, item.item_name]));

                    res.json({ success: true });
            });
        });
    });
});


app.listen(PORT, () => console.log(`Comprehensive ERP Multi-Module Engine running on port ${PORT}`));


// ==========================================================================
// STORE REGISTRY MANAGEMENT CONTROLLER
// ==========================================================================

// Initialize a singular config row with your default credentials on startup
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS system_profile (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        shop_name TEXT DEFAULT 'SHRADDHA KRUSHI KENDRA',
        address TEXT DEFAULT 'At.Post. Sawad TQ. DIST. Hingoli',
        phone TEXT DEFAULT 'N/A',
        gstin TEXT DEFAULT 'URD'
    )`);

    db.run(`INSERT OR IGNORE INTO system_profile (id, shop_name, address, phone, gstin) 
            VALUES (1, 'SHRADDHA KRUSHI KENDRA', 'At.Post. Sawad TQ. DIST. Hingoli', 'N/A', 'URD')`);
});

// GET: Fetch live business identity to display on screen
app.get('/api/profile', (req, res) => {
    db.get(`SELECT * FROM system_profile WHERE id = 1`, (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(row);
    });
});

// POST: Save modified text elements back to the database
app.post('/api/profile/update', (req, res) => {
    const { shop_name, address, phone, gstin } = req.body;
    db.run(
        `UPDATE system_profile SET shop_name = ?, address = ?, phone = ?, gstin = ? WHERE id = 1`,
        [shop_name, address, phone, gstin],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ success: true });
        }
    );
});