// The import order matters here: tracing must start before the imports below load the
// libraries it instruments (ioredis, pg), so it is not sorted
/* eslint-disable simple-import-sort/imports */
import './tracing.worker'

import { NestFactory } from '@nestjs/core'
import { PinoLogger } from 'nestjs-pino'

import { shutdownTracing } from '@core/observability/otel-sdk'

import { QueueWorkerModule } from './worker.module'

async function bootstrap() {
  process.env.APP_MODE = 'worker'
  const appContext = await NestFactory.createApplicationContext(QueueWorkerModule, {
    bufferLogs: true
  })
  // Signals are handled by shutdown() below, which calls appContext.close(). Do NOT add
  // enableShutdownHooks(): Nest would close in parallel and re-raise the signal mid-shutdown.
  const logger = await appContext.resolve(PinoLogger)
  logger.setContext('QueueWorker')

  const shutdownTimeoutMs = parseInt(process.env.WORKER_SHUTDOWN_TIMEOUT_MS || '30000', 10)
  let isShuttingDown = false
  let shutdownTimer: NodeJS.Timeout | undefined

  const shutdown = async (signal: string, reason?: unknown) => {
    if (isShuttingDown) {
      logger.warn({ signal }, 'Graceful shutdown already in progress, ignoring duplicate signal')
      return
    }
    isShuttingDown = true
    logger.warn({ signal, reason }, 'Queue worker received shutdown signal')

    shutdownTimer = setTimeout(() => {
      logger.error(
        { timeoutMs: shutdownTimeoutMs },
        'Graceful shutdown timed out, forcing process exit'
      )
      process.exit(1)
    }, shutdownTimeoutMs)

    try {
      await appContext.close()
      // Flush remaining spans once no more jobs can produce them
      await shutdownTracing()
      logger.info({ signal }, 'Queue worker shutdown completed')
      if (shutdownTimer) {
        clearTimeout(shutdownTimer)
      }
      process.exit(0)
    } catch (error) {
      logger.error({ error: (error as Error).message }, 'Queue worker shutdown failed')
      if (shutdownTimer) {
        clearTimeout(shutdownTimer)
      }
      process.exit(1)
    }
  }

  process.once('SIGINT', () => shutdown('SIGINT'))
  process.once('SIGTERM', () => shutdown('SIGTERM'))
  process.once('SIGUSR2', () => shutdown('SIGUSR2'))
  process.on('unhandledRejection', reason => shutdown('unhandledRejection', reason))
  process.on('uncaughtException', error => shutdown('uncaughtException', error))

  logger.info('🚧 Queue worker started')
}

bootstrap().catch(error => {
  console.error('Failed to start queue worker', error)
  process.exit(1)
})
