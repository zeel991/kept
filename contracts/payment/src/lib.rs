//! One payment: the money, the XLM kept behind it, and the rules for both.
//!
//! The payer either pays in dollars, or keeps their XLM and lets Blend lend the dollars against
//! it. The recipient gets dollars in both cases, and never depends on the price of XLM: the
//! dollars are borrowed when the payment opens, and reach the recipient or wait here for them.
//!
//! Nobody has special powers. The setup, the recipient and the amount can't change, and every
//! function either needs the payer or can only do what the payer agreed to in advance.
//!
//! Once a payment is over, its desk uses the contract for another one, because storing a new
//! borrower at Blend costs far more than anything else in a payment. So payments are numbered. Every
//! call names the number it means, and nothing that was signed for one payment works for the next.

#![no_std]

mod claim;
mod loan;

use loan::Loan;
use shared::{DeskClient, Ending, Keep, Limits, Recipient, Setup, SignedMail, Terms, ONE};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token::TokenClient, Address,
    Bytes, BytesN, Env,
};

/// Whoever brings the dollars for a loan gets XLM worth this much more, in thousandths.
const REWARD: i128 = 5;
/// How much worse than the live price an exchange may be, in thousandths, when the payer isn't there
/// to agree to it. Whoever sells can't take more than this from the payer by moving the market first.
const MOST_SLIP: i128 = 20;
/// Stored data lives this many ledgers, about 30 days, and is renewed whenever a payment is used.
const KEEP_FOR: u32 = 518_400;
const RENEW_BELOW: u32 = 432_000;

#[contracttype]
enum Key {
    Desk,
    Salt,
    /// How many payments this contract has had. The last one may still be open.
    Number,
    Terms,
    Opened,
    /// Only here while there is a loan.
    Limits,
    Waiting,
}

/// A payment as it stands.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Status {
    pub terms: Terms,
    /// Whether the dollars are still here for the recipient.
    pub is_waiting: bool,
}

/// The payer's loan, with interest up to now.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LoanStatus {
    /// Dollars owed.
    pub owed: i128,
    /// XLM kept.
    pub xlm: i128,
    pub limits: Limits,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The amount and the XLM kept must be more than zero.
    Amount = 1,
    /// The time to collect has already passed.
    Expiry = 2,
    /// The low price must be under today's price, and the high price over it.
    Limits = 3,
    /// At the low price, the XLM kept wouldn't cover the loan with room to spare.
    TooLittleXlm = 4,
    /// The price feed has no recent price.
    NoPrice = 5,
    /// There is no loan, or it is already paid off.
    NoLoan = 6,
    /// The price is between the two limits.
    WithinLimits = 7,
    /// No dollars are waiting here.
    NothingWaiting = 8,
    /// The recipient still has time to collect.
    StillWaiting = 9,
    /// The email's subject isn't `Claim <this payment> to <the address>`, with nothing before it but
    /// `Collecting my Pata payment: `.
    Subject = 10,
    /// The email isn't from the recipient, or isn't signed with a key that the payer chose.
    Sender = 11,
    /// This recipient needs an account email from X too.
    NoticeNeeded = 12,
    /// The email from X is for another handle or inbox, isn't signed by X, or is too old.
    Notice = 13,
    /// The loan needs more dollars than `most`.
    MoreDollars = 14,
    /// That payment is over, and this contract has moved on to another.
    Over = 15,
    /// The payment before this one isn't over yet.
    InUse = 16,
    /// The exchange wants more XLM than `most`, or its price is too far from the live one.
    MoreXlm = 17,
    /// The payment's link has another secret.
    Secret = 18,
    /// Blend still has a loan here.
    LoanOpen = 19,
}

#[contractevent]
pub struct Settled {
    pub number: u32,
    pub price: i128,
    /// Dollars that paid off the loan.
    pub owed: i128,
    /// XLM that paid for those dollars.
    pub sold: i128,
    /// XLM that went back to the payer.
    pub returned: i128,
}

#[contractevent]
pub struct Closed {
    pub number: u32,
    pub owed: i128,
    pub returned: i128,
}

#[contractevent]
pub struct Claimed {
    pub number: u32,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct TakenBack {
    pub number: u32,
    pub sold: i128,
    pub returned: i128,
}

#[contract]
pub struct Payment;

#[contractimpl]
impl Payment {
    /// `salt` is what the desk made this contract's address from.
    pub fn __constructor(env: Env, desk: Address, salt: BytesN<32>) {
        let storage = env.storage().instance();
        storage.set(&Key::Desk, &desk);
        storage.set(&Key::Salt, &salt);
        storage.set(&Key::Number, &0u32);
        storage.set(&Key::Waiting, &false);
    }

