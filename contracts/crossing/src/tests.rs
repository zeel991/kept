extern crate std;

use super::*;
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
    Address, BytesN, Env,
};

const ONE: i128 = 10_000_000;

/// Stands in for Circle's TokenMessengerMinter: takes the USDC as Circle's does, and remembers
/// what it was asked.
#[contract]
struct Messenger;

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
struct Burn {
    caller: Address,
    amount: i128,
    domain: u32,
    recipient: BytesN<32>,
    token: Address,
    destination_caller: BytesN<32>,
    max_fee: i128,
    threshold: u32,
}

#[contractimpl]
impl Messenger {
    #[allow(clippy::too_many_arguments)]
    pub fn deposit_for_burn(
        env: Env,
        caller: Address,
        amount: i128,
        domain: u32,
        recipient: BytesN<32>,
        token: Address,
        destination_caller: BytesN<32>,
        max_fee: i128,
        threshold: u32,
    ) -> u64 {
        caller.require_auth();
        let this = env.current_contract_address();
        TokenClient::new(&env, &token).transfer_from(&this, &caller, &this, &amount);
        let burn = Burn { caller, amount, domain, recipient, token, destination_caller, max_fee, threshold };
        env.storage().instance().set(&0u32, &burn);
        7
    }

    pub fn last(env: Env) -> Burn {
        env.storage().instance().get(&0u32).unwrap()
    }
}

/// Stands in for Pata's trading contract and its seller: pays `to` from dollars that it holds.
#[contract]
struct Pays;

#[contractimpl]
impl Pays {
    pub fn pay(env: Env, person: Address, _number: u32, to: Address, dollars: i128, _most: i128) -> i128 {
        person.require_auth();
        Self::give(&env, &to, dollars);
        dollars
    }

    pub fn sell_and_pay(env: Env, person: Address, to: Address, dollars: i128, _most: i128) -> i128 {
        person.require_auth();
        Self::give(&env, &to, dollars);
        dollars
    }

    pub fn set_token(env: Env, token: Address) {
        env.storage().instance().set(&0u32, &token);
    }
}

impl Pays {
    fn give(env: &Env, to: &Address, dollars: i128) {
        let token: Address = env.storage().instance().get(&0u32).unwrap();
        TokenClient::new(env, &token).transfer(&env.current_contract_address(), to, &dollars);
    }
}

struct Scene {
    env: Env,
    dollars: Address,
    usdc: Address,
    messenger: MessengerClient<'static>,
    crossing: CrossingClient<'static>,
    person: Address,
}

fn scene(float: i128) -> Scene {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_sequence_number(1000);
    let admin = Address::generate(&env);
    let dollars = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = env.register_stellar_asset_contract_v2(admin).address();
    let messenger = MessengerClient::new(&env, &env.register(Messenger, ()));
    let source = PaysClient::new(&env, &env.register(Pays, ()));
    source.set_token(&dollars);
    StellarAssetClient::new(&env, &dollars).mint(&source.address, &(1000 * ONE));
    let setup = Setup {
        dollars: dollars.clone(),
        usdc: usdc.clone(),
        messenger: messenger.address.clone(),
        trading: source.address.clone(),
        seller: source.address.clone(),
        most: 100 * ONE,
    };
    let crossing = CrossingClient::new(&env, &env.register(Crossing, (setup,)));
    StellarAssetClient::new(&env, &usdc).mint(&crossing.address, &float);
    let person = Address::generate(&env);
    StellarAssetClient::new(&env, &dollars).mint(&person, &(50 * ONE));
    Scene { env, dollars, usdc, messenger, crossing, person }
}

fn to(env: &Env) -> BytesN<32> {
    let mut bytes = [0u8; 32];
    bytes[12..].copy_from_slice(&[0xab; 20]);
    BytesN::from_array(env, &bytes)
}

fn balance(env: &Env, token: &Address, who: &Address) -> i128 {
    TokenClient::new(env, token).balance(who)
}

#[test]
fn burns_the_same_dollars_for_an_address_on_another_chain() {
    let s = scene(20 * ONE);
    let burnt = s.crossing.send(&s.person, &Source::Dollars, &(5 * ONE), &26, &to(&s.env), &0);
    assert_eq!(burnt, 5 * ONE);
    let burn = s.messenger.last();
    assert_eq!(burn.caller, s.crossing.address);
    assert_eq!((burn.amount, burn.domain, burn.recipient), (5 * ONE, 26, to(&s.env)));
    assert_eq!(burn.token, s.usdc);
    assert_eq!(burn.destination_caller, BytesN::from_array(&s.env, &[0; 32]));
    assert_eq!((burn.max_fee, burn.threshold), (0, 2000));
    assert_eq!(balance(&s.env, &s.dollars, &s.person), 45 * ONE);
    assert_eq!(s.crossing.float(), 15 * ONE);
    assert_eq!(balance(&s.env, &s.usdc, &s.messenger.address), 5 * ONE);
}

#[test]
fn pays_out_of_a_trade_or_a_sale_in_the_same_call() {
    let s = scene(20 * ONE);
    s.crossing.send(&s.person, &Source::Trade(3, 6 * ONE), &(2 * ONE), &6, &to(&s.env), &0);
    s.crossing.send(&s.person, &Source::Sale(40 * ONE), &(3 * ONE), &0, &to(&s.env), &0);
    assert_eq!(s.crossing.float(), 15 * ONE);
    assert_eq!(balance(&s.env, &s.dollars, &s.person), 50 * ONE);
    assert_eq!(balance(&s.env, &s.dollars, &s.crossing.address), 5 * ONE);
}

#[test]
fn rounds_down_to_the_six_decimals_that_cross() {
    let s = scene(20 * ONE);
    let burnt = s.crossing.send(&s.person, &Source::Dollars, &(ONE + 7), &26, &to(&s.env), &0);
    assert_eq!(burnt, ONE);
    assert_eq!(s.messenger.last().amount, ONE);
}

#[test]
fn refuses_what_it_cant_cover_or_send() {
    let s = scene(3 * ONE);
    let refused = |amount: i128, recipient: BytesN<32>, fee: i128| {
        s.crossing.try_send(&s.person, &Source::Dollars, &amount, &26, &recipient, &fee).err().unwrap().unwrap()
    };
    let none = BytesN::from_array(&s.env, &[0; 32]);
    assert_eq!(refused(4 * ONE, to(&s.env), 0), Error::Float.into());
    assert_eq!(refused(0, to(&s.env), 0), Error::Amount.into());
    assert_eq!(refused(101 * ONE, to(&s.env), 0), Error::Amount.into());
    assert_eq!(refused(ONE, to(&s.env), ONE), Error::Amount.into());
    assert_eq!(refused(ONE, none, 0), Error::Recipient.into());
    // Nothing moved.
    assert_eq!(balance(&s.env, &s.dollars, &s.person), 50 * ONE);
    assert_eq!(s.crossing.float(), 3 * ONE);
}

#[test]
fn only_the_person_can_send_their_dollars() {
    let s = scene(20 * ONE);
    s.env.set_auths(&[]);
    assert!(s.crossing.try_send(&s.person, &Source::Dollars, &ONE, &26, &to(&s.env), &0).is_err());
}
