"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const refund_1 = require("../services/refund");
const router = (0, express_1.Router)();
function param(req, name) {
    const val = req.params[name];
    return Array.isArray(val) ? val[0] : val;
}
function handleError(res, error) {
    const msg = error instanceof Error ? error.message : String(error);
    const parts = msg.split(':');
    const code = parts.length > 1 ? parts[0] : 'INTERNAL_ERROR';
    const detail = parts.length > 1 ? parts.slice(1).join(':') : msg;
    const status = code === 'ORDER_NOT_FOUND' || code === 'REFUND_NOT_FOUND' || code === 'BATCH_NOT_FOUND' || code === 'ITEM_NOT_FOUND'
        ? 404
        : code === 'DUPLICATE_REFUND' ||
            code === 'AMOUNT_EXCEEDED' ||
            code === 'ORDER_CLOSED' ||
            code === 'ORDER_CANCELLED' ||
            code === 'INVALID_STATUS' ||
            code === 'INVALID_AMOUNT' ||
            code === 'ALREADY_PROCESSED' ||
            code === 'NEEDS_SECONDARY_REVIEW'
            ? 400
            : 500;
    res.status(status).json({ success: false, error: code, message: detail });
}
router.post('/orders', (req, res) => {
    try {
        const { order_no, amount, status } = req.body;
        if (!order_no || amount === undefined) {
            res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '缺少 order_no 或 amount' });
            return;
        }
        const order = (0, refund_1.createOrder)(order_no, amount, status);
        res.status(201).json({ success: true, data: order });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/orders', (_req, res) => {
    try {
        const orders = (0, refund_1.listAllOrders)();
        res.json({ success: true, data: orders });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/orders/:id', (req, res) => {
    try {
        const order = (0, refund_1.getOrder)(param(req, 'id'));
        res.json({ success: true, data: order });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/orders/:orderId/summary', (req, res) => {
    try {
        const summary = (0, refund_1.getOrderRefundSummary)(param(req, 'orderId'));
        res.json({ success: true, data: summary });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.post('/refunds', (req, res) => {
    try {
        const body = req.body;
        if (!body.order_id || !body.amount || !body.reason) {
            res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '缺少 order_id、amount 或 reason' });
            return;
        }
        const refund = (0, refund_1.createRefund)(body);
        res.status(201).json({ success: true, data: refund });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/refunds', (req, res) => {
    try {
        const status = req.query.status;
        const reviewStatus = req.query.review_status;
        const refunds = (0, refund_1.listAllRefunds)(status, reviewStatus);
        res.json({ success: true, data: refunds });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/refunds/pending-review', (_req, res) => {
    try {
        const refunds = (0, refund_1.listPendingReviews)();
        res.json({ success: true, data: refunds });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/refunds/:id', (req, res) => {
    try {
        const refund = (0, refund_1.getRefund)(param(req, 'id'));
        res.json({ success: true, data: refund });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/refunds/:id/reviews', (req, res) => {
    try {
        const reviews = (0, refund_1.getRefundReviews)(param(req, 'id'));
        res.json({ success: true, data: reviews });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.post('/refunds/:id/secondary-review', (req, res) => {
    try {
        const body = req.body;
        if (!body.action || !body.reviewer) {
            res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '缺少 action 或 reviewer' });
            return;
        }
        if (body.action !== 'approve' && body.action !== 'reject') {
            res.status(400).json({ success: false, error: 'INVALID_PARAMS', message: 'action 必须是 approve 或 reject' });
            return;
        }
        if (body.action === 'reject' && !body.comment) {
            res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '驳回操作必须填写 comment' });
            return;
        }
        const refund = (0, refund_1.secondaryReview)(param(req, 'id'), body.action, body.reviewer, body.comment);
        res.json({ success: true, data: refund });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.post('/refunds/:id/approve', (req, res) => {
    try {
        const { operator } = req.body || {};
        const refund = (0, refund_1.approveRefund)(param(req, 'id'), operator);
        res.json({ success: true, data: refund });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.post('/refunds/:id/reject', (req, res) => {
    try {
        const body = req.body;
        if (!body.reject_reason) {
            res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '缺少 reject_reason' });
            return;
        }
        const refund = (0, refund_1.rejectRefund)(param(req, 'id'), body.reject_reason, body.operator);
        res.json({ success: true, data: refund });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.post('/refunds/:id/resubmit', (req, res) => {
    try {
        const { reason, operator } = req.body;
        if (!reason) {
            res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '缺少 reason' });
            return;
        }
        const refund = (0, refund_1.resubmitRefund)(param(req, 'id'), reason, operator);
        res.json({ success: true, data: refund });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/refunds/:id/logs', (req, res) => {
    try {
        const logs = (0, refund_1.getRefundLogs)(param(req, 'id'));
        res.json({ success: true, data: logs });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/orders/:orderId/refunds', (req, res) => {
    try {
        const refunds = (0, refund_1.listRefundsByOrder)(param(req, 'orderId'));
        res.json({ success: true, data: refunds });
    }
    catch (e) {
        handleError(res, e);
    }
});
exports.default = router;
//# sourceMappingURL=refund.js.map