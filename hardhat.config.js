require("@nomicfoundation/hardhat-ethers");

// The deployer key is read from the DEPLOYER_PRIVATE_KEY environment variable.
// NEVER commit a private key to this repository. For local testnet work we use
// a dedicated throwaway testnet wallet only.
const DEPLOYER_PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY || "";

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: { optimizer: { enabled: true, runs: 200 } },
  },
  networks: {
    // HashKey Chain Testnet — chainId 133, native token tHSK
    hskTestnet: {
      url: "https://testnet.hsk.xyz",
      chainId: 133,
      accounts: DEPLOYER_PRIVATE_KEY ? [DEPLOYER_PRIVATE_KEY] : [],
    },
    // HashKey Chain Mainnet — chainId 177, native token HSK
    hskMainnet: {
      url: "https://mainnet.hsk.xyz",
      chainId: 177,
      accounts: DEPLOYER_PRIVATE_KEY ? [DEPLOYER_PRIVATE_KEY] : [],
    },
  },
};
