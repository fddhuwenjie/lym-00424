"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportRefundsCsv = exportRefundsCsv;
exports.exportReconDiffCsv = exportReconDiffCsv;
exports.listExportRecords = listExportRecords;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const db_1 = require("../db");
const EXPORT_DIR = path_1.default.resolve(process.cwd(), 'data', 'exports');
function ensureExportDir() {
    if (!fs_1.default.existsSync(EXPORT_DIR)) {
        fs_1.default.mkdirSync(EXPORT_DIR, { recursive: true });
    }
}
function escapeCsvField(value) {
    const str = String(value ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}
function toCsvRow(fields) {
    return fields.map(escapeCsvField).join(',');
}
function exportRefundsCsv(status) {
    const db = (0, db_1.getDb)();
    ensureExportDir();
    let refunds;
    if (status) {
        refunds = db.prepare('SELECT * FROM refunds WHERE status = ? ORDER BY created_at DESC').all(status);
    }
    else {
        refunds = db.prepare('SELECT * FROM refunds ORDER BY created_at DESC').all();
    }
    const header = toCsvRow(['退款单号', '订单ID', '金额', '原因', '状态', '驳回原因', '创建时间', '更新时间']);
    const rows = refunds.map((r) => toCsvRow([r.refund_no, r.order_id, r.amount, r.reason, r.status, r.reject_reason || '', r.created_at, r.updated_at]));
    const csv = [header, ...rows].join('\n');
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `refunds${status ? `_${status}` : ''}_${ts}.csv`;
    const filePath = path_1.default.join(EXPORT_DIR, fileName);
    fs_1.default.writeFileSync(filePath, '\uFEFF' + csv, 'utf-8');
    db.prepare(`INSERT INTO export_records (type, file_path, row_count) VALUES (?, ?, ?)`).run('refund', filePath, refunds.length);
    return { filePath, rowCount: refunds.length };
}
function exportReconDiffCsv(batchId) {
    const db = (0, db_1.getDb)();
    ensureExportDir();
    const batch = db.prepare('SELECT * FROM recon_batches WHERE id = ?').get(batchId);
    if (!batch) {
        throw new Error('BATCH_NOT_FOUND:对账批次不存在');
    }
    const items = db
        .prepare('SELECT * FROM recon_items WHERE batch_id = ? AND status != ? ORDER BY created_at ASC')
        .all(batchId, 'matched');
    const header = toCsvRow(['订单号', '订单金额', '支付金额', '差异状态', '差异原因', '是否已处理', '创建时间']);
    const rows = items.map((item) => toCsvRow([
        item.order_no,
        item.order_amount ?? '',
        item.payment_amount ?? '',
        item.status,
        item.diff_reason || '',
        item.processed ? '是' : '否',
        item.created_at,
    ]));
    const csv = [header, ...rows].join('\n');
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `recon_diff_${batch.batch_no}_${ts}.csv`;
    const filePath = path_1.default.join(EXPORT_DIR, fileName);
    fs_1.default.writeFileSync(filePath, '\uFEFF' + csv, 'utf-8');
    db.prepare(`INSERT INTO export_records (type, batch_id, file_path, row_count) VALUES (?, ?, ?, ?)`).run('recon', batchId, filePath, items.length);
    return { filePath, rowCount: items.length };
}
function listExportRecords() {
    const db = (0, db_1.getDb)();
    return db.prepare('SELECT * FROM export_records ORDER BY created_at DESC').all();
}
//# sourceMappingURL=export.js.map