    /// Opens the payer's loan with XLM, or keeps their dollars, that the desk has just sent here, and
    /// pays. Only the desk can call this, and only while no other payment is open here. Returns the
    /// payment's number.
    ///
    /// The desk takes the money from the payer, not this contract. So what the payer signs doesn't
    /// depend on which free contract their payment gets, and nobody can spoil it by paying first.
    ///
    /// Later, a payment asks its desk for the setup, which can't change. A copy of its own would
    /// double what the payment costs to store.
    pub fn open(env: Env, setup: Setup, terms: Terms, keep: Option<Keep>) -> u32 {
        let storage = env.storage().instance();
        storage.get::<_, Address>(&Key::Desk).unwrap().require_auth();
        storage.extend_ttl(RENEW_BELOW, KEEP_FOR);
        require(&env, is_over(&env), Error::InUse);
        let is_waiting = !matches!(terms.recipient, Recipient::Address(_));
        require(&env, terms.amount > 0, Error::Amount);
        require(&env, !is_waiting || terms.expires > env.ledger().timestamp(), Error::Expiry);
        let to = match &terms.recipient {
            Recipient::Address(shop) => shop.clone(),
            _ => env.current_contract_address(),
        };
        if let Some(keep) = &keep {
            require(&env, keep.xlm > 0, Error::Amount);
            loan::open(&env, &setup, &terms, keep.xlm, &to);
            let loan = or_panic(&env, loan::read(&env, &setup).ok_or(Error::NoLoan));
            check_limits(&env, &loan, &keep.limits, loan::price(&env, &setup, &terms.payer));
            storage.set(&Key::Limits, &keep.limits);
        }
        let number = storage.get::<_, u32>(&Key::Number).unwrap() + 1;
        storage.set(&Key::Number, &number);
        storage.set(&Key::Terms, &terms);
        storage.set(&Key::Opened, &env.ledger().timestamp());
        storage.set(&Key::Waiting, &is_waiting);
        number
    }

    /// Pays off the loan once the price reaches a limit. Anyone can do it: `helper` brings the
    /// dollars owed and gets XLM worth 0.5% more. The rest of the XLM goes back to the payer.
    /// Dollars that wait for the recipient stay where they are.
    ///
    /// Interest grows with every ledger, so nobody can sign for the exact amount in advance.
    /// `most` is what the helper signs for, here and below. What isn't needed goes straight back.
    pub fn settle(env: Env, number: u32, helper: Address, most: i128) {
        helper.require_auth();
        let (setup, terms) = agreed(&env, number);
        let loan = the_loan(&env, &setup);
        let price = loan::price(&env, &setup, &terms.payer);
        require(&env, is_time(&env, &loan, price), Error::WithinLimits);

        bring_dollars(&env, &setup, &helper, loan.owed, most);
        let xlm = loan::pay_off(&env, &setup, &loan);
        let sold = reward(&env, &setup, &helper, loan.owed, price, xlm);
        give_xlm(&env, &setup, &terms.payer, xlm - sold);
        Settled { number, price, owed: loan.owed, sold, returned: xlm - sold }.publish(&env);
        end_loan(&env, &setup, &terms);
    }

    /// Pays off the loan by selling just enough of the XLM on an exchange, for at most `most`. This
    /// takes nobody's dollars. The payer can do it at any time. Once the price reaches a limit
    /// anyone can, as long as the exchange pays about the live price.
    pub fn sell(env: Env, number: u32, most: i128) {
        let (setup, terms) = agreed(&env, number);
        let loan = the_loan(&env, &setup);
        let price = loan::price(&env, &setup, &terms.payer);
        let most = if is_time(&env, &loan, price) {
            most.min(loan.owed * ONE / price * (1000 + MOST_SLIP) / 1000)
        } else {
            terms.payer.require_auth();
            most
        };
        let (sold, returned) = loan::pay_off_by_selling(&env, &setup, &loan, price);
        require(&env, sold <= most, Error::MoreXlm);
        give_xlm(&env, &setup, &terms.payer, returned);
        Settled { number, price, owed: loan.owed, sold, returned }.publish(&env);
        end_loan(&env, &setup, &terms);
    }

