"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReconDiffCloseStatus = exports.ReconBatchStatus = exports.ReconItemStatus = exports.ReviewStatus = exports.RiskLevel = exports.RefundStatus = exports.OrderStatus = void 0;
var OrderStatus;
(function (OrderStatus) {
    OrderStatus["PENDING"] = "pending";
    OrderStatus["PAID"] = "paid";
    OrderStatus["CLOSED"] = "closed";
    OrderStatus["CANCELLED"] = "cancelled";
})(OrderStatus || (exports.OrderStatus = OrderStatus = {}));
var RefundStatus;
(function (RefundStatus) {
    RefundStatus["PENDING"] = "pending";
    RefundStatus["APPROVED"] = "approved";
    RefundStatus["REJECTED"] = "rejected";
    RefundStatus["RESUBMITTED"] = "resubmitted";
    RefundStatus["COMPLETED"] = "completed";
    RefundStatus["CANCELLED"] = "cancelled";
    RefundStatus["PENDING_REVIEW"] = "pending_review";
    RefundStatus["REVIEW_REJECTED"] = "review_rejected";
})(RefundStatus || (exports.RefundStatus = RefundStatus = {}));
var RiskLevel;
(function (RiskLevel) {
    RiskLevel["LOW"] = "low";
    RiskLevel["MEDIUM"] = "medium";
    RiskLevel["HIGH"] = "high";
})(RiskLevel || (exports.RiskLevel = RiskLevel = {}));
var ReviewStatus;
(function (ReviewStatus) {
    ReviewStatus["NOT_REQUIRED"] = "not_required";
    ReviewStatus["PENDING"] = "pending";
    ReviewStatus["APPROVED"] = "approved";
    ReviewStatus["REJECTED"] = "rejected";
})(ReviewStatus || (exports.ReviewStatus = ReviewStatus = {}));
var ReconItemStatus;
(function (ReconItemStatus) {
    ReconItemStatus["MATCHED"] = "matched";
    ReconItemStatus["MISMATCH_AMOUNT"] = "mismatch_amount";
    ReconItemStatus["MISSING_ORDER"] = "missing_order";
    ReconItemStatus["MISSING_PAYMENT"] = "missing_payment";
    ReconItemStatus["DUPLICATE"] = "duplicate";
    ReconItemStatus["REFUND_NOT_PAID"] = "refund_not_paid";
    ReconItemStatus["REFUND_PAID_NO_ORDER"] = "refund_paid_no_order";
    ReconItemStatus["REFUND_AMOUNT_MISMATCH"] = "refund_amount_mismatch";
})(ReconItemStatus || (exports.ReconItemStatus = ReconItemStatus = {}));
var ReconBatchStatus;
(function (ReconBatchStatus) {
    ReconBatchStatus["IMPORTED"] = "imported";
    ReconBatchStatus["PROCESSING"] = "processing";
    ReconBatchStatus["COMPLETED"] = "completed";
    ReconBatchStatus["FAILED"] = "failed";
})(ReconBatchStatus || (exports.ReconBatchStatus = ReconBatchStatus = {}));
var ReconDiffCloseStatus;
(function (ReconDiffCloseStatus) {
    ReconDiffCloseStatus["OPEN"] = "open";
    ReconDiffCloseStatus["IN_PROGRESS"] = "in_progress";
    ReconDiffCloseStatus["CLOSED"] = "closed";
})(ReconDiffCloseStatus || (exports.ReconDiffCloseStatus = ReconDiffCloseStatus = {}));
//# sourceMappingURL=index.js.map