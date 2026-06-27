import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
  getAccount,
  getAssociatedTokenAddress,
  getMint
} from "@solana/spl-token";
import bs58 from "bs58";
import { config } from "./config.js";

export class SolanaWallet {
  constructor(options = {}) {
    this.connection = new Connection(options.rpcUrl || config.solanaRpcUrl, "confirmed");
    this.keypair = keypairFromSecret(options.privateKey || config.solanaPrivateKey);
    this.mint = new PublicKey(options.mint || config.harvestMint);
    this.poolWallet = new PublicKey(options.poolWallet || config.poolWallet);
  }

  publicKey() {
    return this.keypair.publicKey.toBase58();
  }

  async tokenProgramId() {
    const account = await this.connection.getAccountInfo(this.mint);
    if (!account) throw new Error("HARVEST mint account not found");
    return account.owner;
  }

  async tokenBalance() {
    const programId = await this.tokenProgramId();
    const ata = await getAssociatedTokenAddress(this.mint, this.keypair.publicKey, false, programId);
    try {
      const balance = await this.connection.getTokenAccountBalance(ata);
      return balance.value.uiAmount || 0;
    } catch {
      return 0;
    }
  }

  async depositToPool(amount) {
    assertPositiveAmount(amount);
    const programId = await this.tokenProgramId();
    const mintInfo = await getMint(this.connection, this.mint, "confirmed", programId);
    const sourceAta = await getAssociatedTokenAddress(this.mint, this.keypair.publicKey, false, programId);
    const poolAta = await getAssociatedTokenAddress(this.mint, this.poolWallet, false, programId);
    const rawAmount = BigInt(Math.round(Number(amount) * 10 ** mintInfo.decimals));

    await getAccount(this.connection, sourceAta, "confirmed", programId);
    const tx = new Transaction();
    try {
      await getAccount(this.connection, poolAta, "confirmed", programId);
    } catch {
      tx.add(createAssociatedTokenAccountInstruction(
        this.keypair.publicKey,
        poolAta,
        this.poolWallet,
        this.mint,
        programId
      ));
    }

    tx.add(createTransferInstruction(sourceAta, poolAta, this.keypair.publicKey, rawAmount, [], programId));
    return sendAndConfirmTransaction(this.connection, tx, [this.keypair], { commitment: "confirmed" });
  }
}

export function keypairFromSecret(secret) {
  if (!secret) throw new Error("SOLANA_PRIVATE_KEY is empty");
  const trimmed = secret.trim();
  const bytes = trimmed.startsWith("[") ? Uint8Array.from(JSON.parse(trimmed)) : bs58.decode(trimmed);
  if (bytes.length === 64) return Keypair.fromSecretKey(bytes);
  if (bytes.length === 32) return Keypair.fromSeed(bytes);
  throw new Error(`Unsupported Solana private key length: ${bytes.length}`);
}

function assertPositiveAmount(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new Error("Amount must be a positive number");
}
