//! Testnet only. How far each person has moved each price, for themselves alone.
//!
//! Gold may take a month to move 5%. Here you can see at once what that does to your trade.

#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, panic_with_error, Address, Env, Symbol};

#[contracttype]
enum Key {
    Percent(Address, Symbol),
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The percentage must be from 1 to 1000.
    Percent = 1,
}

#[contract]
pub struct PracticeMoves;

#[contractimpl]
impl PracticeMoves {
    /// Moves a price for `person`, to this percentage of the real one. It lasts about an hour.
    pub fn set(env: Env, person: Address, market: Symbol, percent: u32) {
        person.require_auth();
        if !(1..=1000).contains(&percent) {
            panic_with_error!(&env, Error::Percent);
        }
        env.storage().temporary().set(&Key::Percent(person, market), &percent);
    }

    pub fn percent(env: Env, person: Address, market: Symbol) -> u32 {
        env.storage().temporary().get(&Key::Percent(person, market)).unwrap_or(100)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{symbol_short, testutils::Address as _};

    #[test]
    fn each_person_moves_only_their_own_price_of_one_market() {
        let env = Env::default();
        env.mock_all_auths();
        let moves = PracticeMovesClient::new(&env, &env.register(PracticeMoves, ()));
        let (ana, ben) = (Address::generate(&env), Address::generate(&env));
        let (gold, euro) = (symbol_short!("XAU"), symbol_short!("EUR"));
        moves.set(&ana, &gold, &120);
        assert_eq!(
            (moves.percent(&ana, &gold), moves.percent(&ana, &euro), moves.percent(&ben, &gold)),
            (120, 100, 100)
        );
        for percent in [0, 1001] {
            assert_eq!(moves.try_set(&ana, &gold, &percent), Err(Ok(Error::Percent.into())));
        }
    }
}
