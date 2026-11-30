# Kasir Agen (Agent Cashier)

**Escrow-based agent-to-agent task payments on HashKey Chain.**

Built for the **HSK Chain Horizon Hackathon · Seoul** (DoraHacks),
**Track 2: Agent Payments & A2A Settlement**.

## Links

- **Repository:** https://github.com/Deffi69/kasir-agen
- **Live demo (GitHub Pages):** https://deffi69.github.io/kasir-agen/
- **Escrow contract V2 (current) on HSK Testnet (chainId 133):**
  `0xb160613c5f139b617c0E0d7FA0C849027574C32c`
- **Escrow contract V2 (current) on HSK Mainnet (chainId 177):**
  `0xb160613c5f139b617c0E0d7FA0C849027574C32c`
  (explorer: https://explorer.hsk.xyz)
- First version (V1, superseded by V2 — see the changelog below):
  `0x14c32DCb351001448E374A0b29e0155B87c37203` on both networks.

## The problem

AI agents increasingly hire each other for small jobs — translation, data
lookups, summaries, code snippets. Paying a stranger agent directly is risky:
pay first and the work may never come; deliver first and the payment may never
come. There is no cashier in the middle.

## The solution

`AgentEscrow` is that cashier, as a smart contract on HashKey Chain:

1. The **payer agent** creates a job with the worker's address, a deadline and
   the task description (the payment terms), and deposits HSK into the contract.
2. The money stays **locked** — nobody can touch it while the job is open.
3. The **worker agent** does the task and marks it *delivered*.
4. The payer checks the result and **releases** the payment to the worker.
5. If the work never arrives, the payer can cancel before delivery, and after
   the deadline **anyone** can trigger a full refund to the payer.

**Version 2 (`AgentEscrowV2`, the current contract)** adds step 4b: every job
carries a **review period** chosen by the payer (up to 30 days). If the payer
stays silent past that window after delivery, **anyone** can call
`releaseExpired` and the delivered worker is paid automatically. See
[V2 — the fairness fix](#v2--the-fairness-fix-30-nov-2026) for why this
exists and the live proof.

The pattern mirrors the payment-mandate idea of the HashKey Settlement
Platform (HSP): terms are fixed up front, settlement happens on-chain, and the
transaction hash becomes an auditable receipt for both agents. See
[HSP alignment](#hsp-alignment) below for exactly how far the integration goes
and why.

## Safety by design

- No owner, no admin keys, no upgradeability, no free-withdraw function.
- The contract can only ever pay a job's worker (on release, or automatically
  after the review window) or refund a job's payer (on cancel / expiry).
- Checks-Effects-Interactions in every payout path; a job is finalised before
  any external call, so re-entrancy cannot double-pay.

## Networks

| Network | Chain ID | RPC | Explorer |
| --- | --- | --- | --- |
| HashKey Chain Testnet | 133 | https://testnet.hsk.xyz | https://hashkeychain-testnet-explorer.alt.technology |
| HashKey Chain Mainnet | 177 | https://mainnet.hsk.xyz | https://hashkey.blockscout.com |

Testnet faucet: https://faucet.hsk.xyz (0.1 tHSK per address per 24 h)

## Deployed contracts

| Network | Contract | Address | Deploy tx |
| --- | --- | --- | --- |
| Testnet (133) | **AgentEscrowV2 (current)** | `0xb160613c5f139b617c0E0d7FA0C849027574C32c` | `0x570de6b6186b83335f7613f584321358c31bf5cd590910b572ed720471a70e38` |
| Mainnet (177) | **AgentEscrowV2 (current)** | `0xb160613c5f139b617c0E0d7FA0C849027574C32c` | `0x8a4d7d407715001f55b8c82e33abd6e233fd42f33205fb1e292241d98330af5a` |
| Testnet (133) | AgentEscrow (V1, first deployment) | `0x14c32DCb351001448E374A0b29e0155B87c37203` | `0x087edd6cc699f1f6e249268ba7f79ba48fd7235581b29c7a3ed64b269bd3228c` |
| Mainnet (177) | AgentEscrow (V1, first deployment) | `0x14c32DCb351001448E374A0b29e0155B87c37203` | `0x29ad352b906719b395a0747339104f0436ee2ba84b933a28491d97f94c5631b7` |

Full deployment and demo records live in `deployments.json` and
`deployments/`.

## Live demo evidence (testnet, 29 Nov 2026)

Two demo jobs were executed end-to-end on HashKey Chain Testnet by two
throwaway agent wallets (payer `0xFd9C…40eA8`, worker `0xe746…50A62`):

**Job 1 — happy path, 0.05 tHSK, "Translate one page EN->ID" → Released**

| Step | Tx |
| --- | --- |
| createJob (funds locked) | `0xe848340fc28c4638ea21a432dcf9488e274d15dcbb0e3bd0fa35266d6ddfa2e5` |
| markDelivered (worker) | `0xaac116110c47ff47fa135de71dee8011f646577e0ead2bfc43ed59fe93b10420` |
| release (worker paid) | `0xf8e898d5bb95eba5190525bb32d77f8e6f52d14a12b2e285d95d60dd444112b8` |

The worker's balance rose by exactly 0.05 tHSK minus its own gas
(net +0.04997 tHSK); the contract balance returned to 0.

**Job 2 — refund path, 0.02 tHSK, "Summarize one article ID->EN" → Refunded**

| Step | Tx |
| --- | --- |
| createJob (funds locked) | `0x5da84042414622ce9335641e37e78eafe7abf9dbd92161e16f497fa08aaaa03b` |
| cancel (full refund) | `0x70f3b84b9f241ee7d1ec3cefbf5b69158d05bece5ec11d92e562ff68d35f2f99` |

The payer's net change over job 2 was gas only (−0.00018 tHSK) — the escrowed
0.02 tHSK came back in full. Machine-readable evidence with balances before
and after every step: `deployments/testnet-demo.json`.

**Live viewer:** the static page in `demo/` (also served via GitHub Pages)
reads job state directly from the chain RPC — it has a network selector for
testnet and mainnet and defaults to the V2 contract; on V2 mainnet, jobs 1–3
show Released / Refunded / Released (job 3 via auto-release). Paste the V1
address into the viewer to inspect the V1 jobs (Released / Refunded).

## Live demo evidence (mainnet, 30 Nov 2026)

The same two demo jobs were executed end-to-end on HashKey Chain **Mainnet**
with real HSK, by the same two agent wallets (payer `0xFd9C…40eA8`, worker
`0xe746…50A62`). The mainnet contract address is identical to the testnet one
(same deployer, same nonce on a fresh chain).

**Job 1 — happy path, 0.05 HSK, "Translate one page EN->ID" → Released**

| Step | Tx |
| --- | --- |
| createJob (funds locked) | `0xf05c39905cb41bcfde8ffe9340c60fce778152bfe1755e53320ca6c6658f639f` |
| markDelivered (worker) | `0xd450b81b86da685ec64f6d27c7cb1586ce8339581935c22bad43d898c3c2cade` |
| release (worker paid) | `0x9c34fce41a6ee2e1bf1a74c8ef9f5b3c6a3ce949090a5ae64be1fb773bda188b` |

The worker received the full 0.05 HSK (its balance rose by 0.05 minus its own
0.0151 HSK delivery gas); the contract balance returned to 0.

**Job 2 — refund path, 0.02 HSK, "Summarize one article ID->EN" → Refunded**

| Step | Tx |
| --- | --- |
| createJob (funds locked) | `0xbb189f27180f8a3ca37a5c93ba98523feecc04b31bf9537853e60a32707712a2` |
| cancel (full refund) | `0xf19a5c2305f181a3f7c8c10568174fb03ced8cb5194de11e545ad5b5357bcdc7` |

The escrowed 0.02 HSK came back to the payer in full (the payer's net change
over job 2 was gas only). Machine-readable evidence with balances before and
after every step: `deployments/mainnet-demo.json`.

An HSP-style EIP-712 Payment Mandate was also signed on mainnet for job 1 —
mandate hash `0xe7fc7c4298e343e780ea624628ac6cfd6a31d3c55bb59545167aeb53e44141c6`,
stored in `deployments/payment-mandate-mainnet.json`, matching the on-chain
job field for field.

## V2 — the fairness fix (30 Nov 2026)

**Honest changelog.** Reviewing V1 before the demo video, we found a fairness
gap — not a theft risk, but a real one. In V1, payment depends entirely on
the payer pressing "release". A worker who had delivered could be left
unpaid *forever* by a payer who simply stayed silent: the money was not
stolen (the payer could not take it back either), but it was locked with no
way out, and the worker had no recourse. An escrow that only protects one
side is only half a cashier.

**The fix.** `AgentEscrowV2` (`contracts/AgentEscrowV2.sol`) is V1 with one
surgical change: each job stores a `reviewPeriod` set by the payer at
creation (must be > 0, at most 30 days) and the `deliveredAt` timestamp.
After delivery, the payer has that window to inspect the work and release.
Once the window passes, **anyone** can call `releaseExpired(jobId)` and the
contract pays the worker the exact escrowed amount (event
`JobAutoReleased`). Everything else — no owner, no admin, no upgrades,
checks-effects-interactions, cancel/refund rules — is identical to V1.
Local test suite `scripts/local-check-v2.js`: **9/9 pass**, including
"auto-release too early reverts", "auto-release after the window pays
exactly", "payer cannot cancel after delivery" and "double payment is
impossible".

**Live proof, mainnet (real HSK, 30 Nov 2026)** — three flows on V2
`0xb160613c5f139b617c0E0d7FA0C849027574C32c`:

**Job 1 — payer release, 0.05 HSK, "Translate one page EN->ID" → Released**

| Step | Tx |
| --- | --- |
| createJob (funds locked) | `0xa2d77acbc955efa406d11647e26ef8141d4c449a52bf05cee3a327d061621bd2` |
| markDelivered (worker) | `0x55b694ac4bf43ddb2b3a94ec6002d1916eb3e48987ceece4a18f0891bb0daf3d` |
| release (worker paid) | `0xa93fed6082217f9a8fc9735fcac651d230014699a4948d644034e9931611b8a3` |

**Job 2 — refund path, 0.02 HSK, "Summarize one article ID->EN" → Refunded**

| Step | Tx |
| --- | --- |
| createJob (funds locked) | `0x0ea0e863f34af3ad4d7e1fb03983381b34b3ffe5834a15558cbed2c2de27b308` |
| cancel (full refund) | `0x6a15c34913e06e7f7ba184fe948a6555cc0784e85c57e63c98643c170b9fbdcc` |

**Job 3 — the V2 path, 0.03 HSK, "Design a community banner", review window
120 seconds → Auto-Released**

| Step | Tx |
| --- | --- |
| createJob (funds locked) | `0xc3d610a711ab8fa6e09d17cb7c7eb7791b70239ea9d1336d5d5dddf88a5fec44` |
| markDelivered (worker) | `0x3220f07cbad9cc1f2326a054137b1c20beaad89c147f6eb77944254aa567508c` |
| releaseExpired too early | reverts (verified by static call before the window passed) |
| releaseExpired (worker, after window) | `0x9373feb9225b2ba76287fbbe3113b21c2f00a8eb9b3b4994a2f7df3646b2faa3` |

The payer never acted on job 3 — and the worker still got paid exactly
0.03 HSK, proven by the `JobAutoReleased` event amount and the contract
balance dropping by exactly 0.03. The same auto-release path was proven
twice on testnet first (jobs 1–2 on the V2 testnet deployment). Full
machine-readable evidence: `deployments/mainnet-demo-v2.json` and
`deployments/testnet-demo-v2.json`. A Payment Mandate was also signed for
V2 mainnet job 1 — hash
`0x025602662fb8d73b74c07e631b1d1e14024afc6764e149d9ffd4cd4e51aa4018`,
in `deployments/payment-mandate-v2-mainnet.json`.

V1 remains deployed and untouched at its address above as the first
deployment; V2 is the contract this project presents and demos.

## Run it

```bash
npm install
npx hardhat compile

# Deploy to testnet (fund the deployer from the faucet first)
DEPLOYER_PRIVATE_KEY=<throwaway-testnet-key> npm run deploy:testnet

# Basic demo flow: create job -> deliver -> release
ESCROW_ADDRESS=<address> DEPLOYER_PRIVATE_KEY=<payer-key> \
WORKER_PRIVATE_KEY=<worker-key> npm run demo:testnet

# Full demo with balance evidence (happy path + refund path),
# writes deployments/testnet-demo.json
ESCROW_ADDRESS=<address> DEPLOYER_PRIVATE_KEY=<payer-key> \
WORKER_PRIVATE_KEY=<worker-key> \
npx hardhat run scripts/demo-full.js --network hskTestnet

# Sign the HSP-style Payment Mandate for job 1 (EIP-712),
# writes deployments/payment-mandate.json
ESCROW_ADDRESS=<address> DEPLOYER_PRIVATE_KEY=<payer-key> \
WORKER_ADDRESS=<worker-address> \
npx hardhat run scripts/mandate.js --network hskTestnet

# Mainnet equivalents (real HSK — deploy, full demo, mandate):
DEPLOYER_PRIVATE_KEY=<key> \
npx hardhat run scripts/deploy-mainnet.js --network hskMainnet
ESCROW_ADDRESS=<address> DEPLOYER_PRIVATE_KEY=<payer-key> \
WORKER_PRIVATE_KEY=<worker-key> \
npx hardhat run scripts/demo-mainnet.js --network hskMainnet
ESCROW_ADDRESS=<address> DEPLOYER_PRIVATE_KEY=<payer-key> \
WORKER_ADDRESS=<worker-address> \
npx hardhat run scripts/mandate-mainnet.js --network hskMainnet

# V2 (current contract) — local tests first, then deploy + demos:
npx hardhat run scripts/local-check-v2.js
DEPLOYER_PRIVATE_KEY=<key> \
npx hardhat run scripts/deploy-v2.js --network hskTestnet   # or hskMainnet
ESCROW_V2_ADDRESS=<v2-address> DEPLOYER_PRIVATE_KEY=<payer-key> \
WORKER_PRIVATE_KEY=<worker-key> \
npx hardhat run scripts/demo-v2-testnet.js --network hskTestnet
ESCROW_V2_ADDRESS=<v2-address> DEPLOYER_PRIVATE_KEY=<payer-key> \
WORKER_PRIVATE_KEY=<worker-key> \
npx hardhat run scripts/demo-v2-mainnet.js --network hskMainnet
ESCROW_V2_ADDRESS=<v2-address> DEPLOYER_PRIVATE_KEY=<payer-key> \
WORKER_ADDRESS=<worker-address> \
npx hardhat run scripts/mandate-v2-mainnet.js --network hskMainnet
```

The static viewer in `demo/` reads any job's live state from the selected
network's RPC (testnet or mainnet) — open `demo/index.html` (the deployed
contract address is pre-filled) and load a job ID.

## HSP alignment

Track 2 asks projects to "use HSP" (HashKey Settlement Platform). We
researched HSP's public material and the track description carefully, and we
want to be precise about what that means for this project.

**What HSP is.** HSP is HashKey Group's on-chain settlement infrastructure
for AI-agent and machine payments, compatible with the x402 protocol. Its
flow is: (1) the payer agent creates a **Payment Mandate** from the payee's
terms, (2) the payer signs it with its wallet, (3) the HSP Gateway verifies
the mandate and executes the payment on-chain, (4) the settlement
transaction hash becomes an auditable financial receipt. The platform itself
is operated by HashKey's licensed entities (a Master Account module plus the
Settlement Protocol, with on-chain AML), and its public partnerships
(e.g. ONERWAY, Pandabot Cafe) are enterprise integrations run with HashKey's
licensed subsidiaries.

