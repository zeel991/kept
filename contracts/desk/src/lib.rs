//! Opens payments. It holds no money between calls, and its code can't be changed.
//!
//! A guardian can stop new payments, and set how large they may be, one by one and all together.
//! That is for the first weeks on the real network. The guardian can't touch a payment that is
//! open, or any money: every payment can still be collected, taken back, settled and closed.
//!
//! Every open payment has a contract to itself, because Blend keeps one loan per address. So one
//! payer's payments can't touch each other, and no payment can touch another payer's. Contracts
//! whose payment is over come back here and are used again, which saves most of the cost.

#![no_std]

use shared::{Keep, PaymentClient, Recipient, Setup, Terms};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token::TokenClient,
    xdr::ToXdr, Address, BytesN, ContractExecutable, Env, Vec,
};

#[contracttype]
enum Key {
    Setup,
    Payment,
    Free,
    Rules,
    /// Dollars of all payments so far.
    Total,
}

/// What the guardian decides.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rules {
    pub guardian: Address,
    /// No new payments while this is true.
    pub paused: bool,
    /// The most dollars that one payment may carry.
    pub most_each: i128,
    /// The most dollars that all payments together may have carried, since the start.
    pub most_total: i128,
}

/// Stored data lives this many ledgers, about 30 days, and is renewed whenever the desk is used.
const KEEP_FOR: u32 = 518_400;
const RENEW_BELOW: u32 = 432_000;

/// More free contracts than this aren't remembered, so that the list stays cheap to store.
const MOST_FREE: u32 = 100;

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// Dollars to an address are a plain transfer. There is nothing for a payment to look after.
    NoPaymentNeeded = 1,
    /// This desk didn't make that contract.
    NotOurs = 2,
    /// The guardian has stopped new payments for now.
    Paused = 3,
    /// The payment is larger than the guardian allows, alone or with the payments before it.
    TooLarge = 4,
}

#[contractevent]
pub struct Opened {
    #[topic]
    pub payer: Address,
    pub payment: Address,
    pub number: u32,
    pub amount: i128,
}

#[contract]
pub struct Desk;

#[contractimpl]
impl Desk {
    /// `payment` is the hash of the payment contract's code.
    pub fn __constructor(env: Env, setup: Setup, payment: BytesN<32>, rules: Rules) {
        env.storage().instance().set(&Key::Setup, &setup);
        env.storage().instance().set(&Key::Payment, &payment);
        env.storage().instance().set(&Key::Rules, &rules);
        env.storage().instance().set(&Key::Total, &0i128);
    }

    /// Pays `recipient`, and returns the payment's contract and its number there. With `keep`, the
    /// payer sets aside XLM and Blend lends the dollars. Without it, the dollars come from the payer.
    ///
    /// `salt` is only for when no contract is free, and a new one is needed.
    pub fn pay(
        env: Env,
        payer: Address,
        recipient: Recipient,
        amount: i128,
        keep: Option<Keep>,
        expires: u64,
        salt: BytesN<32>,
    ) -> (Address, u32) {
        payer.require_auth();
        env.storage().instance().extend_ttl(RENEW_BELOW, KEEP_FOR);
        if matches!(recipient, Recipient::Address(_)) && keep.is_none() {
            panic_with_error!(&env, Error::NoPaymentNeeded);
        }
        let rules = Self::rules(env.clone());
        let total = env.storage().instance().get::<_, i128>(&Key::Total).unwrap() + amount.max(0);
        require(&env, !rules.paused, Error::Paused);
        require(&env, amount <= rules.most_each && total <= rules.most_total, Error::TooLarge);
        env.storage().instance().set(&Key::Total, &total);
        let mut free = free(&env);
        let payment = match free.pop_back() {
            Some(payment) => {
                env.storage().persistent().set(&Key::Free, &free);
                payment
            }
            None => make(&env, &payer, &salt),
        };
        // The money comes here first, so that what the payer signs names this desk and not one of
        // the free contracts, which someone else's payment may take a moment earlier.
        let setup = Self::setup(env.clone());
        let (token, money) = match &keep {
            Some(keep) => (&setup.xlm, keep.xlm),
            None => (&setup.dollars, amount),
        };
        let (token, desk) = (TokenClient::new(&env, token), env.current_contract_address());
        token.transfer(&payer, &desk, &money);
        token.transfer(&desk, &payment, &money);
        let terms = Terms { payer: payer.clone(), recipient, amount, expires };
        let number = PaymentClient::new(&env, &payment).open(&setup, &terms, &keep);
        Opened { payer, payment: payment.clone(), number, amount }.publish(&env);
        (payment, number)
    }

    /// A payment that is over hands in its contract. `salt` shows that this desk made it, and
    /// such a contract only calls this when it is empty.
    pub fn take_back(env: Env, payment: Address, salt: BytesN<32>) {
        payment.require_auth();
        if env.deployer().with_current_contract(salt).deployed_address() != payment {
            panic_with_error!(&env, Error::NotOurs);
        }
        let mut free = free(&env);
        if free.len() < MOST_FREE {
            free.push_back(payment);
            env.storage().persistent().set(&Key::Free, &free);
        }
    }

    /// The guardian stops new payments, or lets them start again.
    pub fn pause(env: Env, paused: bool) {
        let rules = Self::rules(env.clone());
        rules.guardian.require_auth();
        env.storage().instance().set(&Key::Rules, &Rules { paused, ..rules });
    }

    /// The guardian sets how large payments may be.
    pub fn set_most(env: Env, most_each: i128, most_total: i128) {
        let rules = Self::rules(env.clone());
        rules.guardian.require_auth();
        env.storage().instance().set(&Key::Rules, &Rules { most_each, most_total, ..rules });
    }

    pub fn rules(env: Env) -> Rules {
        env.storage().instance().get(&Key::Rules).unwrap()
    }

    /// Dollars of all payments so far.
    pub fn total(env: Env) -> i128 {
        env.storage().instance().get(&Key::Total).unwrap()
    }

    /// How many contracts are free to be used again.
    pub fn count_free(env: Env) -> u32 {
        free(&env).len()
    }

    pub fn setup(env: Env) -> Setup {
        env.storage().instance().get(&Key::Setup).unwrap()
    }
}

fn free(env: &Env) -> Vec<Address> {
    let storage = env.storage().persistent();
    if storage.has(&Key::Free) {
        storage.extend_ttl(&Key::Free, RENEW_BELOW, KEEP_FOR);
    }
    storage.get(&Key::Free).unwrap_or(Vec::new(env))
}

fn require(env: &Env, is_true: bool, error: Error) {
    if !is_true {
        panic_with_error!(env, error);
    }
}

fn make(env: &Env, payer: &Address, salt: &BytesN<32>) -> Address {
    let code: BytesN<32> = env.storage().instance().get(&Key::Payment).unwrap();
    // With the payer in the salt, nobody else can take the address first.
    let mut seed = payer.clone().to_xdr(env);
    seed.append(salt.as_ref());
    let salt: BytesN<32> = env.crypto().sha256(&seed).into();
    env.deployer()
        .with_current_contract(salt.clone())
        .deploy_contract(ContractExecutable::Wasm(code), (env.current_contract_address(), salt))
}
