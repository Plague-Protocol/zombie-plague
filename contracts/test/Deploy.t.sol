// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {PlagueRooms} from "../src/PlagueRooms.sol";
import {MockUSD} from "./MockUSD.sol";

contract DeployTest is Test {
    Deploy script;
    MockUSD usd;
    address safe = makeAddr("safe");
    address backend = makeAddr("backend");

    function setUp() public {
        script = new Deploy();
        usd = new MockUSD();
    }

    function test_theScriptWiresEverythingAndLeavesNoKeysWithTheDeployer() public {
        // outside a broadcast the script contract itself sends the transactions
        Deploy.Deployed memory d = script.deploy(address(script), safe, 2 days, backend, address(usd), 1e18, 10e18);
        assertEq(d.escrow.authorizedGame(), address(d.rooms));
        assertEq(d.fees.authorizedGame(), address(d.rooms));
        assertEq(d.escrow.admin(), d.admin);
        assertEq(d.fees.admin(), d.admin);
        assertTrue(d.rooms.hasRole(d.rooms.DEFAULT_ADMIN_ROLE(), d.admin));
        assertTrue(d.rooms.hasRole(d.rooms.BACKEND_ROLE(), backend));
        assertTrue(d.rooms.hasRole(d.rooms.PAUSER_ROLE(), safe)); // the guardian acts at once
        assertFalse(d.rooms.hasRole(d.rooms.DEFAULT_ADMIN_ROLE(), safe)); // but the admin is the timelock
        assertFalse(d.rooms.hasRole(d.rooms.DEFAULT_ADMIN_ROLE(), address(script)));
        assertFalse(d.rooms.hasRole(d.rooms.DEFAULT_ADMIN_ROLE(), address(this)));
        assertEq(address(d.rooms.token()), address(usd));
        assertEq(d.rooms.feeBps(), 150);
        assertEq(d.rooms.minStake(), 1e18);
        assertEq(d.rooms.maxStake(), 10e18);
        // the implementation itself cannot be initialised by anyone
        vm.expectRevert();
        (bool ok,) = d.implementation.call(abi.encodeCall(PlagueRooms.initialize, (safe, backend, safe, address(usd), address(d.escrow), address(d.fees), 1e18, 10e18)));
        ok;
    }

    function test_adminActionsWaitInTheTimelock_andOnlyTheSafeCanQueueThem() public {
        Deploy.Deployed memory d = script.deploy(address(script), safe, 2 days, backend, address(usd), 1e18, 10e18);
        TimelockController tl = TimelockController(payable(d.admin));
        assertEq(tl.getMinDelay(), 2 days);
        bytes memory call = abi.encodeCall(PlagueRooms.setFeeBps, (0));
        // the safe cannot act directly
        vm.expectRevert();
        vm.prank(safe);
        d.rooms.setFeeBps(0);
        // nobody else can queue
        vm.expectRevert();
        tl.schedule(address(d.rooms), 0, call, bytes32(0), bytes32(0), 2 days);
        // the safe queues; it cannot run before the delay
        vm.prank(safe);
        tl.schedule(address(d.rooms), 0, call, bytes32(0), bytes32(0), 2 days);
        vm.expectRevert();
        vm.prank(safe);
        tl.execute(address(d.rooms), 0, call, bytes32(0), bytes32(0));
        vm.warp(block.timestamp + 2 days);
        vm.prank(safe);
        tl.execute(address(d.rooms), 0, call, bytes32(0), bytes32(0));
        assertEq(d.rooms.feeBps(), 0);
        // the emergency valve waits too
        vm.expectRevert();
        vm.prank(safe);
        d.escrow.emergencyWithdraw(1, safe);
    }

    function test_withoutADelayTheSafeIsTheAdmin_forTestnets() public {
        Deploy.Deployed memory d = script.deploy(address(script), safe, 0, backend, address(usd), 1e18, 10e18);
        assertEq(d.admin, safe);
        assertTrue(d.rooms.hasRole(d.rooms.DEFAULT_ADMIN_ROLE(), safe));
        assertEq(d.escrow.admin(), safe);
    }
}
