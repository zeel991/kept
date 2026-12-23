extern crate std;

use crate::{Error, LoanStatus, Payment, PaymentClient};
use shared::{Asset, Ending, Handle, Inbox, Keep, Limits, PriceOf, Recipient, Setup, SignedMail, Terms, ONE};
use soroban_sdk::{
    testutils::{storage::Instance as _, Ledger as _},
    vec, Address, BytesN, Env,
};
use std::{cell::Cell, format, string::String, sync::LazyLock};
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
    opened: Cell<u8>,
}

/// One payment, and the contract that it is in.
struct Paid<'a> {
    contract: PaymentClient<'a>,
    address: Address,
    number: u32,
}

impl Paid<'_> {
    fn is_waiting(&self) -> bool {
        self.contract.status(&self.number).unwrap().is_waiting
    }

    fn loan(&self) -> Option<LoanStatus> {
        self.contract.loan(&self.number)
    }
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
            seller: market.seller(seller::Seller),
        };
        let (payer, shop, helper) = (market.person(1_000, 100), market.person(0, 0), market.person(0, 1_000));
        // This desk only answers for the setup. The desk's own tests open payments through it.
        let rules =
            desk::Rules { guardian: market.person(0, 0), paused: false, most_each: ONE * ONE, most_total: ONE * ONE };
        let desk = env.register(desk::Desk, (&setup, BytesN::from_array(&env, &[0; 32]), rules));
        Self { market, setup, desk, payer, shop, helper, opened: Cell::new(0) }
    }

    fn env(&self) -> &Env {
        &self.market.env
    }

    fn pay(&self, recipient: Recipient, keep: Option<Keep>) -> Paid<'_> {
        self.opened.set(self.opened.get() + 1);
        let env = self.env();
        let salt = BytesN::from_array(env, &[self.opened.get(); 32]);
        let address = env.deployer().with_address(self.desk.clone(), salt.clone()).deployed_address();
        env.register_at(&address, Payment, (&self.desk, salt));
        self.pay_in(&address, recipient, keep)
    }

    /// Opens a payment in a contract that is there already.
    fn pay_in(&self, address: &Address, recipient: Recipient, keep: Option<Keep>) -> Paid<'_> {
        let contract = PaymentClient::new(self.env(), address);
        // On the network, the payer signs for the desk's call and what follows from it. Here there
        // is no such call, so the token transfers inside have nothing to follow from.
        // The desk sends the payer's money ahead.
        match &keep {
            Some(keep) => self.market.xlm.transfer(&self.payer, address, &keep.xlm),
            None => self.market.dollars.transfer(&self.payer, address, &(40 * ONE)),
        }
        self.env().mock_all_auths_allowing_non_root_auth();
        let number = contract.open(&self.setup, &self.terms(recipient), &keep);
        self.env().mock_all_auths();
        Paid { contract, address: address.clone(), number }
    }

    fn terms(&self, recipient: Recipient) -> Terms {
        Terms {
            payer: self.payer.clone(),
            recipient,
            amount: 40 * ONE,
            expires: self.env().ledger().timestamp() + 7 * DAY,
        }
    }

    fn free(&self) -> u32 {
        desk::DeskClient::new(self.env(), &self.desk).count_free()
    }

    fn pay_shop(&self) -> Paid<'_> {
        self.pay(Recipient::Address(self.shop.clone()), Some(KEEP))
    }

    fn pay_ana(&self, keep: Option<Keep>) -> Paid<'_> {
        self.pay(Recipient::Email(self.ana()), keep)
    }

    fn pay_handle(&self) -> Paid<'_> {
        let env = self.env();
        let handle = Handle {
            name: fingerprint(env, "ana_01"),
            x_keys: vec![env, X.key_id(env)],
            mail_keys: vec![env, GMAIL.key_id(env)],
            code: self.code(),
        };
        self.pay(Recipient::Handle(handle), None)
    }

    fn ana(&self) -> Inbox {
        let env = self.env();
        Inbox { owner: fingerprint(env, "ana@gmail.com"), keys: vec![env, GMAIL.key_id(env)], code: self.code() }
    }

    /// The secret in the payment's link.
    fn secret(&self) -> BytesN<32> {
        BytesN::from_array(self.env(), &[7; 32])
    }

    fn code(&self) -> BytesN<32> {
        self.env().crypto().sha256(&self.secret().into()).into()
    }

    /// The email that collects `payment`, from `from`.
    fn letter(&self, from: &str, payment: &Paid, to: &Address) -> SignedMail {
        let subject = format!("subject:Claim {} to {}", id(payment), text(to));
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

fn id(payment: &Paid) -> String {
    format!("{}-{}", text(&payment.address), payment.number)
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
    assert_eq!(loan.limits, LIMITS);
}

#[test]
fn the_low_limit_sells_only_what_the_loan_needs() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    refused!(payment.contract.try_settle(&payment.number, &scene.helper, &(100 * ONE)), Error::WithinLimits);
    scene.market.set_price(LIMITS.low);
    payment.contract.settle(&payment.number, &scene.helper, &(100 * ONE));
    // $40 at $0.18 is 222.2 XLM, and the helper gets 0.5% more.
    let sold = 40 * ONE * 100 / 18 * 1005 / 1000;
    assert!(near(scene.xlm(&scene.helper), sold, 20));
    assert!(near(scene.xlm(&scene.payer), 1_000 * ONE - sold, 20));
    assert!(near(scene.dollars(&scene.helper), 960 * ONE, 2));
    assert_eq!(scene.dollars(&scene.payer), 100 * ONE);
    scene.assert_empty(&payment.address);
    refused!(payment.contract.try_settle(&payment.number, &scene.helper, &(100 * ONE)), Error::NoLoan);
}

