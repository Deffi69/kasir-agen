// End-to-end demo flow on testnet:
//   payer agent creates a job (funds locked) -> worker agent marks delivered
//   -> payer releases -> worker gets paid.
// The worker is a second throwaway wallet derived from WORKER_PRIVATE_KEY.
// Usage:
//   ESCROW_ADDRESS=<deployed address> DEPLOYER_PRIVATE_KEY=<payer key> \
//   WORKER_PRIVATE_KEY=<worker key> npx hardhat run scripts/demo-flow.js --network hskTestnet
const { ethers } = require("hardhat");

async function main() {
  const escrowAddress = process.env.ESCROW_ADDRESS;
  if (!escrowAddress) throw new Error("Set ESCROW_ADDRESS to the deployed AgentEscrow address");

  const [payer] = await ethers.getSigners();
  const workerKey = process.env.WORKER_PRIVATE_KEY;
  if (!workerKey) throw new Error("Set WORKER_PRIVATE_KEY (second throwaway testnet wallet)");
  const worker = new ethers.Wallet(workerKey, ethers.provider);

  const escrow = await ethers.getContractAt("AgentEscrow", escrowAddress, payer);

  const amount = ethers.parseEther("0.05"); // 0.05 tHSK demo payment
  const deadline = Math.floor(Date.now() / 1000) + 24 * 60 * 60; // +24h

  console.log("1) Payer creates job, locking", ethers.formatEther(amount), "tHSK in escrow");
  const tx1 = await escrow.createJob(worker.address, deadline, "Translate one page EN->ID", { value: amount });
  const r1 = await tx1.wait();
  const jobId = await escrow.jobCount();
  console.log("   jobId:", jobId.toString(), "tx:", r1.hash);

  console.log("2) Worker marks the job delivered");
  const escrowAsWorker = escrow.connect(worker);
  const r2 = await (await escrowAsWorker.markDelivered(jobId)).wait();
  console.log("   tx:", r2.hash);

  const before = await ethers.provider.getBalance(worker.address);
  console.log("3) Payer confirms and releases the payment");
  const r3 = await (await escrow.release(jobId)).wait();
  console.log("   tx:", r3.hash);
  const after = await ethers.provider.getBalance(worker.address);
  console.log("   Worker balance change:", ethers.formatEther(after - before), "tHSK (minus worker gas)");

  const job = await escrow.getJob(jobId);
  console.log("Final job state:", job.state.toString(), "(3 = Released)");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
