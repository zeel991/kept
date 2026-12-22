//! Opens payments. It holds no money, has no owner and can't be changed.
//!
//! Every payment is its own contract, because Blend keeps one loan per address. So one payer's
//! payments can't touch each other, and no payment can touch another payer's.

#![no_std]

use shared::{Keep, Recipient, Setup, Terms};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, xdr::ToXdr, Address, BytesN,
    ContractExecutable, Env,
};

const DAY_IN_LEDGERS: u32 = 17_280;

#[contracttype]
enum Key {
    Setup,
    Payment,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// Dollars to an address are a plain transfer. There is nothing for a payment to look after.
    NoPaymentNeeded = 1,
}

#[contractevent]
pub struct Opened {
    #[topic]
    pub payer: Address,
    pub payment: Address,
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

    /// Pays `recipient` and returns the payment's address. With `keep`, the payer sets aside XLM
    /// and Blend lends the dollars. Without it, the dollars come from the payer.
    pub fn pay(
        env: Env,
        payer: Address,
        recipient: Recipient,
        amount: i128,
        keep: Option<Keep>,
        expires: u64,
        salt: BytesN<32>,
    ) -> Address {
        payer.require_auth();
        if matches!(recipient, Recipient::Address(_)) && keep.is_none() {
            panic_with_error!(&env, Error::NoPaymentNeeded);
        }
        let storage = env.storage().instance();
        storage.extend_ttl(30 * DAY_IN_LEDGERS, 60 * DAY_IN_LEDGERS);
        let code: BytesN<32> = storage.get(&Key::Payment).unwrap();
        // With the payer in the salt, nobody else can take the address first.
        let mut seed = payer.clone().to_xdr(&env);
        seed.append(salt.as_ref());
        let terms = Terms { payer: payer.clone(), recipient, amount, expires };
        let payment = env
            .deployer()
            .with_current_contract(env.crypto().sha256(&seed))
            .deploy_contract(ContractExecutable::Wasm(code), (Self::setup(env.clone()), terms, keep));
        Opened { payer, payment: payment.clone(), amount }.publish(&env);
        payment
    }

    pub fn setup(env: Env) -> Setup {
        env.storage().instance().get(&Key::Setup).unwrap()
    }
}
