# YieldTreasury MCP Server

Model Context Protocol server for both:

- YieldTreasury operations on Hoodi testnet
- Universal Lido operations on Ethereum mainnet (stake, unstake, wrap/unwrap, balances, rewards, governance)

## Features

- **getTreasuryStatus**: Query current principal locked, yield available, and key metrics
- **depositPrincipal**: Get instructions for staking ETH into the treasury
- **harvestYield**: Execute yield spending transactions to whitelisted recipients
- **getLidoAPY**: Fetch current Lido staking APY and yield information
- **explainPosition**: Generate CFO-style narrative of treasury state and performance
- **stake**: Stake ETH directly into Lido stETH on mainnet (`dry_run` supported)
- **unstake**: Request withdrawals via WithdrawalQueueERC721 (`dry_run` supported)
- **wrap**: Convert stETH to wstETH (`dry_run` supported)
- **unwrap**: Convert wstETH back to stETH (`dry_run` supported)
- **get_balances**: Read ETH/stETH/wstETH + withdrawal queue statuses
- **get_rewards**: Fetch APR from Lido API and estimate daily/monthly rewards
- **get_vault_health**: MCP-callable EarnETH/EarnUSD vault health snapshot (APY vs benchmark + allocation mix)
- **governance_vote**: Vote on Aragon governance proposals (`dry_run` supported)

Execution model:

- Universal Lido write tools (`stake`, `unstake`, `wrap`, `unwrap`, `governance_vote`) execute on-chain transactions when `dry_run=false` and return transaction hashes (or execution errors).
- Treasury helper tools (`depositPrincipal`, `harvestYield`) currently return executable commands for manual treasury ops.

## Setup

### Prerequisites

- Node.js 18+
- TypeScript 5+
- Access to Hoodi testnet RPC (https://ethereum-hoodi-rpc.publicnode.com)

### Installation

```bash
cd mcp-server
npm install
npm run build
```

### Environment Variables

```bash
export HOODI_RPC_URL="https://ethereum-hoodi-rpc.publicnode.com"
export MAINNET_RPC_URL="https://ethereum-rpc.publicnode.com"
export TREASURY_ADDRESS="0x..." # Deployed YieldTreasury contract address
export PRIVATE_KEY="0x..."      # Required for non-dry-run write tools
export EARN_API_BASE_URL="https://api.mellow.finance"
export EARN_CHAIN_ID="1"
export EARN_ETH_CORE_VAULT_ID="..." # Required for EarnETH monitor + get_vault_health
export EARN_USD_CORE_VAULT_ID="..." # Required for EarnUSD monitor + get_vault_health
```

### Running the Server

```bash
# Development
npm run dev

# Production
npm run build
npm start
```

### Verify Non-Dry-Run Execution Path

```bash
npm run test:execution
```

This test calls write tools with `dry_run=false` and verifies they take execution paths (success or on-chain failure), not instruction-only dry-run output.

### Vault Position Monitor + Alert Agent

One-shot run:

```bash
npm run monitor:once
```

Hourly watch mode:

```bash
npm run monitor:watch
```

Optional Telegram alert env vars:

```bash
export TELEGRAM_BOT_TOKEN="..."
export TELEGRAM_CHAT_ID="..."
export MIN_YIELD_ALERT_STETH="0.001"
export MIN_RUNWAY_DAYS_ALERT="7"
export AGENT_DAILY_BURN_STETH="0.01"
export MONITOR_INTERVAL_MINUTES="60"
export ALLOCATION_SHIFT_ALERT_PCT="5"
export EARN_ETH_YIELD_FLOOR_PCT="0"
export EARN_USD_YIELD_FLOOR_PCT="0"
```

Without Telegram credentials, the monitor still runs and prints plain-English reports + alert decisions locally.

## MCP Integration

This server implements the Model Context Protocol and can be used with:

1. **Claude Desktop** - Configure in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "yield-treasury": {
      "command": "node",
      "args": ["/path/to/mcp-server/dist/index.js"],
      "env": {
        "TREASURY_ADDRESS": "0x...",
        "HOODI_RPC_URL": "https://ethereum-hoodi-rpc.publicnode.com"
      }
    }
  }
}
```

2. **Custom MCP Clients** - Call via stdio transport

## Tool Specifications

The server exposes 13 tools total.

### getTreasuryStatus

Returns key metrics: principal locked, yield available, total value, USD estimates, and yield percentage.

```
No parameters required
```

### depositPrincipal

Get instructions for depositing ETH to the treasury.

```
Parameters:
  - ethAmount (string): Amount of ETH to deposit, e.g., "0.1"
