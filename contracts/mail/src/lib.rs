//! Reads DKIM-signed email on chain: who sent it, and what it says.
//!
//! It keeps no state and trusts nobody. It reports which key signed, and the caller decides which
//! keys it believes. Any other contract can use it.

#![no_std]

mod x;

use dkim::{Headers, Mailbox, Sha256Tail};
use shared::{Ending, KeyId, Letter, Notice, SignedMail};
use soroban_sdk::{contract, contracterror, contractimpl, panic_with_error, Bytes, BytesN, Env};

/// Signed headers, and the end of a body, can each be this long.
const MAX_BYTES: usize = 4096;

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The headers aren't in the exact form that was signed.
    Malformed = 1,
    /// A header that must appear exactly once is missing or repeated.
    HeaderCount = 2,
    /// The signature uses an algorithm or option that isn't accepted.
    Unsupported = 3,
    /// The From or To address can't be read without guessing.
    Address = 4,
    /// The signing domain isn't the domain of the sender's address.
    Domain = 5,
    /// The headers or the body are too long.
    TooLong = 6,
    /// The signature doesn't match the headers and the key.
    Signature = 7,
    /// The body isn't the one that was signed.
    Body = 8,
    /// It isn't an account email from X, or it doesn't name one handle.
    NotFromX = 9,
}

impl From<dkim::Error> for Error {
    fn from(error: dkim::Error) -> Self {
        match error {
            dkim::Error::Malformed => Self::Malformed,
            dkim::Error::HeaderCount => Self::HeaderCount,
            dkim::Error::Unsupported => Self::Unsupported,
            dkim::Error::Address => Self::Address,
            dkim::Error::Domain => Self::Domain,
        }
    }
}

#[contract]
pub struct Mail;

#[contractimpl]
impl Mail {
    /// Reads who sent an email, and its subject.
    pub fn read(env: Env, mail: SignedMail) -> Letter {
        let mut buffer = [0; MAX_BYTES];
        or_panic(&env, read_letter(&env, &mail, &mut buffer))
    }

    /// Reads an account email from X: which handle it was for, and which inbox it went to.
    pub fn read_x(env: Env, mail: SignedMail, ending: Ending) -> Notice {
        let (mut buffer, mut text) = ([0; MAX_BYTES], [0; MAX_BYTES]);
        or_panic(&env, read_notice(&env, &mail, &ending, &mut buffer, &mut text))
    }
}

fn or_panic<T>(env: &Env, result: Result<T, Error>) -> T {
    result.unwrap_or_else(|error| panic_with_error!(env, error))
}

fn read_letter(env: &Env, mail: &SignedMail, buffer: &mut [u8; MAX_BYTES]) -> Result<Letter, Error> {
    let (headers, from, key) = open(env, mail, buffer)?;
    Ok(Letter { from: hash(env, from.as_bytes()), key, subject: Bytes::from_slice(env, headers.only(b"subject")?) })
}

fn read_notice(
    env: &Env,
    mail: &SignedMail,
    ending: &Ending,
    buffer: &mut [u8; MAX_BYTES],
    text: &mut [u8; MAX_BYTES],
) -> Result<Notice, Error> {
    let (headers, from, key) = open(env, mail, buffer)?;
    if from.as_bytes() != x::SENDER {
        return Err(Error::NotFromX);
    }
    let text = copy(&ending.text, text)?;
    let body = Sha256Tail { state: ending.state.to_array(), hashed: ending.hashed };
    if body.finish(text) != Some(headers.tags.body_hash) {
        return Err(Error::Body);
    }
    let handle = x::handle_in(text).ok_or(Error::NotFromX)?;
    Ok(Notice {
        handle: hash(env, handle.as_bytes()),
        to: hash(env, Mailbox::parse(headers.only(b"to")?)?.as_bytes()),
        key,
        time: headers.tags.time.ok_or(Error::NotFromX)?,
    })
}

/// Checks the signature, and that the sender's own domain made it.
fn open<'a>(
    env: &Env,
    mail: &SignedMail,
    buffer: &'a mut [u8; MAX_BYTES],
) -> Result<(Headers<'a>, Mailbox, KeyId), Error> {
    let headers = Headers::parse(copy(&mail.headers, buffer)?)?;
    let from = Mailbox::parse(headers.only(b"from")?)?;
    if !headers.tags.domain.eq_ignore_ascii_case(from.domain()) {
        return Err(Error::Domain);
    }
    let digest = env.crypto().sha256(&mail.headers).to_array();
    if !dkim::verify_rsa(&mail.modulus.to_array(), &mail.signature.to_array(), &digest) {
        return Err(Error::Signature);
    }
    let mut key = Bytes::from_slice(env, from.domain());
    key.push_back(0);
    key.append(mail.modulus.as_ref());
    Ok((headers, from, env.crypto().sha256(&key).into()))
}

fn copy<'a>(bytes: &Bytes, buffer: &'a mut [u8; MAX_BYTES]) -> Result<&'a [u8], Error> {
    let buffer = buffer.get_mut(..bytes.len() as usize).ok_or(Error::TooLong)?;
    bytes.copy_into_slice(buffer);
    Ok(buffer)
}

fn hash(env: &Env, bytes: &[u8]) -> BytesN<32> {
    env.crypto().sha256(&Bytes::from_slice(env, bytes)).into()
}

#[cfg(test)]
mod tests;
