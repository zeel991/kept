//! What the tests need: a real Blend pool, and an email provider that signs.

mod blend;
mod provider;

pub use blend::{Market, TestFeed, TestFeedClient, NOW};
pub use provider::{ending, fingerprint, Provider};