#[test]
fn the_high_limit_costs_less_xlm_than_selling_at_first() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    scene.market.wait_days(3);
    scene.market.set_price(LIMITS.high);
    payment.contract.settle(&payment.number, &scene.helper, &(100 * ONE));
    let spent = 1_000 * ONE - scene.xlm(&scene.payer);
    // Selling at $0.25 would have taken 160 XLM. At $0.40, with interest, it takes about 100.6.
    assert!(spent < 101 * ONE, "{spent}");
    scene.assert_empty(&payment.address);
}

#[test]
fn the_payer_can_pay_off_the_loan_by_selling_on_the_exchange() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    let before = scene.xlm(&scene.payer);
    // Only the payer may do that while the price is between the limits.
    payment.contract.sell(&payment.number, &(165 * ONE));
    assert_eq!(scene.env().auths()[0].0, scene.payer);
    let back = scene.xlm(&scene.payer) - before;
    // $40 cost 160 XLM, plus 0.3% and what the trade moved.
    assert!(back > 138 * ONE && back < 140 * ONE, "{back}");
    // Blend gives back the few stroops that a sale brings over the loan. They go to the payer, not
    // to whoever pays from this contract next.
    assert!(near(scene.dollars(&scene.payer), 100 * ONE, 100) && scene.dollars(&payment.address) == 0);
    assert_eq!((payment.loan(), scene.free()), (None, 1));
    assert!(!scene.market.has_position(&payment.address) && scene.xlm(&payment.address) == 0);
}

#[test]
fn at_a_limit_anyone_can_make_it_sell_but_only_near_the_live_price() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    let sell = |most: i128| payment.contract.try_sell(&payment.number, &most);
    let moved = Err(Ok(Error::MoreXlm.into()));
    assert_eq!(sell(150 * ONE), moved); // The payer wants a better price.

    // The feed says $0.50, but the exchange still pays $0.25. Then it isn't the time to sell there.
    scene.market.set_price(ONE / 2);
    assert_eq!(sell(i128::MAX), moved);
    // At the low limit nobody has to sign. This takes the most rounds.
    scene.market.set_price(LIMITS.low);
    scene.env().set_auths(&[]);
    payment.contract.sell(&payment.number, &i128::MAX);
    scene.env().mock_all_auths();
    assert_eq!((payment.loan(), scene.free()), (None, 1));
    assert!(scene.xlm(&scene.payer) > 838 * ONE);
}

#[test]
fn selling_works_with_the_least_xlm_that_a_payment_takes() {
    let scene = Scene::new();
    // At $0.18, this is worth 8% more than Blend needs.
    let keep = Keep { xlm: 281 * ONE, limits: LIMITS };
    let payment = scene.pay(Recipient::Address(scene.shop.clone()), Some(keep));
    let before = scene.xlm(&scene.payer);
    scene.market.set_price(LIMITS.low);
    scene.market.trade_down_to(LIMITS.low);
    let mut budget = scene.env().cost_estimate().budget();
    budget.reset_unlimited();
    payment.contract.sell(&payment.number, &i128::MAX);
    assert!(budget.cpu_instruction_cost() < 200_000_000, "{}", budget.cpu_instruction_cost());
    let back = scene.xlm(&scene.payer) - before;
    assert!(back > 57 * ONE && back < 59 * ONE, "{back}");
    assert_eq!((payment.loan(), scene.free()), (None, 1));
}

