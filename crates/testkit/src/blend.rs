//! A Blend pool with Blend's own compiled contracts, the same ones that run on the network.
//!
//! The setup follows `BlendFixture` in blend-contract-sdk (MIT, see `vendor/blend`).

// Blend's own functions take that many.
#![allow(clippy::too_many_arguments)]

use crate::TestExchange;
use shared::{Asset, PriceData, ONE};
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env, String, Vec,
};

mod backstop {
    soroban_sdk::contractimport!(file = "../../vendor/blend/backstop.wasm");
}
mod comet {
    soroban_sdk::contractimport!(file = "../../vendor/blend/comet.wasm");
}
mod emitter {
    soroban_sdk::contractimport!(file = "../../vendor/blend/emitter.wasm");
}
mod factory {
    soroban_sdk::contractimport!(file = "../../vendor/blend/pool_factory.wasm");
}
mod pool {
    soroban_sdk::contractimport!(file = "../../vendor/blend/pool.wasm");
}

/// When every test starts.
pub const NOW: u64 = 1_800_000_000;

/// A price feed that says what the test tells it to.
#[contract]
pub struct TestFeed;

#[contractimpl]
impl TestFeed {
    pub fn set(env: Env, asset: Asset, price: i128) {
        env.storage().instance().set(&asset, &PriceData { price, timestamp: env.ledger().timestamp() });
    }

    pub fn decimals(_env: Env) -> u32 {
        7
    }

    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        env.storage().instance().get(&asset)
    }
}

/// XLM, dollars, a price feed, and a Blend pool with $100,000 to lend.
pub struct Market<'a> {
    pub env: Env,
    pub pool: Address,
    pub xlm: TokenClient<'a>,
    pub dollars: TokenClient<'a>,
    /// The feed that Blend uses. It answers for the two tokens.
    pub feed: TestFeedClient<'a>,
    /// Trades XLM for dollars, at first at the same price as the feed. It has $20,000 of each.
    pub exchange: Address,
}

impl Market<'_> {
    /// Opens the market with XLM at `price`.
    pub fn open(price: i128) -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.cost_estimate().budget().reset_unlimited();
        env.ledger().set_timestamp(NOW);
        env.ledger().set_sequence_number(100);
        let owner = Address::generate(&env);
        let new_token = || env.register_stellar_asset_contract_v2(owner.clone()).address();
        let (blnd, dollars, xlm) = (new_token(), new_token(), new_token());
        let feed = TestFeedClient::new(&env, &env.register(TestFeed, ()));
        let pool = open_pool(&env, &owner, &blnd, &dollars, &xlm, &feed.address);
        let market = Self {
            pool,
            xlm: TokenClient::new(&env, &xlm),
            dollars: TokenClient::new(&env, &dollars),
            feed,
            exchange: env.register(TestExchange, ()),
            env: env.clone(),
        };
        market.set_price(price);
        let lender = market.person(0, 100_000);
        let supply = pool::Request { request_type: 0, address: dollars, amount: 100_000 * ONE };
        market.pool().submit(&lender, &lender, &lender, &vec![&env, supply]);
        let giver = market.person(20_000 * ONE / price, 20_000);
        market.xlm.transfer(&giver, &market.exchange, &market.xlm.balance(&giver));
        market.dollars.transfer(&giver, &market.exchange, &(20_000 * ONE));
        market
    }

    /// Puts up a seller, whose constructor takes the exchange and the two tokens.
    pub fn seller<F: soroban_sdk::testutils::ContractFunctionSet + 'static>(&self, seller: F) -> Address {
        self.env.register(seller, (&self.exchange, &self.xlm.address, &self.dollars.address))
    }

    /// Someone new, with this much XLM and this many dollars.
    pub fn person(&self, xlm: i128, dollars: i128) -> Address {
        let person = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.xlm.address).mint(&person, &(xlm * ONE));
        StellarAssetClient::new(&self.env, &self.dollars.address).mint(&person, &(dollars * ONE));
        person
    }

    pub fn set_price(&self, price: i128) {
        self.feed.set(&Asset::Stellar(self.xlm.address.clone()), &price);
        self.feed.set(&Asset::Stellar(self.dollars.address.clone()), &ONE);
    }

    /// Someone sells XLM on the exchange until it is at `price`.
    pub fn trade_down_to(&self, price: i128) {
        let (xlm, dollars) = (self.xlm.balance(&self.exchange), self.dollars.balance(&self.exchange));
        let (left, path) = ((xlm * dollars / ONE * price).isqrt(), [&self.xlm.address, &self.dollars.address]);
        let (seller, amount) = (self.person(0, 0), xlm * dollars / left - xlm);
        StellarAssetClient::new(&self.env, &self.xlm.address).mint(&seller, &amount);
        let path = vec![&self.env, path[0].clone(), path[1].clone()];
        shared::RouterClient::new(&self.env, &self.exchange).swap_exact_tokens_for_tokens(
            &amount,
            &0,
            &path,
            &seller,
            &u64::MAX,
        );
    }

    /// Someone borrows most of the pool's dollars, so interest gets high.
    pub fn crowd(&self) {
        let borrower = self.person(1_000_000, 0);
        let supply = pool::Request { request_type: 2, address: self.xlm.address.clone(), amount: 1_000_000 * ONE };
        let borrow = pool::Request { request_type: 4, address: self.dollars.address.clone(), amount: 94_000 * ONE };
        self.pool().submit(&borrower, &borrower, &borrower, &vec![&self.env, supply, borrow]);
    }

    /// Lets time pass, with one ledger every five seconds.
    pub fn wait_days(&self, days: u64) {
        let ledger = self.env.ledger();
        ledger.set_timestamp(ledger.timestamp() + days * 86_400);
        ledger.set_sequence_number(ledger.sequence() + days as u32 * 17_280);
    }

    /// Whether `who` still owes or keeps anything in the pool.
    pub fn has_position(&self, who: &Address) -> bool {
        let positions = self.pool().get_positions(who);
        !positions.collateral.is_empty() || !positions.liabilities.is_empty()
    }

    fn pool(&self) -> pool::Client<'_> {
        pool::Client::new(&self.env, &self.pool)
    }
}

