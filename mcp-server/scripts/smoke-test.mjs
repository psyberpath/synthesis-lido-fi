import { Client } from "../node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";
import {
  ListToolsResultSchema,
  CallToolResultSchema,
} from "../node_modules/@modelcontextprotocol/sdk/dist/esm/types.js";

async function main() {
  const client = new Client(
    { name: "mcp-smoke-test", version: "1.0.0" },
    { capabilities: {} },
  );

  const transport = new StdioClientTransport({
    command: "node",
    args: ["dist/index.js"],
    cwd: process.cwd(),
    env: {
      ...process.env,
      TREASURY_ADDRESS: process.env.TREASURY_ADDRESS || "",
      HOODI_RPC_URL:
        process.env.HOODI_RPC_URL ||
        "https://ethereum-hoodi-rpc.publicnode.com",
    },
    stderr: "pipe",
  });

  if (transport.stderr) {
    transport.stderr.on("data", (chunk) => {
      process.stderr.write(`[server] ${chunk.toString()}`);
    });
  }

  await client.connect(transport);

  const tools = await client.request(
    { method: "tools/list", params: {} },
    ListToolsResultSchema,
  );

  console.log("TOOLS:", tools.tools.map((t) => t.name).join(", "));

  const status = await client.request(
    {
      method: "tools/call",
      params: { name: "getTreasuryStatus", arguments: {} },
    },
    CallToolResultSchema,
  );

  const text = status.content?.find((c) => c.type === "text");
  console.log(
    "STATUS:\n" + (text && "text" in text ? text.text : JSON.stringify(status)),
  );

  await transport.close();
}

main().catch((err) => {
  console.error("Smoke test failed:", err);
  process.exit(1);
});
