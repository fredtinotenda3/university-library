// One-off: point migrations/meta/0001_snapshot.json at YOUR 0000 snapshot so a
// later `drizzle-kit generate` diffs from the right parent.  node scripts/relink-snapshot.mjs
import fs from "node:fs";
const base = JSON.parse(fs.readFileSync("migrations/meta/0000_snapshot.json", "utf8"));
const p = "migrations/meta/0001_snapshot.json";
const snap = JSON.parse(fs.readFileSync(p, "utf8"));
snap.prevId = base.id;
fs.writeFileSync(p, JSON.stringify(snap, null, 2) + "\n");
console.log("0001 snapshot now follows 0000 (" + base.id + ")");
