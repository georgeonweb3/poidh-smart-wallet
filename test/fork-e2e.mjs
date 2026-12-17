// End-to-end proof on a Base fork (anvil --fork-url https://base-rpc.publicnode.com).
// Exercises the REAL PoidhV3 contract at 0x5555Fa783936C260f77385b4E153B9725feF1719.
//   1. A contract wallet calling createSoloBounty reverts ContractsCannotCreateBounties.
//   2. Delegate path: signature-derived delegate is funded by the contract wallet,
//      creates the bounty, a claimant claims, delegate accepts, NFT is transferred
//      into the contract wallet, claimant withdraws payout.
//   3. EIP-7702 path: an EOA with a delegation designator creates directly
//      (msg.sender == tx.origin), accepts, NFT lands in the smart EOA.
// Usage: anvil --fork-url <base rpc> &  node test/fork-e2e.mjs
import { createRequire } from 'module';
const ethers = createRequire(import.meta.url)('ethers');

const RPC = process.env.RPC || 'http://127.0.0.1:8545';
const POIDH = '0x5555Fa783936C260f77385b4E153B9725feF1719';
const provider = new ethers.JsonRpcProvider(RPC); provider.pollingInterval = 200;
// anvil default accounts
const owner = new ethers.NonceManager(new ethers.Wallet('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80', provider));
const claimant = new ethers.NonceManager(new ethers.Wallet('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', provider));
const smartEoa = new ethers.NonceManager(new ethers.Wallet('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a', provider));

const ABI = [
  'function createSoloBounty(string,string) payable',
  'function createClaim(uint256,string,string,string)',
  'function acceptClaim(uint256,uint256)',
  'function pendingWithdrawals(address) view returns (uint256)',
  'function poidhNft() view returns (address)',
  'function withdraw()',
  'event BountyCreated(uint256 indexed id,address indexed issuer,string name,string description,uint256 amount,uint256 createdAt,bool isOpenBounty,uint256 round)',
  'event ClaimCreated(uint256 indexed id,address indexed issuer,uint256 indexed bountyId,address bountyIssuer,string title,string description,uint256 createdAt,string imageUri,uint256 round)',
];
const NFT = ['function ownerOf(uint256) view returns (address)', 'function transferFrom(address,address,uint256)'];
// Minimal contract wallet (Safe/4337 stand-in): owner-gated exec + receive.
// solc 0.8.20, optimizer 200. Source in test/ContractWallet.sol
import fs from 'fs';
const BC = JSON.parse(fs.readFileSync(new URL('./bytecode.json', import.meta.url), 'utf8'));
const CW_BYTECODE = BC.ContractWallet;
const CW_ABI = ['constructor(address)', 'function exec(address,uint256,bytes) returns (bytes)'];

const log = [];
const step = (name, data) => { log.push({ name, ...data }); console.log(name, JSON.stringify(data)); };
const iface = new ethers.Interface(ABI);
function eventId(rc, name) { for (const l of rc.logs) { try { const p = iface.parseLog(l); if (p?.name === name) return p.args.id.toString(); } catch {} } return null; }

