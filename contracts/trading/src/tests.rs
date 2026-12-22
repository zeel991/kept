use super::*;
use shared::Asset;
use soroban_sdk::{contract, contractimpl, symbol_short};
use testkit::Market as World;

/// How far a person has moved a price. The real one is in `contracts/practice-moves`.
#[contract]
struct TestMoves;

#[contractimpl]
impl TestMoves {
    pub fn set(env: Env, person: Address, market: Symbol, percent: u32) {
        env.storage().temporary().set(&(person, market), &percent);
    }

    pub fn percent(env: Env, person: Address, market: Symbol) -> u32 {
        env.storage().temporary().get(&(person, market)).unwrap_or(100)
    }
}

const BTC: Symbol = symbol_short!("BTC");
const EUR: Symbol = symbol_short!("EUR");
const START: i128 = 40_000 * ONE;

struct Scene<'a> {
    world: World<'a>,
    trading: TradingClient<'a>,
    person: Address,
}

/// Bitcoin is at $40,000 and costs 0.3% to get in or out. The pool has $1,000, the person $500.
fn scene<'a>() -> Scene<'a> {
    let world = World::open(ONE / 4);
    let env = &world.env;
    let mut markets = Map::new(env);
    markets.set(BTC, Market { feed: world.feed.address.clone(), most: 250 * ONE, fee: 300 });
    markets.set(EUR, Market { feed: world.feed.address.clone(), most: 100 * ONE, fee: 50 });
    let setup = Setup { dollars: world.dollars.address.clone(), markets, practice: None };
    let trading = TradingClient::new(env, &env.register(Trading, (setup,)));
    let (giver, person) = (world.person(0, 1_000), world.person(0, 500));
    world.dollars.transfer(&giver, &trading.address, &(1_000 * ONE));
    let scene = Scene { world, trading, person };
    scene.set_price(100);
    scene
}

macro_rules! refused {
    ($call:expr, $error:expr) => {
        assert_eq!($call.map(|_| ()).unwrap_err().unwrap(), $error.into())
    };
}

impl Scene<'_> {
    /// As a percentage of where Bitcoin started.
    fn set_price(&self, percent: i128) {
        self.world.feed.set(&Asset::Other(BTC), &(START * percent / 100));
    }

    fn open(&self, is_up: bool, dollars: i128) -> Trade {
        self.trading.open(&self.person, &BTC, &is_up, &(dollars * ONE), &if is_up { i128::MAX } else { 0 })
    }

    fn has(&self, who: &Address) -> i128 {
        self.world.dollars.balance(who)
    }

    fn worth(&self, trade: &Trade) -> i128 {
        self.trading.worth(&self.person, &trade.number)
    }

    /// Whether the pool has all that it promised, and promised nothing for nobody.
    fn check_pool(&self) {
        let open: i128 = self.trading.trades(&self.person).iter().map(|trade| trade.dollars).sum();
        assert_eq!(self.trading.room(), self.has(&self.trading.address) - 2 * open);
        assert!(self.trading.room() >= 0);
    }
}

fn close_to(value: i128, dollars: i128) -> bool {
    (value - dollars).abs() < ONE / 100
}

#[test]
fn follows_the_price_both_ways_less_the_fee() {
    let scene = scene();
    let (up, down) = (scene.open(true, 100), scene.open(false, 100));
    assert_eq!(scene.has(&scene.person), 300 * ONE);
    // Getting in and out costs 0.6% in all.
    assert!(close_to(scene.worth(&up), 9940 * ONE / 100) && close_to(scene.worth(&down), 9940 * ONE / 100));
    scene.set_price(110);
    let paid = scene.trading.close(&scene.person, &up.number, &0);
    assert!(paid > 109 * ONE && paid < 110 * ONE);
    let lost = scene.trading.close(&scene.person, &down.number, &0);
    assert!(lost > 89 * ONE && lost < 90 * ONE);
    assert_eq!(scene.has(&scene.person), 300 * ONE + paid + lost);
    assert!(scene.trading.trades(&scene.person).is_empty());
    assert_eq!(scene.trading.room(), 1_200 * ONE - paid - lost);
}

