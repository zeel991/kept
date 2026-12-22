use base64::{engine::general_purpose::STANDARD, Engine};
use rand::{rngs::StdRng, SeedableRng};
use rsa::{
    pkcs1v15::SigningKey, signature::SignatureEncoding, signature::Signer, traits::PublicKeyParts, RsaPrivateKey,
};
use sha2::{compress256, digest::generic_array::GenericArray, Digest, Sha256};
use shared::{Ending, KeyId, SignedMail};
use soroban_sdk::{Bytes, BytesN, Env};

/// An email provider with its own key, such as Gmail.
pub struct Provider {
    pub domain: String,
    key: RsaPrivateKey,
}

impl Provider {
    /// The same `seed` always gives the same key.
    pub fn new(domain: &str, seed: u64) -> Self {
        let key = RsaPrivateKey::new(&mut StdRng::seed_from_u64(seed), 2048).unwrap();
        Self { domain: domain.into(), key }
    }

    /// Signs lines such as `subject:Hello`, already in relaxed form.
    pub fn sign(&self, env: &Env, lines: &[&str], body: &[u8], time: u64) -> SignedMail {
        let hash = STANDARD.encode(Sha256::digest(body));
        let tags = format!("v=1; a=rsa-sha256; c=relaxed/relaxed; d={}; s=test; t={time}; bh={hash}; b=", self.domain);
        self.sign_exactly(env, &format!("{}\r\ndkim-signature:{tags}", lines.join("\r\n")))
    }

    pub fn sign_exactly(&self, env: &Env, headers: &str) -> SignedMail {
        let signature = SigningKey::<Sha256>::new(self.key.clone()).sign(headers.as_bytes()).to_vec();
        SignedMail {
            headers: Bytes::from_slice(env, headers.as_bytes()),
            signature: BytesN::from_array(env, &signature.try_into().unwrap()),
            modulus: BytesN::from_array(env, &self.modulus()),
        }
    }

    pub fn key_id(&self, env: &Env) -> KeyId {
        let mut id = Bytes::from_slice(env, self.domain.as_bytes());
        id.push_back(0);
        id.extend_from_array(&self.modulus());
        env.crypto().sha256(&id).into()
    }

    fn modulus(&self) -> [u8; 256] {
        self.key.n().to_bytes_be().try_into().unwrap()
    }
}

/// The SHA-256 of a piece of text.
pub fn fingerprint(env: &Env, text: &str) -> BytesN<32> {
    env.crypto().sha256(&Bytes::from_slice(env, text.as_bytes())).into()
}

/// The end of `body`, from about `length` bytes before it stops.
pub fn ending(env: &Env, body: &[u8], length: usize) -> Ending {
    let blocks = body.len().saturating_sub(length) / 64;
    let mut state = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    for block in body.chunks_exact(64).take(blocks) {
        compress256(&mut state, &[*GenericArray::from_slice(block)]);
    }
    let state: Vec<u8> = state.iter().flat_map(|word: &u32| word.to_be_bytes()).collect();
    Ending {
        state: BytesN::from_array(env, &state.try_into().unwrap()),
        hashed: blocks as u32 * 64,
        text: Bytes::from_slice(env, &body[blocks * 64..]),
    }
}
