// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title SignIn
 * @notice Proves to the game server that a wallet is yours, for wallets that cannot sign a message (MiniPay does not
 *         support personal_sign). The server hands out a one-time code; the wallet calls hello(code); the server reads
 *         the Hello event from the transaction's receipt and checks that the code is the one it gave that address.
 *         Only the wallet's own key can make msg.sender that address, which is the whole proof.
 *
 *         It holds no money, keeps no state and has no owner: there is nothing in it to attack or to upgrade.
 */
contract SignIn {
    /// @notice `who` presented the server's one-time `code`.
    event Hello(address indexed who, bytes32 indexed code);

    function hello(bytes32 code) external {
        emit Hello(msg.sender, code);
    }
}
