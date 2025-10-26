# Collateralized Loan Smart Contract

A DeFi smart contract that enables collateralized lending with advanced features including early repayment rebates and partial repayments.

## 🚀 Deployed Contract

**Network:** Sepolia Testnet  
**Contract Address:** `0xc7b25b969020dc0118444a8b93682f210bc5b13a`  
**Etherscan Link:** https://sepolia.etherscan.io/address/0xc7b25b969020dc0118444a8b93682f210bc5b13a#code

## ✨ Features

### Core Functionality
- **Deposit Collateral & Request Loan** - Borrowers deposit ETH as collateral to request loans
- **Fund Loans** - Lenders provide liquidity and earn interest
- **Repay Loans** - Borrowers repay with interest to reclaim collateral
- **Claim Collateral** - Lenders claim collateral if borrowers default

### Enhanced Features (Stand Out Implementation)
- **Early Repayment Rebates** - Proportional interest discount for early repayment
- **Partial Repayments** - Flexible installment payments
- **Comprehensive Documentation** - Detailed NatSpec comments throughout
- **Helper Functions** - Calculate repayment amounts and view loan details

## 🧪 Testing

The project includes 26 comprehensive test cases covering all functionality:

```shell
npx hardhat test
```

All tests passing ✅

## 📦 Installation

```shell
npm install
```

## 🛠️ Commands

```shell
# Run tests
npx hardhat test

# Run tests with gas reporting
REPORT_GAS=true npx hardhat test

# Deploy to Sepolia testnet
npx hardhat run scripts/deploy.js --network sepolia-testnet

# Start local Hardhat node
npx hardhat node
```

## 📋 Project Structure

```
├── contracts/
│   └── CollateralizedLoan.sol    # Main smart contract
├── test/
│   └── CollateralizedLoan.js     # Comprehensive test suite (26 tests)
├── scripts/
│   └── deploy.js                 # Deployment script
├── hardhat.config.js             # Hardhat configuration
└── README.md                     # This file
```

## 🔐 Environment Setup

Create a `.env` file with:

```
INFURA_API_KEY=your_infura_api_key
ACCOUNT_PRIVATE_KEY=your_sepolia_private_key
```

## 📊 Contract Details

- **Solidity Version:** ^0.8.19
- **License:** MIT
- **Network:** Ethereum Sepolia Testnet
- **Test Coverage:** 26 test cases

## 🎓 Academic Project

Created as part of the Udacity Blockchain Developer Nanodegree Program.
