//! Pays an address on another chain, out of anything that Pata pays from, in one transaction.
//!
//! The dollars come from the person (their own, a trade that partly closes, or XLM that is sold).
//! The same amount of USDC leaves through Circle's CCTP: it is burnt here, and Circle mints it to
//! the address on the other chain once its attestation is ready. Anyone can finish that last step
//! there, so nobody has to trust this contract with it.
//!
//! On the test network Pata's dollars are Blend's test token, not Circle's test USDC. So this
//! contract keeps a float of Circle's test USDC, filled from Circle's public faucet, and swaps one
//! for the other at one to one. On the real network both are the same USDC and the float is empty.
//!
//! It has no owner. It holds the float and the dollars that it swapped, and nothing else.

#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token::TokenClient, vec,
    Address, BytesN, Env, IntoVal, Symbol, Val,
};

/// Circle waits for the burn to be final before it signs. It is the only kind that Stellar has.
const FINAL: u32 = 2000;
/// How long the allowance for Circle's contract lasts, in ledgers. It is used in the same call.
const ALLOWANCE: u32 = 100;
const RENEW_BELOW: u32 = 17_280 * 7;
const KEEP_FOR: u32 = 17_280 * 30;

#[contracttype]
#[derive(Clone)]
pub struct Setup {
    /// What the person pays with.
    pub dollars: Address,
    /// Circle's USDC, which crosses.
    pub usdc: Address,
    /// Circle's TokenMessengerMinter.
    pub messenger: Address,
    /// Pata's trading contract, for paying out of a trade.
    pub trading: Address,
    /// Pata's seller, for paying by selling XLM.
    pub seller: Address,
    /// The most that one payment may send, in dollars with seven decimals.
    pub most: i128,
}

/// Where the dollars come from.
#[contracttype]
#[derive(Clone)]
pub enum Source {
    /// The person's own dollars.
    Dollars,
    /// A trade, of which just enough closes. `most` is the most of it that may close.
    Trade(u32, i128),
    /// XLM, of which just enough is sold. `most` is the most XLM that may be sold.
    Sale(i128),
}

#[contracttype]
enum Key {
    Setup,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// Nothing to send, or more than one payment may send.
    Amount = 1,
    /// The address on the other chain is empty.
    Recipient = 2,
    /// The float of USDC is too small for this payment right now.
    Float = 3,
}

#[contractevent]
pub struct Sent {
    #[topic]
    pub person: Address,
    pub domain: u32,
    pub recipient: BytesN<32>,
    pub amount: i128,
}

#[contract]
pub struct Crossing;

#[contractimpl]
impl Crossing {
    pub fn __constructor(env: Env, setup: Setup) {
        env.storage().instance().set(&Key::Setup, &setup);
    }

    /// Sends `amount` dollars (seven decimals) to `recipient` on the chain whose CCTP domain is
    /// `domain`, and returns what was burnt. `recipient` is the address there, left-padded to 32
    /// bytes. Circle's fee, at most `max_fee`, comes out of what is minted there. CCTP counts six
    /// decimals, so a seventh is rounded down and stays here.
    pub fn send(
        env: Env,
        person: Address,
        source: Source,
        amount: i128,
        domain: u32,
        recipient: BytesN<32>,
        max_fee: i128,
    ) -> i128 {
        person.require_auth();
        env.storage().instance().extend_ttl(RENEW_BELOW, KEEP_FOR);
        let setup = Self::setup(env.clone());
        if amount <= 0 || amount > setup.most || max_fee < 0 || max_fee >= amount {
            panic_with_error!(&env, Error::Amount);
        }
        if recipient == BytesN::from_array(&env, &[0; 32]) {
            panic_with_error!(&env, Error::Recipient);
        }
        let this = env.current_contract_address();
        let burnt = amount - amount % 10;
        let usdc = TokenClient::new(&env, &setup.usdc);
        if usdc.balance(&this) < burnt {
            panic_with_error!(&env, Error::Float);
        }

        let dollars = TokenClient::new(&env, &setup.dollars);
        let before = dollars.balance(&this);
        match source {
            Source::Dollars => dollars.transfer(&person, &this, &amount),
            Source::Trade(number, most) => {
                let args = vec![
                    &env,
                    person.into_val(&env),
                    number.into_val(&env),
                    this.into_val(&env),
                    amount.into_val(&env),
                    most.into_val(&env),
                ];
                env.invoke_contract::<Val>(&setup.trading, &Symbol::new(&env, "pay"), args);
            }
            Source::Sale(most) => {
                let args =
                    vec![&env, person.into_val(&env), this.into_val(&env), amount.into_val(&env), most.into_val(&env)];
                env.invoke_contract::<Val>(&setup.seller, &Symbol::new(&env, "sell_and_pay"), args);
            }
        }
        // Whatever the source, exactly `amount` dollars have to have arrived.
        if dollars.balance(&this) - before != amount {
            panic_with_error!(&env, Error::Amount);
        }

        let expiration = env.ledger().sequence() + ALLOWANCE;
        usdc.approve(&this, &setup.messenger, &burnt, &expiration);
        let anyone = BytesN::from_array(&env, &[0; 32]);
        let args = vec![
            &env,
            this.into_val(&env),
            burnt.into_val(&env),
            domain.into_val(&env),
            recipient.clone().into_val(&env),
            setup.usdc.into_val(&env),
            anyone.into_val(&env),
            max_fee.into_val(&env),
            FINAL.into_val(&env),
        ];
        env.invoke_contract::<Val>(&setup.messenger, &Symbol::new(&env, "deposit_for_burn"), args);
        Sent { person, domain, recipient, amount: burnt }.publish(&env);
        burnt
    }

    /// How much can cross right now.
    pub fn float(env: Env) -> i128 {
        let setup = Self::setup(env.clone());
        TokenClient::new(&env, &setup.usdc).balance(&env.current_contract_address())
    }

    pub fn setup(env: Env) -> Setup {
        env.storage().instance().get(&Key::Setup).unwrap()
    }
}

#[cfg(test)]
mod tests;
