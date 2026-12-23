//! Payments on a copy of Stellar's real network: Blend's own pool lends the dollars, Reflector says
//! the price, and Aquarius buys the XLM.
//!
//! These need the internet and the compiled contracts, so they only run when asked:
//! `stellar contract build && cargo test -p real-network -- --ignored --nocapture --test-threads 1`

use desk::{DeskClient, Rules};
use payment::{Error, PaymentClient};
use pool_seller::PoolSellerClient;
use real_network::code;
use shared::{Asset, Keep, Limits, PriceOf, Recipient, Setup, ONE};
use soroban_sdk::{
    testutils::{Address as _, BytesN as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Bytes, BytesN, Env, Symbol,
};
use testkit::{TestFeed, TestFeedClient};

const POOL: &str = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO"; // Blend, v2.1
const DOLLARS: &str = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75"; // Circle's USDC
const XLM: &str = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";
const COINS: &str = "CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN"; // Reflector
const AQUARIUS: &str = "CBBMQBNHB2FYVZYV7VNHOJHUMTFJLR4PUMRVQYNW6RHIKZO2NQMIBUCV"; // its pool for XLM and USDC

struct Scene<'a> {
    env: Env,
    xlm: TokenClient<'a>,
    dollars: TokenClient<'a>,
    seller: PoolSellerClient<'a>,
    desk: DeskClient<'a>,
    /// What our contracts read. Blend always reads its own.
    feed: Option<TestFeedClient<'a>>,
    price: i128,
}

impl Scene<'_> {
    /// Puts our contracts on the copy. With `own_feed`, a test can move the price that they see.
    fn open(own_feed: bool) -> Self {
        let env = real_network::copy();
        env.mock_all_auths();
        // Tests cost more than transactions. `cost` shows what each call takes.
        env.cost_estimate().budget().reset_unlimited();
        let [pool, dollars, xlm, coins, aquarius] =
            [POOL, DOLLARS, XLM, COINS, AQUARIUS].map(|one| Address::from_str(&env, one));
        let asset = Asset::Other(Symbol::new(&env, "XLM"));
        let real = shared::FeedClient::new(&env, &coins);
        let price = real.lastprice(&asset).unwrap().price * ONE / 10i128.pow(real.decimals());
        let feed = own_feed.then(|| TestFeedClient::new(&env, &env.register(TestFeed, ())));
        if let Some(feed) = &feed {
            feed.set(&asset, &price);
        }
        let seller = env.register(code("pool_seller").as_slice(), (&aquarius, &xlm, &dollars));
        let setup = Setup {
            pool,
            dollars: dollars.clone(),
            xlm: xlm.clone(),
            feed: feed.as_ref().map_or(coins, |feed| feed.address.clone()),
            price_of: PriceOf::Asset(asset),
            mail: env.register(code("mail").as_slice(), ()),
            seller: seller.clone(),
        };
        let payment = env.deployer().upload_contract_wasm(Bytes::from_slice(&env, &code("payment")));
        // Larger than at launch, to see how far the pool's liquidity goes.
        let most = 100_000 * ONE;
        let rules = Rules { guardian: Address::generate(&env), paused: false, most_each: most, most_total: most };
        let desk = env.register(code("desk").as_slice(), (setup, payment, rules));
        println!("XLM is at ${:.5}", price as f64 / ONE as f64);
        let desk = DeskClient::new(&env, &desk);
        desk.count_free(); // The first call is charged for storing our code too.
        Self {
            xlm: TokenClient::new(&env, &xlm),
            dollars: TokenClient::new(&env, &dollars),
            seller: PoolSellerClient::new(&env, &seller),
            desk,
            env,
            feed,
            price,
        }
    }

    /// Someone new. The XLM comes out of Blend's pool, because nobody can make more of it.
    fn person(&self, xlm: i128, dollars: i128) -> Address {
        let person = Address::generate(&self.env);
        self.xlm.transfer(&Address::from_str(&self.env, POOL), &person, &(xlm * ONE));
        StellarAssetClient::new(&self.env, &self.dollars.address).mint(&person, &(dollars * ONE));
        person
    }

    /// Pays a shop `dollars` while keeping about twice that in XLM.
    fn pay(&self, dollars: i128) -> Paid<'_> {
        let kept = dollars * 2 * ONE / self.price;
        let (payer, shop) = (self.person(kept + 100, 0), self.person(0, 0));
        let limits = Limits { low: self.price * 85 / 100, high: self.price * 130 / 100 };
        let (contract, number) = self.desk.pay(
            &payer,
            &Recipient::Address(shop.clone()),
            &(dollars * ONE),
            &Some(Keep { xlm: kept * ONE, limits }),
            &0,
            &BytesN::random(&self.env),
        );
        self.cost("open");
        assert_eq!(self.dollars.balance(&shop), dollars * ONE);
        assert_eq!(self.xlm.balance(&payer), 100 * ONE);
        Paid { contract: PaymentClient::new(&self.env, &contract), number, payer, kept: kept * ONE }
    }

    /// What the last call took from a transaction's limits, and its fee. The SDK counts rent too high.
    fn cost(&self, name: &str) {
        let (used, fee) = (self.env.cost_estimate().resources(), self.env.cost_estimate().fee());
        println!(
            "{name}: {:.2} XLM, {}M of 400M instructions, {} entries read, {} written, {} bytes written",
            fee.total as f64 / ONE as f64,
            used.instructions / 1_000_000,
            used.disk_read_entries + used.memory_read_entries,
            used.write_entries,
            used.write_bytes
        );
        println!("DEBUG {used:?} {fee:?}");
    }
}

