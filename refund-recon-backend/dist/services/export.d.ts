import { ExportRecord, ExportRefundRequest, ExportReconRequest } from '../types';
export declare function exportRefundsCsv(status?: string, filters?: ExportRefundRequest): {
    filePath: string;
    rowCount: number;
    generatedAt: string;
    filters: Record<string, unknown>;
};
export declare function exportReconDiffCsv(batchId: string, filters?: ExportReconRequest): {
    filePath: string;
    rowCount: number;
    generatedAt: string;
    filters: Record<string, unknown>;
};
export declare function exportFullReportCsv(batchId: string, filters?: ExportReconRequest): {
    filePath: string;
    rowCount: number;
    generatedAt: string;
    filters: Record<string, unknown>;
};
export declare function listExportRecords(): ExportRecord[];
//# sourceMappingURL=export.d.ts.map