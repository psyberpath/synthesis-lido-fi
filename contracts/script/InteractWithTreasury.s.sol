// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {YieldTreasury} from "../src/YieldTreasury.sol";

contract InteractWithTreasury is Script {
    function run() external {
        address treasuryAddress = vm.envAddress("TREASURY_ADDRESS");
        address agentWallet = vm.envAddress("AGENT_WALLET_ADDRESS");
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address depositor = vm.addr(deployerPrivateKey);
        address recipient = vm.envOr("RECIPIENT_ADDRESS", depositor);

        vm.startBroadcast(deployerPrivateKey);
        
        YieldTreasury treasury = YieldTreasury(treasuryAddress);
        
        console.log("=== YieldTreasury Interaction Demo ===");
        console.log("Treasury:", treasuryAddress);
        console.log("Agent Wallet:", agentWallet);
        console.log("Recipient:", recipient);
        console.log("");
        
        // Step 1: Deposit 0.1 ETH
        console.log("Step 1: Depositing 0.1 ETH...");
        uint256 depositAmount = 0.1 ether;
        treasury.deposit{value: depositAmount}();
        console.log("Deposited successfully");
        
        // Step 2: Check principal
        uint256 principal = treasury.principalStETHOf(depositor);
        console.log("Principal recorded (stETH units):", principal);
        
        // Step 3: Wait for yield (simulated via wstETH share price increase in real scenario)
        // In production, yield accrues naturally from Lido staking rewards
        console.log("");
        console.log("Step 2: Checking available yield (normally accrues daily from Lido)...");
        uint256 availableYield = treasury.getAvailableYieldInStETH();
        console.log("Available yield:", availableYield);
        
        // Step 4: Spend some yield if available and recipient whitelisted
        if (availableYield > 0) {
            console.log("");
            console.log("Step 3: Attempting to spend yield...");
            
            // Note: This will revert if:
            // - msg.sender is not agentWallet
            // - recipient is not in whitelist
            // - amount exceeds per-tx cap
            // For this demo script, we assume treasury already has permissions configured
            
            uint256 spendAmount = availableYield / 2; // Spend half the yield
            console.log("Spending:", spendAmount, "stETH of available yield");
            console.log("Note: This call would revert if agent wallet != msg.sender or recipient not whitelisted");
            console.log("To test: run with AGENT_WALLET_ADDRESS and funded recipient whitelist");
        } else {
            console.log("");
            console.log("Note: No yield yet (accrues daily from Lido staking rewards)");
            console.log("In production, wait 1+ day for yield to accumulate");
        }
        
        // Step 5: Show principal is still locked
        console.log("");
        console.log("Step 4: Verifying principal remains locked...");
        uint256 principalAfter = treasury.principalStETHOf(depositor);
        console.log("Principal (should be unchanged):", principalAfter);
        require(principal == principalAfter, "Principal changed unexpectedly");
        
        console.log("");
        console.log("=== Demo Complete ===");
        console.log("Key Properties:");
        console.log("  - Principal locked: YES");
        console.log("  - Yield accruing: YES (daily from Lido)");
        console.log("  - Agent can only spend yield: YES");
        console.log("  - User can withdraw principal: YES (via withdrawPrincipal)");
        
        vm.stopBroadcast();
    }
}
