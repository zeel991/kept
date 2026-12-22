extern crate std;

use crate::{Error, Payment, PaymentClient};
use shared::{Asset, Ending, Handle, Inbox, Keep, Limits, PriceOf, Recipient, Setup, SignedMail, Terms, ONE};
use soroban_sdk::{vec, Address, BytesN, Env};
use std::{format, string::String, sync::LazyLock};
use testkit::{ending, fingerprint, Market, Provider, NOW};

const DAY: u64 = 86_400;
const PRICE: i128 = ONE * 25 / 100;

static GMAIL: LazyLock<Provider> = LazyLock::new(|| Provider::new("gmail.com", 1));
static X: LazyLock<Provider> = LazyLock::new(|| Provider::new("x.com", 2));

/// $40, with 300 XLM ($75) kept behind it, sold at $0.18 or at $0.40.
struct Scene<'a> {
    market: Market<'a>,
    setup: Setup,
    desk: Address,
    payer: Address,
    shop: Address,
    helper: Address,
}

const LIMITS: Limits = Limits { low: ONE * 18 / 100, high: ONE * 40 / 100 };
const KEEP: Keep = Keep { xlm: 300 * ONE, limits: LIMITS };

impl Scene<'_> {
    fn new() -> Self {
        let market = Market::open(PRICE);
        let env = market.env.clone();
        let setup = Setup {
            pool: market.pool.clone(),
            dollars: market.dollars.address.clone(),
            xlm: market.xlm.address.clone(),
            feed: market.feed.address.clone(),
            price_of: PriceOf::Asset(Asset::Stellar(market.xlm.address.clone())),
            mail: env.register(mail::Mail, ()),
        };
        let (payer, shop, helper) = (market.person(1_000, 100), market.person(0, 0), market.person(0, 1_000));
        // This desk only answers for the setup. The desk's own tests open payments through it.
        let desk = env.register(desk::Desk, (&setup, BytesN::from_array(&env, &[0; 32])));
        Self { market, setup, desk, payer, shop, helper }
    }

    fn env(&self) -> &Env {
        &self.market.env
    }

    fn pay(&self, recipient: Recipient, keep: Option<Keep>) -> PaymentClient<'_> {
        let terms = Terms { payer: self.payer.clone(), recipient, amount: 40 * ONE, expires: NOW + 7 * DAY };
        // On the network, the payer signs for the desk's call and what follows from it. Here there
        // is no desk, so the token transfers inside have nothing to follow from.
        self.env().mock_all_auths_allowing_non_root_auth();
        let payment = self.env().register(Payment, (&self.desk, &self.setup, terms, keep));
        self.env().mock_all_auths();
        PaymentClient::new(self.env(), &payment)
    }

    fn pay_shop(&self) -> PaymentClient<'_> {
        self.pay(Recipient::Address(self.shop.clone()), Some(KEEP))
    }

    fn pay_ana(&self, keep: Option<Keep>) -> PaymentClient<'_> {
        self.pay(Recipient::Email(self.ana()), keep)
    }

    fn pay_handle(&self) -> PaymentClient<'_> {
        let env = self.env();
        let handle = Handle {
            name: fingerprint(env, "ana_01"),
            x_keys: vec![env, X.key_id(env)],
            mail_keys: vec![env, GMAIL.key_id(env)],
        };
        self.pay(Recipient::Handle(handle), None)
    }

    fn ana(&self) -> Inbox {
        let env = self.env();
        Inbox { owner: fingerprint(env, "ana@gmail.com"), keys: vec![env, GMAIL.key_id(env)] }
    }

    /// The email that collects `payment`, from `from`.
    fn letter(&self, from: &str, payment: &Address, to: &Address) -> SignedMail {
        let subject = format!("subject:Claim {} to {}", text(payment), text(to));
        GMAIL.sign(self.env(), &["to:claims@example.com", &subject, &format!("from:{from}")], b"\r\n", NOW)
    }

    fn dollars(&self, who: &Address) -> i128 {
        self.market.dollars.balance(who)
    }

    fn xlm(&self, who: &Address) -> i128 {
        self.market.xlm.balance(who)
    }

    /// After a payment ends, nothing may stay behind in it or in the pool.
    fn assert_empty(&self, payment: &Address) {
        assert_eq!((self.dollars(payment), self.xlm(payment)), (0, 0));
        assert!(!self.market.has_position(payment));
    }
}

fn text(address: &Address) -> String {
    let mut bytes = [0; 56];
    address.to_string().copy_into_slice(&mut bytes);
    String::from_utf8(bytes.to_vec()).unwrap()
}

/// The error that a call must fail with.
macro_rules! refused {
    ($call:expr, $error:expr) => {
        assert_eq!($call.map(|_| ()).unwrap_err().unwrap(), $error.into())
    };
}