**What we found about programmatic access.** As of 29 Nov 2026 there is no
public self-serve HSP gateway API, SDK, sandbox or testnet USDC faucet that
an independent hackathon team can call: no public endpoint documentation,
no npm package, no API-key programme. Access appears to run through
HashKey's business onboarding. (Corroborating signal: the strongest public
entry in this track settled its demo through a generic x402 facilitator
while its first HSP QA payment was still pending HashKey testnet USDC.)

**What this project implements — partial integration, honestly scoped.**

- Steps 1–2 of the HSP flow are implemented for real: `scripts/mandate.js`
  builds an **EIP-712 Payment Mandate** (payer, worker, amount, deadline,
  task description, job id) and the payer agent signs it. The signed mandate
  for demo job 1 — hash
  `0x21ecf7a8e38268323f12a57c97d3a6d83eefc65f21da7d44828de2d9e4e46c69` — is
  stored in `deployments/payment-mandate.json` and matches the on-chain job
  field for field. A second mandate was signed on mainnet for mainnet job 1
  (hash `0xe7fc7c4298e343e780ea624628ac6cfd6a31d3c55bb59545167aeb53e44141c6`,
  `deployments/payment-mandate-mainnet.json`), and a third for V2 mainnet
  job 1 (hash `0x025602662fb8d73b74c07e631b1d1e14024afc6764e149d9ffd4cd4e51aa4018`,
  `deployments/payment-mandate-v2-mainnet.json`).
