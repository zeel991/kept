//! An exchange that behaves like Soroswap: a pool of two tokens whose product stays the same, a 0.3%
//! fee, and the same rules about who has to sign. The pool and its router are one contract here.

use shared::{Pool, Router};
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

/// A pool that behaves like Aquarius's: the same product, a 0.1% fee, and whole numbers without a sign.
#[contract]
pub struct TestPool;

#[contractimpl]
impl TestPool {
    pub fn __constructor(env: Env, tokens: Vec<Address>) {
        env.storage().instance().set(&"tokens", &tokens);
    }
}

#[contractimpl]
impl Pool for TestPool {
    fn get_tokens(env: Env) -> Vec<Address> {
        env.storage().instance().get(&"tokens").unwrap()
    }

    fn estimate_swap_strict_receive(env: Env, in_idx: u32, out_idx: u32, out_amount: u128) -> u128 {
        let [sold, bought] = reserves(&env, &pair(&env, in_idx, out_idx)).map(|amount| amount as u128);
        assert!(out_amount < bought, "the pool has too little");
        sold * out_amount * 1000 / ((bought - out_amount) * 999) + 1
    }

    fn swap(env: Env, user: Address, in_idx: u32, out_idx: u32, in_amount: u128, out_min: u128) -> u128 {
        user.require_auth();
        let path = pair(&env, in_idx, out_idx);
        let [sold, bought] = reserves(&env, &path).map(|amount| amount as u128);
        let after_fee = in_amount * 999;
        let out = after_fee * bought / (sold * 1000 + after_fee);
        assert!(out >= out_min);
        let (this, [sold, bought]) = (env.current_contract_address(), tokens(&env, &path));
        sold.transfer(&user, &this, &(in_amount as i128));
        bought.transfer(&this, &user, &(out as i128));
        out
    }
}

fn pair(env: &Env, sold: u32, bought: u32) -> Vec<Address> {
    let tokens = TestPool::get_tokens(env.clone());
    vec![env, tokens.get_unchecked(sold), tokens.get_unchecked(bought)]
}

fn tokens<'a>(env: &Env, path: &Vec<Address>) -> [TokenClient<'a>; 2] {
    [0, 1].map(|i| TokenClient::new(env, &path.get_unchecked(i)))
}

fn reserves(env: &Env, path: &Vec<Address>) -> [i128; 2] {
    tokens(env, path).map(|token| token.balance(&env.current_contract_address()))
}
