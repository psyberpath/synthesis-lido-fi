import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  formatUnits,
  http,
  isAddress,
  parseAbi,
  parseEther,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";
import { z } from "zod";

const HOODI_RPC_URL =
  process.env.HOODI_RPC_URL || "https://ethereum-hoodi-rpc.publicnode.com";
const MAINNET_RPC_URL =
  process.env.MAINNET_RPC_URL || "https://ethereum-rpc.publicnode.com";
const EARN_ETH_VAULT_URL =
  process.env.EARN_ETH_VAULT_URL ||
  "https://api.mellow.finance/v1/chain/1/vaults/0x7a4EffD87C2f3C55CA251080b1343b605f327E3a";
const EARN_USD_VAULT_URL =
  process.env.EARN_USD_VAULT_URL ||
  "https://api.mellow.finance/v1/chain/1/vaults/0x1a2333eB5BD4D16E3F49f05e27E5E6CF5e6a3571";
const EARN_VAULTS_LIST_URL =
  process.env.EARN_VAULTS_LIST_URL || "https://api.mellow.finance/v1/chain/1/vaults";
const TREASURY_ADDRESS = (process.env.TREASURY_ADDRESS ||
  "0x0000000000000000000000000000000000000000") as `0x${string}`;
const PRIVATE_KEY = process.env.PRIVATE_KEY as `0x${string}` | undefined;

const MAINNET_STETH =
  "0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84" as `0x${string}`;
const MAINNET_WSTETH =
  "0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0" as `0x${string}`;
const MAINNET_WITHDRAWAL_QUEUE =
  "0x889edC2eDab5f40e902b864aD4d7AdE8E412F9B1" as `0x${string}`;
const MAINNET_ARAGON_VOTING =
  "0x2e59A20f205bB85a89C53f1936454680651E618e" as `0x${string}`;
const ZERO_ADDRESS =
  "0x0000000000000000000000000000000000000000" as `0x${string}`;

const TREASURY_ABI = parseAbi([
  "function getAvailableYieldInStETH() external view returns (uint256)",
  "function getAvailableYieldInWstETH() external view returns (uint256)",
  "function totalPrincipalStETH() external view returns (uint256)",
]);

const STETH_ABI = parseAbi([
  "function submit(address _referral) external payable returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
]);

const WSTETH_ABI = parseAbi([
  "function wrap(uint256 _stETHAmount) external returns (uint256)",
  "function unwrap(uint256 _wstETHAmount) external returns (uint256)",
  "function getStETHByWstETH(uint256 _wstETHAmount) external view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
]);

const WITHDRAWAL_QUEUE_ABI = parseAbi([
  "function requestWithdrawals(uint256[] _amounts, address _owner) external returns (uint256[])",
  "function getWithdrawalRequests(address _owner) external view returns (uint256[])",
  "function getWithdrawalStatus(uint256[] _requestIds) external view returns ((uint256 amountOfStETH,uint256 amountOfShares,address owner,uint256 timestamp,bool isFinalized,bool isClaimed)[])",
]);

const VOTING_ABI = parseAbi([
  "function vote(uint256 _voteId, bool _supports, bool _executesIfDecided) external",
]);

const hoodiPublicClient = createPublicClient({
  transport: http(HOODI_RPC_URL),
});

const mainnetPublicClient = createPublicClient({
  chain: mainnet,
  transport: http(MAINNET_RPC_URL),
});

const account = PRIVATE_KEY ? privateKeyToAccount(PRIVATE_KEY) : undefined;
const mainnetWalletClient = account
  ? createWalletClient({
      account,
      chain: mainnet,
      transport: http(MAINNET_RPC_URL),
    })
  : undefined;

function asText(text: string, isError = false) {
  return {
    content: [{ type: "text" as const, text }],
    isError,
  };
}

