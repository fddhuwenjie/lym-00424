import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db';
import {
  Order,
  Refund,
  RefundStatus,
  OrderStatus,
  CreateRefundRequest,
  OperationLog,
  RiskLevel,
  ReviewStatus,
  RefundReviewRecord,
  OrderRefundSummary,
  ReconItemStatus,
  ReconDiffCloseStatus,
} from '../types';

const HIGH_AMOUNT_THRESHOLD = 5000;
const MEDIUM_AMOUNT_THRESHOLD = 1000;
const SHORT_WINDOW_HOURS = 24;
const SHORT_WINDOW_MAX_REFUNDS = 3;
const RATIO_THRESHOLD = 0.5;

function generateRefundNo(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `RF${ts}${rand}`;
}

function generateBatchNo(orderId: string): string {
  const ts = Date.now().toString(36).toUpperCase();
  const orderSuffix = orderId.substring(0, 4).toUpperCase();
  return `RB${orderSuffix}${ts}`;
}

function addOperationLog(
  entityType: 'refund' | 'recon_batch' | 'recon_item' | 'refund_review',
  entityId: string,
  action: string,
  detail: string,
  operator?: string
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO operation_logs (entity_type, entity_id, action, detail, operator) VALUES (?, ?, ?, ?, ?)`
  ).run(entityType, entityId, action, detail, operator || null);
}

export function hasUnprocessedDiff(orderNo: string): boolean {
  const db = getDb();
  const count = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM recon_items 
       WHERE order_no = ? AND status != ? AND close_status != ?`
    )
    .get(orderNo, ReconItemStatus.MATCHED, ReconDiffCloseStatus.CLOSED) as { cnt: number };
  return count.cnt > 0;
}

function evaluateRisk(
  order: Order,
  refundAmount: number,
  recentRefundCount: number
): { level: RiskLevel; reason: string; needsReview: boolean } {
  const reasons: string[] = [];
  let level = RiskLevel.LOW;

  if (refundAmount >= HIGH_AMOUNT_THRESHOLD) {
    level = RiskLevel.HIGH;
    reasons.push(`单笔退款金额 ${refundAmount} 超过高风险阈值 ${HIGH_AMOUNT_THRESHOLD}`);
  } else if (refundAmount >= MEDIUM_AMOUNT_THRESHOLD) {
    if (level === RiskLevel.LOW) level = RiskLevel.MEDIUM;
    reasons.push(`单笔退款金额 ${refundAmount} 超过中风险阈值 ${MEDIUM_AMOUNT_THRESHOLD}`);
  }

  const ratio = refundAmount / order.amount;
  if (ratio > RATIO_THRESHOLD) {
    if (level === RiskLevel.LOW) level = RiskLevel.MEDIUM;
    reasons.push(`退款金额占订单金额比例 ${(ratio * 100).toFixed(1)}% 超过阈值 ${RATIO_THRESHOLD * 100}%`);
  }

  if (recentRefundCount >= SHORT_WINDOW_MAX_REFUNDS) {
    level = RiskLevel.HIGH;
    reasons.push(`${SHORT_WINDOW_HOURS}小时内退款次数 ${recentRefundCount} 超过阈值 ${SHORT_WINDOW_MAX_REFUNDS}`);
  }

  if (hasUnprocessedDiff(order.order_no)) {
    if (level === RiskLevel.LOW) level = RiskLevel.MEDIUM;
    reasons.push('该订单存在未处理的对账差异');
  }

  const needsReview = level !== RiskLevel.LOW;
  return { level, reason: reasons.join('; ') || '无特殊风险', needsReview };
}

