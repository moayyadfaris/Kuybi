# Example: a small shop from three applications

- **Status:** Accepted
- **Date:** 2027-01-01
- **For:** v0.4.0 in the [roadmap](../../TODO.md)
- **Needs:** Kuybi 0.3.0, for [calls between services](../adr/0015-service-sign-in.md)

## Summary

The guides explain shared sign-in, permissions in each service, background jobs and calls between
services one at a time. Nobody can yet see them work together, or see what happens when a part fails.

The proposal: a repository with **Kuybi**, **Products** and **Orders**. A person signs in once and places
an order. Orders saves it and answers. A job then asks Products for the stock. Products can be down, a
request can arrive twice, and a worker can stop halfway: one order stays one order, and the stock is
taken once.

It starts with one command, and its tests cause these failures on every push.

## Who it is for

A developer who read the microservices guide and asks: does this hold together, and what would my code
look like? They should have it running after one command, and find the interesting code in a few files.

## Goals

- One sign-in works in every service. Each service decides what a person may do there.
- One call from a service to another, as itself, with only the permission it needs.
- Each failure below has a test that causes it for real, with the processes running.
- One trace shows an order from the request in Orders to the stock in Products.
- One service can be updated while the others run.
- It says honestly when separate services are the wrong choice.

## Not goals

- **A real shop.** No payments, emails, carts, delivery, currencies or website. Payments and
  notifications follow only if this leaves something important unexplained.
- **A template to start from.** `create:service` is for that.
- **Kubernetes, a message broker, or events between services.**
- **Showing speed.** The load test does that.

## The parts

```mermaid
flowchart LR
  person([Person]) --> proxy[HAProxy]
  proxy -- "/api/v1/products" --> products[Products API]
  proxy -- "/api/v1/orders" --> orders[Orders API]
  proxy -- "other /api" --> kuybi[Kuybi API]
  orders --> worker[Orders worker]
  worker -- "as the service orders" --> products
  worker -. token .-> kuybi
```

| Part     | Its own data                  | People may                                          | Services may            |
| -------- | ----------------------------- | --------------------------------------------------- | ----------------------- |
| Kuybi    | Accounts, roles               | Sign up and sign in                                 | Get a token             |
| Products | Products, stock, who reserved | Read products; an `admin` adds and changes them     | `orders`: reserve stock |
| Orders   | Orders                        | Place orders and see their own; an `admin` sees all | Nothing                 |

There is one PostgreSQL server with three databases and three users, so no service can read another's
tables. They share one Redis, and Jaeger shows the traces. Kuybi needs its worker too, for account emails.
Products has no jobs, so its worker does not run.

## One order, step by step

1. The person sends `POST /api/v1/orders` with a product, a quantity and an `Idempotency-Key`.
2. Orders saves the order as `pending`, and in the same transaction the job in its outbox. It answers at
   once.
3. The Orders worker sends `PUT /api/v1/reservations/{orderId}` to Products, with its own token.
4. In one transaction, Products saves the reservation and lowers the stock. Its answer has the price.
5. Orders sets the order to `confirmed` with that price, or to `rejected` if there is not enough stock.
6. The person reads the order and sees the result.

### Why one order stays one order

| What repeats                              | What prevents a second effect                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------- |
| The person's request, after a lost answer | `Idempotency-Key`: the first answer again                                       |
| The job, after a crash or a timeout       | The order's id is the key of the reservation, so Products returns the first one |
| Two people wanting the last item          | The stock is lowered in the database only if enough is left                     |

Products does not use an `Idempotency-Key` for reservations on purpose. Kuybi keeps those for 24 hours,
and a job may come back later. A rule in the table holds forever. Showing both, and when to use which, is
one of the main lessons.

A rejected reservation is saved as well. Otherwise a job that runs again after new stock arrives could
take stock for an order that was already rejected.

### When Products is down

The order stays `pending`. The job is tried again with growing pauses, for about 2 hours. That is longer
than the default of a few seconds, and the code says why.

