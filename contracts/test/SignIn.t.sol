// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, Vm} from "forge-std/Test.sol";
import {SignIn} from "../src/SignIn.sol";

contract SignInTest is Test {
    function test_theEventNamesTheCallerAndTheCode() public {
        SignIn s = new SignIn();
        address me = makeAddr("me");
        vm.recordLogs();
        vm.prank(me);
        s.hello(bytes32(uint256(0xabc)));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, 1);
        assertEq(logs[0].emitter, address(s));
        assertEq(logs[0].topics[0], keccak256("Hello(address,bytes32)"));
        assertEq(logs[0].topics[1], bytes32(uint256(uint160(me))));
        assertEq(logs[0].topics[2], bytes32(uint256(0xabc)));
    }

    function test_itHoldsNothing() public {
        SignIn s = new SignIn();
        (bool ok,) = address(s).call{value: 1}("");
        assertFalse(ok); // no receive: money sent to it bounces
    }
}
