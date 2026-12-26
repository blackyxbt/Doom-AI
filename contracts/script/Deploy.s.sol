// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {IntentRouter} from "../src/IntentRouter.sol";

/// @notice Deploys IntentRouter against the chain's Universal Router 2.1.2.
///   UNIVERSAL_ROUTER=0x... forge script script/Deploy.s.sol --rpc-url <rpc> --account <keystore-name> --broadcast
/// Then set NEXT_PUBLIC_INTENT_ROUTER=<deployed address> and NEXT_PUBLIC_INTENT_ROUTER_CHAIN=<chain id>
/// in the web app's env.
contract Deploy is Script {
    function run() external returns (IntentRouter router) {
        address universalRouter = vm.envAddress("UNIVERSAL_ROUTER");
        vm.startBroadcast();
        router = new IntentRouter(universalRouter);
        vm.stopBroadcast();
        console.log("IntentRouter:", address(router));
    }
}
