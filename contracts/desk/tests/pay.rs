//! Opens payments the way the network does: from the compiled payment contract.
//! `stellar contract build` has to run first.

use desk::{Desk, DeskClient, Error, Rules};
use shared::{Asset, Inbox, Keep, Limits, PriceOf, Recipient, Setup, ONE};
use soroban_sdk::{
    testutils::{Address as _, MockAuth, MockAuthInvoke},
    vec, Address, BytesN, Env, IntoVal,
};
use testkit::{fingerprint, Market, NOW};

mod payment {
    use soroban_sdk::contractclient;
    #[contractclient(name = "Client")]
    #[allow(dead_code)]
    trait Payment {
        fn close(env: soroban_sdk::Env, number: u32, most: i128);
    }
}

const KEEP: Keep = Keep { xlm: 300 * ONE, limits: Limits { low: ONE * 18 / 100, high: ONE * 40 / 100 } };

fn open_desk<'a>(market: &Market<'a>) -> DeskClient<'a> {
    let rules =
        Rules { guardian: Address::generate(&market.env), paused: false, most_each: ONE * ONE, most_total: ONE * ONE };
    open_desk_with(market, rules)
}

fn open_desk_with<'a>(market: &Market<'a>, rules: Rules) -> DeskClient<'a> {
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
        seller: market.seller(seller::Seller),
    };
    DeskClient::new(env, &env.register(Desk, (setup, code, rules)))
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
    let (address, number) = desk.pay(&payer, &to, &(40 * ONE), &Some(KEEP), &0, &salt(&market.env));
    // Exactly one person signed, once.
    let signed: std::vec::Vec<Address> = market.env.auths().into_iter().map(|(who, _)| who).collect();
    assert_eq!(signed.iter().filter(|who| **who == payer).count(), 1);
    assert_eq!(market.dollars.balance(&shop), 40 * ONE);
    let payment = payment::Client::new(&market.env, &address);
    payment.close(&number, &(50 * ONE));
    assert!(market.xlm.balance(&payer) >= 1_000 * ONE - 2);
}

#[test]
fn open_payments_have_their_own_contracts() {
    let market = Market::open(ONE / 4);
    let (env, desk) = (&market.env, open_desk(&market));
    let (ana, ben) = (market.person(0, 100), market.person(0, 100));
    let inbox = Inbox { owner: fingerprint(env, "eve@gmail.com"), keys: vec![env, salt(env)], code: salt(env) };
    let to = Recipient::Email(inbox);
    let pay = |payer: &Address| desk.try_pay(payer, &to, &ONE, &None, &(NOW + 60), &salt(env));
    let first = pay(&ana).unwrap().unwrap();
    // Someone else's payment with the same salt lands elsewhere. The payer's own can't repeat.
    assert_ne!(pay(&ben).unwrap().unwrap(), first);
    assert!(pay(&ana).is_err());
    assert_eq!(market.dollars.balance(&first.0), ONE);
}

#[test]
fn a_contract_is_used_again_when_its_payment_is_over() {
    let market = Market::open(ONE / 4);
    let (env, desk) = (&market.env, open_desk(&market));
    let (ana, ben, shop) = (market.person(1_000, 100), market.person(1_000, 0), market.person(0, 0));
    let to = Recipient::Address(shop.clone());
    let (first, _) = desk.pay(&ana, &to, &(40 * ONE), &Some(KEEP), &0, &salt(env));
    payment::Client::new(env, &first).close(&1, &(50 * ONE));
    assert_eq!(desk.count_free(), 1);
    assert_eq!(desk.pay(&ben, &to, &(40 * ONE), &Some(KEEP), &0, &salt(env)), (first, 2));
    assert_eq!(desk.count_free(), 0);
    assert_eq!(market.dollars.balance(&shop), 80 * ONE);
}

