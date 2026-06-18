import { Router, Request, Response } from 'express';
import {
  importReconciliation,
  getReconBatch,
  listReconBatches,
  getReconDetail,
  markDiffProcessed,
  getReconItems,
  processDiff,
  getItemLogs,
} from '../services/reconciliation';
import {
  exportReconDiffCsv,
  exportRefundsCsv,
  listExportRecords,
  exportFullReportCsv,
} from '../services/export';
import { ApiResponse, ReconImportRequest, ProcessDiffRequest, ExportRefundRequest, ExportReconRequest } from '../types';

const router = Router();

function param(req: Request, name: string): string {
  const val = req.params[name];
  return Array.isArray(val) ? val[0] : val;
}

function handleError(res: Response, error: unknown): void {
  const msg = error instanceof Error ? error.message : String(error);
  const parts = msg.split(':');
  const code = parts.length > 1 ? parts[0] : 'INTERNAL_ERROR';
  const detail = parts.length > 1 ? parts.slice(1).join(':') : msg;
  const status =
    code === 'BATCH_NOT_FOUND' || code === 'ITEM_NOT_FOUND'
      ? 404
      : code === 'ALREADY_PROCESSED' || code === 'ALREADY_CLOSED'
      ? 400
      : 500;
  res.status(status).json({ success: false, error: code, message: detail } as ApiResponse);
}

router.post('/reconciliation/import', (req: Request, res: Response) => {
  try {
    const body = req.body as ReconImportRequest;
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
    const batch = importReconciliation(body);
    res.status(201).json({ success: true, data: batch } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/reconciliation/batches', (_req: Request, res: Response) => {
  try {
    const batches = listReconBatches();
    res.json({ success: true, data: batches } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/reconciliation/batches/:id', (req: Request, res: Response) => {
  try {
    const batch = getReconBatch(param(req, 'id'));
    res.json({ success: true, data: batch } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/reconciliation/batches/:id/detail', (req: Request, res: Response) => {
  try {
    const detail = getReconDetail(param(req, 'id'));
    res.json({ success: true, data: detail } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/reconciliation/batches/:id/items', (req: Request, res: Response) => {
  try {
    const status = req.query.status as string | undefined;
    const closeStatus = req.query.close_status as string | undefined;
    const items = getReconItems(param(req, 'id'), status, closeStatus);
    res.json({ success: true, data: items } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.post('/reconciliation/items/:id/process', (req: Request, res: Response) => {
  try {
    const item = markDiffProcessed(param(req, 'id'));
    res.json({ success: true, data: item } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.post('/reconciliation/items/:id/update', (req: Request, res: Response) => {
  try {
    const body = req.body as ProcessDiffRequest;
    if (
      body.process_note === undefined &&
      body.responsible_person === undefined &&
      body.close_status === undefined
    ) {
      res.status(400).json({
        success: false,
        error: 'MISSING_PARAMS',
        message: '至少需要提供 process_note / responsible_person / close_status 中的一项',
      });
      return;
    }
    const item = processDiff(param(req, 'id'), body);
    res.json({ success: true, data: item } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/reconciliation/items/:id/logs', (req: Request, res: Response) => {
  try {
    const logs = getItemLogs(param(req, 'id'));
    res.json({ success: true, data: logs } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.post('/export/refunds', (req: Request, res: Response) => {
  try {
    const body = req.body as ExportRefundRequest;
    const status = (req.query.status as string | undefined) || body.status;
    const result = exportRefundsCsv(status, body);
    res.json({ success: true, data: result } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.post('/export/reconciliation/:batchId', (req: Request, res: Response) => {
  try {
    const body = req.body as ExportReconRequest;
    const result = exportReconDiffCsv(param(req, 'batchId'), body);
    res.json({ success: true, data: result } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.post('/export/full-report/:batchId', (req: Request, res: Response) => {
  try {
    const body = req.body as ExportReconRequest;
    const result = exportFullReportCsv(param(req, 'batchId'), body);
    res.json({ success: true, data: result } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/export/records', (_req: Request, res: Response) => {
  try {
    const records = listExportRecords();
    res.json({ success: true, data: records } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

export default router;
