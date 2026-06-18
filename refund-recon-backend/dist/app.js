"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.app = void 0;
const express_1 = __importDefault(require("express"));
const db_1 = require("./db");
const refund_1 = __importDefault(require("./routes/refund"));
const reconciliation_1 = __importDefault(require("./routes/reconciliation"));
const app = (0, express_1.default)();
exports.app = app;
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
app.use(express_1.default.json());
app.use('/api', refund_1.default);
app.use('/api', reconciliation_1.default);
app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});
let server;
function start() {
    (0, db_1.initDb)();
    console.log('Database initialized');
    server = app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
    process.on('SIGINT', gracefulShutdown);
    process.on('SIGTERM', gracefulShutdown);
}
function gracefulShutdown() {
    console.log('Shutting down gracefully...');
    if (server) {
        server.close();
    }
    (0, db_1.closeDb)();
    console.log('Database connection closed');
    process.exit(0);
}
start();
//# sourceMappingURL=app.js.map