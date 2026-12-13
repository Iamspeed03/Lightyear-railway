import {
  getBase58Decoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
} from "@solana/kit";

export type Token = {
  symbol: string;
  name: string;
  mint: string;
  decimals: number;
};

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
export const JUP_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
export const ETH_MINT = "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs";
export const WBTC_MINT = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
export const BONK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
export const WIF_MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
export const JTO_MINT = "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL";
export const PYTH_MINT = "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3";
export const RAY_MINT = "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R";
export const RENDER_MINT = "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof";

export const SOL_FEE_RESERVE_LAMPORTS = 10_000_000n; // 0.01 SOL

export const TOKENS: Token[] = [
  { symbol: "USDC", name: "USD Coin", mint: USDC_MINT, decimals: 6 },
  { symbol: "SOL", name: "Solana", mint: SOL_MINT, decimals: 9 },
  { symbol: "USDT", name: "Tether USD", mint: USDT_MINT, decimals: 6 },
  { symbol: "JUP", name: "Jupiter", mint: JUP_MINT, decimals: 6 },
  { symbol: "ETH", name: "Wrapped Ether", mint: ETH_MINT, decimals: 8 },
  { symbol: "WBTC", name: "Wrapped Bitcoin", mint: WBTC_MINT, decimals: 8 },
  { symbol: "BONK", name: "Bonk", mint: BONK_MINT, decimals: 5 },
  { symbol: "WIF", name: "dogwifhat", mint: WIF_MINT, decimals: 6 },
  { symbol: "JTO", name: "Jito", mint: JTO_MINT, decimals: 9 },
  { symbol: "PYTH", name: "Pyth Network", mint: PYTH_MINT, decimals: 6 },
  { symbol: "RAY", name: "Raydium", mint: RAY_MINT, decimals: 6 },
  { symbol: "RENDER", name: "Render", mint: RENDER_MINT, decimals: 8 },
];

const txDecoder = getTransactionDecoder();
const compiledMsgDecoder = getCompiledTransactionMessageDecoder();
const base58Decoder = getBase58Decoder();

/**
 * Converts a decimal token string (e.g. "1.25") into integer atomic base units using exact string math.
 */
export function toAtomicUnits(amountStr: string, decimals: number): string | null {
  const clean = amountStr.replace(/,/g, "").trim();
  if (!clean || !/^\d*(\.\d*)?$/.test(clean) || clean === ".") return null;

  const [wholeRaw = "", fracRaw = ""] = clean.split(".");
  const whole = wholeRaw.replace(/^0+(?=\d)/, "") || "0";
  const frac = fracRaw.slice(0, decimals).padEnd(decimals, "0");
  const combined = `${whole}${frac}`.replace(/^0+(?=\d)/, "") || "0";
  if (combined === "0") return null;
  return combined;
}

/**
 * Formats integer atomic units into a plain decimal string (no thousand separators) for storage/inputs.
 */
export function fromAtomicPlain(rawStr: string, decimals: number, maxFraction = decimals): string {
  try {
    const value = BigInt((rawStr || "0").trim());
    if (value <= 0n) return "0";
    const base = 10n ** BigInt(decimals);
    const whole = value / base;
    const remainder = value % base;
    if (remainder === 0n || maxFraction <= 0) return whole.toString();
    const frac = remainder
      .toString()
      .padStart(decimals, "0")
      .slice(0, maxFraction)
      .replace(/0+$/, "");
    return frac ? `${whole.toString()}.${frac}` : whole.toString();
  } catch {
    return "0";
  }
}

/**
 * Formats integer atomic units with commas for display in UI cards and tables.
 */
export function fromAtomicDisplay(rawStr: string, decimals: number, maxFraction = 6): string {
  try {
    const value = BigInt((rawStr || "0").trim());
    const base = 10n ** BigInt(decimals);
    const whole = value / base;
    const remainder = value % base;
    if (remainder === 0n) return whole.toLocaleString("en-US");
    const frac = remainder
      .toString()
      .padStart(decimals, "0")
      .slice(0, maxFraction)
      .replace(/0+$/, "");
    return frac ? `${whole.toLocaleString("en-US")}.${frac}` : whole.toLocaleString("en-US");
  } catch {
    return "—";
  }
}

export function halfAtomicUnits(rawStr: string, decimals: number): string {
  try {
    const val = BigInt((rawStr || "0").trim());
    if (val <= 0n) return "0";
    return fromAtomicPlain((val / 2n).toString(), decimals, Math.min(decimals, 6));
  } catch {
    return "0";
  }
}

export function maxSpendableAmount(rawStr: string, symbol: string, decimals: number): string {
  try {
    const val = BigInt((rawStr || "0").trim());
    if (val <= 0n) return "0";
    if (symbol === "SOL") {
      const spendable = val > SOL_FEE_RESERVE_LAMPORTS ? val - SOL_FEE_RESERVE_LAMPORTS : 0n;
      return fromAtomicPlain(spendable.toString(), decimals, Math.min(decimals, 6));
    }
    return fromAtomicPlain(val.toString(), decimals, Math.min(decimals, 6));
  } catch {
    return "0";
  }
}

/**
 * Decodes a base64 transaction string safely in browser environments without relying on Node Buffer.
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = globalThis.atob(base64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Normalizes Privy's signAndSendTransaction signature result (Base58 string or Uint8Array) to a Base58 string.
 */
export function normalizeSignatureToBase58(sig: string | Uint8Array): string {
  if (typeof sig === "string") return sig.trim();
  return base58Decoder.decode(sig);
}

/**
 * Deserializes Solana legacy/v0 wire bytes using @solana/kit and checks feePayer & non-empty instructions.
 */
export function verifySolanaSwapTx(
  txBytes: Uint8Array,
  expectedWallet: string
): { feePayer: string; instructionCount: number } {
  const decodedTx = txDecoder.decode(txBytes);
  const compiled = compiledMsgDecoder.decode(decodedTx.messageBytes);
  const feePayer = compiled.staticAccounts[0];

  if (!feePayer) {
    throw new Error("Transaction message has no fee payer account.");
  }
  if (feePayer !== expectedWallet) {
    throw new Error("Transaction fee payer does not match your connected wallet.");
  }
  if (!("instructions" in compiled) || compiled.instructions.length === 0) {
    throw new Error("Transaction contains no executable instructions.");
  }

  return {
    feePayer,
    instructionCount: compiled.instructions.length,
  };
}
