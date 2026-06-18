import { Router, Request, Response } from 'express';
import {
  createRefund,
  approveRefund,
  rejectRefund,
  resubmitRefund,
  getRefund,
  listRefundsByOrder,
  listAllRefunds,
  getRefundLogs,
  createOrder,
  getOrder,
  listAllOrders,
  secondaryReview,
  listPendingReviews,
  getRefundReviews,
  getOrderRefundSummary,
} from '../services/refund';
import {
  ApiResponse,
  CreateRefundRequest,
  ReviewRefundRequest,
  OrderStatus,
  SecondaryReviewRequest,
} from '../types';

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
    code === 'ORDER_NOT_FOUND' || code === 'REFUND_NOT_FOUND' || code === 'BATCH_NOT_FOUND' || code === 'ITEM_NOT_FOUND'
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
  res.status(status).json({ success: false, error: code, message: detail } as ApiResponse);
}

router.post('/orders', (req: Request, res: Response) => {
  try {
    const { order_no, amount, status } = req.body;
    if (!order_no || amount === undefined) {
      res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '缺少 order_no 或 amount' });
      return;
    }
    const order = createOrder(order_no, amount, status as OrderStatus);
    res.status(201).json({ success: true, data: order } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/orders', (_req: Request, res: Response) => {
  try {
    const orders = listAllOrders();
    res.json({ success: true, data: orders } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/orders/:id', (req: Request, res: Response) => {
  try {
    const order = getOrder(param(req, 'id'));
    res.json({ success: true, data: order } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/orders/:orderId/summary', (req: Request, res: Response) => {
  try {
    const summary = getOrderRefundSummary(param(req, 'orderId'));
    res.json({ success: true, data: summary } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.post('/refunds', (req: Request, res: Response) => {
  try {
    const body = req.body as CreateRefundRequest;
    if (!body.order_id || !body.amount || !body.reason) {
      res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '缺少 order_id、amount 或 reason' });
      return;
    }
    const refund = createRefund(body);
    res.status(201).json({ success: true, data: refund } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/refunds', (req: Request, res: Response) => {
  try {
    const status = req.query.status as string | undefined;
    const reviewStatus = req.query.review_status as string | undefined;
    const refunds = listAllRefunds(status, reviewStatus);
    res.json({ success: true, data: refunds } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/refunds/pending-review', (_req: Request, res: Response) => {
  try {
    const refunds = listPendingReviews();
    res.json({ success: true, data: refunds } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/refunds/:id', (req: Request, res: Response) => {
  try {
    const refund = getRefund(param(req, 'id'));
    res.json({ success: true, data: refund } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/refunds/:id/reviews', (req: Request, res: Response) => {
  try {
    const reviews = getRefundReviews(param(req, 'id'));
    res.json({ success: true, data: reviews } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.post('/refunds/:id/secondary-review', (req: Request, res: Response) => {
  try {
    const body = req.body as SecondaryReviewRequest;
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
    const refund = secondaryReview(param(req, 'id'), body.action, body.reviewer, body.comment);
    res.json({ success: true, data: refund } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.post('/refunds/:id/approve', (req: Request, res: Response) => {
  try {
    const { operator } = req.body || {};
    const refund = approveRefund(param(req, 'id'), operator);
    res.json({ success: true, data: refund } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.post('/refunds/:id/reject', (req: Request, res: Response) => {
  try {
    const body = req.body as ReviewRefundRequest & { operator?: string };
    if (!body.reject_reason) {
      res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '缺少 reject_reason' });
      return;
    }
    const refund = rejectRefund(param(req, 'id'), body.reject_reason, body.operator);
    res.json({ success: true, data: refund } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.post('/refunds/:id/resubmit', (req: Request, res: Response) => {
  try {
    const { reason, operator } = req.body;
    if (!reason) {
      res.status(400).json({ success: false, error: 'MISSING_PARAMS', message: '缺少 reason' });
      return;
    }
    const refund = resubmitRefund(param(req, 'id'), reason, operator);
    res.json({ success: true, data: refund } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/refunds/:id/logs', (req: Request, res: Response) => {
  try {
    const logs = getRefundLogs(param(req, 'id'));
    res.json({ success: true, data: logs } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

router.get('/orders/:orderId/refunds', (req: Request, res: Response) => {
  try {
    const refunds = listRefundsByOrder(param(req, 'orderId'));
    res.json({ success: true, data: refunds } as ApiResponse);
  } catch (e) {
    handleError(res, e);
  }
});

export default router;
