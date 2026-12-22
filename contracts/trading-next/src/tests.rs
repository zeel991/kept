use super::*;
use shared::{Asset, PriceData};
use soroban_sdk::{contract, contractimpl, symbol_short, testutils::Ledger};
use testkit::{Market as World, NOW};

const EVERY: u64 = 300;
const MINUTE: u64 = 60;
const BTC: Symbol = symbol_short!("BTC");
const START: i128 = 40_000 * ONE;

/// A feed that remembers its posts, as Reflector does.
#[contract]
struct TestHistory;

#[contractimpl]
impl TestHistory {
    pub fn post(env: Env, time: u64, price: i128) {
        env.storage().instance().set(&time, &price);
        env.storage().instance().set(&"last", &time);
    }
    pub fn forget(env: Env, time: u64) {
        env.storage().instance().remove(&time);
    }
    pub fn resolution(_env: Env) -> u32 {
        EVERY as u32
    }
    pub fn price(env: Env, _asset: Asset, timestamp: u64) -> Option<PriceData> {
        env.storage().instance().get(&timestamp).map(|price| PriceData { price, timestamp })
    }
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        Self::price(env.clone(), asset, env.storage().instance().get(&"last")?)
    }
}

struct Scene<'a> {
    world: World<'a>,
    feed: TestHistoryClient<'a>,
    trading: TradingNextClient<'a>,
    person: Address,
    shop: Address,
}

/// Bitcoin is at $40,000 and costs 0.3% to get in or out. The pool has $1,000, the person $500. A price
/// has to be from five minutes after someone asked.
fn scene<'a>() -> Scene<'a> {
    let world = World::open(ONE / 4);
    let env = &world.env;
    let feed = TestHistoryClient::new(env, &env.register(TestHistory, ()));
    let mut markets = Map::new(env);
    markets.set(BTC, Market { feed: feed.address.clone(), most: 250 * ONE, fee: 300 });
    let setup = Setup { dollars: world.dollars.address.clone(), markets, wait: EVERY };
    let trading = TradingNextClient::new(env, &env.register(TradingNext, (setup,)));
    let (giver, person, shop) = (world.person(0, 1_000), world.person(0, 500), world.person(0, 0));
    world.dollars.transfer(&giver, &trading.address, &(1_000 * ONE));
    let scene = Scene { world, feed, trading, person, shop };
    scene.post(100);
    scene
}

macro_rules! refused {
    ($call:expr, $error:expr) => {
        assert_eq!($call.map(|_| ()).unwrap_err().unwrap(), $error.into())
    };
}

impl Scene<'_> {
    fn now(&self) -> u64 {
        self.world.env.ledger().timestamp()
    }

    /// Posts a price for this moment, as a percentage of where Bitcoin started.
    fn post(&self, percent: i128) {
        self.feed.post(&(self.now() / EVERY * EVERY), &(START * percent / 100));
    }

    fn wait(&self, seconds: u64) {
        self.world.env.ledger().with_mut(|now| {
            now.timestamp += seconds;
            now.sequence_number += (seconds / 5) as u32;
        });
    }

    /// Goes on for ten minutes, with this price in both posts.
    fn go_on(&self, percent: i128) {
        for _ in 0..2 {
            self.wait(EVERY);
            self.post(percent);
        }
    }

    fn open(&self, is_up: bool, dollars: i128) -> u32 {
        self.trading.open(&self.person, &BTC, &is_up, &(dollars * ONE), &if is_up { i128::MAX } else { 0 }).number
    }

    /// Opens a trade and lets it start.
    fn started(&self, is_up: bool, dollars: i128) -> u32 {
        let number = self.open(is_up, dollars);
        self.go_on(100);
        assert!(self.settle(number).unwrap().start.is_some());
        number
    }

    fn settle(&self, number: u32) -> Option<Trade> {
        let trade = self.trading.settle(&self.person, &number);
        self.check_pool();
        trade
    }

    fn worth(&self, number: u32) -> i128 {
        self.trading.worth(&self.person, &number).unwrap()
    }

    fn has(&self, who: &Address) -> i128 {
        self.world.dollars.balance(who)
    }

    /// Whether the pool has all that it promised, and promised nothing for nobody.
    fn check_pool(&self) {
        let set_aside: i128 = self.trading.trades(&self.person).iter().map(|trade| trade.set_aside()).sum();
        assert_eq!(self.trading.room(), self.has(&self.trading.address) - set_aside);
        assert!(self.trading.room() >= 0);
    }
}

fn close_to(value: i128, dollars: i128) -> bool {
    (value - dollars).abs() < ONE / 100
}

