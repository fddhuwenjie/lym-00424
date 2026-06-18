"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDb = getDb;
exports.initDb = initDb;
exports.closeDb = closeDb;
const better_sqlite3_1 = __importDefault(require("better-sqlite3"));
const path_1 = __importDefault(require("path"));
const DB_PATH = path_1.default.resolve(process.cwd(), 'data', 'refund_recon.db');
let db;
function getDb() {
    if (!db) {
        throw new Error('Database not initialized. Call initDb() first.');
    }
    return db;
}
function columnExists(tableName, columnName) {
    const rows = db.prepare(`PRAGMA table_info(${tableName})`).all();
    return rows.some((r) => r.name === columnName);
}
function addColumnIfNotExists(tableName, columnName, columnDef) {
    if (!columnExists(tableName, columnName)) {
        db.prepare(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`).run();
    }
}
function initDb() {
    db = new better_sqlite3_1.default(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      order_no TEXT UNIQUE NOT NULL,
      amount REAL NOT NULL CHECK(amount >= 0),
      refunded_amount REAL NOT NULL DEFAULT 0 CHECK(refunded_amount >= 0),
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS refunds (
      id TEXT PRIMARY KEY,
      refund_no TEXT UNIQUE NOT NULL,
      order_id TEXT NOT NULL,
      amount REAL NOT NULL CHECK(amount > 0),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      reject_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id)
    );

    CREATE TABLE IF NOT EXISTS recon_batches (
      id TEXT PRIMARY KEY,
      batch_no TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'imported',
      total_count INTEGER NOT NULL DEFAULT 0,
      matched_count INTEGER NOT NULL DEFAULT 0,
      diff_count INTEGER NOT NULL DEFAULT 0,
      imported_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS recon_items (
      id TEXT PRIMARY KEY,
      batch_id TEXT NOT NULL,
      order_no TEXT NOT NULL,
      order_amount REAL,
      payment_amount REAL,
      status TEXT NOT NULL DEFAULT 'matched',
      diff_reason TEXT,
      processed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (batch_id) REFERENCES recon_batches(id)
    );

    CREATE TABLE IF NOT EXISTS operation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS export_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      batch_id TEXT,
      file_path TEXT NOT NULL,
      row_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
    addColumnIfNotExists('refunds', 'refund_batch_no', 'TEXT');
    addColumnIfNotExists('refunds', 'risk_level', "TEXT NOT NULL DEFAULT 'low'");
    addColumnIfNotExists('refunds', 'risk_reason', 'TEXT');
    addColumnIfNotExists('refunds', 'review_status', "TEXT NOT NULL DEFAULT 'not_required'");
    addColumnIfNotExists('refunds', 'reviewer', 'TEXT');
    addColumnIfNotExists('refunds', 'review_comment', 'TEXT');
    addColumnIfNotExists('refunds', 'reviewed_at', 'TEXT');
    addColumnIfNotExists('refunds', 'operator', 'TEXT');
    addColumnIfNotExists('refunds', 'batch_index', 'INTEGER NOT NULL DEFAULT 1');
    addColumnIfNotExists('recon_items', 'refund_amount', 'REAL');
    addColumnIfNotExists('recon_items', 'payment_refund_amount', 'REAL');
    addColumnIfNotExists('recon_items', 'process_note', 'TEXT');
    addColumnIfNotExists('recon_items', 'responsible_person', 'TEXT');
    addColumnIfNotExists('recon_items', 'close_status', "TEXT NOT NULL DEFAULT 'open'");
    addColumnIfNotExists('recon_items', 'closed_at', 'TEXT');
    addColumnIfNotExists('recon_items', 'closed_by', 'TEXT');
    addColumnIfNotExists('recon_items', 'updated_at', "TEXT NOT NULL DEFAULT (datetime('now'))");
    addColumnIfNotExists('operation_logs', 'operator', 'TEXT');
    addColumnIfNotExists('export_records', 'filters', 'TEXT');
    addColumnIfNotExists('export_records', 'generated_at', 'TEXT');
    db.exec(`
    CREATE TABLE IF NOT EXISTS refund_review_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      refund_id TEXT NOT NULL,
      refund_no TEXT NOT NULL,
      reviewer TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('approve', 'reject')),
      comment TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (refund_id) REFERENCES refunds(id)
    );
  `);
    db.exec(`
    CREATE INDEX IF NOT EXISTS idx_refunds_order_id ON refunds(order_id);
    CREATE INDEX IF NOT EXISTS idx_refunds_status ON refunds(status);
    CREATE INDEX IF NOT EXISTS idx_refunds_batch_no ON refunds(refund_batch_no);
    CREATE INDEX IF NOT EXISTS idx_refunds_review_status ON refunds(review_status);
    CREATE INDEX IF NOT EXISTS idx_recon_items_batch_id ON recon_items(batch_id);
    CREATE INDEX IF NOT EXISTS idx_recon_items_status ON recon_items(status);
    CREATE INDEX IF NOT EXISTS idx_recon_items_close_status ON recon_items(close_status);
    CREATE INDEX IF NOT EXISTS idx_operation_logs_entity ON operation_logs(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS idx_refund_reviews_refund_id ON refund_review_records(refund_id);
    CREATE INDEX IF NOT EXISTS idx_export_records_type ON export_records(type);
  `);
    return db;
}
function closeDb() {
    if (db) {
        db.close();
    }
}
//# sourceMappingURL=index.js.map