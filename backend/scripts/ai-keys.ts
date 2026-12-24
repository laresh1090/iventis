/**
 * The team's tool for Ivy's AI keys. Run from backend/:
 *
 *   npm run ai:keys -- providers                     the ten providers and where to get keys
 *   npm run ai:keys -- list                          keys in the order Ivy tries them
 *   npm run ai:keys -- add <provider> <model> <free|paid> [--label "..."] [--timeout 20] [--price-in 25] [--price-out 125] [--base-url https://...]
 *                                                    the key itself is asked for (typed or piped in), never put on the command line
 *   npm run ai:keys -- test <id|all>                 ask the key(s) a tiny question
 *   npm run ai:keys -- move <id> <position>          change the order within the key's tier
 *   npm run ai:keys -- disable <id> | enable <id> | unbench <id> | remove <id>
 *   npm run ai:keys -- pause [reason] | resume       the off switch for all of Ivy's writing
 *   npm run ai:keys -- cap <dollars|none>            most the paid keys may spend per day (UTC)
 *   npm run ai:keys -- plan <workspace-slug> <free|paid> [monthly-limit]
 *   npm run ai:keys -- usage [days]                  answers, failures, tokens and cost per key
 *
 * Prices are US cents per million tokens (input and output), from the
 * provider's price page; free-tier keys are 0.
 */
import { createInterface } from "node:readline/promises";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/client.ts";
import { workspace, workspaceAi } from "../src/db/schema/index.ts";
import { PROVIDERS, PROVIDER_IDS } from "../src/ai/providers.ts";
import { addKey, listKeys, moveKey, removeKey, setEnabled, testKey, unbench, usageSince } from "../src/ai/keys.ts";
import { getControls, paidSpendToday, setControls, FREE_MONTHLY, PAID_MONTHLY } from "../src/ai/allowance.ts";

const [command, ...rest] = process.argv.slice(2);

function flag(name: string): string | undefined {
  const i = rest.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const value = rest[i + 1];
  rest.splice(i, 2);
  return value;
}

