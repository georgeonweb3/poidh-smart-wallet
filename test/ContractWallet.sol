// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
/// Minimal Safe/ERC-4337 stand-in for fork tests: owner-gated exec, can receive ETH/NFTs.
contract ContractWallet {
    address public owner;
    constructor(address _owner) { owner = _owner; }
    receive() external payable {}
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC721Received.selector;
    }
    function exec(address to, uint256 value, bytes calldata data) external returns (bytes memory) {
        require(msg.sender == owner, "not owner");
        (bool ok, bytes memory ret) = to.call{value: value}(data);
        require(ok, "exec failed");
        return ret;
    }
}
