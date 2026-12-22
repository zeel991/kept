//! Sells just enough XLM on Soroswap to pay someone, in one transaction.
//!
//! Soroswap's router only pays out to whoever signs, so this passes the dollars on. It never holds
//! any money, and the payer signs for exactly this sale and this payment.

#![no_std]

use soroban_sdk::{contract, contractclient, contractimpl, contracttype, token::TokenClient, vec, Address, Env, Vec};

/// The part of Soroswap's router that this uses. A call that goes wrong stops the transaction.
#[contractclient(name = "RouterClient")]
pub trait Router {
    fn swap_tokens_for_exact_tokens(
        env: Env,
        amount_out: i128,
        amount_in_max: i128,
        path: Vec<Address>,
        to: Address,
        deadline: u64,
    ) -> Vec<i128>;
}

#[contracttype]
enum Key {
    Router,
    Xlm,
    Dollars,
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

    /// Pays `to` exactly `dollars`, and returns how much XLM that took, which is never over `most`.
    pub fn sell_and_pay(env: Env, person: Address, to: Address, dollars: i128, most: i128) -> i128 {
        person.require_auth();
        let get = |key: Key| -> Address { env.storage().instance().get(&key).unwrap() };
        let (xlm, token) = (get(Key::Xlm), get(Key::Dollars));
        let path = vec![&env, xlm, token.clone()];
        // The transaction has a time limit of its own.
        let deadline = env.ledger().timestamp() + 1;
        let amounts = RouterClient::new(&env, &get(Key::Router))
            .swap_tokens_for_exact_tokens(&dollars, &most, &path, &person, &deadline);
        TokenClient::new(&env, &token).transfer(&person, &to, &dollars);
        amounts.get_unchecked(0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use shared::ONE;
    use soroban_sdk::{testutils::Address as _, token::StellarAssetClient};

    /// Takes 10 XLM for a dollar, with the same rules about who signs as Soroswap's router.
    #[contract]
    struct TestRouter;

    #[contractimpl]
    impl Router for TestRouter {
        fn swap_tokens_for_exact_tokens(
            env: Env,
            amount_out: i128,
            amount_in_max: i128,
            path: Vec<Address>,
            to: Address,
            deadline: u64,
        ) -> Vec<i128> {
            to.require_auth();
            let (this, amount_in) = (env.current_contract_address(), amount_out * 10);
            assert!(env.ledger().timestamp() < deadline && amount_in <= amount_in_max);
            TokenClient::new(&env, &path.get_unchecked(0)).transfer(&to, &this, &amount_in);
            TokenClient::new(&env, &path.get_unchecked(1)).transfer(&this, &to, &amount_out);
            vec![&env, amount_in, amount_out]
        }
    }

    #[test]
    fn pays_exactly_and_sells_no_more_than_it_needs() {
        let env = Env::default();
        env.mock_all_auths();
        let token = || env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
        let (xlm, dollars, router) = (token(), token(), env.register(TestRouter, ()));
        let seller = SellerClient::new(&env, &env.register(Seller, (&router, &xlm, &dollars)));
        let (person, shop) = (Address::generate(&env), Address::generate(&env));
        StellarAssetClient::new(&env, &xlm).mint(&person, &(1_000 * ONE));
        StellarAssetClient::new(&env, &dollars).mint(&router, &(100 * ONE));
        let has =
            |who: &Address| (TokenClient::new(&env, &xlm).balance(who), TokenClient::new(&env, &dollars).balance(who));

        assert_eq!(seller.sell_and_pay(&person, &shop, &(40 * ONE), &(404 * ONE)), 400 * ONE);
        assert_eq!((has(&person), has(&shop)), ((600 * ONE, 0), (0, 40 * ONE)));
        assert_eq!(has(&seller.address), (0, 0));

        // A price that is too high, or a market that has run out, leaves everything as it was.
        assert!(seller.try_sell_and_pay(&person, &shop, &(40 * ONE), &(399 * ONE)).is_err());
        assert!(seller.try_sell_and_pay(&person, &shop, &(60 * ONE + 1), &(1_000 * ONE)).is_err());
        assert_eq!((has(&person), has(&shop)), ((600 * ONE, 0), (0, 40 * ONE)));
    }
}
