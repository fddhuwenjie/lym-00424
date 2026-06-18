"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReconBatchStatus = exports.ReconItemStatus = exports.RefundStatus = exports.OrderStatus = void 0;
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
})(RefundStatus || (exports.RefundStatus = RefundStatus = {}));
var ReconItemStatus;
(function (ReconItemStatus) {
    ReconItemStatus["MATCHED"] = "matched";
    ReconItemStatus["MISMATCH_AMOUNT"] = "mismatch_amount";
    ReconItemStatus["MISSING_ORDER"] = "missing_order";
    ReconItemStatus["MISSING_PAYMENT"] = "missing_payment";
    ReconItemStatus["DUPLICATE"] = "duplicate";
})(ReconItemStatus || (exports.ReconItemStatus = ReconItemStatus = {}));
var ReconBatchStatus;
(function (ReconBatchStatus) {
    ReconBatchStatus["IMPORTED"] = "imported";
    ReconBatchStatus["PROCESSING"] = "processing";
    ReconBatchStatus["COMPLETED"] = "completed";
    ReconBatchStatus["FAILED"] = "failed";
})(ReconBatchStatus || (exports.ReconBatchStatus = ReconBatchStatus = {}));
//# sourceMappingURL=index.js.map