```

### harvestYield

Get instructions for spending yield to a recipient.

```
Parameters:
  - recipient (string): Target wallet address (0x...)
  - amountStETH (string): Amount of stETH to send, e.g., "0.05"
```

Note: this tool currently returns a command string for treasury operations, while universal Lido write tools execute directly when `dry_run=false`.

### getLidoAPY

Fetch Lido staking APY and yield information.

```
No parameters required
```

### explainPosition

Generate a detailed narrative of the treasury position.

```
No parameters required
```

### stake

Stake ETH on Lido mainnet.

```
Parameters:
  - amount_eth (string): ETH amount, e.g., "0.1"
  - dry_run (boolean, optional): default true
```

### unstake

Request stETH withdrawal via queue (unstETH NFT flow).

```
Parameters:
  - amount_steth (string): stETH amount, e.g., "0.1"
  - dry_run (boolean, optional): default true
```

### wrap

Wrap stETH into wstETH.

```
Parameters:
  - amount_steth (string): stETH amount
  - dry_run (boolean, optional): default true
```

### unwrap

Unwrap wstETH into stETH.

```
Parameters:
  - amount_wsteth (string): wstETH amount
  - dry_run (boolean, optional): default true
```

### get_balances

Read ETH/stETH/wstETH and withdrawal queue status.

```
Parameters:
  - address (string): target 0x address
```

### get_rewards

Read APR and estimate yields from current position.

```
Parameters:
  - address (string): target 0x address
```

### get_vault_health

Programmatic Lido Earn health query for agents.

```
Parameters:
  - vault ("earneth" | "earnusd", optional): defaults to "earneth"
  - core_vault_id (string, optional): overrides env-configured core vault id
```

Notes:
- Uses Mellow core-vault API for APY and allocation data.
- Compares APY to an external benchmark (`stETH APR` for EarnETH, `Aave USDC APY` for EarnUSD when available).

### governance_vote

Vote in Lido DAO Aragon governance.

```
Parameters:
  - vote_id (number): Aragon vote id
  - support (boolean): true = for, false = against
  - dry_run (boolean, optional): default true
```

## Contract Integration

The server connects to:

- **YieldTreasury**: Core contract on Hoodi
- **stETH**: Lido staking token (0x3508A952176b3c15387C97BE809eaffB1982176a)
- **wstETH**: Wrapped stETH, auto-compounding (0x7E99eE3C66636DE415D2d7C880938F2f40f94De4)
- **Mainnet stETH/Lido**: 0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84
- **Mainnet wstETH**: 0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0
- **Mainnet WithdrawalQueueERC721**: 0x889edC2eDab5f40e902b864aD4d7AdE8E412F9B1
- **Mainnet Aragon Voting**: 0x2e59A20f205bB85a89C53f1936454680651E618e

## Architecture

```
┌─────────────────────────────────────────────────────┐
│           MCP Client (Claude, etc.)                 │
└──────────────────┬──────────────────────────────────┘
                   │ (MCP Protocol - stdio)
┌──────────────────▼──────────────────────────────────┐
│          YieldTreasury MCP Server                   │
│  - getTreasuryStatus                                │
│  - depositPrincipal                                 │
│  - harvestYield                                     │
│  - getLidoAPY                                       │
│  - explainPosition                                  │
│  - stake / unstake / wrap / unwrap                  │
│  - get_balances / get_rewards / governance_vote     │
└──────────────────┬──────────────────────────────────┘
                   │ (JSON-RPC: Hoodi + Ethereum Mainnet)
┌──────────────────▼──────────────────────────────────┐
│  Hoodi Public RPC (ethereum-hoodi-rpc.publicnode)  │
└──────────────────┬──────────────────────────────────┘
                   │
┌──────────────────▼──────────────────────────────────┐
│         YieldTreasury Contract (Hoodi)              │
│  + stETH / wstETH Integration                       │
└─────────────────────────────────────────────────────┘
```

## Development Roadmap

- [ ] Add direct execution mode for `depositPrincipal` and `harvestYield`
- [ ] Improve APR fallback handling when Lido API is unavailable
- [ ] Implement analytics export (CSV, JSON)
- [ ] Add simulation tools for "what-if" scenarios

## License

MIT
