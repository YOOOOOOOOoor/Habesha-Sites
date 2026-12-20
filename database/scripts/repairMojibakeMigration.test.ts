import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const read = () => readFile(new URL("../migrations/0092_repair_mojibake_text.sql", import.meta.url), "utf8");

/** The replacement pairs exactly as the migration lists them, applied in the same order. */
async function repairFromMigration() {
  const sql = await read();
  // Entries are 'text' or E'text' with \uXXXX escapes for the invisible control characters.
  const literal = (escaped: string | undefined, body: string) => {
    const text = body.replaceAll("''", "'");
    return escaped ? text.replace(/\\u([0-9a-f]{4})/gu, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))).replaceAll("\\\\", "\\") : text;
  };
  const pairs = [...sql.matchAll(/\[(E?)'((?:[^']|'')*)', (E?)'((?:[^']|'')*)'\]/gu)].map((match) => [literal(match[1], match[2]!), literal(match[3], match[4]!)] as const);
  return { pairs, repair: (value: string) => pairs.reduce((text, [bad, good]) => text.replaceAll(bad, good), value) };
}

/** What happens when UTF-8 bytes are read as Windows-1252: the bug being repaired. */
function garble(text: string) {
  const cp1252 = new Map([[0x80, 0x20ac], [0x82, 0x201a], [0x83, 0x192], [0x84, 0x201e], [0x85, 0x2026], [0x86, 0x2020], [0x87, 0x2021], [0x88, 0x2c6], [0x89, 0x2030], [0x8a, 0x160], [0x8b, 0x2039], [0x8c, 0x152], [0x8e, 0x17d], [0x91, 0x2018], [0x92, 0x2019], [0x93, 0x201c], [0x94, 0x201d], [0x95, 0x2022], [0x96, 0x2013], [0x97, 0x2014], [0x98, 0x2dc], [0x99, 0x2122], [0x9a, 0x161], [0x9b, 0x203a], [0x9c, 0x153], [0x9e, 0x17e], [0x9f, 0x178]]);
  return [...Buffer.from(text, "utf8")].map((byte) => String.fromCodePoint(cp1252.get(byte) ?? byte)).join("");
}

test("0092 turns the garbled template text back into what was written", async () => {
  const { repair, pairs } = await repairFromMigration();
  assert.ok(pairs.length > 100);
  assert.equal(repair("See whatâ€™s brewing"), "See what’s brewing");
  assert.equal(repair("Find the cafÃ©"), "Find the café");
  assert.equal(repair("Tuesdayâ€“Thursday Â· 7â€”9"), "Tuesday–Thursday · 7—9");
  const written = "The café’s “first” cup… crème brûlée — Mon–Sat · 10% off • ½ price";
  assert.equal(repair(garble(written)), written, "every punctuation mark and accent the templates use comes back");
});

test("0092 leaves correct text alone, including Amharic", async () => {
  const { repair } = await repairFromMigration();
  for (const text of ["እንኳን ደህና መጡ", "ቡና — café’s “first” · ጣፋጭ", "Plain ASCII text", "Ünïcödé façade naïve résumé"]) assert.equal(repair(text), text);
});

test("0092 repairs drafts and template defaults only; published history stays immutable", async () => {
  const sql = await read();
  assert.deepEqual([...sql.matchAll(/^UPDATE (public\.\w+)/gmu)].map((match) => match[1]), ["public.platform_template_defaults", "public.website_drafts"]);
  assert.doesNotMatch(sql, /^UPDATE public\.(website_versions|website_publication_approval_requests)/mu);
  assert.doesNotMatch(sql, /DISABLE TRIGGER|ALTER TABLE|DROP TABLE|DELETE FROM|TRUNCATE/u);
  assert.match(sql, /CREATE FUNCTION pg_temp\.habesha_repair_mojibake/u);
  assert.match(sql, /DROP FUNCTION pg_temp\.habesha_repair_mojibake\(text\);\s*$/u);
});

const SOURCE_ROOTS = ["apps/api/src", "apps/web/src", "packages/contracts/src", "database/migrations"];
const SOURCE_FILE = /\.(ts|tsx|js|mjs|sql|css|json|html|md)$/u;
/** Files that mention the garbled sequences on purpose: this repair, its test and other guards. */
const ALLOWED = new Set(["database/migrations/0092_repair_mojibake_text.sql", "apps/web/src/features/websites/editorWorkspaceLayout.test.ts", "apps/web/src/templates/cafe/CafeWebsiteTemplate.test.tsx", "apps/web/src/features/templateStudio/textEncoding.test.tsx"]);

async function* walk(directory: string): AsyncGenerator<string> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (SOURCE_FILE.test(entry.name)) yield path;
  }
}

test("no source file contains text that was decoded with the wrong encoding", async () => {
  const offenders: string[] = [];
  for (const root of SOURCE_ROOTS) {
    for await (const path of walk(join(repoRoot, root))) {
      const name = relative(repoRoot, path).replaceAll("\\", "/");
      if (ALLOWED.has(name)) continue;
      const bytes = await readFile(path);
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { offenders.push(`${name}: not valid UTF-8`); continue; }
      const match = text.match(/â€[\u0080-\u203a\u2122]|Ã[\u0080-\u00bf]|Â[\u00a0-\u00bf]|\ufffd/u);
      if (match) offenders.push(`${name}: "${match[0]}"`);
    }
  }
  assert.deepEqual(offenders, [], "save these files as UTF-8 and retype the garbled characters");
});
