import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(
        new URL("./tests/server-only-stub.ts", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts", "scripts/**/*.test.ts"],
    env: {
      NODE_ENV: "test",
      AUTH_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
      VISITOR_SALT: "test-visitor-salt-0123456789abcdef",
    },
  },
});
