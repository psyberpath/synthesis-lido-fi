// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "forge-std/interfaces/IERC20.sol";

interface ILidoStETH is IERC20 {
    function submit(address _referral) external payable returns (uint256);
}

interface IWstETH is IERC20 {
    function wrap(uint256 _stETHAmount) external returns (uint256);
    function unwrap(uint256 _wstETHAmount) external returns (uint256);
    function getWstETHByStETH(uint256 _stETHAmount) external view returns (uint256);
    function getStETHByWstETH(uint256 _wstETHAmount) external view returns (uint256);
}

contract YieldTreasury {
    error ZeroAddress();
    error ZeroAmount();
    error NotOwner();
    error NotAgent();
    error RecipientNotAllowed();
    error CapExceeded();
    error ExceedsYield();
    error InsufficientPrincipal();
    error TransferFailed();
    error Reentrancy();

    ILidoStETH public immutable stETH;
    IWstETH public immutable wstETH;

    address public owner;
    address public agentWallet;

    // Principal baseline is tracked in stETH units received at deposit time.
    uint256 public totalPrincipalStETH;
    mapping(address => uint256) public principalStETHOf;

    // Permission controls for yield spending.
    mapping(address => bool) public recipientWhitelist;
    uint256 public maxSpendPerTxStETH;

    uint256 private _entered;

    event Deposited(address indexed user, uint256 ethAmount, uint256 stEthReceived, uint256 wstEthMinted);
    event PrincipalWithdrawn(address indexed user, uint256 stEthAmount, uint256 wstEthTransferred);
    event YieldSpent(address indexed agent, address indexed recipient, uint256 stEthSpent, uint256 wstEthBurned);
    event AgentWalletUpdated(address indexed previousAgent, address indexed newAgent);
    event RecipientPermissionUpdated(address indexed recipient, bool isAllowed);
    event MaxSpendPerTxUpdated(uint256 previousCap, uint256 newCap);

    constructor(address _stETH, address _wstETH, address _agentWallet, address _owner) {
        if (_stETH == address(0) || _wstETH == address(0) || _agentWallet == address(0) || _owner == address(0)) {
            revert ZeroAddress();
        }

        stETH = ILidoStETH(_stETH);
        wstETH = IWstETH(_wstETH);
        agentWallet = _agentWallet;
        owner = _owner;
        _entered = 1;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyAgent() {
        if (msg.sender != agentWallet) revert NotAgent();
        _;
    }

    modifier nonReentrant() {
        if (_entered != 1) revert Reentrancy();
        _entered = 2;
        _;
        _entered = 1;
    }

    function setAgentWallet(address newAgentWallet) external onlyOwner {
        if (newAgentWallet == address(0)) revert ZeroAddress();
        address previous = agentWallet;
        agentWallet = newAgentWallet;
        emit AgentWalletUpdated(previous, newAgentWallet);
    }

    function setRecipientAllowed(address recipient, bool isAllowed) external onlyOwner {
        if (recipient == address(0)) revert ZeroAddress();
        recipientWhitelist[recipient] = isAllowed;
        emit RecipientPermissionUpdated(recipient, isAllowed);
    }

    function setMaxSpendPerTxStETH(uint256 newCap) external onlyOwner {
        uint256 previous = maxSpendPerTxStETH;
        maxSpendPerTxStETH = newCap;
        emit MaxSpendPerTxUpdated(previous, newCap);
    }

    /// @notice Deposit ETH, stake to stETH, and wrap into wstETH.
    function deposit() external payable nonReentrant {
        if (msg.value == 0) revert ZeroAmount();

        uint256 stEthBefore = stETH.balanceOf(address(this));
        stETH.submit{value: msg.value}(address(0));
        uint256 stEthReceived = stETH.balanceOf(address(this)) - stEthBefore;
        if (stEthReceived == 0) revert ZeroAmount();

        bool approved = stETH.approve(address(wstETH), stEthReceived);
        if (!approved) revert TransferFailed();

        uint256 mintedWstEth = wstETH.wrap(stEthReceived);
        if (mintedWstEth == 0) revert ZeroAmount();

        principalStETHOf[msg.sender] += stEthReceived;
        totalPrincipalStETH += stEthReceived;

        emit Deposited(msg.sender, msg.value, stEthReceived, mintedWstEth);
    }

    /// @notice Agent spends only accrued yield to an allowlisted recipient.
    function spendYield(address recipient, uint256 stEthAmount)
        external
        onlyAgent
        nonReentrant
        returns (uint256 stEthSpent)
    {
        if (stEthAmount == 0) revert ZeroAmount();
        if (!recipientWhitelist[recipient]) revert RecipientNotAllowed();
        if (maxSpendPerTxStETH != 0 && stEthAmount > maxSpendPerTxStETH) revert CapExceeded();
        if (stEthAmount > getAvailableYieldInStETH()) revert ExceedsYield();

        uint256 wstToBurn = wstETH.getWstETHByStETH(stEthAmount);
        if (wstToBurn == 0) revert ZeroAmount();

        stEthSpent = wstETH.unwrap(wstToBurn);
        bool success = stETH.transfer(recipient, stEthSpent);
        if (!success) revert TransferFailed();

        emit YieldSpent(msg.sender, recipient, stEthSpent, wstToBurn);
    }

    /// @notice Depositor withdraws their principal baseline as transferable wstETH.
    function withdrawPrincipal(uint256 stEthAmount) external nonReentrant {
        if (stEthAmount == 0) revert ZeroAmount();
        if (principalStETHOf[msg.sender] < stEthAmount) revert InsufficientPrincipal();

        uint256 wstToTransfer = wstETH.getWstETHByStETH(stEthAmount);
        if (wstToTransfer == 0) revert ZeroAmount();

        principalStETHOf[msg.sender] -= stEthAmount;
        totalPrincipalStETH -= stEthAmount;

        bool success = wstETH.transfer(msg.sender, wstToTransfer);
        if (!success) revert TransferFailed();

        emit PrincipalWithdrawn(msg.sender, stEthAmount, wstToTransfer);
    }

    function getAvailableYieldInStETH() public view returns (uint256) {
        uint256 totalStEthValue = wstETH.getStETHByWstETH(wstETH.balanceOf(address(this)));
        if (totalStEthValue <= totalPrincipalStETH) return 0;
        return totalStEthValue - totalPrincipalStETH;
    }

    function getAvailableYieldInWstETH() public view returns (uint256) {
        uint256 currentWst = wstETH.balanceOf(address(this));
        uint256 principalWst = wstETH.getWstETHByStETH(totalPrincipalStETH);
        if (currentWst <= principalWst) return 0;
        return currentWst - principalWst;
    }
}
