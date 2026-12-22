//! Testnet only. The real XLM price, times a percentage that each person sets for themselves.
//!
//! Waiting for XLM to fall 25% is a slow way to try the app. Here you move your own price, and
//! nobody else's payments notice.

#![no_std]

use shared::{Asset, FeedClient, PriceData};
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, panic_with_error, Address, Env};

const DAY_IN_LEDGERS: u32 = 17_280;

#[contracttype]
enum Key {
    Feed,
    Asset,
    Percent(Address),
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The percentage must be from 1 to 1000.
    Percent = 1,
}

#[contract]
pub struct PracticePrice;

#[contractimpl]
impl PracticePrice {
    pub fn __constructor(env: Env, feed: Address, asset: Asset) {
        env.storage().instance().set(&Key::Feed, &feed);
        env.storage().instance().set(&Key::Asset, &asset);
    }

    /// Sets the price that `person` sees, as a percentage of the real one.
    pub fn set(env: Env, person: Address, percent: u32) {
        person.require_auth();
        if !(1..=1000).contains(&percent) {
            panic_with_error!(&env, Error::Percent);
        }
        let key = Key::Percent(person);
        env.storage().persistent().set(&key, &percent);
        env.storage().persistent().extend_ttl(&key, 30 * DAY_IN_LEDGERS, 60 * DAY_IN_LEDGERS);
        env.storage().instance().extend_ttl(30 * DAY_IN_LEDGERS, 60 * DAY_IN_LEDGERS);
    }

    pub fn decimals(env: Env) -> u32 {
        feed(&env).decimals()
    }

    /// SEP-40's price query. The "asset" is the person whose price it is.
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let percent = match asset {
            Asset::Stellar(person) => env.storage().persistent().get(&Key::Percent(person)).unwrap_or(100u32),
            Asset::Other(_) => 100,
        };
        let real: Asset = env.storage().instance().get(&Key::Asset).unwrap();
        let mut data = feed(&env).lastprice(&real)?;
        data.price = data.price * percent as i128 / 100;
        Some(data)
    }
}

fn feed(env: &Env) -> FeedClient<'_> {
    FeedClient::new(env, &env.storage().instance().get(&Key::Feed).unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{testutils::Address as _, Symbol};
    use testkit::{TestFeed, TestFeedClient};

    #[test]
    fn each_person_moves_only_their_own_price() {
        let env = Env::default();
        env.mock_all_auths();
        let real = TestFeedClient::new(&env, &env.register(TestFeed, ()));
        let xlm = Asset::Other(Symbol::new(&env, "XLM"));
        real.set(&xlm, &2_500_000);
        let practice = PracticePriceClient::new(&env, &env.register(PracticePrice, (&real.address, &xlm)));
        let (ana, ben) = (Address::generate(&env), Address::generate(&env));
        practice.set(&ana, &60);
        let price = |who: &Address| practice.lastprice(&Asset::Stellar(who.clone())).unwrap().price;
        assert_eq!((price(&ana), price(&ben)), (1_500_000, 2_500_000));
        for percent in [0, 1001] {
            assert_eq!(practice.try_set(&ana, &percent), Err(Ok(Error::Percent.into())));
        }
    }
}
