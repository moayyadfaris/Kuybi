# Service-to-service sign-in

- **Status:** Accepted
- **Date:** 2027-01-01
- **For:** v0.3.0 in the [roadmap](../../TODO.md)
- **Builds on:** [ADR 0013](../adr/0013-shared-sign-in.md), shared sign-in for people

## Summary

Orders runs a job at night and must ask Billing for something. Nobody is signed in, so Orders has no
token, and Billing cannot tell who is calling.

The proposal: Kuybi gives each service an account with a secret. A service exchanges its secret for a
short token that names **the caller** and **the one service it may be used at**. The called service
checks the token with the public keys it already has, and decides in its own code what that caller may
do.

## What works today, and what does not

| Situation                                    | Today                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| A person clicks, and Orders calls Billing    | Works: Orders passes on the person's token, and Billing checks it        |
| A job of Orders calls Billing, nobody waits  | No safe way: the person's token has expired, or there never was a person |
| Billing wants to allow Orders, but no others | Not possible: Billing only knows people and their roles                  |

Without an answer, people sign in as a made-up user with a stored password. Such an account has a role
meant for people, in every service, and its session ends at bad moments.

## Goals

- A service proves who it is without a person.
- A token for Billing is useless at any other service.
- A service may do nothing until the called service allows it, action by action.
- Secrets can be replaced without downtime, and an account can be stopped.
- A short outage of Kuybi does not stop services from calling each other.
- Services in other languages can take part.
- Nothing changes for those who do not use it.

## Not goals

- **Acting for a person who is not there.** Orders may send a customer's id as data. Billing then
  trusts Orders, not proof from the customer.
- **Services calling Kuybi's own API.** See the decisions at the end.
- **Encryption between services, finding their addresses, or a service mesh.**
- **Tokens that work across two separate Kuybi installations.**

## Options

**A. Kuybi issues short tokens (recommended).** Each service has one account and one secret. The called
service needs no new keys, and there is one place to stop a service. The cost: Kuybi must be reachable
every few minutes, and it holds a list of services.

**B. Every service signs its own tokens.** Kuybi is not involved, so its outages do not matter. But each
service needs a key pair, and must know the address of every caller's public keys. Ten services that
call each other mean many settings, and stopping one means changing all the others.

**C. One shared secret for each pair of services.** The easiest to build. But a secret that can check
can also pretend, every pair needs its own, and it is sent or stored in twice as many places.

**D. Certificates or a service mesh (mTLS).** The strongest, and right for large platforms that run one
already. As a requirement it breaks the roadmap's rule that Kuybi stays easy to run. It can be added
in front of A.

## How it works

```mermaid
sequenceDiagram
  participant O as Orders (job)
  participant K as Kuybi
  participant B as Billing
  O->>K: my name, my secret, "for billing"
  K-->>O: token, 10 minutes
  O->>B: request with the token
  B->>B: signature, issuer, "for billing", expiry
  B->>B: may "orders" do this here?
  B-->>O: answer
  Note over O,K: the token is reused until it is half as old as allowed
```

### 1. An account in Kuybi

A new table, `service_accounts`: a name such as `orders`, whether it is active, and up to two secrets.

- An administrator creates it through the API, with a new permission that only the super admin has at
  first. The answer shows the secret once.
- The secret is 256 random bits. Kuybi stores only its SHA-256 hash. A slow hash like bcrypt protects
  weak passwords; it adds nothing to a random secret.
- The name is what other services use in their code, so it cannot be changed, and a deleted name cannot
  be used again.

### 2. A token

`POST /oauth/token` follows the client credentials grant of OAuth 2.0 (RFC 6749), with the wanted
service in `audience`. Libraries for it exist in most languages. The answer has the standard's own
form, without Kuybi's envelope, as the public keys do today.

| Claim | In a person's token                | In a service's token                  |
| ----- | ---------------------------------- | ------------------------------------- |
| `sub` | The user's id                      | `service:orders`                      |
| `aud` | `kuybi`, the same for all services | `kuybi:billing`, one service only     |
| `sid` | The session                        | Not there                             |
| Roles | `role`, `roles`                    | Not there: a service never has a role |
| Life  | 10 minutes                         | 10 minutes                            |

It is signed with the same published key (ES256), so shared sign-in must be on. While it is off, the
endpoint says so.

**The two kinds cannot be confused.** Services built from Kuybi 0.2.0 or older refuse a service token
twice: the audience is wrong, and there is no session. Kuybi itself refuses it for the missing session.
Tests must keep both true.

Kuybi does not check that `billing` exists or that Orders may call it. A token opens nothing by itself,
because Billing decides. One list, in the service that knows its own actions, is easier to keep right
than two.

### 3. The called service decides

A route for services is marked, and only a marked route accepts a service's token:

