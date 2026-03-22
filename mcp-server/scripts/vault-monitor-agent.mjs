import fs from "node:fs";
import path from "node:path";
import { createPublicClient, formatUnits, http, parseAbi } from "viem";

const TREASURY_ADDRESS = process.env.TREASURY_ADDRESS;
const HOODI_RPC_URL =
  process.env.HOODI_RPC_URL || "https://ethereum-hoodi-rpc.publicnode.com";

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || "";
const EARN_ETH_VAULT_URL =
  process.env.EARN_ETH_VAULT_URL ||
  "https://api.mellow.finance/v1/chain/1/vaults/0x7a4EffD87C2f3C55CA251080b1343b605f327E3a";
const EARN_USD_VAULT_URL =
  process.env.EARN_USD_VAULT_URL ||
  "https://api.mellow.finance/v1/chain/1/vaults/0x1a2333eB5BD4D16E3F49f05e27E5E6CF5e6a3571";
const EARN_VAULTS_LIST_URL =
  process.env.EARN_VAULTS_LIST_URL || "https://api.mellow.finance/v1/chain/1/vaults";

const MIN_YIELD_ALERT_STETH = Number(
  process.env.MIN_YIELD_ALERT_STETH || "0.001",
);
const MIN_RUNWAY_DAYS_ALERT = Number(process.env.MIN_RUNWAY_DAYS_ALERT || "7");
const AGENT_DAILY_BURN_STETH = Number(process.env.AGENT_DAILY_BURN_STETH || "0.01");
const MONITOR_INTERVAL_MINUTES = Number(process.env.MONITOR_INTERVAL_MINUTES || "60");
const EARNETH_UNDERPERFORM_THRESHOLD_PCT = Number(
  process.env.EARNETH_UNDERPERFORM_THRESHOLD_PCT || "0.5",
);

const STATE_FILE = path.resolve(process.cwd(), ".vault-monitor-state.json");

const TREASURY_ABI = parseAbi([
  "function getAvailableYieldInStETH() external view returns (uint256)",
  "function totalPrincipalStETH() external view returns (uint256)",
]);

function fmt6(value) {
  return Number(value).toFixed(6);
}

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {
      lastYieldBucket: null,
      lastRunwayBucket: null,
      lastAlertTs: null,
    };
  }
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

async function fetchAprPercent() {
  try {
    const res = await fetch("https://eth-api.lido.fi/v1/protocol/steth/apr/sma");
    const json = await res.json();
    const maybe = json?.data?.apr ?? json?.apr ?? json?.smaApr ?? json?.value;

    if (typeof maybe !== "number" || !Number.isFinite(maybe)) return null;
    return maybe < 1 ? maybe * 100 : maybe;
  } catch {
    return null;
  }
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  return response.json();
}

function asNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asObject(value) {
  return value && typeof value === "object" ? value : null;
}

function extractFirstVaultRecord(payload) {
  if (Array.isArray(payload)) {
    if (payload.length === 0) return null;
    return asObject(payload[0]);
  }
  return asObject(payload);
}

function extractVaultName(item) {
  const candidates = [item?.name, item?.vault_name, item?.title, item?.symbol];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return "";
}

function extractVaultAddress(item) {
  const candidates = [item?.vault_address, item?.address];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.startsWith("0x")) {
      return candidate;
    }
  }
  return null;
}

function extractVaultApyPercent(vaultRecord) {
  const obj = asObject(vaultRecord);
  if (!obj) return null;

  const candidates = [
    obj.apy,
    obj.apr,
    obj.vault_apy,
    obj.vault_apr,
    obj?.data?.apy,
    obj?.data?.apr,
  ];

  for (const candidate of candidates) {
    const parsed = asNumber(candidate);
    if (parsed === null) continue;
    if (parsed > 0 && parsed < 1) return parsed * 100;
    return parsed;
  }

  return null;
}

async function fetchVaultRecordByUrl(url) {
  const payload = await fetchJson(url);
  return extractFirstVaultRecord(payload);
}

async function resolveVaultUrlByName(nameQuery) {
  const payload = await fetchJson(EARN_VAULTS_LIST_URL);
  if (!Array.isArray(payload)) return null;

  const needle = String(nameQuery).toLowerCase();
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

async function sendTelegram(message) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    return { sent: false, reason: "telegram credentials not configured" };
  }

  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: TELEGRAM_CHAT_ID,
      text: message,
      disable_web_page_preview: true,
    }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    return { sent: false, reason: `telegram error ${resp.status}: ${text}` };
  }

  return { sent: true };
}

function buildReport({ principal, yieldSteth, aprPercent, runwayDays }) {
  const aprText = aprPercent === null ? "APR unavailable" : `${aprPercent.toFixed(3)}%`;
  const dailyEst = aprPercent === null ? null : (principal * aprPercent) / 100 / 365;
  const monthlyEst = aprPercent === null ? null : (principal * aprPercent) / 100 / 12;

  const lines = [
    "Dead Man's Yield Monitor",
    `Principal locked: ${fmt6(principal)} stETH`,
    `Yield available: ${fmt6(yieldSteth)} stETH`,
    `Lido APR: ${aprText}`,
    `Runway at burn ${AGENT_DAILY_BURN_STETH} stETH/day: ${Number.isFinite(runwayDays) ? runwayDays.toFixed(2) : "infinite"} days`,
  ];

  if (dailyEst !== null && monthlyEst !== null) {
    lines.push(`Estimated daily yield: ${dailyEst.toFixed(8)} stETH/day`);
    lines.push(`Estimated monthly yield: ${monthlyEst.toFixed(8)} stETH/month`);
  }

  const alerts = [];
  if (yieldSteth >= MIN_YIELD_ALERT_STETH) {
    alerts.push(`Yield threshold reached (>= ${MIN_YIELD_ALERT_STETH} stETH)`);
  }
  if (runwayDays <= MIN_RUNWAY_DAYS_ALERT) {
    alerts.push(`Runway below threshold (<= ${MIN_RUNWAY_DAYS_ALERT} days)`);
  }

  if (alerts.length > 0) {
    lines.push("Alerts:");
    alerts.forEach((a) => lines.push(`- ${a}`));
  } else {
    lines.push("Alerts: none");
  }

  return { message: lines.join("\n"), alerts };
}

