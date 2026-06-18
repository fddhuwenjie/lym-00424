"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.importReconciliation = importReconciliation;
exports.getReconBatch = getReconBatch;
exports.listReconBatches = listReconBatches;
exports.getReconDetail = getReconDetail;
exports.processDiff = processDiff;
exports.markDiffProcessed = markDiffProcessed;
exports.getReconItems = getReconItems;
exports.getItemLogs = getItemLogs;
const uuid_1 = require("uuid");
const db_1 = require("../db");
const types_1 = require("../types");
function generateBatchNo() {
    const ts = Date.now().toString(36).toUpperCase();
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `RC${ts}${rand}`;
}
function addOperationLog(entityType, entityId, action, detail, operator) {
    const db = (0, db_1.getDb)();
    db.prepare(`INSERT INTO operation_logs (entity_type, entity_id, action, detail, operator) VALUES (?, ?, ?, ?, ?)`).run(entityType, entityId, action, detail, operator || null);
}
function importReconciliation(req) {
    const db = (0, db_1.getDb)();
    const batchId = (0, uuid_1.v4)();
    const batchNo = generateBatchNo();
    const now = new Date().toISOString();
    const transaction = db.transaction(() => {
        db.prepare(`INSERT INTO recon_batches (id, batch_no, status, total_count, matched_count, diff_count, imported_at)
       VALUES (?, ?, ?, ?, 0, 0, ?)`).run(batchId, batchNo, types_1.ReconBatchStatus.PROCESSING, req.items.length, now);
        addOperationLog('recon_batch', batchId, 'IMPORT', `导入对账批次 ${batchNo}，共 ${req.items.length} 条支付记录`);
        let matchedCount = 0;
        let diffCount = 0;
        const processedOrderNos = new Set();
        for (const item of req.items) {
            const itemId = (0, uuid_1.v4)();
            const order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(item.order_no);
            let itemStatus;
            let diffReason = null;
            let orderAmount = null;
            let refundAmount = null;
            let paymentRefundAmount = item.payment_refund_amount;
            const existingInBatch = processedOrderNos.has(item.order_no);
            processedOrderNos.add(item.order_no);
            if (!order) {
                itemStatus = types_1.ReconItemStatus.MISSING_ORDER;
                diffReason = '系统中不存在该订单';
                diffCount++;
                if (paymentRefundAmount !== undefined && paymentRefundAmount > 0) {
                    itemStatus = types_1.ReconItemStatus.REFUND_PAID_NO_ORDER;
                    diffReason = `支付侧有退款 ${paymentRefundAmount} 但系统无对应订单和退款单`;
                }
            }
            else {
                orderAmount = order.amount;
                const completedRefunds = db
                    .prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM refunds 
             WHERE order_id = ? AND status = ?`)
                    .get(order.id, types_1.RefundStatus.COMPLETED);
                refundAmount = completedRefunds.total;
                const payRef = paymentRefundAmount ?? 0;
                const orderMatch = Math.abs(order.amount - item.payment_amount) < 0.01;
                if (existingInBatch) {
                    itemStatus = types_1.ReconItemStatus.DUPLICATE;
                    diffReason = '同一批次中存在重复订单号';
                    diffCount++;
                }
                else if (!orderMatch) {
                    itemStatus = types_1.ReconItemStatus.MISMATCH_AMOUNT;
                    diffReason = `订单支付金额不一致: 系统订单 ${order.amount} vs 支付侧 ${item.payment_amount}，差异 ${Math.abs(order.amount - item.payment_amount)}`;
                    diffCount++;
                }
                else if (refundAmount > 0 && payRef === 0) {
                    itemStatus = types_1.ReconItemStatus.REFUND_NOT_PAID;
                    diffReason = `系统已退款 ${refundAmount} 但支付侧无对应退款记录`;
                    diffCount++;
                }
                else if (refundAmount === 0 && payRef > 0) {
                    itemStatus = types_1.ReconItemStatus.REFUND_PAID_NO_ORDER;
                    diffReason = `支付侧已退款 ${payRef} 但系统无对应退款单`;
                    diffCount++;
                }
                else if (Math.abs(refundAmount - payRef) >= 0.01) {
                    itemStatus = types_1.ReconItemStatus.REFUND_AMOUNT_MISMATCH;
                    diffReason = `退款金额不一致: 系统退款 ${refundAmount} vs 支付侧退款 ${payRef}，差异 ${Math.abs(refundAmount - payRef)}`;
                    diffCount++;
                }
                else {
                    itemStatus = types_1.ReconItemStatus.MATCHED;
                    matchedCount++;
                }
            }
            db.prepare(`INSERT INTO recon_items (
          id, batch_id, order_no, order_amount, payment_amount, refund_amount,
          payment_refund_amount, status, diff_reason, processed, close_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`).run(itemId, batchId, item.order_no, orderAmount, item.payment_amount, refundAmount, paymentRefundAmount ?? null, itemStatus, diffReason, types_1.ReconDiffCloseStatus.OPEN, now, now);
            if (itemStatus !== types_1.ReconItemStatus.MATCHED) {
                addOperationLog('recon_item', itemId, 'DIFF_FOUND', diffReason || '');
            }
        }
        const allOrders = db.prepare('SELECT order_no FROM orders').all();
        for (const order of allOrders) {
            if (!processedOrderNos.has(order.order_no)) {
                const itemId = (0, uuid_1.v4)();
                const orderFull = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(order.order_no);
                const completedRefunds = db
                    .prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM refunds 
             WHERE order_id = ? AND status = ?`)
                    .get(orderFull.id, types_1.RefundStatus.COMPLETED);
                diffCount++;
                let status = types_1.ReconItemStatus.MISSING_PAYMENT;
                let reason = '订单存在但支付侧无对应记录';
                if (completedRefunds.total > 0) {
                    status = types_1.ReconItemStatus.REFUND_NOT_PAID;
                    reason = `系统已完成退款 ${completedRefunds.total} 但支付侧完全无该订单记录`;
                }
                db.prepare(`INSERT INTO recon_items (
            id, batch_id, order_no, order_amount, payment_amount, refund_amount,
            payment_refund_amount, status, diff_reason, processed, close_status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, NULL, ?, NULL, ?, ?, 0, ?, ?, ?)`).run(itemId, batchId, order.order_no, orderFull.amount, completedRefunds.total, status, reason, types_1.ReconDiffCloseStatus.OPEN, now, now);
                addOperationLog('recon_item', itemId, 'DIFF_FOUND', reason);
            }
        }
        db.prepare(`UPDATE recon_batches SET matched_count = ?, diff_count = ?, status = ?, completed_at = ? WHERE id = ?`).run(matchedCount, diffCount, types_1.ReconBatchStatus.COMPLETED, new Date().toISOString(), batchId);
        addOperationLog('recon_batch', batchId, 'COMPLETE', `对账完成: 支付记录匹配 ${matchedCount}，差异 ${diffCount}（含缺失支付记录）`);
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
            let refunds;
            if (item.order_no) {
                order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(item.order_no);
                if (order) {
                    refunds = db
                        .prepare('SELECT * FROM refunds WHERE order_id = ? ORDER BY created_at DESC')
                        .all(order.id);
                }
            }
            diffs.push({ item, order, refunds });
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
function processDiff(itemId, req) {
    const db = (0, db_1.getDb)();
    const item = db.prepare('SELECT * FROM recon_items WHERE id = ?').get(itemId);
    if (!item) {
        throw new Error('ITEM_NOT_FOUND:对账项不存在');
    }
    if (item.close_status === types_1.ReconDiffCloseStatus.CLOSED) {
        throw new Error('ALREADY_CLOSED:该差异项已关闭，不可再处理');
    }
    const now = new Date().toISOString();
    const updates = [];
    const params = [];
    if (req.process_note !== undefined) {
        updates.push('process_note = ?');
        params.push(req.process_note);
    }
    if (req.responsible_person !== undefined) {
        updates.push('responsible_person = ?');
        params.push(req.responsible_person);
    }
    if (req.close_status !== undefined) {
        updates.push('close_status = ?');
        params.push(req.close_status);
        if (req.close_status === types_1.ReconDiffCloseStatus.CLOSED) {
            updates.push('processed = 1');
            updates.push('closed_at = ?');
            params.push(now);
            updates.push('closed_by = ?');
            params.push(req.closed_by || null);
        }
    }
    updates.push('updated_at = ?');
    params.push(now);
    params.push(itemId);
    const transaction = db.transaction(() => {
        db.prepare(`UPDATE recon_items SET ${updates.join(', ')} WHERE id = ?`).run(...params);
        const actions = [];
        if (req.process_note)
            actions.push(`添加备注: ${req.process_note}`);
        if (req.responsible_person)
            actions.push(`责任人: ${req.responsible_person}`);
        if (req.close_status) {
            if (req.close_status === types_1.ReconDiffCloseStatus.CLOSED) {
                actions.push(`关闭差异（关闭人: ${req.closed_by || '未知'}）`);
            }
            else if (req.close_status === types_1.ReconDiffCloseStatus.IN_PROGRESS) {
                actions.push('标记为处理中');
            }
        }
        addOperationLog('recon_item', itemId, 'PROCESS', actions.join('; ') || '更新差异处理信息', req.closed_by);
    });
    transaction();
    return db.prepare('SELECT * FROM recon_items WHERE id = ?').get(itemId);
}
function markDiffProcessed(itemId) {
    return processDiff(itemId, {
        close_status: types_1.ReconDiffCloseStatus.CLOSED,
        closed_by: 'system',
    });
}
function getReconItems(batchId, status, closeStatus) {
    const db = (0, db_1.getDb)();
    if (status && closeStatus) {
        return db
            .prepare('SELECT * FROM recon_items WHERE batch_id = ? AND status = ? AND close_status = ? ORDER BY created_at ASC')
            .all(batchId, status, closeStatus);
    }
    if (status) {
        return db
            .prepare('SELECT * FROM recon_items WHERE batch_id = ? AND status = ? ORDER BY created_at ASC')
            .all(batchId, status);
    }
    if (closeStatus) {
        return db
            .prepare('SELECT * FROM recon_items WHERE batch_id = ? AND close_status = ? ORDER BY created_at ASC')
            .all(batchId, closeStatus);
    }
    return db
        .prepare('SELECT * FROM recon_items WHERE batch_id = ? ORDER BY created_at ASC')
        .all(batchId);
}
function getItemLogs(itemId) {
    const db = (0, db_1.getDb)();
    const item = db.prepare('SELECT id FROM recon_items WHERE id = ?').get(itemId);
    if (!item) {
        throw new Error('ITEM_NOT_FOUND:对账项不存在');
    }
    return db
        .prepare('SELECT * FROM operation_logs WHERE entity_type = ? AND entity_id = ? ORDER BY created_at ASC')
        .all('recon_item', itemId);
}
//# sourceMappingURL=reconciliation.js.map