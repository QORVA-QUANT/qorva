// QORVA local end-to-end test (npm run test:fork). The web app's own lib code (lib/swap.ts, lib/trade.ts,
// lib/bridge.ts) and the QORVA contracts run against local anvil forks of Elysium (8545) and HyperEVM
// (8546), started here at below-normal priority and stopped at the end. A stand-in wallet forwards every
// request to anvil, whose accounts come from a random mnemonic made for this run and never saved, so
// transactions are really signed and mined, only never on a real chain.
//
// Needs: Foundry's anvil (~/.foundry/bin, or ANVIL_BIN), the web dev server running (npm run dev, or
// QORVA_WEB=<url>) for Montra's directory and the bridge claim API, and at least 1.5 GB of free RAM
// (ATURAN-SELF-AUDIT.md). See README.md in this folder.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, "../..");
const WEB_URL = process.env.QORVA_WEB || "http://localhost:4400";
const ANVIL =
  process.env.ANVIL_BIN ||
  path.join(os.homedir(), ".foundry", "bin", process.platform === "win32" ? "anvil.exe" : "anvil");
const ELYSIUM_RPC = "https://rpc.elysium.kinetiq.xyz";
const HYPEREVM_RPC = "https://rpc.hyperliquid.xyz/evm";
const RPC = { 99901: "http://127.0.0.1:8545", 999: "http://127.0.0.1:8546" };
const realFetch = globalThis.fetch;

let n = 0;
async function rpc(url, method, params) {
  const r = await realFetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }),
  });
  const j = await r.json();
  if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
  return j.result;
}
const answers = async (url) => {
  try {
    await rpc(url, "eth_chainId", []);
    return true;
  } catch {
    return false;
  }
};
const stopWith = (msg) => {
  console.error(msg);
  process.exit(2);
};

// ---------------------------------------------------------------- before anything heavy
const freeGb = os.freemem() / 2 ** 30;
if (freeGb < 1.5)
  stopWith(
    `Only ${freeGb.toFixed(2)} GB of RAM free; ATURAN-SELF-AUDIT asks for 1.5 GB. Close something and try again.`,
  );
if ((await answers(RPC[99901])) || (await answers(RPC[999])))
  stopWith("Something already answers on port 8545 or 8546 (another anvil?). Stop it first.");
try {
  const r = await realFetch(`${WEB_URL}/api/hl?m=@107`);
  if (!r.ok) throw new Error();
} catch {
  stopWith(`The web dev server does not answer at ${WEB_URL}. Start it first (npm run dev).`);
}

// ---------------------------------------------------------------- the forks
const { generateMnemonic, english, mnemonicToAccount } = await import("viem/accounts");
const mnemonic = generateMnemonic(english); // this run only, never written anywhere
const forks = [];
const fork = (url, port, extra) => {
  const p = spawn(
    ANVIL,
    [
      "--fork-url",
      url,
      "--port",
      String(port),
      "--mnemonic",
      mnemonic,
      "--retries",
      "8",
      "--fork-retry-backoff",
      "1000",
      "--compute-units-per-second",
      "30",
      "--silent",
      ...extra,
    ],
    { stdio: "ignore", windowsHide: true },
  );
  try {
    os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // priority is a courtesy; the run still works without it
  }
  forks.push(p);
};
const stopForks = () => forks.forEach((p) => p.kill());
process.on("exit", stopForks);
process.on("SIGINT", () => process.exit(130));
// Elysium needs its own chain id and a sane block gas limit (Arbitrum's is enormous)
fork(ELYSIUM_RPC, 8545, ["--chain-id", "99901", "--gas-limit", "60000000"]);
fork(HYPEREVM_RPC, 8546, []);
for (let i = 0; i < 120 && !((await answers(RPC[99901])) && (await answers(RPC[999]))); i++)
  await new Promise((r) => setTimeout(r, 500));
if (!((await answers(RPC[99901])) && (await answers(RPC[999])))) stopWith("The forks did not start within a minute.");
// a forked Arbitrum block has no blob fields; one locally mined block gives anvil a complete header
await rpc(RPC[99901], "evm_mine", []);
await rpc(RPC[999], "evm_mine", []);

// ---------------------------------------------------------------- the stand-in browser and wallet
globalThis.fetch = (input, init) => {
  let url = typeof input === "string" ? input : input.url;
  if (url.startsWith("/")) url = `${WEB_URL}${url}`; // our own API, served by the dev server
  url = url.replace(ELYSIUM_RPC, RPC[99901]).replace(HYPEREVM_RPC, RPC[999]);
  return realFetch(url, init);
};
let chainId = 99901;
let current = null;
globalThis.window = globalThis;
globalThis.ethereum = {
  async request({ method, params }) {
    if (method === "eth_chainId") return `0x${chainId.toString(16)}`;
    if (method === "eth_accounts" || method === "eth_requestAccounts") return [current];
    if (method === "wallet_switchEthereumChain") {
      const id = parseInt(params[0].chainId, 16);
      if (!RPC[id]) throw Object.assign(new Error("Unrecognized chain"), { code: 4902 });
      chainId = id;
      return null;
    }
    if (method === "wallet_addEthereumChain") throw new Error("the test wallet cannot add chains");
    return rpc(RPC[chainId], method, params ?? []);
  },
};

