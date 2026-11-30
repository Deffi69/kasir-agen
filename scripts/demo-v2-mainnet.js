// Full V2 demo on HSK mainnet — three flows, balance evidence at every step.
// Flow A (payer release):  create -> worker delivers -> payer releases.
// Flow B (refund):         create -> payer cancels before delivery -> refund.
// Flow C (V2 fairness):    create with a 120-second review period -> worker
//   delivers -> payer stays SILENT -> window passes -> the WORKER calls
//   releaseExpired and the contract pays out exactly the escrowed amount.
// Payout exactness is proven by the payout event amount and by the contract
// balance dropping by exactly the escrowed amount (wallet deltas include the
// caller's own fees, which on this OP-Stack chain also include an L1 data fee).
// Writes evidence to deployments/mainnet-demo-v2.json.
// Usage:
//   ESCROW_V2_ADDRESS=<address> DEPLOYER_PRIVATE_KEY=<payer key> \
//   WORKER_PRIVATE_KEY=<worker key> \
//   npx hardhat run scripts/demo-v2-mainnet.js --network hskMainnet
const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");

const fmt = (v) => ethers.formatEther(v);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function eventAmount(escrow, receipt, name) {
  for (const l of receipt.logs) {
    try {
      const parsed = escrow.interface.parseLog(l);
      if (parsed && parsed.name === name) return parsed.args.amount;
    } catch { /* not our event */ }
  }
  return null;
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
    network: "HSK Mainnet (chainId 177)",
    contractVersion: "AgentEscrowV2",
    escrow: escrowAddress,
    payer: payer.address,
    worker: worker.address,
    steps: [],
  };
  const snap = async (label) => {
    const s = {
      label,
      payer: fmt(await bal(payer.address)),
      worker: fmt(await bal(worker.address)),
      contract: fmt(await bal(escrowAddress)),
    };
    ev.steps.push({ type: "balances", ...s });
    console.log(`[balances] ${label}: payer=${s.payer} worker=${s.worker} contract=${s.contract}`);
    return s;
  };

  await snap("start");

  // Worker gas guard: worker pays for 2x markDelivered + 1x releaseExpired
  // (~0.05 HSK at 500 gwei). Top up 0.03 HSK from the payer if it is short.
  if ((await bal(worker.address)) < ethers.parseEther("0.06")) {
    const tx = await payer.sendTransaction({ to: worker.address, value: ethers.parseEther("0.03") });
    const r = await tx.wait();
    ev.steps.push({ type: "fundWorker", tx: r.hash, amount: "0.03" });
    console.log("Topped up worker with 0.03 HSK for gas, tx:", r.hash);
    await snap("after funding worker");
  }

  const deadline = Math.floor(Date.now() / 1000) + 24 * 60 * 60;

  // ---- Flow A: create -> delivered -> payer release (0.05 HSK) ------------
  const amountA = ethers.parseEther("0.05");
  let tx = await escrow.createJob(worker.address, deadline, 3600, "Translate one page EN->ID", { value: amountA });
  let r = await tx.wait();
  const jobA = await escrow.jobCount();
  ev.steps.push({ type: "createJob", flow: "A", jobId: jobA.toString(), tx: r.hash, amount: fmt(amountA), reviewPeriodSeconds: 3600 });
  console.log(`A1) Job ${jobA} created, 0.05 HSK locked. tx:`, r.hash);

  tx = await escrowW.markDelivered(jobA);
  r = await tx.wait();
  ev.steps.push({ type: "markDelivered", flow: "A", jobId: jobA.toString(), tx: r.hash });
  console.log(`A2) Worker marked job ${jobA} delivered. tx:`, r.hash);

  const cBeforeA = await bal(escrowAddress);
  tx = await escrow.release(jobA);
  r = await tx.wait();
  const paidA = cBeforeA - (await bal(escrowAddress));
  const evAmtA = eventAmount(escrow, r, "JobReleased");
  ev.steps.push({ type: "release", flow: "A", jobId: jobA.toString(), tx: r.hash, contractPaidOutExact: fmt(paidA), eventAmount: fmt(evAmtA ?? 0n) });
  console.log(`A3) Payer released job ${jobA}. Contract paid out:`, fmt(paidA), "HSK. tx:", r.hash);
  if (paidA !== amountA || evAmtA !== amountA) throw new Error("Flow A payout not exact");
  console.log("    Job A final state:", (await escrow.getJob(jobA)).state.toString(), "(3 = Released)");
  await snap("A after release");

  // ---- Flow B: create -> cancel -> full refund (0.02 HSK) -----------------
  const amountB = ethers.parseEther("0.02");
  tx = await escrow.createJob(worker.address, deadline, 3600, "Summarize one article ID->EN", { value: amountB });
  r = await tx.wait();
  const jobB = await escrow.jobCount();
  ev.steps.push({ type: "createJob", flow: "B", jobId: jobB.toString(), tx: r.hash, amount: fmt(amountB), reviewPeriodSeconds: 3600 });
  console.log(`B1) Job ${jobB} created, 0.02 HSK locked. tx:`, r.hash);

  const cBeforeB = await bal(escrowAddress);
  tx = await escrow.cancel(jobB);
  r = await tx.wait();
  const refundedB = cBeforeB - (await bal(escrowAddress));
  ev.steps.push({ type: "cancelRefund", flow: "B", jobId: jobB.toString(), tx: r.hash, contractRefundedExact: fmt(refundedB) });
  console.log(`B2) Payer cancelled job ${jobB}; contract refunded:`, fmt(refundedB), "HSK. tx:", r.hash);
  if (refundedB !== amountB) throw new Error("Flow B refund not exact");
  console.log("    Job B final state:", (await escrow.getJob(jobB)).state.toString(), "(4 = Refunded)");
  await snap("B after refund");

  // ---- Flow C: delivered, payer silent, auto-release (0.03 HSK) -----------
  const amountC = ethers.parseEther("0.03");
  const reviewC = 120;
  tx = await escrow.createJob(worker.address, deadline, reviewC, "Design a community banner", { value: amountC });
  r = await tx.wait();
  const jobC = await escrow.jobCount();
  ev.steps.push({ type: "createJob", flow: "C", jobId: jobC.toString(), tx: r.hash, amount: fmt(amountC), reviewPeriodSeconds: reviewC });
  console.log(`C1) Job ${jobC} created, 0.03 HSK locked, reviewPeriod=${reviewC}s. tx:`, r.hash);

  tx = await escrowW.markDelivered(jobC);
  r = await tx.wait();
  ev.steps.push({ type: "markDelivered", flow: "C", jobId: jobC.toString(), tx: r.hash });
  console.log(`C2) Worker marked job ${jobC} delivered. Payer now stays silent. tx:`, r.hash);

  let earlyReverted = false;
  try {
    await escrowW.releaseExpired.staticCall(jobC);
  } catch {
    earlyReverted = true;
  }
  ev.steps.push({ type: "releaseExpiredTooEarlyReverts", flow: "C", jobId: jobC.toString(), reverted: earlyReverted });
  console.log("C3) releaseExpired before the window passes reverts:", earlyReverted);
  if (!earlyReverted) throw new Error("releaseExpired should have reverted before the window");

  for (;;) {
    const job = await escrow.getJob(jobC);
    const latest = await ethers.provider.getBlock("latest");
    const remaining = Number(job.deliveredAt) + Number(job.reviewPeriod) - latest.timestamp;
    if (remaining <= 0) break;
    console.log(`    review window: ${remaining}s remaining, waiting...`);
    await sleep(Math.min(remaining + 3, 30) * 1000);
  }

  const cBeforeC = await bal(escrowAddress);
  tx = await escrowW.releaseExpired(jobC);
  r = await tx.wait();
  const paidC = cBeforeC - (await bal(escrowAddress));
  const evAmtC = eventAmount(escrow, r, "JobAutoReleased");
  ev.steps.push({
    type: "releaseExpired",
    flow: "C",
    jobId: jobC.toString(),
    tx: r.hash,
    calledBy: "worker",
    contractPaidOutExact: fmt(paidC),
    eventAmount: fmt(evAmtC ?? 0n),
  });
  console.log(`C4) Worker called releaseExpired after the window. Contract paid out:`, fmt(paidC), "HSK. tx:", r.hash);
  if (paidC !== amountC || evAmtC !== amountC) throw new Error("Flow C payout not exact");
  console.log("    Job C final state:", (await escrow.getJob(jobC)).state.toString(), "(3 = Released)");
  await snap("C after auto-release");

  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "mainnet-demo-v2.json"), JSON.stringify(ev, null, 2));
  console.log("Evidence written to deployments/mainnet-demo-v2.json");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
