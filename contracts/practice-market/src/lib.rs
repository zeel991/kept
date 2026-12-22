//! Testnet only. Swaps XLM and test dollars at the price feed's price, less a small fee.
//!
//! Nobody trades XLM for Blend's test dollars on the test network, so there is no real market to
//! send people to. This one has dollars and XLM that anyone can add to, and that anyone can win.
//! They are worth nothing. A real deployment would call an exchange such as Soroswap in its place.

#![no_std]

use shared::{Asset, FeedClient, ONE};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token::TokenClient, Address,
    Env,
};

/// What a swap costs, in thousandths of it.
const FEE: i128 = 3;
/// The most that one swap or gift moves: $1,000.
const MOST: i128 = 1_000 * ONE;
/// Reflector posts a price every five minutes.
const OLDEST_PRICE: u64 = 30 * 60;

#[contracttype]
enum Key {
    Dollars,
    Xlm,
    Feed,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The amount must be over zero, and at most $1,000.
    Amount = 1,
    /// The price moved too far from what the person agreed to.
    PriceMoved = 2,
    /// The price feed has no recent price.
    NoPrice = 3,
    /// This market has run out of what they want.
    RunOut = 4,
}

#[contractevent]
pub struct Bought {
    #[topic]
    pub person: Address,
    pub xlm: i128,
    pub dollars: i128,
}

#[contractevent]
pub struct Sold {
    #[topic]
    pub person: Address,
    pub to: Address,
    pub xlm: i128,
    pub dollars: i128,
}

#[contract]
pub struct PracticeMarket;

#[contractimpl]
impl PracticeMarket {
    pub fn __constructor(env: Env, dollars: Address, xlm: Address, feed: Address) {
        let storage = env.storage().instance();
        storage.set(&Key::Dollars, &dollars);
        storage.set(&Key::Xlm, &xlm);
        storage.set(&Key::Feed, &feed);
    }

    /// Buys XLM with exactly `dollars`. Returns how much, which is never under `least`.
    pub fn buy(env: Env, person: Address, dollars: i128, least: i128) -> i128 {
        person.require_auth();
        check_amount(&env, dollars);
        let xlm = dollars * (1000 - FEE) / 1000 * ONE / price(&env, &person);
        require(&env, xlm >= least, Error::PriceMoved);
        token(&env, Key::Dollars).transfer(&person, &env.current_contract_address(), &dollars);
        pay_out(&env, Key::Xlm, &person, xlm);
        Bought { person, xlm, dollars }.publish(&env);
        xlm
    }

    /// Sells exactly `xlm`. Returns the dollars for it, which are never under `least`.
    pub fn sell(env: Env, person: Address, xlm: i128, least: i128) -> i128 {
        person.require_auth();
        require(&env, xlm > 0, Error::Amount);
        let dollars = xlm * price(&env, &person) / ONE * (1000 - FEE) / 1000;
        check_amount(&env, dollars);
        require(&env, dollars >= least, Error::PriceMoved);
        token(&env, Key::Xlm).transfer(&person, &env.current_contract_address(), &xlm);
        pay_out(&env, Key::Dollars, &person, dollars);
        Sold { to: person.clone(), person, xlm, dollars }.publish(&env);
        dollars
    }

    /// Sells just enough XLM for `to` to get exactly `dollars`. Returns how much, which is never
    /// over `most`.
    pub fn sell_and_pay(env: Env, person: Address, to: Address, dollars: i128, most: i128) -> i128 {
        person.require_auth();
        check_amount(&env, dollars);
        // Rounded up, so that no payment is free.
        let xlm = dollars * 1000 * ONE / (price(&env, &person) * (1000 - FEE)) + 1;
        require(&env, xlm <= most, Error::PriceMoved);
        token(&env, Key::Xlm).transfer(&person, &env.current_contract_address(), &xlm);
        pay_out(&env, Key::Dollars, &to, dollars);
        Sold { person, to, xlm, dollars }.publish(&env);
        xlm
    }

    /// Gives test dollars to whoever wants to try the app.
    pub fn give(env: Env, to: Address, dollars: i128) {
        check_amount(&env, dollars);
        pay_out(&env, Key::Dollars, &to, dollars);
    }
}

fn price(env: &Env, person: &Address) -> i128 {
    let feed = FeedClient::new(env, &env.storage().instance().get(&Key::Feed).unwrap());
    let last = feed
        .lastprice(&Asset::Stellar(person.clone()))
        .filter(|last| last.timestamp + OLDEST_PRICE >= env.ledger().timestamp())
        .map(|last| last.price * ONE / 10i128.pow(feed.decimals()))
        .filter(|&price| price > 0);
    last.unwrap_or_else(|| panic_with_error!(env, Error::NoPrice))
}

fn token(env: &Env, key: Key) -> TokenClient<'_> {
    TokenClient::new(env, &env.storage().instance().get(&key).unwrap())
}

fn pay_out(env: &Env, key: Key, to: &Address, amount: i128) {
    let (token, this) = (token(env, key), env.current_contract_address());
    require(env, token.balance(&this) >= amount, Error::RunOut);
    token.transfer(&this, to, &amount);
}

