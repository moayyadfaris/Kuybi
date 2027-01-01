/**
 * Two small services for check-editions.js, on the built base of a real one: "billing" has a
 * route for services, and a job of "orders" calls it. They stand in for two projects of
 * create:service, and use the settings and tables of the service whose build they get.
 *
 * Usage: node calling-services.js <folder of the built service> <billing | orders>
 */
const { createRequire } = require('node:module')
const path = require('node:path')

const [folder, role] = process.argv.slice(2)
// The service's own packages and base: dist-service/service beside core, or a project's dist
const load = createRequire(path.join(folder, 'main.js'))
const core = folder.endsWith('service') ? '../core' : './core'

const { Body, Controller, Inject, Module, Post } = load('@nestjs/common')
const { APP_GUARD } = load('@nestjs/core')
const { ThrottlerGuard } = load('@nestjs/throttler')
const { BullModule, Processor, WorkerHost } = load('@nestjs/bullmq')
const { apiModules, workerModules } = load(`${core}/app/base-modules`)
const auth = load(`${core}/service-auth`)

const parts = {
  configuration: load('./config/configuration').default,
  validate: load('./config/validation').validate,
  database: load('./database/database.module').DatabaseModule
}

function billing() {
  class RefundsController {
    create(caller, body) {
      return { caller, amount: body.amount }
    }
  }
  const create = [RefundsController.prototype, 'create']
  const method = Object.getOwnPropertyDescriptor(...create)
  auth.CallingService()(...create, 0)
  Body()(...create, 1)
  Post()(...create, method)
  auth.ServiceRoute({ action: 'create', subject: 'Refund' })(...create, method)
  Controller('v1/refunds')(RefundsController)

  class BillingModule {}
  Module({
    imports: apiModules(parts, [
      auth.ServiceAuthModule.forRoot({}, { orders: [{ action: 'create', subject: 'Refund' }] }),
      load(`${core}/health/health.module`).HealthModule.with([auth.KuybiKeysCheck])
    ]),
    controllers: [RefundsController],
    providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }]
  })(BillingModule)
  return load(`${core}/app/run-api`).runApi(BillingModule)
}

function orders() {
  class RefundsProcessor extends WorkerHost {
    constructor(services) {
      super()
      this.services = services
    }

    async process({ data }) {
      const response = await this.services.fetch(
        'billing',
        `${process.env.BILLING_URL}/api/v1/refunds`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(data)
        }
      )
      return { status: response.status, body: await response.json() }
    }
  }
  Inject(auth.ServiceCalls)(RefundsProcessor, undefined, 0)
  Processor('refunds')(RefundsProcessor)

  class OrdersModule {}
  Module({
    imports: workerModules(parts, [
      BullModule.registerQueue({ name: 'refunds' }),
      auth.ServiceCallsModule
    ]),
    providers: [RefundsProcessor]
  })(OrdersModule)
  return load(`${core}/app/run-worker`).runWorker(OrdersModule)
}

void { billing, orders }[role]()