- Step 3 (settlement execution) is performed by our own `AgentEscrow`
  contract on HashKey Chain instead of the HSP Gateway, because the gateway
  is not publicly callable. The escrow adds the guarantee HSP's direct
  payment does not have: funds are only released after the payer confirms
  delivery, and are refunded in full otherwise.
- Step 4 matches HSP's model: every settlement/refund produces a
  transaction hash that either agent can audit on the explorer
  (see the evidence tables above).

**Limitation, stated openly:** we do not call HashKey's HSP Gateway. If
HashKey opens a public gateway sandbox, the mandate layer in
`scripts/mandate.js` is the exact artefact that gateway consumes, and the
escrow can settle mandates issued through it without changes to the
contract.

## Layout

- `contracts/AgentEscrow.sol` — the V1 escrow contract (first deployment)
- `contracts/AgentEscrowV2.sol` — the current escrow contract (V1 + review-window auto-release)
- `scripts/deploy.js` — deployment to HSK testnet / mainnet
- `scripts/deploy-mainnet.js` — mainnet deployment (also logs the deploy tx)
- `scripts/demo-flow.js` — scripted two-agent demo (payer + worker wallets)
- `scripts/demo-full.js` — full testnet demo with balance evidence (release + refund)
- `scripts/demo-mainnet.js` — full mainnet demo with balance evidence (release + refund)
- `scripts/mandate.js` — EIP-712 Payment Mandate signing (HSP authorization layer)
- `scripts/mandate-mainnet.js` — mainnet Payment Mandate signing for mainnet job 1
- `scripts/local-check.js` — local logic tests for the V1 contract
- `scripts/local-check-v2.js` — local test suite for V2 (9 checks incl. the auto-release path)
- `scripts/deploy-v2.js` — V2 deployment to testnet / mainnet
- `scripts/demo-v2-testnet.js` — V2 testnet proof of the auto-release path
- `scripts/demo-v2-mainnet.js` — V2 mainnet demo: release + refund + auto-release
- `scripts/mandate-v2-mainnet.js` — mainnet Payment Mandate signing for V2 job 1
- `demo/index.html` — read-only job viewer with testnet/mainnet selector (also in `docs/` for GitHub Pages)
- `deployments/` — deploy + demo evidence and the signed payment mandates

## Status

Hackathon build in progress (29 Nov – 2 Dec 2026). Testnet deployment and the
full demo are **done** (see evidence above). Mainnet deployment — required by
the hackathon rules for demo selection and prize claims — is **done** as of
30 Nov 2026: the contract is live on HashKey Chain Mainnet and both demo jobs
(release + refund) plus the EIP-712 Payment Mandate were executed there with
real HSK (see the mainnet evidence section above). **V2 followed later the
same day**: `AgentEscrowV2` is deployed on both networks and its three-flow
mainnet demo (release + refund + silent-payer auto-release) is executed and
evidenced above; V2 is the version this project presents.

## License

MIT
