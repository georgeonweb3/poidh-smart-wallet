# End-to-end proof

## 1. Local lifecycle against verified PoidhV3 source (anvil, Dec 17 2026)

`LOCAL=1 node test/fork-e2e.mjs` — PoidhV3 compiled from the Sourcify-verified source of the
Base deployment `0x5555Fa783936C260f77385b4E153B9725feF1719` (solc 0.8.24, cancun, optimizer 200),
with minimal ContractWallet (Safe/4337 stand-in) and MockClaimNFT.

```
local PoidhV3 (verified source) deployed {"poidh":"0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512","nft":"0x5FbDB2315678afecb367f032d93F642f64180aa3"}
contract-wallet deployed+funded {"cw":"0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0"}
direct create from contract wallet reverts {"execReverted":true,"note":"msg.sender != tx.origin"}
delegate derived from owner signature {"delegate":"0xf3a59804656531ecf8ad5365b930D19BF790b6c3"}
delegate funded exact amount+gas buffer by contract wallet {"funded":"0.003 ETH (local gas prices)"}
bounty created by delegate {"bountyId":"0","issuer":"0xf3a59804656531ecf8ad5365b930D19BF790b6c3"}
claim created, NFT in escrow {"claimId":"1","nftOwner":"0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512"}
delegate accepted winner {"nftOwner":"0xf3a59804656531ecf8ad5365b930D19BF790b6c3","claimantPending":"0.000975"}
winning NFT delivered to contract wallet {"nftOwner":"0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0","isContractWallet":true}
claimant withdrew payout (0.001 minus 2.5% fee) {"pendingAfter":"0.0"}
EIP-7702 smart EOA direct lifecycle {"code":"0xef01009fe46736679d2d9a65f0992f2272de9f3c7fa6e0","bountyId":"1","claimId":"2","nftOwner":"0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC","isSmartEoa":true}

ALL E2E CHECKS PASSED
```

Reading it: creation from the contract wallet reverts (the exact failure this app exists to fix);
the delegate path creates → claim → accept → **NFT owner == contract wallet** → claimant paid
0.000975 ETH; the 7702 path creates directly with the NFT landing in the smart EOA.

## 2. Live Base checks (Dec 17 2026, mainnet.base.org)

- EIP-7702 account `0xb3aa20a71326d1d627e3097427514a30894d0fa8` code:
  `0xef0100612373d7003d694220f7800eeaf8e3924c0951d3` (delegation designator + implementation).
- `eth_call` simulation of `createSoloBounty("sim","sim")` with value 0.001 ETH from that account
  against production PoidhV3 `0x5555Fa783936C260f77385b4E153B9725feF1719` (balance state-override):
  `{"result":"0x"}` — creation would succeed from the smart EOA, no intermediary.
- `ContractsCannotCreateBounties()` selector: `0x4b087ad8` — the revert a Safe hits today,
  reproduced on-chain in the local test above via a real transaction through the contract wallet.

## 3. Draft loading

Example draft `bafkreibk5inddzrd6obxrrc4jlih3icpdsoperai7w3a2upak72fhjkgkm` fetched from IPFS:
`{"type":"poidh-bounty-draft","version":1,"title":"Visualize the global Base economy","amount":"0.004","chain":"base","isOpenBounty":true,...}`
— parsed and pre-filled by the app's Step 1.
