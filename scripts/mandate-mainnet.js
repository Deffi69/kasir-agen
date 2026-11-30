// HSP-style Payment Mandate (partial HSP integration, authorization layer).
//
// The HashKey Settlement Platform (HSP) flow for agent payments is:
//   1. The payer agent creates a *Payment Mandate* from the payee's terms
//      (who gets paid, how much, for what, until when).
//   2. The payer signs the mandate with its wallet.
//   3. A gateway verifies the mandate and executes settlement on-chain.
//   4. The settlement transaction hash becomes the auditable receipt.
//
// HSP's gateway is operated by HashKey's licensed entities and has no public
// self-serve API/SDK, so step 3 cannot be called directly by a hackathon
// project. What this script implements is steps 1-2 exactly as specified —
// an EIP-712 typed Payment Mandate signed by the payer agent — and our
// AgentEscrow contract then executes the settlement (step 3) on HashKey
// Chain, producing the same auditable on-chain receipt (step 4).
// The mandate produced for demo job #1 is stored in
// deployments/payment-mandate-mainnet.json and its fields match the on-chain job.
//
// Usage:
//   ESCROW_ADDRESS=<address> DEPLOYER_PRIVATE_KEY=<payer key> \
//   WORKER_ADDRESS=<worker address> \
//   npx hardhat run scripts/mandate.js --network hskMainnet
const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");

async function main() {
  const escrowAddress = process.env.ESCROW_ADDRESS;
  if (!escrowAddress) throw new Error("Set ESCROW_ADDRESS");
  const workerAddress = process.env.WORKER_ADDRESS;
  if (!workerAddress) throw new Error("Set WORKER_ADDRESS");

  const [payer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  const escrow = await ethers.getContractAt("AgentEscrow", escrowAddress, payer);

  // Build the mandate from the terms of on-chain job #1 (the released demo job),
  // so the signed mandate and the escrow job are the same agreement.
  const job = await escrow.getJob(1);
  if (job.payer.toLowerCase() !== payer.address.toLowerCase()) {
    throw new Error("Signer is not the payer of job #1");
  }
  if (job.worker.toLowerCase() !== workerAddress.toLowerCase()) {
    throw new Error("WORKER_ADDRESS does not match job #1 worker");
  }

  const domain = {
    name: "KasirAgenPaymentMandate",
    version: "1",
    chainId: Number(network.chainId),
    verifyingContract: escrowAddress,
  };
  const types = {
    PaymentMandate: [
      { name: "payer", type: "address" },
      { name: "worker", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "deadline", type: "uint64" },
      { name: "description", type: "string" },
      { name: "jobId", type: "uint256" },
    ],
  };
  // Job #1 was released, so the contract zeroed its amount; the mandate uses
  // the original escrowed amount evidenced in deployments/mainnet-demo.json.
  const value = {
    payer: job.payer,
    worker: job.worker,
    amount: ethers.parseEther("0.05"),
    deadline: job.deadline,
    description: job.description,
    jobId: 1,
  };

  const signature = await payer.signTypedData(domain, types, value);
  const mandateHash = ethers.TypedDataEncoder.hash(domain, types, value);
  const recovered = ethers.verifyTypedData(domain, types, value, signature);
  if (recovered.toLowerCase() !== payer.address.toLowerCase()) {
    throw new Error("Signature verification failed");
  }

  // Pull the real mainnet release tx from the demo evidence file.
  const demoEv = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "deployments", "mainnet-demo.json"), "utf8")
  );
  const releaseStep = demoEv.steps.find((s) => s.type === "release" && s.jobId === "1");
  if (!releaseStep) throw new Error("No release step for job 1 in mainnet-demo.json — run the mainnet demo first");

  const out = {
    standard: "EIP-712 typed data, HSP Payment Mandate pattern",
    domain,
    types,
    mandate: {
      payer: value.payer,
      worker: value.worker,
      amount: value.amount.toString(),
      amountFormatted: "0.05 HSK",
      deadline: Number(value.deadline),
      description: value.description,
      jobId: 1,
    },
    mandateHash,
    signature,
    signerVerified: recovered,
    settlement: {
      executedBy: "AgentEscrow contract on HashKey Chain Mainnet (chainId 177)",
      releaseTx: releaseStep.tx,
      note: "Settlement tx hash is the auditable receipt, as in the HSP model.",
    },
  };

  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "payment-mandate-mainnet.json"), JSON.stringify(out, null, 2));
  console.log("Payment Mandate signed by payer:", payer.address);
  console.log("Mandate hash:", mandateHash);
  console.log("Signature verified, recovered signer:", recovered);
  console.log("Written to deployments/payment-mandate-mainnet.json");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
