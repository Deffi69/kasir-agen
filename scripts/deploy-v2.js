// Deploy AgentEscrowV2 to the selected network (testnet or mainnet).
// Same pattern as scripts/deploy-mainnet.js, for the V2 contract.
// Usage:
//   DEPLOYER_PRIVATE_KEY=<key> npx hardhat run scripts/deploy-v2.js --network hskMainnet
//   DEPLOYER_PRIVATE_KEY=<key> npx hardhat run scripts/deploy-v2.js --network hskTestnet
const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log("Network chainId:", network.chainId.toString());
  console.log("Deployer:", deployer.address);
  console.log("Balance:", ethers.formatEther(balance), "HSK");

  if (balance === 0n) {
    throw new Error("Deployer balance is 0 — fund it first");
  }

  const factory = await ethers.getContractFactory("AgentEscrowV2");
  const escrow = await factory.deploy();
  await escrow.waitForDeployment();

  const address = await escrow.getAddress();
  console.log("AgentEscrowV2 deployed to:", address);
  console.log("Deployment tx:", escrow.deploymentTransaction().hash);
  console.log("jobCount:", (await escrow.jobCount()).toString());
  console.log("MAX_REVIEW_PERIOD:", (await escrow.MAX_REVIEW_PERIOD()).toString(), "seconds");
  console.log("Record this address in deployments.json and the README.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
