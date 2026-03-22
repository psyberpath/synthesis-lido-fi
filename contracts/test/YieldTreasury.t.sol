// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Test.sol";
import "../src/YieldTreasury.sol";

contract MockStETH is ILidoStETH {
    string public constant name = "stETH";
    string public constant symbol = "stETH";
    uint8 public constant decimals = 18;

    uint256 public totalPooledEther;
    uint256 public totalShares;

    mapping(address => uint256) private _shares;
    mapping(address => mapping(address => uint256)) private _allowances;

    constructor() {
        totalPooledEther = 1 ether;
        totalShares = 1 ether;
    }

    function submit(address) external payable returns (uint256) {
        uint256 sharesToMint = (msg.value * totalShares) / totalPooledEther;
        _shares[msg.sender] += sharesToMint;
        totalShares += sharesToMint;
        totalPooledEther += msg.value;
        return sharesToMint;
    }

    function simulateYield(uint256 amount) external {
        totalPooledEther += amount;
    }

    function getSharesByPooledEth(uint256 _ethAmount) public view returns (uint256) {
        return (_ethAmount * totalShares) / totalPooledEther;
    }

    function getPooledEthByShares(uint256 _sharesAmount) public view returns (uint256) {
        if (totalShares == 0) return 0;
        return (_sharesAmount * totalPooledEther) / totalShares;
    }

    function transfer(address _recipient, uint256 _amount) external returns (bool) {
        uint256 sharesToTransfer = getSharesByPooledEth(_amount);
        require(_shares[msg.sender] >= sharesToTransfer, "balance too low");
        _shares[msg.sender] -= sharesToTransfer;
        _shares[_recipient] += sharesToTransfer;
        return true;
    }

    function transferFrom(address _sender, address _recipient, uint256 _amount) external returns (bool) {
        uint256 allowed = _allowances[_sender][msg.sender];
        require(allowed >= _amount, "allowance too low");
        _allowances[_sender][msg.sender] = allowed - _amount;

        uint256 sharesToTransfer = getSharesByPooledEth(_amount);
        require(_shares[_sender] >= sharesToTransfer, "balance too low");
        _shares[_sender] -= sharesToTransfer;
        _shares[_recipient] += sharesToTransfer;
        return true;
    }

    function allowance(address owner_, address spender) external view returns (uint256) {
        return _allowances[owner_][spender];
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        _allowances[msg.sender][spender] = amount;
        return true;
    }

    function totalSupply() external view returns (uint256) {
        return totalPooledEther;
    }

    function balanceOf(address account) external view returns (uint256) {
        return getPooledEthByShares(_shares[account]);
    }

    function sharesOf(address account) external view returns (uint256) {
        return _shares[account];
    }
}