#[test]
fn after_a_crash_the_helper_gets_no_more_than_there_is() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    scene.market.set_price(ONE / 10);
    payment.contract.settle(&payment.number, &scene.helper, &(100 * ONE));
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
    payment.contract.settle(&payment.number, &scene.helper, &(100 * ONE));
    scene.assert_empty(&payment.address);
}

#[test]
fn the_payer_can_pay_off_the_loan_and_keep_all_the_xlm() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    scene.market.wait_days(30);
    payment.contract.close(&payment.number, &(100 * ONE));
    let interest = 60 * ONE - scene.dollars(&scene.payer);
    assert!(interest > 0 && interest < ONE / 10, "{interest}");
    assert!(scene.xlm(&scene.payer) >= 1_000 * ONE - 2);
    scene.assert_empty(&payment.address);
    refused!(payment.contract.try_close(&payment.number, &(100 * ONE)), Error::NoLoan);
}

#[test]
fn nobody_brings_more_dollars_than_they_signed_for() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    scene.market.wait_days(1);
    refused!(payment.contract.try_close(&payment.number, &(40 * ONE)), Error::MoreDollars);
    let owed = payment.loan().unwrap().owed;
    payment.contract.close(&payment.number, &owed);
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
        refused!(payment.contract.try_set_limits(&payment.number, &limits), error);
    }
    let limits = Limits { low: ONE * 20 / 100, high: ONE * 30 / 100 };
    payment.contract.set_limits(&payment.number, &limits);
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
    refused!(payment.contract.try_settle(&payment.number, &scene.helper, &(100 * ONE)), Error::NoPrice);
}

// Paying an inbox.

#[test]
fn one_email_collects_the_dollars_once() {
    let scene = Scene::new();
    let payment = scene.pay_ana(None);
    assert_eq!(scene.dollars(&payment.address), 40 * ONE);
    let mail = scene.letter("Ana <A.na+pay@gmail.com>", &payment, &scene.shop);
    payment.contract.claim(&payment.number, &scene.shop, &mail, &None, &scene.secret());
    assert_eq!(scene.dollars(&scene.shop), 40 * ONE);
    refused!(
        payment.contract.try_claim(&payment.number, &scene.shop, &mail, &None, &scene.secret()),
        Error::NothingWaiting
    );
    scene.market.wait_days(8);
    refused!(payment.contract.try_take_back(&payment.number, &scene.payer, &(100 * ONE)), Error::NothingWaiting);
}

#[test]
fn an_email_does_only_what_it_says() {
    let scene = Scene::new();
    let (env, payment, other) = (scene.env(), scene.pay_ana(None), scene.pay_ana(None));
    let thief = scene.market.person(0, 0);
    let good = scene.letter("ana@gmail.com", &payment, &scene.shop);
    refused!(payment.contract.try_claim(&payment.number, &thief, &good, &None, &scene.secret()), Error::Subject);
    refused!(other.contract.try_claim(&other.number, &scene.shop, &good, &None, &scene.secret()), Error::Subject);
    let from_eve = scene.letter("eve@gmail.com", &payment, &thief);
    refused!(payment.contract.try_claim(&payment.number, &thief, &from_eve, &None, &scene.secret()), Error::Sender);

    // A provider that isn't Gmail, but says that it is.
    let fake = Provider::new("gmail.com", 3);
    let subject = format!("subject:Claim {} to {}", id(&payment), text(&thief));
    let forged = fake.sign(env, &[&subject, "from:ana@gmail.com"], b"", NOW);
    refused!(payment.contract.try_claim(&payment.number, &thief, &forged, &None, &scene.secret()), Error::Sender);
    let swapped = SignedMail { modulus: good.modulus.clone(), ..forged };
    assert!(payment.contract.try_claim(&payment.number, &thief, &swapped, &None, &scene.secret()).is_err());
    let edited = SignedMail { headers: from_eve.headers.clone(), ..good.clone() };
    assert!(payment.contract.try_claim(&payment.number, &thief, &edited, &None, &scene.secret()).is_err());

    for bad in
        ["Re: Claim", "claim", "Claim  ", "Re: Collecting my Pata payment: Claim", "Collecting my payment: Claim"]
    {
        let subject = format!("subject:{bad} {} to {}", id(&payment), text(&thief));
        let mail = GMAIL.sign(env, &[&subject, "from:ana@gmail.com"], b"", NOW);
        refused!(payment.contract.try_claim(&payment.number, &thief, &mail, &None, &scene.secret()), Error::Subject);
    }
    payment.contract.claim(&payment.number, &scene.shop, &good, &None, &scene.secret());
    assert_eq!((scene.dollars(&scene.shop), scene.dollars(&other.address)), (40 * ONE, 40 * ONE));
}