const viem = await import("viem");
const { parseEther, formatEther, erc20Abi, zeroAddress, keccak256, stringToBytes, createPublicClient, http, parseAbi } =
  viem;
const swap = await import("@/lib/swap");
const trade = await import("@/lib/trade");
const bridge = await import("@/lib/bridge");
const chains = await import("@/lib/chains");
const { HYPE, KNTQ } = await import("@/lib/swapTokens");
const sdk = await import("@qorva/pqc-sdk");
const { publicClient } = await import("@/lib/rpc");

const [A0, A1, A2] = [0, 1, 2].map((i) => mnemonicToAccount(mnemonic, { addressIndex: i }).address);
const UNSEEN = "0x6d1523348ad84210eE51d08676618fF5DD2B2819";
const FACTORY_ARTIFACT = path.resolve(WEB, "../contracts/out/QorvaFactory.sol/QorvaFactory.json");
const hyperRead = createPublicClient({ chain: chains.hyperEvm, transport: http(RPC[999]) });

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
const note = (name, detail) => {
  results.push({ name, ok: null });
  console.log(`NOTE  ${name}  (${detail})`);
};
const bal = (token, who) => (token === zeroAddress ? trade.hypeBalance(who) : trade.tokenBalance(token, who));
const t0 = Date.now();

async function scenario(title, fn) {
  console.log(`\n=== ${title}`);
  try {
    await fn();
  } catch (e) {
    check(`${title}: finished without an error`, false, (swap.explainSwap(e) || e.message).slice(0, 220));
  }
}

// ---------------------------------------------------------------- Swap
await scenario("Swap 1 HYPE → KNTQ (one pool, paid in HYPE)", async () => {
  current = A0;
  chainId = 99901;
  const amountIn = parseEther("1");
  const found = await swap.findRoute(HYPE.address, KNTQ.address, amountIn);
  check(
    "a route is found",
    !!found.best,
    found.best ? found.best.hops.map((h) => swap.poolLabel(h.key)).join(" + ") : "none",
  );
  const out = await swap.quoteRoute(found.best.hops, amountIn);
  const minOut = (out * 99n) / 100n;
  const before = await bal(KNTQ.address, A0);
  const steps = [];
  const h = await swap.sendSwap({
    account: A0,
    route: { ...found.best, amountOut: out },
    minOut,
    onStep: (s) => steps.push(s),
  });
  await trade.settle(h);
  const got = (await bal(KNTQ.address, A0)) - before;
  check("KNTQ received ≥ the minimum", got >= minOut, `got ${formatEther(got)}, quote ${formatEther(out)}`);
  check("only one step (no approval for HYPE)", steps.join(",") === "swap", steps.join(","));
});

await scenario("Swap 100 KNTQ → HYPE (token in: exact approval to Permit2 + signed permit)", async () => {
  current = A0;
  const amountIn = parseEther("100");
  const found = await swap.findRoute(KNTQ.address, HYPE.address, amountIn);
  const out = await swap.quoteRoute(found.best.hops, amountIn);
  const minOut = (out * 99n) / 100n;
  const [hypeBefore, kntqBefore] = await Promise.all([bal(zeroAddress, A0), bal(KNTQ.address, A0)]);
  const steps = [];
  const h = await swap.sendSwap({
    account: A0,
    route: { ...found.best, amountOut: out },
    minOut,
    onStep: (s) => steps.push(s),
  });
  const r = await trade.settle(h);
  const gas = r.gasUsed * r.effectiveGasPrice;
  const [hypeAfter, kntqAfter] = await Promise.all([bal(zeroAddress, A0), bal(KNTQ.address, A0)]);
  check("steps: approve, sign, swap", steps.join(",") === "approve,sign,swap", steps.join(","));
  check("exactly 100 KNTQ left the wallet", kntqBefore - kntqAfter === amountIn, formatEther(kntqBefore - kntqAfter));
  check(
    "HYPE received ≥ the minimum (gas of the swap added back)",
    hypeAfter - hypeBefore + gas >= minOut,
    formatEther(hypeAfter - hypeBefore + gas),
  );
  const left = await swap.swapAllowances(A0, KNTQ.address);
  check(
    "no allowance left over after the swap",
    left.length === 0,
    left.map((a) => `${a.label}: ${formatEther(a.amount)}`).join("; ") || "none",
  );
});

