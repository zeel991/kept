//! An exchange that behaves like Soroswap: a pool of two tokens whose product stays the same, a 0.3%
//! fee, and the same rules about who has to sign. The pool and its router are one contract here.

use shared::Router;
use soroban_sdk::{contract, contractimpl, token::TokenClient, vec, Address, Env, Vec};

#[contract]
pub struct TestExchange;

#[contractimpl]
impl Router for TestExchange {
    fn router_pair_for(env: Env, _token_a: Address, _token_b: Address) -> Address {
        env.current_contract_address()
    }

    fn router_get_amounts_in(env: Env, amount_out: i128, path: Vec<Address>) -> Vec<i128> {
        let [sold, bought] = reserves(&env, &path);
        assert!(amount_out < bought, "the pool has too little");
        let amount_in = sold * amount_out * 1000 / ((bought - amount_out) * 997) + 1;
        vec![&env, amount_in, amount_out]
    }

    fn swap_exact_tokens_for_tokens(
        env: Env,
        amount_in: i128,
        amount_out_min: i128,
        path: Vec<Address>,
        to: Address,
        deadline: u64,
    ) -> Vec<i128> {
        to.require_auth();
        let [sold, bought] = reserves(&env, &path);
        let after_fee = amount_in - (amount_in * 3 + 999) / 1000;
        let amount_out = after_fee * bought / (sold + after_fee);
        assert!(env.ledger().timestamp() < deadline && amount_out >= amount_out_min);
        let (this, [sold, bought]) = (env.current_contract_address(), tokens(&env, &path));
        sold.transfer(&to, &this, &amount_in);
        bought.transfer(&this, &to, &amount_out);
        vec![&env, amount_in, amount_out]
    }
}

fn tokens<'a>(env: &Env, path: &Vec<Address>) -> [TokenClient<'a>; 2] {
    [0, 1].map(|i| TokenClient::new(env, &path.get_unchecked(i)))
}

fn reserves(env: &Env, path: &Vec<Address>) -> [i128; 2] {
    tokens(env, path).map(|token| token.balance(&env.current_contract_address()))
}