contract MockWstETH is IWstETH {
    MockStETH public immutable stETH;

    string public constant name = "Wrapped stETH";
    string public constant symbol = "wstETH";
    uint8 public constant decimals = 18;

    mapping(address => uint256) private _balances;
    mapping(address => mapping(address => uint256)) private _allowances;
    uint256 private _totalSupply;

    constructor(address _stETH) {
        stETH = MockStETH(_stETH);
    }

    function totalSupply() external view returns (uint256) {
        return _totalSupply;
    }

    function balanceOf(address account) external view returns (uint256) {
        return _balances[account];
    }

    function allowance(address owner_, address spender) external view returns (uint256) {
        return _allowances[owner_][spender];
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        _allowances[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address _recipient, uint256 _amount) external returns (bool) {
        require(_balances[msg.sender] >= _amount, "balance too low");
        _balances[msg.sender] -= _amount;
        _balances[_recipient] += _amount;
        return true;
    }

    function transferFrom(address _sender, address _recipient, uint256 _amount) external returns (bool) {
        uint256 allowed = _allowances[_sender][msg.sender];
        require(allowed >= _amount, "allowance too low");
        _allowances[_sender][msg.sender] = allowed - _amount;
        require(_balances[_sender] >= _amount, "balance too low");
        _balances[_sender] -= _amount;
        _balances[_recipient] += _amount;
        return true;
    }

    function getWstETHByStETH(uint256 _stETHAmount) public view returns (uint256) {
        return stETH.getSharesByPooledEth(_stETHAmount);
    }

    function getStETHByWstETH(uint256 _wstETHAmount) public view returns (uint256) {
        return stETH.getPooledEthByShares(_wstETHAmount);
    }

    function wrap(uint256 _stETHAmount) external returns (uint256) {
        require(_stETHAmount > 0, "amount=0");
        bool moved = stETH.transferFrom(msg.sender, address(this), _stETHAmount);
        require(moved, "stETH transferFrom failed");

        uint256 wAmount = getWstETHByStETH(_stETHAmount);
        _balances[msg.sender] += wAmount;
        _totalSupply += wAmount;
        return wAmount;
    }

    function unwrap(uint256 _wstETHAmount) external returns (uint256) {
        require(_wstETHAmount > 0, "amount=0");
        require(_balances[msg.sender] >= _wstETHAmount, "insufficient wstETH");

        _balances[msg.sender] -= _wstETHAmount;
        _totalSupply -= _wstETHAmount;

        uint256 stAmount = getStETHByWstETH(_wstETHAmount);
        bool moved = stETH.transfer(msg.sender, stAmount);
        require(moved, "stETH transfer failed");
        return stAmount;
    }
}

contract YieldTreasuryTest is Test {
    YieldTreasury public treasury;
    MockStETH public stETH;
    MockWstETH public wstETH;
    address public agentWallet = address(0x1337);
    address public recipient = address(0xBEEF);
    address public user = address(0xAAAA);

    function setUp() public {
        stETH = new MockStETH();
        wstETH = new MockWstETH(address(stETH));
        treasury = new YieldTreasury(address(stETH), address(wstETH), agentWallet, address(this));

        treasury.setRecipientAllowed(recipient, true);
        treasury.setMaxSpendPerTxStETH(0.75 ether);

        vm.deal(user, 10 ether);
    }

    function testDeposit() public {
        vm.prank(user);
        treasury.deposit{value: 1 ether}();

        assertEq(treasury.totalPrincipalStETH(), 1 ether);
        assertEq(treasury.principalStETHOf(user), 1 ether);
        assertEq(treasury.getAvailableYieldInStETH(), 0);
    }

    function testSpendYield() public {
        vm.prank(user);
        treasury.deposit{value: 10 ether}();

        stETH.simulateYield(1 ether);

        uint256 principalBefore = treasury.totalPrincipalStETH();
        uint256 yieldBefore = treasury.getAvailableYieldInStETH();
        assertGt(yieldBefore, 0);

        vm.prank(agentWallet);
        uint256 spent = treasury.spendYield(recipient, 0.5 ether);

        assertGt(spent, 0);
        assertGt(stETH.balanceOf(recipient), 0);
        assertEq(treasury.totalPrincipalStETH(), principalBefore);
        assertLt(treasury.getAvailableYieldInStETH(), yieldBefore);
    }

    function testSpendYieldEnforcesWhitelistAndCap() public {
        vm.prank(user);
        treasury.deposit{value: 5 ether}();
        stETH.simulateYield(1 ether);

        vm.prank(agentWallet);
        vm.expectRevert(YieldTreasury.CapExceeded.selector);
        treasury.spendYield(recipient, 1 ether);

        vm.prank(agentWallet);
        vm.expectRevert(YieldTreasury.RecipientNotAllowed.selector);
        treasury.spendYield(address(0x1234), 0.1 ether);
    }

    function testWithdrawPrincipal() public {
        vm.startPrank(user);
        treasury.deposit{value: 3 ether}();
        uint256 principalBefore = treasury.principalStETHOf(user);
        treasury.withdrawPrincipal(1 ether);
        vm.stopPrank();

        assertEq(treasury.principalStETHOf(user), principalBefore - 1 ether);
        assertEq(treasury.totalPrincipalStETH(), treasury.principalStETHOf(user));
        assertGt(wstETH.balanceOf(user), 0);
    }
}