async function readTreasury() {
  const [yieldStETH, yieldWstETH, principalStETH] = await Promise.all([
    hoodiPublicClient.readContract({
      address: TREASURY_ADDRESS,
      abi: TREASURY_ABI,
      functionName: "getAvailableYieldInStETH",
    }),
    hoodiPublicClient.readContract({
      address: TREASURY_ADDRESS,
      abi: TREASURY_ABI,
      functionName: "getAvailableYieldInWstETH",
    }),
    hoodiPublicClient.readContract({
      address: TREASURY_ADDRESS,
      abi: TREASURY_ABI,
      functionName: "totalPrincipalStETH",
    }),
  ]);

  return { yieldStETH, yieldWstETH, principalStETH };
}

function requireMainnetWallet() {
  if (!mainnetWalletClient || !account) {
    return {
      ok: false as const,
      message:
        "PRIVATE_KEY is not set. Write operations require PRIVATE_KEY for tx signing. Use dry_run=true for simulation-only output.",
    };
  }
  return { ok: true as const };
}

function parseAmount(value: string, fieldName: string) {
  try {
    const parsed = parseEther(value);
    if (parsed <= 0n) {
      return { ok: false as const, message: `${fieldName} must be > 0` };
    }
    return { ok: true as const, amount: parsed };
  } catch {
    return {
      ok: false as const,
      message: `${fieldName} must be a valid decimal ETH amount string, e.g. \"0.1\"`,
    };
  }
}

function fmt6(value: bigint) {
  return Number(formatUnits(value, 18)).toFixed(6);
}

function extractAprPercent(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  const directCandidates = [
    obj.apr,
    obj.smaApr,
    obj.value,
    (obj.data as Record<string, unknown> | undefined)?.apr,
    (obj.data as Record<string, unknown> | undefined)?.smaApr,
  ];

  for (const candidate of directCandidates) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      if (candidate > 0 && candidate < 1) return candidate * 100;
      return candidate;
    }
  }

  return null;
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object") return null;
  return value as Record<string, unknown>;
}

function asNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  return (await response.json()) as unknown;
}

function extractVaultApyPercent(vaultRecord: unknown): number | null {
  const obj = asObject(vaultRecord);
  if (!obj) return null;

  const candidates = [
    obj.apy,
    obj.apr,
    obj.vault_apy,
    obj.vault_apr,
    (obj.data as Record<string, unknown> | undefined)?.apy,
    (obj.data as Record<string, unknown> | undefined)?.apr,
  ];

  for (const candidate of candidates) {
    const parsed = asNumber(candidate);
    if (parsed === null) continue;
    if (parsed > 0 && parsed < 1) return parsed * 100;
    return parsed;
  }

  return null;
}

function extractFirstVaultRecord(payload: unknown): Record<string, unknown> | null {
  if (Array.isArray(payload)) {
    if (payload.length === 0) return null;
    const first = asObject(payload[0]);
    return first;
  }
  return asObject(payload);
}

async function fetchVaultRecordByUrl(url: string): Promise<Record<string, unknown> | null> {
  const payload = await fetchJson(url);
  return extractFirstVaultRecord(payload);
}

function extractVaultName(item: Record<string, unknown>): string {
  const candidates = [item.name, item.vault_name, item.title, item.symbol];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return "";
}

