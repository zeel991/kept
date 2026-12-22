//! Opens payments. It holds no money, has no owner and can't be changed.
//!
//! Every open payment has a contract to itself, because Blend keeps one loan per address. So one
//! payer's payments can't touch each other, and no payment can touch another payer's. Contracts
//! whose payment is over come back here and are used again, which saves most of the cost.

#![no_std]

use shared::{Keep, PaymentClient, Recipient, Setup, Terms};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, xdr::ToXdr, Address, BytesN,
    ContractExecutable, Env, Vec,
};

#[contracttype]
enum Key {
    Setup,
    Payment,
    Free,
}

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
    pub fn __constructor(env: Env, setup: Setup, payment: BytesN<32>) {
        env.storage().instance().set(&Key::Setup, &setup);
        env.storage().instance().set(&Key::Payment, &payment);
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
        if matches!(recipient, Recipient::Address(_)) && keep.is_none() {
            panic_with_error!(&env, Error::NoPaymentNeeded);
        }
        let mut free = free(&env);
        let payment = match free.pop_back() {
            Some(payment) => {
                env.storage().persistent().set(&Key::Free, &free);
                payment
            }
            None => make(&env, &payer, &salt),
        };
        let terms = Terms { payer: payer.clone(), recipient, amount, expires };
        let number = PaymentClient::new(&env, &payment).open(&Self::setup(env.clone()), &terms, &keep);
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

    /// How many contracts are free to be used again.
    pub fn count_free(env: Env) -> u32 {
        free(&env).len()
    }

    pub fn setup(env: Env) -> Setup {
        env.storage().instance().get(&Key::Setup).unwrap()
    }
}

fn free(env: &Env) -> Vec<Address> {
    env.storage().persistent().get(&Key::Free).unwrap_or(Vec::new(env))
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