#[test]
fn borrowed_dollars_wait_even_if_xlm_crashes() {
    let scene = Scene::new();
    let payment = scene.pay_ana(Some(KEEP));
    assert_eq!(scene.dollars(&scene.payer), 100 * ONE);
    scene.market.set_price(ONE / 100);
    payment.contract.settle(&payment.number, &scene.helper, &(100 * ONE));
    assert!(payment.is_waiting() && payment.loan().is_none());
    let mail = scene.letter("ana@gmail.com", &payment, &scene.shop);
    payment.contract.claim(&payment.number, &scene.shop, &mail, &None, &scene.secret());
    assert_eq!(scene.dollars(&scene.shop), 40 * ONE);
    scene.assert_empty(&payment.address);
}

#[test]
fn the_loan_goes_on_after_the_dollars_are_collected() {
    let scene = Scene::new();
    let payment = scene.pay_ana(Some(KEEP));
    let mail = scene.letter("ana@gmail.com", &payment, &scene.shop);
    payment.contract.claim(&payment.number, &scene.shop, &mail, &None, &scene.secret());
    assert!(payment.loan().is_some());
    payment.contract.close(&payment.number, &(100 * ONE));
    assert!(scene.xlm(&scene.payer) >= 1_000 * ONE - 2);
    scene.assert_empty(&payment.address);
}

// Taking back what nobody collected.

#[test]
fn unclaimed_dollars_go_back_after_the_expiry() {
    let scene = Scene::new();
    let payment = scene.pay_ana(None);
    refused!(payment.contract.try_take_back(&payment.number, &scene.payer, &(100 * ONE)), Error::StillWaiting);
    scene.market.wait_days(7);
    payment.contract.take_back(&payment.number, &scene.helper, &(100 * ONE));
    assert_eq!(scene.dollars(&scene.payer), 100 * ONE);
    scene.assert_empty(&payment.address);
    let mail = scene.letter("ana@gmail.com", &payment, &scene.shop);
    refused!(
        payment.contract.try_claim(&payment.number, &scene.shop, &mail, &None, &scene.secret()),
        Error::NothingWaiting
    );
}

#[test]
fn unclaimed_borrowed_dollars_pay_off_their_own_loan() {
    let scene = Scene::new();
    let payment = scene.pay_ana(Some(KEEP));
    scene.market.wait_days(7);
    scene.market.set_price(PRICE);
    payment.contract.take_back(&payment.number, &scene.helper, &(100 * ONE));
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
    payment.contract.close(&payment.number, &(100 * ONE));
    scene.market.wait_days(7);
    payment.contract.take_back(&payment.number, &scene.helper, &(100 * ONE));
    assert!(near(scene.dollars(&scene.payer), 100 * ONE, 2));
    assert_eq!(scene.dollars(&scene.helper), 1_000 * ONE);
    scene.assert_empty(&payment.address);
}

#[test]
fn a_late_email_still_collects_what_nobody_took_back() {
    let scene = Scene::new();
    let payment = scene.pay_ana(None);
    scene.market.wait_days(30);
    let mail = scene.letter("ana@gmail.com", &payment, &scene.shop);
    payment.contract.claim(&payment.number, &scene.shop, &mail, &None, &scene.secret());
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
    let mail = scene.letter("ana@gmail.com", &payment, &scene.shop);
    refused!(
        payment.contract.try_claim(&payment.number, &scene.shop, &mail, &None, &scene.secret()),
        Error::NoticeNeeded
    );
    let from_x = notice(env, &X, "X <verify@x.com>", "Ana_01", "ana@gmail.com", NOW + 60);
    payment.contract.claim(&payment.number, &scene.shop, &mail, &Some(from_x), &scene.secret());
    assert_eq!(scene.dollars(&scene.shop), 40 * ONE);
}

