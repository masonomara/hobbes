import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { writeFileSync } from "node:fs";
import { defineConfig } from "vitest/config";
import { experimental_readRawConfig } from "wrangler";

// wrangler.jsonc lists this secret as required, and tests have no .dev.vars.
process.env.GITHUB_CLIENT_SECRET ??= "test-secret";

// Tests fake the container, so they run without Docker. The plugin reads that choice only from a
// config file, and paths in it are relative to the file, so a copy goes beside wrangler.jsonc.
const { rawConfig } = experimental_readRawConfig({ config: "./wrangler.jsonc" });
writeFileSync("./wrangler.test.json", JSON.stringify({ ...rawConfig, dev: { enable_containers: false } }));

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.test.json" },
      miniflare: { bindings: { TEST_MIGRATIONS: await readD1Migrations("./migrations") } },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/apply-migrations.ts"],
  },
}));