#[test]
fn starts_and_ends_at_prices_from_after_the_person_asked() {
    let scene = scene();
    scene.wait(4 * MINUTE);
    let number = scene.open(true, 100);
    assert_eq!(scene.has(&scene.person), 400 * ONE);
    assert_eq!(scene.trading.worth(&scene.person, &number), None);
    // This post is from one minute later. It may still have in it what was known before.
    scene.wait(MINUTE);
    scene.post(101);
    assert_eq!(scene.settle(number).unwrap().start, None);
    scene.wait(EVERY);
    scene.post(102);
    assert_eq!(scene.settle(number).unwrap().start, Some(price::with_fee(START * 102 / 100, 300, true)));

    scene.go_on(150);
    scene.trading.close(&scene.person, &number);
    assert!(scene.settle(number).is_some());
    scene.go_on(140);
    let had = scene.has(&scene.person);
    assert_eq!(scene.settle(number), None);
    // From 102 to 140, less 0.3% on both sides.
    let paid = scene.has(&scene.person) - had;
    assert!(paid > 136 * ONE && paid < 137 * ONE);
    assert_eq!(scene.trading.room(), scene.has(&scene.trading.address));
}

#[test]
fn knowing_a_price_before_the_feed_does_not_pay() {
    // Bitcoin jumps by 5%. Someone sees it at once, gets in, and gets out when the feed has it.
    let scene = scene();
    let number = scene.open(true, 100);
    scene.go_on(105);
    scene.settle(number);
    scene.trading.close(&scene.person, &number);
    scene.go_on(105);
    scene.settle(number);
    assert!(close_to(scene.has(&scene.person), 500 * ONE - ONE * 60 / 100)); // The fees.

    // It falls by 5%. Someone who is in sees it at once, and gets out or pays with all they can.
    for pays in [false, true] {
        let number = scene.started(true, 100);
        let before = scene.has(&scene.person) + scene.has(&scene.shop);
        if pays {
            scene.trading.pay(&scene.person, &number, &scene.shop, &(89 * ONE));
        } else {
            scene.trading.close(&scene.person, &number);
        }
        scene.go_on(95);
        if scene.settle(number).is_some() {
            scene.trading.close(&scene.person, &number);
            scene.go_on(95);
            scene.settle(number);
        }
        let got = scene.has(&scene.person) + scene.has(&scene.shop) - before;
        assert!(got > 94 * ONE && got < 95 * ONE, "{got}");
        scene.go_on(100);
    }
}

#[test]
fn a_shop_is_paid_at_once_and_the_trade_is_charged_later() {
    let scene = scene();
    let Scene { trading, person, shop, .. } = &scene;
    let number = scene.started(true, 100);
    scene.go_on(150);
    let worth = scene.worth(number);
    trading.pay(person, &number, shop, &(60 * ONE));
    assert_eq!(scene.has(shop), 60 * ONE);
    scene.check_pool();
    // One thing at a time.
    refused!(trading.try_pay(person, &number, shop, &ONE), Error::Waiting);
    refused!(trading.try_close(person, &number), Error::Waiting);
    scene.go_on(150);
    let left = scene.settle(number).unwrap();
    assert!(left.asked == Ask::Nothing && close_to(scene.worth(number), worth - 60 * ONE));
    assert!(scene.worth(number) <= worth - 60 * ONE);

    // At a lower price, the same payment takes more of the trade.
    trading.pay(person, &number, shop, &(40 * ONE));
    scene.go_on(140);
    assert!(left.dollars - scene.settle(number).unwrap().dollars > 40 * ONE * 100 / 140);
}

#[test]
fn a_payment_leaves_enough_for_the_next_price() {
    let scene = scene();
    let Scene { trading, person, shop, .. } = &scene;
    let number = scene.started(true, 100);
    for dollars in [0, -1, scene.worth(number) - 10 * ONE + 1] {
        refused!(trading.try_pay(person, &number, shop, &dollars), Error::Amount);
    }
    trading.pay(person, &number, shop, &(scene.worth(number) - 10 * ONE));
    // Even after a fall of 10%, the trade covers it. What is left is under $1, so it goes back.
    scene.go_on(90);
    let had = scene.has(person);
    assert_eq!(scene.settle(number), None);
    assert!(scene.has(person) > had && scene.has(person) < had + ONE);

    // After a fall of 20% it doesn't. The pool carries the rest.
    scene.go_on(100);
    let number = scene.started(true, 100);
    trading.pay(person, &number, shop, &(80 * ONE));
    scene.go_on(75);
    let had = scene.has(person);
    assert_eq!((scene.settle(number), scene.has(person)), (None, had));
}