#[test]
fn a_handle_needs_the_right_email_from_x() {
    let scene = Scene::new();
    let (env, payment) = (scene.env(), scene.pay_handle());
    let x = "X <verify@x.com>";
    let mail = scene.letter("ana@gmail.com", &payment, &scene.shop);
    let try_with =
        |notice| payment.contract.try_claim(&payment.number, &scene.shop, &mail, &Some(notice), &scene.secret());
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

// Using a contract again.

#[test]
fn a_contract_is_free_again_once_its_payment_is_over() {
    let scene = Scene::new();
    let shop = || Recipient::Address(scene.shop.clone());
    let first = scene.pay_shop();
    refused!(first.contract.try_open(&scene.setup, &scene.terms(shop()), &None), Error::InUse);
    assert_eq!(scene.free(), 0);
    first.contract.close(&1, &(50 * ONE));
    assert_eq!(scene.free(), 1);

    // The loan has to be gone, and the dollars too, in either order.
    let second = scene.pay_in(&first.address, Recipient::Email(scene.ana()), Some(KEEP));
    assert_eq!(second.number, 2);
    second.contract.close(&2, &(50 * ONE));
    refused!(first.contract.try_open(&scene.setup, &scene.terms(shop()), &None), Error::InUse);
    second.contract.claim(
        &2,
        &scene.shop,
        &scene.letter("ana@gmail.com", &second, &scene.shop),
        &None,
        &scene.secret(),
    );
    let third = scene.pay_in(&first.address, Recipient::Email(scene.ana()), Some(KEEP));
    third.contract.claim(&3, &scene.shop, &scene.letter("ana@gmail.com", &third, &scene.shop), &None, &scene.secret());
    refused!(first.contract.try_open(&scene.setup, &scene.terms(shop()), &None), Error::InUse);
    scene.market.set_price(LIMITS.low);
    third.contract.settle(&3, &scene.helper, &(100 * ONE));
    assert_eq!(scene.free(), 3);
    scene.assert_empty(&first.address);
}

#[test]
fn nothing_from_an_earlier_payment_works_on_the_next() {
    let scene = Scene::new();
    let first = scene.pay_ana(None);
    let old = scene.letter("ana@gmail.com", &first, &scene.shop);
    first.contract.claim(&1, &scene.shop, &old, &None, &scene.secret());
    let next = scene.pay_in(&first.address, Recipient::Email(scene.ana()), Some(KEEP));
    refused!(next.contract.try_claim(&2, &scene.shop, &old, &None, &scene.secret()), Error::Subject);
    refused!(next.contract.try_claim(&1, &scene.shop, &old, &None, &scene.secret()), Error::Over);
    refused!(next.contract.try_close(&1, &(100 * ONE)), Error::Over);
    refused!(next.contract.try_set_limits(&1, &LIMITS), Error::Over);
    refused!(next.contract.try_settle(&1, &scene.helper, &(100 * ONE)), Error::Over);
    refused!(next.contract.try_take_back(&1, &scene.helper, &(100 * ONE)), Error::Over);
    assert_eq!((next.contract.status(&1), next.contract.status(&0)), (None, None));
    assert!(next.contract.loan(&1).is_none() && next.contract.loan(&2).is_some());
    assert!(next.is_waiting());
}

#[test]
fn the_number_is_written_out_in_the_subject() {
    let scene = Scene::new();
    let mut payment = scene.pay_ana(None);
    for number in 1..=10 {
        assert_eq!(payment.number, number);
        let mail = scene.letter("ana@gmail.com", &payment, &scene.shop);
        payment.contract.claim(&number, &scene.shop, &mail, &None, &scene.secret());
        payment = scene.pay_in(&payment.address, Recipient::Email(scene.ana()), None);
        scene.market.dollars.transfer(&scene.shop, &scene.payer, &(40 * ONE));
    }
    assert!(id(&payment).ends_with("-11"));
    let mail = scene.letter("ana@gmail.com", &payment, &scene.shop);
    payment.contract.claim(&11, &scene.shop, &mail, &None, &scene.secret());
}

#[test]
#[should_panic(expected = "Unauthorized")]
fn only_the_desk_opens_payments() {
    let scene = Scene::new();
    let payment = scene.pay_ana(None);
    let mail = scene.letter("ana@gmail.com", &payment, &scene.shop);
    payment.contract.claim(&1, &scene.shop, &mail, &None, &scene.secret());
    scene.env().set_auths(&[]);
    payment.contract.open(&scene.setup, &scene.terms(Recipient::Email(scene.ana())), &None);
}

// Attacks found in the security review. Each was tried against these contracts.

#[test]
fn an_email_without_the_secret_in_the_link_collects_nothing() {
    // Someone who saw the payment on chain gets Ana's inbox to send them the claim email, say as an
    // automatic answer that keeps the subject. They still don't have the link.
    let scene = Scene::new();
    let payment = scene.pay_ana(None);
    let thief = scene.market.person(0, 0);
    let echoed = scene.letter("ana@gmail.com", &payment, &thief);
    let guess = BytesN::from_array(scene.env(), &[8; 32]);
    refused!(payment.contract.try_claim(&payment.number, &thief, &echoed, &None, &guess), Error::Secret);
    // The hash on chain isn't the secret either.
    let hash = scene.code();
    refused!(payment.contract.try_claim(&payment.number, &thief, &echoed, &None, &hash), Error::Secret);
    assert!(payment.is_waiting());
}

#[test]
fn a_handle_needs_the_secret_in_the_link_too() {
    let scene = Scene::new();
    let (env, payment) = (scene.env(), scene.pay_handle());
    let mail = scene.letter("ana@gmail.com", &payment, &scene.shop);
    let from_x = notice(env, &X, "X <verify@x.com>", "ana_01", "ana@gmail.com", NOW + 60);
    let guess = BytesN::from_array(env, &[8; 32]);
    let notice = Some(from_x);
    refused!(payment.contract.try_claim(&payment.number, &scene.shop, &mail, &notice, &guess), Error::Secret);
    payment.contract.claim(&payment.number, &scene.shop, &mail, &notice, &scene.secret());
}

#[test]
fn whoever_sells_at_a_limit_cant_move_the_exchange_more_than_two_percent_first() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    scene.market.set_price(LIMITS.low);
    // They push the exchange 3% under the feed, sell the payer's XLM there, and buy it back cheap.
    scene.market.trade_down_to(LIMITS.low * 97 / 100);
    scene.env().set_auths(&[]);
    refused!(payment.contract.try_sell(&payment.number, &i128::MAX), Error::MoreXlm);
    scene.env().mock_all_auths();
    // A helper who brings the dollars still settles at the feed's price.
    payment.contract.settle(&payment.number, &scene.helper, &(50 * ONE));
    assert!(payment.loan().is_none());
}

