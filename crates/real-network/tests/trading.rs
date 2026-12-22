//! Trades at Reflector's real prices, on a copy of Stellar's real network. See `payments.rs` for how to
//! run it.

use shared::ONE;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Map, Symbol,
};
use trading_next::{Ask, Market, Setup, TradingNextClient};

const DOLLARS: &str = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const COINS: &str = "CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN"; // Reflector
const CURRENCIES: &str = "CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC";

/// The posts of the past hour are there already, so the clock goes back and lives through it again.
#[test]
#[ignore = "needs the internet"]
fn trades_bitcoin_and_gold_through_the_past_hour() {
    let env = real_network::copy();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    let [dollars, coins, currencies] = [DOLLARS, COINS, CURRENCIES].map(|one| Address::from_str(&env, one));
    let mut markets = Map::new(&env);
    markets.set(Symbol::new(&env, "BTC"), Market { feed: coins, most: 250 * ONE, fee: 300 });
    markets.set(Symbol::new(&env, "XAU"), Market { feed: currencies, most: 250 * ONE, fee: 100 });
    let setup = Setup { dollars: dollars.clone(), markets, wait: 300 };
    let trading = TradingNextClient::new(&env, &env.register(real_network::code("trading_next").as_slice(), (setup,)));
    let (person, shop) = (Address::generate(&env), Address::generate(&env));
    let (token, issuer) = (TokenClient::new(&env, &dollars), StellarAssetClient::new(&env, &dollars));
    issuer.mint(&trading.address, &(1_000 * ONE));
    issuer.mint(&person, &(200 * ONE));

    let go_on = |minutes: u64| env.ledger().with_mut(|now| now.timestamp += minutes * 60);
    env.ledger().with_mut(|now| now.timestamp -= 60 * 60);
    for market in ["BTC", "XAU"] {
        let market = Symbol::new(&env, market);
        // `lastprice` reads the feed's newest post, which is from the future here. That is only the check
        // that the feed is alive.
        let number = trading.open(&person, &market, &true, &(100 * ONE), &i128::MAX).number;
        assert_eq!(trading.settle(&person, &number).unwrap().start, None);
        go_on(11);
        let start = trading.settle(&person, &number).unwrap().start.unwrap();
        println!("{market:?} started at {}", start as f64 / 1e14);

        trading.pay(&person, &number, &shop, &(30 * ONE));
        go_on(11);
        let trade = trading.settle(&person, &number).unwrap();
        assert_eq!(trade.asked, Ask::Nothing);
        println!("$30 to a shop took ${}", (100 * ONE - trade.dollars) as f64 / 1e7);
        trading.close(&person, &number);
        go_on(5);
    }
    go_on(6);
    for trade in trading.trades(&person) {
        assert_eq!(trading.settle(&person, &trade.number), None);
    }
    let left = token.balance(&person);
    println!("${} came back of $200, with $60 paid", left as f64 / 1e7);
    assert_eq!(token.balance(&shop), 60 * ONE);
    assert!(left > 135 * ONE && left < 145 * ONE);
    assert_eq!(trading.room(), token.balance(&trading.address));
}
