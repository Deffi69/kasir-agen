// HSP-style Payment Mandate for AgentEscrowV2 on mainnet.
// Same EIP-712 Payment Mandate pattern as scripts/mandate-mainnet.js, built
// from V2 job #1 (the released Flow A job) so the signed mandate and the
// escrow job are the same agreement. Output:
// deployments/payment-mandate-v2-mainnet.json.
// Usage:
//   ESCROW_V2_ADDRESS=<address> DEPLOYER_PRIVATE_KEY=<payer key> \
//   WORKER_ADDRESS=<worker address> \
//   npx hardhat run scripts/mandate-v2-mainnet.js --network hskMainnet
const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");

async function main() {
  const escrowAddress = process.env.ESCROW_V2_ADDRESS;
  if (!escrowAddress) throw new Error("Set ESCROW_V2_ADDRESS");
  const workerAddress = process.env.WORKER_ADDRESS;
  if (!workerAddress) throw new Error("Set WORKER_ADDRESS");

  const [payer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  const escrow = await ethers.getContractAt("AgentEscrowV2", escrowAddress, payer);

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
  // the original escrowed amount evidenced in deployments/mainnet-demo-v2.json.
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

  const demoEv = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "deployments", "mainnet-demo-v2.json"), "utf8")
  );
  const releaseStep = demoEv.steps.find((s) => s.type === "release" && s.jobId === "1");
  if (!releaseStep) throw new Error("No release step for job 1 in mainnet-demo-v2.json — run the V2 mainnet demo first");

  const out = {
    standard: "EIP-712 typed data, HSP Payment Mandate pattern",
    contractVersion: "AgentEscrowV2",
    domain,
    types,
    mandate: {
      payer: value.payer,
      worker: value.worker,
      amount: value.amount.toString(),
      amountFormatted: "0.05 HSK",
      deadline: Number(value.deadline),
      reviewPeriodSeconds: Number(job.reviewPeriod),
      description: value.description,
      jobId: 1,
    },
    mandateHash,
    signature,
    signerVerified: recovered,
    settlement: {
      executedBy: "AgentEscrowV2 contract on HashKey Chain Mainnet (chainId 177)",
      releaseTx: releaseStep.tx,
      note: "Settlement tx hash is the auditable receipt, as in the HSP model.",
    },
  };

  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "payment-mandate-v2-mainnet.json"), JSON.stringify(out, null, 2));
  console.log("Payment Mandate (V2) signed by payer:", payer.address);
  console.log("Mandate hash:", mandateHash);
  console.log("Signature verified, recovered signer:", recovered);
  console.log("Written to deployments/payment-mandate-v2-mainnet.json");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