    /// The payer pays off the loan with their own dollars and gets all the XLM back.
    pub fn close(env: Env, number: u32, most: i128) {
        let (setup, terms) = agreed(&env, number);
        terms.payer.require_auth();
        let loan = the_loan(&env, &setup);
        bring_dollars(&env, &setup, &terms.payer, loan.owed, most);
        let xlm = loan::pay_off(&env, &setup, &loan);
        give_xlm(&env, &setup, &terms.payer, xlm);
        Closed { number, owed: loan.owed, returned: xlm }.publish(&env);
        end_loan(&env, &setup, &terms);
    }

    /// The payer moves the two prices at which the loan pays itself off.
    pub fn set_limits(env: Env, number: u32, limits: Limits) {
        let (setup, terms) = agreed(&env, number);
        terms.payer.require_auth();
        check_limits(&env, &the_loan(&env, &setup), &limits, loan::price(&env, &setup, &terms.payer));
        env.storage().instance().set(&Key::Limits, &limits);
    }

    /// Sends the waiting dollars to the address in the recipient's signed email. Anyone with the
    /// payment's link can deliver the email, because it can only do what it says. `secret` is the
    /// one in the link. To a handle on X, `notice` is an account email that X sent to the same inbox
    /// after this payment opened.
    pub fn claim(
        env: Env,
        number: u32,
        to: Address,
        mail: SignedMail,
        notice: Option<(SignedMail, Ending)>,
        secret: BytesN<32>,
    ) {
        let (setup, terms) = agreed(&env, number);
        take_waiting(&env);
        let opened = env.storage().instance().get(&Key::Opened).unwrap();
        let check = claim::check(&env, &setup.mail, &terms.recipient, number, opened, &to, mail, notice, &secret);
        or_panic(&env, check);
        TokenClient::new(&env, &setup.dollars).transfer(&env.current_contract_address(), &to, &terms.amount);
        Claimed { number, to, amount: terms.amount }.publish(&env);
        make_free(&env);
    }

    /// The subject that an email collecting payment `number` into `to` should have. The words
    /// before `Claim` only make the email readable; the claim needs nothing else.
    pub fn subject(env: Env, number: u32, to: Address) -> Bytes {
        claim::readable(&env, number, &to)
    }

    /// After the expiry, sends dollars that nobody collected back to the payer. If they were
    /// borrowed, they pay off the loan and the payer gets the XLM back. Only the interest is
    /// missing then: `helper` brings it, and gets XLM worth 0.5% more.
    pub fn take_back(env: Env, number: u32, helper: Address, most: i128) {
        let (setup, terms) = agreed(&env, number);
        take_waiting(&env);
        require(&env, env.ledger().timestamp() >= terms.expires, Error::StillWaiting);
        let dollars = TokenClient::new(&env, &setup.dollars);
        let this = env.current_contract_address();
        let (mut sold, mut returned) = (0, 0);
        if let Some(loan) = loan::read(&env, &setup) {
            let missing = (loan.owed - terms.amount).max(0);
            if missing > 0 {
                helper.require_auth();
                bring_dollars(&env, &setup, &helper, missing, most);
            }
            let xlm = loan::pay_off(&env, &setup, &loan);
            if missing > 0 {
                let price = loan::price(&env, &setup, &terms.payer);
                sold = reward(&env, &setup, &helper, missing, price, xlm);
            }
            returned = xlm - sold;
            give_xlm(&env, &setup, &terms.payer, returned);
        }
        env.storage().instance().remove(&Key::Limits);
        let left = dollars.balance(&this);
        if left > 0 {
            dollars.transfer(&this, &terms.payer, &left);
        }
        TakenBack { number, sold, returned }.publish(&env);
        make_free(&env);
    }

    /// Frees the contract when Blend has ended the loan by itself, by selling all of the XLM kept.
    /// That only happens if the price falls through both the low limit and Blend's own line before
    /// anyone settles. Nothing is left to pay or to return then. Anyone can call this.
    pub fn release(env: Env, number: u32) {
        let (setup, _) = agreed(&env, number);
        require(&env, env.storage().instance().has(&Key::Limits), Error::NoLoan);
        require(&env, loan::read(&env, &setup).is_none(), Error::LoanOpen);
        env.storage().instance().remove(&Key::Limits);
        make_free(&env);
    }

    /// How a payment stands, or `None` once this contract has moved on to another.
    pub fn status(env: Env, number: u32) -> Option<Status> {
        let storage = env.storage().instance();
        if number == 0 || storage.get(&Key::Number) != Some(number) {
            return None;
        }
        Some(Status { terms: storage.get(&Key::Terms).unwrap(), is_waiting: storage.get(&Key::Waiting).unwrap() })
    }

