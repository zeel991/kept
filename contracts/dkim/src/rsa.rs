//! RSA-2048 signature check (PKCS#1 v1.5, SHA-256, exponent 65537).
//!
//! Soroban has no host function for RSA, so the arithmetic runs in the contract. Verification
//! uses only public values, so nothing here needs to run in constant time.

/// Length of the modulus and of the signature.
pub const KEY_BYTES: usize = 256;
const LIMBS: usize = KEY_BYTES / 4;

/// Little-endian 32-bit limbs. Wasm multiplies 32 x 32 into 64 bits natively.
type Number = [u32; LIMBS];

/// The DER header that says "a SHA-256 digest follows".
const SHA256_PREFIX: [u8; 19] = [
    0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05,
    0x00, 0x04, 0x20,
];

/// Whether `signature` is the key holder's signature of `digest`.
pub fn verify(modulus: &[u8; KEY_BYTES], signature: &[u8; KEY_BYTES], digest: &[u8; 32]) -> bool {
    let n = from_be_bytes(modulus);
    let s = from_be_bytes(signature);
    let is_full_size_odd = n[0] & 1 == 1 && n[LIMBS - 1] >> 31 == 1;
    if !is_full_size_odd || !less(&s, &n) {
        return false;
    }
    power_65537(&s, &n) == from_be_bytes(&expected_block(digest))
}

/// The only padded block that a valid signature may decrypt to. Comparing the whole block avoids
/// the parsing mistakes behind forged-signature attacks such as Bleichenbacher's from 2006.
fn expected_block(digest: &[u8; 32]) -> [u8; KEY_BYTES] {
    const DIGEST_AT: usize = KEY_BYTES - 32;
    const PREFIX_AT: usize = DIGEST_AT - SHA256_PREFIX.len();
    let mut block = [0xff; KEY_BYTES];
    block[0] = 0x00;
    block[1] = 0x01;
    block[PREFIX_AT - 1] = 0x00;
    block[PREFIX_AT..DIGEST_AT].copy_from_slice(&SHA256_PREFIX);
    block[DIGEST_AT..].copy_from_slice(digest);
    block
}

/// `s^65537 mod n`, with Montgomery multiplication. `s` must be less than `n`.
fn power_65537(s: &Number, n: &Number) -> Number {
    let n_inverse = negative_inverse(n[0]);
    let mut x = to_montgomery(s, n);
    for _ in 0..16 {
        x = montgomery_multiply(&x, &x, n, n_inverse);
    }
    // `x` is in Montgomery form and `s` isn't, so this last step also converts the result back.
    montgomery_multiply(&x, s, n, n_inverse)
}

/// `s * 2^2048 mod n`, by doubling.
fn to_montgomery(s: &Number, n: &Number) -> Number {
    let mut x = *s;
    for _ in 0..KEY_BYTES * 8 {
        let mut carry = 0;
        for limb in x.iter_mut() {
            let next = *limb >> 31;
            *limb = (*limb << 1) | carry;
            carry = next;
        }
        if carry == 1 || !less(&x, n) {
            subtract(&mut x, n);
        }
    }
    x
}

/// `-n^-1 mod 2^32` by Newton's method. Each step doubles the number of correct bits.
fn negative_inverse(n: u32) -> u32 {
    let mut inverse = 1u32;
    for _ in 0..5 {
        inverse = inverse.wrapping_mul(2u32.wrapping_sub(n.wrapping_mul(inverse)));
    }
    inverse.wrapping_neg()
}

/// `a * b * 2^-2048 mod n`. None of the 64-bit sums can overflow: a product of two limbs plus two
/// more limbs is at most 2^64 - 1. The wrapping operations only skip the overflow checks.
fn montgomery_multiply(a: &Number, b: &Number, n: &Number, n_inverse: u32) -> Number {
    let mut t = [0u32; LIMBS];
    let mut top = 0u32;
    for &limb in a.iter() {
        let limb = limb as u64;
        let low = (t[0] as u64).wrapping_add(limb.wrapping_mul(b[0] as u64));
        let m = (low as u32).wrapping_mul(n_inverse) as u64;
        let reduced = (low as u32 as u64).wrapping_add(m.wrapping_mul(n[0] as u64));
        let (mut carry_a, mut carry_n) = (low >> 32, reduced >> 32);
        for j in 1..LIMBS {
            let sum = (t[j] as u64)
                .wrapping_add(limb.wrapping_mul(b[j] as u64))
                .wrapping_add(carry_a);
            carry_a = sum >> 32;
            let sum = (sum as u32 as u64)
                .wrapping_add(m.wrapping_mul(n[j] as u64))
                .wrapping_add(carry_n);
            carry_n = sum >> 32;
            t[j - 1] = sum as u32;
        }
        let sum = (top as u64).wrapping_add(carry_a).wrapping_add(carry_n);
        t[LIMBS - 1] = sum as u32;
        top = (sum >> 32) as u32;
    }
    if top != 0 || !less(&t, n) {
        subtract(&mut t, n);
    }
    t
}

fn less(a: &Number, b: &Number) -> bool {
    for i in (0..LIMBS).rev() {
        if a[i] != b[i] {
            return a[i] < b[i];
        }
    }
    false
}

/// `a -= b`, ignoring a final borrow.
fn subtract(a: &mut Number, b: &Number) {
    let mut borrow = 0u64;
    for i in 0..LIMBS {
        let difference = (a[i] as u64).wrapping_sub(b[i] as u64).wrapping_sub(borrow);
        a[i] = difference as u32;
        borrow = difference >> 63;
    }
}

fn from_be_bytes(bytes: &[u8; KEY_BYTES]) -> Number {
    let mut number = [0; LIMBS];
    for (limb, chunk) in number.iter_mut().zip(bytes.rchunks_exact(4)) {
        *limb = u32::from_be_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
    }
    number
}

#[cfg(test)]
mod tests {
    use super::*;
    use ::rsa::{pkcs1v15::SigningKey, signature::{SignatureEncoding, Signer}, traits::PublicKeyParts, RsaPrivateKey};
    use sha2::{Digest, Sha256};

    fn signed(message: &[u8]) -> ([u8; 256], [u8; 256], [u8; 32]) {
        let key = RsaPrivateKey::new(&mut rand::thread_rng(), 2048).unwrap();
        let modulus = key.n().to_bytes_be().try_into().unwrap();
        let signature = SigningKey::<Sha256>::new(key).sign(message).to_vec().try_into().unwrap();
        (modulus, signature, Sha256::digest(message).into())
    }

    #[test]
    fn accepts_signatures_from_another_implementation() {
        for message in [&b""[..], b"a", &[0xa5; 5000]] {
            let (n, s, digest) = signed(message);
            assert!(verify(&n, &s, &digest));
        }
    }

    #[test]
    fn refuses_any_change() {
        let (n, s, digest) = signed(b"pay");
        for i in [0, 1, 100, 255] {
            let mut bad = s;
            bad[i] ^= 1;
            assert!(!verify(&n, &bad, &digest));
        }
        let mut other = digest;
        other[31] ^= 1;
        assert!(!verify(&n, &s, &other));
        assert!(!verify(&signed(b"pay").0, &s, &digest));
    }

    #[test]
    fn refuses_degenerate_numbers() {
        let (n, _, digest) = signed(b"pay");
        let mut one = [0; 256];
        one[255] = 1;
        for s in [[0; 256], one, n, [0xff; 256]] {
            assert!(!verify(&n, &s, &digest));
        }
        for n in [[0; 256], one, [0xfe; 256]] {
            assert!(!verify(&n, &one, &digest));
        }
    }
}
