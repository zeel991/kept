//! Follow a price up or down with dollars, for real money.
//!
//! It is `trading` with one thing changed. There, a trade happens at the feed's last price, which is
//! some minutes old, so whoever watches an exchange can trade on what the feed doesn't know yet. Here
//! a trade starts and ends at the first price whose time is `wait` seconds after the person asked.
//! Nobody can know that one, so there is nothing to win by being early.
//!
//! A shop doesn't have to wait. It gets its dollars at once, as long as the trade is worth clearly more
//! than that, and the trade is charged for them when the next price arrives.
//!
//! The rest is the same. A trade can lose what was put in and win as much again. The pool sets that
//! aside for every trade, so it can always pay. Nobody owns it, and money leaves it only through trades.

#![no_std]

mod price;
#[cfg(test)]
mod tests;

use shared::ONE;
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token::TokenClient, Address,
    Env, Map, Symbol, Vec,
};

/// The least that a trade can hold: $1.
const LEAST: i128 = ONE;
const MOST_TRADES: u32 = 12;
/// What has to stay in a trade that pays someone, in hundredths of what was put in. It covers what the
/// price can still move before the trade is charged.
const STAYS: i128 = 10;
/// After this long, anyone may end a trade, so that nobody's dollars are set aside forever.
const LASTS: u64 = 7 * DAY;
const DAY: u64 = 86_400;
const LEDGERS_A_DAY: u32 = 17_280;

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Market {
    /// The price feed that knows this price, and remembers it for a day.
    pub feed: Address,
    /// The most that one trade can put in.
    pub most: i128,
    /// What it costs to get in, and to get out again, in thousandths of a percent of the price.
    pub fee: i128,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Setup {
    pub dollars: Address,
    pub markets: Map<Symbol, Market>,
    /// How many seconds after the person asked a price has to be from. If the feed averages the minutes
    /// before each post, this has to be as long as that.
    pub wait: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Trade {
    pub number: u32,
    pub market: Symbol,
    pub is_up: bool,
    /// What was put in, less what payments have taken.
    pub dollars: i128,
    /// The worst price to start from that the person accepts, with the fee in it.
    pub limit: i128,
    pub opened: u64,
    /// The price it started from, with the fee in it. There is none until that price arrives.
    pub start: Option<i128>,
    /// What still has to be charged or closed at the next price.
    pub asked: Ask,
}

/// With the time when it was asked, in seconds since 1970.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Ask {
    Nothing,
    /// These dollars were already paid to someone out of this trade.
    Charge(u64, i128),
    Close(u64),
}

impl Trade {
    /// What the pool keeps for this trade: the most that it can still have to pay.
    fn set_aside(&self) -> i128 {
        let Ask::Charge(_, paid) = self.asked else { return 2 * self.dollars };
        2 * self.dollars - paid
    }
}

#[contracttype]
enum Key {
    Setup,
    /// Dollars that are set aside for the trades that are open.
    Promised,
    LastNumber,
    Trades(Address),
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    NoMarket = 1,
    /// The amount is under $1, or over what this market or this trade allows.
    Amount = 2,
    /// The feed has no recent price.
    NoPrice = 4,
    /// The pool couldn't promise to pay this trade.
    PoolFull = 5,
    TooManyTrades = 6,
    NoTrade = 7,
    /// Only its owner may end a trade in its first week.
    NotYet = 8,
    /// The price for what was asked before hasn't arrived yet.
    Waiting = 9,
}

#[contractevent]
pub struct Asks {
    #[topic]
    pub person: Address,
    pub trade: Trade,
}

/// A trade has started, or was charged for a payment.
#[contractevent]
pub struct Settled {
    #[topic]
    pub person: Address,
    pub trade: Trade,
}

/// A trade is over, and its owner got `paid`.
#[contractevent]
pub struct Ended {
    #[topic]
    pub person: Address,
    pub number: u32,
    pub paid: i128,
}

#[contract]
pub struct TradingNext;

#[contractimpl]
impl TradingNext {
    pub fn __constructor(env: Env, setup: Setup) {
        env.storage().instance().set(&Key::Setup, &setup);
    }

    /// Puts in `dollars`. The trade starts at the next price, or ends and gives them back if that is
    /// worse than `limit`.
    pub fn open(env: Env, person: Address, market: Symbol, is_up: bool, dollars: i128, limit: i128) -> Trade {
        person.require_auth();
        let setup = setup(&env);
        let rules = setup.markets.get(market.clone()).unwrap_or_else(|| panic_with_error!(&env, Error::NoMarket));
        require(&env, (LEAST..=rules.most).contains(&dollars), Error::Amount);
        // A feed that has gone quiet can't start anything.
        require(&env, price::last(&env, &setup, &market).is_some(), Error::NoPrice);
        let mut trades = trades_of(&env, &person);
        require(&env, trades.len() < MOST_TRADES, Error::TooManyTrades);

        let number = env.storage().instance().get(&Key::LastNumber).unwrap_or(0) + 1;
        env.storage().instance().set(&Key::LastNumber, &number);
        let opened = env.ledger().timestamp();
        let trade = Trade { number, market, is_up, dollars, limit, opened, start: None, asked: Ask::Nothing };
        trades.push_back(trade.clone());
        save(&env, &person, &trades);

        let token = TokenClient::new(&env, &setup.dollars);
        token.transfer(&person, env.current_contract_address(), &dollars);
        let promised = promise(&env, trade.set_aside());
        require(&env, token.balance(&env.current_contract_address()) >= promised, Error::PoolFull);
        Asks { person, trade: trade.clone() }.publish(&env);
        trade
    }

    /// Asks to end a trade at the next price. `settle` pays its owner once that has arrived.
    pub fn close(env: Env, person: Address, number: u32) {
        person.require_auth();
        ask_to_close(&env, &person, number);
    }

    /// Asks to end a trade that has been open for a week. Anyone may do it, and its owner is paid.
    pub fn end(env: Env, person: Address, number: u32) {
        let trade = find(&env, &person, number).1;
        require(&env, env.ledger().timestamp() >= trade.opened + LASTS, Error::NotYet);
        ask_to_close(&env, &person, number);
    }

    /// Pays `to` exactly `dollars` at once. The trade stays open with the rest, and is charged for them
    /// at the next price.
    pub fn pay(env: Env, person: Address, number: u32, to: Address, dollars: i128) {
        person.require_auth();
        Self::settle(env.clone(), person.clone(), number);
        let setup = setup(&env);
        let (at, mut trade) = find(&env, &person, number);
        let start = trade.start.filter(|_| trade.asked == Ask::Nothing);
        let start = start.unwrap_or_else(|| panic_with_error!(&env, Error::Waiting));
        let last = price::last(&env, &setup, &trade.market);
        let last = last.unwrap_or_else(|| panic_with_error!(&env, Error::NoPrice));
        let most = price::worth(&setup, &trade, start, last) - trade.dollars * STAYS / 100;
        require(&env, dollars > 0 && dollars <= most, Error::Amount);

        promise(&env, -dollars);
        trade.asked = Ask::Charge(env.ledger().timestamp(), dollars);
        replace(&env, &person, at, Some(&trade));
        TokenClient::new(&env, &setup.dollars).transfer(&env.current_contract_address(), &to, &dollars);
        Asks { person, trade }.publish(&env);
    }

    /// Starts, charges or closes a trade, as far as the prices for it have arrived. Anyone may do it,
    /// because there is only one price that it can happen at. Returns the trade if it is still open.
    pub fn settle(env: Env, person: Address, number: u32) -> Option<Trade> {
        let setup = setup(&env);
        let (at, old) = find(&env, &person, number);
        let mut trade = old.clone();

        if trade.start.is_none() {
            let Some(now) = price::after(&env, &setup, &trade.market, trade.opened) else {
                // If the feed never comes back, neither does the start. They get what they put in.
                let is_lost = env.ledger().timestamp() >= trade.opened + LASTS;
                return if is_lost { finish(&env, &setup, &person, at, &old, trade.dollars) } else { Some(old) };
            };
            let start = price::with_fee(now, price::fee(&setup, &trade), trade.is_up);
            if if trade.is_up { start > trade.limit } else { start < trade.limit } {
                return finish(&env, &setup, &person, at, &old, trade.dollars);
            }
            trade.start = Some(start);
        }
        let start = trade.start.unwrap();

        // What it is worth at the price that counts for something asked `at` this time, once that is there.
        let worth_for = |at: u64| match price::after(&env, &setup, &trade.market, at) {
            Some(now) => Some(price::worth(&setup, &trade, start, now)),
            None => (env.ledger().timestamp() >= at + LASTS).then_some(trade.dollars),
        };
        match trade.asked {
            Ask::Close(when) => {
                if let Some(worth) = worth_for(when) {
                    return finish(&env, &setup, &person, at, &old, worth);
                }
            }
            Ask::Charge(when, paid) => {
                if let Some(worth) = worth_for(when) {
                    // Rounded up, so that what is left can't be worth more than it was.
                    let part = if worth > paid { (trade.dollars * paid + worth - 1) / worth } else { trade.dollars };
                    trade.dollars -= part;
                    trade.asked = Ask::Nothing;
                    if trade.dollars < LEAST {
                        let rest = (worth - paid).clamp(0, 2 * trade.dollars);
                        return finish(&env, &setup, &person, at, &old, rest);
                    }
                }
            }
            Ask::Nothing => {}
        }

        if trade != old {
            promise(&env, trade.set_aside() - old.set_aside());
            replace(&env, &person, at, Some(&trade));
            Settled { person, trade: trade.clone() }.publish(&env);
        }
        Some(trade)
    }

    pub fn setup(env: Env) -> Setup {
        setup(&env)
    }

    pub fn trades(env: Env, person: Address) -> Vec<Trade> {
        trades_of(&env, &person)
    }

    /// What a trade would be worth at the last price. There is no answer before it has started.
    pub fn worth(env: Env, person: Address, number: u32) -> Option<i128> {
        let (setup, trade) = (setup(&env), find(&env, &person, number).1);
        Some(price::worth(&setup, &trade, trade.start?, price::last(&env, &setup, &trade.market)?))
    }

    /// The most that one more trade could put in, before its market's own limit.
    pub fn room(env: Env) -> i128 {
        let balance = TokenClient::new(&env, &setup(&env).dollars).balance(&env.current_contract_address());
        balance - promise(&env, 0)
    }
}

fn ask_to_close(env: &Env, person: &Address, number: u32) {
    // What it was asked before comes first, if that can happen already.
    let Some(mut trade) = TradingNext::settle(env.clone(), person.clone(), number) else { return };
    require(env, trade.asked == Ask::Nothing, Error::Waiting);
    trade.asked = Ask::Close(env.ledger().timestamp());
    replace(env, person, find(env, person, number).0, Some(&trade));
    Asks { person: person.clone(), trade }.publish(env);
}

/// Takes a trade off the list, frees what was set aside for it, and pays its owner.
fn finish(env: &Env, setup: &Setup, person: &Address, at: u32, trade: &Trade, paid: i128) -> Option<Trade> {
    promise(env, -trade.set_aside());
    replace(env, person, at, None);
    if paid > 0 {
        TokenClient::new(env, &setup.dollars).transfer(&env.current_contract_address(), person, &paid);
    }
    Ended { person: person.clone(), number: trade.number, paid }.publish(env);
    None
}

fn setup(env: &Env) -> Setup {
    env.storage().instance().get(&Key::Setup).unwrap()
}

/// Changes how much is set aside, and returns it.
fn promise(env: &Env, more: i128) -> i128 {
    let promised = env.storage().instance().get(&Key::Promised).unwrap_or(0) + more;
    if more != 0 {
        env.storage().instance().set(&Key::Promised, &promised);
    }
    promised
}

fn trades_of(env: &Env, person: &Address) -> Vec<Trade> {
    env.storage().persistent().get(&Key::Trades(person.clone())).unwrap_or(Vec::new(env))
}

fn save(env: &Env, person: &Address, trades: &Vec<Trade>) {
    let (storage, key) = (env.storage().persistent(), Key::Trades(person.clone()));
    if trades.is_empty() {
        return storage.remove(&key);
    }
    storage.set(&key, trades);
    storage.extend_ttl(&key, LEDGERS_A_DAY * 8, LEDGERS_A_DAY * 10);
}

fn replace(env: &Env, person: &Address, at: u32, trade: Option<&Trade>) {
    let mut trades = trades_of(env, person);
    match trade {
        Some(trade) => trades.set(at, trade.clone()),
        None => trades.remove_unchecked(at),
    }
    save(env, person, &trades);
}

/// A trade, and where it stands in its owner's list.
fn find(env: &Env, person: &Address, number: u32) -> (u32, Trade) {
    let mut trades = trades_of(env, person).iter().zip(0..);
    let found = trades.find(|(trade, _)| trade.number == number);
    found.map(|(trade, at)| (at, trade)).unwrap_or_else(|| panic_with_error!(env, Error::NoTrade))
}

fn require(env: &Env, is_true: bool, error: Error) {
    if !is_true {
        panic_with_error!(env, error);
    }
}
