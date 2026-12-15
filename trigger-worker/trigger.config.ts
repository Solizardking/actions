import { defineConfig } from "@trigger.dev/sdk";

// Public project reference confirmed by the Trigger.dev GitHub check.
// No API key or wallet secret belongs in this file.
export default defineConfig({
  project: "proj_lttxyriarlntlvvrzkht",
  dirs: ["./tasks"],
  runtime: "node-22",
  maxDuration: 30,
  retries: { enabledInDev: true, default: { maxAttempts: 2 } },
});
