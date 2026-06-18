"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hasUnprocessedDiff = hasUnprocessedDiff;
exports.createRefund = createRefund;
exports.secondaryReview = secondaryReview;
exports.approveRefund = approveRefund;
exports.rejectRefund = rejectRefund;
exports.resubmitRefund = resubmitRefund;
exports.getRefund = getRefund;
exports.getRefundReviews = getRefundReviews;
exports.listRefundsByOrder = listRefundsByOrder;
exports.getOrderRefundSummary = getOrderRefundSummary;
exports.listAllRefunds = listAllRefunds;
exports.listPendingReviews = listPendingReviews;
exports.getRefundLogs = getRefundLogs;
exports.createOrder = createOrder;
exports.getOrder = getOrder;
exports.getOrderByNo = getOrderByNo;
exports.listAllOrders = listAllOrders;
const uuid_1 = require("uuid");
const db_1 = require("../db");
const types_1 = require("../types");
const HIGH_AMOUNT_THRESHOLD = 5000;
const MEDIUM_AMOUNT_THRESHOLD = 1000;
const SHORT_WINDOW_HOURS = 24;
const SHORT_WINDOW_MAX_REFUNDS = 3;
const RATIO_THRESHOLD = 0.5;
function generateRefundNo() {
    const ts = Date.now().toString(36).toUpperCase();
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `RF${ts}${rand}`;
}
function generateBatchNo(orderId) {
    const ts = Date.now().toString(36).toUpperCase();
    const orderSuffix = orderId.substring(0, 4).toUpperCase();
    return `RB${orderSuffix}${ts}`;
}
function addOperationLog(entityType, entityId, action, detail, operator) {
    const db = (0, db_1.getDb)();
    db.prepare(`INSERT INTO operation_logs (entity_type, entity_id, action, detail, operator) VALUES (?, ?, ?, ?, ?)`).run(entityType, entityId, action, detail, operator || null);
}
function hasUnprocessedDiff(orderNo) {
    const db = (0, db_1.getDb)();
    const count = db
        .prepare(`SELECT COUNT(*) as cnt FROM recon_items 
       WHERE order_no = ? AND status != ? AND close_status != ?`)
        .get(orderNo, types_1.ReconItemStatus.MATCHED, types_1.ReconDiffCloseStatus.CLOSED);
    return count.cnt > 0;
}
function evaluateRisk(order, refundAmount, recentRefundCount) {
    const reasons = [];
    let level = types_1.RiskLevel.LOW;
    if (refundAmount >= HIGH_AMOUNT_THRESHOLD) {
        level = types_1.RiskLevel.HIGH;
        reasons.push(`单笔退款金额 ${refundAmount} 超过高风险阈值 ${HIGH_AMOUNT_THRESHOLD}`);
    }
    else if (refundAmount >= MEDIUM_AMOUNT_THRESHOLD) {
        if (level === types_1.RiskLevel.LOW)
            level = types_1.RiskLevel.MEDIUM;
        reasons.push(`单笔退款金额 ${refundAmount} 超过中风险阈值 ${MEDIUM_AMOUNT_THRESHOLD}`);
    }
    const ratio = refundAmount / order.amount;
    if (ratio > RATIO_THRESHOLD) {
        if (level === types_1.RiskLevel.LOW)
            level = types_1.RiskLevel.MEDIUM;
        reasons.push(`退款金额占订单金额比例 ${(ratio * 100).toFixed(1)}% 超过阈值 ${RATIO_THRESHOLD * 100}%`);
    }
    if (recentRefundCount >= SHORT_WINDOW_MAX_REFUNDS) {
        level = types_1.RiskLevel.HIGH;
        reasons.push(`${SHORT_WINDOW_HOURS}小时内退款次数 ${recentRefundCount} 超过阈值 ${SHORT_WINDOW_MAX_REFUNDS}`);
    }
    if (hasUnprocessedDiff(order.order_no)) {
        if (level === types_1.RiskLevel.LOW)
            level = types_1.RiskLevel.MEDIUM;
        reasons.push('该订单存在未处理的对账差异');
    }
    const needsReview = level !== types_1.RiskLevel.LOW;
    return { level, reason: reasons.join('; ') || '无特殊风险', needsReview };
}
function getRecentRefundCount(orderId) {
    const db = (0, db_1.getDb)();
    const cutoff = new Date(Date.now() - SHORT_WINDOW_HOURS * 60 * 60 * 1000).toISOString();
    const result = db
        .prepare(`SELECT COUNT(*) as cnt FROM refunds 
       WHERE order_id = ? AND created_at >= ? AND status != ?`)
        .get(orderId, cutoff, types_1.RefundStatus.CANCELLED);
    return result.cnt;
}
function getNextBatchIndex(orderId, db = (0, db_1.getDb)()) {
    const result = db
        .prepare(`SELECT COALESCE(MAX(batch_index), 0) + 1 as next_idx FROM refunds WHERE order_id = ?`)
        .get(orderId);
    return result.next_idx;
}
function createRefund(req) {
    const db = (0, db_1.getDb)();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.order_id);
    if (!order) {
        throw new Error('ORDER_NOT_FOUND:订单不存在');
    }
    if (order.status === types_1.OrderStatus.CLOSED) {
        throw new Error('ORDER_CLOSED:已关闭订单不可退款');
    }
    if (order.status === types_1.OrderStatus.CANCELLED) {
        throw new Error('ORDER_CANCELLED:已取消订单不可退款');
    }
    if (req.amount <= 0) {
        throw new Error('INVALID_AMOUNT:退款金额必须大于0');
    }
    const maxRefundable = order.amount - order.refunded_amount;
    if (req.amount > maxRefundable) {
        throw new Error(`AMOUNT_EXCEEDED:退款金额超限，订单金额 ${order.amount}，已退 ${order.refunded_amount}，最大可退金额为 ${maxRefundable}`);
    }
    const existingPending = db
        .prepare(`SELECT * FROM refunds 
       WHERE order_id = ? AND status IN ('pending', 'resubmitted', 'pending_review')`)
        .all(req.order_id);
    let initialStatus;
    let reviewStatus;
    let reviewer;
    let reviewComment;
    let reviewedAt;
    if (existingPending.length > 0) {
        initialStatus = types_1.RefundStatus.PENDING_REVIEW;
        reviewStatus = types_1.ReviewStatus.PENDING;
    }
    else {
        const recentCount = getRecentRefundCount(req.order_id);
        const risk = evaluateRisk(order, req.amount, recentCount);
        if (risk.needsReview) {
            initialStatus = types_1.RefundStatus.PENDING_REVIEW;
            reviewStatus = types_1.ReviewStatus.PENDING;
        }
        else {
            initialStatus = types_1.RefundStatus.PENDING;
            reviewStatus = types_1.ReviewStatus.NOT_REQUIRED;
        }
        const id = (0, uuid_1.v4)();
        const refundNo = generateRefundNo();
        const now = new Date().toISOString();
        const batchIndex = getNextBatchIndex(req.order_id, db);
        const batchNo = `${generateBatchNo(req.order_id)}-${batchIndex}`;
        const transaction = db.transaction(() => {
            db.prepare(`INSERT INTO refunds (
          id, refund_no, refund_batch_no, order_id, amount, reason, status,
          reject_reason, risk_level, risk_reason, review_status, reviewer,
          review_comment, reviewed_at, operator, batch_index, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, refundNo, batchNo, req.order_id, req.amount, req.reason, initialStatus, null, risk.level, risk.reason, reviewStatus, reviewer || null, reviewComment || null, reviewedAt || null, req.operator || null, batchIndex, now, now);
            const logDetail = existingPending.length > 0
                ? `创建退款单 ${refundNo}（批次 ${batchIndex}），金额 ${req.amount}，因存在待处理退款进入二级复核`
                : `创建退款单 ${refundNo}（批次 ${batchIndex}），金额 ${req.amount}，风险等级 ${risk.level}${risk.reason !== '无特殊风险' ? `，原因: ${risk.reason}` : ''}${initialStatus === types_1.RefundStatus.PENDING_REVIEW ? '，需二级复核' : ''}`;
            addOperationLog('refund', id, 'CREATE', logDetail, req.operator);
        });
        transaction();
        return db.prepare('SELECT * FROM refunds WHERE id = ?').get(id);
    }
    const risk = evaluateRisk(order, req.amount, getRecentRefundCount(req.order_id));
    reviewStatus = types_1.ReviewStatus.PENDING;
    initialStatus = types_1.RefundStatus.PENDING_REVIEW;
    const id = (0, uuid_1.v4)();
    const refundNo = generateRefundNo();
    const now = new Date().toISOString();
    const batchIndex = getNextBatchIndex(req.order_id, db);
    const batchNo = `${generateBatchNo(req.order_id)}-${batchIndex}`;
    const transaction = db.transaction(() => {
        db.prepare(`INSERT INTO refunds (
        id, refund_no, refund_batch_no, order_id, amount, reason, status,
        reject_reason, risk_level, risk_reason, review_status, reviewer,
        review_comment, reviewed_at, operator, batch_index, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, refundNo, batchNo, req.order_id, req.amount, req.reason, initialStatus, null, risk.level, `存在待处理退款单; ${risk.reason}`, reviewStatus, null, null, null, req.operator || null, batchIndex, now, now);
        addOperationLog('refund', id, 'CREATE', `创建退款单 ${refundNo}（批次 ${batchIndex}），金额 ${req.amount}，因订单存在 ${existingPending.length} 个待处理退款单强制进入二级复核，风险等级 ${risk.level}`, req.operator);
    });
    transaction();
    return db.prepare('SELECT * FROM refunds WHERE id = ?').get(id);
}
function secondaryReview(refundId, action, reviewer, comment) {
    const db = (0, db_1.getDb)();
    const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
    if (!refund) {
        throw new Error('REFUND_NOT_FOUND:退款单不存在');
    }
    if (refund.review_status !== types_1.ReviewStatus.PENDING) {
        throw new Error(`INVALID_STATUS:当前审核状态 ${refund.review_status} 不可执行二级审核，仅限 pending`);
    }
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id);
    const now = new Date().toISOString();
    const transaction = db.transaction(() => {
        if (action === 'approve') {
            db.prepare(`UPDATE refunds 
         SET review_status = ?, reviewer = ?, review_comment = ?, reviewed_at = ?,
             status = ?, updated_at = ?
         WHERE id = ?`).run(types_1.ReviewStatus.APPROVED, reviewer, comment || null, now, types_1.RefundStatus.PENDING, now, refundId);
            db.prepare(`INSERT INTO refund_review_records (refund_id, refund_no, reviewer, action, comment)
         VALUES (?, ?, ?, 'approve', ?)`).run(refundId, refund.refund_no, reviewer, comment || null);
            addOperationLog('refund', refundId, 'SECONDARY_APPROVE', `二级审核通过，审核人: ${reviewer}${comment ? `，意见: ${comment}` : ''}`, reviewer);
        }
        else {
            db.prepare(`UPDATE refunds 
         SET review_status = ?, reviewer = ?, review_comment = ?, reviewed_at = ?,
             status = ?, updated_at = ?
         WHERE id = ?`).run(types_1.ReviewStatus.REJECTED, reviewer, comment || null, now, types_1.RefundStatus.REVIEW_REJECTED, now, refundId);
            db.prepare(`INSERT INTO refund_review_records (refund_id, refund_no, reviewer, action, comment)
         VALUES (?, ?, ?, 'reject', ?)`).run(refundId, refund.refund_no, reviewer, comment || null);
            addOperationLog('refund', refundId, 'SECONDARY_REJECT', `二级审核驳回，审核人: ${reviewer}，原因: ${comment || '未填写'}`, reviewer);
        }
    });
    transaction();
    return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
}
function approveRefund(refundId, operator) {
    const db = (0, db_1.getDb)();
    const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
    if (!refund) {
        throw new Error('REFUND_NOT_FOUND:退款单不存在');
    }
    if (refund.review_status === types_1.ReviewStatus.PENDING) {
        throw new Error(`NEEDS_SECONDARY_REVIEW:该退款单需先完成二级审核，当前状态: ${refund.review_status}`);
    }
    if (refund.status !== types_1.RefundStatus.PENDING && refund.status !== types_1.RefundStatus.RESUBMITTED) {
        throw new Error(`INVALID_STATUS:当前状态 ${refund.status} 不可审核通过，仅限 pending/resubmitted`);
    }
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id);
    const maxRefundable = order.amount - order.refunded_amount;
    if (refund.amount > maxRefundable) {
        throw new Error(`AMOUNT_EXCEEDED:退款金额超限，订单金额 ${order.amount}，已退 ${order.refunded_amount}，当前最大可退金额为 ${maxRefundable}`);
    }
    const now = new Date().toISOString();
    const transaction = db.transaction(() => {
        db.prepare(`UPDATE refunds SET status = ?, updated_at = ? WHERE id = ?`).run(types_1.RefundStatus.COMPLETED, now, refundId);
        db.prepare(`UPDATE orders SET refunded_amount = refunded_amount + ?, updated_at = ? WHERE id = ?`).run(refund.amount, now, refund.order_id);
        const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id);
        if (updatedOrder.refunded_amount >= updatedOrder.amount - 0.001) {
            db.prepare(`UPDATE orders SET status = ?, updated_at = ? WHERE id = ?`).run(types_1.OrderStatus.CLOSED, now, refund.order_id);
            addOperationLog('refund', refundId, 'ORDER_CLOSED', `订单 ${order.order_no} 因退款完成已自动关闭`, operator);
        }
        addOperationLog('refund', refundId, 'APPROVE', `退款单 ${refund.refund_no}（批次 ${refund.batch_index}）审核通过并完成退款，金额 ${refund.amount}，累计退款 ${order.refunded_amount + refund.amount}`, operator);
    });
    transaction();
    return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
}
function rejectRefund(refundId, rejectReason, operator) {
    const db = (0, db_1.getDb)();
    const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
    if (!refund) {
        throw new Error('REFUND_NOT_FOUND:退款单不存在');
    }
    if (refund.status !== types_1.RefundStatus.PENDING && refund.status !== types_1.RefundStatus.RESUBMITTED) {
        throw new Error(`INVALID_STATUS:当前状态 ${refund.status} 不可驳回，仅限 pending/resubmitted`);
    }
    const now = new Date().toISOString();
    const transaction = db.transaction(() => {
        db.prepare(`UPDATE refunds SET status = ?, reject_reason = ?, updated_at = ? WHERE id = ?`).run(types_1.RefundStatus.REJECTED, rejectReason, now, refundId);
        addOperationLog('refund', refundId, 'REJECT', `退款单 ${refund.refund_no}（批次 ${refund.batch_index}）已驳回，原因: ${rejectReason}`, operator);
    });
    transaction();
    return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
}
function resubmitRefund(refundId, reason, operator) {
    const db = (0, db_1.getDb)();
    const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
    if (!refund) {
        throw new Error('REFUND_NOT_FOUND:退款单不存在');
    }
    if (refund.status !== types_1.RefundStatus.REJECTED && refund.status !== types_1.RefundStatus.REVIEW_REJECTED) {
        throw new Error(`INVALID_STATUS:当前状态 ${refund.status} 不可重新提交，仅限 rejected / review_rejected`);
    }
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id);
    if (order.status === types_1.OrderStatus.CLOSED || order.status === types_1.OrderStatus.CANCELLED) {
        throw new Error('ORDER_CLOSED:订单已关闭或取消，不可重新提交退款');
    }
    const maxRefundable = order.amount - order.refunded_amount;
    if (refund.amount > maxRefundable) {
        throw new Error(`AMOUNT_EXCEEDED:退款金额超限，订单金额 ${order.amount}，已退 ${order.refunded_amount}，当前最大可退金额为 ${maxRefundable}`);
    }
    const now = new Date().toISOString();
    const existingPending = db
        .prepare(`SELECT COUNT(*) as cnt FROM refunds 
       WHERE order_id = ? AND id != ? AND status IN ('pending', 'resubmitted', 'pending_review')`)
        .get(refund.order_id, refundId);
    const transaction = db.transaction(() => {
        if (existingPending.cnt > 0 || refund.risk_level !== types_1.RiskLevel.LOW) {
            db.prepare(`UPDATE refunds SET status = ?, reason = ?, reject_reason = NULL, review_status = ?, updated_at = ? WHERE id = ?`).run(types_1.RefundStatus.PENDING_REVIEW, reason, types_1.ReviewStatus.PENDING, now, refundId);
            addOperationLog('refund', refundId, 'RESUBMIT', `退款单 ${refund.refund_no} 重新提交并进入二级复核，原因: ${reason}`, operator);
        }
        else {
            db.prepare(`UPDATE refunds SET status = ?, reason = ?, reject_reason = NULL, updated_at = ? WHERE id = ?`).run(types_1.RefundStatus.RESUBMITTED, reason, now, refundId);
            addOperationLog('refund', refundId, 'RESUBMIT', `退款单 ${refund.refund_no} 重新提交，原因: ${reason}`, operator);
        }
    });
    transaction();
    return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
}
function getRefund(refundId) {
    const db = (0, db_1.getDb)();
    const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
    if (!refund) {
        throw new Error('REFUND_NOT_FOUND:退款单不存在');
    }
    return refund;
}
function getRefundReviews(refundId) {
    const db = (0, db_1.getDb)();
    return db
        .prepare('SELECT * FROM refund_review_records WHERE refund_id = ? ORDER BY created_at ASC')
        .all(refundId);
}
function listRefundsByOrder(orderId) {
    const db = (0, db_1.getDb)();
    return db
        .prepare('SELECT * FROM refunds WHERE order_id = ? ORDER BY batch_index ASC, created_at DESC')
        .all(orderId);
}
function getOrderRefundSummary(orderId) {
    const db = (0, db_1.getDb)();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) {
        throw new Error('ORDER_NOT_FOUND:订单不存在');
    }
    const refunds = listRefundsByOrder(orderId);
    const pending = refunds.filter((r) => r.status === types_1.RefundStatus.PENDING ||
        r.status === types_1.RefundStatus.RESUBMITTED ||
        r.status === types_1.RefundStatus.PENDING_REVIEW);
    return {
        order,
        refunds,
        total_refunded: order.refunded_amount,
        max_refundable: order.amount - order.refunded_amount,
        has_pending: pending.length > 0,
        pending_count: pending.length,
    };
}
function listAllRefunds(status, reviewStatus) {
    const db = (0, db_1.getDb)();
    if (status && reviewStatus) {
        return db
            .prepare('SELECT * FROM refunds WHERE status = ? AND review_status = ? ORDER BY created_at DESC')
            .all(status, reviewStatus);
    }
    if (status) {
        return db
            .prepare('SELECT * FROM refunds WHERE status = ? ORDER BY created_at DESC')
            .all(status);
    }
    if (reviewStatus) {
        return db
            .prepare('SELECT * FROM refunds WHERE review_status = ? ORDER BY created_at DESC')
            .all(reviewStatus);
    }
    return db.prepare('SELECT * FROM refunds ORDER BY created_at DESC').all();
}
function listPendingReviews() {
    const db = (0, db_1.getDb)();
    return db
        .prepare("SELECT * FROM refunds WHERE review_status = 'pending' ORDER BY created_at ASC")
        .all();
}
function getRefundLogs(refundId) {
    const db = (0, db_1.getDb)();
    return db
        .prepare('SELECT * FROM operation_logs WHERE entity_type = ? AND entity_id = ? ORDER BY created_at ASC')
        .all('refund', refundId);
}
function createOrder(orderNo, amount, status = types_1.OrderStatus.PAID) {
    const db = (0, db_1.getDb)();
    const id = (0, uuid_1.v4)();
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO orders (id, order_no, amount, refunded_amount, status, created_at, updated_at)
     VALUES (?, ?, ?, 0, ?, ?, ?)`).run(id, orderNo, amount, status, now, now);
    return db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
}
function getOrder(orderId) {
    const db = (0, db_1.getDb)();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) {
        throw new Error('ORDER_NOT_FOUND:订单不存在');
    }
    return order;
}
function getOrderByNo(orderNo) {
    const db = (0, db_1.getDb)();
    const order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(orderNo);
    if (!order) {
        throw new Error('ORDER_NOT_FOUND:订单不存在');
    }
    return order;
}
function listAllOrders() {
    const db = (0, db_1.getDb)();
    return db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all();
}
//# sourceMappingURL=refund.js.map