    /// The loan behind a payment, until it is paid off.
    pub fn loan(env: Env, number: u32) -> Option<LoanStatus> {
        let storage = env.storage().instance();
        let limits = storage.get(&Key::Limits).filter(|_| storage.get(&Key::Number) == Some(number))?;
        let loan = loan::read(&env, &agreed(&env, number).0)?;
        Some(LoanStatus { owed: loan.owed, xlm: loan.xlm, limits })
    }
}

fn agreed(env: &Env, number: u32) -> (Setup, Terms) {
    let storage = env.storage().instance();
    require(env, number > 0 && storage.get(&Key::Number) == Some(number), Error::Over);
    storage.extend_ttl(RENEW_BELOW, KEEP_FOR);
    let desk = DeskClient::new(env, &storage.get(&Key::Desk).unwrap());
    (desk.setup(), storage.get(&Key::Terms).unwrap())
}

/// Whether nothing of a payment is left here: no dollars that wait, and no loan.
fn is_over(env: &Env) -> bool {
    let storage = env.storage().instance();
    !storage.get::<_, bool>(&Key::Waiting).unwrap() && !storage.has(&Key::Limits)
}

/// Blend can hand back a few stroops more than a repayment needed. They are the payer's, so they
/// don't stay for the next payment here.
fn end_loan(env: &Env, setup: &Setup, terms: &Terms) {
    let storage = env.storage().instance();
    storage.remove(&Key::Limits);
    let (dollars, this) = (TokenClient::new(env, &setup.dollars), env.current_contract_address());
    let waiting = if storage.get(&Key::Waiting).unwrap() { terms.amount } else { 0 };
    let extra = dollars.balance(&this) - waiting;
    if extra > 0 {
        dollars.transfer(&this, &terms.payer, &extra);
    }
    make_free(env);
}

/// Offers this contract to the desk again, if the payment is over.
fn make_free(env: &Env) {
    if is_over(env) {
        let storage = env.storage().instance();
        let desk = DeskClient::new(env, &storage.get(&Key::Desk).unwrap());
        desk.take_back(&env.current_contract_address(), &storage.get(&Key::Salt).unwrap());
    }
}

fn the_loan(env: &Env, setup: &Setup) -> Loan {
    or_panic(env, loan::read(env, setup).ok_or(Error::NoLoan))
}

/// Whether the price has reached a limit, or the loan has grown too large to wait for that.
fn is_time(env: &Env, loan: &Loan, price: i128) -> bool {
    let limits: Limits = env.storage().instance().get(&Key::Limits).unwrap();
    price <= limits.low || price >= limits.high || !loan.is_covered_at(price, 102)
}

/// The low limit has to trigger while there is still room above Blend's own liquidation.
fn check_limits(env: &Env, loan: &Loan, limits: &Limits, price: i128) {
    require(env, 0 < limits.low && limits.low < price && price < limits.high, Error::Limits);
    require(env, loan.is_covered_at(limits.low, 108), Error::TooLittleXlm);
}

/// Marks the waiting dollars as gone, so they can only leave once.
fn take_waiting(env: &Env) {
    let storage = env.storage().instance();
    require(env, storage.get(&Key::Waiting).unwrap(), Error::NothingWaiting);
    storage.set(&Key::Waiting, &false);
}

/// Takes `most` dollars from someone who signed for them, and returns all but `amount`.
fn bring_dollars(env: &Env, setup: &Setup, from: &Address, amount: i128, most: i128) {
    require(env, most >= amount, Error::MoreDollars);
    let (dollars, this) = (TokenClient::new(env, &setup.dollars), env.current_contract_address());
    dollars.transfer(from, &this, &most);
    if most > amount {
        dollars.transfer(&this, from, &(most - amount));
    }
}

/// Gives `helper` XLM for `dollars`, plus the reward, up to all there is. Returns how much.
fn reward(env: &Env, setup: &Setup, helper: &Address, dollars: i128, price: i128, xlm: i128) -> i128 {
    let sold = (dollars * ONE / price * (1000 + REWARD) / 1000).min(xlm);
    give_xlm(env, setup, helper, sold);
    sold
}

fn give_xlm(env: &Env, setup: &Setup, to: &Address, amount: i128) {
    if amount > 0 {
        TokenClient::new(env, &setup.xlm).transfer(&env.current_contract_address(), to, &amount);
    }
}

fn require(env: &Env, is_true: bool, error: Error) {
    if !is_true {
        panic_with_error!(env, error);
    }
}

fn or_panic<T>(env: &Env, result: Result<T, Error>) -> T {
    result.unwrap_or_else(|error| panic_with_error!(env, error))
}

#[cfg(test)]
mod tests;
