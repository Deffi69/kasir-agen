// Full end-to-end demo on HSK mainnet, with balance evidence at every step.
// Flow A (happy path): payer creates job -> worker marks delivered -> payer
//   releases -> worker receives exactly the escrowed amount.
// Flow B (refund path): payer creates job -> payer cancels before delivery ->
//   payer is refunded in full.
// Writes a JSON evidence file to deployments/mainnet-demo.json.
//
// Usage:
//   ESCROW_ADDRESS=<deployed address> DEPLOYER_PRIVATE_KEY=<payer key> \
//   WORKER_PRIVATE_KEY=<worker key> \
//   npx hardhat run scripts/demo-full.js --network hskMainnet
const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");

const fmt = (v) => ethers.formatEther(v);

async function main() {
  const escrowAddress = process.env.ESCROW_ADDRESS;
  if (!escrowAddress) throw new Error("Set ESCROW_ADDRESS");
  const workerKey = process.env.WORKER_PRIVATE_KEY;
  if (!workerKey) throw new Error("Set WORKER_PRIVATE_KEY (second throwaway testnet wallet)");

  const [payer] = await ethers.getSigners();
  const worker = new ethers.Wallet(workerKey, ethers.provider);
  const escrow = await ethers.getContractAt("AgentEscrow", escrowAddress, payer);
  const escrowW = escrow.connect(worker);

  const ev = {
    network: "HSK Mainnet (chainId 177)",
    escrow: escrowAddress,
    payer: payer.address,
    worker: worker.address,
    steps: [],
  };
  const bal = async (a) => ethers.provider.getBalance(a);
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

  // Fund the worker with gas money if it is low. Mainnet gas is 500 gwei, so
  // the worker needs more than the testnet amount: 0.04 HSK covers its
  // markDelivered call (~0.02) with margin; the remainder stays in the
  // worker wallet.
  if ((await bal(worker.address)) < ethers.parseEther("0.03")) {
    const tx = await payer.sendTransaction({ to: worker.address, value: ethers.parseEther("0.04") });
    const r = await tx.wait();
    ev.steps.push({ type: "fundWorker", tx: r.hash, amount: "0.04" });
    console.log("Funded worker with 0.04 HSK for gas, tx:", r.hash);
    await snap("after funding worker");
  }

  // ---- Flow A: create -> delivered -> release -----------------------------
  const amountA = ethers.parseEther("0.05");
  const deadline = Math.floor(Date.now() / 1000) + 24 * 60 * 60;
  const wBefore = await bal(worker.address);
  let tx = await escrow.createJob(worker.address, deadline, "Translate one page EN->ID", { value: amountA });
  let r = await tx.wait();
  const jobA = await escrow.jobCount();
  ev.steps.push({ type: "createJob", jobId: jobA.toString(), tx: r.hash, amount: fmt(amountA) });
  console.log(`A1) Job ${jobA} created, 0.05 HSK locked. tx:`, r.hash);
  await snap("A after createJob");

  tx = await escrowW.markDelivered(jobA);
  r = await tx.wait();
  ev.steps.push({ type: "markDelivered", jobId: jobA.toString(), tx: r.hash });
  console.log(`A2) Worker marked job ${jobA} delivered. tx:`, r.hash);

  tx = await escrow.release(jobA);
  r = await tx.wait();
  const wAfter = await bal(worker.address);
  ev.steps.push({
    type: "release",
    jobId: jobA.toString(),
    tx: r.hash,
    workerReceivedMinusOwnGas: fmt(wAfter - wBefore),
  });
  console.log(`A3) Payer released job ${jobA}. tx:`, r.hash);
  console.log("    Worker net change over flow A (release minus its own gas):", fmt(wAfter - wBefore), "HSK");
  let job = await escrow.getJob(jobA);
  console.log("    Job A final state:", job.state.toString(), "(3 = Released)");
  await snap("A after release");

  // ---- Flow B: create -> cancel -> refund ---------------------------------
  const amountB = ethers.parseEther("0.02");
  const pBefore = await bal(payer.address);
  tx = await escrow.createJob(worker.address, deadline, "Summarize one article ID->EN", { value: amountB });
  r = await tx.wait();
  const jobB = await escrow.jobCount();
  ev.steps.push({ type: "createJob", jobId: jobB.toString(), tx: r.hash, amount: fmt(amountB) });
  console.log(`B1) Job ${jobB} created, 0.02 HSK locked. tx:`, r.hash);

  tx = await escrow.cancel(jobB);
  r = await tx.wait();
  const pAfter = await bal(payer.address);
  ev.steps.push({
    type: "cancelRefund",
    jobId: jobB.toString(),
    tx: r.hash,
    payerNetChangeOverFlowB: fmt(pAfter - pBefore),
  });
  console.log(`B2) Payer cancelled job ${jobB}; escrow refunded. tx:`, r.hash);
  console.log("    Payer net change over flow B (should be only gas, refund is full):", fmt(pAfter - pBefore), "HSK");
  job = await escrow.getJob(jobB);
  console.log("    Job B final state:", job.state.toString(), "(4 = Refunded)");
  await snap("B after refund");

  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "mainnet-demo.json"), JSON.stringify(ev, null, 2));
  console.log("Evidence written to deployments/mainnet-demo.json");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
