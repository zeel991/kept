//! Opens payments the way the network does: from the compiled payment contract.
//! `stellar contract build` has to run first.

use desk::{Desk, DeskClient, Error};
use shared::{Asset, Inbox, Keep, Limits, PriceOf, Recipient, Setup, ONE};
use soroban_sdk::{testutils::Address as _, vec, Address, BytesN, Env};
use testkit::{fingerprint, Market, NOW};

mod payment {
    use soroban_sdk::contractclient;
    #[contractclient(name = "Client")]
    #[allow(dead_code)]
    trait Payment {
        fn terms(env: soroban_sdk::Env) -> shared::Terms;
        fn is_waiting(env: soroban_sdk::Env) -> bool;
        fn close(env: soroban_sdk::Env, most: i128);
    }
}

const KEEP: Keep = Keep { xlm: 300 * ONE, limits: Limits { low: ONE * 18 / 100, high: ONE * 40 / 100 } };

fn open_desk<'a>(market: &Market<'a>) -> DeskClient<'a> {
    let env = &market.env;
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/wasm32v1-none/release/payment.wasm");
    let code = std::fs::read(path).expect("run `stellar contract build` first");
    let code = env.deployer().upload_contract_wasm(code.as_slice());
    let setup = Setup {
        pool: market.pool.clone(),
        dollars: market.dollars.address.clone(),
        xlm: market.xlm.address.clone(),
        feed: market.feed.address.clone(),
        price_of: PriceOf::Asset(Asset::Stellar(market.xlm.address.clone())),
        mail: env.register(mail::Mail, ()),
    };
    DeskClient::new(env, &env.register(Desk, (setup, code)))
}

fn salt(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[1; 32])
}

#[test]
fn one_signature_pays_the_shop_and_keeps_the_xlm() {
    let market = Market::open(ONE / 4);
    let desk = open_desk(&market);
    let (payer, shop) = (market.person(1_000, 100), market.person(0, 0));
    let to = Recipient::Address(shop.clone());
    let address = desk.pay(&payer, &to, &(40 * ONE), &Some(KEEP), &0, &salt(&market.env));
    // Exactly one person signed, once.
    let signed: std::vec::Vec<Address> = market.env.auths().into_iter().map(|(who, _)| who).collect();
    assert_eq!(signed.iter().filter(|who| **who == payer).count(), 1);
    assert_eq!(market.dollars.balance(&shop), 40 * ONE);
    let payment = payment::Client::new(&market.env, &address);
    assert_eq!((payment.terms().payer, payment.is_waiting()), (payer.clone(), false));
    payment.close(&(50 * ONE));
    assert!(market.xlm.balance(&payer) >= 1_000 * ONE - 2);
}

#[test]
fn each_payment_has_its_own_address() {
    let market = Market::open(ONE / 4);
    let (env, desk) = (&market.env, open_desk(&market));
    let (ana, ben) = (market.person(0, 100), market.person(0, 100));
    let inbox = Inbox { owner: fingerprint(env, "eve@gmail.com"), keys: vec![env, salt(env)] };
    let to = Recipient::Email(inbox);
    let pay = |payer: &Address| desk.try_pay(payer, &to, &ONE, &None, &(NOW + 60), &salt(env));
    let first = pay(&ana).unwrap().unwrap();
    // Someone else's payment with the same salt lands elsewhere. The payer's own can't repeat.
    assert_ne!(pay(&ben).unwrap().unwrap(), first);
    assert!(pay(&ana).is_err());
    assert_eq!(market.dollars.balance(&first), ONE);
}

#[test]
fn dollars_to_an_address_need_no_payment() {
    let market = Market::open(ONE / 4);
    let desk = open_desk(&market);
    let payer = market.person(0, 100);
    let to = Recipient::Address(Address::generate(&market.env));
    let result = desk.try_pay(&payer, &to, &ONE, &None, &0, &salt(&market.env));
    assert_eq!(result, Err(Ok(Error::NoPaymentNeeded.into())));
}