await scenario("Swap 50 KNTQ → UNSEEN (two pools, one transaction, through HYPE)", async () => {
  current = A0;
  const amountIn = parseEther("50");
  const found = await swap.findRoute(KNTQ.address, UNSEEN, amountIn);
  check(
    "the best route has two pools",
    found.best?.hops.length === 2,
    found.best?.hops.map((h) => swap.poolLabel(h.key)).join(" + "),
  );
  const out = await swap.quoteRoute(found.best.hops, amountIn);
  const minOut = (out * 95n) / 100n;
  const before = await bal(UNSEEN, A0);
  const h = await swap.sendSwap({ account: A0, route: { ...found.best, amountOut: out }, minOut });
  await trade.settle(h);
  const got = (await bal(UNSEEN, A0)) - before;
  check("UNSEEN received ≥ the minimum", got >= minOut, `got ${formatEther(got)}, quote ${formatEther(out)}`);
});

await scenario("Swap guard: a minimum above the quote is refused, nothing moves", async () => {
  current = A0;
  const amountIn = parseEther("0.2");
  const found = await swap.findRoute(HYPE.address, KNTQ.address, amountIn);
  const out = await swap.quoteRoute(found.best.hops, amountIn);
  const before = await bal(KNTQ.address, A0);
  let refused = null;
  try {
    const h = await swap.sendSwap({
      account: A0,
      route: { ...found.best, amountOut: out },
      minOut: (out * 105n) / 100n,
    });
    await trade.settle(h);
  } catch (e) {
    refused = swap.explainSwap(e);
  }
  check("the swap is refused", !!refused, refused ?? "it went through");
  check("no KNTQ moved", (await bal(KNTQ.address, A0)) === before);
});

await scenario("Allowance list and Revoke", async () => {
  current = A0;
  const { permit2 } = await trade.montraAddresses();
  const w = chains.walletOn(A0, (await import("@qorva/config")).elysium);
  await trade.settle(
    await w.writeContract({
      address: KNTQ.address,
      abi: erc20Abi,
      functionName: "approve",
      args: [permit2, parseEther("5")],
    }),
  );
  const listed = await swap.swapAllowances(A0, KNTQ.address);
  check("a 5 KNTQ allowance to Permit2 is listed", listed.length === 1 && listed[0].amount === parseEther("5"));
  await trade.settle(await listed[0].revoke());
  check("after Revoke nothing is listed", (await swap.swapAllowances(A0, KNTQ.address)).length === 0);
});

// ---------------------------------------------------------------- Trade
await scenario("Trade: buy UNSEEN for 0.5 HYPE, then sell it back", async () => {
  current = A0;
  const pool = await trade.readPool(UNSEEN);
  check(
    "Montra pool read from the lens",
    !!pool.key && pool.knownHook,
    `fee ${pool.buyFeePct}% buy / ${pool.sellFeePct}% sell`,
  );
  const buyIn = parseEther("0.5");
  const q = await trade.quote(pool, "buy", buyIn);
  const before = await bal(UNSEEN, A0);
  await trade.settle(await trade.swap({ account: A0, pool, side: "buy", amountIn: buyIn, minOut: (q * 95n) / 100n }));
  const bought = (await bal(UNSEEN, A0)) - before;
  check("bought ≥ the minimum", bought >= (q * 95n) / 100n, `got ${formatEther(bought)}, quote ${formatEther(q)}`);

  const sellIn = bought / 2n;
  const approval = await trade.approveExact(A0, UNSEEN, sellIn);
  if (approval) await trade.settle(approval);
  const sq = await trade.quote(pool, "sell", sellIn);
  const hBefore = await bal(zeroAddress, A0);
  const r = await trade.settle(
    await trade.swap({ account: A0, pool, side: "sell", amountIn: sellIn, minOut: (sq * 95n) / 100n }),
  );
  const hypeBack = (await bal(zeroAddress, A0)) - hBefore + r.gasUsed * r.effectiveGasPrice;
  check(
    "sold for ≥ the minimum",
    hypeBack >= (sq * 95n) / 100n,
    `got ${formatEther(hypeBack)} HYPE, quote ${formatEther(sq)}`,
  );
  const left = await trade.allowancesFor(UNSEEN, A0);
  check(
    "the exact sale allowance is used up",
    !left.some((a) => a.label === "Montra router"),
    left.map((a) => `${a.label} ${formatEther(a.amount)}`).join("; ") || "none",
  );
});

