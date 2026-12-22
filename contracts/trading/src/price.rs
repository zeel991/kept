//! What a market's price is, and what a trade is worth at it.

use crate::{Error, Setup, Trade};
use shared::{Asset, FeedClient, MovesClient};
use soroban_sdk::{panic_with_error, Address, Env, Symbol};

/// Reflector posts a price every five minutes, and it can take five more to arrive.
const OLDEST: u64 = 15 * 60;
/// A market's fee is in thousandths of a percent.
const WHOLE: i128 = 100_000;

pub fn now(env: &Env, setup: &Setup, person: &Address, market: &Symbol) -> i128 {
    try_now(env, setup, person, market).unwrap_or_else(|| panic_with_error!(env, Error::NoPrice))
}

/// The price for this person, or nothing if the feed has no recent one.
fn try_now(env: &Env, setup: &Setup, person: &Address, market: &Symbol) -> Option<i128> {
    let last = FeedClient::new(env, &setup.markets.get(market.clone())?.feed)
        .try_lastprice(&Asset::Other(market.clone()))
        .ok()?
        .ok()??;
    if last.price <= 0 || last.timestamp + OLDEST < env.ledger().timestamp() {
        return None;
    }
    let percent = setup.practice.as_ref().map_or(100, |moves| MovesClient::new(env, moves).percent(person, market));
    Some(last.price * percent as i128 / 100).filter(|&price| price > 0)
}

/// The price that someone gets who buys or sells: always a little worse than the real one.
pub fn with_fee(price: i128, fee: i128, is_buying: bool) -> i128 {
    let part = price * fee / WHOLE + 1;
    if is_buying {
        price + part
    } else {
        price - part
    }
}

pub fn worth(env: &Env, setup: &Setup, person: &Address, trade: &Trade) -> i128 {
    try_worth(env, setup, person, trade).unwrap_or_else(|| panic_with_error!(env, Error::NoPrice))
}

/// What was put in, plus or minus the percentage that the price has moved. Never under zero, and
/// never over twice what was put in, which is what the pool has set aside.
pub fn try_worth(env: &Env, setup: &Setup, person: &Address, trade: &Trade) -> Option<i128> {
    let price = try_now(env, setup, person, &trade.market)?;
    let fee = setup.markets.get_unchecked(trade.market.clone()).fee;
    let end = with_fee(price, fee, !trade.is_up);
    let gain = if trade.is_up { end - trade.price } else { trade.price - end };
    // Rounded down, for a loss too.
    Some((trade.dollars + (trade.dollars * gain).div_euclid(trade.price)).clamp(0, 2 * trade.dollars))
}
