import { createBullBoard } from '@bull-board/api'
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter'
import { ExpressAdapter } from '@bull-board/express'
import { envFile } from '@shared/utils/environment'
import { Queue } from 'bullmq'
import { config as loadEnv } from 'dotenv'
import express from 'express'
import basicAuth from 'express-basic-auth'

import { dashboardHealth, dashboardSettings, startupLines } from './dashboard-settings'
import { QUEUE_NAMES } from './queues'

// No ConfigModule here to read .env; variables already set win over the file
loadEnv({ path: envFile() })

/**
 * Bull Board Dashboard
 *
 * Web-based monitoring UI for all Bull queues
 *
 * Features:
 * - Real-time job monitoring
 * - Job retry/remove capabilities
 * - Queue statistics and metrics
 * - Failed job inspection
 * - Job search and filtering
 *
 * Security (see dashboardSettings):
 * - HTTP Basic Auth; BULL_BOARD_PASSWORD is required and never printed
 * - Listens on loopback unless BULL_BOARD_HOST says otherwise: Basic Auth over plain
 *   HTTP must not face a network, so reach it through an SSH tunnel or a TLS proxy
 */

async function bootstrap() {
  const settings = dashboardSettings()
  const connection = settings.redis

  // Create queue instances for monitoring
  const queues = QUEUE_NAMES.map(
    name => new Queue(name, { connection, prefix: settings.queuePrefix })
  )

  // Create Bull Board
  const serverAdapter = new ExpressAdapter()
  serverAdapter.setBasePath('/admin/queues')

  createBullBoard({
    queues: queues.map(queue => new BullMQAdapter(queue)),
    serverAdapter
  })

  // Create Express app for dashboard
  const dashboardApp = express()

  // Add basic auth protection
  dashboardApp.use(
    '/admin/queues',
    basicAuth({
      users: { [settings.username]: settings.password },
      challenge: true,
      realm: 'Bull Board Dashboard'
    })
  )

  dashboardApp.use('/admin/queues', serverAdapter.getRouter())

  // Health check endpoint (unauthenticated: says nothing about the infrastructure)
  dashboardApp.get('/health', (_req, res) => {
    res.json(dashboardHealth())
  })

  // Root redirect
  dashboardApp.get('/', (req, res) => {
    res.redirect('/admin/queues')
  })

  dashboardApp.listen(settings.port, settings.host, () => {
    startupLines(
      settings,
      queues.map(queue => queue.name)
    ).forEach(line => console.log(line))
  })
}

bootstrap().catch(err => {
  console.error('Failed to start Bull Board:', err)
  process.exit(1)
})