// ---------------------------------------------------------------- QORVA vault and the Fuel Tank
let vault = null;
let qorvaFactory = null;
await scenario("QORVA: deploy the factory, create a vault (WOTS+ activation), Fuel Tank", async () => {
  current = A0;
  chainId = 99901;
  const { elysium } = await import("@qorva/config");
  const art = JSON.parse(readFileSync(FACTORY_ARTIFACT, "utf8"));
  const w0 = chains.walletOn(A0, elysium);
  const dh = await w0.deployContract({
    abi: sdk.qorvaFactoryAbi,
    bytecode: art.bytecode.object,
    args: [A0, A0, 0n, parseEther("1")],
  });
  const factory = (await trade.settle(dh)).contractAddress;
  qorvaFactory = factory;
  check("factory deployed", !!factory, factory);
  const implementation = await publicClient.readContract({
    address: factory,
    abi: sdk.qorvaFactoryAbi,
    functionName: "IMPLEMENTATION",
  });
  const userSalt = keccak256(stringToBytes("qorva-e2e"));
  vault = sdk.predictVaultAddress(factory, implementation, A0, userSalt);
  const keyring = sdk.QorvaKeyring.generate({ chainId: 99901n, vault, epoch: 0n });
  const journal = new sdk.MemoryJournal();
  const capTx = parseEther("2");
  const capDay = parseEther("5");
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const activation = await sdk.signAction(keyring, journal, {
    action: sdk.Action.Activate,
    payloadHash: sdk.payload.activate(A1, A2, capTx, capDay),
    deadline,
    usedLeaves: 0n,
  });
  const ch = await w0.writeContract({
    address: factory,
    abi: sdk.qorvaFactoryAbi,
    functionName: "createVault",
    args: [
      {
        merkleRoot: keyring.root,
        hotWallet: A1,
        backupAddress: A2,
        fuelCapPerTx: capTx,
        fuelCapPerDay: capDay,
        deadline,
      },
      userSalt,
      sdk.toAbiProof(activation.proof),
    ],
    value: parseEther("10"),
  });
  await trade.settle(ch);
  const s0 = await publicClient.readContract({ address: vault, abi: sdk.qorvaVaultAbi, functionName: "getState" });
  check("vault created at the predicted address, 10 HYPE inside", s0.hypeBalance === parseEther("10"), `${vault}`);
  check(
    "hot wallet and Fuel Tank caps set",
    s0.hotWallet === A1 && s0.fuelCapPerTx === capTx && s0.fuelCapPerDay === capDay,
  );

  // Fuel Tank: the hot wallet takes 1 HYPE (what the Trade and Swap "Fuel Tank" buttons do first)
  current = A1;
  const hotBefore = await bal(zeroAddress, A1);
  const fr = await trade.settle(await trade.withdrawFuel(A1, vault, parseEther("1")));
  const s1 = await publicClient.readContract({ address: vault, abi: sdk.qorvaVaultAbi, functionName: "getState" });
  check(
    "1 HYPE moved from the Fuel Tank to the hot wallet",
    (await bal(zeroAddress, A1)) - hotBefore + fr.gasUsed * fr.effectiveGasPrice === parseEther("1"),
  );
  check("today's allowance went from 5 to 4 HYPE", s1.fuelAvailable === parseEther("4"), formatEther(s1.fuelAvailable));
  check("the vault holds 9 HYPE", s1.hypeBalance === parseEther("9"));

  let refused = null;
  try {
    await trade.settle(await trade.withdrawFuel(A1, vault, parseEther("3")));
  } catch (e) {
    refused = trade.explain(e);
  }
  check("more than the per-payment cap (2) is refused", !!refused, refused ?? "it went through");
  current = A0;
  refused = null;
  try {
    await trade.settle(await trade.withdrawFuel(A0, vault, parseEther("1")));
  } catch (e) {
    refused = trade.explain(e);
  }
  check("a wallet that is not the hot wallet cannot take fuel", !!refused, refused ?? "it went through");

  // a protected buy: fuel first, then the buy from the hot wallet
  current = A1;
  await trade.settle(await trade.withdrawFuel(A1, vault, parseEther("1")));
  const pool = await trade.readPool(UNSEEN);
  const q = await trade.quote(pool, "buy", parseEther("1"));
  const uBefore = await bal(UNSEEN, A1);
  await trade.settle(
    await trade.swap({ account: A1, pool, side: "buy", amountIn: parseEther("1"), minOut: (q * 95n) / 100n }),
  );
  const got = (await bal(UNSEEN, A1)) - uBefore;
  check("Fuel Tank buy: UNSEEN received ≥ the minimum", got >= (q * 95n) / 100n, formatEther(got));

  // keep the profit: HYPE and the token back into the vault
  await trade.settle(await trade.sendHypeToVault(A1, vault, parseEther("0.2")));
  await trade.settle(await trade.sendTokenToVault(A1, vault, UNSEEN, got));
  const s2 = await publicClient.readContract({ address: vault, abi: sdk.qorvaVaultAbi, functionName: "getState" });
  check("0.2 HYPE sent back into the vault", s2.hypeBalance === parseEther("8.2"), formatEther(s2.hypeBalance));
  check("the bought UNSEEN sent into the vault", (await bal(UNSEEN, vault)) === got);
});