#[test]
fn a_start_beyond_the_limit_gives_the_dollars_back() {
    let scene = scene();
    for (is_up, limit, percent) in [(true, START * 102 / 100, 103), (false, START * 98 / 100, 97)] {
        scene.go_on(100);
        let trade = scene.trading.open(&scene.person, &BTC, &is_up, &(100 * ONE), &limit);
        scene.go_on(percent);
        assert_eq!(scene.settle(trade.number), None);
        assert_eq!(scene.has(&scene.person), 500 * ONE);
    }
}

#[test]
fn never_wins_or_loses_more_than_was_put_in() {
    let scene = scene();
    let (up, down) = (scene.started(true, 100), scene.started(false, 100));
    scene.go_on(500);
    assert_eq!((scene.worth(up), scene.worth(down)), (200 * ONE, 0));
    for number in [up, down] {
        scene.trading.close(&scene.person, &number);
    }
    scene.go_on(500);
    assert_eq!((scene.settle(up), scene.settle(down)), (None, None));
    assert_eq!(scene.has(&scene.person), 500 * ONE);
}

#[test]
fn the_pool_takes_only_what_it_can_pay() {
    let scene = scene();
    let friend = scene.world.person(0, 2_000);
    let open = |dollars: i128| scene.trading.try_open(&friend, &BTC, &true, &(dollars * ONE), &i128::MAX);
    for _ in 0..4 {
        open(249).unwrap().unwrap();
    }
    refused!(open(5), Error::PoolFull);
    open(4).unwrap().unwrap();
    assert_eq!(scene.trading.room(), 0);
    scene.go_on(100);
    let trades = scene.trading.trades(&friend);
    trades.iter().for_each(|trade| scene.trading.close(&friend, &trade.number));
    scene.go_on(300);
    trades.iter().for_each(|trade| assert_eq!(scene.trading.settle(&friend, &trade.number), None));
    assert_eq!((scene.has(&scene.trading.address), scene.has(&friend)), (0, 3_000 * ONE));
}

#[test]
fn uses_the_next_post_if_the_feed_skipped_one() {
    let scene = scene();
    let number = scene.open(true, 100);
    scene.wait(3 * EVERY);
    assert_eq!(scene.settle(number).unwrap().start, None);
    scene.post(110);
    assert_eq!(scene.settle(number).unwrap().start, Some(price::with_fee(START * 110 / 100, 300, true)));
}

#[test]
fn a_price_that_the_feed_forgot_is_replaced_by_the_last_one() {
    let scene = scene();
    let number = scene.open(true, 100);
    scene.go_on(90);
    for back in 0..3 {
        scene.feed.forget(&(NOW / EVERY * EVERY + back * EVERY));
    }
    scene.wait(DAY - 2 * EVERY);
    scene.post(120);
    assert_eq!(scene.settle(number).unwrap().start, None);
    scene.wait(EVERY);
    assert_eq!(scene.settle(number).unwrap().start, Some(price::with_fee(START * 120 / 100, 300, true)));
}

#[test]
fn everyone_is_paid_when_the_feed_dies() {
    let scene = scene();
    let (started, waiting) = (scene.started(true, 100), scene.open(false, 100));
    scene.world.wait_days(6);
    refused!(scene.trading.try_end(&scene.person, &started), Error::NotYet);
    refused!(scene.trading.try_open(&scene.person, &BTC, &true, &ONE, &i128::MAX), Error::NoPrice);
    scene.world.wait_days(1);
    // Anyone may do both.
    scene.world.env.set_auths(&[]);
    scene.trading.end(&scene.person, &started);
    assert_eq!(scene.settle(waiting), None);
    assert!(scene.settle(started).is_some());
    scene.world.wait_days(7);
    assert_eq!(scene.settle(started), None);
    assert_eq!(scene.has(&scene.person), 500 * ONE);
}

#[test]
fn has_limits() {
    let scene = scene();
    let Scene { trading, person, shop, .. } = &scene;
    for dollars in [-1, 0, ONE - 1, 250 * ONE + 1] {
        refused!(trading.try_open(person, &BTC, &true, &dollars, &i128::MAX), Error::Amount);
    }
    refused!(trading.try_open(person, &symbol_short!("DOGE"), &true, &ONE, &i128::MAX), Error::NoMarket);
    for _ in 0..MOST_TRADES {
        scene.open(true, 1);
    }
    refused!(trading.try_open(person, &BTC, &true, &ONE, &i128::MAX), Error::TooManyTrades);
    refused!(trading.try_pay(person, &1, shop, &ONE), Error::Waiting);
    // Nobody else can ask for anything.
    refused!(trading.try_close(shop, &1), Error::NoTrade);
    scene.world.env.set_auths(&[]);
    assert!(trading.try_close(person, &1).is_err());
    assert!(trading.try_pay(person, &1, shop, &ONE).is_err());
    assert!(trading.try_open(person, &BTC, &true, &ONE, &i128::MAX).is_err());
}
