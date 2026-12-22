//! Checks a DKIM-signed email in `no_std` Rust, small enough to run inside a contract.
//!
//! DKIM (RFC 6376) is the signature that a mail provider adds to every message it sends. The
//! provider publishes the public key in DNS. This crate answers one question: did the holder of
//! this key sign these headers, and what do they say?
//!
//! It accepts only the common, strict form: RSA-2048 with SHA-256 and `relaxed` headers. Anything
//! it can't read without guessing is an error.

#![cfg_attr(not(test), no_std)]

mod address;
mod headers;
mod rsa;
mod sha256;

pub use address::{normalize, Mailbox, MAX_ADDRESS};
pub use headers::{Headers, Tags};
pub use rsa::{verify as verify_rsa, KEY_BYTES};
pub use sha256::Sha256Tail;

/// Why an email was refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// The headers aren't in the exact form that was signed.
    Malformed,
    /// A header that must appear exactly once is missing or repeated.
    HeaderCount,
    /// The signature uses an algorithm or option that this crate doesn't accept.
    Unsupported,
    /// The From or To address can't be read without guessing.
    Address,
    /// The signing domain isn't the domain of the sender's address.
    Domain,
}
