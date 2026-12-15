# CLAWD × Trigger.dev (development review worker)

This is a review-only worker. The GitHub integration is connected to the CLAWD Trigger.dev project; deployment success has not been verified. The task clawd-treasury-review runs the existing deterministic SOL treasury review function and returns a review-only package. No RPC, wallet secrets, database reservation, proposal creation, or payment executor is present. Input policy, request and context are untrusted; every authorization flag remains false.

## Connect

1. The public project reference in trigger.config.ts is proj_lttxyriarlntlvvrzkht, confirmed by the GitHub deployment check.
2. From this directory, install the pinned direct packages with npm install. Review the generated lockfile before deployment. The Trigger CLI may require approved build scripts for its toolchain.
3. Run npm exec -- trigger login, then npm run dev. Select the Development environment and confirm the task appears. No manual production deploy.
4. Use the dashboard Test page for a synthetic policy/request/context, or a narrowly scoped Development Trigger-only API key stored outside Git. Never place the API key in the repo or in chat. Do not add wallet secrets to Trigger.
5. For an AI client that supports remote OAuth MCP, the official endpoint is https://mcp.trigger.dev/mcp. Sign in and keep mutation approvals enabled. This repository does not grant MCP access automatically.

Docs: https://trigger.dev/docs/quick-start and https://trigger.dev/changelog/remote-mcp.

Trigger retries and idempotency are orchestration features, not durable payment replay protection. Use the stable payment slot from the review package and independently verify the policy, PR, recipient ownership, treasury and exact instruction before any later reservation. The local SQLite reference in clawd-treasury is not a shared cloud database. Do not use a worker's temporary filesystem as a production reservation ledger. A shared durable database, authenticated review service and reconciliation are separate release gates.

A GitHub-triggered production build failed because the dashboard pointed at a local filesystem path; no successful deployment or live task run has been verified. The worker must pass development smoke tests before staging, and must not be given settlement credentials.

## GitHub automatic deployment

Repository: Solizardking/actions. Tracking branch: main. In the Trigger.dev project's GitHub build settings, set the config file path to `trigger-worker/trigger.config.ts` (repository-relative). If the UI separately asks for a working/project directory, use `trigger-worker` and config filename `trigger.config.ts` relative to it. Do not use a local absolute path. The connected integration handles deployment authentication, so no GitHub deployment API key is required. Merging into main can automatically deploy this review-only task into production. Verify the deployment check and do not give the task wallet or settlement credentials. See https://trigger.dev/changelog/github-integration.
