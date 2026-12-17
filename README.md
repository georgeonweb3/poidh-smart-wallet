# poidh·smart 📸

**Use [poidh](https://poidh.xyz) from your smart wallet.** Paste a poidh draft URL, connect a Safe, ERC-4337 or EIP-7702 wallet, fund and manage the bounty, confirm the winner, and get the winning NFT delivered into your smart wallet.

- **Live app:** https://georgeonweb3.github.io/poidh-smart-wallet/
- **Built for:** [poidh bounty #1608 — “Build a smart wallet-friendly poidh frontend”](https://poidh.xyz/base/bounty/1608)
- **License:** MIT · **Custody:** none · **poidh contract changes:** none

![poidh·smart](assets/og.png)

## The problem, precisely

PoidhV3 (`0x5555Fa783936C260f77385b4E153B9725feF1719` on Base and Arbitrum One) gates **only bounty creation** behind an EOA check, in the verified source:

```solidity
/// @dev EOAs only (`msg.sender == tx.origin`) to prevent contract issuers becoming NFT sinks.
function createSoloBounty(string calldata name, string calldata description) external payable {
    if (msg.sender != tx.origin) revert ContractsCannotCreateBounties(); // 0x4b087ad8
    ...
}
```

`createOpenBounty` has the same check. Everything else — `acceptClaim`, `submitClaimForVote`, `cancelSolo/OpenBounty`, `withdrawTo` — has **no** origin check; they check `msg.sender == bounty.issuer`. And `_acceptClaim` transfers the claim NFT to `bounty.issuer`.

So the whole compatibility problem reduces to: **who is the issuer, and can that issuer be (or act for) a smart wallet?** Any adapter/relayer *contract* calling `create*` reverts by construction. There are exactly two trust-minimized answers, and this app implements both, picking automatically from the connected account's on-chain code:

## Architecture

### Path A — EIP-7702 smart EOA (zero intermediary)

If `eth_getCode(account)` starts with the EIP-7702 delegation designator `0xef0100`, the account is a smart EOA: it has smart-account code but is still its own transaction origin. `msg.sender == tx.origin` holds, so it calls `createSolo/OpenBounty` **directly**. The issuer *is* the smart wallet; the winning NFT and any refunds land there natively. Nothing to trust, nothing to sweep.

Verified live on Base: account `0xb3aa…0fa8` has code `0xef0100612373d7003d694220f7800eeaf8e3924c0951d3`, and an `eth_call` simulation of `createSoloBounty` from it (balance override) against the production PoidhV3 contract succeeds (`result: 0x`). See [PROOF.md](PROOF.md).

Supported: MetaMask Smart Account, Ambire, and any wallet that upgrades your EOA via EIP-7702.

### Path B — Safe / ERC-4337 contract wallet (signature-derived delegate)

A pure contract wallet can never be `tx.origin`, so it cannot be the issuer. Instead:

1. The user signs a domain-separated message naming their smart wallet and chain:
   `poidh-smart delegate v1 / smartWallet: 0x… / chainId: 8453 / …`
2. The delegate private key is `keccak256("poidh-smart-delegate:" ‖ signature)` (rehashed with a counter if out of secp256k1 range), derived **in the browser only**. It is never stored, transmitted, or seen by any server — this app is a static page with no backend.
3. The smart wallet funds the delegate with **exactly** the bounty amount plus a small, user-visible gas buffer (default 0.00008 ETH). One transfer; the delegate never holds more than one bounty's funds.
4. The delegate creates the bounty (it is the issuer), and later accepts the winning claim or cancels.
5. On acceptance the claim NFT lands with the delegate and is **immediately transferred to the smart wallet** in the same flow. On cancel, refunds are pulled via `withdrawTo(smartWallet)`. A “sweep” action returns pending withdrawals and leftover gas to the smart wallet at any time.
6. **Recovery:** sign the identical message again — same signature, same delegate — to regain control and sweep anything left, from any browser, forever. No seed phrase for the delegate exists or is needed.

Supported: Safe, Coinbase Smart Wallet, and other ERC-4337 accounts connectable via EIP-1193 (injected / WalletConnect-bridged browsers).

### Drafts

Paste any `https://poidh.xyz/d/<cid>` draft URL. The app extracts the CID and fetches the `poidh-bounty-draft` JSON from public IPFS gateways (Pinata → ipfs.io → dweb.link), pre-filling title, description, amount, open/solo and chain. Everything stays editable before creation. Example draft from the bounty: `bafkreibk5inddzrd6obxrrc4jlih3icpdsoperai7w3a2upak72fhjkgkm` (“Visualize the global Base economy”, 0.004 ETH, open, Base).

### Managing

Enter the on-chain bounty id to load the bounty and its claims straight from PoidhV3 (`bounties`, `getClaimsByBountyId`). “Confirm winner” calls `acceptClaim` for solo / no-external-contributor bounties, or `submitClaimForVote` for open bounties with contributors (issuer weight auto-votes YES per protocol rules; `resolveVote` is permissionless after the voting period). Cancel and sweep are one click each. The homepage also lists the latest live Base bounties read from the contract.

## Security assumptions, limitations, tradeoffs

- **Delegate key scope.** Whoever can produce the derivation signature controls the delegate. For a Safe, that means the specific owner EOA that signed — a different owner derives a *different* delegate. Designate one owner as bounty operator, or prefer Path A. The signature is over a fixed, human-readable, domain-separated message; it authorizes nothing on-chain by itself.
- **Deterministic signatures.** Re-derivation assumes the wallet produces the same ECDSA signature for the same message (RFC 6979 deterministic signing, the default in MetaMask/Rabby/Ambire and hardware wallets). If a wallet randomized signatures, the delegate would differ per session — funds would still be recoverable only from the original session. Test recovery with a sweep before funding large bounties.
- **Browser trust.** The delegate key exists in page memory during the session. This is the standard hot-signer tradeoff, bounded by exact-amount funding: worst case exposure is one bounty plus the gas buffer, and only while funded. Self-host (below) to remove CDN trust; the only runtime dependency is ethers.js.
- **Open-bounty voting.** With external contributors, acceptance requires the protocol vote; the NFT then goes to the issuer (delegate) and the app's sweep/confirm flow delivers it to the smart wallet. `resolveVote` after the deadline is permissionless.
- **Gas buffer.** If network gas spikes beyond the buffer, top the delegate up from the smart wallet (the app re-checks balance before creating and only requests the shortfall).
- **No contract changes, no relayer, no server.** The app is one static HTML file. It cannot move funds without your wallet's signature (funding) or your derivation signature (delegate).

## Run it yourself

```bash
git clone https://github.com/georgeonweb3/poidh-smart-wallet
cd poidh-smart-wallet
python3 -m http.server 8080   # or any static host; then open http://localhost:8080
```

No build step. For a fully self-hosted deployment, vendor `ethers@6.13.4` UMD next to `index.html` and point the `<script src>` at it.

## Test: end-to-end lifecycle proof

`test/fork-e2e.mjs` runs the full lifecycle against the **verified PoidhV3 source** (`test/contracts/src/PoidhV3.sol`, from Sourcify for the Base deployment) on a local anvil chain, and can also run against a Base fork:

```bash
npm i ethers@6            # or set NODE_PATH to an existing ethers install
anvil --port 8545 &       # local chain
LOCAL=1 node test/fork-e2e.mjs

# or against live Base state:
anvil --fork-url https://mainnet.base.org --port 8545 &
node test/fork-e2e.mjs
```

It asserts: (1) a contract wallet calling `createSoloBounty` reverts; (2) the signature-derived delegate (identical derivation to the app) is funded by the contract wallet, creates the bounty, a claimant claims, the delegate accepts, **the NFT ends up owned by the contract wallet**, and the claimant withdraws 0.000975 ETH (0.001 minus the 2.5% protocol fee); (3) an EIP-7702-delegated EOA creates directly and the NFT lands in the smart EOA. Full transcript: [PROOF.md](PROOF.md).

`test/ContractWallet.sol` and `test/MockClaimNFT.sol` are minimal stand-ins (owner-gated `exec`; ERC721 + `mintToEscrow`) used only by the test. `test/bytecode.json` holds their compiled bytecode plus PoidhV3's (solc 0.8.24, cancun, optimizer 200 — matching the verified deployment settings) so the test runs without a Solidity toolchain.

## Supported wallets

| Wallet type | Path | Intermediary |
|---|---|---|
| EIP-7702 smart EOA (MetaMask Smart Account, Ambire, …) | Direct | None |
| Safe | Delegate | Signature-derived signer, exact-amount funding |
| ERC-4337 (Coinbase Smart Wallet, …) | Delegate | Signature-derived signer, exact-amount funding |
| Plain EOA | Direct | None (upgrade to 7702 any time; app keeps working) |

Chains: Base (8453) and Arbitrum One (42161) — same PoidhV3 address on both.

---

Independent open-source project, not affiliated with poidh. Built by [George Agbe](https://github.com/georgeonweb3) for poidh bounty #1608.
