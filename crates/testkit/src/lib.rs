//! What the tests need: a real Blend pool, an exchange, and an email provider that signs.

mod blend;
mod exchange;
mod provider;

pub use blend::{Market, TestFeed, TestFeedClient, NOW};
pub use exchange::{TestExchange, TestPool};
pub use provider::{ending, fingerprint, Provider};
