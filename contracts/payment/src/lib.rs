//! One payment: the money, the XLM kept behind it, and the rules for both.
//!
//! The payer either pays in dollars, or keeps their XLM and lets Blend lend the dollars against
//! it. The recipient gets dollars in both cases, and never depends on the price of XLM: the
//! dollars are borrowed when the payment opens, and reach the recipient or wait here for them.
//!
//! Nobody has special powers. The setup, the recipient and the amount can't change, and every
//! function either needs the payer or can only do what the payer agreed to in advance.

#![no_std]

mod claim;
mod loan;

use loan::Loan;
use shared::{DeskClient, Ending, Keep, Limits, Recipient, Setup, SignedMail, Terms, ONE};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token::TokenClient, Address,
    Env,
};

/// Whoever brings the dollars for a loan gets XLM worth this much more, in thousandths.
const REWARD: i128 = 5;

#[contracttype]
enum Key {
    Desk,
    Terms,
    Opened,
    Limits,
    Waiting,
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
    /// The email doesn't say `Claim <this payment> to <the address>`.
    Subject = 10,
    /// The email isn't from the recipient, or isn't signed with a key that the payer chose.
    Sender = 11,
    /// This recipient needs an account email from X too.
    NoticeNeeded = 12,
    /// The email from X is for another handle or inbox, isn't signed by X, or is too old.
    Notice = 13,
    /// The loan needs more dollars than `most`.
    MoreDollars = 14,
}

#[contractevent]
pub struct Settled {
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
    pub owed: i128,
    pub returned: i128,
}

#[contractevent]
pub struct Claimed {
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct TakenBack {
    pub sold: i128,
    pub returned: i128,
}

#[contract]
pub struct Payment;

#[contractimpl]
impl Payment {
    /// Takes the payer's money or opens their loan, and pays. The desk calls this.
    ///
    /// A payment keeps the address of its desk and asks it for the setup, which can't change. Its
    /// own copy would double what the payment costs to store.
    pub fn __constructor(env: Env, desk: Address, setup: Setup, terms: Terms, keep: Option<Keep>) {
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
            env.storage().instance().set(&Key::Limits, &keep.limits);
        } else {
            TokenClient::new(&env, &setup.dollars).transfer(&terms.payer, &to, &terms.amount);
        }
        let storage = env.storage().instance();
        storage.set(&Key::Desk, &desk);
        storage.set(&Key::Terms, &terms);
        storage.set(&Key::Opened, &env.ledger().timestamp());
        storage.set(&Key::Waiting, &is_waiting);
    }

    /// Pays off the loan once the price reaches a limit. Anyone can do it: `helper` brings the
    /// dollars owed and gets XLM worth 0.5% more. The rest of the XLM goes back to the payer.
    /// Dollars that wait for the recipient stay where they are.
    ///
    /// Interest grows with every ledger, so nobody can sign for the exact amount in advance.
    /// `most` is what the helper signs for, here and below. What isn't needed goes straight back.
    pub fn settle(env: Env, helper: Address, most: i128) {
        helper.require_auth();
        let (setup, terms) = agreed(&env);
        let loan = the_loan(&env, &setup);
        let price = loan::price(&env, &setup, &terms.payer);
        let limits: Limits = env.storage().instance().get(&Key::Limits).unwrap();
        let is_time = price <= limits.low || price >= limits.high || !loan.is_covered_at(price, 102);
        require(&env, is_time, Error::WithinLimits);

        bring_dollars(&env, &setup, &helper, loan.owed, most);
        let xlm = loan::pay_off(&env, &setup, &loan);
        let sold = sell(&env, &setup, &helper, loan.owed, price, xlm);
        give_xlm(&env, &setup, &terms.payer, xlm - sold);
        Settled { price, owed: loan.owed, sold, returned: xlm - sold }.publish(&env);
    }

