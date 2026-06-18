"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const reconciliation_1 = require("../services/reconciliation");
const export_1 = require("../services/export");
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
    const status = code === 'BATCH_NOT_FOUND' || code === 'ITEM_NOT_FOUND'
        ? 404
        : code === 'ALREADY_PROCESSED'
            ? 400
            : 500;
    res.status(status).json({ success: false, error: code, message: detail });
}
router.post('/reconciliation/import', (req, res) => {
    try {
        const body = req.body;
        if (!body.items || !Array.isArray(body.items) || body.items.length === 0) {
            res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '缺少 items 或 items 为空' });
            return;
        }
        for (const item of body.items) {
            if (!item.order_no || item.payment_amount === undefined) {
                res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '每条记录必须包含 order_no 和 payment_amount' });
                return;
            }
        }
        const batch = (0, reconciliation_1.importReconciliation)(body);
        res.status(201).json({ success: true, data: batch });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/reconciliation/batches', (_req, res) => {
    try {
        const batches = (0, reconciliation_1.listReconBatches)();
        res.json({ success: true, data: batches });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/reconciliation/batches/:id', (req, res) => {
    try {
        const batch = (0, reconciliation_1.getReconBatch)(param(req, 'id'));
        res.json({ success: true, data: batch });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/reconciliation/batches/:id/detail', (req, res) => {
    try {
        const detail = (0, reconciliation_1.getReconDetail)(param(req, 'id'));
        res.json({ success: true, data: detail });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/reconciliation/batches/:id/items', (req, res) => {
    try {
        const status = req.query.status;
        const items = (0, reconciliation_1.getReconItems)(param(req, 'id'), status);
        res.json({ success: true, data: items });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.post('/reconciliation/items/:id/process', (req, res) => {
    try {
        const item = (0, reconciliation_1.markDiffProcessed)(param(req, 'id'));
        res.json({ success: true, data: item });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.post('/export/refunds', (req, res) => {
    try {
        const status = req.query.status;
        const result = (0, export_1.exportRefundsCsv)(status);
        res.json({ success: true, data: result });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.post('/export/reconciliation/:batchId', (req, res) => {
    try {
        const result = (0, export_1.exportReconDiffCsv)(param(req, 'batchId'));
        res.json({ success: true, data: result });
    }
    catch (e) {
        handleError(res, e);
    }
});
router.get('/export/records', (_req, res) => {
    try {
        const records = (0, export_1.listExportRecords)();
        res.json({ success: true, data: records });
    }
    catch (e) {
        handleError(res, e);
    }
});
exports.default = router;
//# sourceMappingURL=reconciliation.js.map