fn check_amount(env: &Env, dollars: i128) {
    require(env, (1..=MOST).contains(&dollars), Error::Amount);
}

fn require(env: &Env, is_true: bool, error: Error) {
    if !is_true {
        panic_with_error!(env, error);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use testkit::Market;

    const QUARTER: i128 = ONE / 4;

    struct Scene<'a> {
        world: Market<'a>,
        market: PracticeMarketClient<'a>,
        person: Address,
    }

    /// XLM is at $0.25. The market has 10,000 XLM and $2,000, the person 1,000 XLM and $100.
    fn scene<'a>() -> Scene<'a> {
        let world = Market::open(QUARTER);
        let args = (&world.dollars.address, &world.xlm.address, &world.feed.address);
        let market = PracticeMarketClient::new(&world.env, &world.env.register(PracticeMarket, args));
        let (giver, person) = (world.person(10_000, 2_000), world.person(1_000, 100));
        world.dollars.transfer(&giver, &market.address, &(2_000 * ONE));
        world.xlm.transfer(&giver, &market.address, &(10_000 * ONE));
        let scene = Scene { world, market, person };
        scene.set_price(QUARTER);
        scene
    }

    macro_rules! refused {
        ($call:expr, $error:expr) => {
            assert_eq!($call.map(|_| ()).unwrap_err().unwrap(), $error.into())
        };
    }

    impl Scene<'_> {
        /// The price that the feed has for the person.
        fn set_price(&self, price: i128) {
            self.world.feed.set(&Asset::Stellar(self.person.clone()), &price);
        }

        fn has(&self, who: &Address) -> (i128, i128) {
            (self.world.xlm.balance(who), self.world.dollars.balance(who))
        }
    }

    #[test]
    fn buys_and_sells_at_the_feeds_price_less_the_fee() {
        let scene = scene();
        let Scene { market, person, .. } = &scene;
        let bought = market.buy(person, &(100 * ONE), &(398 * ONE));
        assert_eq!(bought, 3_988 * ONE / 10);
        assert_eq!(scene.has(person), (1_000 * ONE + bought, 0));
        let dollars = market.sell(person, &bought, &0);
        assert_eq!(dollars, bought / 4 * 997 / 1000);
        assert_eq!(scene.has(person), (1_000 * ONE, dollars));
    }

    #[test]
    fn a_higher_price_is_a_profit_and_a_lower_one_a_loss() {
        let scene = scene();
        let bought = scene.market.buy(&scene.person, &(100 * ONE), &0);
        scene.set_price(ONE / 2);
        let half = scene.market.sell(&scene.person, &(bought / 2), &0);
        assert!(half > 99 * ONE && half < 100 * ONE);
        scene.set_price(ONE / 10);
        assert!(scene.market.sell(&scene.person, &(bought / 2), &0) < 20 * ONE);
    }

    #[test]
    fn stops_when_the_price_moved_too_far() {
        let scene = scene();
        let Scene { market, person, world } = &scene;
        let before = scene.has(person);
        scene.set_price(QUARTER * 102 / 100);
        refused!(market.try_buy(person, &(100 * ONE), &(398 * ONE)), Error::PriceMoved);
        scene.set_price(QUARTER * 98 / 100);
        refused!(market.try_sell(person, &(100 * ONE), &(249 * ONE / 10)), Error::PriceMoved);
        refused!(market.try_sell_and_pay(person, &market.address, &(25 * ONE), &(101 * ONE)), Error::PriceMoved);
        assert_eq!(scene.has(person), before);
        world.wait_days(1);
        refused!(market.try_buy(person, &(100 * ONE), &0), Error::NoPrice);
    }

    #[test]
    fn sells_just_enough_to_pay_someone() {
        let scene = scene();
        let shop = scene.world.person(0, 0);
        let sold = scene.market.sell_and_pay(&scene.person, &shop, &(40 * ONE), &(161 * ONE));
        assert_eq!(scene.has(&shop), (0, 40 * ONE));
        assert_eq!(scene.has(&scene.person), (1_000 * ONE - sold, 100 * ONE));
        assert!(sold > 160 * ONE && sold < 1605 * ONE / 10);
        // Even the smallest payment costs something.
        assert!(scene.market.sell_and_pay(&scene.person, &shop, &1, &ONE) > 0);
    }

    #[test]
    fn has_limits() {
        let scene = scene();
        let Scene { market, person, .. } = &scene;
        for dollars in [0, -1, 1_000 * ONE + 1] {
            refused!(market.try_buy(person, &dollars, &0), Error::Amount);
            refused!(market.try_give(person, &dollars), Error::Amount);
            refused!(market.try_sell_and_pay(person, person, &dollars, &i128::MAX), Error::Amount);
        }
        refused!(market.try_sell(person, &-1, &-1), Error::Amount);
        market.give(person, &(1_000 * ONE));
        market.give(person, &(1_000 * ONE));
        refused!(market.try_give(person, &ONE), Error::RunOut);
    }
}