async function monitorOnce() {
  if (!TREASURY_ADDRESS) {
    throw new Error("TREASURY_ADDRESS is required");
  }

  const client = createPublicClient({
    transport: http(HOODI_RPC_URL),
  });

  const [principalRaw, yieldRaw, aprPercent] = await Promise.all([
    client.readContract({
      address: TREASURY_ADDRESS,
      abi: TREASURY_ABI,
      functionName: "totalPrincipalStETH",
    }),
    client.readContract({
      address: TREASURY_ADDRESS,
      abi: TREASURY_ABI,
      functionName: "getAvailableYieldInStETH",
    }),
    fetchAprPercent(),
  ]);

  const principal = Number(formatUnits(principalRaw, 18));
  const yieldSteth = Number(formatUnits(yieldRaw, 18));
  const runwayDays = AGENT_DAILY_BURN_STETH > 0 ? yieldSteth / AGENT_DAILY_BURN_STETH : Number.POSITIVE_INFINITY;

  const { message: treasuryMessage, alerts } = buildReport({ principal, yieldSteth, aprPercent, runwayDays });

  const state = loadState();
  const currentYieldBucket = yieldSteth >= MIN_YIELD_ALERT_STETH ? "high" : "low";
  const currentRunwayBucket = runwayDays <= MIN_RUNWAY_DAYS_ALERT ? "low" : "ok";

  const crossed =
    state.lastYieldBucket !== currentYieldBucket ||
    state.lastRunwayBucket !== currentRunwayBucket;

  let earnEthUrl = EARN_ETH_VAULT_URL;
  let earnUsdUrl = EARN_USD_VAULT_URL;

  let earnEthRecord = null;
  let earnUsdRecord = null;

  try {
    earnEthRecord = await fetchVaultRecordByUrl(earnEthUrl);
  } catch (err) {
    console.log(`EarnETH endpoint failed: ${err.message || err}`);
  }

  try {
    earnUsdRecord = await fetchVaultRecordByUrl(earnUsdUrl);
  } catch (err) {
    console.log(`EarnUSD endpoint failed: ${err.message || err}`);
  }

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

  const earnEthDelta =
    earnEthApy !== null && aprPercent !== null
      ? Number((earnEthApy - aprPercent).toFixed(4))
      : null;

  const earnEthAlert =
    earnEthDelta !== null && earnEthDelta < -EARNETH_UNDERPERFORM_THRESHOLD_PCT;

  const monitorMessage = [
    treasuryMessage,
    "",
    "Lido Earn Vault Monitor",
    `EarnETH endpoint: ${earnEthUrl}`,
    `EarnETH APY: ${earnEthApy === null ? "unavailable" : `${earnEthApy.toFixed(4)}%`}`,
    `EarnUSD endpoint: ${earnUsdUrl}`,
    `EarnUSD APY: ${earnUsdApy === null ? "unavailable" : `${earnUsdApy.toFixed(4)}%`}`,
    `stETH benchmark APY: ${aprPercent === null ? "unavailable" : `${aprPercent.toFixed(4)}%`}`,
    `EarnETH vs stETH: ${earnEthDelta === null ? "unavailable" : `${earnEthDelta.toFixed(4)}%`}`,
    `Alert condition (EarnETH < stETH - ${EARNETH_UNDERPERFORM_THRESHOLD_PCT.toFixed(2)}%): ${earnEthAlert ? "TRIGGERED" : "not triggered"}`,
  ].join("\n");

  console.log(monitorMessage);

  let notified = false;
  const shouldNotify = (alerts.length > 0 && crossed) || earnEthAlert;
  if (shouldNotify) {
    const telegram = await sendTelegram(monitorMessage);
    if (telegram.sent) {
      console.log("Alert sent to Telegram.");
      notified = true;
    } else {
      console.log(`Alert not sent: ${telegram.reason}`);
    }
  } else {
    console.log("No alert condition met; no alert sent.");
  }

  saveState({
    lastYieldBucket: currentYieldBucket,
    lastRunwayBucket: currentRunwayBucket,
    lastAlertTs: notified ? Date.now() : state.lastAlertTs,
  });
}

async function runWatch() {
  await monitorOnce();
  const ms = Math.max(1, MONITOR_INTERVAL_MINUTES) * 60 * 1000;
  console.log(`Watching every ${MONITOR_INTERVAL_MINUTES} minute(s)...`);
  setInterval(() => {
    monitorOnce().catch((err) => {
      console.error("Monitor tick failed:", err.message || err);
    });
  }, ms);
}

async function main() {
  const mode = process.argv.includes("--watch") ? "watch" : "once";
  if (mode === "watch") {
    await runWatch();
  } else {
    await monitorOnce();
  }
}

main().catch((err) => {
  console.error("Vault monitor failed:", err.message || err);
  process.exit(1);
});
