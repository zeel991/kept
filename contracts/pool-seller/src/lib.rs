//! Sells XLM for dollars to one of Aquarius's pools. It does what `seller` does on Soroswap, for a
//! network where Aquarius is the exchange that has enough dollars.
//!
//! It holds nothing between calls and has no owner. It sells as itself, so nobody signs for an
//! amount that depends on a price: people sign for the most that they would sell, and get the rest
//! back in the same transaction.

#![no_std]

use shared::PoolClient;
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractimpl, contracttype, panic_with_error,
    token::TokenClient,
    vec, Address, Env, IntoVal, Symbol,
};

#[contracttype]
#[derive(Clone)]
struct Setup {
    pool: Address,
    xlm: Address,
    dollars: Address,
    /// Where the pool lists the two tokens.
    xlm_at: u32,
    dollars_at: u32,
}

#[contracttype]
enum Key {
    Setup,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The pool doesn't trade these two tokens.
    WrongPool = 1,
    /// Those dollars cost more than `most` right now.
    PriceMoved = 2,
}

#[contract]
pub struct PoolSeller;

#[contractimpl]
impl PoolSeller {
    pub fn __constructor(env: Env, pool: Address, xlm: Address, dollars: Address) {
        let tokens = PoolClient::new(&env, &pool).get_tokens();
        let (Some(xlm_at), Some(dollars_at)) = (tokens.first_index_of(&xlm), tokens.first_index_of(&dollars)) else {
            panic_with_error!(&env, Error::WrongPool);
        };
        env.storage().instance().set(&Key::Setup, &Setup { pool, xlm, dollars, xlm_at, dollars_at });
    }

    /// How much XLM it takes to get `dollars` right now.
    pub fn quote(env: Env, dollars: i128) -> i128 {
        let setup = setup(&env);
        let pool = PoolClient::new(&env, &setup.pool);
        pool.estimate_swap_strict_receive(&setup.xlm_at, &setup.dollars_at, &unsigned(dollars)) as i128
    }

    /// Pays `to` exactly `dollars`, and returns how much of the person's XLM that took. They sign
    /// for `most`, and what isn't needed goes straight back.
    pub fn sell_and_pay(env: Env, person: Address, to: Address, dollars: i128, most: i128) -> i128 {
        person.require_auth();
        let (xlm, this) = (TokenClient::new(&env, &setup(&env).xlm), env.current_contract_address());
        let amount = Self::quote(env.clone(), dollars);
        if amount > most {
            panic_with_error!(&env, Error::PriceMoved);
        }
        xlm.transfer(&person, &this, &most);
        sell(&env, amount, &to, Some(dollars));
        if most > amount {
            xlm.transfer(&this, &person, &(most - amount));
        }
        amount
    }

    /// Sells XLM that was sent here just before, in the same transaction, and gives `to` everything
    /// that it brought. Nothing here belongs to anyone in between, so it doesn't matter who calls.
    pub fn sell(env: Env, xlm: i128, to: Address) -> i128 {
        sell(&env, xlm, &to, None)
    }
}

/// Sells `amount` of the XLM that is here. `to` gets `dollars`, or everything that it brought.
fn sell(env: &Env, amount: i128, to: &Address, dollars: Option<i128>) -> i128 {
    let (setup, this) = (setup(env), env.current_contract_address());
    // The pool takes our XLM itself, one call further down than we may by default.
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: setup.xlm.clone(),
                fn_name: Symbol::new(env, "transfer"),
                args: (this.clone(), setup.pool.clone(), amount).into_val(env),
            },
            sub_invocations: vec![env],
        }),
    ]);
    let least = unsigned(dollars.unwrap_or(0));
    let brought =
        PoolClient::new(env, &setup.pool).swap(&this, &setup.xlm_at, &setup.dollars_at, &unsigned(amount), &least);
    let brought = dollars.unwrap_or(brought as i128);
    TokenClient::new(env, &setup.dollars).transfer(&this, to, &brought);
    brought
}

fn unsigned(amount: i128) -> u128 {
    amount.try_into().unwrap()
}

fn setup(env: &Env) -> Setup {
    env.storage().instance().get(&Key::Setup).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    use shared::{SellerClient, ONE};
    use testkit::{Market, TestPool};

    /// A pool with $20,000 of each token at four XLM to the dollar, and a seller for it.
    fn open<'a>(market: &Market, xlm_first: bool) -> PoolSellerClient<'a> {
        let (env, xlm, dollars) = (&market.env, &market.xlm.address, &market.dollars.address);
        let tokens =
            if xlm_first { vec![env, xlm.clone(), dollars.clone()] } else { vec![env, dollars.clone(), xlm.clone()] };
        let pool = env.register(TestPool, (tokens,));
        let giver = market.person(80_000, 20_000);
        market.xlm.transfer(&giver, &pool, &(80_000 * ONE));
        market.dollars.transfer(&giver, &pool, &(20_000 * ONE));
        PoolSellerClient::new(env, &env.register(PoolSeller, (&pool, xlm, dollars)))
    }

    #[test]
    fn pays_exactly_and_gives_back_what_it_did_not_need() {
        for xlm_first in [true, false] {
            let market = Market::open(ONE / 4);
            let seller = open(&market, xlm_first);
            let (person, shop) = (market.person(1_000, 0), market.person(0, 0));
            let has = |who: &Address| (market.xlm.balance(who), market.dollars.balance(who));

            let quote = seller.quote(&(40 * ONE));
            assert!(quote > 160 * ONE && quote < 161 * ONE); // 0.1%, and what a trade of this size moves.
            assert_eq!(seller.sell_and_pay(&person, &shop, &(40 * ONE), &(170 * ONE)), quote);
            assert_eq!((has(&person), has(&shop)), ((1_000 * ONE - quote, 0), (0, 40 * ONE)));
            let (xlm, dollars) = has(&seller.address);
            assert!(xlm == 0 && dollars < 10); // The pool rounds, in our favor.

            // A price that is too high leaves everything as it was.
            let result = seller.try_sell_and_pay(&person, &shop, &(40 * ONE), &quote);
            assert_eq!(result, Err(Ok(Error::PriceMoved.into())));
            assert_eq!(has(&person).0, 1_000 * ONE - quote);
        }
    }

    #[test]
    fn sells_what_was_sent_to_it() {
        let market = Market::open(ONE / 4);
        let seller = SellerClient::new(&market.env, &open(&market, true).address);
        let person = market.person(1_000, 0);
        market.xlm.transfer(&person, &seller.address, &(100 * ONE));
        let brought = seller.sell(&(100 * ONE), &person);
        assert!(brought > 24 * ONE && brought < 25 * ONE);
        assert_eq!(market.dollars.balance(&person), brought);
        // There is nothing left to take.
        assert!(seller.try_sell(&ONE, &person).is_err());
    }

    #[test]
    #[should_panic(expected = "Error(Contract, #1)")]
    fn needs_a_pool_with_both_tokens() {
        let market = Market::open(ONE / 4);
        let (env, dollars) = (&market.env, &market.dollars.address);
        let pool = env.register(TestPool, (vec![env, dollars.clone(), market.pool.clone()],));
        env.register(PoolSeller, (&pool, &market.xlm.address, dollars));
    }
}
