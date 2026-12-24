use super::*;
use soroban_sdk::{testutils::Address as _, vec};

struct Setup<'a> {
    env: Env,
    owner: Address,
    client: BatchRevokeClient<'a>,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(BatchRevoke, ());
    let client = BatchRevokeClient::new(&env, &id);
    let owner = Address::generate(&env);
    Setup { env, owner, client }
}

/// Creates a token and gives a fresh spender an allowance over the owner's balance.
fn grant(s: &Setup, amount: i128) -> Grant {
    let admin = Address::generate(&s.env);
    let token = s.env.register_stellar_asset_contract_v2(admin).address();
    let spender = Address::generate(&s.env);
    token::Client::new(&s.env, &token).approve(&s.owner, &spender, &amount, &1000);
    Grant { token, spender }
}

fn allowance(s: &Setup, g: &Grant) -> i128 {
    token::Client::new(&s.env, &g.token).allowance(&s.owner, &g.spender)
}

#[test]
fn revokes_every_grant_in_one_call() {
    let s = setup();
    let a = grant(&s, 500);
    let b = grant(&s, i128::MAX);
    let kept = grant(&s, 7);

    let n = s
        .client
        .revoke(&s.owner, &vec![&s.env, a.clone(), b.clone()]);

    assert_eq!(n, 2);
    assert_eq!(allowance(&s, &a), 0);
    assert_eq!(allowance(&s, &b), 0);
    assert_eq!(allowance(&s, &kept), 7);
}

#[test]
fn needs_the_owners_authorization() {
    let s = setup();
    let a = grant(&s, 500);
    s.env.set_auths(&[]);

    assert!(s
        .client
        .try_revoke(&s.owner, &vec![&s.env, a.clone()])
        .is_err());
    assert_eq!(allowance(&s, &a), 500);
}

#[test]
fn rejects_an_empty_list() {
    let s = setup();
    assert_eq!(
        s.client.try_revoke(&s.owner, &Vec::new(&s.env)),
        Err(Ok(Error::NothingToRevoke))
    );
}

#[test]
fn reads_allowances_and_marks_tokens_that_do_not_answer() {
    let s = setup();
    let a = grant(&s, 500);
    let broken = Grant {
        token: Address::generate(&s.env),
        spender: Address::generate(&s.env),
    };
    let b = grant(&s, 7);

    let amounts = s.client.allowances(&s.owner, &vec![&s.env, a, broken, b]);

    assert_eq!(amounts, vec![&s.env, Some(500), None, Some(7)]);
}