function getRecentRefundCount(orderId: string): number {
  const db = getDb();
  const cutoff = new Date(Date.now() - SHORT_WINDOW_HOURS * 60 * 60 * 1000).toISOString();
  const result = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM refunds 
       WHERE order_id = ? AND created_at >= ? AND status != ?`
    )
    .get(orderId, cutoff, RefundStatus.CANCELLED) as { cnt: number };
  return result.cnt;
}

function getNextBatchIndex(orderId: string, db = getDb()): number {
  const result = db
    .prepare(`SELECT COALESCE(MAX(batch_index), 0) + 1 as next_idx FROM refunds WHERE order_id = ?`)
    .get(orderId) as { next_idx: number };
  return result.next_idx;
}

export function createRefund(req: CreateRefundRequest): Refund {
  const db = getDb();

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.order_id) as
    | Order
    | undefined;

  if (!order) {
    throw new Error('ORDER_NOT_FOUND:订单不存在');
  }

  if (order.status === OrderStatus.CLOSED) {
    throw new Error('ORDER_CLOSED:已关闭订单不可退款');
  }

  if (order.status === OrderStatus.CANCELLED) {
    throw new Error('ORDER_CANCELLED:已取消订单不可退款');
  }

  if (req.amount <= 0) {
    throw new Error('INVALID_AMOUNT:退款金额必须大于0');
  }

  const maxRefundable = order.amount - order.refunded_amount;
  if (req.amount > maxRefundable) {
    throw new Error(
      `AMOUNT_EXCEEDED:退款金额超限，订单金额 ${order.amount}，已退 ${order.refunded_amount}，最大可退金额为 ${maxRefundable}`
    );
  }

  const existingPending = db
    .prepare(
      `SELECT * FROM refunds 
       WHERE order_id = ? AND status IN ('pending', 'resubmitted', 'pending_review')`
    )
    .all(req.order_id) as Refund[];

  let initialStatus: RefundStatus;
  let reviewStatus: ReviewStatus;
  let reviewer: string | undefined;
  let reviewComment: string | undefined;
  let reviewedAt: string | undefined;

  if (existingPending.length > 0) {
    initialStatus = RefundStatus.PENDING_REVIEW;
    reviewStatus = ReviewStatus.PENDING;
  } else {
    const recentCount = getRecentRefundCount(req.order_id);
    const risk = evaluateRisk(order, req.amount, recentCount);

    if (risk.needsReview) {
      initialStatus = RefundStatus.PENDING_REVIEW;
      reviewStatus = ReviewStatus.PENDING;
    } else {
      initialStatus = RefundStatus.PENDING;
      reviewStatus = ReviewStatus.NOT_REQUIRED;
    }

    const id = uuidv4();
    const refundNo = generateRefundNo();
    const now = new Date().toISOString();
    const batchIndex = getNextBatchIndex(req.order_id, db);
    const batchNo = `${generateBatchNo(req.order_id)}-${batchIndex}`;

    const transaction = db.transaction(() => {
      db.prepare(
        `INSERT INTO refunds (
          id, refund_no, refund_batch_no, order_id, amount, reason, status,
          reject_reason, risk_level, risk_reason, review_status, reviewer,
          review_comment, reviewed_at, operator, batch_index, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id, refundNo, batchNo, req.order_id, req.amount, req.reason, initialStatus,
        null, risk.level, risk.reason, reviewStatus, reviewer || null,
        reviewComment || null, reviewedAt || null, req.operator || null, batchIndex, now, now
      );

      const logDetail = existingPending.length > 0
        ? `创建退款单 ${refundNo}（批次 ${batchIndex}），金额 ${req.amount}，因存在待处理退款进入二级复核`
        : `创建退款单 ${refundNo}（批次 ${batchIndex}），金额 ${req.amount}，风险等级 ${risk.level}${risk.reason !== '无特殊风险' ? `，原因: ${risk.reason}` : ''}${initialStatus === RefundStatus.PENDING_REVIEW ? '，需二级复核' : ''}`;

      addOperationLog('refund', id, 'CREATE', logDetail, req.operator);
    });

    transaction();

    return db.prepare('SELECT * FROM refunds WHERE id = ?').get(id) as Refund;
  }

  const risk = evaluateRisk(order, req.amount, getRecentRefundCount(req.order_id));
  reviewStatus = ReviewStatus.PENDING;
  initialStatus = RefundStatus.PENDING_REVIEW;

  const id = uuidv4();
  const refundNo = generateRefundNo();
  const now = new Date().toISOString();
  const batchIndex = getNextBatchIndex(req.order_id, db);
  const batchNo = `${generateBatchNo(req.order_id)}-${batchIndex}`;

  const transaction = db.transaction(() => {
    db.prepare(
      `INSERT INTO refunds (
        id, refund_no, refund_batch_no, order_id, amount, reason, status,
        reject_reason, risk_level, risk_reason, review_status, reviewer,
        review_comment, reviewed_at, operator, batch_index, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id, refundNo, batchNo, req.order_id, req.amount, req.reason, initialStatus,
      null, risk.level, `存在待处理退款单; ${risk.reason}`, reviewStatus, null,
      null, null, req.operator || null, batchIndex, now, now
    );

    addOperationLog(
      'refund', id, 'CREATE',
      `创建退款单 ${refundNo}（批次 ${batchIndex}），金额 ${req.amount}，因订单存在 ${existingPending.length} 个待处理退款单强制进入二级复核，风险等级 ${risk.level}`,
      req.operator
    );
  });

  transaction();

  return db.prepare('SELECT * FROM refunds WHERE id = ?').get(id) as Refund;
}

export function secondaryReview(
  refundId: string,
  action: 'approve' | 'reject',
  reviewer: string,
  comment?: string
): Refund {
  const db = getDb();

  const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as
    | Refund
    | undefined;

  if (!refund) {
    throw new Error('REFUND_NOT_FOUND:退款单不存在');
  }

  if (refund.review_status !== ReviewStatus.PENDING) {
    throw new Error(
      `INVALID_STATUS:当前审核状态 ${refund.review_status} 不可执行二级审核，仅限 pending`
    );
  }

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id) as Order;
  const now = new Date().toISOString();

  const transaction = db.transaction(() => {
    if (action === 'approve') {
      db.prepare(
        `UPDATE refunds 
         SET review_status = ?, reviewer = ?, review_comment = ?, reviewed_at = ?,
             status = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        ReviewStatus.APPROVED, reviewer, comment || null, now,
        RefundStatus.PENDING, now, refundId
      );

      db.prepare(
        `INSERT INTO refund_review_records (refund_id, refund_no, reviewer, action, comment)
         VALUES (?, ?, ?, 'approve', ?)`
      ).run(refundId, refund.refund_no, reviewer, comment || null);

      addOperationLog(
        'refund', refundId, 'SECONDARY_APPROVE',
        `二级审核通过，审核人: ${reviewer}${comment ? `，意见: ${comment}` : ''}`,
        reviewer
      );
    } else {
      db.prepare(
        `UPDATE refunds 
         SET review_status = ?, reviewer = ?, review_comment = ?, reviewed_at = ?,
             status = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        ReviewStatus.REJECTED, reviewer, comment || null, now,
        RefundStatus.REVIEW_REJECTED, now, refundId
      );

      db.prepare(
        `INSERT INTO refund_review_records (refund_id, refund_no, reviewer, action, comment)
         VALUES (?, ?, ?, 'reject', ?)`
      ).run(refundId, refund.refund_no, reviewer, comment || null);

      addOperationLog(
        'refund', refundId, 'SECONDARY_REJECT',
        `二级审核驳回，审核人: ${reviewer}，原因: ${comment || '未填写'}`,
        reviewer
      );
    }
  });

  transaction();

  return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as Refund;
}

export function approveRefund(refundId: string, operator?: string): Refund {
  const db = getDb();

  const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as
    | Refund
    | undefined;

  if (!refund) {
    throw new Error('REFUND_NOT_FOUND:退款单不存在');
  }

  if (refund.review_status === ReviewStatus.PENDING) {
    throw new Error(
      `NEEDS_SECONDARY_REVIEW:该退款单需先完成二级审核，当前状态: ${refund.review_status}`
    );
  }

  if (refund.status !== RefundStatus.PENDING && refund.status !== RefundStatus.RESUBMITTED) {
    throw new Error(
      `INVALID_STATUS:当前状态 ${refund.status} 不可审核通过，仅限 pending/resubmitted`
    );
  }

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id) as Order;

  const maxRefundable = order.amount - order.refunded_amount;
  if (refund.amount > maxRefundable) {
    throw new Error(
      `AMOUNT_EXCEEDED:退款金额超限，订单金额 ${order.amount}，已退 ${order.refunded_amount}，当前最大可退金额为 ${maxRefundable}`
    );
  }

  const now = new Date().toISOString();

  const transaction = db.transaction(() => {
    db.prepare(
      `UPDATE refunds SET status = ?, updated_at = ? WHERE id = ?`
    ).run(RefundStatus.COMPLETED, now, refundId);

    db.prepare(
      `UPDATE orders SET refunded_amount = refunded_amount + ?, updated_at = ? WHERE id = ?`
    ).run(refund.amount, now, refund.order_id);

    const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id) as Order;
    if (updatedOrder.refunded_amount >= updatedOrder.amount - 0.001) {
      db.prepare(
        `UPDATE orders SET status = ?, updated_at = ? WHERE id = ?`
      ).run(OrderStatus.CLOSED, now, refund.order_id);
      addOperationLog(
        'refund', refundId, 'ORDER_CLOSED',
        `订单 ${order.order_no} 因退款完成已自动关闭`,
        operator
      );
    }

    addOperationLog(
      'refund', refundId, 'APPROVE',
      `退款单 ${refund.refund_no}（批次 ${refund.batch_index}）审核通过并完成退款，金额 ${refund.amount}，累计退款 ${order.refunded_amount + refund.amount}`,
      operator
    );
  });

  transaction();

  return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as Refund;
}

export function rejectRefund(refundId: string, rejectReason: string, operator?: string): Refund {
  const db = getDb();

  const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as
    | Refund
    | undefined;

  if (!refund) {
    throw new Error('REFUND_NOT_FOUND:退款单不存在');
  }

  if (refund.status !== RefundStatus.PENDING && refund.status !== RefundStatus.RESUBMITTED) {
    throw new Error(
      `INVALID_STATUS:当前状态 ${refund.status} 不可驳回，仅限 pending/resubmitted`
    );
  }

  const now = new Date().toISOString();

  const transaction = db.transaction(() => {
    db.prepare(
      `UPDATE refunds SET status = ?, reject_reason = ?, updated_at = ? WHERE id = ?`
    ).run(RefundStatus.REJECTED, rejectReason, now, refundId);

    addOperationLog(
      'refund',
      refundId,
      'REJECT',
      `退款单 ${refund.refund_no}（批次 ${refund.batch_index}）已驳回，原因: ${rejectReason}`,
      operator
    );
  });

  transaction();

  return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as Refund;
}

export function resubmitRefund(refundId: string, reason: string, operator?: string): Refund {
  const db = getDb();

  const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as
    | Refund
    | undefined;

  if (!refund) {
    throw new Error('REFUND_NOT_FOUND:退款单不存在');
  }

  if (refund.status !== RefundStatus.REJECTED && refund.status !== RefundStatus.REVIEW_REJECTED) {
    throw new Error(
      `INVALID_STATUS:当前状态 ${refund.status} 不可重新提交，仅限 rejected / review_rejected`
    );
  }

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id) as Order;

  if (order.status === OrderStatus.CLOSED || order.status === OrderStatus.CANCELLED) {
    throw new Error('ORDER_CLOSED:订单已关闭或取消，不可重新提交退款');
  }

  const maxRefundable = order.amount - order.refunded_amount;
  if (refund.amount > maxRefundable) {
    throw new Error(
      `AMOUNT_EXCEEDED:退款金额超限，订单金额 ${order.amount}，已退 ${order.refunded_amount}，当前最大可退金额为 ${maxRefundable}`
    );
  }

  const now = new Date().toISOString();

  const existingPending = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM refunds 
       WHERE order_id = ? AND id != ? AND status IN ('pending', 'resubmitted', 'pending_review')`
    )
    .get(refund.order_id, refundId) as { cnt: number };

  const transaction = db.transaction(() => {
    if (existingPending.cnt > 0 || refund.risk_level !== RiskLevel.LOW) {
      db.prepare(
        `UPDATE refunds SET status = ?, reason = ?, reject_reason = NULL, review_status = ?, updated_at = ? WHERE id = ?`
      ).run(RefundStatus.PENDING_REVIEW, reason, ReviewStatus.PENDING, now, refundId);

      addOperationLog(
        'refund',
        refundId,
        'RESUBMIT',
        `退款单 ${refund.refund_no} 重新提交并进入二级复核，原因: ${reason}`,
        operator
      );
    } else {
      db.prepare(
        `UPDATE refunds SET status = ?, reason = ?, reject_reason = NULL, updated_at = ? WHERE id = ?`
      ).run(RefundStatus.RESUBMITTED, reason, now, refundId);

      addOperationLog(
        'refund',
        refundId,
        'RESUBMIT',
        `退款单 ${refund.refund_no} 重新提交，原因: ${reason}`,
        operator
      );
    }
  });

  transaction();

  return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as Refund;
}

export function getRefund(refundId: string): Refund {
  const db = getDb();
  const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as
    | Refund
    | undefined;
  if (!refund) {
    throw new Error('REFUND_NOT_FOUND:退款单不存在');
  }
  return refund;
}

export function getRefundReviews(refundId: string): RefundReviewRecord[] {
  const db = getDb();
  return db
    .prepare('SELECT * FROM refund_review_records WHERE refund_id = ? ORDER BY created_at ASC')
    .all(refundId) as RefundReviewRecord[];
}

export function listRefundsByOrder(orderId: string): Refund[] {
  const db = getDb();
  return db
    .prepare('SELECT * FROM refunds WHERE order_id = ? ORDER BY batch_index ASC, created_at DESC')
    .all(orderId) as Refund[];
}

export function getOrderRefundSummary(orderId: string): OrderRefundSummary {
  const db = getDb();

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
    | Order
    | undefined;
  if (!order) {
    throw new Error('ORDER_NOT_FOUND:订单不存在');
  }

  const refunds = listRefundsByOrder(orderId);
  const pending = refunds.filter(
    (r) =>
      r.status === RefundStatus.PENDING ||
      r.status === RefundStatus.RESUBMITTED ||
      r.status === RefundStatus.PENDING_REVIEW
  );

  return {
    order,
    refunds,
    total_refunded: order.refunded_amount,
    max_refundable: order.amount - order.refunded_amount,
    has_pending: pending.length > 0,
    pending_count: pending.length,
  };
}

export function listAllRefunds(status?: string, reviewStatus?: string): Refund[] {
  const db = getDb();
  if (status && reviewStatus) {
    return db
      .prepare('SELECT * FROM refunds WHERE status = ? AND review_status = ? ORDER BY created_at DESC')
      .all(status, reviewStatus) as Refund[];
  }
  if (status) {
    return db
      .prepare('SELECT * FROM refunds WHERE status = ? ORDER BY created_at DESC')
      .all(status) as Refund[];
  }
  if (reviewStatus) {
    return db
      .prepare('SELECT * FROM refunds WHERE review_status = ? ORDER BY created_at DESC')
      .all(reviewStatus) as Refund[];
  }
  return db.prepare('SELECT * FROM refunds ORDER BY created_at DESC').all() as Refund[];
}

export function listPendingReviews(): Refund[] {
  const db = getDb();
  return db
    .prepare("SELECT * FROM refunds WHERE review_status = 'pending' ORDER BY created_at ASC")
    .all() as Refund[];
}

export function getRefundLogs(refundId: string): OperationLog[] {
  const db = getDb();
  return db
    .prepare(
      'SELECT * FROM operation_logs WHERE entity_type = ? AND entity_id = ? ORDER BY created_at ASC'
    )
    .all('refund', refundId) as OperationLog[];
}

export function createOrder(
  orderNo: string,
  amount: number,
  status: OrderStatus = OrderStatus.PAID
): Order {
  const db = getDb();
  const id = uuidv4();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO orders (id, order_no, amount, refunded_amount, status, created_at, updated_at)
     VALUES (?, ?, ?, 0, ?, ?, ?)`
  ).run(id, orderNo, amount, status, now, now);

  return db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as Order;
}

export function getOrder(orderId: string): Order {
  const db = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
    | Order
    | undefined;
  if (!order) {
    throw new Error('ORDER_NOT_FOUND:订单不存在');
  }
  return order;
}

export function getOrderByNo(orderNo: string): Order {
  const db = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(orderNo) as
    | Order
    | undefined;
  if (!order) {
    throw new Error('ORDER_NOT_FOUND:订单不存在');
  }
  return order;
}

export function listAllOrders(): Order[] {
  const db = getDb();
  return db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all() as Order[];
}