// ---------------------------------------------------------------- the vault page's own flows
await scenario("Vault page: make a vault with a backup file, then master actions with one-time keys", async () => {
  if (!qorvaFactory) {
    note("vault page flows", "skipped: the factory scenario did not deploy");
    return;
  }
  chainId = 99901;
  current = A0;
  const vk = await import("@/lib/vaultKeys");
  const { elysium } = await import("@qorva/config");
  const w0 = chains.walletOn(A0, elysium);
  const TREASURY = "0x000000000000000000000000000000000000dEaD";
  const factoryAbi = sdk.qorvaFactoryAbi;
  await trade.settle(
    await w0.writeContract({ address: qorvaFactory, abi: factoryAbi, functionName: "setTreasury", args: [TREASURY] }),
  );
  await trade.settle(
    await w0.writeContract({
      address: qorvaFactory,
      abi: factoryAbi,
      functionName: "setCreationFee",
      args: [parseEther("0.15")],
    }),
  );

  // the five steps, as VaultCreate runs them
  const plan = await vk.planVault(qorvaFactory, A0);
  check("step 1: the vault's address is fixed before it exists (factory agrees)", !!plan.vault, plan.vault);
  check("step 1: the creation fee is read from the factory", plan.fee === parseEther("0.15"), formatEther(plan.fee));
  const setup = {
    hot: A1,
    backup: A2,
    capPerTx: parseEther("1"),
    capPerDay: parseEther("3"),
    deposit: parseEther("6"),
  };
  check("step 1: the setup passes the page's checks", vk.setupProblem(setup, plan.vault) === null);
  check(
    "step 1: a backup address equal to the hot wallet is refused before anything is signed",
    !!vk.setupProblem({ ...setup, backup: A1 }, plan.vault),
  );
  let made = 0;
  const keyring = await vk.makeKeys(plan.vault, 0n, (n) => (made = n));
  check("step 2: 256 keys made, with progress reported", made === 256, keyring.root.slice(0, 12));
  const journal = new sdk.MemoryJournal();
  const activation = await vk.signActivation(keyring, journal, setup);
  const PASS = "fork test passphrase 42";
  const file = await vk.lockFile(keyring, PASS, [activation.entry]);
  check(
    "step 3: the backup file is locked, and already knows key #000 signed the setup",
    activation.entry.leafIndex === 0,
  );
  let wrong = null;
  try {
    await vk.openFile(file.text, "not the passphrase", { vault: plan.vault });
  } catch (e) {
    wrong = e.message;
  }
  check("step 4: a wrong passphrase is refused", !!wrong, wrong);
  const opened = await vk.openFile(file.text, PASS, { vault: plan.vault, epoch: 0, root: keyring.root });
  check("step 4: the saved file opens and rebuilds the same keys", opened.keyring.root === keyring.root);

  let refused = null;
  try {
    await vk.sendCreateVault({ account: A1, plan, keyring, setup, activation });
  } catch (e) {
    refused = e.message;
  }
  check("step 5: another wallet cannot send the creation", /Switch back/.test(refused ?? ""), refused);
  const deadBefore = await bal(zeroAddress, TREASURY);
  await trade.settle(await vk.sendCreateVault({ account: A0, plan, keyring, setup, activation }));
  const s0 = await publicClient.readContract({ address: plan.vault, abi: sdk.qorvaVaultAbi, functionName: "getState" });
  check(
    "step 5: vault created at that address with 6 HYPE, hot wallet, backup and limits set",
    s0.hypeBalance === parseEther("6") &&
      s0.hotWallet === A1 &&
      s0.backupAddress === A2 &&
      s0.fuelCapPerDay === parseEther("3") &&
      s0.usedLeaves === 1n,
    plan.vault,
  );
  check(
    "step 5: the 0.15 HYPE fee went to the treasury",
    (await bal(zeroAddress, TREASURY)) - deadBefore === parseEther("0.15"),
  );

  // master actions, as VaultMaster runs them; any wallet can send (A1 here, not the creator)
  const k0 = opened.keyring;
  await vk.mergeJournal(journal, opened.journal, plan.vault, 0);
  const act = async (keyring, m, sender = A1) => {
    const now = await vk.readVaultNow(plan.vault);
    const signed = await vk.signMaster(keyring, journal, m, now);
    current = sender;
    const hash = await vk.sendSigned(sender, signed);
    return { signed, out: await vk.masterOutcome(hash) };
  };

  const a2Before = await bal(zeroAddress, A2);
  const w = await act(k0, { kind: "withdrawHype", to: A2, amount: parseEther("2") });
  check(
    "withdraw 2 HYPE with key #001, sent by another wallet",
    w.out.ok && w.signed.leafIndex === 1 && (await bal(zeroAddress, A2)) - a2Before === parseEther("2"),
  );
  let again = null;
  try {
    await vk.sendSigned(A1, w.signed);
  } catch (e) {
    again = trade.explain(e);
  }
  check("sending the same signature again changes nothing (the key is already used)", !!again, again);

  const before = (await journal.list(plan.vault, 0)).length;
  let tooMuch = null;
  try {
    await vk.signMaster(
      k0,
      journal,
      { kind: "withdrawHype", to: A2, amount: parseEther("100") },
      await vk.readVaultNow(plan.vault),
    );
  } catch (e) {
    tooMuch = e.message;
  }
  check(
    "withdrawing more than the vault holds is refused BEFORE a key is spent",
    !!tooMuch && (await journal.list(plan.vault, 0)).length === before,
    tooMuch,
  );

  const f = await act(k0, { kind: "fuel", capPerTx: parseEther("0.5"), capPerDay: parseEther("2") });
  const s1 = await publicClient.readContract({ address: plan.vault, abi: sdk.qorvaVaultAbi, functionName: "getState" });
  check(
    "Fuel Tank limits changed to 0.5 / 2 with key #002",
    f.out.ok &&
      f.signed.leafIndex === 2 &&
      s1.fuelCapPerTx === parseEther("0.5") &&
      s1.fuelCapPerDay === parseEther("2"),
  );
  const b = await act(k0, { kind: "backup", backup: A0 });
  const s2 = await publicClient.readContract({ address: plan.vault, abi: sdk.qorvaVaultAbi, functionName: "getState" });
  check("backup address changed with key #003", b.out.ok && s2.backupAddress === A0);

  // the updated file knows the spent keys
  const updated = await vk.lockFile(k0, PASS, await journal.list(plan.vault, 0));
  const reopened = await vk.openFile(updated.text, PASS, { vault: plan.vault, epoch: 0 });
  check(
    "the updated backup file remembers keys #000–#003 are spent",
    reopened.journal
      .map((e) => e.leafIndex)
      .sort()
      .join(",") === "0,1,2,3",
  );

  // rotation: a new key set and its own file; the old file stops working
  const next = await vk.makeKeys(plan.vault, 1n);
  const r = await act(k0, { kind: "rotate", next });
  const s3 = await publicClient.readContract({ address: plan.vault, abi: sdk.qorvaVaultAbi, functionName: "getState" });
  check(
    "keys rotated: key set 1, its new root, one key used",
    r.out.ok && s3.epoch === 1 && s3.merkleRoot === next.root,
  );
  let old = null;
  try {
    await vk.openFile(updated.text, PASS, { vault: plan.vault, epoch: 1, root: s3.merkleRoot });
  } catch (e) {
    old = e.message;
  }
  check("the old file is refused for the new key set", /older key set/.test(old ?? ""), old);

  // panic sweep with a panic key, then unfreeze with a regular key of the new set
  const a0Before = await bal(zeroAddress, A0);
  const hypeIn = s3.hypeBalance;
  const p = await act(next, { kind: "panic", tokens: [] }, A1);
  const s4 = await publicClient.readContract({ address: plan.vault, abi: sdk.qorvaVaultAbi, functionName: "getState" });
  check(
    "panic sweep with panic key #240: frozen, all HYPE to the backup address",
    p.out.ok &&
      p.signed.leafIndex === 240 &&
      s4.frozen &&
      s4.hypeBalance === 0n &&
      (await bal(zeroAddress, A0)) - a0Before === hypeIn,
    `${formatEther(hypeIn)} HYPE swept`,
  );
  const u = await act(next, { kind: "unfreeze" });
  const s5 = await publicClient.readContract({ address: plan.vault, abi: sdk.qorvaVaultAbi, functionName: "getState" });
  check("unfrozen with a regular key of the new set", u.out.ok && !s5.frozen, `key ${u.signed.leafIndex}`);
  let notFrozen = null;
  try {
    await vk.signMaster(next, journal, { kind: "unfreeze" }, await vk.readVaultNow(plan.vault));
  } catch (e) {
    notFrozen = e.message;
  }
  check("unfreezing a vault that is not frozen is refused before a key is spent", !!notFrozen, notFrozen);
});

