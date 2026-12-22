//! Sells XLM for dollars on Soroswap, for people who pay by selling and for payments that pay off
//! their own loan.
//!
//! It holds nothing between calls and has no owner. It sells as itself, so nobody signs for an
//! amount that depends on a price: people sign for the most that they would sell, and get the rest
//! back in the same transaction.

#![no_std]

use shared::RouterClient;
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractimpl, contracttype, panic_with_error,
    token::TokenClient,
    vec, Address, Env, IntoVal, Symbol,
};

#[contracttype]
enum Key {
    Router,
    Xlm,
    Dollars,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// Those dollars cost more than `most` right now.
    PriceMoved = 2,
}

#[contract]
pub struct Seller;

#[contractimpl]
impl Seller {
    pub fn __constructor(env: Env, router: Address, xlm: Address, dollars: Address) {
        let storage = env.storage().instance();
        storage.set(&Key::Router, &router);
        storage.set(&Key::Xlm, &xlm);
        storage.set(&Key::Dollars, &dollars);
    }

    /// How much XLM it takes to get `dollars` right now.
    pub fn quote(env: Env, dollars: i128) -> i128 {
        let path = vec![&env, get(&env, Key::Xlm), get(&env, Key::Dollars)];
        router(&env).router_get_amounts_in(&dollars, &path).get_unchecked(0)
    }

    /// Pays `to` exactly `dollars`, and returns how much of the person's XLM that took. They sign
    /// for `most`, and what isn't needed goes straight back.
    pub fn sell_and_pay(env: Env, person: Address, to: Address, dollars: i128, most: i128) -> i128 {
        person.require_auth();
        let (xlm, this) = (TokenClient::new(&env, &get(&env, Key::Xlm)), env.current_contract_address());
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
    let (xlm, token, this) = (get(env, Key::Xlm), get(env, Key::Dollars), env.current_contract_address());
    let (router, path) = (router(env), vec![env, xlm.clone(), token.clone()]);
    // The router moves our XLM to the pair, one call further down than we may by default.
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: xlm.clone(),
                fn_name: Symbol::new(env, "transfer"),
                args: (this.clone(), router.router_pair_for(&xlm, &token), amount).into_val(env),
            },
            sub_invocations: vec![env],
        }),
    ]);
    // Whoever called has limited the amount already, and the transaction has a time limit.
    let deadline = env.ledger().timestamp() + 1;
    let amounts = router.swap_exact_tokens_for_tokens(&amount, &dollars.unwrap_or(0), &path, &this, &deadline);
    let brought = dollars.unwrap_or(amounts.get_unchecked(1));
    TokenClient::new(env, &token).transfer(&this, to, &brought);
    brought
}

fn router(env: &Env) -> RouterClient<'_> {
    RouterClient::new(env, &get(env, Key::Router))
}

fn get(env: &Env, key: Key) -> Address {
    env.storage().instance().get(&key).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    use shared::ONE;
    use testkit::Market;

    #[test]
    fn pays_exactly_and_gives_back_what_it_did_not_need() {
        let market = Market::open(ONE / 4);
        let seller = SellerClient::new(&market.env, &market.seller(Seller));
        let (person, shop) = (market.person(1_000, 0), market.person(0, 0));
        let has = |who: &Address| (market.xlm.balance(who), market.dollars.balance(who));

        let quote = seller.quote(&(40 * ONE));
        assert!(quote > 160 * ONE && quote < 162 * ONE); // 0.3%, and what a trade of this size moves.
        assert_eq!(seller.sell_and_pay(&person, &shop, &(40 * ONE), &(170 * ONE)), quote);
        assert_eq!((has(&person), has(&shop)), ((1_000 * ONE - quote, 0), (0, 40 * ONE)));
        let (xlm, dollars) = has(&seller.address);
        assert!(xlm == 0 && dollars < 10); // The exchange rounds, in our favor.

        // A price that is too high leaves everything as it was.
        let result = seller.try_sell_and_pay(&person, &shop, &(40 * ONE), &quote);
        assert_eq!(result, Err(Ok(Error::PriceMoved.into())));
        assert_eq!(has(&person).0, 1_000 * ONE - quote);
    }

    #[test]
    fn sells_what_was_sent_to_it() {
        let market = Market::open(ONE / 4);
        let seller = SellerClient::new(&market.env, &market.seller(Seller));
        let person = market.person(1_000, 0);
        market.xlm.transfer(&person, &seller.address, &(100 * ONE));
        let brought = seller.sell(&(100 * ONE), &person);
        assert!(brought > 24 * ONE && brought < 25 * ONE);
        assert_eq!(market.dollars.balance(&person), brought);
        // There is nothing left to take.
        assert!(seller.try_sell(&ONE, &person).is_err());
    }
}
