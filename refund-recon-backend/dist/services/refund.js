"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createRefund = createRefund;
exports.approveRefund = approveRefund;
exports.rejectRefund = rejectRefund;
exports.resubmitRefund = resubmitRefund;
exports.getRefund = getRefund;
exports.listRefundsByOrder = listRefundsByOrder;
exports.listAllRefunds = listAllRefunds;
exports.getRefundLogs = getRefundLogs;
exports.createOrder = createOrder;
exports.getOrder = getOrder;
exports.getOrderByNo = getOrderByNo;
exports.listAllOrders = listAllOrders;
const uuid_1 = require("uuid");
const db_1 = require("../db");
const types_1 = require("../types");
function generateRefundNo() {
    const ts = Date.now().toString(36).toUpperCase();
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `RF${ts}${rand}`;
}
function addOperationLog(entityType, entityId, action, detail) {
    const db = (0, db_1.getDb)();
    db.prepare(`INSERT INTO operation_logs (entity_type, entity_id, action, detail) VALUES (?, ?, ?, ?)`).run(entityType, entityId, action, detail);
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
    const existingPending = db
        .prepare(`SELECT * FROM refunds WHERE order_id = ? AND status IN ('pending', 'resubmitted')`)
        .all(req.order_id);
    if (existingPending.length > 0) {
        throw new Error('DUPLICATE_REFUND:该订单已有待审核的退款单，不可重复提交');
    }
    const maxRefundable = order.amount - order.refunded_amount;
    if (req.amount > maxRefundable) {
        throw new Error(`AMOUNT_EXCEEDED:退款金额超限，最大可退金额为 ${maxRefundable}`);
    }
    if (req.amount <= 0) {
        throw new Error('INVALID_AMOUNT:退款金额必须大于0');
    }
    const id = (0, uuid_1.v4)();
    const refundNo = generateRefundNo();
    const now = new Date().toISOString();
    const transaction = db.transaction(() => {
        db.prepare(`INSERT INTO refunds (id, refund_no, order_id, amount, reason, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, refundNo, req.order_id, req.amount, req.reason, types_1.RefundStatus.PENDING, now, now);
        addOperationLog('refund', id, 'CREATE', `创建退款单 ${refundNo}，金额 ${req.amount}`);
    });
    transaction();
    return db.prepare('SELECT * FROM refunds WHERE id = ?').get(id);
}
function approveRefund(refundId) {
    const db = (0, db_1.getDb)();
    const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
    if (!refund) {
        throw new Error('REFUND_NOT_FOUND:退款单不存在');
    }
    if (refund.status !== types_1.RefundStatus.PENDING && refund.status !== types_1.RefundStatus.RESUBMITTED) {
        throw new Error(`INVALID_STATUS:当前状态 ${refund.status} 不可审核通过，仅限 pending/resubmitted`);
    }
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id);
    const maxRefundable = order.amount - order.refunded_amount;
    if (refund.amount > maxRefundable) {
        throw new Error(`AMOUNT_EXCEEDED:退款金额超限，当前最大可退金额为 ${maxRefundable}`);
    }
    const now = new Date().toISOString();
    const transaction = db.transaction(() => {
        db.prepare(`UPDATE refunds SET status = ?, updated_at = ? WHERE id = ?`).run(types_1.RefundStatus.COMPLETED, now, refundId);
        db.prepare(`UPDATE orders SET refunded_amount = refunded_amount + ?, updated_at = ? WHERE id = ?`).run(refund.amount, now, refund.order_id);
        const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id);
        if (updatedOrder.refunded_amount >= updatedOrder.amount) {
            db.prepare(`UPDATE orders SET status = ?, updated_at = ? WHERE id = ?`).run(types_1.OrderStatus.CLOSED, now, refund.order_id);
        }
        addOperationLog('refund', refundId, 'APPROVE', `退款单 ${refund.refund_no} 审核通过，金额 ${refund.amount}`);
    });
    transaction();
    return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
}
function rejectRefund(refundId, rejectReason) {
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
        addOperationLog('refund', refundId, 'REJECT', `退款单 ${refund.refund_no} 已驳回，原因: ${rejectReason}`);
    });
    transaction();
    return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
}
function resubmitRefund(refundId, reason) {
    const db = (0, db_1.getDb)();
    const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId);
    if (!refund) {
        throw new Error('REFUND_NOT_FOUND:退款单不存在');
    }
    if (refund.status !== types_1.RefundStatus.REJECTED) {
        throw new Error(`INVALID_STATUS:当前状态 ${refund.status} 不可重新提交，仅限 rejected`);
    }
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id);
    if (order.status === types_1.OrderStatus.CLOSED || order.status === types_1.OrderStatus.CANCELLED) {
        throw new Error('ORDER_CLOSED:订单已关闭或取消，不可重新提交退款');
    }
    const maxRefundable = order.amount - order.refunded_amount;
    if (refund.amount > maxRefundable) {
        throw new Error(`AMOUNT_EXCEEDED:退款金额超限，当前最大可退金额为 ${maxRefundable}`);
    }
    const now = new Date().toISOString();
    const transaction = db.transaction(() => {
        db.prepare(`UPDATE refunds SET status = ?, reason = ?, reject_reason = NULL, updated_at = ? WHERE id = ?`).run(types_1.RefundStatus.RESUBMITTED, reason, now, refundId);
        addOperationLog('refund', refundId, 'RESUBMIT', `退款单 ${refund.refund_no} 重新提交，原因: ${reason}`);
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
function listRefundsByOrder(orderId) {
    const db = (0, db_1.getDb)();
    return db.prepare('SELECT * FROM refunds WHERE order_id = ? ORDER BY created_at DESC').all(orderId);
}
function listAllRefunds(status) {
    const db = (0, db_1.getDb)();
    if (status) {
        return db.prepare('SELECT * FROM refunds WHERE status = ? ORDER BY created_at DESC').all(status);
    }
    return db.prepare('SELECT * FROM refunds ORDER BY created_at DESC').all();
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