// ---------------------------------------------------------------- Launch (a new token on Montra)
await scenario("Launch: a token from this wallet, one from the Fuel Tank, creator fees into the vault", async () => {
  const launch = await import("@/lib/launch");
  chainId = 99901;
  const menu = await launch.readMenu();
  const row = menu.rows.get(launch.rowKey(10_000, 60));
  check(
    "Montra's menu read and held to the registry",
    !!row && !menu.closed,
    row
      ? `terms book ${menu.book.slice(0, 10)}…, epoch ${menu.epoch}, tier ${row.tier} + window ${row.window} (1% + 1 min)`
      : "no row",
  );
  const gate = await launch.checkChoice(menu, row, A0, []);
  check(
    "the choice checks out on chain (book, opening, preview)",
    gate.ok,
    gate.ok ? `launch fee ${formatEther(gate.launchFee)}` : gate.reason,
  );

  const draft = (symbol) => ({
    name: `QORVA e2e ${symbol}`,
    symbol,
    description: "fork test",
    website: "",
    twitter: "",
    telegram: "",
    discord: "",
  });
  const pic = { type: "image/png", size: 1000 };
  const refusedTicker = launch.draftProblem(draft("HYPE"), pic);
  check("a ticker Elysium already lists is refused by the form", /lists/.test(refusedTicker ?? ""), refusedTicker);

  const fire = async (account, symbol, firstBuy, route = "wallet") => {
    current = account;
    const salt = launch.newSalt();
    const predicted = await launch.predictToken(menu, account, salt);
    const g = await launch.checkChoice(menu, row, account, launch.feeSplit(route, account).to);
    if (!g.ok) throw new Error(g.reason);
    const est = launch.firstBuyOut(g.seed, row.feePips, firstBuy);
    const hash = await launch.sendLaunch({
      account,
      menu,
      row,
      draft: draft(symbol),
      metadataURI: "ipfs://qorva-e2e-not-uploaded",
      logo: "ipfs://qorva-e2e-not-uploaded",
      salt,
      route,
      firstBuy,
      firstBuyMinOut: launch.firstBuyMin(est),
      launchFee: gate.launchFee,
    });
    const r = await trade.settle(hash);
    const tx = await publicClient.getTransaction({ hash });
    return { got: launch.launchedFrom(r), predicted, est, input: tx.input, hash };
  };

  // 1. from this wallet, with a first buy of 0.5 HYPE
  const a = await fire(A0, "QEA", parseEther("0.5"));
  check("token made at the address shown before signing", a.got?.token === a.predicted, a.got?.token);
  const off = a.got ? Number(a.got.firstBuyOut - a.est) / Number(a.est) : 1;
  check(
    "first buy delivered what the form estimated",
    !!a.got && a.got.firstBuyOut >= launch.firstBuyMin(a.est) && Math.abs(off) < 0.002,
    `${formatEther(a.got?.firstBuyOut ?? 0n)} tokens, ${(off * 100).toFixed(4)}% from the estimate`,
  );
  check("QORVA's builder code rides on the transaction", a.input.endsWith(launch.builderSuffix().slice(2)));
  check("creator fees pay this wallet", a.got?.feeRecipient === A0, a.got?.feeRecipient);

  // "Launched on QORVA": the server lists it only after checking the launch on chain (here: the fork),
  // into a throwaway folder that is removed at the end
  const { mkdtempSync, rmSync } = await import("node:fs");
  process.env.QORVA_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "qorva-launched-"));
  try {
    const listed = await import("@/lib/launchedServer");
    const rec = await listed.recordLaunch(a.hash);
    check(
      "the launch is listed on Launched on QORVA after the chain check",
      rec.token === a.got?.token &&
        rec.creator === A0 &&
        (await listed.listLaunches()).some((x) => x.token === rec.token),
      rec.token,
    );
    let refusedList = null;
    try {
      await listed.recordLaunch(`0x${"ab".repeat(32)}`);
    } catch (e) {
      refusedList = e.message;
    }
    check("an unknown transaction is not listed", !!refusedList, refusedList ?? "it was listed");
  } finally {
    rmSync(process.env.QORVA_DATA_DIR, { recursive: true, force: true });
  }

  // someone else trades it, so the creator side earns
  current = A2;
  const poolA = await trade.readPool(a.got.token);
  const qa = await trade.quote(poolA, "buy", parseEther("1"));
  await trade.settle(
    await trade.swap({ account: A2, pool: poolA, side: "buy", amountIn: parseEther("1"), minOut: (qa * 90n) / 100n }),
  );
  const owedA = await launch.creatorClaimable(poolA.key.hooks, a.got.poolId);
  check("a buy by another wallet earns the creator a fee", owedA > 0n, `${formatEther(owedA)} HYPE to claim`);

  let refused = null;
  try {
    await launch.claimFees(A2, poolA.key.hooks, a.got.poolId, A2);
  } catch (e) {
    refused = launch.explainLaunch(e);
  }
  check("a wallet the pool does not pay cannot claim", !!refused, refused ?? "it went through");

  current = A0;
  const w0 = await bal(zeroAddress, A0);
  const rc = await trade.settle(await launch.claimFees(A0, poolA.key.hooks, a.got.poolId, A0));
  const paid = (await bal(zeroAddress, A0)) - w0 + rc.gasUsed * rc.effectiveGasPrice;
  check("claim to this wallet pays what was shown", paid >= owedA, `${formatEther(paid)} HYPE`);

  // 2. from the Fuel Tank: the hot wallet takes the first buy from the vault's tank, then launches
  if (!vault) {
    note("Fuel Tank launch", "no vault from the QORVA scenario, skipped");
  } else {
    current = A1;
    const buy = parseEther("0.3");
    const s0 = await publicClient.readContract({ address: vault, abi: sdk.qorvaVaultAbi, functionName: "getState" });
    await trade.settle(await trade.withdrawFuel(A1, vault, buy + gate.launchFee));
    const b = await fire(A1, "QEB", buy);
    check(
      "Fuel Tank launch: made by the hot wallet with its first buy",
      !!b.got && b.got.feeRecipient === A1 && b.got.firstBuyIn === buy,
      b.got?.token,
    );
    current = A2;
    const poolB = await trade.readPool(b.got.token);
    const qb = await trade.quote(poolB, "buy", parseEther("1"));
    await trade.settle(
      await trade.swap({ account: A2, pool: poolB, side: "buy", amountIn: parseEther("1"), minOut: (qb * 90n) / 100n }),
    );
    const owedB = await launch.creatorClaimable(poolB.key.hooks, b.got.poolId);
    current = A1;
    await trade.settle(await launch.claimFees(A1, poolB.key.hooks, b.got.poolId, vault));
    const s1 = await publicClient.readContract({ address: vault, abi: sdk.qorvaVaultAbi, functionName: "getState" });
    check(
      "creator fees claimed straight into the vault",
      owedB > 0n && s1.hypeBalance - (s0.hypeBalance - buy - gate.launchFee) >= owedB,
      `+${formatEther(s1.hypeBalance - (s0.hypeBalance - buy - gate.launchFee))} HYPE in the vault`,
    );
  }

  // 3. fees to the holders, no first buy
  const c = await fire(A0, "QEC", 0n, "holders");
  check(
    "holders route: the token itself takes the creator fee",
    !!c.got && (c.got.feeRecipient === launch.HOLDERS || c.got.feeRecipient === c.got.token),
    c.got?.feeRecipient,
  );
});