#[test]
fn never_wins_or_loses_more_than_was_put_in() {
    let scene = scene();
    let (up, down) = (scene.open(true, 100), scene.open(false, 100));
    scene.set_price(500);
    assert_eq!((scene.worth(&up), scene.worth(&down)), (200 * ONE, 0));
    assert_eq!(scene.trading.close(&scene.person, &down.number, &0), 0);
    scene.set_price(1);
    assert!(scene.worth(&up) < 2 * ONE);
    scene.check_pool();
}

#[test]
fn the_pool_takes_only_what_it_can_pay() {
    let scene = scene();
    let friend = scene.world.person(0, 2_000);
    let open = |dollars: i128| scene.trading.try_open(&friend, &BTC, &true, &(dollars * ONE), &i128::MAX);
    for _ in 0..4 {
        open(249).unwrap().unwrap();
    }
    assert_eq!(scene.trading.room(), 4 * ONE);
    refused!(open(5), Error::PoolFull);
    open(4).unwrap().unwrap();
    assert_eq!(scene.trading.room(), 0);
    // Everyone wins the most that they can, and is paid to the last cent.
    scene.set_price(300);
    for trade in scene.trading.trades(&friend) {
        assert_eq!(scene.trading.close(&friend, &trade.number, &0), 2 * trade.dollars);
    }
    assert_eq!((scene.has(&scene.trading.address), scene.has(&friend)), (0, 3_000 * ONE));
}

#[test]
fn pays_a_shop_with_just_enough_of_a_trade() {
    let scene = scene();
    let Scene { trading, person, .. } = &scene;
    let shop = scene.world.person(0, 0);
    let trade = scene.open(true, 100);
    scene.set_price(150);
    let before = scene.worth(&trade);
    let part = trading.pay(person, &trade.number, &shop, &(40 * ONE), &(28 * ONE));
    assert_eq!(scene.has(&shop), 40 * ONE);
    assert!(part > 26 * ONE && part < 28 * ONE); // At a profit, it takes less than $40.
    assert!(close_to(scene.worth(&trade), before - 40 * ONE) && scene.worth(&trade) <= before - 40 * ONE);
    scene.check_pool();

    refused!(trading.try_pay(person, &trade.number, &shop, &(40 * ONE), &(26 * ONE)), Error::PriceMoved);
    for dollars in [0, -1, scene.worth(&trade) + 1] {
        refused!(trading.try_pay(person, &trade.number, &shop, &dollars, &i128::MAX), Error::Amount);
    }
    // Less than $1 of what was put in would be left, so its owner gets the rest.
    let (left, had) = (scene.worth(&trade), scene.has(person));
    trading.pay(person, &trade.number, &shop, &(left - ONE), &i128::MAX);
    assert!(trading.trades(person).is_empty());
    assert_eq!((scene.has(&shop), scene.has(person)), (39 * ONE + left, had + ONE));
    scene.check_pool();
}

#[test]
fn paying_can_not_take_more_than_was_set_aside() {
    // Rounding is at its worst when a trade is worth exactly twice what was put in.
    let scene = scene();
    let shop = scene.world.person(0, 0);
    let trade = scene.trading.open(&scene.person, &BTC, &true, &(3 * ONE + 1), &i128::MAX);
    scene.set_price(400);
    for dollars in [1, 3, ONE + 1, 2 * ONE + 1, 7] {
        scene.trading.pay(&scene.person, &trade.number, &shop, &dollars, &i128::MAX);
        scene.check_pool();
    }
}

#[test]
fn stops_when_the_price_moved_too_far() {
    let scene = scene();
    let Scene { trading, person, .. } = &scene;
    let try_open = |is_up: bool, limit: i128| trading.try_open(person, &BTC, &is_up, &(100 * ONE), &limit);
    refused!(try_open(true, START * 1002 / 1000), Error::PriceMoved);
    refused!(try_open(false, START * 998 / 1000), Error::PriceMoved);
    let trade = try_open(true, START * 1004 / 1000).unwrap().unwrap();
    refused!(trading.try_close(person, &trade.number, &(100 * ONE)), Error::PriceMoved);
    assert_eq!(scene.has(person), 400 * ONE);
}

