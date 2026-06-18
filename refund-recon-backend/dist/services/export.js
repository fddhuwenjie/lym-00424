"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportRefundsCsv = exportRefundsCsv;
exports.exportReconDiffCsv = exportReconDiffCsv;
exports.exportFullReportCsv = exportFullReportCsv;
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
function saveExportRecord(type, filePath, rowCount, filters, batchId) {
    const db = (0, db_1.getDb)();
    const generatedAt = new Date().toISOString();
    db.prepare(`INSERT INTO export_records (type, batch_id, file_path, row_count, filters, generated_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`).run(type, batchId || null, filePath, rowCount, filters ? JSON.stringify(filters) : null, generatedAt, generatedAt);
}
function exportRefundsCsv(status, filters) {
    const db = (0, db_1.getDb)();
    ensureExportDir();
    const now = new Date().toISOString();
    const actualFilters = {
        status: status || filters?.status || 'all',
        generated_at: now,
    };
    if (filters?.order_id)
        actualFilters.order_id = filters.order_id;
    if (filters?.start_date)
        actualFilters.start_date = filters.start_date;
    if (filters?.end_date)
        actualFilters.end_date = filters.end_date;
    if (filters?.include_reviews)
        actualFilters.include_reviews = true;
    let whereClauses = [];
    let params = [];
    if (status || filters?.status) {
        whereClauses.push('status = ?');
        params.push(status || filters.status);
    }
    if (filters?.order_id) {
        whereClauses.push('order_id = ?');
        params.push(filters.order_id);
    }
    if (filters?.start_date) {
        whereClauses.push('created_at >= ?');
        params.push(filters.start_date);
    }
    if (filters?.end_date) {
        whereClauses.push('created_at <= ?');
        params.push(filters.end_date);
    }
    const sql = 'SELECT * FROM refunds' +
        (whereClauses.length > 0 ? ' WHERE ' + whereClauses.join(' AND ') : '') +
        ' ORDER BY created_at DESC';
    const refunds = (whereClauses.length > 0
        ? db.prepare(sql).all(...params)
        : db.prepare(sql).all());
    const infoHeader = [
        '# 退款单导出报表',
        `# 生成时间: ${now}`,
        `# 筛选条件: ${JSON.stringify(actualFilters)}`,
        `# 记录总数: ${refunds.length}`,
        '#',
    ].join('\n');
    const refundHeader = toCsvRow([
        '退款批次号',
        '退款批次序号',
        '退款单号',
        '订单ID',
        '退款金额',
        '退款原因',
        '退款状态',
        '风险等级',
        '风险原因',
        '二级审核状态',
        '审核人',
        '审核意见',
        '审核时间',
        '操作人',
        '驳回原因',
        '创建时间',
        '更新时间',
    ]);
    const refundRows = refunds.map((r) => toCsvRow([
        r.refund_batch_no || '',
        r.batch_index || '',
        r.refund_no,
        r.order_id,
        r.amount,
        r.reason,
        r.status,
        r.risk_level || 'low',
        r.risk_reason || '',
        r.review_status || 'not_required',
        r.reviewer || '',
        r.review_comment || '',
        r.reviewed_at || '',
        r.operator || '',
        r.reject_reason || '',
        r.created_at,
        r.updated_at,
    ]));
    let reviewSection = '';
    if (filters?.include_reviews) {
        const allReviewIds = refunds.filter((r) => r.review_status !== 'not_required').map((r) => r.id);
        const allReviews = [];
        for (const rid of allReviewIds) {
            const reviews = db
                .prepare('SELECT * FROM refund_review_records WHERE refund_id = ? ORDER BY created_at ASC')
                .all(rid);
            allReviews.push(...reviews);
        }
        if (allReviews.length > 0) {
            reviewSection =
                '\n\n' +
                    ['# 二级审核记录明细', '#'].join('\n') +
                    '\n' +
                    toCsvRow(['退款单号', '审核人', '审核动作', '审核意见', '审核时间']) +
                    '\n' +
                    allReviews
                        .map((rv) => toCsvRow([rv.refund_no, rv.reviewer, rv.action, rv.comment || '', rv.created_at]))
                        .join('\n');
        }
    }
    const csv = infoHeader + '\n' + refundHeader + '\n' + refundRows.join('\n') + reviewSection;
    const ts = now.replace(/[:.]/g, '-');
    const statusSuffix = status || filters?.status || 'all';
    const fileName = `refunds_${statusSuffix}_${ts}.csv`;
    const filePath = path_1.default.join(EXPORT_DIR, fileName);
    fs_1.default.writeFileSync(filePath, '\uFEFF' + csv, 'utf-8');
    saveExportRecord('refund', filePath, refunds.length, actualFilters);
    return { filePath, rowCount: refunds.length, generatedAt: now, filters: actualFilters };
}
function exportReconDiffCsv(batchId, filters) {
    const db = (0, db_1.getDb)();
    ensureExportDir();
    const now = new Date().toISOString();
    const batch = db.prepare('SELECT * FROM recon_batches WHERE id = ?').get(batchId);
    if (!batch) {
        throw new Error('BATCH_NOT_FOUND:对账批次不存在');
    }
    const actualFilters = {
        batch_id: batchId,
        batch_no: batch.batch_no,
        status: filters?.status || 'all_diffs',
        include_process_details: filters?.include_process_details !== false,
        generated_at: now,
    };
    let whereClauses = ['batch_id = ?', "status != 'matched'"];
    let params = [batchId];
    if (filters?.status) {
        whereClauses.push('status = ?');
        params.push(filters.status);
    }
    const sql = 'SELECT * FROM recon_items WHERE ' +
        whereClauses.join(' AND ') +
        ' ORDER BY created_at ASC';
    const items = db.prepare(sql).all(...params);
    const infoHeader = [
        '# 对账差异导出报表',
        `# 生成时间: ${now}`,
        `# 对账批次: ${batch.batch_no}`,
        `# 批次导入时间: ${batch.imported_at}`,
        `# 筛选条件: ${JSON.stringify(actualFilters)}`,
        `# 差异记录总数: ${items.length}（批次总记录 ${batch.total_count}，匹配 ${batch.matched_count}，总差异 ${batch.diff_count}）`,
        '#',
    ].join('\n');
    const diffHeader = toCsvRow([
        '订单号',
        '系统订单金额',
        '支付侧支付金额',
        '系统已退款金额',
        '支付侧退款金额',
        '差异状态',
        '差异原因',
        '是否已处理',
        '处理状态',
        '处理备注',
        '责任人',
        '关闭人',
        '关闭时间',
        '创建时间',
        '更新时间',
    ]);
    const diffRows = items.map((item) => toCsvRow([
        item.order_no,
        item.order_amount ?? '',
        item.payment_amount ?? '',
        item.refund_amount ?? '',
        item.payment_refund_amount ?? '',
        item.status,
        item.diff_reason || '',
        item.processed ? '是' : '否',
        item.close_status || 'open',
        item.process_note || '',
        item.responsible_person || '',
        item.closed_by || '',
        item.closed_at || '',
        item.created_at,
        item.updated_at,
    ]));
    let processLogSection = '';
    if (filters?.include_process_details !== false) {
        const allItemIds = items.map((i) => i.id);
        const logs = [];
        for (const iid of allItemIds) {
            const item = items.find((x) => x.id === iid);
            const itemLogs = db
                .prepare("SELECT * FROM operation_logs WHERE entity_type = 'recon_item' AND entity_id = ? ORDER BY created_at ASC")
                .all(iid);
            for (const lg of itemLogs) {
                logs.push({
                    item_id: iid,
                    order_no: item.order_no,
                    action: lg.action,
                    detail: lg.detail,
                    operator: lg.operator,
                    created_at: lg.created_at,
                });
            }
        }
        if (logs.length > 0) {
            processLogSection =
                '\n\n' +
                    ['# 差异处理记录日志', '#'].join('\n') +
                    '\n' +
                    toCsvRow(['订单号', '动作', '详情', '操作人', '时间']) +
                    '\n' +
                    logs
                        .map((lg) => toCsvRow([lg.order_no, lg.action, lg.detail, lg.operator || '', lg.created_at]))
                        .join('\n');
        }
    }
    const csv = infoHeader + '\n' + diffHeader + '\n' + diffRows.join('\n') + processLogSection;
    const ts = now.replace(/[:.]/g, '-');
    const fileName = `recon_diff_${batch.batch_no}_${ts}.csv`;
    const filePath = path_1.default.join(EXPORT_DIR, fileName);
    fs_1.default.writeFileSync(filePath, '\uFEFF' + csv, 'utf-8');
    saveExportRecord('recon', filePath, items.length, actualFilters, batchId);
    return { filePath, rowCount: items.length, generatedAt: now, filters: actualFilters };
}
function exportFullReportCsv(batchId, filters) {
    const db = (0, db_1.getDb)();
    ensureExportDir();
    const now = new Date().toISOString();
    const batch = db.prepare('SELECT * FROM recon_batches WHERE id = ?').get(batchId);
    if (!batch) {
        throw new Error('BATCH_NOT_FOUND:对账批次不存在');
    }
    const actualFilters = {
        report_type: 'full',
        batch_id: batchId,
        batch_no: batch.batch_no,
        generated_at: now,
    };
    const diffs = db
        .prepare("SELECT * FROM recon_items WHERE batch_id = ? AND status != 'matched' ORDER BY created_at ASC")
        .all(batchId);
    const orderNos = [...new Set(diffs.map((d) => d.order_no))];
    const relatedRefunds = [];
    const relatedReviews = [];
    for (const orderNo of orderNos) {
        const order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(orderNo);
        if (order) {
            const refunds = db
                .prepare('SELECT * FROM refunds WHERE order_id = ? ORDER BY created_at ASC')
                .all(order.id);
            relatedRefunds.push(...refunds);
            for (const r of refunds) {
                if (r.review_status !== 'not_required') {
                    const reviews = db
                        .prepare('SELECT * FROM refund_review_records WHERE refund_id = ? ORDER BY created_at ASC')
                        .all(r.id);
                    relatedReviews.push(...reviews);
                }
            }
        }
    }
    const infoHeader = [
        '# 对账完整报告（含退款批次、二级审核、差异处理）',
        `# 生成时间: ${now}`,
        `# 对账批次: ${batch.batch_no}`,
        `# 批次导入时间: ${batch.imported_at}`,
        `# 批次统计: 总记录 ${batch.total_count}，匹配 ${batch.matched_count}，差异 ${batch.diff_count}`,
        `# 本报告包含: 差异项 ${diffs.length} 条，关联退款单 ${relatedRefunds.length} 条，二级审核记录 ${relatedReviews.length} 条`,
        `# 筛选条件: ${JSON.stringify(actualFilters)}`,
        '',
    ].join('\n');
    // Section 1: 对账差异
    let section1 = '## 一、对账差异明细\n';
    section1 += toCsvRow([
        '订单号',
        '系统订单金额',
        '支付侧支付金额',
        '系统已退款',
        '支付侧退款',
        '差异类型',
        '差异原因',
        '处理状态',
        '责任人',
        '处理备注',
        '关闭人',
        '关闭时间',
    ]) + '\n';
    section1 += diffs
        .map((d) => toCsvRow([
        d.order_no,
        d.order_amount ?? '',
        d.payment_amount ?? '',
        d.refund_amount ?? '',
        d.payment_refund_amount ?? '',
        d.status,
        d.diff_reason || '',
        d.close_status,
        d.responsible_person || '',
        d.process_note || '',
        d.closed_by || '',
        d.closed_at || '',
    ]))
        .join('\n');
    // Section 2: 关联退款批次
    let section2 = '\n\n## 二、关联退款批次记录\n';
    section2 += toCsvRow([
        '订单号',
        '退款批次号',
        '批次序号',
        '退款单号',
        '退款金额',
        '退款原因',
        '退款状态',
        '风险等级',
        '风险原因',
        '二级审核状态',
        '操作人',
        '创建时间',
    ]) + '\n';
    section2 += relatedRefunds
        .map((r) => {
        const order = db.prepare('SELECT order_no FROM orders WHERE id = ?').get(r.order_id);
        return toCsvRow([
            order?.order_no || r.order_id,
            r.refund_batch_no || '',
            r.batch_index,
            r.refund_no,
            r.amount,
            r.reason,
            r.status,
            r.risk_level,
            r.risk_reason || '',
            r.review_status,
            r.operator || '',
            r.created_at,
        ]);
    })
        .join('\n');
    // Section 3: 二级审核记录
    let section3 = '\n\n## 三、二级审核记录\n';
    section3 += toCsvRow(['退款单号', '审核人', '审核动作', '审核意见', '审核时间']) + '\n';
    section3 += relatedReviews
        .map((rv) => toCsvRow([rv.refund_no, rv.reviewer, rv.action, rv.comment || '', rv.created_at]))
        .join('\n');
    const csv = infoHeader + section1 + section2 + section3;
    const ts = now.replace(/[:.]/g, '-');
    const fileName = `full_report_${batch.batch_no}_${ts}.csv`;
    const filePath = path_1.default.join(EXPORT_DIR, fileName);
    fs_1.default.writeFileSync(filePath, '\uFEFF' + csv, 'utf-8');
    const totalRows = diffs.length + relatedRefunds.length + relatedReviews.length;
    saveExportRecord('diff', filePath, totalRows, actualFilters, batchId);
    return { filePath, rowCount: totalRows, generatedAt: now, filters: actualFilters };
}
function listExportRecords() {
    const db = (0, db_1.getDb)();
    return db
        .prepare('SELECT * FROM export_records ORDER BY created_at DESC')
        .all();
}
//# sourceMappingURL=export.js.map