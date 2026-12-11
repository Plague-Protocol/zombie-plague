// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {SignIn} from "../src/SignIn.sol";

/// One SignIn per chain; the server's SIGNIN_ADDRESS points at it. No owner and no settings, so nothing to hand over.
///   forge script script/DeploySignIn.s.sol --rpc-url $CELO_RPC --private-key $DEPLOYER_KEY --broadcast --verify
contract DeploySignIn is Script {
    function run() external returns (SignIn s) {
        vm.startBroadcast();
        s = new SignIn();
        vm.stopBroadcast();
        console2.log("SignIn", address(s));
    }
}
