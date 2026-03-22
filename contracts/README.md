## stETH Agent Treasury (Hoodi)

Yield-only operating budget primitive for AI agents.

Core promise:

- Human deposits ETH.
- Treasury stakes via Lido stETH and wraps into wstETH.
- Principal baseline is tracked as deposited stETH value, while treasury assets are held in non-rebasing wstETH.
- Agent can only spend yield, and only under contract-level permissions.

This repository now targets Hoodi, which is Lido's current official testnet, replacing deprecated Holesky.

## Why this design

The Lido integration guide recommends avoiding direct bookkeeping on rebasing stETH balances and instead using shares/non-rebasing representations for protocol accounting.

Implementation choices:

- Deposits are wrapped to wstETH for non-rebasing custody.
- Principal floor is tracked as stETH baseline at deposit time.
- Yield computed as excess value above principal.
- Agent spend path enforces principal floor plus permissions.

## Contract summary

Main contract: src/YieldTreasury.sol

Key properties:

- Deposit: ETH -> stETH submit -> wrap to wstETH principal.
- Principal lock: tracked in totalPrincipalStETH and principalStETHOf[user].
- Agent cannot withdraw principal.
- Agent spend function spendYield(...) can only use yield above principal.
- Permission controls:
  - recipientWhitelist
  - maxSpendPerTxStETH

## Official Hoodi addresses used

Source: https://docs.lido.fi/deployed-contracts/hoodi/

- stETH (Lido proxy): 0x3508A952176b3c15387C97BE809eaffB1982176a
- wstETH: 0x7E99eE3C66636DE415D2d7C880938F2f40f94De4
- Chain ID: 560048

## RPC and explorer

- Example Hoodi RPC (public): https://ethereum-hoodi-rpc.publicnode.com
- Explorer: https://hoodi.etherscan.io
- Explorer API for verification: https://api-hoodi.etherscan.io/api

## Setup

1. Create .env with:

- PRIVATE_KEY=...
- AGENT_WALLET_ADDRESS=0x...
- TREASURY_OWNER=0x... (optional; defaults to deployer)
- HOODI_RPC_URL=https://ethereum-hoodi-rpc.publicnode.com
- ETHERSCAN_API_KEY=...

2. Get Hoodi ETH from a faucet (e.g. pk910.de Hoodi PoW faucet).

3. Build and test:

- forge build
- forge test -vv

## Deploy to Hoodi

- forge script script/DeployYieldTreasury.s.sol:DeployYieldTreasury --rpc-url hoodi --broadcast

## Verify on Hoodi explorer

Replace <DEPLOYED_ADDRESS> with your deployed treasury address:

- forge verify-contract <DEPLOYED_ADDRESS> src/YieldTreasury.sol:YieldTreasury --chain hoodi --watch --constructor-args $(cast abi-encode "constructor(address,address,address,address)" 0x3508A952176b3c15387C97BE809eaffB1982176a 0x7E99eE3C66636DE415D2d7C880938F2f40f94De4 $AGENT_WALLET_ADDRESS ${TREASURY_OWNER:-$(cast wallet address --private-key $PRIVATE_KEY)})

If your Foundry version does not resolve the hoodi alias, use --verifier-url https://api-hoodi.etherscan.io/api and explicit chain-id 560048 where needed.

## Interaction script for demo

After deployment, use the interaction script to demonstrate the contract:

```bash
PRIVATE_KEY=0x... AGENT_WALLET_ADDRESS=0x... TREASURY_ADDRESS=<deployed_address> \
  forge script script/InteractWithTreasury.s.sol:InteractWithTreasury --rpc-url hoodi --broadcast
```

This script will:

1. Deposit 0.1 ETH into the treasury.
2. Record principal baseline.
3. Check available yield (note: accrues daily from Lido rewards).
4. Demonstrate principal remains locked after yield observation.
5. Output CFO-style status report.

## MCP Server for tool-based access

For Phase 2 bounty, the mcp-server/ subdirectory provides Model Context Protocol integration:

```bash
cd ../mcp-server
npm install
npm run build
export TREASURY_ADDRESS=<deployed_address> HOODI_RPC_URL=https://ethereum-hoodi-rpc.publicnode.com
npm start
```

Available tools (callable by Claude, agents, etc.):

- `getTreasuryStatus`: Query principal, yield, metrics
- `depositPrincipal`: Get instructions for staking ETH
- `harvestYield`: Execute yield spending transactions
- `getLidoAPY`: Fetch Lido staking yield APY
- `explainPosition`: CFO-style narrative of treasury state

MCP server connects via stdio protocol and can be integrated with Claude Desktop, custom agents, or other MCP clients.

## Demo flow checklist for judges

1. **Deployment**: Run `forge script ... --broadcast` and capture deployed address.
2. **Verification**: Run `forge verify-contract` to prove source code on Hoodi Etherscan.
3. **Interaction**: Run `forge script InteractWithTreasury.s.sol` to deposit + demonstrate principal lock.
4. **MCP Query**: Call `getTreasuryStatus` via MCP server to get structured position data.
5. **Explain narrative**: Call `explainPosition` to see CFO-style report on treasury state.

This demonstrates:

- principal structurally inaccessible to agent (enforced at contract level),
- spendable yield balance the agent can query/draw,
- configurable permissions (whitelist + per-tx cap),
- MCP integration for programmatic access and agent narratives.
