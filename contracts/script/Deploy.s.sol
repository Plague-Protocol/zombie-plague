// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {PlagueRooms} from "../src/PlagueRooms.sol";
import {PotEscrow} from "../src/PotEscrow.sol";
import {FeeManager} from "../src/FeeManager.sol";

/**
 * Deploys the staked rooms for one stake token: PotEscrow (custody), FeeManager, the PlagueRooms implementation and its
 * UUPS proxy, already wired together, with the keys in the right hands and none left with the deployer.
 *
 *   SAFE            the multisig. It runs the timelock (proposes and executes) and is the guardian (can pause at once).
 *   TIMELOCK_DELAY  seconds every admin action waits in the timelock (upgrades, config, the escrow's emergency valve,
 *                   fee withdrawals). Default two days. 0: no timelock, the SAFE is the admin directly (testnet only).
 *   BACKEND         the game server's settle key (BACKEND_ROLE). Holds no funds; pays no gas for players.
 *   TOKEN           the stake token (USDm 18 decimals, or USDT 6 decimals: one deployment per token).
 *   MIN_STAKE, MAX_STAKE   in the token's own units.
 *
 * Celo Sepolia first. After a broadcast, CHECK the result on chain (`cast code <proxy>`): a forge broadcast file alone
 * proved nothing once before (plague-celo's recorded a mainnet address with no bytecode). Then verify all of them on
 * Celoscan.
 *
 *   forge script script/Deploy.s.sol --rpc-url $CELO_RPC --private-key $DEPLOYER_KEY --broadcast --verify
 */
contract Deploy is Script {
    struct Deployed { PlagueRooms rooms; PotEscrow escrow; FeeManager fees; address implementation; address admin; }

    /// @dev Everything in one place so a test can build exactly what the script builds. `deployer` sends the transactions.
    function deploy(address deployer, address safe, uint256 delay, address backend, address token, uint96 minStake, uint96 maxStake)
        public returns (Deployed memory d)
    {
        require(safe != address(0), "SAFE");
        if (delay > 0) {
            address[] memory safeOnly = new address[](1);
            safeOnly[0] = safe;
            // no admin of its own: the timelock answers only to itself (changing its delay or roles also waits)
            d.admin = address(new TimelockController(delay, safeOnly, safeOnly, address(0)));
        } else {
            d.admin = safe;
        }
        // The proxy comes fourth from here: the escrow and fee contracts are made pointing at it, so nobody holds their
        // admin for even a moment on the way.
        address proxyAt = vm.computeCreateAddress(deployer, vm.getNonce(deployer) + 3);
        d.escrow = new PotEscrow(d.admin, proxyAt, token);
        d.fees = new FeeManager(d.admin, proxyAt, token);
        d.implementation = address(new PlagueRooms());
        ERC1967Proxy proxy = new ERC1967Proxy(
            d.implementation,
            abi.encodeCall(PlagueRooms.initialize, (d.admin, backend, safe, token, address(d.escrow), address(d.fees), minStake, maxStake))
        );
        require(address(proxy) == proxyAt, "proxy address");
        d.rooms = PlagueRooms(address(proxy));
    }

    function run() external returns (Deployed memory d) {
        address safe = vm.envAddress("SAFE");
        uint256 delay = vm.envOr("TIMELOCK_DELAY", uint256(2 days));
        address backend = vm.envAddress("BACKEND");
        address token = vm.envAddress("TOKEN");
        uint96 minStake = uint96(vm.envUint("MIN_STAKE"));
        uint96 maxStake = uint96(vm.envUint("MAX_STAKE"));
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers(); // the broadcaster (msg.sender in a script is not)
        d = deploy(deployer, safe, delay, backend, token, minStake, maxStake);
        vm.stopBroadcast();
        console2.log("PlagueRooms proxy   ", address(d.rooms));
        console2.log("PlagueRooms impl    ", d.implementation);
        console2.log("PotEscrow           ", address(d.escrow));
        console2.log("FeeManager          ", address(d.fees));
        console2.log(delay > 0 ? "Timelock (admin)    " : "Admin (no timelock) ", d.admin);
    }
}