fn near(a: i128, b: i128, room: i128) -> bool {
    (a - b).abs() <= room
}

// Paying a shop.

#[test]
fn the_shop_is_paid_at_once_and_the_xlm_is_kept() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    assert_eq!(scene.dollars(&scene.shop), 40 * ONE);
    assert_eq!(scene.dollars(&scene.payer), 100 * ONE);
    assert_eq!(scene.xlm(&scene.payer), 700 * ONE);
    assert!(!payment.is_waiting());
    let loan = payment.loan().unwrap();
    assert!(near(loan.owed, 40 * ONE, 2) && near(loan.xlm, 300 * ONE, 2));
    assert_eq!((loan.limits, payment.price()), (LIMITS, PRICE));
}

#[test]
fn the_low_limit_sells_only_what_the_loan_needs() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    refused!(payment.try_settle(&scene.helper, &(100 * ONE)), Error::WithinLimits);
    scene.market.set_price(LIMITS.low);
    payment.settle(&scene.helper, &(100 * ONE));
    // $40 at $0.18 is 222.2 XLM, and the helper gets 0.5% more.
    let sold = 40 * ONE * 100 / 18 * 1005 / 1000;
    assert!(near(scene.xlm(&scene.helper), sold, 20));
    assert!(near(scene.xlm(&scene.payer), 1_000 * ONE - sold, 20));
    assert!(near(scene.dollars(&scene.helper), 960 * ONE, 2));
    assert_eq!(scene.dollars(&scene.payer), 100 * ONE);
    scene.assert_empty(&payment.address);
    refused!(payment.try_settle(&scene.helper, &(100 * ONE)), Error::NoLoan);
}

#[test]
fn the_high_limit_costs_less_xlm_than_selling_at_first() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    scene.market.wait_days(3);
    scene.market.set_price(LIMITS.high);
    payment.settle(&scene.helper, &(100 * ONE));
    let spent = 1_000 * ONE - scene.xlm(&scene.payer);
    // Selling at $0.25 would have taken 160 XLM. At $0.40, with interest, it takes about 100.6.
    assert!(spent < 101 * ONE, "{spent}");
    scene.assert_empty(&payment.address);
}

#[test]
fn after_a_crash_the_helper_gets_no_more_than_there_is() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    scene.market.set_price(ONE / 10);
    payment.settle(&scene.helper, &(100 * ONE));
    assert!(near(scene.xlm(&scene.helper), 300 * ONE, 2));
    assert_eq!(scene.xlm(&scene.payer), 700 * ONE);
    scene.assert_empty(&payment.address);
}

#[test]
fn a_loan_that_grew_too_large_can_be_settled_between_the_limits() {
    let scene = Scene::new();
    let limits = Limits { low: ONE * 175 / 1000, high: ONE };
    let payment = scene.pay(Recipient::Address(scene.shop.clone()), Some(Keep { xlm: 300 * ONE, limits }));
    scene.market.crowd();
    scene.market.wait_days(365);
    scene.market.set_price(ONE * 177 / 1000);
    payment.settle(&scene.helper, &(100 * ONE));
    scene.assert_empty(&payment.address);
}

#[test]
fn the_payer_can_pay_off_the_loan_and_keep_all_the_xlm() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    scene.market.wait_days(30);
    payment.close(&(100 * ONE));
    let interest = 60 * ONE - scene.dollars(&scene.payer);
    assert!(interest > 0 && interest < ONE / 10, "{interest}");
    assert!(scene.xlm(&scene.payer) >= 1_000 * ONE - 2);
    scene.assert_empty(&payment.address);
    refused!(payment.try_close(&(100 * ONE)), Error::NoLoan);
}

#[test]
fn nobody_brings_more_dollars_than_they_signed_for() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    scene.market.wait_days(1);
    refused!(payment.try_close(&(40 * ONE)), Error::MoreDollars);
    let owed = payment.loan().unwrap().owed;
    payment.close(&owed);
    assert_eq!(scene.dollars(&scene.payer), 100 * ONE - owed);
}

#[test]
fn limits_need_room_on_both_sides() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    for (low, high, error) in [
        (0, 40, Error::Limits),
        (-1, 40, Error::Limits),
        (25, 40, Error::Limits),
        (18, 25, Error::Limits),
        (40, 18, Error::Limits),
        (15, 40, Error::TooLittleXlm),
    ] {
        let limits = Limits { low: ONE * low / 100, high: ONE * high / 100 };
        refused!(payment.try_set_limits(&limits), error);
    }
    let limits = Limits { low: ONE * 20 / 100, high: ONE * 30 / 100 };
    payment.set_limits(&limits);
    assert_eq!(payment.loan().unwrap().limits, limits);
}