struct Paid<'a> {
    contract: PaymentClient<'a>,
    number: u32,
    payer: Address,
    kept: i128,
}

#[test]
#[ignore = "needs the internet"]
fn keeps_xlm_pays_a_shop_and_gets_the_xlm_back() {
    let scene = Scene::open(false);
    let paid = scene.pay(40);
    let loan = paid.contract.loan(&paid.number).unwrap();
    println!("owes {}, keeps {}", loan.owed, loan.xlm);
    assert!(loan.owed >= 40 * ONE && loan.owed < 40 * ONE + 100 && loan.xlm >= paid.kept - 100);

    // An hour of interest is less than a cent.
    scene.env.ledger().with_mut(|now| {
        now.timestamp += 3600;
        now.sequence_number += 720;
    });
    StellarAssetClient::new(&scene.env, &scene.dollars.address).mint(&paid.payer, &(41 * ONE));
    paid.contract.close(&paid.number, &(41 * ONE));
    scene.cost("close");
    let left = scene.dollars.balance(&paid.payer);
    assert!(left <= ONE && left > ONE * 99 / 100);
    assert!(scene.xlm.balance(&paid.payer) >= 100 * ONE + paid.kept - 100);
    assert_eq!(scene.desk.count_free(), 1);
}

#[test]
#[ignore = "needs the internet"]
fn pays_off_by_selling_on_aquarius() {
    let scene = Scene::open(false);
    for dollars in [40, 1_000, 5_000] {
        let paid = scene.pay(dollars);
        let fair = dollars * ONE * ONE / scene.price;
        paid.contract.sell(&paid.number, &(fair * 102 / 100));
        scene.cost("sell");
        let sold = 100 * ONE + paid.kept - scene.xlm.balance(&paid.payer);
        println!(
            "${dollars}: sold {:.2}% more XLM than the live price",
            (sold * 10_000 / fair - 10_000) as f64 / 100.0
        );
        assert_eq!(paid.contract.loan(&paid.number), None);
    }
}

#[test]
#[ignore = "needs the internet"]
fn anyone_can_sell_at_the_low_price_but_not_before() {
    let scene = Scene::open(true);
    let paid = scene.pay(200);
    let feed = scene.feed.as_ref().unwrap();
    let asset = Asset::Other(Symbol::new(&scene.env, "XLM"));

    // Nobody but the payer may sell before that.
    scene.env.set_auths(&[]);
    assert!(paid.contract.try_sell(&paid.number, &i128::MAX).is_err());
    scene.env.mock_all_auths();
    let helper = scene.person(0, 300);
    let result = paid.contract.try_settle(&paid.number, &helper, &(300 * ONE));
    assert_eq!(result, Err(Ok(Error::WithinLimits.into())));

    // The exchange's price stays, so only our feed says that XLM fell. That is a better price than
    // the payer would get in a real fall, and all of it goes to them.
    feed.set(&asset, &(scene.price * 84 / 100));
    scene.env.set_auths(&[]);
    paid.contract.sell(&paid.number, &i128::MAX);
    scene.cost("sell at the limit");
    assert_eq!(paid.contract.loan(&paid.number), None);
    assert!(scene.xlm.balance(&paid.payer) > 100 * ONE + paid.kept * 49 / 100);
}

#[test]
#[ignore = "needs the internet"]
fn sells_xlm_to_pay_a_shop() {
    let scene = Scene::open(false);
    let (person, shop) = (scene.person(10_000, 0), scene.person(0, 0));
    let quote = scene.seller.quote(&(40 * ONE));
    assert_eq!(scene.seller.sell_and_pay(&person, &shop, &(40 * ONE), &(quote * 101 / 100)), quote);
    scene.cost("sell and pay");
    assert_eq!(scene.dollars.balance(&shop), 40 * ONE);
    assert_eq!(scene.xlm.balance(&person), 10_000 * ONE - quote);
    let fair = 40 * ONE * ONE / scene.price;
    assert!((quote - fair).abs() < fair / 50, "the exchange is {quote} and the feed {fair}");
}

/// Two payments that are open at once need two contracts. Storing a new one is most of what it costs.
#[test]
#[ignore = "needs the internet"]
fn uses_a_finished_contract_again_for_less() {
    let scene = Scene::open(false);
    let first = scene.pay(40);
    let second = scene.pay(40);
    assert_ne!(first.contract.address, second.contract.address);
    first.contract.sell(&first.number, &i128::MAX);
    assert_eq!(scene.pay(40).contract.address, first.contract.address);
}
