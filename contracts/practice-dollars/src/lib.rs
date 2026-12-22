//! Testnet only. Gives test dollars to whoever wants to try the app.
//!
//! Anyone can put dollars in, and anyone can take some out. They are worth nothing.

#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token::TokenClient, Address, Env,
};

/// $1,000 at a time, in units of a ten-millionth.
const MOST: i128 = 1_000 * 10_000_000;

#[contracttype]
enum Key {
    Dollars,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The amount must be over zero, and at most $1,000.
    Amount = 1,
}

#[contract]
pub struct PracticeDollars;

#[contractimpl]
impl PracticeDollars {
    pub fn __constructor(env: Env, dollars: Address) {
        env.storage().instance().set(&Key::Dollars, &dollars);
    }

    pub fn give(env: Env, to: Address, amount: i128) {
        if !(1..=MOST).contains(&amount) {
            panic_with_error!(&env, Error::Amount);
        }
        let dollars: Address = env.storage().instance().get(&Key::Dollars).unwrap();
        TokenClient::new(&env, &dollars).transfer(&env.current_contract_address(), &to, &amount);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use testkit::Market;

    #[test]
    fn gives_a_little_at_a_time() {
        let market = Market::open(2_500_000);
        let practice = market.env.register(PracticeDollars, (&market.dollars.address,));
        let client = PracticeDollarsClient::new(&market.env, &practice);
        let (giver, person) = (market.person(0, 2_000), market.person(0, 0));
        market.dollars.transfer(&giver, &practice, &(2 * MOST));
        client.give(&person, &MOST);
        assert_eq!(market.dollars.balance(&person), MOST);
        for amount in [0, -1, MOST + 1] {
            assert_eq!(client.try_give(&person, &amount), Err(Ok(Error::Amount.into())));
        }
    }
}
