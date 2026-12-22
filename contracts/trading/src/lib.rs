//! Follow a price up or down with dollars: Bitcoin, gold, the euro.
//!
//! You put dollars in and say which way the price will go. The trade is worth what you put in, plus
//! or minus the same percentage that the price has moved. Nobody owns a coin here, and nobody
//! borrows, so a trade can't lose more than was put in. It can't win more than that either.
//!
//! That limit is what keeps the pool honest. Each trade sets aside twice its dollars, half of them
//! the pool's own. When the pool can't do that, it takes no more trades. So it can pay everyone who
//! is in, whatever the prices do. It has no owner, and money leaves it only through trades.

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
/// How many trades one person can have open.
const MOST_TRADES: u32 = 12;
/// After this long, anyone may end a trade, so that nobody's dollars are set aside forever.
const LASTS: u64 = 7 * DAY;
const DAY: u64 = 86_400;
const LEDGERS_A_DAY: u32 = 17_280;

/// What can be traded, and how. The list is fixed when the contract is made.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Market {
    /// The SEP-40 price feed that knows this price.
    pub feed: Address,
    /// The most that one trade can put in. Less for prices that jump.
    pub most: i128,
    /// What it costs to get in, and to get out again, in thousandths of a percent of the price.
    /// It has to cover what a price can move between two posts of the feed.
    pub fee: i128,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Trade {
    pub number: u32,
    pub market: Symbol,
    pub is_up: bool,
    /// What was put in.
    pub dollars: i128,
    /// The price it started from, with the fee in it. In the feed's own decimals.
    pub price: i128,
    pub opened: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Setup {
    pub dollars: Address,
    pub markets: Map<Symbol, Market>,
    /// Testnet only: how far each person has moved each price for themselves.
    pub practice: Option<Address>,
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
    /// The price moved too far from what the person agreed to.
    PriceMoved = 3,
    /// The feed has no recent price.
    NoPrice = 4,
    /// The pool couldn't promise to pay this trade.
    PoolFull = 5,
    TooManyTrades = 6,
    NoTrade = 7,
    /// Only its owner may end a trade in its first week.
    NotYet = 8,
}

#[contractevent]
pub struct Opened {
    #[topic]
    pub person: Address,
    pub trade: Trade,
}

/// A trade, or the part of one with these `dollars` in it, has ended.
#[contractevent]
pub struct Ended {
    #[topic]
    pub person: Address,
    pub number: u32,
    pub dollars: i128,
    pub paid: i128,
    pub to: Address,
}

#[contract]
pub struct Trading;

#[contractimpl]
impl Trading {
    pub fn __constructor(env: Env, setup: Setup) {
        env.storage().instance().set(&Key::Setup, &setup);
    }

    /// Puts in `dollars`. `limit` is the worst price that the person accepts, with the fee in it.
    pub fn open(env: Env, person: Address, market: Symbol, is_up: bool, dollars: i128, limit: i128) -> Trade {
        person.require_auth();
        let setup = setup(&env);
        let rules = setup.markets.get(market.clone()).unwrap_or_else(|| panic_with_error!(&env, Error::NoMarket));
        require(&env, (LEAST..=rules.most).contains(&dollars), Error::Amount);
        let now = price::now(&env, &setup, &person, &market);
        let price = price::with_fee(now, rules.fee, is_up);
        require(&env, if is_up { price <= limit } else { price >= limit }, Error::PriceMoved);

        let mut trades = trades_of(&env, &person);
        require(&env, trades.len() < MOST_TRADES, Error::TooManyTrades);
        let number = env.storage().instance().get(&Key::LastNumber).unwrap_or(0) + 1;
        env.storage().instance().set(&Key::LastNumber, &number);
        let trade = Trade { number, market, is_up, dollars, price, opened: env.ledger().timestamp() };
        trades.push_back(trade.clone());
        save(&env, &person, &trades);

        let token = TokenClient::new(&env, &setup.dollars);
        token.transfer(&person, env.current_contract_address(), &dollars);
        let promised = promise(&env, 2 * dollars);
        require(&env, token.balance(&env.current_contract_address()) >= promised, Error::PoolFull);
        Opened { person, trade: trade.clone() }.publish(&env);
        trade
    }

    /// Ends a trade and pays its owner what it is worth, which is never under `least`.
    pub fn close(env: Env, person: Address, number: u32, least: i128) -> i128 {
        person.require_auth();
        let setup = setup(&env);
        let (mut trades, at, trade) = find(&env, &person, number);
        let paid = price::worth(&env, &setup, &person, &trade);
        require(&env, paid >= least, Error::PriceMoved);
        trades.remove(at);
        save(&env, &person, &trades);
        pay_out(&env, &setup, &person, &trade, trade.dollars, paid, &person);
        paid
    }

    /// Pays `to` exactly `dollars` from a trade that stays open with the rest. Returns how much of
    /// what was put in that took, which is never over `most`.
    pub fn pay(env: Env, person: Address, number: u32, to: Address, dollars: i128, most: i128) -> i128 {
        person.require_auth();
        let setup = setup(&env);
        let (mut trades, at, mut trade) = find(&env, &person, number);
        let worth = price::worth(&env, &setup, &person, &trade);
        require(&env, dollars > 0 && dollars <= worth, Error::Amount);
        // Rounded up, so that what is left can't be worth more than it was.
        let part = (trade.dollars * dollars + worth - 1) / worth;
        require(&env, part <= most, Error::PriceMoved);
        pay_out(&env, &setup, &person, &trade, part, dollars, &to);
        trade.dollars -= part;
        if trade.dollars >= LEAST {
            trades.set(at, trade);
        } else {
            // Too little to go on with. Rounding may have left less aside for it than it is worth.
            trades.remove(at);
            let rest = (worth - dollars).min(2 * trade.dollars);
            pay_out(&env, &setup, &person, &trade, trade.dollars, rest, &person);
        }
        save(&env, &person, &trades);
        part
    }

    /// Ends a trade that has been open for a week. Anyone may do it, and its owner is paid. If the
    /// feed has gone quiet by then, the owner gets back what they put in.
    pub fn end(env: Env, person: Address, number: u32) -> i128 {
        let setup = setup(&env);
        let (mut trades, at, trade) = find(&env, &person, number);
        require(&env, env.ledger().timestamp() >= trade.opened + LASTS, Error::NotYet);
        let paid = price::try_worth(&env, &setup, &person, &trade).unwrap_or(trade.dollars);
        trades.remove(at);
        save(&env, &person, &trades);
        pay_out(&env, &setup, &person, &trade, trade.dollars, paid, &person);
        paid
    }

    pub fn setup(env: Env) -> Setup {
        setup(&env)
    }

    pub fn trades(env: Env, person: Address) -> Vec<Trade> {
        trades_of(&env, &person)
    }

    /// What a trade would pay right now.
    pub fn worth(env: Env, person: Address, number: u32) -> i128 {
        let (_, _, trade) = find(&env, &person, number);
        price::worth(&env, &setup(&env), &person, &trade)
    }

    /// The price of a market for this person, without the fee.
    pub fn price(env: Env, person: Address, market: Symbol) -> i128 {
        price::now(&env, &setup(&env), &person, &market)
    }

    /// The most that one more trade could put in, before its market's own limit.
    pub fn room(env: Env) -> i128 {
        let balance = TokenClient::new(&env, &setup(&env).dollars).balance(&env.current_contract_address());
        balance - promise(&env, 0)
    }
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

/// A trade, and where it stands in its owner's list.
fn find(env: &Env, person: &Address, number: u32) -> (Vec<Trade>, u32, Trade) {
    let trades = trades_of(env, person);
    match trades.iter().position(|trade| trade.number == number) {
        Some(at) => (trades.clone(), at as u32, trades.get_unchecked(at as u32)),
        None => panic_with_error!(env, Error::NoTrade),
    }
}

/// Pays for the part of a trade with `dollars` in it, and frees what was set aside for that part.
fn pay_out(env: &Env, setup: &Setup, person: &Address, trade: &Trade, dollars: i128, paid: i128, to: &Address) {
    promise(env, -2 * dollars);
    if paid > 0 {
        TokenClient::new(env, &setup.dollars).transfer(&env.current_contract_address(), to, &paid);
    }
    Ended { person: person.clone(), number: trade.number, dollars, paid, to: to.clone() }.publish(env);
}

fn require(env: &Env, is_true: bool, error: Error) {
    if !is_true {
        panic_with_error!(env, error);
    }
}
