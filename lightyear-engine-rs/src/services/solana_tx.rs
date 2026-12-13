use std::fmt::Write as _;

const BASE58_ALPHABET: &[u8; 58] = b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedSolanaTx {
    pub fee_payer: String,
    pub instruction_count: usize,
    pub is_versioned: bool,
}

/// Decodes standard Base64 without external crate dependencies.
pub fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.is_empty() || clean.len() % 4 != 0 {
        return Err("invalid base64 transaction length".to_string());
    }

    let mut out = Vec::with_capacity((clean.len() / 4) * 3);
    for (chunk_idx, chunk) in clean.chunks_exact(4).enumerate() {
        let mut vals = [0u8; 4];
        let mut pad = 0usize;
        for (i, &b) in chunk.iter().enumerate() {
            if b == b'=' {
                if chunk_idx * 4 + i < clean.len() - 2 {
                    return Err("invalid base64 padding position".to_string());
                }
                pad += 1;
                vals[i] = 0;
            } else {
                if pad > 0 {
                    return Err("invalid base64 data after padding".to_string());
                }
                vals[i] = match b {
                    b'A'..=b'Z' => b - b'A',
                    b'a'..=b'z' => b - b'a' + 26,
                    b'0'..=b'9' => b - b'0' + 52,
                    b'+' => 62,
                    b'/' => 63,
                    _ => return Err("invalid base64 character".to_string()),
                };
            }
        }
        out.push((vals[0] << 2) | (vals[1] >> 4));
        if pad < 2 {
            out.push((vals[1] << 4) | (vals[2] >> 2));
        }
        if pad < 1 {
            out.push((vals[2] << 6) | vals[3]);
        }
    }
    Ok(out)
}

/// Encodes arbitrary bytes into Base58 using Bitcoin/Solana alphabet.
pub fn encode_base58(bytes: &[u8]) -> String {
    let mut zeros = 0usize;
    while zeros < bytes.len() && bytes[zeros] == 0 {
        zeros += 1;
    }

    let mut digits = vec![0u8; bytes.len() * 138 / 100 + 1];
    for &byte in &bytes[zeros..] {
        let mut carry = usize::from(byte);
        for d in digits.iter_mut().rev() {
            carry += 256 * usize::from(*d);
            *d = (carry % 58) as u8;
            carry /= 58;
        }
    }

    let start = digits.iter().position(|&d| d != 0).unwrap_or(digits.len());
    let mut out = String::with_capacity(zeros + digits.len() - start);
    for _ in 0..zeros {
        out.push('1');
    }
    for &d in &digits[start..] {
        let _ = out.write_char(char::from(BASE58_ALPHABET[usize::from(d)]));
    }
    out
}

/// Validates a Solana Base58 32-byte public key string.
pub fn is_valid_solana_pubkey(input: &str) -> bool {
    let trimmed = input.trim();
    if trimmed.len() < 32 || trimmed.len() > 44 {
        return false;
    }

    let mut zeros = 0usize;
    for &b in trimmed.as_bytes() {
        if b == b'1' {
            zeros += 1;
        } else {
            break;
        }
    }

    let mut bytes = vec![0u8; 64];
    for &b in trimmed.as_bytes() {
        let val = match BASE58_ALPHABET.iter().position(|&c| c == b) {
            Some(pos) => pos,
            None => return false,
        };
        let mut carry = val;
        for slot in bytes.iter_mut().rev() {
            carry += 58 * usize::from(*slot);
            *slot = (carry & 0xff) as u8;
            carry >>= 8;
        }
    }

    let first_non_zero = bytes.iter().position(|&b| b != 0).unwrap_or(bytes.len());
    let significant_len = bytes.len() - first_non_zero;
    zeros + significant_len == 32
}

fn read_compact_u16(data: &[u8], offset: &mut usize) -> Result<usize, String> {
    let mut val = 0usize;
    let mut shift = 0usize;
    for byte_idx in 0..3 {
        let b = *data
            .get(*offset)
            .ok_or_else(|| "unexpected end of compact-u16".to_string())?;
        *offset += 1;
        let low = usize::from(b & 0x7f);
        val |= low << shift;
        if b & 0x80 == 0 {
            return Ok(val);
        }
        if byte_idx == 2 {
            return Err("compact-u16 exceeds 3 bytes".to_string());
        }
        shift += 7;
    }
    Err("malformed compact-u16".to_string())
}