#[test]
fn knowing_the_next_price_does_not_pay_unless_it_jumps() {
    // Someone watches real exchanges and trades just before the feed catches up.
    let gain = |percent: i128| {
        let scene = scene();
        let trade = scene.open(true, 100);
        scene.world.feed.set(&Asset::Other(BTC), &(START * (10_000 + percent) / 10_000));
        scene.worth(&trade) - 100 * ONE
    };
    assert!(gain(10) < 0 && gain(50) < 0); // 0.1% and 0.5%
    assert!(gain(100) > 0 && gain(100) < ONE / 2); // 1%: under 50 cents of $100. The README says so.
}

#[test]
fn refuses_an_old_price() {
    let scene = scene();
    let Scene { trading, person, world } = &scene;
    let trade = scene.open(true, 100);
    world.wait_days(1);
    refused!(trading.try_open(person, &BTC, &true, &ONE, &i128::MAX), Error::NoPrice);
    refused!(trading.try_close(person, &trade.number, &0), Error::NoPrice);
    refused!(trading.try_open(person, &EUR, &true, &ONE, &i128::MAX), Error::NoPrice);
    refused!(trading.try_open(person, &symbol_short!("DOGE"), &true, &ONE, &i128::MAX), Error::NoMarket);
    scene.set_price(100);
    trading.close(person, &trade.number, &0);
}

#[test]
fn anyone_can_end_a_trade_after_a_week() {
    let scene = scene();
    let Scene { trading, person, world } = &scene;
    let (first, second) = (scene.open(true, 100), scene.open(false, 100));
    world.wait_days(6);
    scene.set_price(110);
    refused!(trading.try_end(person, &first.number), Error::NotYet);
    world.wait_days(1);
    scene.set_price(110);
    let paid = trading.end(person, &first.number);
    assert!(paid > 109 * ONE);
    // The feed has gone quiet, so nobody can say what this is worth.
    world.wait_days(1);
    assert_eq!(trading.end(person, &second.number), 100 * ONE);
    assert_eq!(scene.has(person), 400 * ONE + paid);
    refused!(trading.try_end(person, &second.number), Error::NoTrade);
}

#[test]
fn has_limits() {
    let scene = scene();
    let Scene { trading, person, .. } = &scene;
    for dollars in [-1, 0, ONE - 1, 250 * ONE + 1] {
        refused!(trading.try_open(person, &BTC, &true, &dollars, &i128::MAX), Error::Amount);
    }
    for _ in 0..MOST_TRADES {
        scene.open(true, 1);
    }
    refused!(trading.try_open(person, &BTC, &true, &ONE, &i128::MAX), Error::TooManyTrades);
    // Nobody else can touch them.
    let stranger = scene.world.person(0, 0);
    refused!(trading.try_close(&stranger, &1, &0), Error::NoTrade);
    scene.world.env.set_auths(&[]);
    assert!(trading.try_close(person, &1, &0).is_err());
    assert!(trading.try_pay(person, &1, &stranger, &ONE, &i128::MAX).is_err());
}

#[test]
fn a_practice_price_moves_for_one_person() {
    let world = World::open(ONE / 4);
    let env = &world.env;
    let moves = env.register(TestMoves, ());
    let mut markets = Map::new(env);
    markets.set(BTC, Market { feed: world.feed.address.clone(), most: 100 * ONE, fee: 300 });
    let setup = Setup { dollars: world.dollars.address.clone(), markets, practice: Some(moves.clone()) };
    let trading = TradingClient::new(env, &env.register(Trading, (setup,)));
    world.feed.set(&Asset::Other(BTC), &START);
    let (ana, ben) = (world.person(0, 0), world.person(0, 0));
    TestMovesClient::new(env, &moves).set(&ana, &BTC, &120);
    assert_eq!((trading.price(&ana, &BTC), trading.price(&ben, &BTC)), (START * 12 / 10, START));
}
