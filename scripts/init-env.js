import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const template = readFileSync(".env-min.example", "utf8");
const config = template.replace(/^KENER_SECRET_KEY=.*$/m, `KENER_SECRET_KEY=${randomBytes(32).toString("hex")}`);
if (config === template) throw new Error("Missing KENER_SECRET_KEY in .env-min.example");

try {
  writeFileSync(".env", config, { flag: "wx", mode: 0o600 });
  console.log("Created .env with a random KENER_SECRET_KEY.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.error("Kept the existing .env. Check that KENER_SECRET_KEY is unique and random before starting Kener.");
  process.exitCode = 1;
}
