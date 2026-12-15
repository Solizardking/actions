import { task } from "@trigger.dev/sdk";
import { prepare } from "../../clawd-treasury/review.mjs";

export const treasuryReview = task({
  id: "clawd-treasury-review",
  maxDuration: 30,
  run: async (payload: {policy: unknown; request: unknown; context: unknown}) => {
    // Untrusted inputs: this computes a review package only.
    // No RPC, key material, database writes, signing, or settlement.
    const review = prepare(payload.policy, payload.request, payload.context);
    return { ...review, executionAuthorized: false, reservationAcquired: false };
  },
});