After the last try the order stays `pending`: Orders does not know whether the stock was taken, and must
not guess. The job is in the dead-letter queue, and the log and a metric show it. Running it again is
always safe, because of the order's id.

## The repository

```text
compose.yml          everything, with health checks
setup                one command: secrets, keys, tables, accounts, three products
haproxy.cfg
products/            made with create:service
orders/              made with create:service
tests/               the failures below, against the running containers
README.md            start, a walk through the code, when not to do this
```

**Kuybi is not copied.** Compose builds it from GitHub at a fixed version
(`build: https://github.com/moayyadfaris/Kuybi.git#v0.3.0`). This shows that nothing in Kuybi has to be
changed. The first start takes some minutes because of it; a published image could shorten that later.

**Products and Orders are normal created projects,** each with its `kuybi.json`, so `update:service` works
on them. The example feature (notes) is removed.

**`setup`** creates random secrets in a `.env` that Git ignores, the signing key, the databases, a super
admin, and the service account of Orders. It can run again and keeps what is there. It needs only Docker,
because Kuybi's own scripts run inside its image. The image does not contain the script that makes the
signing key, so `setup` makes the key with Node.js inside the same image.

The services run with `NODE_ENV=production`, so the strict settings apply. The containers talk over a
private Docker network, so `KUYBI_ALLOW_HTTP=true` is set, and a comment says when that is wrong.

## Options that were considered

| Question           | Choice                    | Why not the other                                                                     |
| ------------------ | ------------------------- | ------------------------------------------------------------------------------------- |
| Where it lives     | Its own repository        | In Kuybi, its code would have to follow each change, and a clone would get it as well |
| Ask for stock      | In a job, after answering | During the request, a stopped Products would stop new orders too                      |
| Who calls Products | Orders, as itself         | The person's token may have expired when the job runs                                 |
| The proxy          | HAProxy                   | The guide already describes it; any other works the same way                          |
| Repositories       | One for the whole example | Real teams often use one each; three would be hard to start and to read               |

## Tests

They run against the containers, on every push and once a week:

1. **The normal way:** sign up, sign in, order, confirmed, stock lower by that number.
2. **Permissions:** a person cannot reserve stock or see someone else's order; the token of Orders opens
   nothing but reservations.
3. **The same request twice,** and twice at the same moment: one order.
4. **More orders at once than stock:** exactly the stock is sold.
5. **Products is stopped:** orders are still accepted, and are confirmed once it is back.
6. **The Orders worker is killed** after Products reserved and before Orders saved it: one reservation.
7. **Kuybi is stopped:** signed-in people still order, and orders are still confirmed.
8. **Products is replaced by a new build** while orders arrive: none is lost.
9. **One trace** contains the spans of Orders and Products.

The pauses between tries are a setting, so that the tests do not wait for minutes.

## When a module would have been enough

The README starts with this, not ends with it. This shop would be better as **one Kuybi with two modules**:
one transaction would do what now needs a job, a reservation and a service account, and steps 3 to 5 would
disappear.

Separate services pay off when Products has its own team, its own release schedule, or a very different
load. The README shows both versions side by side: the parts to run, what can fail, and what a change costs.

## Order of work

1. The two services with their tables, permissions and own tests, without calling each other.
2. Compose, `setup` and the proxy: one sign-in through one address.
3. The reservation, and tests 1 to 4.
4. The failures, and tests 5 to 9.
5. README and a fixed version (`v1.0.0`).
6. The walkthrough on kuybi.dev, linked to that version.

Each step is shown before it is pushed. Problems found in Kuybi are fixed there, in a release, and not
worked around in the example.

With each Kuybi release, the example is updated with `update:service` and the new version number. That is
also a test of the release.

## Decisions for the owner

1. **The name.** Recommended: `kuybi-example-shop`, on your GitHub account.
2. **Public from the start?** Recommended: private until step 5, then public. An unfinished example makes a
   bad first impression, and the website can only link to a public one.
3. **Is the small scope right?** Recommended: yes. Payments would make it look more real, and would hide the
   parts it should show.
