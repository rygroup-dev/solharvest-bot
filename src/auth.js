import fs from "node:fs";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { config } from "./config.js";
import { SolHarvestClient } from "./solharvestClient.js";

export async function refreshSolHarvestAuth(client = new SolHarvestClient()) {
  const keypair = keypairFromSecret(config.solanaPrivateKey);
  const wallet = bs58.encode(keypair.publicKey);
  const nonceResponse = await client.nonceForWallet(wallet);
  const message = nonceResponse.message || `Sign this message to login to SolHarvest.\nNonce: ${nonceResponse.nonce}`;
  const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(message), keypair.secretKey));
  const body = { wallet, signature, nonce: nonceResponse.nonce };
  if (config.referrer) body.referrer = config.referrer;

  const result = await client.connect(body);
  if (!result.token) throw new Error("Auth connect succeeded without token");
  client.setToken(result.token);
  persistEnvValue("SOLHARVEST_TOKEN", result.token);
  return { wallet, user: result.user, token: result.token };
}

export function isTokenExpiring(token, windowSeconds = 1800) {
  const payload = decodeJwtPayload(token);
  if (!payload?.exp) return true;
  return payload.exp * 1000 - Date.now() <= windowSeconds * 1000;
}

export function tokenExpiry(token) {
  const payload = decodeJwtPayload(token);
  return payload?.exp ? new Date(payload.exp * 1000).toISOString() : null;
}

export function keypairFromSecret(secret) {
  if (!secret) throw new Error("SOLANA_PRIVATE_KEY is empty");
  let bytes;
  const trimmed = secret.trim();
  if (trimmed.startsWith("[")) {
    bytes = Uint8Array.from(JSON.parse(trimmed));
  } else {
    bytes = bs58.decode(trimmed);
  }

  if (bytes.length === 64) return nacl.sign.keyPair.fromSecretKey(bytes);
  if (bytes.length === 32) return nacl.sign.keyPair.fromSeed(bytes);
  throw new Error(`Unsupported Solana private key length: ${bytes.length}`);
}

function decodeJwtPayload(token) {
  try {
    const payload = token?.split(".")?.[1];
    if (!payload) return null;
    return JSON.parse(Buffer.from(payload.replaceAll("-", "+").replaceAll("_", "/"), "base64").toString("utf8"));
  } catch {
    return null;
  }
}

function persistEnvValue(key, value) {
  const file = ".env";
  const line = `${key}=${value}`;
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const next = current.match(new RegExp(`^${key}=`, "m"))
    ? current.replace(new RegExp(`^${key}=.*$`, "m"), line)
    : `${current.replace(/\n?$/, "\n")}${line}\n`;
  fs.writeFileSync(file, next, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}
