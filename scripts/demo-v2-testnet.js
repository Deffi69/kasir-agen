// V2 proof demo on HSK testnet: the new fairness path only.
// Flow: payer creates a job with a 60-second review period -> worker marks
// delivered -> releaseExpired too early must revert -> after the window,
// the WORKER calls releaseExpired and is paid exactly the escrowed amount.
// Writes evidence to deployments/testnet-demo-v2.json.
// Usage:
//   ESCROW_V2_ADDRESS=<address> DEPLOYER_PRIVATE_KEY=<payer key> \
//   WORKER_PRIVATE_KEY=<worker key> \
//   npx hardhat run scripts/demo-v2-testnet.js --network hskTestnet
const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");

const fmt = (v) => ethers.formatEther(v);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitUntilWindowPasses(escrow, jobId) {
  for (;;) {
    const job = await escrow.getJob(jobId);
    const latest = await ethers.provider.getBlock("latest");
    const unlockAt = Number(job.deliveredAt) + Number(job.reviewPeriod);
    const remaining = unlockAt - latest.timestamp;
    if (remaining <= 0) return;
    console.log(`    review window: ${remaining}s remaining, waiting...`);
    await sleep(Math.min(remaining + 3, 30) * 1000);
  }
}

async function main() {
  const escrowAddress = process.env.ESCROW_V2_ADDRESS;
  if (!escrowAddress) throw new Error("Set ESCROW_V2_ADDRESS");
  const workerKey = process.env.WORKER_PRIVATE_KEY;
  if (!workerKey) throw new Error("Set WORKER_PRIVATE_KEY");

  const [payer] = await ethers.getSigners();
  const worker = new ethers.Wallet(workerKey, ethers.provider);
  const escrow = await ethers.getContractAt("AgentEscrowV2", escrowAddress, payer);
  const escrowW = escrow.connect(worker);
  const bal = async (a) => ethers.provider.getBalance(a);

  const ev = {
    network: "HSK Testnet (chainId 133)",
    contractVersion: "AgentEscrowV2",
    escrow: escrowAddress,
    payer: payer.address,
    worker: worker.address,
    steps: [],
  };

  const amount = ethers.parseEther("0.01");
  const deadline = Math.floor(Date.now() / 1000) + 24 * 60 * 60;
  const reviewPeriod = 60;

  let tx = await escrow.createJob(worker.address, deadline, reviewPeriod, "V2 proof: auto-release after review window", { value: amount });
  let r = await tx.wait();
  const jobId = await escrow.jobCount();
  ev.steps.push({ type: "createJob", jobId: jobId.toString(), tx: r.hash, amount: fmt(amount), reviewPeriodSeconds: reviewPeriod });
  console.log(`1) Job ${jobId} created, ${fmt(amount)} tHSK locked, reviewPeriod=${reviewPeriod}s. tx:`, r.hash);

  tx = await escrowW.markDelivered(jobId);
  r = await tx.wait();
  ev.steps.push({ type: "markDelivered", jobId: jobId.toString(), tx: r.hash });
  console.log(`2) Worker marked job ${jobId} delivered. tx:`, r.hash);

  // Too-early auto-release must revert.
  let earlyReverted = false;
  try {
    await escrowW.releaseExpired.staticCall(jobId);
  } catch {
    earlyReverted = true;
  }
  ev.steps.push({ type: "releaseExpiredTooEarlyReverts", jobId: jobId.toString(), reverted: earlyReverted });
  console.log("3) releaseExpired before window passes reverts:", earlyReverted);
  if (!earlyReverted) throw new Error("releaseExpired should have reverted before the window");

  await waitUntilWindowPasses(escrow, jobId);

  const wBefore = await bal(worker.address);
  const cBefore = await bal(escrowAddress);
  tx = await escrowW.releaseExpired(jobId);
  r = await tx.wait();
  const wAfter = await bal(worker.address);
  const cAfter = await bal(escrowAddress);
  // The contract's payout is proven exactly two ways: the JobAutoReleased
  // event amount, and the contract balance dropping by exactly the escrowed
  // amount. (The worker wallet delta is payout minus its own total fees —
  // on this OP-Stack chain that includes a small L1 data fee not visible in
  // gasUsed * gasPrice, so wallet-delta arithmetic alone is not exact.)
  const paidOut = cBefore - cAfter;
  const autoLog = r.logs.find((l) => {
    try { return escrow.interface.parseLog(l)?.name === "JobAutoReleased"; } catch { return false; }
  });
  const eventAmount = autoLog ? escrow.interface.parseLog(autoLog).args.amount : 0n;
  ev.steps.push({
    type: "releaseExpired",
    jobId: jobId.toString(),
    tx: r.hash,
    calledBy: "worker",
    contractPaidOutExact: fmt(paidOut),
    eventAmount: fmt(eventAmount),
    workerNetDelta: fmt(wAfter - wBefore),
  });
  console.log(`4) Worker called releaseExpired. tx:`, r.hash);
  console.log("    Contract paid out exactly:", fmt(paidOut), "tHSK; event amount:", fmt(eventAmount), "tHSK");
  if (paidOut !== amount || eventAmount !== amount) throw new Error("Contract did not pay out the exact escrowed amount");

  const job = await escrow.getJob(jobId);
  console.log("    Job final state:", job.state.toString(), "(3 = Released)");
  ev.steps.push({ type: "finalState", jobId: jobId.toString(), state: Number(job.state), stateName: "Released" });

  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "testnet-demo-v2.json"), JSON.stringify(ev, null, 2));
  console.log("Evidence written to deployments/testnet-demo-v2.json");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
