import fs from 'fs';
import path from 'path';
import { getDb } from '../db';
import { Refund, ReconItem, ReconBatch, ExportRecord } from '../types';

const EXPORT_DIR = path.resolve(process.cwd(), 'data', 'exports');

function ensureExportDir(): void {
  if (!fs.existsSync(EXPORT_DIR)) {
    fs.mkdirSync(EXPORT_DIR, { recursive: true });
  }
}

function escapeCsvField(value: unknown): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsvRow(fields: unknown[]): string {
  return fields.map(escapeCsvField).join(',');
}

export function exportRefundsCsv(status?: string): { filePath: string; rowCount: number } {
  const db = getDb();
  ensureExportDir();

  let refunds: Refund[];
  if (status) {
    refunds = db.prepare('SELECT * FROM refunds WHERE status = ? ORDER BY created_at DESC').all(status) as Refund[];
  } else {
    refunds = db.prepare('SELECT * FROM refunds ORDER BY created_at DESC').all() as Refund[];
  }

  const header = toCsvRow(['退款单号', '订单ID', '金额', '原因', '状态', '驳回原因', '创建时间', '更新时间']);
  const rows = refunds.map((r) =>
    toCsvRow([r.refund_no, r.order_id, r.amount, r.reason, r.status, r.reject_reason || '', r.created_at, r.updated_at])
  );

  const csv = [header, ...rows].join('\n');
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `refunds${status ? `_${status}` : ''}_${ts}.csv`;
  const filePath = path.join(EXPORT_DIR, fileName);

  fs.writeFileSync(filePath, '\uFEFF' + csv, 'utf-8');

  db.prepare(
    `INSERT INTO export_records (type, file_path, row_count) VALUES (?, ?, ?)`
  ).run('refund', filePath, refunds.length);

  return { filePath, rowCount: refunds.length };
}

export function exportReconDiffCsv(batchId: string): { filePath: string; rowCount: number } {
  const db = getDb();
  ensureExportDir();

  const batch = db.prepare('SELECT * FROM recon_batches WHERE id = ?').get(batchId) as
    | ReconBatch
    | undefined;
  if (!batch) {
    throw new Error('BATCH_NOT_FOUND:对账批次不存在');
  }

  const items = db
    .prepare('SELECT * FROM recon_items WHERE batch_id = ? AND status != ? ORDER BY created_at ASC')
    .all(batchId, 'matched') as ReconItem[];

  const header = toCsvRow(['订单号', '订单金额', '支付金额', '差异状态', '差异原因', '是否已处理', '创建时间']);
  const rows = items.map((item) =>
    toCsvRow([
      item.order_no,
      item.order_amount ?? '',
      item.payment_amount ?? '',
      item.status,
      item.diff_reason || '',
      item.processed ? '是' : '否',
      item.created_at,
    ])
  );

  const csv = [header, ...rows].join('\n');
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `recon_diff_${batch.batch_no}_${ts}.csv`;
  const filePath = path.join(EXPORT_DIR, fileName);

  fs.writeFileSync(filePath, '\uFEFF' + csv, 'utf-8');

  db.prepare(
    `INSERT INTO export_records (type, batch_id, file_path, row_count) VALUES (?, ?, ?, ?)`
  ).run('recon', batchId, filePath, items.length);

  return { filePath, rowCount: items.length };
}

export function listExportRecords(): ExportRecord[] {
  const db = getDb();
  return db.prepare('SELECT * FROM export_records ORDER BY created_at DESC').all() as ExportRecord[];
}
