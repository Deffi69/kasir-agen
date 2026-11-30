// Deploy AgentEscrow to HSK Chain Mainnet (chainId 177).
// Same pattern as scripts/deploy.js, plus it logs the deployment tx hash.
// Usage:
//   DEPLOYER_PRIVATE_KEY=<key> npx hardhat run scripts/deploy-mainnet.js --network hskMainnet
const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log("Network chainId:", network.chainId.toString());
  console.log("Deployer:", deployer.address);
  console.log("Balance:", ethers.formatEther(balance), "HSK");

  if (balance === 0n) {
    throw new Error("Deployer balance is 0 — fund it first (testnet faucet: https://faucet.hsk.xyz)");
  }

  const factory = await ethers.getContractFactory("AgentEscrow");
  const escrow = await factory.deploy();
  await escrow.waitForDeployment();

  const address = await escrow.getAddress();
  console.log("AgentEscrow deployed to:", address);
  console.log("Deployment tx:", escrow.deploymentTransaction().hash);
  console.log("jobCount:", (await escrow.jobCount()).toString());
  console.log("Record this address in deployments.json and the README.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
