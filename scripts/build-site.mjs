import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();
const output = resolve(root, "dist");

const requiredFiles = ["index.html", "sitemap.xml"];

for (const file of requiredFiles) {
  const content = await readFile(resolve(root, file), "utf8");
  if (!content.trim()) throw new Error(`Required site file is empty: ${file}`);
  if (file === "index.html") {
    if (!/<html[\\s>]/i.test(content) || !/<\\/html>/i.test(content)) {
      throw new Error("index.html does not contain a complete HTML document");
    }
    if (!/<title[\\s>]/i.test(content)) {
      throw new Error("index.html is missing its title element");
    }
  }
  if (file === "sitemap.xml" && !/<urlset[\\s>]/i.test(content)) {
    throw new Error("sitemap.xml does not contain a valid urlset root");
  }
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

for (const file of requiredFiles) {
  await cp(resolve(root, file), resolve(output, file));
}

console.log("Site validation passed.");
console.log("Isolated public files copied to dist/: index.html, sitemap.xml.");
