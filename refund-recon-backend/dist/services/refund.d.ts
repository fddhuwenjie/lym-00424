import { Order, Refund, OrderStatus, CreateRefundRequest, OperationLog } from '../types';
export declare function createRefund(req: CreateRefundRequest): Refund;
export declare function approveRefund(refundId: string): Refund;
export declare function rejectRefund(refundId: string, rejectReason: string): Refund;
export declare function resubmitRefund(refundId: string, reason: string): Refund;
export declare function getRefund(refundId: string): Refund;
export declare function listRefundsByOrder(orderId: string): Refund[];
export declare function listAllRefunds(status?: string): Refund[];
export declare function getRefundLogs(refundId: string): OperationLog[];
export declare function createOrder(orderNo: string, amount: number, status?: OrderStatus): Order;
export declare function getOrder(orderId: string): Order;
export declare function getOrderByNo(orderNo: string): Order;
export declare function listAllOrders(): Order[];
//# sourceMappingURL=refund.d.ts.map