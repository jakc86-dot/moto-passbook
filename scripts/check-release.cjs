const fs = require("node:fs");
const path = require("node:path");
const { parseEnv } = require("node:util");
const root = path.join(__dirname, "..");
const env = { ...process.env };
for (const name of [".env", ".env.local"]) {
  const file = path.join(root, name);
  if (fs.existsSync(file)) Object.assign(env, parseEnv(fs.readFileSync(file, "utf8")));
}
const missing = [];
for (const key of ["EXPO_PUBLIC_HANDOVER_API_URL", "EXPO_PUBLIC_PRIVACY_URL"]) {
  try {
    const url = new URL(env[key]);
    if (url.protocol !== "https:" || ["localhost", "127.0.0.1"].includes(url.hostname)) missing.push(key);
  } catch { missing.push(key); }
}
if (!env.EXPO_PUBLIC_OPERATOR_NAME?.trim()) missing.push("EXPO_PUBLIC_OPERATOR_NAME");
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.EXPO_PUBLIC_CONTACT_EMAIL ?? "")) missing.push("EXPO_PUBLIC_CONTACT_EMAIL");
if (missing.length) {
  console.error(`Release configuration required: ${missing.join(", ")}`);
  process.exitCode = 1;
} else console.log("Release configuration is present. Verify live endpoints and Play Console declarations before submission.");
