import { defineConfig } from 'vitest/config';
// CPU 同士の通し対局のテストは、機械が混んでいると 5 秒を超える（M05・M07 が落ちた。2026-12-01 夜の監査）。制限を 30 秒に広げる
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30_000 } });