fn open_pool(env: &Env, owner: &Address, blnd: &Address, dollars: &Address, xlm: &Address, feed: &Address) -> Address {
    let mint = |token: &Address, amount: i128| StellarAssetClient::new(env, token).mint(owner, &amount);
    mint(blnd, 2_001_000 * ONE);
    mint(dollars, 50_025 * ONE);
    let comet = comet::Client::new(env, &env.register(comet::WASM, ()));
    comet.init(
        owner,
        &vec![env, blnd.clone(), dollars.clone()],
        &vec![env, ONE * 8 / 10, ONE * 2 / 10],
        &vec![env, 1_000 * ONE, 25 * ONE],
        &30_000,
    );
    comet.join_pool(&(199_900 * ONE), &vec![env, 2_000_000 * ONE, 50_000 * ONE], owner);

    let emitter = emitter::Client::new(env, &env.register(emitter::WASM, ()));
    StellarAssetClient::new(env, blnd).set_admin(&emitter.address);
    let (backstop, factory) = (Address::generate(env), Address::generate(env));
    emitter.initialize(blnd, &backstop, &comet.address);
    env.register_at(
        &backstop,
        backstop::WASM,
        (&comet.address, &emitter.address, blnd, dollars, &factory, Vec::<(Address, i128)>::new(env)),
    );
    let pool_hash = env.deployer().upload_contract_wasm(pool::WASM);
    let meta = factory::PoolInitMeta { backstop: backstop.clone(), blnd_id: blnd.clone(), pool_hash };
    env.register_at(&factory, factory::WASM, (meta,));

    let salt = BytesN::from_array(env, &[7; 32]);
    let name = String::from_str(env, "test");
    let pool = factory::Client::new(env, &factory).deploy(owner, &name, &salt, feed, &1_000_000, &4, &0);
    let client = pool::Client::new(env, &pool);
    for (index, (token, factor)) in [(xlm, 9_000_000), (dollars, 9_500_000)].into_iter().enumerate() {
        client.queue_set_reserve(token, &reserve(index as u32, factor));
        client.set_reserve(token);
    }
    backstop::Client::new(env, &backstop).deposit(owner, &pool, &(50_000 * ONE));
    client.set_status(&3);
    client.update_status();
    pool
}

/// The same terms as Blend's pool on the test network.
fn reserve(index: u32, factor: u32) -> pool::ReserveConfig {
    pool::ReserveConfig {
        index,
        decimals: 7,
        c_factor: factor,
        l_factor: factor,
        util: 7_000_000,
        max_util: 9_500_000,
        r_base: 5_000,
        r_one: 300_000,
        r_two: 1_000_000,
        r_three: 10_000_000,
        reactivity: 20,
        supply_cap: i128::MAX,
        enabled: true,
    }
}
