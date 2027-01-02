/**
 * One app process for log-rotation.spec.ts: writes numbered lines through the real logger
 * setup and runs the real rotation when told to. Started with fork(), not a spec itself.
 */
import type { ConfigService } from '@nestjs/config'
import type { PinoLogger } from 'nestjs-pino'
import pino, { type TransportMultiOptions } from 'pino'

import { createLoggerConfig } from '@core/config/logger.config'
import { LogMaintenanceService } from '@core/logging/log-maintenance.service'

const { LOG_TEST_ID: id, LOG_TEST_DIR: active = '' } = process.env
const logging = {
  level: 'info',
  console: { enabled: false, pretty: false },
  directories: { active, archive: `${active}/archive` },
  rotation: { enabled: true, maxBytes: 100_000, checkIntervalMinutes: 0 },
  retentionDays: 7,
  shipper: { enabled: false }
}
const config = {
  get: (key: string) => (key === 'logging' ? logging : 'production')
} as unknown as ConfigService

const { transport } = createLoggerConfig(config).pinoHttp as { transport: TransportMultiOptions }
const stream = pino.transport(transport)
const log = pino({ base: null, timestamp: false }, stream)
const quiet = { info() {}, debug() {}, warn() {}, error() {} } as unknown as PinoLogger
const maintenance = new LogMaintenanceService(config, quiet)

let written = 0
const writer = setInterval(() => {
  for (let i = 0; i < 20; i++) log.info({ line: `${id}-${written++}`, pad: 'x'.repeat(200) })
}, 2)

process.on('message', async (message: string) => {
  if (message === 'rotate') {
    await maintenance.nightlyRotationAndCleanup()
    process.send?.({ rotated: true })
  } else {
    clearInterval(writer)
    stream.on('close', () => process.send?.({ written }, () => process.exit(0)))
    stream.end()
  }
})
process.send?.({ ready: true })
