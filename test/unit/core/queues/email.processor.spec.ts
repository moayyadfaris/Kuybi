import { EmailJobHandlers } from '@infrastructure/email'
import { PinoLogger } from 'nestjs-pino'

import { DEFAULT_EMAIL_JOB_OPTIONS, SEND_CUSTOM_EMAIL } from '@core/queues/jobs/email-jobs'
import { EmailProcessor } from '@core/queues/processors/email.processor'

describe('EmailProcessor', () => {
  const emailService = { sendMail: jest.fn() }
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
  const handlers = new EmailJobHandlers()
  const processor = new EmailProcessor(
    emailService as never,
    handlers,
    logger as unknown as PinoLogger,
    { add: jest.fn() } as never
  )
  const job = (name: string, data: object) =>
    ({ id: '1', name, data, attemptsMade: 0, opts: {} }) as never

  it('sends a ready-made message', async () => {
    const message = { to: 'a@example.com', subject: 'Hi', text: 'Hello' }
    await processor.process(job(SEND_CUSTOM_EMAIL, message))
    expect(emailService.sendMail).toHaveBeenCalledWith({ ...message, html: undefined })
  })

  it("uses the feature's own handler, and fails a job nobody handles", async () => {
    const send = jest.fn().mockResolvedValue(undefined)
    handlers.add('send-greeting', send)
    await processor.process(job('send-greeting', { to: 'a@example.com' }))
    expect(send).toHaveBeenCalledWith({ to: 'a@example.com' })

    await expect(processor.process(job('send-other', { to: 'a@example.com' }))).rejects.toThrow(
      'Unknown email job type: send-other'
    )
  })

  describe('secrets', () => {
    const deadLetter = { add: jest.fn() }
    const withDeadLetter = new EmailProcessor(
      emailService as never,
      handlers,
      logger as unknown as PinoLogger,
      deadLetter as never
    )

    it('keeps no live link in the dead-letter copy of a failed email', async () => {
      const failed = {
        id: '7',
        name: 'send-password-reset',
        queueName: 'email',
        attemptsMade: 5,
        opts: { attempts: 5 },
        data: {
          to: 'a@example.com',
          userName: 'Ann',
          resetLink: 'https://kuybi.test/reset?token=secret-token',
          expiresIn: '60 minutes'
        }
      }

      await withDeadLetter.onFailed(failed as never, new Error('smtp down'))

      const [, entry] = deadLetter.add.mock.calls[0]
      expect(JSON.stringify(entry)).not.toContain('secret-token')
      expect(entry.data).toMatchObject({ to: 'a@example.com', resetLink: '[REDACTED]' })
    })

    it('does not keep sent or failed emails (and their links) in Redis for long', () => {
      const ageOf = (option: unknown) => (option as { age?: number } | undefined)?.age
      expect(ageOf(DEFAULT_EMAIL_JOB_OPTIONS.removeOnComplete)).toBeLessThanOrEqual(3600)
      expect(ageOf(DEFAULT_EMAIL_JOB_OPTIONS.removeOnFail)).toBeLessThanOrEqual(24 * 3600)
    })
  })
})
