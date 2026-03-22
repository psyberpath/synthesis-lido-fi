// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console2} from "forge-std/Script.sol";
import {YieldTreasury} from "../src/YieldTreasury.sol";

contract DeployYieldTreasury is Script {
    // Official Lido Hoodi addresses from docs.lido.fi/deployed-contracts/hoodi
    address internal constant HOODI_STETH = 0x3508A952176b3c15387C97BE809eaffB1982176a;
    address internal constant HOODI_WSTETH = 0x7E99eE3C66636DE415D2d7C880938F2f40f94De4;

    function run() external {
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address agentWallet = vm.envAddress("AGENT_WALLET_ADDRESS");
        address owner = vm.envOr("TREASURY_OWNER", vm.addr(deployerPrivateKey));

        vm.startBroadcast(deployerPrivateKey);

        YieldTreasury treasury = new YieldTreasury(HOODI_STETH, HOODI_WSTETH, agentWallet, owner);
        console2.log("YieldTreasury deployed at:", address(treasury));

        vm.stopBroadcast();
    }
}