```ts
@Post('refunds')
@ServiceRoute({ action: Action.Create, subject: Subject.Refund })
create(@CallingService() caller: string, @Body() refund: CreateRefundDto) {}
```

```ts title="src/auth/permissions.ts"
export const servicePermissions: ServicePermissions<Subject> = {
  orders: [{ action: Action.Create, subject: Subject.Refund }]
}
```

- A service that is not listed may do nothing. There is no super service.
- Routes with `JwtAuthGuard` stay for people. Their code reads the user's id, and a service has none.
- When both people and services need an action, write two routes that share the same code underneath.
- These routes do not use the rate limit by address: all calls of a service come from the same one.

### 4. The calling service

```ts
await this.services.fetch('billing', `${billingUrl}/api/v1/refunds`, { method: 'POST', ... })
```

It gets the token, keeps it in memory, and adds it to the request. It asks for a new one when half of
the life has passed. If Kuybi is down at that moment, the old token still works for up to 5 minutes, and
it keeps trying. After that the call fails with a clear reason, and a background job is retried later as
usual.

It never follows a redirect, because that could hand the token to someone else. Outside development it
refuses `http`, unless `KUYBI_ALLOW_HTTP=true` says that the network is private.

| New setting            | For                                                                                    |
| ---------------------- | -------------------------------------------------------------------------------------- |
| `KUYBI_SERVICE_NAME`   | The service's own name. Needed to be called: without it every service token is refused |
| `KUYBI_SERVICE_SECRET` | The secret. Needed only to call others                                                 |

## Replacing a secret, and stopping a service

- **Replace:** add a second secret, deploy it, wait until Kuybi shows that the old one is no longer
  used, remove the old one. Kuybi records when each was last used.
- **Leaked secret:** remove it. No new tokens are given out; those that exist work for up to 10 more
  minutes. This is the same limit that was accepted for people on 2026-12-29.
- **Leaked signing key:** as today, in ADR 0013.

## What is recorded

| Event                                                      | Where                                                                    |
| ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| Account created, stopped or deleted; secret added, removed | Kuybi's audit log, with who did it                                       |
| A wrong secret, or a stopped account                       | Kuybi's audit log, limited in number                                     |
| A token given out                                          | A metric and a log line, not the audit log: it happens every few minutes |
| A call from another service                                | The called service's request log, with the caller's name                 |

Secrets and tokens are never logged.

## What can go wrong

| Attack or mistake                           | Answer                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------ |
| Billing reuses the token it got from Orders | Refused elsewhere: the audience is Billing. It could still be used at Billing itself |
| Someone guesses secrets                     | 256 random bits, a limit on failed attempts, and the same answer for an unknown name |
| Orders is taken over                        | The attacker can do what Orders may do, and nothing else. Stop its account           |
| A database copy of Kuybi leaks              | It holds only hashes of random secrets                                               |
| A route is marked by mistake                | Nobody is listed for it, so it stays closed                                          |
| A person names themself like a service      | `sub` alone is never trusted: the kind of token is decided by audience and session   |

The limit on failed attempts counts for each address **and** name. Counting by name alone would let
anyone lock a service out.

**A related limit that exists today:** a person's token has the same audience everywhere. A service that
is taken over can use the tokens of people who visit it at other services, until they expire. This design
does not make that better or worse.

## Tests

- **Every wrong token is refused:** for another service, expired, unsigned, signed with another key, with
  a session added, a person's token on a service route, a service's token on a person's route, and at
  Kuybi.
- **Old services:** a project made with 0.2.0 refuses a service token.
- **Life of a secret:** replacing it without a failed call, removing it, stopping the account.
- **Kuybi down:** calls continue with the token in memory, then fail clearly, then recover.
- **Many calls at once** ask for one token, not many.
- **Both editions together:** `check:editions` gets a second service, and one calls the other from a job.

## Order of work

Each step can be merged by itself.

1. Accounts, secrets and the token endpoint in Kuybi, with their audit entries, and decision record 0015.
   **Done.**
2. `@ServiceRoute` and the permissions in Kuybi Service. **Done.**
3. The calling side, with the token kept in memory. **Done.**
4. The check with two services, the guide on kuybi.dev, and the changelog. **Done.**

After that the example with Products and Orders from the roadmap can use it.

## Decided by the owner on 2027-01-01

1. **May services call Kuybi's own API?** For example to look up a person's name or email. Not
   in this version. Kuybi's routes expect a person with a session, and opening them needs a careful list
   of what a service may read. The names of services and the tokens would stay the same when it comes.
2. **Who may create accounts?** Only the super admin, because a service can act without a
   person.
3. **10 minutes for the token's life?** Yes, as for people. Shorter means that a stopped service
   ends sooner, but also that an outage of Kuybi is felt sooner.
