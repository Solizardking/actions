import { defineConfig } from "@trigger.dev/sdk";

const project = process.env.TRIGGER_PROJECT_REF;
if (!project || !/^proj_[A-Za-z0-9]+$/.test(project)) {
  throw new Error("Set TRIGGER_PROJECT_REF to the project reference from the Trigger.dev dashboard");
}
export default defineConfig({
  project,
  dirs: ["./tasks"],
  runtime: "node-22",
  maxDuration: 30,
  retries: { enabledInDev: true, default: { maxAttempts: 2 } },
});
