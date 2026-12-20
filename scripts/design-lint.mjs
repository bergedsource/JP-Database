#!/usr/bin/env node
// Checks the "(enforced)" rules in DESIGN.md. Usage: node scripts/design-lint.mjs <folder> [more folders]
// Exits 1 and lists file:line problems if any rule is broken. Fix the code, not this script.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const folders = process.argv.slice(2);
if (folders.length === 0) {
  console.error("Usage: node scripts/design-lint.mjs <folder> [more folders]");
  process.exit(1);
}

const SPACING_OK = new Set(["0", "1", "2", "3", "4", "6", "8", "12", "px", "auto"]);
const SIZE_OK_FOR_TAP = new Set(["11"]); // 44px tap targets (h-11, size-11, min-h-11)
const rules = [
  { name: "middle dot (use layout, not symbols)", re: /\u00B7/ },
  { name: "typed arrow (use a Lucide icon)", re: /[\u2190-\u21FF\u27F5-\u27FF\u2794\u279C\u27A1]/ },
  { name: "emoji (use a Lucide icon or words)", re: /\p{Extended_Pictographic}/u },
  { name: "text size outside the 4-size scale", re: /\btext-(xs|lg|2xl|3xl|4xl|5xl|6xl|7xl|8xl|9xl)\b/ },
  { name: "arbitrary text size", re: /\btext-\[\d/ },
  { name: "font weight outside 400/600/700", re: /\bfont-(thin|extralight|light|medium|extrabold|black)\b/ },
  { name: "arbitrary spacing or radius value", re: /\b(-?(p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)|rounded(-[a-z]+)?)-\[/ },
  { name: "hard-coded colour in a class (use theme tokens)", re: /\b(bg|text|border|ring|fill|stroke|outline)-\[#/ },
  { name: "off-palette colour (purple/violet/indigo/fuchsia/pink)", re: /\b(purple|violet|indigo|fuchsia|pink)(-\d{2,3})?\b/ },
  { name: "gradient (colour must mean something)", re: /\b(bg-gradient-|bg-linear-|bg-radial|bg-conic|linear-gradient|radial-gradient|conic-gradient)/ },
  { name: "looping animation", re: /\binfinite\b|\banimate-(spin|ping|pulse|bounce)\b/ },
  { name: "blur effect", re: /\b(backdrop-)?blur(-\w+)?\b|blur\(/ },
  { name: "second icon set (Lucide only)", re: /from\s+["'](react-icons|@heroicons|@tabler|@phosphor-icons|phosphor-react|@radix-ui\/react-icons|react-feather)/ },
];

const files = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx|ts|css|mdx)$/.test(name)) files.push(p);
  }
}
for (const f of folders) statSync(f).isDirectory() ? walk(f) : files.push(f);

const problems = [];
for (const file of files) {
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return; // comments may explain rules
    if (line.includes("design-lint-ignore")) return;
    for (const r of rules) if (r.re.test(line)) problems.push(`${relative(process.cwd(), file)}:${i + 1}  ${r.name}`);
    // Spacing steps: 0 4 8 12 16 24 32 48px only.
    for (const m of line.matchAll(/(?<![\w-])-?(p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)-(\d+(?:\.\d+)?|px)(?![\w.])/g)) {
      if (!SPACING_OK.has(m[2])) problems.push(`${relative(process.cwd(), file)}:${i + 1}  spacing "${m[0]}" is off the 0/4/8/12/16/24/32/48px scale`);
    }
    for (const m of line.matchAll(/(?<![\w-])(h|w|size|min-h|min-w)-(\d+(?:\.\d+)?)(?![\w.])/g)) {
      if (!SPACING_OK.has(m[2]) && !SIZE_OK_FOR_TAP.has(m[2]) && !["5", "10", "16", "20", "24"].includes(m[2]))
        problems.push(`${relative(process.cwd(), file)}:${i + 1}  size "${m[0]}" is off the scale`);
    }
  });
}

if (problems.length) {
  console.error(`design-lint: ${problems.length} problem(s)\n` + problems.join("\n"));
  process.exit(1);
}
console.log(`design-lint: OK (${files.length} files)`);
