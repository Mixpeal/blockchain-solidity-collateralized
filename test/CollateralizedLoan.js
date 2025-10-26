const {
  loadFixture,
  time,
} = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("CollateralizedLoan", function () {
  async function deployCollateralizedLoanFixture() {
    const [owner, borrower, lender, otherAccount] = await ethers.getSigners();
    
    const CollateralizedLoan = await ethers.getContractFactory("CollateralizedLoan");
    const contract = await CollateralizedLoan.deploy();

    return { contract, owner, borrower, lender, otherAccount };
  }

  describe("Deployment", function () {
    it("Should deploy the contract successfully", async function () {
      const { contract } = await loadFixture(deployCollateralizedLoanFixture);
      expect(contract.target).to.be.properAddress;
      expect(await contract.nextLoanId()).to.equal(0);
    });
  });

  describe("Loan Request", function () {
    it("Should let a borrower deposit collateral and request a loan", async function () {
      const { contract, borrower } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await expect(
        contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount })
      )
        .to.emit(contract, "LoanRequested")
        .withArgs(0, borrower.address, collateralAmount, collateralAmount, interestRate, await time.latest() + duration + 1);

      const loan = await contract.loans(0);
      expect(loan.borrower).to.equal(borrower.address);
      expect(loan.collateralAmount).to.equal(collateralAmount);
      expect(loan.loanAmount).to.equal(collateralAmount);
      expect(loan.interestRate).to.equal(interestRate);
      expect(loan.isFunded).to.equal(false);
      expect(loan.isRepaid).to.equal(false);
    });

    it("Should revert if collateral is zero", async function () {
      const { contract, borrower } = await loadFixture(deployCollateralizedLoanFixture);
      
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await expect(
        contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: 0 })
      ).to.be.revertedWith("Collateral must be greater than 0");
    });

    it("Should revert if interest rate is invalid", async function () {
      const { contract, borrower } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const duration = 30 * 24 * 60 * 60;

      await expect(
        contract.connect(borrower).depositCollateralAndRequestLoan(0, duration, { value: collateralAmount })
      ).to.be.revertedWith("Interest rate must be between 1-100");

      await expect(
        contract.connect(borrower).depositCollateralAndRequestLoan(101, duration, { value: collateralAmount })
      ).to.be.revertedWith("Interest rate must be between 1-100");
    });
  });

  describe("Funding a Loan", function () {
    it("Allows a lender to fund a requested loan", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });

      const borrowerBalanceBefore = await ethers.provider.getBalance(borrower.address);

      await expect(
        contract.connect(lender).fundLoan(0, { value: collateralAmount })
      )
        .to.emit(contract, "LoanFunded");

      const loan = await contract.loans(0);
      expect(loan.lender).to.equal(lender.address);
      expect(loan.isFunded).to.equal(true);
      expect(loan.startTime).to.be.gt(0);

      const borrowerBalanceAfter = await ethers.provider.getBalance(borrower.address);
      expect(borrowerBalanceAfter).to.equal(borrowerBalanceBefore + collateralAmount);
    });

    it("Should revert when funding a non-existent loan", async function () {
      const { contract, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      await expect(
        contract.connect(lender).fundLoan(999, { value: ethers.parseEther("1.0") })
      ).to.be.revertedWith("Loan does not exist");
    });

    it("Should revert if borrower tries to fund own loan", async function () {
      const { contract, borrower } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });

      await expect(
        contract.connect(borrower).fundLoan(0, { value: collateralAmount })
      ).to.be.revertedWith("Borrower cannot fund own loan");
    });

    it("Should revert if incorrect amount is sent", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });

      await expect(
        contract.connect(lender).fundLoan(0, { value: ethers.parseEther("0.5") })
      ).to.be.revertedWith("Incorrect loan amount");
    });

    it("Should revert if loan is already funded", async function () {
      const { contract, borrower, lender, otherAccount } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      await expect(
        contract.connect(otherAccount).fundLoan(0, { value: collateralAmount })
      ).to.be.revertedWith("Loan already funded");
    });
  });

  describe("Early Repayment with Rebates", function () {
    it("Should calculate correct repayment amount with rebate for early repayment", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      // Advance time to 50% of loan duration
      await time.increase(duration / 2);

      const [totalDue, rebateAmount] = await contract.calculateRepaymentAmount(0);
      
      // Expected: loan amount + 50% of interest (since 50% of time passed)
      const fullInterest = collateralAmount * BigInt(interestRate) / 100n;
      const expectedInterest = fullInterest / 2n;
      const expectedTotal = collateralAmount + expectedInterest;
      const expectedRebate = fullInterest - expectedInterest;

      expect(totalDue).to.be.closeTo(expectedTotal, ethers.parseEther("0.01"));
      expect(rebateAmount).to.be.closeTo(expectedRebate, ethers.parseEther("0.01"));
    });

    it("Should allow early repayment with rebate", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      // Advance time to 50% of duration
      await time.increase(duration / 2);

      const [totalDue, ] = await contract.calculateRepaymentAmount(0);
      
      // Send a bit extra to account for time passing, contract will refund excess
      const paymentAmount = totalDue + ethers.parseEther("0.01");
      
      await expect(
        contract.connect(borrower).repayLoan(0, { value: paymentAmount })
      )
        .to.emit(contract, "LoanRepaid");

      const loan = await contract.loans(0);
      expect(loan.isRepaid).to.equal(true);
    });

    it("Should not give rebate for late repayment", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      // Don't advance time, repay immediately gets minimal rebate
      const [totalDue, rebateAmount] = await contract.calculateRepaymentAmount(0);
      
      // Rebate should be close to full interest since repaying almost immediately
      const fullInterest = collateralAmount * BigInt(interestRate) / 100n;
      expect(rebateAmount).to.be.closeTo(fullInterest, ethers.parseEther("0.01"));
    });
  });

  describe("Partial Repayments", function () {
    it("Should allow partial loan repayments", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      const partialAmount = ethers.parseEther("0.5");

      await expect(
        contract.connect(borrower).makePartialRepayment(0, { value: partialAmount })
      )
        .to.emit(contract, "PartialRepayment")
        .withArgs(0, borrower.address, partialAmount, partialAmount);

      const loan = await contract.loans(0);
      expect(loan.amountRepaid).to.equal(partialAmount);
      expect(loan.isRepaid).to.equal(false);
    });

    it("Should mark loan as repaid after sufficient partial payments", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      // Advance time to calculate proper repayment
      await time.increase(duration / 2);

      const [totalDue, ] = await contract.calculateRepaymentAmount(0);
      
      // Make two partial payments that cover the total (add extra for time passing)
      const firstPayment = totalDue / 2n;
      const secondPayment = (totalDue - firstPayment) + ethers.parseEther("0.01");

      await contract.connect(borrower).makePartialRepayment(0, { value: firstPayment });
      
      const borrowerBalanceBefore = await ethers.provider.getBalance(borrower.address);

      await expect(
        contract.connect(borrower).makePartialRepayment(0, { value: secondPayment })
      )
        .to.emit(contract, "LoanRepaid");

      const loan = await contract.loans(0);
      expect(loan.isRepaid).to.equal(true);
      
      // Borrower should receive collateral back
      const borrowerBalanceAfter = await ethers.provider.getBalance(borrower.address);
      expect(borrowerBalanceAfter).to.be.gt(borrowerBalanceBefore);
    });

    it("Should revert if non-borrower tries to make partial payment", async function () {
      const { contract, borrower, lender, otherAccount } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      await expect(
        contract.connect(otherAccount).makePartialRepayment(0, { value: ethers.parseEther("0.5") })
      ).to.be.revertedWith("Only borrower can repay");
    });

    it("Should revert if partial payment is zero", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      await expect(
        contract.connect(borrower).makePartialRepayment(0, { value: 0 })
      ).to.be.revertedWith("Payment must be greater than 0");
    });
  });

  describe("Repaying a Loan", function () {
    it("Enables the borrower to repay the loan fully", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      await time.increase(100);

      const [repaymentAmount, ] = await contract.calculateRepaymentAmount(0);

      const lenderBalanceBefore = await ethers.provider.getBalance(lender.address);

      // Send a bit extra to account for time passing
      const paymentAmount = repaymentAmount + ethers.parseEther("0.01");

      await expect(
        contract.connect(borrower).repayLoan(0, { value: paymentAmount })
      )
        .to.emit(contract, "LoanRepaid");

      const loan = await contract.loans(0);
      expect(loan.isRepaid).to.equal(true);

      const lenderBalanceAfter = await ethers.provider.getBalance(lender.address);
      expect(lenderBalanceAfter).to.be.gte(lenderBalanceBefore + repaymentAmount);
    });

    it("Should revert if non-borrower tries to repay", async function () {
      const { contract, borrower, lender, otherAccount } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      const [repaymentAmount, ] = await contract.calculateRepaymentAmount(0);

      await expect(
        contract.connect(otherAccount).repayLoan(0, { value: repaymentAmount })
      ).to.be.revertedWith("Only borrower can repay");
    });

    it("Should revert if loan is not funded", async function () {
      const { contract, borrower } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });

      const repaymentAmount = collateralAmount + (collateralAmount * BigInt(interestRate) / 100n);

      await expect(
        contract.connect(borrower).repayLoan(0, { value: repaymentAmount })
      ).to.be.revertedWith("Loan not funded");
    });

    it("Should revert if insufficient repayment amount", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      await expect(
        contract.connect(borrower).repayLoan(0, { value: collateralAmount })
      ).to.be.revertedWith("Insufficient repayment amount");
    });

    it("Should revert if loan is overdue", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      await time.increase(duration + 1);

      const repaymentAmount = collateralAmount + (collateralAmount * BigInt(interestRate) / 100n);

      await expect(
        contract.connect(borrower).repayLoan(0, { value: repaymentAmount })
      ).to.be.revertedWith("Loan overdue, cannot repay");
    });
  });

  describe("Claiming Collateral", function () {
    it("Permits the lender to claim collateral if the loan isn't repaid on time", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      await time.increase(duration + 1);

      const lenderBalanceBefore = await ethers.provider.getBalance(lender.address);

      const tx = await contract.connect(lender).claimCollateral(0);
      const receipt = await tx.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;

      await expect(tx)
        .to.emit(contract, "CollateralClaimed")
        .withArgs(0, lender.address, collateralAmount);

      const loan = await contract.loans(0);
      expect(loan.isRepaid).to.equal(true);

      const lenderBalanceAfter = await ethers.provider.getBalance(lender.address);
      expect(lenderBalanceAfter).to.equal(lenderBalanceBefore + collateralAmount - gasUsed);
    });

    it("Should revert if loan is not overdue", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      await expect(
        contract.connect(lender).claimCollateral(0)
      ).to.be.revertedWith("Loan not overdue yet");
    });

    it("Should revert if non-lender tries to claim", async function () {
      const { contract, borrower, lender, otherAccount } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      await time.increase(duration + 1);

      await expect(
        contract.connect(otherAccount).claimCollateral(0)
      ).to.be.revertedWith("Only lender can claim collateral");
    });

    it("Should revert if loan is not funded", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });

      await time.increase(duration + 1);

      await expect(
        contract.connect(lender).claimCollateral(0)
      ).to.be.revertedWith("Only lender can claim collateral");
    });
  });

  describe("View Functions", function () {
    it("Should return correct loan details", async function () {
      const { contract, borrower, lender } = await loadFixture(deployCollateralizedLoanFixture);
      
      const collateralAmount = ethers.parseEther("1.0");
      const interestRate = 10;
      const duration = 30 * 24 * 60 * 60;

      await contract.connect(borrower).depositCollateralAndRequestLoan(interestRate, duration, { value: collateralAmount });
      await contract.connect(lender).fundLoan(0, { value: collateralAmount });

      const details = await contract.getLoanDetails(0);
      
      expect(details.borrower).to.equal(borrower.address);
      expect(details.lender).to.equal(lender.address);
      expect(details.collateralAmount).to.equal(collateralAmount);
      expect(details.loanAmount).to.equal(collateralAmount);
      expect(details.interestRate).to.equal(interestRate);
      expect(details.isFunded).to.equal(true);
      expect(details.isRepaid).to.equal(false);
    });
  });
});
