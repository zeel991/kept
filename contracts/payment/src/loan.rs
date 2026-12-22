//! The loan behind a payment, on Blend.
//!
//! A payment has its own position in the pool. So everything that this address owes or keeps there
//! belongs to this one payment.

use crate::{or_panic, Error};
use shared::{Asset, FeedClient, PriceOf, Setup, Terms, ONE};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    token::TokenClient,
    vec, Address, Env, IntoVal, Symbol,
};

#[allow(clippy::too_many_arguments)]
pub mod blend {
    soroban_sdk::contractimport!(file = "../../vendor/blend/pool.wasm");
}

const SUPPLY_COLLATERAL: u32 = 2;
const WITHDRAW_COLLATERAL: u32 = 3;
const BORROW: u32 = 4;
const REPAY: u32 = 5;

/// Blend's rates have 12 decimals.
const RATE: i128 = 1_000_000_000_000;

/// Reflector posts a price every five minutes.
const OLDEST_PRICE: u64 = 30 * 60;

pub struct Loan {
    pub owed: i128,
    pub xlm: i128,
    /// How much Blend lends for each dollar of XLM, with 14 decimals.
    lends: i128,
}

impl Loan {
    /// Whether, at `price`, Blend would lend at least `percent` of what is owed.
    pub fn is_covered_at(&self, price: i128, percent: i128) -> bool {
        self.xlm * price / ONE * self.lends / (ONE * ONE) >= self.owed * percent / 100
    }
}

/// Moves the payer's XLM to Blend, borrows the dollars and sends them to `to`.
pub fn open(env: &Env, setup: &Setup, terms: &Terms, xlm: i128, to: &Address) {
    let this = env.current_contract_address();
    TokenClient::new(env, &setup.xlm).transfer(&terms.payer, &this, &xlm);
    let_pool_take(env, setup, &setup.xlm, xlm);
    let requests = vec![
        env,
        blend::Request { request_type: SUPPLY_COLLATERAL, address: setup.xlm.clone(), amount: xlm },
        blend::Request { request_type: BORROW, address: setup.dollars.clone(), amount: terms.amount },
    ];
    blend::Client::new(env, &setup.pool).submit(&this, &this, to, &requests);
}

/// What this payment owes and keeps, with interest up to now. `None` once it is paid off.
pub fn read(env: &Env, setup: &Setup) -> Option<Loan> {
    let pool = blend::Client::new(env, &setup.pool);
    let positions = pool.get_positions(&env.current_contract_address());
    if positions.collateral.is_empty() && positions.liabilities.is_empty() {
        return None;
    }
    let (dollars, xlm) = (pool.get_reserve(&setup.dollars), pool.get_reserve(&setup.xlm));
    let debt = positions.liabilities.get(dollars.config.index).unwrap_or(0);
    let kept = positions.collateral.get(xlm.config.index).unwrap_or(0);
    Some(Loan {
        owed: (debt * dollars.data.d_rate + RATE - 1) / RATE,
        xlm: kept * xlm.data.b_rate / RATE,
        lends: xlm.config.c_factor as i128 * dollars.config.l_factor as i128,
    })
}

/// Pays off the loan with dollars that are already here, and brings back the XLM. Returns how
/// much came back.
pub fn pay_off(env: &Env, setup: &Setup, loan: &Loan) -> i128 {
    let this = env.current_contract_address();
    let xlm = TokenClient::new(env, &setup.xlm);
    let before = xlm.balance(&this);
    let mut requests = vec![env];
    if loan.owed > 0 {
        let_pool_take(env, setup, &setup.dollars, loan.owed);
        requests.push_back(blend::Request { request_type: REPAY, address: setup.dollars.clone(), amount: loan.owed });
    }
    // Blend reads any amount over the balance as all of it.
    requests.push_back(blend::Request {
        request_type: WITHDRAW_COLLATERAL,
        address: setup.xlm.clone(),
        amount: i64::MAX as i128,
    });
    blend::Client::new(env, &setup.pool).submit(&this, &this, &this, &requests);
    xlm.balance(&this) - before
}

/// Pays off the loan by selling `sold` of the XLM, and brings back the rest. Returns how much.
///
/// The XLM is locked until the loan is paid, and the loan can't be paid until the XLM is sold. So
/// Blend lends `sold` XLM for the length of this call (a flash loan). The seller turns it into
/// dollars, these pay off the loan, and the XLM that comes free pays back what Blend just lent.
pub fn pay_off_by_selling(env: &Env, setup: &Setup, loan: &Loan, sold: i128) -> i128 {
    let this = env.current_contract_address();
    let xlm = TokenClient::new(env, &setup.xlm);
    let before = xlm.balance(&this);
    TokenClient::new(env, &setup.dollars).approve(&this, &setup.pool, &loan.owed, &env.ledger().sequence());
    let request =
        |request_type, address: &Address, amount| blend::Request { request_type, address: address.clone(), amount };
    let requests = vec![
        env,
        request(REPAY, &setup.dollars, loan.owed),
        // A little more than it lent, because it rounds what is owed up. What's over comes back.
        request(REPAY, &setup.xlm, sold + ONE),
        // Blend reads any amount over the balance as all of it.
        request(WITHDRAW_COLLATERAL, &setup.xlm, i64::MAX as i128),
    ];
    let flash = blend::FlashLoan { contract: setup.seller.clone(), asset: setup.xlm.clone(), amount: sold };
    blend::Client::new(env, &setup.pool).flash_loan(&this, &flash, &requests);
    xlm.balance(&this) - before
}

/// Today's price of one XLM.
pub fn price(env: &Env, setup: &Setup, payer: &Address) -> i128 {
    let feed = FeedClient::new(env, &setup.feed);
    let asset = match &setup.price_of {
        PriceOf::Asset(asset) => asset.clone(),
        PriceOf::Payer => Asset::Stellar(payer.clone()),
    };
    let price = feed
        .lastprice(&asset)
        .filter(|last| last.timestamp + OLDEST_PRICE >= env.ledger().timestamp())
        .map(|last| last.price * ONE / 10i128.pow(feed.decimals()))
        .filter(|&price| price > 0);
    or_panic(env, price.ok_or(Error::NoPrice))
}

/// Allows the pool's next call to take exactly this much from this contract.
fn let_pool_take(env: &Env, setup: &Setup, token: &Address, amount: i128) {
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: token.clone(),
                fn_name: Symbol::new(env, "transfer"),
                args: (env.current_contract_address(), setup.pool.clone(), amount).into_val(env),
            },
            sub_invocations: vec![env],
        }),
    ]);
}
