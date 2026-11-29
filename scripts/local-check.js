// Local sanity check on Hardhat's in-process network:
// deploy -> create job -> deliver -> release, and a second job -> cancel/refund.
// Usage: npx hardhat run scripts/local-check.js
const { ethers } = require("hardhat");
const assert = require("assert");

async function main() {
  const [payer, worker, stranger] = await ethers.getSigners();
  const escrow = await (await ethers.getContractFactory("AgentEscrow")).deploy();
  await escrow.waitForDeployment();
  console.log("Deployed locally:", await escrow.getAddress());

  const deadline = Math.floor(Date.now() / 1000) + 3600;
  const amount = ethers.parseEther("0.05");

  // Job 1: happy path
  await (await escrow.connect(payer).createJob(worker.address, deadline, "Translate one page EN->ID", { value: amount })).wait();
  await (await escrow.connect(worker).markDelivered(1)).wait();
  const wBefore = await ethers.provider.getBalance(worker.address);
  await (await escrow.connect(payer).release(1)).wait();
  const wAfter = await ethers.provider.getBalance(worker.address);
  assert.equal(wAfter - wBefore, amount, "worker must receive exactly the escrowed amount");
  let job = await escrow.getJob(1);
  assert.equal(job.state, 3n, "job 1 must be Released");
  console.log("Job 1 happy path OK: worker paid", ethers.formatEther(amount), "HSK");

  // Job 2: cancel path refunds the payer
  await (await escrow.connect(payer).createJob(worker.address, deadline, "Summarise a document", { value: amount })).wait();
  const pBefore = await ethers.provider.getBalance(payer.address);
  const cancelTx = await escrow.connect(payer).cancel(2);
  const receipt = await cancelTx.wait();
  const gasCost = receipt.gasUsed * receipt.gasPrice;
  const pAfter = await ethers.provider.getBalance(payer.address);
  assert.equal(pAfter - pBefore + gasCost, amount, "payer must be refunded in full");
  job = await escrow.getJob(2);
  assert.equal(job.state, 4n, "job 2 must be Refunded");
  console.log("Job 2 cancel path OK: payer refunded in full");

  // Abuse checks: stranger cannot release; worker cannot release own job twice
  await assert.rejects(escrow.connect(stranger).release(1), /NotPayer|WrongState/);
  await assert.rejects(escrow.connect(worker).markDelivered(1), /WrongState/);
  console.log("Access/state guards OK");

  console.log("ALL LOCAL CHECKS PASSED");
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
