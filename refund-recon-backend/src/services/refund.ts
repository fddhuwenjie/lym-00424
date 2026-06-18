import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db';
import {
  Order,
  Refund,
  RefundStatus,
  OrderStatus,
  CreateRefundRequest,
  OperationLog,
} from '../types';

function generateRefundNo(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `RF${ts}${rand}`;
}

function addOperationLog(
  entityType: 'refund' | 'recon_batch' | 'recon_item',
  entityId: string,
  action: string,
  detail: string
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO operation_logs (entity_type, entity_id, action, detail) VALUES (?, ?, ?, ?)`
  ).run(entityType, entityId, action, detail);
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

  const existingPending = db
    .prepare(
      `SELECT * FROM refunds WHERE order_id = ? AND status IN ('pending', 'resubmitted')`
    )
    .all(req.order_id) as Refund[];

  if (existingPending.length > 0) {
    throw new Error('DUPLICATE_REFUND:该订单已有待审核的退款单，不可重复提交');
  }

  const maxRefundable = order.amount - order.refunded_amount;
  if (req.amount > maxRefundable) {
    throw new Error(
      `AMOUNT_EXCEEDED:退款金额超限，最大可退金额为 ${maxRefundable}`
    );
  }

  if (req.amount <= 0) {
    throw new Error('INVALID_AMOUNT:退款金额必须大于0');
  }

  const id = uuidv4();
  const refundNo = generateRefundNo();
  const now = new Date().toISOString();

  const transaction = db.transaction(() => {
    db.prepare(
      `INSERT INTO refunds (id, refund_no, order_id, amount, reason, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, refundNo, req.order_id, req.amount, req.reason, RefundStatus.PENDING, now, now);

    addOperationLog('refund', id, 'CREATE', `创建退款单 ${refundNo}，金额 ${req.amount}`);
  });

  transaction();

  return db.prepare('SELECT * FROM refunds WHERE id = ?').get(id) as Refund;
}

export function approveRefund(refundId: string): Refund {
  const db = getDb();

  const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as
    | Refund
    | undefined;

  if (!refund) {
    throw new Error('REFUND_NOT_FOUND:退款单不存在');
  }

  if (refund.status !== RefundStatus.PENDING && refund.status !== RefundStatus.RESUBMITTED) {
    throw new Error(`INVALID_STATUS:当前状态 ${refund.status} 不可审核通过，仅限 pending/resubmitted`);
  }

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id) as Order;

  const maxRefundable = order.amount - order.refunded_amount;
  if (refund.amount > maxRefundable) {
    throw new Error(
      `AMOUNT_EXCEEDED:退款金额超限，当前最大可退金额为 ${maxRefundable}`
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
    if (updatedOrder.refunded_amount >= updatedOrder.amount) {
      db.prepare(
        `UPDATE orders SET status = ?, updated_at = ? WHERE id = ?`
      ).run(OrderStatus.CLOSED, now, refund.order_id);
    }

    addOperationLog('refund', refundId, 'APPROVE', `退款单 ${refund.refund_no} 审核通过，金额 ${refund.amount}`);
  });

  transaction();

  return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as Refund;
}

export function rejectRefund(refundId: string, rejectReason: string): Refund {
  const db = getDb();

  const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as
    | Refund
    | undefined;

  if (!refund) {
    throw new Error('REFUND_NOT_FOUND:退款单不存在');
  }

  if (refund.status !== RefundStatus.PENDING && refund.status !== RefundStatus.RESUBMITTED) {
    throw new Error(`INVALID_STATUS:当前状态 ${refund.status} 不可驳回，仅限 pending/resubmitted`);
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
      `退款单 ${refund.refund_no} 已驳回，原因: ${rejectReason}`
    );
  });

  transaction();

  return db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as Refund;
}

export function resubmitRefund(refundId: string, reason: string): Refund {
  const db = getDb();

  const refund = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundId) as
    | Refund
    | undefined;

  if (!refund) {
    throw new Error('REFUND_NOT_FOUND:退款单不存在');
  }

  if (refund.status !== RefundStatus.REJECTED) {
    throw new Error(`INVALID_STATUS:当前状态 ${refund.status} 不可重新提交，仅限 rejected`);
  }

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(refund.order_id) as Order;

  if (order.status === OrderStatus.CLOSED || order.status === OrderStatus.CANCELLED) {
    throw new Error('ORDER_CLOSED:订单已关闭或取消，不可重新提交退款');
  }

  const maxRefundable = order.amount - order.refunded_amount;
  if (refund.amount > maxRefundable) {
    throw new Error(
      `AMOUNT_EXCEEDED:退款金额超限，当前最大可退金额为 ${maxRefundable}`
    );
  }

  const now = new Date().toISOString();

  const transaction = db.transaction(() => {
    db.prepare(
      `UPDATE refunds SET status = ?, reason = ?, reject_reason = NULL, updated_at = ? WHERE id = ?`
    ).run(RefundStatus.RESUBMITTED, reason, now, refundId);

    addOperationLog(
      'refund',
      refundId,
      'RESUBMIT',
      `退款单 ${refund.refund_no} 重新提交，原因: ${reason}`
    );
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

export function listRefundsByOrder(orderId: string): Refund[] {
  const db = getDb();
  return db.prepare('SELECT * FROM refunds WHERE order_id = ? ORDER BY created_at DESC').all(orderId) as Refund[];
}

export function listAllRefunds(status?: string): Refund[] {
  const db = getDb();
  if (status) {
    return db.prepare('SELECT * FROM refunds WHERE status = ? ORDER BY created_at DESC').all(status) as Refund[];
  }
  return db.prepare('SELECT * FROM refunds ORDER BY created_at DESC').all() as Refund[];
}

export function getRefundLogs(refundId: string): OperationLog[] {
  const db = getDb();
  return db
    .prepare(
      'SELECT * FROM operation_logs WHERE entity_type = ? AND entity_id = ? ORDER BY created_at ASC'
    )
    .all('refund', refundId) as OperationLog[];
}

export function createOrder(orderNo: string, amount: number, status: OrderStatus = OrderStatus.PAID): Order {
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
