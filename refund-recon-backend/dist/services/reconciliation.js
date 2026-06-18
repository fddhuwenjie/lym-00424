"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.importReconciliation = importReconciliation;
exports.getReconBatch = getReconBatch;
exports.listReconBatches = listReconBatches;
exports.getReconDetail = getReconDetail;
exports.markDiffProcessed = markDiffProcessed;
exports.getReconItems = getReconItems;
const uuid_1 = require("uuid");
const db_1 = require("../db");
const types_1 = require("../types");
function generateBatchNo() {
    const ts = Date.now().toString(36).toUpperCase();
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `RC${ts}${rand}`;
}
function addOperationLog(entityType, entityId, action, detail) {
    const db = (0, db_1.getDb)();
    db.prepare(`INSERT INTO operation_logs (entity_type, entity_id, action, detail) VALUES (?, ?, ?, ?)`).run(entityType, entityId, action, detail);
}
function importReconciliation(req) {
    const db = (0, db_1.getDb)();
    const batchId = (0, uuid_1.v4)();
    const batchNo = generateBatchNo();
    const now = new Date().toISOString();
    const transaction = db.transaction(() => {
        db.prepare(`INSERT INTO recon_batches (id, batch_no, status, total_count, matched_count, diff_count, imported_at)
       VALUES (?, ?, ?, ?, 0, 0, ?)`).run(batchId, batchNo, types_1.ReconBatchStatus.PROCESSING, req.items.length, now);
        addOperationLog('recon_batch', batchId, 'IMPORT', `导入对账批次 ${batchNo}，共 ${req.items.length} 条记录`);
        let matchedCount = 0;
        let diffCount = 0;
        for (const item of req.items) {
            const itemId = (0, uuid_1.v4)();
            const order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(item.order_no);
            let itemStatus;
            let diffReason = null;
            let orderAmount = null;
            if (!order) {
                itemStatus = types_1.ReconItemStatus.MISSING_ORDER;
                diffReason = '系统中不存在该订单';
                diffCount++;
            }
            else {
                orderAmount = order.amount;
                const amountDiff = Math.abs(order.amount - item.payment_amount);
                if (amountDiff < 0.01) {
                    itemStatus = types_1.ReconItemStatus.MATCHED;
                    matchedCount++;
                }
                else {
                    itemStatus = types_1.ReconItemStatus.MISMATCH_AMOUNT;
                    diffReason = `金额不一致: 订单 ${order.amount} vs 支付 ${item.payment_amount}，差异 ${amountDiff}`;
                    diffCount++;
                }
            }
            const existingItems = db
                .prepare('SELECT id FROM recon_items WHERE batch_id = ? AND order_no = ?')
                .all(batchId, item.order_no);
            if (existingItems.length > 0) {
                itemStatus = types_1.ReconItemStatus.DUPLICATE;
                diffReason = '同一批次中存在重复订单号';
                diffCount++;
                matchedCount = Math.max(0, matchedCount - 1);
            }
            db.prepare(`INSERT INTO recon_items (id, batch_id, order_no, order_amount, payment_amount, status, diff_reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(itemId, batchId, item.order_no, orderAmount, item.payment_amount, itemStatus, diffReason, now);
            if (itemStatus !== types_1.ReconItemStatus.MATCHED) {
                addOperationLog('recon_item', itemId, 'DIFF', diffReason || '');
            }
        }
        const paymentOrderNos = new Set(req.items.map((i) => i.order_no));
        const allOrders = db.prepare('SELECT order_no FROM orders').all();
        for (const order of allOrders) {
            if (!paymentOrderNos.has(order.order_no)) {
                const itemId = (0, uuid_1.v4)();
                diffCount++;
                db.prepare(`INSERT INTO recon_items (id, batch_id, order_no, order_amount, payment_amount, status, diff_reason, created_at)
           VALUES (?, ?, ?, NULL, NULL, ?, ?, ?)`).run(itemId, batchId, order.order_no, types_1.ReconItemStatus.MISSING_PAYMENT, '订单存在但无对应支付记录', now);
                addOperationLog('recon_item', itemId, 'DIFF', '订单存在但无对应支付记录');
            }
        }
        db.prepare(`UPDATE recon_batches SET matched_count = ?, diff_count = ?, status = ?, completed_at = ? WHERE id = ?`).run(matchedCount, diffCount, types_1.ReconBatchStatus.COMPLETED, new Date().toISOString(), batchId);
        addOperationLog('recon_batch', batchId, 'COMPLETE', `对账完成: 匹配 ${matchedCount}，差异 ${diffCount}`);
    });
    transaction();
    return db.prepare('SELECT * FROM recon_batches WHERE id = ?').get(batchId);
}
function getReconBatch(batchId) {
    const db = (0, db_1.getDb)();
    const batch = db.prepare('SELECT * FROM recon_batches WHERE id = ?').get(batchId);
    if (!batch) {
        throw new Error('BATCH_NOT_FOUND:对账批次不存在');
    }
    return batch;
}
function listReconBatches() {
    const db = (0, db_1.getDb)();
    return db.prepare('SELECT * FROM recon_batches ORDER BY imported_at DESC').all();
}
function getReconDetail(batchId) {
    const db = (0, db_1.getDb)();
    const batch = db.prepare('SELECT * FROM recon_batches WHERE id = ?').get(batchId);
    if (!batch) {
        throw new Error('BATCH_NOT_FOUND:对账批次不存在');
    }
    const items = db
        .prepare('SELECT * FROM recon_items WHERE batch_id = ? ORDER BY created_at ASC')
        .all(batchId);
    const diffs = [];
    for (const item of items) {
        if (item.status !== types_1.ReconItemStatus.MATCHED) {
            let order;
            if (item.order_no) {
                order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(item.order_no);
            }
            diffs.push({ item, order });
        }
    }
    const operation_logs = db
        .prepare(`SELECT * FROM operation_logs WHERE entity_type IN ('recon_batch', 'recon_item') AND entity_id IN (
        SELECT id FROM (
          SELECT ? AS id
          UNION ALL
          SELECT id FROM recon_items WHERE batch_id = ?
        )
      ) ORDER BY created_at ASC`)
        .all(batchId, batchId);
    return { batch, diffs, operation_logs };
}
function markDiffProcessed(itemId) {
    const db = (0, db_1.getDb)();
    const item = db.prepare('SELECT * FROM recon_items WHERE id = ?').get(itemId);
    if (!item) {
        throw new Error('ITEM_NOT_FOUND:对账项不存在');
    }
    if (item.processed) {
        throw new Error('ALREADY_PROCESSED:该差异项已处理');
    }
    db.prepare('UPDATE recon_items SET processed = 1 WHERE id = ?').run(itemId);
    addOperationLog('recon_item', itemId, 'MARK_PROCESSED', `差异项 ${item.order_no} 已标记为已处理`);
    return db.prepare('SELECT * FROM recon_items WHERE id = ?').get(itemId);
}
function getReconItems(batchId, status) {
    const db = (0, db_1.getDb)();
    if (status) {
        return db
            .prepare('SELECT * FROM recon_items WHERE batch_id = ? AND status = ? ORDER BY created_at ASC')
            .all(batchId, status);
    }
    return db
        .prepare('SELECT * FROM recon_items WHERE batch_id = ? ORDER BY created_at ASC')
        .all(batchId);
}
//# sourceMappingURL=reconciliation.js.map