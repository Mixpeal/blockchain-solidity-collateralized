// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

/**
 * @title CollateralizedLoan
 * @dev A smart contract for managing collateralized loans with interest
 * Features: Early repayment rebates, partial repayments, and collateral claims on default
 */
contract CollateralizedLoan {
    struct Loan {
        address borrower;
        address lender;
        uint collateralAmount;        // ETH deposited as collateral
        uint loanAmount;               // Amount lent to borrower
        uint interestRate;             // Interest rate as percentage
        uint startTime;                // When the loan was funded
        uint dueDate;                  // Deadline for repayment
        uint amountRepaid;             // Tracks partial repayments
        bool isFunded;                 // Whether a lender has funded the loan
        bool isRepaid;                 // Whether loan is fully repaid/settled
    }

    mapping(uint => Loan) public loans;
    uint public nextLoanId;

    // Events for loan lifecycle tracking
    event LoanRequested(uint indexed loanId, address indexed borrower, uint collateralAmount, uint loanAmount, uint interestRate, uint dueDate);
    event LoanFunded(uint indexed loanId, address indexed lender, uint loanAmount, uint startTime);
    event PartialRepayment(uint indexed loanId, address indexed borrower, uint amount, uint totalRepaid);
    event LoanRepaid(uint indexed loanId, address indexed borrower, uint repaymentAmount, uint rebateAmount);
    event CollateralClaimed(uint indexed loanId, address indexed lender, uint collateralAmount);

    // Modifiers for access control and validation
    modifier loanExists(uint _loanId) {
        require(_loanId < nextLoanId, "Loan does not exist");
        _;
    }

    modifier notFunded(uint _loanId) {
        require(!loans[_loanId].isFunded, "Loan already funded");
        _;
    }

    /**
     * @dev Allows borrowers to deposit ETH as collateral and request a loan
     * @param _interestRate The interest rate as a percentage (e.g., 10 for 10%)
     * @param _duration Duration in seconds until the loan is due
     */
    function depositCollateralAndRequestLoan(uint _interestRate, uint _duration) external payable {
        require(msg.value > 0, "Collateral must be greater than 0");
        require(_interestRate > 0 && _interestRate <= 100, "Interest rate must be between 1-100");
        require(_duration > 0, "Duration must be greater than 0");
        
        // Loan amount equals collateral amount
        uint loanAmount = msg.value;
        uint dueDate = block.timestamp + _duration;
        
        loans[nextLoanId] = Loan({
            borrower: msg.sender,
            lender: address(0),
            collateralAmount: msg.value,
            loanAmount: loanAmount,
            interestRate: _interestRate,
            startTime: 0,
            dueDate: dueDate,
            amountRepaid: 0,
            isFunded: false,
            isRepaid: false
        });

        emit LoanRequested(nextLoanId, msg.sender, msg.value, loanAmount, _interestRate, dueDate);
        nextLoanId++;
    }

    /**
     * @dev Allows lenders to fund a requested loan
     * @param _loanId The ID of the loan to fund
     */
    function fundLoan(uint _loanId) external payable loanExists(_loanId) notFunded(_loanId) {
        Loan storage loan = loans[_loanId];
        require(msg.sender != loan.borrower, "Borrower cannot fund own loan");
        require(msg.value == loan.loanAmount, "Incorrect loan amount");
        require(!loan.isRepaid, "Loan already repaid");

        loan.lender = msg.sender;
        loan.isFunded = true;
        loan.startTime = block.timestamp;

        // Transfer loan amount to borrower
        payable(loan.borrower).transfer(msg.value);
        
        emit LoanFunded(_loanId, msg.sender, msg.value, block.timestamp);
    }

    /**
     * @dev Calculates the total amount due including interest
     * For early repayment, interest is prorated based on time elapsed
     * @param _loanId The ID of the loan
     * @return totalDue The remaining amount to be repaid (after partial payments)
     * @return rebateAmount The discount given for early repayment
     */
    function calculateRepaymentAmount(uint _loanId) public view loanExists(_loanId) returns (uint totalDue, uint rebateAmount) {
        Loan storage loan = loans[_loanId];
        require(loan.isFunded, "Loan not funded");
        
        uint fullInterest = loan.loanAmount * loan.interestRate / 100;
        uint totalWithInterest = loan.loanAmount + fullInterest;
        uint grossAmount;
        
        // Early repayment rebate: proportional interest based on time elapsed
        if (block.timestamp < loan.dueDate) {
            uint timeElapsed = block.timestamp - loan.startTime;
            uint totalDuration = loan.dueDate - loan.startTime;
            
            // Calculate prorated interest
            uint proratedInterest = (fullInterest * timeElapsed) / totalDuration;
            grossAmount = loan.loanAmount + proratedInterest;
            rebateAmount = fullInterest - proratedInterest;
        } else {
            // No rebate if repaying after due date
            grossAmount = totalWithInterest;
            rebateAmount = 0;
        }
        
        // Subtract any partial payments already made
        totalDue = grossAmount > loan.amountRepaid ? grossAmount - loan.amountRepaid : 0;
    }

    /**
     * @dev Allows partial loan repayments
     * @param _loanId The ID of the loan to partially repay
     */
    function makePartialRepayment(uint _loanId) external payable loanExists(_loanId) {
        Loan storage loan = loans[_loanId];
        require(msg.sender == loan.borrower, "Only borrower can repay");
        require(loan.isFunded, "Loan not funded");
        require(!loan.isRepaid, "Loan already repaid");
        require(msg.value > 0, "Payment must be greater than 0");
        
        uint fullInterest = loan.loanAmount * loan.interestRate / 100;
        uint maxAmount = loan.loanAmount + fullInterest;
        require(loan.amountRepaid + msg.value <= maxAmount, "Payment exceeds total amount due");
        
        loan.amountRepaid += msg.value;
        
        // Transfer payment to lender
        payable(loan.lender).transfer(msg.value);
        
        emit PartialRepayment(_loanId, msg.sender, msg.value, loan.amountRepaid);
        
        // Check if loan is now fully repaid with rebate calculation
        (uint remainingDue, uint rebateAmount) = calculateRepaymentAmount(_loanId);
        
        if (remainingDue == 0) {
            loan.isRepaid = true;
            // Return collateral to borrower
            payable(loan.borrower).transfer(loan.collateralAmount);
            
            emit LoanRepaid(_loanId, msg.sender, loan.amountRepaid, rebateAmount);
        }
    }

    /**
     * @dev Allows borrowers to repay the full loan amount
     * Includes early repayment rebate if paid before due date
     * @param _loanId The ID of the loan to repay
     */
    function repayLoan(uint _loanId) external payable loanExists(_loanId) {
        Loan storage loan = loans[_loanId];
        require(msg.sender == loan.borrower, "Only borrower can repay");
        require(loan.isFunded, "Loan not funded");
        require(!loan.isRepaid, "Loan already repaid");
        require(block.timestamp <= loan.dueDate, "Loan overdue, cannot repay");

        // Calculate at the moment of payment to avoid timing issues
        uint fullInterest = loan.loanAmount * loan.interestRate / 100;
        uint grossAmount;
        uint rebateAmount;
        
        if (block.timestamp < loan.dueDate) {
            uint timeElapsed = block.timestamp - loan.startTime;
            uint totalDuration = loan.dueDate - loan.startTime;
            uint proratedInterest = (fullInterest * timeElapsed) / totalDuration;
            grossAmount = loan.loanAmount + proratedInterest;
            rebateAmount = fullInterest - proratedInterest;
        } else {
            grossAmount = loan.loanAmount + fullInterest;
            rebateAmount = 0;
        }
        
        uint totalDue = grossAmount > loan.amountRepaid ? grossAmount - loan.amountRepaid : 0;
        require(msg.value >= totalDue, "Insufficient repayment amount");
        
        uint refund = msg.value > totalDue ? msg.value - totalDue : 0;

        loan.isRepaid = true;
        loan.amountRepaid += totalDue;

        // Transfer repayment to lender
        payable(loan.lender).transfer(totalDue);
        
        // Return collateral to borrower
        payable(loan.borrower).transfer(loan.collateralAmount);
        
        // Refund any excess payment
        if (refund > 0) {
            payable(msg.sender).transfer(refund);
        }

        emit LoanRepaid(_loanId, msg.sender, totalDue, rebateAmount);
    }

    /**
     * @dev Allows lenders to claim collateral if borrower defaults
     * Can only be called after the due date has passed
     * @param _loanId The ID of the loan with defaulted repayment
     */
    function claimCollateral(uint _loanId) external loanExists(_loanId) {
        Loan storage loan = loans[_loanId];
        require(msg.sender == loan.lender, "Only lender can claim collateral");
        require(loan.isFunded, "Loan not funded");
        require(!loan.isRepaid, "Loan already repaid");
        require(block.timestamp > loan.dueDate, "Loan not overdue yet");

        loan.isRepaid = true;

        // Transfer collateral to lender
        payable(loan.lender).transfer(loan.collateralAmount);

        emit CollateralClaimed(_loanId, msg.sender, loan.collateralAmount);
    }

    /**
     * @dev View function to get detailed loan information
     * @param _loanId The ID of the loan
     */
    function getLoanDetails(uint _loanId) external view loanExists(_loanId) returns (
        address borrower,
        address lender,
        uint collateralAmount,
        uint loanAmount,
        uint interestRate,
        uint startTime,
        uint dueDate,
        uint amountRepaid,
        bool isFunded,
        bool isRepaid
    ) {
        Loan storage loan = loans[_loanId];
        return (
            loan.borrower,
            loan.lender,
            loan.collateralAmount,
            loan.loanAmount,
            loan.interestRate,
            loan.startTime,
            loan.dueDate,
            loan.amountRepaid,
            loan.isFunded,
            loan.isRepaid
        );
    }
}