    /// The payer pays off the loan with their own dollars and gets all the XLM back.
    pub fn close(env: Env, most: i128) {
        let (setup, terms) = agreed(&env);
        terms.payer.require_auth();
        let loan = the_loan(&env, &setup);
        bring_dollars(&env, &setup, &terms.payer, loan.owed, most);
        let xlm = loan::pay_off(&env, &setup, &loan);
        give_xlm(&env, &setup, &terms.payer, xlm);
        Closed { owed: loan.owed, returned: xlm }.publish(&env);
    }

    /// The payer moves the two prices at which the loan pays itself off.
    pub fn set_limits(env: Env, limits: Limits) {
        let (setup, terms) = agreed(&env);
        terms.payer.require_auth();
        check_limits(&env, &the_loan(&env, &setup), &limits, loan::price(&env, &setup, &terms.payer));
        env.storage().instance().set(&Key::Limits, &limits);
    }

    /// Sends the waiting dollars to the address in the recipient's signed email. Anyone can
    /// deliver the email, because it can only do what it says. To a handle on X, `notice` is an
    /// account email that X sent to the same inbox after this payment opened.
    pub fn claim(env: Env, to: Address, mail: SignedMail, notice: Option<(SignedMail, Ending)>) {
        let (setup, terms) = agreed(&env);
        take_waiting(&env);
        let opened = env.storage().instance().get(&Key::Opened).unwrap();
        or_panic(&env, claim::check(&env, &setup.mail, &terms.recipient, opened, &to, mail, notice));
        TokenClient::new(&env, &setup.dollars).transfer(&env.current_contract_address(), &to, &terms.amount);
        Claimed { to, amount: terms.amount }.publish(&env);
    }

    /// After the expiry, sends dollars that nobody collected back to the payer. If they were
    /// borrowed, they pay off the loan and the payer gets the XLM back. Only the interest is
    /// missing then: `helper` brings it, and gets XLM worth 0.5% more.
    pub fn take_back(env: Env, helper: Address, most: i128) {
        let (setup, terms) = agreed(&env);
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
                sold = sell(&env, &setup, &helper, missing, price, xlm);
            }
            returned = xlm - sold;
            give_xlm(&env, &setup, &terms.payer, returned);
        }
        let left = dollars.balance(&this);
        if left > 0 {
            dollars.transfer(&this, &terms.payer, &left);
        }
        TakenBack { sold, returned }.publish(&env);
    }

    pub fn terms(env: Env) -> Terms {
        env.storage().instance().get(&Key::Terms).unwrap()
    }

    /// Whether the dollars are still here for the recipient.
    pub fn is_waiting(env: Env) -> bool {
        env.storage().instance().get(&Key::Waiting).unwrap()
    }

    /// The loan, until it is paid off.
    pub fn loan(env: Env) -> Option<LoanStatus> {
        let loan = loan::read(&env, &agreed(&env).0)?;
        let limits = env.storage().instance().get(&Key::Limits).unwrap();
        Some(LoanStatus { owed: loan.owed, xlm: loan.xlm, limits })
    }

    /// The price of one XLM that this payment goes by.
    pub fn price(env: Env) -> i128 {
        let (setup, terms) = agreed(&env);
        loan::price(&env, &setup, &terms.payer)
    }
}

fn agreed(env: &Env) -> (Setup, Terms) {
    let storage = env.storage().instance();
    let desk = DeskClient::new(env, &storage.get(&Key::Desk).unwrap());
    (desk.setup(), storage.get(&Key::Terms).unwrap())
}

fn the_loan(env: &Env, setup: &Setup) -> Loan {
    or_panic(env, loan::read(env, setup).ok_or(Error::NoLoan))
}

/// The low limit has to trigger while there is still room above Blend's own liquidation.
fn check_limits(env: &Env, loan: &Loan, limits: &Limits, price: i128) {
    require(env, 0 < limits.low && limits.low < price && price < limits.high, Error::Limits);
    require(env, loan.is_covered_at(limits.low, 105), Error::TooLittleXlm);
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
fn sell(env: &Env, setup: &Setup, helper: &Address, dollars: i128, price: i128, xlm: i128) -> i128 {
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
