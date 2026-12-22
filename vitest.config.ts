import { defineConfig } from 'vitest/config';

// Tests render real audio, which a busy machine can slow well past the default five seconds.
export default defineConfig({ test: { testTimeout: 30_000 } });
