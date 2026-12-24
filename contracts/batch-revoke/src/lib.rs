#![no_std]
//! Reads several token allowances at once, and sets them to zero in one transaction.
//!
//! The contract holds no funds, stores nothing and has no admin. It can only
//! lower allowances to zero, and only for an owner who authorizes the call.

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, token, Address, Env, Vec};

/// One allowance to remove: `spender` may currently pull `token` from the owner.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Grant {
    pub token: Address,
    pub spender: Address,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    NothingToRevoke = 1,
}

#[contract]
pub struct BatchRevoke;

#[contractimpl]
impl BatchRevoke {
    /// Read-only: the allowance `owner` has given for each grant, in order.
    /// `None` means the token did not answer, so one broken token cannot
    /// hide the results for the others.
    pub fn allowances(env: Env, owner: Address, grants: Vec<Grant>) -> Vec<Option<i128>> {
        let mut amounts = Vec::new(&env);
        for grant in grants.iter() {
            let answer =
                token::Client::new(&env, &grant.token).try_allowance(&owner, &grant.spender);
            amounts.push_back(match answer {
                Ok(Ok(amount)) => Some(amount),
                _ => None,
            });
        }
        amounts
    }

    /// Revokes every grant in `grants` for `owner`. Either all succeed or none do.
    pub fn revoke(env: Env, owner: Address, grants: Vec<Grant>) -> Result<u32, Error> {
        if grants.is_empty() {
            return Err(Error::NothingToRevoke);
        }
        owner.require_auth();
        for grant in grants.iter() {
            // SEP-41 allows an expiration in the past only when the amount is zero.
            token::Client::new(&env, &grant.token).approve(&owner, &grant.spender, &0, &0);
        }
        Ok(grants.len())
    }
}

#[cfg(test)]
mod test;