async function readKey(): Promise<string> {
  if (!process.stdin.isTTY) {
    let data = "";
    for await (const chunk of process.stdin) data += chunk;
    return data.trim();
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("Paste the API key and press Enter: ");
  rl.close();
  return answer.trim();
}

const dollars = (micro: number) => `$${(micro / 1_000_000).toFixed(4)}`;

async function main() {
  switch (command) {
    case "providers": {
      for (const id of PROVIDER_IDS) console.log(`${id.padEnd(11)} ${PROVIDERS[id].name.padEnd(20)} keys: ${PROVIDERS[id].keysAt}`);
      return;
    }
    case "list": {
      const keys = await listKeys();
      const controls = await getControls();
      if (controls.paused) console.log(`IVY IS PAUSED${controls.pausedReason ? `: ${controls.pausedReason}` : ""}\n`);
      if (!keys.length) return console.log("No keys yet. Add one with: npm run ai:keys -- add <provider> <model> <free|paid>");
      const now = new Date();
      for (const k of keys) {
        const bench = k.benchedUntil && k.benchedUntil > now ? ` BENCHED until ${k.benchedUntil.toISOString().slice(11, 16)} UTC (${k.benchReason})` : "";
        console.log(
          `${k.tier} #${k.position}  ${k.id}  ${k.provider}/${k.model}  …${k.keyLast4}  ${k.timeoutMs / 1000}s${k.enabled ? "" : "  DISABLED"}${bench}${k.label ? `  "${k.label}"` : ""}`,
        );
        if (k.lastErrorAt) console.log(`        last error ${k.lastErrorAt.toISOString().slice(0, 16)}: ${k.lastError}`);
      }
      const cap = controls.dailyPaidCapMicroUsd;
      console.log(`\nPaid spend today: ${dollars(await paidSpendToday())}${cap ? ` of a ${dollars(cap)} cap` : " (no cap)"}`);
      return;
    }
    case "add": {
      const label = flag("label");
      const timeout = flag("timeout");
      const priceIn = flag("price-in");
      const priceOut = flag("price-out");
      const baseUrl = flag("base-url");
      const [provider, model, tier] = rest;
      if (!provider || !model || !tier) throw new Error("Usage: add <provider> <model> <free|paid> [--label ...] [--timeout seconds] [--price-in cents] [--price-out cents] [--base-url url]");
      const apiKey = await readKey();
      const id = await addKey({
        provider,
        model,
        tier: tier as "free" | "paid",
        apiKey,
        label: label ?? null,
        baseUrl: baseUrl ?? null,
        timeoutMs: timeout ? Number(timeout) * 1000 : undefined,
        priceInCents: priceIn ? Number(priceIn) : undefined,
        priceOutCents: priceOut ? Number(priceOut) : undefined,
      });
      console.log(`Added ${id}. Testing it...`);
      const result = await testKey(id);
      console.log(result.ok ? `Works (${result.ms} ms): ${result.detail}` : `Didn't work: ${result.detail}\nThe key is saved; fix and test again, or remove it.`);
      return;
    }
    case "test": {
      const target = rest[0];
      if (!target) throw new Error("Usage: test <id|all>");
      const ids = target === "all" ? (await listKeys()).map((k) => k.id) : [target];
      for (const id of ids) {
        const r = await testKey(id);
        console.log(`${id}  ${r.ok ? "OK  " : "FAIL"}  ${r.ms} ms  ${r.detail}`);
      }
      return;
    }
    case "move":
      await moveKey(rest[0]!, Number(rest[1]));
      return console.log("Moved.");
    case "disable":
      await setEnabled(rest[0]!, false);
      return console.log("Disabled: Ivy won't use it until you enable it again.");
    case "enable":
      await setEnabled(rest[0]!, true);
      return console.log("Enabled.");
    case "unbench":
      await unbench(rest[0]!);
      return console.log("Off the bench.");
    case "remove":
      await removeKey(rest[0]!);
      return console.log("Removed.");
    case "pause":
      await setControls({ paused: true, pausedReason: rest.join(" ") || null });
      return console.log("Ivy's writing is paused. Organisers still see all of Ivy's numbers, just not the written notes; nothing else changes.");
    case "resume":
      await setControls({ paused: false, pausedReason: null });
      return console.log("Ivy's writing is back on.");
    case "cap": {
      const v = rest[0];
      if (!v) throw new Error("Usage: cap <dollars|none>");
      await setControls({ dailyPaidCapMicroUsd: v === "none" ? null : Math.round(Number(v) * 1_000_000) });
      return console.log(v === "none" ? "No daily cap on paid keys." : `Paid keys may spend up to $${Number(v).toFixed(2)} a day (UTC).`);
    }
    case "plan": {
      const [slug, plan, limit] = rest;
      if (!slug || (plan !== "free" && plan !== "paid")) throw new Error("Usage: plan <workspace-slug> <free|paid> [monthly-limit]");
      const [ws] = await db.select({ id: workspace.id }).from(workspace).where(eq(workspace.slug, slug));
      if (!ws) throw new Error(`No workspace with the slug "${slug}"`);
      const monthlyLimit = limit ? Number(limit) : null;
      await db
        .insert(workspaceAi)
        .values({ workspaceId: ws.id, plan, monthlyLimit })
        .onConflictDoUpdate({ target: workspaceAi.workspaceId, set: { plan, monthlyLimit } });
      return console.log(`${slug} is on the ${plan} plan: ${monthlyLimit ?? (plan === "paid" ? PAID_MONTHLY : FREE_MONTHLY)} Ivy requests a month.`);
    }
    case "usage": {
      const days = Number(rest[0] ?? 7);
      const rows = await usageSince(new Date(Date.now() - days * 86400_000));
      if (!rows.length) return console.log(`Nothing in the last ${days} days.`);
      for (const r of rows) {
        console.log(
          `${(r.provider ?? "(none answered)").padEnd(11)} ${(r.model ?? "").padEnd(28)} ${(r.tier ?? "").padEnd(5)} ${r.status.padEnd(12)} ${String(r.calls).padStart(5)} calls  ${r.inputTokens + r.outputTokens} tokens  ${dollars(r.costMicroUsd)}  avg ${r.avgMs} ms`,
        );
      }
      return;
    }
    default:
      console.log("Commands: providers, list, add, test, move, disable, enable, unbench, remove, pause, resume, cap, plan, usage (see the top of scripts/ai-keys.ts)");
  }
}

// Close the database connections, then let Node leave by itself once the last socket has
// closed: calling process.exit() while one is still closing crashes Node on Windows.
let code = 0;
try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  code = 1;
}
await pool.end();
process.exitCode = code;
