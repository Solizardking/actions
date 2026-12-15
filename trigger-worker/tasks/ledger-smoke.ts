import { task } from "@trigger.dev/sdk";
import { neon } from "@neondatabase/serverless";
import { createHash } from "node:crypto";
import { prepare } from "../../clawd-treasury/review.mjs";

const fixture = {
  "policy": {
    "schema": "clawd/treasury-policy/v1",
    "repositoryId": "123",
    "policyVersion": "synthetic-v1",
    "network": "devnet",
    "multisig": "US517G5965aydkZ46HS38QLi7UQiSojurfbQfKCELFx",
    "vaultIndex": 0,
    "maxSol": "1"
  },
  "request": {
    "repositoryId": "123",
    "pullRequest": "42",
    "mergeCommit": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "recipient": "YMN9Qj5jPNp7j14VPcML1B6xGgcPWVZUGLFU3Mnyfaf",
    "amount": "0.1"
  },
  "context": {
    "repositoryId": "123",
    "policyCommit": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  }
} as const;

// Only fixed synthetic data; no caller-controlled policy, real payment slot,
// wallet key, Solana RPC or proposal/execution API.
export const ledgerSmoke = task({
  id: "clawd-ledger-smoke",
  maxDuration: 30,
  run: async (payload: { caseId: string }) => {
    if (!payload || typeof payload.caseId !== "string" ||
        !/^[a-z0-9-]{1,80}$/.test(payload.caseId)) throw new Error("Invalid synthetic case ID");
    const url = process.env.CLAWD_REVIEW_VALIDATION_DATABASE_URL;
    if (!url) throw new Error("Validation database not configured");
    const review = prepare(fixture.policy, fixture.request, fixture.context);
    const paymentId = "smoke:" + payload.caseId;
    const conflictingDigest = createHash("sha256").update("synthetic-conflict:" + review.intentDigest).digest("hex");
    const sql = neon(url);
    // Separate autocommit statements: SELECT observes the winner of ON CONFLICT
    // even when another worker reserved the key first.
    const first = await sql`INSERT INTO clawd_reward_review.synthetic_reservations(payment_id,intent_digest)
      VALUES (${paymentId}, ${review.intentDigest}) ON CONFLICT (payment_id) DO NOTHING RETURNING payment_id`;
    const same = await sql`INSERT INTO clawd_reward_review.synthetic_reservations(payment_id,intent_digest)
      VALUES (${paymentId}, ${review.intentDigest}) ON CONFLICT (payment_id) DO NOTHING RETURNING payment_id`;
    const conflict = await sql`INSERT INTO clawd_reward_review.synthetic_reservations(payment_id,intent_digest)
      VALUES (${paymentId}, ${conflictingDigest}) ON CONFLICT (payment_id) DO NOTHING RETURNING payment_id`;
    const rows = await sql`SELECT intent_digest FROM clawd_reward_review.synthetic_reservations WHERE payment_id = ${paymentId}`;
    if (same.length || conflict.length || rows.length !== 1 || rows[0].intent_digest !== review.intentDigest)
      throw new Error("Synthetic ledger invariant failed");
    return {
      schema: "clawd/synthetic-ledger-evidence/v1", paymentId,
      first: first.length === 1 ? "INSERTED" : "ALREADY_PRESENT",
      duplicateRejected: true, conflictRejected: true, originalPreserved: true,
      intentDigest: review.intentDigest, syntheticOnly: true,
      executionAuthorized: false, proposalCreated: false, reservationAcquired: false,
      axiomVerified: false, hadesCertified: false
    };
  },
});
