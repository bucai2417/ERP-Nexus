declare module '@electric-sql/pglite/vector' {
  export const vector: {
    name: string;
    setup: (pg: unknown, emscriptenOpts: unknown) => Promise<{ emscriptenOpts: unknown; bundlePath: URL }>;
  };
}
