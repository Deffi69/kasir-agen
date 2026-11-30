// Local test suite for AgentEscrowV2 on Hardhat's in-process network.
// Covers the V1 flows plus the V2 fairness fix (releaseExpired):
//   1. payer release after delivery pays the worker exactly
//   2. cancel before delivery refunds the payer in full
//   3. refundExpired refunds an undelivered job after its deadline
//   4. releaseExpired BEFORE the review window passes reverts
//   5. releaseExpired AFTER the window pays the worker exactly (called by a stranger)
//   6. payer cannot cancel after delivery
//   7. markDelivered by a non-worker reverts
//   8. double payment is impossible (release / releaseExpired after Released revert)
//   9. createJob rejects reviewPeriod = 0 and reviewPeriod > 30 days
// Usage: npx hardhat run scripts/local-check-v2.js
const { ethers } = require("hardhat");
const assert = require("assert");

async function increaseTime(seconds) {
  await ethers.provider.send("evm_increaseTime", [seconds]);
  await ethers.provider.send("evm_mine", []);
}

async function expectRevert(promise, label) {
  try {
    await promise;
  } catch (e) {
    console.log(`    revert OK (${label}): ${e.message.slice(0, 60)}...`);
    return;
  }
  throw new Error(`Expected revert but call succeeded: ${label}`);
}

async function main() {
  const [payer, worker, stranger] = await ethers.getSigners();
  const escrow = await (await ethers.getContractFactory("AgentEscrowV2")).deploy();
  await escrow.waitForDeployment();
  const addr = await escrow.getAddress();
  console.log("AgentEscrowV2 deployed locally:", addr);

  const now = Math.floor(Date.now() / 1000);
  const deadline = now + 3600;
  const amount = ethers.parseEther("0.05");
  const bal = (a) => ethers.provider.getBalance(a);

  // ---- Test 1: normal release after delivery ------------------------------
  await (await escrow.createJob(worker.address, deadline, 600, "Job 1: release path", { value: amount })).wait();
  await (await escrow.connect(worker).markDelivered(1)).wait();
  const j1 = await escrow.getJob(1);
  assert.equal(j1.state, 2n, "job 1 must be Delivered");
  assert.ok(j1.deliveredAt > 0n, "deliveredAt must be recorded");
  assert.equal(j1.reviewPeriod, 600n, "reviewPeriod must be stored");
  const w1 = await bal(worker.address);
  await (await escrow.release(1)).wait();
  assert.equal((await bal(worker.address)) - w1, amount, "worker must receive exactly the amount");
  assert.equal((await escrow.getJob(1)).state, 3n, "job 1 must be Released");
  console.log("Test 1 PASS: payer release after delivery pays worker exactly");

  // ---- Test 8a: double payment impossible ---------------------------------
  await expectRevert(escrow.release(1), "release after Released");
  await expectRevert(escrow.releaseExpired(1), "releaseExpired after Released");
  console.log("Test 8 PASS (part 1): no double payment after Released");

  // ---- Test 2: cancel before delivery refunds in full ---------------------
  await (await escrow.createJob(worker.address, deadline, 600, "Job 2: cancel path", { value: amount })).wait();
  const p2 = await bal(payer.address);
  const cancelTx = await escrow.cancel(2);
  const rc = await cancelTx.wait();
  const p2after = await bal(payer.address);
  assert.equal(p2after - p2 + rc.gasUsed * rc.gasPrice, amount, "payer must be refunded in full");
  assert.equal((await escrow.getJob(2)).state, 4n, "job 2 must be Refunded");
  console.log("Test 2 PASS: cancel before delivery refunds payer in full");

  // ---- Test 3: refundExpired for undelivered job past deadline ------------
  const shortDeadline = Math.floor(Date.now() / 1000) + 30;
  await (await escrow.createJob(worker.address, shortDeadline, 600, "Job 3: expiry refund", { value: amount })).wait();
  await expectRevert(escrow.refundExpired(3), "refundExpired before deadline");
  await increaseTime(60);
  const p3 = await bal(payer.address);
  await (await escrow.connect(stranger).refundExpired(3)).wait();
  assert.equal((await bal(payer.address)) - p3, amount, "payer must receive the full refund");
  assert.equal((await escrow.getJob(3)).state, 4n, "job 3 must be Refunded");
  console.log("Test 3 PASS: refundExpired refunds undelivered job after deadline (anyone can call)");

  // ---- Tests 4, 5, 6, 7 share one delivered job ---------------------------
  await (await escrow.createJob(worker.address, deadline + 7200, 120, "Job 4: auto-release path", { value: amount })).wait();

  // Test 7: markDelivered by non-worker reverts
  await expectRevert(escrow.connect(stranger).markDelivered(4), "markDelivered by stranger");
  await expectRevert(escrow.markDelivered(4), "markDelivered by payer");
  console.log("Test 7 PASS: markDelivered by non-worker reverts");

  await (await escrow.connect(worker).markDelivered(4)).wait();

  // Test 6: payer cannot cancel after delivery
  await expectRevert(escrow.cancel(4), "cancel after delivered");
  console.log("Test 6 PASS: payer cannot cancel after delivery");

  // Test 4: releaseExpired before the review window passes reverts
  await expectRevert(escrow.connect(stranger).releaseExpired(4), "releaseExpired too early");
  console.log("Test 4 PASS: releaseExpired before review window reverts");

  // Test 5: after the window, anyone can auto-release; worker paid exactly
  await increaseTime(180);
  const w5 = await bal(worker.address);
  const autoTx = await escrow.connect(stranger).releaseExpired(4);
  const arc = await autoTx.wait();
  const autoLog = arc.logs.find((l) => {
    try { return escrow.interface.parseLog(l)?.name === "JobAutoReleased"; } catch { return false; }
  });
  assert.ok(autoLog, "JobAutoReleased event must be emitted");
  assert.equal((await bal(worker.address)) - w5, amount, "worker must receive exactly the amount");
  assert.equal((await escrow.getJob(4)).state, 3n, "job 4 must be Released");
  console.log("Test 5 PASS: releaseExpired after window pays worker exactly (stranger-triggered)");

  // Test 8b: and it cannot be paid again
  await expectRevert(escrow.connect(stranger).releaseExpired(4), "releaseExpired twice");
  console.log("Test 8 PASS (part 2): no double payment via releaseExpired");

  // ---- Test 9: reviewPeriod validation ------------------------------------
  await expectRevert(
    escrow.createJob(worker.address, deadline + 7200, 0, "bad: zero review", { value: amount }),
    "reviewPeriod = 0"
  );
  await expectRevert(
    escrow.createJob(worker.address, deadline + 7200, 31 * 24 * 3600, "bad: review too long", { value: amount }),
    "reviewPeriod > 30 days"
  );
  console.log("Test 9 PASS: reviewPeriod must be > 0 and <= 30 days");

  console.log("ALL V2 LOCAL TESTS PASSED");
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
