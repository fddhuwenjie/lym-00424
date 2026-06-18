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
    CANCELLED = "cancelled",
    PENDING_REVIEW = "pending_review",
    REVIEW_REJECTED = "review_rejected"
}
export declare enum RiskLevel {
    LOW = "low",
    MEDIUM = "medium",
    HIGH = "high"
}
export declare enum ReviewStatus {
    NOT_REQUIRED = "not_required",
    PENDING = "pending",
    APPROVED = "approved",
    REJECTED = "rejected"
}
export declare enum ReconItemStatus {
    MATCHED = "matched",
    MISMATCH_AMOUNT = "mismatch_amount",
    MISSING_ORDER = "missing_order",
    MISSING_PAYMENT = "missing_payment",
    DUPLICATE = "duplicate",
    REFUND_NOT_PAID = "refund_not_paid",
    REFUND_PAID_NO_ORDER = "refund_paid_no_order",
    REFUND_AMOUNT_MISMATCH = "refund_amount_mismatch"
}
export declare enum ReconBatchStatus {
    IMPORTED = "imported",
    PROCESSING = "processing",
    COMPLETED = "completed",
    FAILED = "failed"
}
export declare enum ReconDiffCloseStatus {
    OPEN = "open",
    IN_PROGRESS = "in_progress",
    CLOSED = "closed"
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
    refund_batch_no: string;
    order_id: string;
    amount: number;
    reason: string;
    status: RefundStatus;
    reject_reason?: string;
    risk_level: RiskLevel;
    risk_reason?: string;
    review_status: ReviewStatus;
    reviewer?: string;
    review_comment?: string;
    reviewed_at?: string;
    operator?: string;
    batch_index: number;
    created_at: string;
    updated_at: string;
}
export interface RefundReviewRecord {
    id: number;
    refund_id: string;
    refund_no: string;
    reviewer: string;
    action: 'approve' | 'reject';
    comment: string;
    created_at: string;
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
    refund_amount?: number;
    payment_refund_amount?: number;
    status: ReconItemStatus;
    diff_reason?: string;
    processed: boolean;
    process_note?: string;
    responsible_person?: string;
    close_status: ReconDiffCloseStatus;
    closed_at?: string;
    closed_by?: string;
    created_at: string;
    updated_at: string;
}
export interface OperationLog {
    id: number;
    entity_type: 'refund' | 'recon_batch' | 'recon_item' | 'refund_review';
    entity_id: string;
    action: string;
    detail: string;
    operator?: string;
    created_at: string;
}
export interface ExportRecord {
    id: number;
    type: 'refund' | 'recon' | 'refund_batch' | 'review' | 'diff';
    batch_id?: string;
    file_path: string;
    row_count: number;
    filters?: string;
    generated_at: string;
    created_at: string;
}
export interface CreateRefundRequest {
    order_id: string;
    amount: number;
    reason: string;
    operator?: string;
}
export interface ReviewRefundRequest {
    reject_reason?: string;
}
export interface SecondaryReviewRequest {
    action: 'approve' | 'reject';
    reviewer: string;
    comment?: string;
}
export interface ProcessDiffRequest {
    process_note?: string;
    responsible_person?: string;
    close_status?: ReconDiffCloseStatus;
    closed_by?: string;
}
export interface ReconImportRequest {
    items: {
        order_no: string;
        payment_amount: number;
        payment_refund_amount?: number;
    }[];
}
export interface ReconDiffResult {
    item: ReconItem;
    order?: Order;
    refunds?: Refund[];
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
export interface OrderRefundSummary {
    order: Order;
    refunds: Refund[];
    total_refunded: number;
    max_refundable: number;
    has_pending: boolean;
    pending_count: number;
}
export interface ExportRefundRequest {
    status?: string;
    order_id?: string;
    start_date?: string;
    end_date?: string;
    include_reviews?: boolean;
}
export interface ExportReconRequest {
    batch_id: string;
    status?: string;
    include_process_details?: boolean;
}
//# sourceMappingURL=index.d.ts.map