function extractVaultAddress(item: Record<string, unknown>): string | null {
  const candidates = [item.vault_address, item.address];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && isAddress(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function resolveVaultUrlByName(nameQuery: string): Promise<string | null> {
  const payload = await fetchJson(EARN_VAULTS_LIST_URL);
  if (!Array.isArray(payload)) return null;

  const needle = nameQuery.toLowerCase();
  for (const raw of payload) {
    const item = asObject(raw);
    if (!item) continue;
    const name = extractVaultName(item).toLowerCase();
    if (!name || !name.includes(needle)) continue;
    const address = extractVaultAddress(item);
    if (!address) continue;
    return `${EARN_VAULTS_LIST_URL}/${address}`;
  }

  return null;
}

const server = new McpServer(
  { name: "yield-treasury-mcp", version: "1.0.0" },
  { capabilities: { logging: {} } },
);

server.registerTool(
  "getTreasuryStatus",
  { description: "Get principal and yield status from treasury" },
  async () => {
    try {
      if (TREASURY_ADDRESS === "0x0000000000000000000000000000000000000000") {
        return asText(
          "TREASURY_ADDRESS is not set. Export it before running the server.",
          true,
        );
      }

      const { principalStETH, yieldStETH, yieldWstETH } = await readTreasury();
      const principal = Number(principalStETH) / 1e18;
      const yieldSt = Number(yieldStETH) / 1e18;
      const yieldWst = Number(yieldWstETH) / 1e18;
      const total = principal + yieldSt;
      const yieldPct =
        principal > 0 ? ((yieldSt / principal) * 100).toFixed(2) : "0.00";

      return asText(
        [
          "Treasury Status",
          `- Principal Locked: ${principal.toFixed(6)} stETH`,
          `- Yield Available: ${yieldSt.toFixed(6)} stETH`,
          `- Yield Available: ${yieldWst.toFixed(6)} wstETH`,
          `- Total Value: ${total.toFixed(6)} stETH`,
          `- Yield %: ${yieldPct}%`,
        ].join("\n"),
      );
    } catch (error) {
      return asText(
        `Failed to read treasury: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  },
);

server.registerTool(
  "depositPrincipal",
  {
    description: "Return command to deposit ETH into treasury",
    inputSchema: { ethAmount: z.string() },
  },
  async ({ ethAmount }) => {
    const value = Number(ethAmount);
    if (!Number.isFinite(value) || value <= 0) {
      return asText(
        "ethAmount must be a positive number string, e.g. '0.1'",
        true,
      );
    }
    const weiAmount = BigInt(Math.floor(value * 1e18));
    return asText(
      [
        `Deposit ${ethAmount} ETH with:`,
        `cast send ${TREASURY_ADDRESS} \"deposit()\" --value ${weiAmount} --rpc-url ${HOODI_RPC_URL}`,
      ].join("\n"),
    );
  },
);

server.registerTool(
  "harvestYield",
  {
    description: "Return command to spend yield to recipient",
    inputSchema: { recipient: z.string(), amountStETH: z.string() },
  },
  async ({ recipient, amountStETH }) => {
    const value = Number(amountStETH);
    if (!Number.isFinite(value) || value <= 0) {
      return asText(
        "amountStETH must be a positive number string, e.g. '0.01'",
        true,
      );
    }
    const weiAmount = BigInt(Math.floor(value * 1e18));
    return asText(
      [
        `Harvest ${amountStETH} stETH yield with:`,
        `cast send ${TREASURY_ADDRESS} \"spendYield(address,uint256)\" ${recipient} ${weiAmount} --rpc-url ${HOODI_RPC_URL}`,
      ].join("\n"),
    );
  },
);

server.registerTool(
  "getLidoAPY",
  { description: "Return links for live Lido APY references" },
  async () => {
    return asText(
      [
        "Lido APY References",
        "- API: https://lido.fi/api",
        "- Dashboard: https://dune.com/queries/3040849",
        "- Typical range: ~3-4% APR (variable)",
      ].join("\n"),
    );
  },
);

server.registerTool(
  "explainPosition",
  { description: "Generate CFO-style narrative from current treasury state" },
  async () => {
    try {
      if (TREASURY_ADDRESS === "0x0000000000000000000000000000000000000000") {
        return asText(
          "TREASURY_ADDRESS is not set. Export it before running the server.",
          true,
        );
      }

      const { principalStETH, yieldStETH } = await readTreasury();
      const principal = Number(principalStETH) / 1e18;
      const yieldSt = Number(yieldStETH) / 1e18;
      const total = principal + yieldSt;
      const yieldPct =
        principal > 0 ? ((yieldSt / principal) * 100).toFixed(2) : "0.00";

      return asText(
        [
          "Yield Treasury Position Report",
          `Principal Locked: ${principal.toFixed(6)} stETH`,
          `Yield Available: ${yieldSt.toFixed(6)} stETH (${yieldPct}%)`,
          `Total Value: ${total.toFixed(6)} stETH`,
          "Principal is structurally untouchable by the agent.",
          "Agent can only spend yield via spendYield under whitelist/cap controls.",
        ].join("\n"),
      );
    } catch (error) {
      return asText(
        `Failed to explain position: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  },
);

server.registerTool(
  "stake",
  {
    description: "Stake ETH into Lido stETH on Ethereum mainnet",
    inputSchema: {
      amount_eth: z.string(),
      dry_run: z.boolean().optional(),
    },
  },
  async ({ amount_eth, dry_run }) => {
    const parsed = parseAmount(amount_eth, "amount_eth");
    if (!parsed.ok) return asText(parsed.message, true);

    const simulateOnly = dry_run ?? true;
    const value = parsed.amount;
    const castCommand = `cast send ${MAINNET_STETH} \"submit(address)\" ${ZERO_ADDRESS} --value ${value} --rpc-url ${MAINNET_RPC_URL}`;

    if (simulateOnly) {
      return asText(
        [
          "DRY RUN: stake",
          `- Input: ${amount_eth} ETH`,
          `- Estimated stETH received: ~${amount_eth} stETH (subject to on-chain rate)`,
          `- Command: ${castCommand}`,
        ].join("\n"),
      );
    }

    const walletCheck = requireMainnetWallet();
    if (!walletCheck.ok) return asText(walletCheck.message, true);

    try {
      const txHash = await mainnetWalletClient!.writeContract({
        address: MAINNET_STETH,
        abi: STETH_ABI,
        functionName: "submit",
        args: [ZERO_ADDRESS],
        value,
      });
      await mainnetPublicClient.waitForTransactionReceipt({ hash: txHash });

      return asText(
        [
          "Stake executed on Ethereum mainnet.",
          `- tx_hash: ${txHash}`,
          `- value: ${amount_eth} ETH`,
          "- stETH is a rebasing token; resulting balance updates over time as rewards are distributed.",
        ].join("\n"),
      );
    } catch (error) {
      return asText(
        `stake failed: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  },
);

server.registerTool(
  "unstake",
  {
    description:
      "Request stETH unstake via WithdrawalQueue (approve + requestWithdrawals)",
    inputSchema: {
      amount_steth: z.string(),
      dry_run: z.boolean().optional(),
    },
  },
  async ({ amount_steth, dry_run }) => {
    const parsed = parseAmount(amount_steth, "amount_steth");
    if (!parsed.ok) return asText(parsed.message, true);

    const simulateOnly = dry_run ?? true;
    const amount = parsed.amount;
    const approveCmd = `cast send ${MAINNET_STETH} \"approve(address,uint256)\" ${MAINNET_WITHDRAWAL_QUEUE} ${amount} --rpc-url ${MAINNET_RPC_URL}`;
    const requestCmd = `cast send ${MAINNET_WITHDRAWAL_QUEUE} \"requestWithdrawals(uint256[],address)\" \"[${amount}]\" ${account?.address ?? "<owner_address>"} --rpc-url ${MAINNET_RPC_URL}`;

    if (simulateOnly) {
      return asText(
        [
          "DRY RUN: unstake",
          `- Input: ${amount_steth} stETH`,
          `- Step 1 approve: ${approveCmd}`,
          `- Step 2 request: ${requestCmd}`,
          "- Mainnet withdrawals finalize via queue and usually take days (depends on protocol liquidity and oracle finalization).",
        ].join("\n"),
      );
    }

    const walletCheck = requireMainnetWallet();
    if (!walletCheck.ok) return asText(walletCheck.message, true);

    try {
      const approveTx = await mainnetWalletClient!.writeContract({
        address: MAINNET_STETH,
        abi: STETH_ABI,
        functionName: "approve",
        args: [MAINNET_WITHDRAWAL_QUEUE, amount],
      });
      await mainnetPublicClient.waitForTransactionReceipt({ hash: approveTx });

      const simulation = await mainnetPublicClient.simulateContract({
        address: MAINNET_WITHDRAWAL_QUEUE,
        abi: WITHDRAWAL_QUEUE_ABI,
        functionName: "requestWithdrawals",
        args: [[amount], account!.address],
        account: account!.address,
      });

      const requestTx = await mainnetWalletClient!.writeContract(
        simulation.request,
      );
      await mainnetPublicClient.waitForTransactionReceipt({ hash: requestTx });

      return asText(
        [
          "Unstake request submitted.",
          `- approve_tx: ${approveTx}`,
          `- request_tx: ${requestTx}`,
          `- request_ids: ${JSON.stringify(simulation.result.map((x) => x.toString()))}`,
          "- unstETH NFTs are minted per request id; claims are available only after queue finalization.",
        ].join("\n"),
      );
    } catch (error) {
      return asText(
        `unstake failed: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  },
);

server.registerTool(
  "wrap",
  {
    description: "Wrap stETH into wstETH (approve + wrap)",
    inputSchema: {
      amount_steth: z.string(),
      dry_run: z.boolean().optional(),
    },
  },
  async ({ amount_steth, dry_run }) => {
    const parsed = parseAmount(amount_steth, "amount_steth");
    if (!parsed.ok) return asText(parsed.message, true);

    const simulateOnly = dry_run ?? true;
    const amount = parsed.amount;
    const approveCmd = `cast send ${MAINNET_STETH} \"approve(address,uint256)\" ${MAINNET_WSTETH} ${amount} --rpc-url ${MAINNET_RPC_URL}`;
    const wrapCmd = `cast send ${MAINNET_WSTETH} \"wrap(uint256)\" ${amount} --rpc-url ${MAINNET_RPC_URL}`;

    if (simulateOnly) {
      return asText(
        [
          "DRY RUN: wrap",
          `- Input: ${amount_steth} stETH`,
          `- Step 1 approve: ${approveCmd}`,
          `- Step 2 wrap: ${wrapCmd}`,
        ].join("\n"),
      );
    }

    const walletCheck = requireMainnetWallet();
    if (!walletCheck.ok) return asText(walletCheck.message, true);

    try {
      const approveTx = await mainnetWalletClient!.writeContract({
        address: MAINNET_STETH,
        abi: STETH_ABI,
        functionName: "approve",
        args: [MAINNET_WSTETH, amount],
      });
      await mainnetPublicClient.waitForTransactionReceipt({ hash: approveTx });

      const simulation = await mainnetPublicClient.simulateContract({
        address: MAINNET_WSTETH,
        abi: WSTETH_ABI,
        functionName: "wrap",
        args: [amount],
        account: account!.address,
      });

      const wrapTx = await mainnetWalletClient!.writeContract(
        simulation.request,
      );
      await mainnetPublicClient.waitForTransactionReceipt({ hash: wrapTx });

      return asText(
        [
          "Wrap executed.",
          `- approve_tx: ${approveTx}`,
          `- wrap_tx: ${wrapTx}`,
          `- estimated_wstETH_received: ${fmt6(simulation.result)} wstETH`,
        ].join("\n"),
      );
    } catch (error) {
      return asText(
        `wrap failed: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  },
);

server.registerTool(
  "unwrap",
  {
    description: "Unwrap wstETH into stETH",
    inputSchema: {
      amount_wsteth: z.string(),
      dry_run: z.boolean().optional(),
    },
  },
  async ({ amount_wsteth, dry_run }) => {
    const parsed = parseAmount(amount_wsteth, "amount_wsteth");
    if (!parsed.ok) return asText(parsed.message, true);

    const simulateOnly = dry_run ?? true;
    const amount = parsed.amount;
    const unwrapCmd = `cast send ${MAINNET_WSTETH} \"unwrap(uint256)\" ${amount} --rpc-url ${MAINNET_RPC_URL}`;

    if (simulateOnly) {
      return asText(
        [
          "DRY RUN: unwrap",
          `- Input: ${amount_wsteth} wstETH`,
          `- Command: ${unwrapCmd}`,
        ].join("\n"),
      );
    }

    const walletCheck = requireMainnetWallet();
    if (!walletCheck.ok) return asText(walletCheck.message, true);

    try {
      const simulation = await mainnetPublicClient.simulateContract({
        address: MAINNET_WSTETH,
        abi: WSTETH_ABI,
        functionName: "unwrap",
        args: [amount],
        account: account!.address,
      });

      const txHash = await mainnetWalletClient!.writeContract(
        simulation.request,
      );
      await mainnetPublicClient.waitForTransactionReceipt({ hash: txHash });

      return asText(
        [
          "Unwrap executed.",
          `- tx_hash: ${txHash}`,
          `- estimated_stETH_received: ${fmt6(simulation.result)} stETH`,
        ].join("\n"),
      );
    } catch (error) {
      return asText(
        `unwrap failed: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  },
);

server.registerTool(
  "get_balances",
  {
    description:
      "Get ETH, stETH, wstETH balances and pending withdrawal request statuses for an address",
    inputSchema: {
      address: z.string(),
    },
  },
  async ({ address }) => {
    if (!isAddress(address)) {
      return asText("address must be a valid 0x Ethereum address", true);
    }

    try {
      const user = address as `0x${string}`;
      const [ethBalance, stethBalance, wstethBalance, requestIds] =
        await Promise.all([
          mainnetPublicClient.getBalance({ address: user }),
          mainnetPublicClient.readContract({
            address: MAINNET_STETH,
            abi: STETH_ABI,
            functionName: "balanceOf",
            args: [user],
          }),
          mainnetPublicClient.readContract({
            address: MAINNET_WSTETH,
            abi: WSTETH_ABI,
            functionName: "balanceOf",
            args: [user],
          }),
          mainnetPublicClient.readContract({
            address: MAINNET_WITHDRAWAL_QUEUE,
            abi: WITHDRAWAL_QUEUE_ABI,
            functionName: "getWithdrawalRequests",
            args: [user],
          }),
        ]);

      const statuses =
        requestIds.length > 0
          ? await mainnetPublicClient.readContract({
              address: MAINNET_WITHDRAWAL_QUEUE,
              abi: WITHDRAWAL_QUEUE_ABI,
              functionName: "getWithdrawalStatus",
              args: [requestIds],
            })
          : [];

      const pending = statuses.filter(
        (s) => !s.isFinalized && !s.isClaimed,
      ).length;
      const finalizedUnclaimed = statuses.filter(
        (s) => s.isFinalized && !s.isClaimed,
      ).length;

      const payload = {
        address: user,
        balances: {
          eth: formatEther(ethBalance),
          steth: formatUnits(stethBalance, 18),
          wsteth: formatUnits(wstethBalance, 18),
        },
        withdrawals: {
          total_requests: requestIds.length,
          pending,
          finalized_unclaimed: finalizedUnclaimed,
          request_ids: requestIds.map((x) => x.toString()),
        },
      };

      return asText(JSON.stringify(payload, null, 2));
    } catch (error) {
      return asText(
        `get_balances failed: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  },
);

server.registerTool(
  "get_rewards",
  {
    description:
      "Get current Lido APR and estimate daily/monthly rewards from current stETH-equivalent balance",
    inputSchema: {
      address: z.string(),
    },
  },
  async ({ address }) => {
    if (!isAddress(address)) {
      return asText("address must be a valid 0x Ethereum address", true);
    }

    try {
      const user = address as `0x${string}`;
      const [stethBalance, wstethBalance] = await Promise.all([
        mainnetPublicClient.readContract({
          address: MAINNET_STETH,
          abi: STETH_ABI,
          functionName: "balanceOf",
          args: [user],
        }),
        mainnetPublicClient.readContract({
          address: MAINNET_WSTETH,
          abi: WSTETH_ABI,
          functionName: "balanceOf",
          args: [user],
        }),
      ]);

      const stethFromWsteth = await mainnetPublicClient.readContract({
        address: MAINNET_WSTETH,
        abi: WSTETH_ABI,
        functionName: "getStETHByWstETH",
        args: [wstethBalance],
      });

      const totalStethEquivalent = stethBalance + stethFromWsteth;

      const aprResponse = await fetch(
        "https://eth-api.lido.fi/v1/protocol/steth/apr/sma",
      );
      const aprJson = (await aprResponse.json()) as unknown;
      const aprPercent = extractAprPercent(aprJson);

      if (aprPercent === null || !Number.isFinite(aprPercent)) {
        return asText("Could not parse APR from Lido API response", true);
      }

      const principal = Number(formatUnits(totalStethEquivalent, 18));
      const daily = (principal * aprPercent) / 100 / 365;
      const monthly = (principal * aprPercent) / 100 / 12;

      return asText(
        [
          "Lido Rewards Estimate",
          `- Address: ${user}`,
          `- APR (SMA): ${aprPercent.toFixed(4)}%`,
          `- stETH balance: ${Number(formatUnits(stethBalance, 18)).toFixed(6)}`,
          `- wstETH balance: ${Number(formatUnits(wstethBalance, 18)).toFixed(6)}`,
          `- stETH equivalent total: ${principal.toFixed(6)}`,
          `- Estimated daily yield: ${daily.toFixed(8)} stETH/day`,
          `- Estimated monthly yield: ${monthly.toFixed(8)} stETH/month`,
        ].join("\n"),
      );
    } catch (error) {
      return asText(
        `get_rewards failed: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  },
);

server.registerTool(
  "get_vault_health",
  {
    description:
      "Get EarnETH/EarnUSD APY vs stETH benchmark with alert condition",
    inputSchema: {
      vault: z.enum(["earneth", "earnusd", "all"]).optional(),
    },
  },
  async ({ vault }) => {
    const selected = vault ?? "all";

    try {
      const lidoApr = await (async () => {
        const payload = await fetchJson(
          "https://eth-api.lido.fi/v1/protocol/steth/apr/sma",
        );
        return extractAprPercent(payload);
      })();

      let earnEthUrl = EARN_ETH_VAULT_URL;
      let earnUsdUrl = EARN_USD_VAULT_URL;

      let earnEthRecord = await fetchVaultRecordByUrl(earnEthUrl);
      let earnUsdRecord = await fetchVaultRecordByUrl(earnUsdUrl);

      if (!earnEthRecord) {
        const fallback = await resolveVaultUrlByName("EarnETH");
        if (fallback) {
          earnEthUrl = fallback;
          earnEthRecord = await fetchVaultRecordByUrl(earnEthUrl);
        }
      }

      if (!earnUsdRecord) {
        const fallback = await resolveVaultUrlByName("EarnUSD");
        if (fallback) {
          earnUsdUrl = fallback;
          earnUsdRecord = await fetchVaultRecordByUrl(earnUsdUrl);
        }
      }

      const earnEthApy = extractVaultApyPercent(earnEthRecord);
      const earnUsdApy = extractVaultApyPercent(earnUsdRecord);

      const earnEthDeltaVsSteth =
        earnEthApy !== null && lidoApr !== null
          ? Number((earnEthApy - lidoApr).toFixed(4))
          : null;

      const earnEthUnderperformAlert =
        earnEthDeltaVsSteth !== null && earnEthDeltaVsSteth < -0.5;

      const payload = {
        earneth: {
          endpoint: earnEthUrl,
          available: earnEthRecord !== null,
          apy_percent: earnEthApy,
        },
        earnusd: {
          endpoint: earnUsdUrl,
          available: earnUsdRecord !== null,
          apy_percent: earnUsdApy,
        },
        benchmark: {
          name: "stETH APR (SMA)",
          apy_percent: lidoApr,
        },
        comparison: {
          earneth_minus_steth_percent: earnEthDeltaVsSteth,
          alert_if_below_percent: -0.5,
          earneth_underperform_alert: earnEthUnderperformAlert,
        },
      };

      const lines = [
        `EarnETH APY: ${earnEthApy === null ? "unavailable" : `${earnEthApy.toFixed(4)}%`}`,
        `EarnUSD APY: ${earnUsdApy === null ? "unavailable" : `${earnUsdApy.toFixed(4)}%`}`,
        `stETH benchmark APY: ${lidoApr === null ? "unavailable" : `${lidoApr.toFixed(4)}%`}`,
        `EarnETH vs stETH: ${earnEthDeltaVsSteth === null ? "unavailable" : `${earnEthDeltaVsSteth.toFixed(4)}%`}`,
        `Alert condition (EarnETH < stETH - 0.5%): ${earnEthUnderperformAlert ? "TRIGGERED" : "not triggered"}`,
      ];

      if (selected === "earneth") {
        return asText(
          `${lines[0]}\n${lines[2]}\n${lines[3]}\n${lines[4]}\n\n${JSON.stringify(
            {
              earneth: payload.earneth,
              benchmark: payload.benchmark,
              comparison: payload.comparison,
            },
            null,
            2,
          )}`,
        );
      }

      if (selected === "earnusd") {
        return asText(
          `${lines[1]}\n${lines[2]}\n\n${JSON.stringify(
            {
              earnusd: payload.earnusd,
              benchmark: payload.benchmark,
            },
            null,
            2,
          )}`,
        );
      }

      return asText(`${lines.join("\n")}\n\n${JSON.stringify(payload, null, 2)}`);
    } catch (error) {
      return asText(
        `get_vault_health failed: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  },
);

server.registerTool(
  "governance_vote",
  {
    description: "Vote on a Lido DAO Aragon proposal",
    inputSchema: {
      vote_id: z.number().int().nonnegative(),
      support: z.boolean(),
      dry_run: z.boolean().optional(),
    },
  },
  async ({ vote_id, support, dry_run }) => {
    const simulateOnly = dry_run ?? true;
    const supportText = support ? "FOR" : "AGAINST";
    const voteCmd = `cast send ${MAINNET_ARAGON_VOTING} \"vote(uint256,bool,bool)\" ${vote_id} ${support} false --rpc-url ${MAINNET_RPC_URL}`;

    if (simulateOnly) {
      return asText(
        [
          "DRY RUN: governance_vote",
          `- Vote ID: ${vote_id}`,
          `- Direction: ${supportText}`,
          `- Command: ${voteCmd}`,
        ].join("\n"),
      );
    }

    const walletCheck = requireMainnetWallet();
    if (!walletCheck.ok) return asText(walletCheck.message, true);

    try {
      const txHash = await mainnetWalletClient!.writeContract({
        address: MAINNET_ARAGON_VOTING,
        abi: VOTING_ABI,
        functionName: "vote",
        args: [BigInt(vote_id), support, false],
      });
      await mainnetPublicClient.waitForTransactionReceipt({ hash: txHash });

      return asText(
        [
          "Governance vote submitted.",
          `- tx_hash: ${txHash}`,
          `- vote_id: ${vote_id}`,
          `- support: ${supportText}`,
        ].join("\n"),
      );
    } catch (error) {
      return asText(
        `governance_vote failed: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("YieldTreasury MCP Server running on stdio");
}

main().catch((error) => {
  console.error("MCP server startup failed:", error);
  process.exit(1);
});
