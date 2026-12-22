//! Which price counts for what someone asked, and what a trade is worth at it.

use crate::{Setup, Trade, DAY};
use shared::{Asset, FeedClient, HistoryClient};
use soroban_sdk::{Env, Symbol};

/// A post can take some minutes to arrive.
const OLDEST: u64 = 15 * 60;
/// If the feed skipped the post that would count, the next one does, up to this many.
const MOST_SKIPPED: u64 = 12;
/// A market's fee is in thousandths of a percent.
const WHOLE: i128 = 100_000;

/// The feed's last price, or nothing if that is old.
pub fn last(env: &Env, setup: &Setup, market: &Symbol) -> Option<i128> {
    let feed = FeedClient::new(env, &setup.markets.get(market.clone())?.feed);
    let last = feed.try_lastprice(&Asset::Other(market.clone())).ok()?.ok()??;
    (last.price > 0 && last.timestamp + OLDEST >= env.ledger().timestamp()).then_some(last.price)
}

/// The first price from at least `wait` seconds after `asked`, once it is there.
///
/// Feeds remember a day. Anyone may settle a trade as soon as it can be, but if nobody has by then,
/// that price is gone, and the last one counts.
pub fn after(env: &Env, setup: &Setup, market: &Symbol, asked: u64) -> Option<i128> {
    let feed = HistoryClient::new(env, &setup.markets.get(market.clone())?.feed);
    let every = feed.try_resolution().ok()?.ok()? as u64;
    let (first, now) = ((asked + setup.wait).div_ceil(every) * every, env.ledger().timestamp());
    for time in (first..=now).step_by(every as usize).take(MOST_SKIPPED as usize) {
        if let Ok(Ok(Some(post))) = feed.try_price(&Asset::Other(market.clone()), &time) {
            if post.price > 0 {
                return Some(post.price);
            }
        }
    }
    if now >= first + DAY {
        last(env, setup, market)
    } else {
        None
    }
}

pub fn fee(setup: &Setup, trade: &Trade) -> i128 {
    setup.markets.get_unchecked(trade.market.clone()).fee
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

/// What was put in, plus or minus the percentage that the price has moved. Never under zero, and
/// never over twice what was put in, which is what the pool has set aside.
pub fn worth(setup: &Setup, trade: &Trade, start: i128, now: i128) -> i128 {
    let end = with_fee(now, fee(setup, trade), !trade.is_up);
    let gain = if trade.is_up { end - start } else { start - end };
    // Rounded down, for a loss too.
    (trade.dollars + (trade.dollars * gain).div_euclid(start)).clamp(0, 2 * trade.dollars)
}