#[test]
fn a_price_older_than_fifteen_minutes_sells_nothing() {
    let scene = Scene::new();
    let payment = scene.pay_shop();
    scene.market.set_price(LIMITS.low);
    let ledger = scene.env().ledger();
    ledger.set_timestamp(ledger.timestamp() + 16 * 60);
    refused!(payment.contract.try_settle(&payment.number, &scene.helper, &(100 * ONE)), Error::NoPrice);
    refused!(payment.contract.try_sell(&payment.number, &i128::MAX), Error::NoPrice);
    scene.market.set_price(LIMITS.low);
    payment.contract.settle(&payment.number, &scene.helper, &(100 * ONE));
}

#[test]
fn release_only_frees_a_contract_whose_loan_blend_ended() {
    let scene = Scene::new();
    let with_loan = scene.pay_shop();
    refused!(with_loan.contract.try_release(&with_loan.number), Error::LoanOpen);
    let without = scene.pay_ana(None);
    refused!(without.contract.try_release(&without.number), Error::NoLoan);
    assert_eq!(scene.free(), 0);
}

#[test]
fn a_payment_renews_its_storage_when_it_is_used() {
    let scene = Scene::new();
    let payment = scene.pay_ana(Some(KEEP));
    let ttl = || scene.env().as_contract(&payment.address, || scene.env().storage().instance().get_ttl());
    assert!(ttl() >= crate::RENEW_BELOW);
    scene.market.wait_days(20);
    scene.market.set_price(PRICE);
    payment.contract.set_limits(&payment.number, &LIMITS);
    assert!(ttl() >= crate::RENEW_BELOW);
}

#[test]
fn the_readable_subject_that_the_app_writes_collects_too() {
    let scene = Scene::new();
    let env = scene.env();
    let payment = scene.pay_ana(None);
    let readable = payment.contract.subject(&payment.number, &scene.shop);
    let expected = format!("Collecting my Pata payment: Claim {} to {}", id(&payment), text(&scene.shop));
    assert_eq!(readable, soroban_sdk::Bytes::from_slice(env, expected.as_bytes()));
    let subject = format!("subject:{expected}");
    let mail =
        GMAIL.sign(env, &["to:claims@example.com", &subject, "from:ana@gmail.com"], b"I'm collecting it.\r\n", NOW);
    payment.contract.claim(&payment.number, &scene.shop, &mail, &None, &scene.secret());
    assert_eq!(scene.dollars(&scene.shop), 40 * ONE);
}
