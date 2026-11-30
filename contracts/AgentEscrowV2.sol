// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title AgentEscrowV2 — "Kasir Agen" (Agent Cashier), version 2
/// @notice Escrow for agent-to-agent (A2A) task payments on HashKey Chain.
///         A payer agent deposits HSK for a small task. The funds stay locked
///         in this contract and are released to the worker agent when the
///         payer confirms the work is done. If the work is never delivered,
///         the payer can cancel before delivery, or anyone can trigger a
///         refund after the deadline passes.
///
/// @dev What changed vs V1 (fairness fix, both directions):
///      V1 protected the payer but left one gap: a worker who had delivered
///      could be left unpaid forever if the payer simply stayed silent —
///      the money was not stolen, but it was locked with no way out.
///      V2 closes that gap. Every job carries a `reviewPeriod` chosen by the
///      payer at creation. Once the worker marks the job delivered, the
///      payer has that window to inspect the work and release (or stay
///      silent). After the window passes, ANYONE can call `releaseExpired`
///      and the worker is paid automatically. A delivered worker can no
///      longer be held hostage by a silent payer, and the payer keeps the
///      full review window before that can happen.
///
///      Safety properties, by design (same as V1):
///      - No owner, no admin, no upgradeability, no free-withdraw function.
///      - The contract can only ever pay the worker of a job (on release or
///        on review-window expiry) or refund the payer of a job (on cancel /
///        deadline expiry). Nothing else.
///      - Checks-Effects-Interactions everywhere: job state is finalised
///        before any external call, so re-entrancy cannot double-pay a job.
contract AgentEscrowV2 {
    enum JobState {
        None,
        Funded, // deposit locked, work not yet delivered
        Delivered, // worker marked the work done, payer review window running
        Released, // paid to worker (terminal)
        Refunded // returned to payer (terminal)
    }

    struct Job {
        address payer;
        address worker;
        uint256 amount;
        uint64 deadline; // unix time; after this, an undelivered job is refundable by anyone
        uint64 deliveredAt; // unix time the worker marked delivery (0 = not delivered)
        uint64 reviewPeriod; // seconds the payer has to review after delivery
        JobState state;
        string description;
    }

    /// @notice Longest review window a payer may set: 30 days.
    uint64 public constant MAX_REVIEW_PERIOD = 30 days;

    uint256 public jobCount;
    mapping(uint256 => Job) public jobs;

    event JobCreated(
        uint256 indexed jobId,
        address indexed payer,
        address indexed worker,
        uint256 amount,
        uint64 deadline,
        uint64 reviewPeriod,
        string description
    );
    event JobDelivered(uint256 indexed jobId);
    event JobReleased(uint256 indexed jobId, address indexed worker, uint256 amount);
    event JobAutoReleased(uint256 indexed jobId, address indexed worker, uint256 amount);
    event JobRefunded(uint256 indexed jobId, address indexed payer, uint256 amount);

    error ZeroAmount();
    error ZeroWorker();
    error WorkerIsPayer();
    error BadDeadline();
    error ZeroReviewPeriod();
    error ReviewTooLong();
    error JobMissing();
    error NotPayer();
    error NotWorker();
    error WrongState();
    error TransferFailed();

    /// @notice Create a job and lock the payment in escrow.
    /// @param worker The agent that will do the task and receive the payment.
    /// @param deadline Unix timestamp after which an undelivered job can be refunded by anyone.
    /// @param reviewPeriod Seconds the payer has to review the work after delivery;
    ///        once it passes undelivered-action-free, anyone can auto-release the
    ///        payment to the worker via `releaseExpired`. Must be > 0 and <= 30 days.
    /// @param description Short human-readable description of the task (the "payment terms").
    function createJob(
        address worker,
        uint64 deadline,
        uint64 reviewPeriod,
        string calldata description
    ) external payable returns (uint256 jobId) {
        if (msg.value == 0) revert ZeroAmount();
        if (worker == address(0)) revert ZeroWorker();
        if (worker == msg.sender) revert WorkerIsPayer();
        if (deadline <= block.timestamp) revert BadDeadline();
        if (reviewPeriod == 0) revert ZeroReviewPeriod();
        if (reviewPeriod > MAX_REVIEW_PERIOD) revert ReviewTooLong();

        jobId = ++jobCount;
        jobs[jobId] = Job({
            payer: msg.sender,
            worker: worker,
            amount: msg.value,
            deadline: deadline,
            deliveredAt: 0,
            reviewPeriod: reviewPeriod,
            state: JobState.Funded,
            description: description
        });

        emit JobCreated(jobId, msg.sender, worker, msg.value, deadline, reviewPeriod, description);
    }

    /// @notice Worker signals the task is finished and starts the payer's
    ///         review window. Does not move funds.
    function markDelivered(uint256 jobId) external {
        Job storage job = _job(jobId);
        if (msg.sender != job.worker) revert NotWorker();
        if (job.state != JobState.Funded) revert WrongState();

        job.state = JobState.Delivered;
        job.deliveredAt = uint64(block.timestamp);
        emit JobDelivered(jobId);
    }

    /// @notice Payer confirms the work and releases the escrowed funds to the worker.
    function release(uint256 jobId) external {
        Job storage job = _job(jobId);
        if (msg.sender != job.payer) revert NotPayer();
        if (job.state != JobState.Funded && job.state != JobState.Delivered) {
            revert WrongState();
        }

        _payWorker(jobId, job, false);
    }

    /// @notice Anyone can pay the worker once the job is delivered and the
    ///         payer's review window has fully passed without action.
    ///         This is the V2 fairness fix: a delivered worker cannot be left
    ///         unpaid forever by a silent payer.
    function releaseExpired(uint256 jobId) external {
        Job storage job = _job(jobId);
        if (job.state != JobState.Delivered) revert WrongState();
        if (block.timestamp < uint256(job.deliveredAt) + uint256(job.reviewPeriod)) {
            revert WrongState();
        }

        _payWorker(jobId, job, true);
    }

    /// @notice Payer cancels a job that has not been delivered yet and gets refunded.
    function cancel(uint256 jobId) external {
        Job storage job = _job(jobId);
        if (msg.sender != job.payer) revert NotPayer();
        if (job.state != JobState.Funded) revert WrongState();

        _refund(jobId, job);
    }

    /// @notice Anyone can refund the payer once the deadline passed without delivery.
    function refundExpired(uint256 jobId) external {
        Job storage job = _job(jobId);
        if (job.state != JobState.Funded) revert WrongState();
        if (block.timestamp < job.deadline) revert WrongState();

        _refund(jobId, job);
    }

    /// @notice Read a job in full (handy for the demo page).
    function getJob(uint256 jobId)
        external
        view
        returns (
            address payer,
            address worker,
            uint256 amount,
            uint64 deadline,
            uint64 deliveredAt,
            uint64 reviewPeriod,
            JobState state,
            string memory description
        )
    {
        Job storage job = _job(jobId);
        return (
            job.payer,
            job.worker,
            job.amount,
            job.deadline,
            job.deliveredAt,
            job.reviewPeriod,
            job.state,
            job.description
        );
    }

    function _job(uint256 jobId) internal view returns (Job storage job) {
        job = jobs[jobId];
        if (job.state == JobState.None) revert JobMissing();
    }

    function _payWorker(uint256 jobId, Job storage job, bool automatic) internal {
        uint256 amount = job.amount;
        address worker = job.worker;
        // Effects first: finalise the job before sending anything.
        job.state = JobState.Released;
        job.amount = 0;

        (bool ok, ) = worker.call{value: amount}("");
        if (!ok) revert TransferFailed();
        if (automatic) {
            emit JobAutoReleased(jobId, worker, amount);
        } else {
            emit JobReleased(jobId, worker, amount);
        }
    }

    function _refund(uint256 jobId, Job storage job) internal {
        uint256 amount = job.amount;
        address payer = job.payer;
        // Effects first.
        job.state = JobState.Refunded;
        job.amount = 0;

        (bool ok, ) = payer.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit JobRefunded(jobId, payer, amount);
    }
}
