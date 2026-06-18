import { ReconBatch, ReconItem, ReconImportRequest, ReconDetailResult } from '../types';
export declare function importReconciliation(req: ReconImportRequest): ReconBatch;
export declare function getReconBatch(batchId: string): ReconBatch;
export declare function listReconBatches(): ReconBatch[];
export declare function getReconDetail(batchId: string): ReconDetailResult;
export declare function markDiffProcessed(itemId: string): ReconItem;
export declare function getReconItems(batchId: string, status?: string): ReconItem[];
//# sourceMappingURL=reconciliation.d.ts.map