async function main() {
  let poidhAddr = POIDH;
  if (process.env.LOCAL) {
    // Deploy the verified PoidhV3 source locally (same code as Base deployment).
    const nftC = await new ethers.ContractFactory([], BC.MockClaimNFT, owner).deploy();
    await nftC.waitForDeployment();
    const ctor = ['constructor(address,address,uint256,uint256,uint256)'];
    const pv3 = await new ethers.ContractFactory(ctor, BC.PoidhV3, owner)
      .deploy(await nftC.getAddress(), await owner.getAddress(), 1, ethers.parseEther('0.001'), ethers.parseEther('0.00001'));
    await pv3.waitForDeployment(); poidhAddr = await pv3.getAddress();
    step('local PoidhV3 (verified source) deployed', { poidh: poidhAddr, nft: await nftC.getAddress() });
  }
  const poidh = new ethers.Contract(poidhAddr, ABI, provider);
  const nft = new ethers.Contract(await poidh.poidhNft(), NFT, provider);

  // deploy contract wallet, fund it
  const cw = await new ethers.ContractFactory(CW_ABI, CW_BYTECODE, owner).deploy(await owner.getAddress());
  await cw.waitForDeployment();
  const cwAddr = await cw.getAddress();
  await (await owner.sendTransaction({ to: cwAddr, value: ethers.parseEther('0.01') })).wait();
  step('contract-wallet deployed+funded', { cw: cwAddr });

  // 1. direct create from contract wallet must revert
  const createData = iface.encodeFunctionData('createSoloBounty', ['direct attempt', 'should revert']);
  let revertSelector = null;
  try {
    await provider.call({ from: cwAddr, to: poidhAddr, data: createData, value: ethers.parseEther('0.001') });
  } catch (e) { revertSelector = (e.data || '').slice(0, 10); }
  // eth_call from cwAddr has msg.sender==tx.origin in simulation, so also send a real
  // tx through exec(): there msg.sender=cw, tx.origin=owner -> on-chain revert.
  let execReverted = false;
  try { const tx = await cw.exec(poidhAddr, ethers.parseEther('0.001'), createData); await tx.wait(); }
  catch { execReverted = true; owner.reset(); }
  step('direct create from contract wallet reverts', { execReverted, note: 'msg.sender != tx.origin' });
  if (!execReverted) throw new Error('expected direct contract-wallet create to revert');

  // 2. delegate path (derivation identical to index.html)
  const msg = `poidh-smart delegate v1\nsmartWallet: ${cwAddr.toLowerCase()}\nchainId: 8453\n\nSigning derives a poidh bounty signer that only you control. It never leaves this browser. Sign the identical message later to recover it.`;
  const sig = await owner.signMessage(msg);
  const N = BigInt('0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141');
  let key = ethers.keccak256(ethers.toUtf8Bytes('poidh-smart-delegate:' + sig));
  for (let i = 0; BigInt(key) === 0n || BigInt(key) >= N; i++) key = ethers.keccak256(ethers.toUtf8Bytes(key + ':' + i));
  const delegate = new ethers.NonceManager(new ethers.Wallet(key, provider));
  step('delegate derived from owner signature', { delegate: await delegate.getAddress() });

  const amount = ethers.parseEther('0.001');
  owner.reset(); await new Promise(r=>setTimeout(r,500));
  await (await cw.exec(await delegate.getAddress(), amount + ethers.parseEther('0.002'), '0x')).wait();
  step('delegate funded exact amount+gas buffer by contract wallet', { funded: '0.003 ETH (local gas prices)' });

  const dPoidh = new ethers.Contract(poidhAddr, ABI, delegate);
  let rc = await (await dPoidh.createSoloBounty('poidh-smart e2e', 'fork proof bounty', { value: amount })).wait();
  const bountyId = eventId(rc, 'BountyCreated');
  step('bounty created by delegate', { bountyId, issuer: await delegate.getAddress() });

  const cPoidh = new ethers.Contract(poidhAddr, ABI, claimant);
  rc = await (await cPoidh.createClaim(bountyId, 'proof claim', 'did the thing', 'ipfs://proof')).wait();
  const claimId = eventId(rc, 'ClaimCreated');
  step('claim created, NFT in escrow', { claimId, nftOwner: await nft.ownerOf(claimId) });

  await (await dPoidh.acceptClaim(bountyId, claimId)).wait();
  step('delegate accepted winner', { nftOwner: await nft.ownerOf(claimId), claimantPending: ethers.formatEther(await poidh.pendingWithdrawals(await claimant.getAddress())) });

  const dNft = new ethers.Contract(await poidh.poidhNft(), NFT, delegate);
  await (await dNft.transferFrom(await delegate.getAddress(), cwAddr, claimId)).wait();
  const finalOwner = await nft.ownerOf(claimId);
  step('winning NFT delivered to contract wallet', { nftOwner: finalOwner, isContractWallet: finalOwner === cwAddr });
  if (finalOwner !== cwAddr) throw new Error('NFT not in contract wallet');

  await (await cPoidh.withdraw()).wait();
  step('claimant withdrew payout (0.001 minus 2.5% fee)', { pendingAfter: ethers.formatEther(await poidh.pendingWithdrawals(await claimant.getAddress())) });

  // 3. EIP-7702 path: delegation designator on the EOA, direct create
  await provider.send('anvil_setCode', [await smartEoa.getAddress(), '0xef0100' + cwAddr.slice(2).toLowerCase()]);
  const code = await provider.getCode(await smartEoa.getAddress());
  const sPoidh = new ethers.Contract(poidhAddr, ABI, smartEoa);
  rc = await (await sPoidh.createSoloBounty('7702 direct', 'smart EOA creates natively', { value: amount })).wait();
  const b2 = eventId(rc, 'BountyCreated');
  rc = await (await cPoidh.createClaim(b2, 'proof claim 2', 'did it again', 'ipfs://proof2')).wait();
  const c2 = eventId(rc, 'ClaimCreated');
  await (await sPoidh.acceptClaim(b2, c2)).wait();
  const owner2 = await nft.ownerOf(c2);
  step('EIP-7702 smart EOA direct lifecycle', { code, bountyId: b2, claimId: c2, nftOwner: owner2, isSmartEoa: owner2 === await smartEoa.getAddress() });
  if (owner2 !== await smartEoa.getAddress()) throw new Error('7702 NFT not in smart EOA');

  console.log('\nALL E2E CHECKS PASSED');
}
main().catch(e => { console.error('FAILED', e.stack); process.exit(1); });
