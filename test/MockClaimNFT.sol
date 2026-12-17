// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
/// Minimal ERC721 + mintToEscrow stand-in for the poidh claim NFT (fork/local tests only).
contract MockClaimNFT {
    mapping(uint256 => address) public ownerOf;
    mapping(uint256 => string) public tokenURI;
    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    function mintToEscrow(uint256 tokenId, string calldata uri) external {
        require(ownerOf[tokenId] == address(0), "exists");
        ownerOf[tokenId] = msg.sender; tokenURI[tokenId] = uri;
        emit Transfer(address(0), msg.sender, tokenId);
    }
    function transferFrom(address from, address to, uint256 tokenId) external {
        require(ownerOf[tokenId] == from, "not owner");
        require(msg.sender == from, "not sender");
        ownerOf[tokenId] = to; emit Transfer(from, to, tokenId);
    }
    function balanceOf(address) external pure returns (uint256) { return 0; }
    function safeTransferFrom(address, address, uint256) external pure { revert("unused"); }
    function safeTransferFrom(address, address, uint256, bytes calldata) external pure { revert("unused"); }
    function approve(address, uint256) external pure { revert("unused"); }
    function setApprovalForAll(address, bool) external pure { revert("unused"); }
    function getApproved(uint256) external pure returns (address) { return address(0); }
    function isApprovedForAll(address, address) external pure returns (bool) { return false; }
    function supportsInterface(bytes4) external pure returns (bool) { return true; }
}
