import { Router, Request, Response } from 'express';
import {
  importReconciliation,
  getReconBatch,
  listReconBatches,
  getReconDetail,
  markDiffProcessed,
  getReconItems,
} from '../services/reconciliation';
import { exportReconDiffCsv, exportRefundsCsv, listExportRecords } from '../services/export';
import { ApiResponse, ReconImportRequest } from '../types';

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
  const status = code === 'BATCH_NOT_FOUND' || code === 'ITEM_NOT_FOUND'
    ? 404
    : code === 'ALREADY_PROCESSED'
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
    const items = getReconItems(param(req, 'id'), status);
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

router.post('/export/refunds', (req: Request, res: Response) => {
  try {
    const status = req.query.status as string | undefined;
    const result = exportRefundsCsv(status);
    res.json({ success: true, data: result } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.post('/export/reconciliation/:batchId', (req: Request, res: Response) => {
  try {
    const result = exportReconDiffCsv(param(req, 'batchId'));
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
