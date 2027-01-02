import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Cron, CronExpression } from '@nestjs/schedule'
import { errorMessage } from '@shared/utils/error.util'
import { postFile } from '@shared/utils/post-file.util'
import { randomBytes } from 'crypto'
import { promises as fsPromises } from 'fs'
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino'
import * as path from 'path'
import { setTimeout as sleep } from 'timers/promises'

import { REOPEN_CHECK_MS } from './log-file.transport'

interface LoggingConfig {
  directories: { active: string; archive: string }
  rotation: { enabled: boolean; maxBytes: number; checkIntervalMinutes: number }
  retentionDays: number
  shipper: { enabled: boolean; endpoint?: string; apiKey?: string }
}

/**
 * How long an archive may still receive lines after the rename: every writer notices within
 * REOPEN_CHECK_MS, the rest is margin for a busy machine. This import also brings the
 * transport into the service edition, which compiles only imported files.
 */
const LATE_LINES_MS = 8 * REOPEN_CHECK_MS

/**
 * Rotates, ships and deletes the log files. It runs in every process, and several processes
 * may share one folder (PM2 instances, the worker). They need no lock: a rename succeeds in
 * only one of them, and that one ships the archive.
 */
@Injectable()
export class LogMaintenanceService implements OnModuleInit, OnModuleDestroy {
  private readonly loggingConfig: LoggingConfig
  private intervalRef?: NodeJS.Timeout
  private readonly isTestEnv: boolean
  /** Archives this process made and still has to send; a failed one stays for the next check */
  private unsent: string[] = []

  constructor(
    private readonly configService: ConfigService,
    @InjectPinoLogger(LogMaintenanceService.name)
    private readonly logger: PinoLogger
  ) {
    this.loggingConfig = this.configService.get<LoggingConfig>('logging', {
      directories: { active: './logs', archive: './logs/archive' },
      rotation: { enabled: true, maxBytes: 10 * 1024 * 1024, checkIntervalMinutes: 15 },
      retentionDays: 7,
      shipper: { enabled: false }
    })
    this.isTestEnv = this.configService.get<string>('app.env', 'development') === 'test'
  }

  onModuleInit() {
    if (
      this.isTestEnv ||
      !this.loggingConfig.rotation.enabled ||
      this.loggingConfig.rotation.checkIntervalMinutes <= 0
    ) {
      return
    }

    const intervalMs = this.loggingConfig.rotation.checkIntervalMinutes * 60 * 1000
    this.intervalRef = setInterval(() => {
      this.rotate(false).catch(error =>
        this.logger.error({ error: error.message }, 'Failed to run scheduled log rotation')
      )
    }, intervalMs)
  }

  onModuleDestroy() {
    if (this.intervalRef) {
      clearInterval(this.intervalRef)
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async nightlyRotationAndCleanup() {
    if (this.isTestEnv || !this.loggingConfig.rotation.enabled) {
      return
    }

    await this.rotate(true)
    await this.cleanupArchives()
  }

  /** Archives the files over the size limit, or with `force` every file that has lines */
  async rotate(force: boolean) {
    const { directories, rotation, shipper } = this.loggingConfig
    await fsPromises.mkdir(directories.active, { recursive: true })
    await fsPromises.mkdir(directories.archive, { recursive: true })

    const otherDisk: { from: string; to: string }[] = []
    for (const file of ['server.log', 'error.log']) {
      const filePath = path.join(directories.active, file)
      const stats = await this.safeStat(filePath)
      if (!stats || stats.size === 0) continue
      if (!force && stats.size < rotation.maxBytes) continue

      // The random part keeps two processes in the same millisecond from replacing each
      // other's archive
      const time = new Date().toISOString().replace(/[:.]/g, '-')
      const archiveName = `${path.parse(file).name}_${time}_${randomBytes(4).toString('hex')}.log`
      const archivePath = path.join(directories.archive, archiveName)

      try {
        await fsPromises.rename(filePath, archivePath)
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException
        // Another process renamed it first
        if (code === 'ENOENT') continue
        if (code !== 'EXDEV') throw error
        // The archive folder is on another disk: rename here, copy when no more lines come
        const from = path.join(directories.active, archiveName)
        if (!(await this.renameIfPresent(filePath, from))) continue
        otherDisk.push({ from, to: archivePath })
      }
      this.logger.info(
        { source: filePath, destination: archivePath, sizeBytes: stats.size },
        'Rotated log file'
      )
      if (shipper.enabled) this.unsent.push(archivePath)
    }

    if (otherDisk.length === 0 && this.unsent.length === 0) return
    // Taken now, so an overlapping run does not send the same archives
    const toSend = this.unsent
    this.unsent = []
    await sleep(LATE_LINES_MS)
    for (const { from, to } of otherDisk) {
      try {
        await fsPromises.copyFile(from, to)
        await fsPromises.unlink(from)
      } catch (error) {
        // Nothing is lost: the lines stay in the active folder
        this.logger.error({ from, to, error: errorMessage(error) }, 'Failed to move log archive')
      }
    }
    for (const archivePath of toSend) {
      if (!(await this.safeStat(archivePath))) continue // deleted by retention
      if (!(await this.shipArchive(archivePath))) this.unsent.push(archivePath)
    }
  }

  private async renameIfPresent(from: string, to: string): Promise<boolean> {
    try {
      await fsPromises.rename(from, to)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
  }

  private async cleanupArchives() {
    const cutoff = Date.now() - this.loggingConfig.retentionDays * 24 * 60 * 60 * 1000
    const archives = await this.listArchives()
    for (const archive of archives) {
      if (archive.mtimeMs < cutoff) {
        // `force`: another process may have deleted it already
        await fsPromises.rm(archive.path, { force: true })
        this.logger.debug({ archive: archive.path }, 'Deleted expired archive')
      }
    }
  }

  private async listArchives() {
    try {
      const entries = await fsPromises.readdir(this.loggingConfig.directories.archive)
      const result = []
      for (const entry of entries) {
        if (!entry.endsWith('.log')) continue
        const filePath = path.join(this.loggingConfig.directories.archive, entry)
        const stats = await this.safeStat(filePath)
        if (!stats) continue
        result.push({ path: filePath, mtimeMs: stats.mtimeMs })
      }
      return result
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(
          { error: (error as Error).message },
          'Failed to read log archive directory'
        )
      }
      return []
    }
  }

  /** False when it should be tried again */
  private async shipArchive(filePath: string): Promise<boolean> {
    const { endpoint, apiKey } = this.loggingConfig.shipper
    if (!endpoint) {
      this.logger.warn('Log shipper is enabled but no endpoint is configured')
      return true
    }

    try {
      const response = await postFile(endpoint, filePath, {
        'X-Log-Filename': path.basename(filePath),
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
      })

      if (!response.ok) {
        const text = await response.text()
        throw new Error(`Remote log shipper responded with ${response.status}: ${text}`)
      }

      this.logger.info({ filePath, endpoint }, 'Shipped log archive to remote sink')
      return true
    } catch (error) {
      this.logger.error({ filePath, error: errorMessage(error) }, 'Failed to ship log archive')
      return false
    }
  }

  private async safeStat(filePath: string) {
    try {
      return await fsPromises.stat(filePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(
          { filePath, error: (error as Error).message },
          'Failed to read log file stats'
        )
      }
      return null
    }
  }
}