#[test]
fn only_contracts_that_the_desk_made_can_be_used_again() {
    let market = Market::open(ONE / 4);
    let desk = open_desk(&market);
    let stranger = Address::generate(&market.env);
    assert_eq!(desk.try_take_back(&stranger, &salt(&market.env)), Err(Ok(Error::NotOurs.into())));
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

#[test]
fn what_the_payer_signs_works_whichever_free_contract_they_get() {
    // Ben pays a moment before Ana and takes the free contract that Ana's app saw. Ana signed for
    // the desk, not for that contract, so her payment still goes through, in another contract.
    let market = Market::open(ONE / 4);
    let (env, desk) = (&market.env, open_desk(&market));
    let (ana, ben, shop) = (market.person(1_000, 100), market.person(1_000, 0), market.person(0, 0));
    let to = Recipient::Address(shop.clone());
    let (first, _) = desk.pay(&ana, &to, &(40 * ONE), &Some(KEEP), &0, &salt(env));
    payment::Client::new(env, &first).close(&1, &(50 * ONE));
    assert_eq!(desk.pay(&ben, &to, &(40 * ONE), &Some(KEEP), &0, &salt(env)).0, first);

    // No contract is free now, so Ana's payment makes one, with another salt than her first.
    let other = BytesN::from_array(env, &[2; 32]);
    let args = (&ana, &to, 40 * ONE, Some(KEEP), 0u64, &other).into_val(env);
    let send = (&ana, &desk.address, KEEP.xlm).into_val(env);
    let transfer = MockAuthInvoke { contract: &market.xlm.address, fn_name: "transfer", args: send, sub_invokes: &[] };
    let pay = MockAuthInvoke { contract: &desk.address, fn_name: "pay", args, sub_invokes: &[transfer] };
    env.mock_auths(&[MockAuth { address: &ana, invoke: &pay }]);
    let (second, _) = desk.pay(&ana, &to, &(40 * ONE), &Some(KEEP), &0, &other);
    assert_ne!(second, first);
    assert_eq!(market.dollars.balance(&shop), 120 * ONE);
}

#[test]
fn the_guardian_can_stop_new_payments_but_not_the_ones_that_are_open() {
    let market = Market::open(ONE / 4);
    let guardian = Address::generate(&market.env);
    let rules = Rules { guardian: guardian.clone(), paused: false, most_each: 40 * ONE, most_total: 100 * ONE };
    let (env, desk) = (&market.env, open_desk_with(&market, rules));
    let (payer, shop) = (market.person(1_000, 100), market.person(0, 0));
    let to = Recipient::Address(shop.clone());
    let (open, _) = desk.pay(&payer, &to, &(40 * ONE), &Some(KEEP), &0, &salt(env));
    desk.pause(&true);
    assert_eq!(env.auths()[0].0, guardian);
    // Each new contract needs its own salt.
    let pay = |amount: i128, seed: u8| {
        let salt = BytesN::from_array(env, &[seed; 32]);
        desk.try_pay(&payer, &to, &amount, &Some(KEEP), &0, &salt).map(|_| ())
    };
    assert_eq!(pay(10 * ONE, 3), Err(Ok(Error::Paused.into())));
    // The payment that was open before still ends as it should.
    payment::Client::new(env, &open).close(&1, &(50 * ONE));
    assert!(market.xlm.balance(&payer) >= 1_000 * ONE - 2);
    desk.pause(&false);
    assert_eq!(pay(41 * ONE, 4), Err(Ok(Error::TooLarge.into())));
    pay(40 * ONE, 5).unwrap();
    // $80 so far, so $21 more is over the total.
    assert_eq!(pay(21 * ONE, 6), Err(Ok(Error::TooLarge.into())));
    desk.set_most(&(40 * ONE), &(200 * ONE));
    pay(21 * ONE, 7).unwrap();
    assert_eq!(desk.total(), 101 * ONE);
}

#[test]
#[should_panic(expected = "Unauthorized")]
fn only_the_guardian_can_stop_payments() {
    let market = Market::open(ONE / 4);
    let desk = open_desk(&market);
    market.env.set_auths(&[]);
    desk.pause(&true);
}