// ---------------------------------------------------------------- Bridge (HyperEVM side)
await scenario("Bridge: Elysium's own bridge on HyperEVM", async () => {
  current = A0;
  const c = await bridge.checkCanonical();
  check("the bridge leads to chain 99901 and is open", c.ok, c.why ?? "");
  check("a plain test wallet has no code on HyperEVM", (await bridge.hasCodeOnHyperEvm(A0)) === false);
  const bridgeAddr = "0x503D572157113fAaaD4DbeD2647Bb10b949216B6";
  const b0 = await hyperRead.getBalance({ address: bridgeAddr });
  const h1 = await bridge.depositToWallet(A0, parseEther("0.3"));
  const r1 = await hyperRead.waitForTransactionReceipt({ hash: h1 });
  const b1 = await hyperRead.getBalance({ address: bridgeAddr });
  check(
    "deposit to this wallet: 0.3 HYPE locked in the bridge",
    r1.status === "success" && b1 - b0 === parseEther("0.3"),
    formatEther(b1 - b0),
  );
  const target = vault ?? "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65";
  const extra = await bridge.vaultDepositExtra();
  const h2 = await bridge.depositToVault(A0, target, parseEther("0.3"));
  const r2 = await hyperRead.waitForTransactionReceipt({ hash: h2 });
  const b2 = await hyperRead.getBalance({ address: bridgeAddr });
  check(
    "deposit straight into the vault: ticket accepted, amount + fees locked",
    r2.status === "success" && b2 - b1 >= parseEther("0.3"),
    `status ${r2.status}, locked ${formatEther(b2 - b1)}, fee budget ${formatEther(extra.total)} (maxFeePerGas ${extra.maxFeePerGas})`,
  );

  const outbox = "0xeC6B106DfA14428FE5Eec2a4065a7be599f02728";
  const dest = "0xE04D8584BdD460337805aBa6A4692E6837658834";
  const spentAbi = parseAbi(["function isSpent(uint256) view returns (bool)"]);
  const already = await hyperRead.readContract({
    address: outbox,
    abi: spentAbi,
    functionName: "isSpent",
    args: [7366n],
  });
  if (already) {
    note("claim of withdrawal 7366", "already claimed on mainnet before this fork, nothing to test");
  } else {
    const d0 = await hyperRead.getBalance({ address: dest });
    const hc = await bridge.claim(A0, "7366");
    const rc = await hyperRead.waitForTransactionReceipt({ hash: hc });
    const d1 = await hyperRead.getBalance({ address: dest });
    const spent = await hyperRead.readContract({
      address: outbox,
      abi: spentAbi,
      functionName: "isSpent",
      args: [7366n],
    });
    check(
      "claim (sent by our test wallet) pays the withdrawal's owner",
      rc.status === "success" && spent && d1 - d0 > 0n,
      `+${formatEther(d1 - d0)} HYPE to ${dest.slice(0, 8)}…`,
    );
  }

  note(
    "standard withdrawal from Elysium",
    "not testable on anvil (no Arbitrum ArbSys precompile); proven with eth_call on the real chain",
  );
});

const pass = results.filter((r) => r.ok === true).length;
const fail = results.filter((r) => r.ok === false).length;
const notes = results.filter((r) => r.ok === null).length;
console.log(`\n${pass} passed, ${fail} failed, ${notes} notes, ${Math.round((Date.now() - t0) / 1000)} s`);
stopForks();
process.exit(fail ? 1 : 0);
