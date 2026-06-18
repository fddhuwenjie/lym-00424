import { ExportRecord } from '../types';
export declare function exportRefundsCsv(status?: string): {
    filePath: string;
    rowCount: number;
};
export declare function exportReconDiffCsv(batchId: string): {
    filePath: string;
    rowCount: number;
};
export declare function listExportRecords(): ExportRecord[];
//# sourceMappingURL=export.d.ts.map