#[test]
#[should_panic(expected = "Error(Contract, #4)")]
fn a_payment_needs_enough_xlm() {
    let scene = Scene::new();
    scene.pay(Recipient::Address(scene.shop.clone()), Some(Keep { xlm: 250 * ONE, limits: LIMITS }));
}

#[test]
fn an_old_price_settles_nothing() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    scene.market.set_price(LIMITS.low);
    scene.market.wait_days(1);
    refused!(payment.try_settle(&scene.helper, &(100 * ONE)), Error::NoPrice);
}

// Paying an inbox.

#[test]
fn one_email_collects_the_dollars_once() {
    let scene = Scene::new();
    let payment = scene.pay_ana(None);
    assert_eq!(scene.dollars(&payment.address), 40 * ONE);
    let mail = scene.letter("Ana <A.na+pay@gmail.com>", &payment.address, &scene.shop);
    payment.claim(&scene.shop, &mail, &None);
    assert_eq!(scene.dollars(&scene.shop), 40 * ONE);
    refused!(payment.try_claim(&scene.shop, &mail, &None), Error::NothingWaiting);
    scene.market.wait_days(8);
    refused!(payment.try_take_back(&scene.payer, &(100 * ONE)), Error::NothingWaiting);
}

#[test]
fn an_email_does_only_what_it_says() {
    let scene = Scene::new();
    let (env, payment, other) = (scene.env(), scene.pay_ana(None), scene.pay_ana(None));
    let thief = scene.market.person(0, 0);
    let good = scene.letter("ana@gmail.com", &payment.address, &scene.shop);
    refused!(payment.try_claim(&thief, &good, &None), Error::Subject);
    refused!(other.try_claim(&scene.shop, &good, &None), Error::Subject);
    let from_eve = scene.letter("eve@gmail.com", &payment.address, &thief);
    refused!(payment.try_claim(&thief, &from_eve, &None), Error::Sender);

    // A provider that isn't Gmail, but says that it is.
    let fake = Provider::new("gmail.com", 3);
    let subject = format!("subject:Claim {} to {}", text(&payment.address), text(&thief));
    let forged = fake.sign(env, &[&subject, "from:ana@gmail.com"], b"", NOW);
    refused!(payment.try_claim(&thief, &forged, &None), Error::Sender);
    let swapped = SignedMail { modulus: good.modulus.clone(), ..forged };
    assert!(payment.try_claim(&thief, &swapped, &None).is_err());
    let edited = SignedMail { headers: from_eve.headers.clone(), ..good.clone() };
    assert!(payment.try_claim(&thief, &edited, &None).is_err());

    for bad in ["Re: Claim", "claim", "Claim  "] {
        let subject = format!("subject:{bad} {} to {}", text(&payment.address), text(&thief));
        let mail = GMAIL.sign(env, &[&subject, "from:ana@gmail.com"], b"", NOW);
        refused!(payment.try_claim(&thief, &mail, &None), Error::Subject);
    }
    payment.claim(&scene.shop, &good, &None);
    assert_eq!((scene.dollars(&scene.shop), scene.dollars(&other.address)), (40 * ONE, 40 * ONE));
}

#[test]
fn borrowed_dollars_wait_even_if_xlm_crashes() {
    let scene = Scene::new();
    let payment = scene.pay_ana(Some(KEEP));
    assert_eq!(scene.dollars(&scene.payer), 100 * ONE);
    scene.market.set_price(ONE / 100);
    payment.settle(&scene.helper, &(100 * ONE));
    assert!(payment.is_waiting() && payment.loan().is_none());
    let mail = scene.letter("ana@gmail.com", &payment.address, &scene.shop);
    payment.claim(&scene.shop, &mail, &None);
    assert_eq!(scene.dollars(&scene.shop), 40 * ONE);
    scene.assert_empty(&payment.address);
}

#[test]
fn the_loan_goes_on_after_the_dollars_are_collected() {
    let scene = Scene::new();
    let payment = scene.pay_ana(Some(KEEP));
    let mail = scene.letter("ana@gmail.com", &payment.address, &scene.shop);
    payment.claim(&scene.shop, &mail, &None);
    assert!(payment.loan().is_some());
    payment.close(&(100 * ONE));
    assert!(scene.xlm(&scene.payer) >= 1_000 * ONE - 2);
    scene.assert_empty(&payment.address);
}

// Taking back what nobody collected.

#[test]
fn unclaimed_dollars_go_back_after_the_expiry() {
    let scene = Scene::new();
    let payment = scene.pay_ana(None);
    refused!(payment.try_take_back(&scene.payer, &(100 * ONE)), Error::StillWaiting);
    scene.market.wait_days(7);
    payment.take_back(&scene.helper, &(100 * ONE));
    assert_eq!(scene.dollars(&scene.payer), 100 * ONE);
    scene.assert_empty(&payment.address);
    let mail = scene.letter("ana@gmail.com", &payment.address, &scene.shop);
    refused!(payment.try_claim(&scene.shop, &mail, &None), Error::NothingWaiting);
}

