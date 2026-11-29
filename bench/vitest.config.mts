import { defineConfig } from "vitest/config";

// npm run bench:llm: the 24 demo-script lines through every configured LLM provider.
// Kept out of `npm test`: it needs keys, spends free-tier quota and takes minutes.
export default defineConfig({
  test: {
    include: ["bench/**/*.bench.ts"],
    environment: "node",
    testTimeout: 30 * 60_000,
    reporters: ["verbose"],
  },
});
