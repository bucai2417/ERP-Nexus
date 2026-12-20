import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 每个测试文件独立创建 PGlite(WASM) 实例，内存开销较大；
    // 限制 fork 并发数，避免 37 个测试文件全并行时触发 V8 OOM（Fatal process out of memory: Zone）。
    pool: 'forks',
    poolOptions: {
      forks: {
        maxForks: 2,
        minForks: 1,
        // 每个 PGlite 实例常驻 WASM 堆内存；默认堆上限在机器内存紧张时会让 worker 直接崩溃
        // （表现为 “Worker exited unexpectedly” 且没有任何测试输出）。
        // 并发数与堆上限需一起考虑：本机约 16 GB，2 个 worker × 3 GB 可稳定跑完 39 个测试文件。
        execArgv: ['--max-old-space-size=3072'],
      },
    },
  },
});
