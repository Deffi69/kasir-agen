// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title AgentEscrow — "Kasir Agen" (Agent Cashier)
/// @notice Minimal escrow for agent-to-agent (A2A) task payments on HashKey Chain.
///         A payer agent deposits HSK for a small task. The funds stay locked in
///         this contract and are released to the worker agent only when the payer
///         confirms the work is done. If the work is never delivered, the payer
///         can cancel before delivery, or anyone can trigger a refund after the
///         deadline passes.
/// @dev Safety properties, by design:
///      - No owner, no admin, no upgradeability, no free-withdraw function.
///      - The contract can only ever pay the worker of a job (on release) or
///        refund the payer of a job (on cancel / expiry). Nothing else.
///      - Checks-Effects-Interactions everywhere: job state is finalised before
///        any external call, so re-entrancy cannot double-pay a job.
contract AgentEscrow {
    enum JobState {
        None,
        Funded, // deposit locked, work not yet delivered
        Delivered, // worker marked the work done, waiting for payer confirmation
        Released, // paid to worker (terminal)
        Refunded // returned to payer (terminal)
    }

    struct Job {
        address payer;
        address worker;
        uint256 amount;
        uint64 deadline; // unix time; after this, an undelivered job is refundable by anyone
        JobState state;
        string description;
    }

    uint256 public jobCount;
    mapping(uint256 => Job) public jobs;

    event JobCreated(
        uint256 indexed jobId,
        address indexed payer,
        address indexed worker,
        uint256 amount,
        uint64 deadline,
        string description
    );
    event JobDelivered(uint256 indexed jobId);
    event JobReleased(uint256 indexed jobId, address indexed worker, uint256 amount);
    event JobRefunded(uint256 indexed jobId, address indexed payer, uint256 amount);

    error ZeroAmount();
    error ZeroWorker();
    error WorkerIsPayer();
    error BadDeadline();
    error JobMissing();
    error NotPayer();
    error NotWorker();
    error WrongState();
    error TransferFailed();

    /// @notice Create a job and lock the payment in escrow.
    /// @param worker The agent that will do the task and receive the payment.
    /// @param deadline Unix timestamp after which an undelivered job can be refunded by anyone.
    /// @param description Short human-readable description of the task (the "payment terms").
    function createJob(address worker, uint64 deadline, string calldata description)
        external
        payable
        returns (uint256 jobId)
    {
        if (msg.value == 0) revert ZeroAmount();
        if (worker == address(0)) revert ZeroWorker();
        if (worker == msg.sender) revert WorkerIsPayer();
        if (deadline <= block.timestamp) revert BadDeadline();

        jobId = ++jobCount;
        jobs[jobId] = Job({
            payer: msg.sender,
            worker: worker,
            amount: msg.value,
            deadline: deadline,
            state: JobState.Funded,
            description: description
        });

        emit JobCreated(jobId, msg.sender, worker, msg.value, deadline, description);
    }

    /// @notice Worker signals the task is finished. Does not move funds.
    function markDelivered(uint256 jobId) external {
        Job storage job = _job(jobId);
        if (msg.sender != job.worker) revert NotWorker();
        if (job.state != JobState.Funded) revert WrongState();

        job.state = JobState.Delivered;
        emit JobDelivered(jobId);
    }

    /// @notice Payer confirms the work and releases the escrowed funds to the worker.
    function release(uint256 jobId) external {
        Job storage job = _job(jobId);
        if (msg.sender != job.payer) revert NotPayer();
        if (job.state != JobState.Funded && job.state != JobState.Delivered) {
            revert WrongState();
        }

        uint256 amount = job.amount;
        address worker = job.worker;
        // Effects first: finalise the job before sending anything.
        job.state = JobState.Released;
        job.amount = 0;

        (bool ok, ) = worker.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit JobReleased(jobId, worker, amount);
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
            JobState state,
            string memory description
        )
    {
        Job storage job = _job(jobId);
        return (job.payer, job.worker, job.amount, job.deadline, job.state, job.description);
    }

    function _job(uint256 jobId) internal view returns (Job storage job) {
        job = jobs[jobId];
        if (job.state == JobState.None) revert JobMissing();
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