#[test]
fn unclaimed_borrowed_dollars_pay_off_their_own_loan() {
    let scene = Scene::new();
    let payment = scene.pay_ana(Some(KEEP));
    scene.market.wait_days(7);
    scene.market.set_price(PRICE);
    payment.take_back(&scene.helper, &(100 * ONE));
    let interest = 1_000 * ONE - scene.dollars(&scene.helper);
    assert!(interest > 0 && interest < ONE / 20, "{interest}");
    let cost = 1_000 * ONE - scene.xlm(&scene.payer);
    assert!(near(cost, interest * 4 * 1005 / 1000, 20), "{cost}");
    assert_eq!(scene.dollars(&scene.payer), 100 * ONE);
    scene.assert_empty(&payment.address);
}

#[test]
fn unclaimed_dollars_go_back_as_dollars_once_the_loan_is_gone() {
    let scene = Scene::new();
    let payment = scene.pay_ana(Some(KEEP));
    payment.close(&(100 * ONE));
    scene.market.wait_days(7);
    payment.take_back(&scene.helper, &(100 * ONE));
    assert!(near(scene.dollars(&scene.payer), 100 * ONE, 2));
    assert_eq!(scene.dollars(&scene.helper), 1_000 * ONE);
    scene.assert_empty(&payment.address);
}

#[test]
fn a_late_email_still_collects_what_nobody_took_back() {
    let scene = Scene::new();
    let payment = scene.pay_ana(None);
    scene.market.wait_days(30);
    let mail = scene.letter("ana@gmail.com", &payment.address, &scene.shop);
    payment.claim(&scene.shop, &mail, &None);
    assert_eq!(scene.dollars(&scene.shop), 40 * ONE);
}

// Paying a handle on X.

fn notice(env: &Env, provider: &Provider, from: &str, handle: &str, to: &str, time: u64) -> (SignedMail, Ending) {
    let secret = "https://x.com/reset?token=private ".repeat(20);
    let body = format!(
        "--b\r\n\r\n{secret}\r\n--b\r\n\r\n<html><span> We sent this email to @{handle} </span></html>\r\n--b--\r\n"
    );
    let lines = [&format!("from:{from}"), &format!("to:Ana <{to}>"), "subject:New login to X"];
    (provider.sign(env, &lines, body.as_bytes(), time), ending(env, body.as_bytes(), 200))
}

#[test]
fn the_owner_of_a_handle_collects_with_two_emails() {
    let scene = Scene::new();
    let (env, payment) = (scene.env(), scene.pay_handle());
    let mail = scene.letter("ana@gmail.com", &payment.address, &scene.shop);
    refused!(payment.try_claim(&scene.shop, &mail, &None), Error::NoticeNeeded);
    let from_x = notice(env, &X, "X <verify@x.com>", "Ana_01", "ana@gmail.com", NOW + 60);
    payment.claim(&scene.shop, &mail, &Some(from_x));
    assert_eq!(scene.dollars(&scene.shop), 40 * ONE);
}

#[test]
fn a_handle_needs_the_right_email_from_x() {
    let scene = Scene::new();
    let (env, payment) = (scene.env(), scene.pay_handle());
    let x = "X <verify@x.com>";
    let mail = scene.letter("ana@gmail.com", &payment.address, &scene.shop);
    let try_with = |notice| payment.try_claim(&scene.shop, &mail, &Some(notice));
    refused!(try_with(notice(env, &X, x, "eve", "ana@gmail.com", NOW)), Error::Notice);
    refused!(try_with(notice(env, &X, x, "ana_01", "eve@gmail.com", NOW)), Error::Sender);
    refused!(try_with(notice(env, &X, x, "ana_01", "ana@gmail.com", NOW - 1)), Error::Notice);
    let fake = Provider::new("x.com", 4);
    refused!(try_with(notice(env, &fake, x, "ana_01", "ana@gmail.com", NOW)), Error::Notice);
    // X's own mail server, but a sender whose emails can carry other people's words.
    assert!(try_with(notice(env, &X, "Eve (via X) <info@x.com>", "ana_01", "ana@gmail.com", NOW)).is_err());
    let (signed, mut cut) = notice(env, &X, x, "ana_01", "ana@gmail.com", NOW);
    cut.text.push_back(b'x');
    assert!(try_with((signed, cut)).is_err());
    try_with(notice(env, &X, x, "ana_01", "ana@gmail.com", NOW)).unwrap().unwrap();
}
