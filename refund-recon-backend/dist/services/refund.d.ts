import { Order, Refund, OrderStatus, CreateRefundRequest, OperationLog, RefundReviewRecord, OrderRefundSummary } from '../types';
export declare function hasUnprocessedDiff(orderNo: string): boolean;
export declare function createRefund(req: CreateRefundRequest): Refund;
export declare function secondaryReview(refundId: string, action: 'approve' | 'reject', reviewer: string, comment?: string): Refund;
export declare function approveRefund(refundId: string, operator?: string): Refund;
export declare function rejectRefund(refundId: string, rejectReason: string, operator?: string): Refund;
export declare function resubmitRefund(refundId: string, reason: string, operator?: string): Refund;
export declare function getRefund(refundId: string): Refund;
export declare function getRefundReviews(refundId: string): RefundReviewRecord[];
export declare function listRefundsByOrder(orderId: string): Refund[];
export declare function getOrderRefundSummary(orderId: string): OrderRefundSummary;
export declare function listAllRefunds(status?: string, reviewStatus?: string): Refund[];
export declare function listPendingReviews(): Refund[];
export declare function getRefundLogs(refundId: string): OperationLog[];
export declare function createOrder(orderNo: string, amount: number, status?: OrderStatus): Order;
export declare function getOrder(orderId: string): Order;
export declare function getOrderByNo(orderNo: string): Order;
export declare function listAllOrders(): Order[];
//# sourceMappingURL=refund.d.ts.map