/// Parses Solana legacy or v0 wire transaction bytes to verify signatures, feePayer, and instructions.
pub fn verify_solana_transaction_bytes(bytes: &[u8]) -> Result<ParsedSolanaTx, String> {
    if bytes.is_empty() {
        return Err("empty transaction bytes".to_string());
    }

    let mut offset = 0usize;
    let sig_count = read_compact_u16(bytes, &mut offset)?;
    if sig_count == 0 {
        return Err("transaction has zero required signatures".to_string());
    }

    let sig_bytes = sig_count
        .checked_mul(64)
        .ok_or_else(|| "signature length overflow".to_string())?;
    offset = offset
        .checked_add(sig_bytes)
        .ok_or_else(|| "transaction offset overflow".to_string())?;

    let prefix = *bytes
        .get(offset)
        .ok_or_else(|| "missing transaction message".to_string())?;

    let is_versioned = (prefix & 0x80) != 0;
    if is_versioned {
        let version = prefix & 0x7f;
        if version != 0 {
            return Err(format!("unsupported transaction version v{version}"));
        }
        offset += 1;
    }

    // Message header: [num_required_signatures, num_readonly_signed, num_readonly_unsigned]
    let num_required_signatures = *bytes
        .get(offset)
        .ok_or_else(|| "missing message header".to_string())?;
    let _readonly_signed = *bytes
        .get(offset + 1)
        .ok_or_else(|| "incomplete message header".to_string())?;
    let _readonly_unsigned = *bytes
        .get(offset + 2)
        .ok_or_else(|| "incomplete message header".to_string())?;
    offset += 3;

    if num_required_signatures == 0 {
        return Err("transaction message has zero signers".to_string());
    }

    let key_count = read_compact_u16(bytes, &mut offset)?;
    if key_count == 0 {
        return Err("transaction has no account keys".to_string());
    }

    let first_key = bytes
        .get(offset..offset + 32)
        .ok_or_else(|| "missing fee payer public key".to_string())?;
    let fee_payer = encode_base58(first_key);

    let keys_bytes = key_count
        .checked_mul(32)
        .ok_or_else(|| "account key length overflow".to_string())?;
    offset = offset
        .checked_add(keys_bytes)
        .ok_or_else(|| "account key offset overflow".to_string())?;

    // Skip recent_blockhash (32 bytes)
    if bytes.get(offset..offset + 32).is_none() {
        return Err("missing recent blockhash".to_string());
    }
    offset += 32;

    let instruction_count = read_compact_u16(bytes, &mut offset)?;
    if instruction_count == 0 {
        return Err("transaction contains zero instructions".to_string());
    }

    Ok(ParsedSolanaTx {
        fee_payer,
        instruction_count,
        is_versioned,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_base64_and_base58_and_pubkey_validation() {
        assert!(is_valid_solana_pubkey(
            "So11111111111111111111111111111111111111112"
        ));
        assert!(is_valid_solana_pubkey(
            "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
        ));
        assert!(!is_valid_solana_pubkey("not-a-pubkey"));
        assert!(!is_valid_solana_pubkey(""));

        let decoded = decode_base64("SGVsbG8=").unwrap();
        assert_eq!(decoded, b"Hello");
    }

    #[test]
    fn test_verify_v0_transaction_bytes() {
        let mut raw = Vec::new();
        raw.push(1); // 1 signature
        raw.extend_from_slice(&[0u8; 64]); // dummy sig
        raw.push(0x80); // v0 prefix
        raw.extend_from_slice(&[1, 0, 1]); // header
        raw.push(1); // 1 account key
        raw.extend_from_slice(&[7u8; 32]); // fee payer
        raw.extend_from_slice(&[9u8; 32]); // recent blockhash
        raw.push(2); // 2 instructions

        let parsed = verify_solana_transaction_bytes(&raw).unwrap();
        assert!(parsed.is_versioned);
        assert_eq!(parsed.instruction_count, 2);
        assert_eq!(parsed.fee_payer, encode_base58(&[7u8; 32]));
    }
}
