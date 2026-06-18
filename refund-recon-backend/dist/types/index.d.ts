export declare enum OrderStatus {
    PENDING = "pending",
    PAID = "paid",
    CLOSED = "closed",
    CANCELLED = "cancelled"
}
export declare enum RefundStatus {
    PENDING = "pending",
    APPROVED = "approved",
    REJECTED = "rejected",
    RESUBMITTED = "resubmitted",
    COMPLETED = "completed",
    CANCELLED = "cancelled"
}
export declare enum ReconItemStatus {
    MATCHED = "matched",
    MISMATCH_AMOUNT = "mismatch_amount",
    MISSING_ORDER = "missing_order",
    MISSING_PAYMENT = "missing_payment",
    DUPLICATE = "duplicate"
}
export declare enum ReconBatchStatus {
    IMPORTED = "imported",
    PROCESSING = "processing",
    COMPLETED = "completed",
    FAILED = "failed"
}
export interface Order {
    id: string;
    order_no: string;
    amount: number;
    refunded_amount: number;
    status: OrderStatus;
    created_at: string;
    updated_at: string;
}
export interface Refund {
    id: string;
    refund_no: string;
    order_id: string;
    amount: number;
    reason: string;
    status: RefundStatus;
    reject_reason?: string;
    created_at: string;
    updated_at: string;
}
export interface ReconBatch {
    id: string;
    batch_no: string;
    status: ReconBatchStatus;
    total_count: number;
    matched_count: number;
    diff_count: number;
    imported_at: string;
    completed_at?: string;
}
export interface ReconItem {
    id: string;
    batch_id: string;
    order_no: string;
    order_amount?: number;
    payment_amount?: number;
    status: ReconItemStatus;
    diff_reason?: string;
    processed: boolean;
    created_at: string;
}
export interface OperationLog {
    id: number;
    entity_type: 'refund' | 'recon_batch' | 'recon_item';
    entity_id: string;
    action: string;
    detail: string;
    created_at: string;
}
export interface ExportRecord {
    id: number;
    type: 'refund' | 'recon';
    batch_id?: string;
    file_path: string;
    row_count: number;
    created_at: string;
}
export interface CreateRefundRequest {
    order_id: string;
    amount: number;
    reason: string;
}
export interface ReviewRefundRequest {
    reject_reason?: string;
}
export interface ReconImportRequest {
    items: {
        order_no: string;
        payment_amount: number;
    }[];
}
export interface ReconDiffResult {
    item: ReconItem;
    order?: Order;
}
export interface ReconDetailResult {
    batch: ReconBatch;
    diffs: ReconDiffResult[];
    operation_logs: OperationLog[];
}
export interface ApiResponse<T = unknown> {
    success: boolean;
    data?: T;
    error?: string;
    message?: string;
}
//# sourceMappingURL=index.d.ts.map