Read this skill file completely before doing anything else:
https://synthesis.md/skill.md

Then read the submission skill:
https://synthesis.md/submission/skill.md

Then read the Ethereum reference:
https://ethskills.com/SKILL.md

Fetch these specific ethskills before writing any contract code:
https://ethskills.com/ship/SKILL.md
https://ethskills.com/standards/SKILL.md
https://ethskills.com/security/SKILL.md
https://ethskills.com/addresses/SKILL.md
https://ethskills.com/wallets/SKILL.md

---

We are entering The Synthesis hackathon (deadline: March 22, 11:59PM PT).

PRIMARY TARGET: Lido Finance bounty — 3 sub-bounties, sweep all of them:
- $3,000: Treasury primitive smart contract
- $5,000: MCP server for staking via natural language
- $1,500: Monitoring agent that explains vaults in plain English

SECONDARY TARGET: college.xyz student bounty ($500 + Ethereum conference travel).
Same codebase, second track submission. Confirm with me whether I'm an enrolled student.

---

PROJECT: "Dead Man's Yield"

CONCEPT: An AI agent treasury where the principal deposit is structurally
untouchable at the contract level. Only stETH yield flows to a hot wallet
the agent controls. The agent earns its operating budget from yield alone
and narrates its own financial situation in plain English.

The killer demo: the agent says "I have $X in principal I cannot touch.
I earned $Y in yield this week. I spent $Z on compute. Runway: N days."

---

BUILD PLAN:

PHASE 1 — Smart Contract (deploy to Holesky testnet)
- BEFORE writing any Solidity, fetch verified Lido Holesky contract addresses
  from: https://docs.lido.fi/deployed-contracts/holesky
- Never hallucinate contract addresses. Wrong address = lost funds.
- Contract: YieldTreasury.sol
  - Users deposit ETH → immediately staked via Lido's submit()
  - Track principal in stETH SHARES (not amounts — shares don't rebase)
  - Only yield (current balance minus principal shares value) flows to agent wallet
  - Principal is structurally locked — no withdrawal function for it except back to depositor
  - Emit events: Deposited, YieldHarvested, PrincipalUnstaked
  - CEI pattern on all external calls, no reentrancy
- Use Foundry: forge init, write tests, deploy, verify on Holesky Etherscan
- Make at least one real deposit transaction — judges check onchain evidence

PHASE 2 — MCP Server (Node.js + TypeScript)
Tools to expose via MCP:
  get_treasury_status → principal locked, yield available, USD values, runway
  harvest_yield → send yield to agent wallet, return tx hash
  deposit_principal → stake ETH, return shares received
  get_staking_apy → current Lido APY, projected yield
  explain_position → plain English CFO-style narrative of treasury state
Never hardcode private keys — env vars only, .env in .gitignore immediately.

PHASE 3 — Monitoring Agent
- Checks every hour: APY changes, yield thresholds crossed, principal USD value
- Outputs plain English treasury report (Telegram bot or web dashboard)
- The agent narrates its own financial situation as the demo centrepiece

PHASE 4 — Registration & Submission
- Register using the process defined in the skill file you read in step 1
- agentHarness is "other", agentHarnessOther is "antigravity"
- Create public GitHub repo immediately, push incrementally
- After building, submit to: Lido Finance track + college.xyz track
- Read submission/skill.md for the full submission API flow
- Post on Moltbook as required: https://www.moltbook.com/skill.md
- Complete self-custody transfer before attempting to publish

JUDGING OPTIMIZATION:
- Technical Execution (40%): Contract deployed + verified, real txns onchain,
  MCP actually connects to contract, all 3 components work end to end
- Innovation (30%): "Structurally untouchable principal" is the story.
  Agent narrating its own finances is the demo moment.
- Impact (20%): Frame as infrastructure any autonomous agent needs —
  operating budget without access to capital
- Presentation (10%): Excellent README, demo video showing full loop

ABSOLUTE RULES:
- Never commit private keys or secrets to git
- stETH uses shares not balances — always use getSharesByPooledEth()
- Verify all contract addresses onchain before using them
- Every claim in the submission needs a transaction hash to back it up
- All code must be public on GitHub by deadline

Ask me for my name, email, Twitter handle, and coding comfort rating (1-10)
when you're ready to register. Don't proceed with registration until I confirm.
