// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {YieldTreasury} from "../src/YieldTreasury.sol";

contract SpendYieldDemo is Script {
    function run() external {
        address treasuryAddress = vm.envAddress("TREASURY_ADDRESS");
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPrivateKey);

        address recipient = vm.envOr("RECIPIENT_ADDRESS", deployer);
        uint256 dustAmount = vm.envOr("SPEND_YIELD_AMOUNT_WEI", uint256(1));

        YieldTreasury treasury = YieldTreasury(treasuryAddress);

        vm.startBroadcast(deployerPrivateKey);

        console.log("=== SpendYield Demo ===");
        console.log("Treasury:", treasuryAddress);
        console.log("Deployer:", deployer);
        console.log("Recipient:", recipient);
        console.log("Dust amount (wei):", dustAmount);

        // Configure spending policy for demo.
        treasury.setRecipientAllowed(recipient, true);
        treasury.setMaxSpendPerTxStETH(type(uint256).max);

        // Switch agent to deployer so we can demonstrate spendYield call from this key.
        address previousAgent = treasury.agentWallet();
        treasury.setAgentWallet(deployer);
        console.log("Agent switched for demo. Previous agent:", previousAgent);

        // This call may revert with ExceedsYield on fresh deposits, which proves enforcement.
        treasury.spendYield(recipient, dustAmount);

        console.log("spendYield call succeeded.");
        console.log("=== Demo Complete ===");

        vm.stopBroadcast();
    }
}
