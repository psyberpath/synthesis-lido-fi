import { Client } from "../node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";
import {
  CallToolResultSchema,
  ListToolsResultSchema,
} from "../node_modules/@modelcontextprotocol/sdk/dist/esm/types.js";

function extractText(result) {
  if (!result?.content || !Array.isArray(result.content)) return "";
  const textPart = result.content.find((c) => c.type === "text");
  return textPart && "text" in textPart ? textPart.text : "";
}

function pass(msg) {
  console.log(`[PASS] ${msg}`);
}

function fail(msg) {
  console.error(`[FAIL] ${msg}`);
}

async function callTool(client, name, args) {
  return client.request(
    { method: "tools/call", params: { name, arguments: args } },
    CallToolResultSchema,
  );
}

async function main() {
  const env = {
    ...process.env,
    TREASURY_ADDRESS: process.env.TREASURY_ADDRESS || "",
    HOODI_RPC_URL:
      process.env.HOODI_RPC_URL || "https://ethereum-hoodi-rpc.publicnode.com",
    MAINNET_RPC_URL:
      process.env.MAINNET_RPC_URL || "https://ethereum-rpc.publicnode.com",
  };

  if (!env.TREASURY_ADDRESS) {
    throw new Error("TREASURY_ADDRESS missing in environment");
  }

  const client = new Client(
    { name: "mcp-execution-smoke", version: "1.0.0" },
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

  let failures = 0;

  try {
    await client.connect(transport);

    const list = await client.request(
      { method: "tools/list", params: {} },
      ListToolsResultSchema,
    );

    const names = new Set(list.tools.map((t) => t.name));
    ["stake", "wrap", "governance_vote"].forEach((name) => {
      if (names.has(name)) pass(`${name} registered`);
      else {
        fail(`${name} missing`);
        failures += 1;
      }
    });

    const checks = [
      {
        name: "stake",
        args: { amount_eth: "0.000001", dry_run: false },
      },
      {
        name: "wrap",
        args: { amount_steth: "0.000001", dry_run: false },
      },
      {
        name: "governance_vote",
        args: { vote_id: 1, support: true, dry_run: false },
      },
    ];

    for (const check of checks) {
      const result = await callTool(client, check.name, check.args);
      const text = extractText(result);

      if (text.includes("DRY RUN")) {
        fail(`${check.name} unexpectedly returned dry-run output`);
        failures += 1;
        continue;
      }

      const executedPath =
        text.includes("executed") ||
        text.includes("submitted") ||
        text.includes("failed:");

      if (executedPath) {
        pass(`${check.name} hit execution path (no manual command output mode)`);
      } else {
        fail(`${check.name} output did not look like execution path: ${text}`);
        failures += 1;
      }
    }
  } finally {
    await transport.close().catch(() => {});
  }

  if (failures > 0) {
    console.error(`\nExecution smoke test failed with ${failures} issue(s).`);
    process.exit(1);
  }

  console.log("\nExecution smoke test passed.");
}

main().catch((err) => {
  console.error("Fatal execution smoke error:", err);
  process.exit(1);
});
