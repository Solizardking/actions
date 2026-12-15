# CLAWD Payout Action — preview v0

Prepare a SOL or classic SPL Token payment in GitHub CI. This version is deliberately unsigned: no private key, signing, broadcasting, or automatic contributor payouts. It is not yet a production payout engine.

```yaml
- name: Prepare CLAWD payout
  id: payout
  uses: Solizardking/actions/clawd-payout@REVIEWED_FULL_COMMIT_SHA
  with:
    sender-wallet-address: ${{ vars.CLAWD_PUBLIC_WALLET }}
    recipient-wallet-address: ${{ inputs.recipient }}
    amount: '0.1'
    token: SOL
    network: devnet
    payment-id: manual-payout-001
```

Use a trusted workflow with read-only permissions and a reviewed full commit SHA. Requires Node 22+ on the runner. The action accepts public keys only; do not provide SENDER_WALLET_SECRET. It supports devnet (default), testnet and unsigned mainnet-beta previews via fixed public RPC endpoints. Timeout bounds the RPC sequence, not confirmation.

Outputs: plan-ready=true means an unsigned transaction was prepared. success is always false and transaction is always empty because there is no settlement. plan is a JSON record; unsigned-transaction is the base64 legacy transaction with a zeroed signature; intent-digest identifies the canonical economic intent. Message expiry requires re-planning. Fee/rent/balance checks are point-in-time estimates and do not reserve balances. Only the sender's associated token account is supported. Token-2022 and extensions are rejected. Recipient ATA creation is included as an idempotent instruction if needed.

## Release gates

- Independent SDK byte-for-byte parity for SOL/SPL message serialization and PDA derivation, local-validator simulation, devnet rehearsal, and review before a release.
- Replace/validate custom message/PDA construction against a pinned official SDK before production use.
- Keep signer outside GitHub runners. Use a reviewed Squads vault proposal or separately authenticated signing service; bind exact message, intent, chain, fee and recipient and enforce limits independently.
- Durable atomic reservation/idempotency ledger keyed by repository ID, PR number and reward policy version; reconcile unknown submission outcomes before retry. Digest alone does not prevent duplicate payouts.
- For contributor rewards, treat PR descriptions as untrusted, require verified wallet ownership, maintainer-approved reward and protected environment. Never interpolate PR text into shell or run PR-head code with secrets. Do not copy the provided pull_request_target payout example.
- AXIOM/HADES receipt integration and independently verified authorization are future work; no formal verification claim is made.

## Provenance

New CLAWD implementation; no Uranium Corporation action source was copied. This repository retains its upstream MIT license. Related forks: [Solana Actions/Blinks](https://github.com/Solizardking/solana-actions), [SPL Token](https://github.com/Solizardking/token), [libraries](https://github.com/Solizardking/libraries), [programmatic-signer](https://github.com/Solizardking/programmatic-signer) (devnet only, unaudited per its README), [token-group](https://github.com/Solizardking/token-group), [Squads action](https://github.com/Solizardking/squads-program-action). These are references, not runtime dependencies.

Run offline mock tests: `node --test clawd-payout/plan.test.mjs`.

## Independent SDK parity gate

The test-only SDK dependencies are pinned directly to @solana/web3.js 1.98.4 and @solana/spl-token 0.4.14. Transitive versions are not locked yet; the release gate requires a reviewed lockfile. CI installs with lifecycle scripts disabled. The runtime remains dependency-free. Tests compare 256 deterministic ATA vectors (including off-curve owners) and seven SOL/SPL unsigned wire cases against TransactionMessage.compileToLegacyMessage and official SPL instructions. No real private keys, signatures, RPC traffic or transaction submission in these tests. Local-validator and devnet rehearsals, independent review and formal verification remain separate gates.

## Local validator gate

CI runs Agave v2.3.13 from a SHA-256-checked release archive, with synthetic genesis accounts and a loopback-only RPC allowlist. The suite simulates unsigned SOL, SPL with an existing ATA, and SPL with ATA creation, checks exact simulated post-state, rejects three invalid plans and verifies that the actual ledger is unchanged. Signature verification is deliberately disabled for simulation only; this is not authorization, live settlement, or a formal proof. The JSON receipt records the checkout commit, validator version, genesis hash, message/intent digests, compute units and case outcomes. Run locally with the pinned validator on PATH and test dependencies installed: `bash clawd-payout/local-validator.sh` (requires free port 8899; use an isolated test machine). No faucet, signing keys, or public RPC is used by the harness. The injected planner network label is devnet for input compatibility only; receipt explicitly identifies the synthetic local chain. Transitive SDK lockfile and independent review remain release requirements.
