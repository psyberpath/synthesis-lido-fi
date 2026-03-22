import { Client } from "../node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";
import {
  ListToolsResultSchema,
  CallToolResultSchema,
} from "../node_modules/@modelcontextprotocol/sdk/dist/esm/types.js";

const REQUIRED_TOOLS = [
  "getTreasuryStatus",
  "depositPrincipal",
  "harvestYield",
  "getLidoAPY",
  "explainPosition",
  "stake",
  "unstake",
  "wrap",
  "unwrap",
  "get_balances",
  "get_rewards",
  "get_vault_health",
  "governance_vote",
];

function pass(msg) {
  console.log(`[PASS] ${msg}`);
}

function fail(msg) {
  console.error(`[FAIL] ${msg}`);
}

function extractText(result) {
  if (!result?.content || !Array.isArray(result.content)) return "";
  const textPart = result.content.find((c) => c.type === "text");
  return textPart && "text" in textPart ? textPart.text : "";
}

async function callTool(client, name, args) {
  return client.request(
    { method: "tools/call", params: { name, arguments: args } },
    CallToolResultSchema,
  );
}

async function main() {
  let failures = 0;

  const env = {
    ...process.env,
    TREASURY_ADDRESS: process.env.TREASURY_ADDRESS || "",
    HOODI_RPC_URL:
      process.env.HOODI_RPC_URL || "https://ethereum-hoodi-rpc.publicnode.com",
    MAINNET_RPC_URL:
      process.env.MAINNET_RPC_URL || "https://ethereum-rpc.publicnode.com",
  };

  if (!env.TREASURY_ADDRESS) {
    fail("TREASURY_ADDRESS missing in environment");
    process.exit(1);
  }

  const client = new Client(
    { name: "mcp-automated-test", version: "1.0.0" },
    { capabilities: {} },
  );

  const transport = new StdioClientTransport({
    command: "node",
    args: ["dist/index.js"],
    cwd: process.cwd(),
    env,
    stderr: "pipe",
  });

  if (transport.stderr) {
    transport.stderr.on("data", (chunk) => {
      process.stderr.write(`[server] ${chunk.toString()}`);
    });
  }

  try {
    await client.connect(transport);
    pass("Connected to MCP server over stdio");

    const list = await client.request(
      { method: "tools/list", params: {} },
      ListToolsResultSchema,
    );

    const names = list.tools.map((t) => t.name);
    for (const required of REQUIRED_TOOLS) {
      if (names.includes(required)) {
        pass(`Tool registered: ${required}`);
      } else {
        fail(`Tool missing: ${required}`);
        failures += 1;
      }
    }

    const status = await callTool(client, "getTreasuryStatus", {});
    const statusText = extractText(status);
    if (
      statusText.includes("Treasury Status") ||
      statusText.includes("Principal")
    ) {
      pass("getTreasuryStatus returned expected text payload");
    } else {
      fail(`getTreasuryStatus unexpected output: ${statusText}`);
      failures += 1;
    }

    const deposit = await callTool(client, "depositPrincipal", {
      ethAmount: "0.01",
    });
    const depositText = extractText(deposit);
    if (
      depositText.includes("cast send") &&
      depositText.includes("deposit()")
    ) {
      pass("depositPrincipal returned executable command");
    } else {
      fail(`depositPrincipal unexpected output: ${depositText}`);
      failures += 1;
    }

    const harvest = await callTool(client, "harvestYield", {
      recipient: "0x000000000000000000000000000000000000dEaD",
      amountStETH: "0.001",
    });
    const harvestText = extractText(harvest);
    if (
      harvestText.includes("cast send") &&
      harvestText.includes("spendYield")
    ) {
      pass("harvestYield returned executable command");
    } else {
      fail(`harvestYield unexpected output: ${harvestText}`);
      failures += 1;
    }

    const apy = await callTool(client, "getLidoAPY", {});
    const apyText = extractText(apy);
    if (apyText.toLowerCase().includes("apy") || apyText.includes("Lido")) {
      pass("getLidoAPY returned APY reference data");
    } else {
      fail(`getLidoAPY unexpected output: ${apyText}`);
      failures += 1;
    }

    const explain = await callTool(client, "explainPosition", {});
    const explainText = extractText(explain);
    if (explainText.includes("Principal") || explainText.includes("Yield")) {
      pass("explainPosition returned narrative output");
    } else {
      fail(`explainPosition unexpected output: ${explainText}`);
      failures += 1;
    }

    const stake = await callTool(client, "stake", {
      amount_eth: "0.01",
      dry_run: true,
    });
    const stakeText = extractText(stake);
    if (
      stakeText.includes("DRY RUN") &&
      stakeText.includes("submit(address)")
    ) {
      pass("stake returned dry-run staking command");
    } else {
      fail(`stake unexpected output: ${stakeText}`);
      failures += 1;
    }

    const unstake = await callTool(client, "unstake", {
      amount_steth: "0.01",
      dry_run: true,
    });
    const unstakeText = extractText(unstake);
    if (
      unstakeText.includes("DRY RUN") &&
      unstakeText.includes("requestWithdrawals")
    ) {
      pass("unstake returned dry-run queue instructions");
    } else {
      fail(`unstake unexpected output: ${unstakeText}`);
      failures += 1;
    }

    const wrap = await callTool(client, "wrap", {
      amount_steth: "0.01",
      dry_run: true,
    });
    const wrapText = extractText(wrap);
    if (wrapText.includes("DRY RUN") && wrapText.includes("wrap(uint256)")) {
      pass("wrap returned dry-run wrapping instructions");
    } else {
      fail(`wrap unexpected output: ${wrapText}`);
      failures += 1;
    }

    const unwrap = await callTool(client, "unwrap", {
      amount_wsteth: "0.01",
      dry_run: true,
    });
    const unwrapText = extractText(unwrap);
    if (
      unwrapText.includes("DRY RUN") &&
      unwrapText.includes("unwrap(uint256)")
    ) {
      pass("unwrap returned dry-run unwrapping instructions");
    } else {
      fail(`unwrap unexpected output: ${unwrapText}`);
      failures += 1;
    }

    const balances = await callTool(client, "get_balances", {
      address: "0x000000000000000000000000000000000000dEaD",
    });
    const balancesText = extractText(balances);
    if (balancesText.includes("balances") || balancesText.includes("address")) {
      pass("get_balances returned balance payload");
    } else {
      fail(`get_balances unexpected output: ${balancesText}`);
      failures += 1;
    }

    const rewards = await callTool(client, "get_rewards", {
      address: "0x000000000000000000000000000000000000dEaD",
    });
    const rewardsText = extractText(rewards);
    if (
      rewardsText.includes("Lido Rewards Estimate") ||
      rewardsText.toLowerCase().includes("apr")
    ) {
      pass("get_rewards returned APR and yield estimates");
    } else {
      fail(`get_rewards unexpected output: ${rewardsText}`);
      failures += 1;
    }

    const vote = await callTool(client, "governance_vote", {
      vote_id: 1,
      support: true,
      dry_run: true,
    });
    const voteText = extractText(vote);
    if (
      voteText.includes("DRY RUN") &&
      voteText.includes("vote(uint256,bool,bool)")
    ) {
      pass("governance_vote returned dry-run governance command");
    } else {
      fail(`governance_vote unexpected output: ${voteText}`);
      failures += 1;
    }
  } catch (error) {
    fail(
      `MCP test execution failed: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    failures += 1;
  } finally {
    await transport.close().catch(() => {});
  }

  if (failures > 0) {
    console.error(`\nMCP automated test finished with ${failures} failure(s).`);
    process.exit(1);
  }

  console.log("\nMCP automated test finished successfully with 0 failures.");
}

main().catch((error) => {
  console.error("Fatal automated test error:", error);
  process.exit(1);
});
