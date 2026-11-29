# Kasir Agen (Agent Cashier)

**Escrow-based agent-to-agent task payments on HashKey Chain.**

Built for the **HSK Chain Horizon Hackathon · Seoul** (DoraHacks),
**Track 2: Agent Payments & A2A Settlement**.

## Links

- **Repository:** https://github.com/Deffi69/kasir-agen
- **Live demo (GitHub Pages):** https://deffi69.github.io/kasir-agen/
- **Escrow contract on HSK Testnet (chainId 133):**
  `0x14c32DCb351001448E374A0b29e0155B87c37203`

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

The pattern mirrors the payment-mandate idea of the HashKey Settlement
Platform (HSP): terms are fixed up front, settlement happens on-chain, and the
transaction hash becomes an auditable receipt for both agents. See
[HSP alignment](#hsp-alignment) below for exactly how far the integration goes
and why.

## Safety by design

- No owner, no admin keys, no upgradeability, no free-withdraw function.
- The contract can only ever pay a job's worker (on release) or refund a job's
  payer (on cancel / expiry).
- Checks-Effects-Interactions in every payout path; a job is finalised before
  any external call, so re-entrancy cannot double-pay.

## Networks

| Network | Chain ID | RPC | Explorer |
| --- | --- | --- | --- |
| HashKey Chain Testnet | 133 | https://testnet.hsk.xyz | https://hashkeychain-testnet-explorer.alt.technology |
| HashKey Chain Mainnet | 177 | https://mainnet.hsk.xyz | https://hashkey.blockscout.com |

Testnet faucet: https://faucet.hsk.xyz (0.1 tHSK per address per 24 h)

## Deployed contracts

| Network | AgentEscrow address | Deploy tx |
| --- | --- | --- |
| Testnet (133) | `0x14c32DCb351001448E374A0b29e0155B87c37203` | `0x087edd6cc699f1f6e249268ba7f79ba48fd7235581b29c7a3ed64b269bd3228c` |
| Mainnet (177) | _pending — awaiting the team's go/no-go on mainnet gas funds_ | — |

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
reads job state directly from the testnet RPC — open it, and job 1 / job 2
show their final states (Released / Refunded).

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
```

The static viewer in `demo/` reads any job's live state from the testnet RPC —
open `demo/index.html` (the deployed contract address is pre-filled) and load
a job ID.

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
  field for field.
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

- `contracts/AgentEscrow.sol` — the escrow contract (the whole product core)
- `scripts/deploy.js` — deployment to HSK testnet / mainnet
- `scripts/demo-flow.js` — scripted two-agent demo (payer + worker wallets)
- `scripts/demo-full.js` — full demo with balance evidence (release + refund)
- `scripts/mandate.js` — EIP-712 Payment Mandate signing (HSP authorization layer)
- `scripts/local-check.js` — local logic tests for the contract
- `demo/index.html` — read-only job viewer (also in `docs/` for GitHub Pages)
- `deployments/` — deploy + demo evidence and the signed payment mandate

## Status

Hackathon build in progress (29 Nov – 2 Dec 2026). Testnet deployment and the
full demo are **done** (see evidence above). Mainnet deployment — required by
the hackathon rules for demo selection and prize claims — is pending the
team's decision on funding ±1 HSK of mainnet gas (estimated
Rp50,000–Rp100,000 in total purchase cost).

## License

MIT
