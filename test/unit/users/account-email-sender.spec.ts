import { ConfigService } from '@nestjs/config'
import { EmailJobHandlers, EmailTemplateService } from '@infrastructure/email'
import { PinoLogger } from 'nestjs-pino'

import { AccountEmailJob } from '@modules/users/emails/account-email-jobs'
import { AccountEmailSender } from '@modules/users/emails/account-email-sender'

describe('AccountEmailSender', () => {
  const emailService = { sendTemplatedEmail: jest.fn().mockResolvedValue(undefined) }
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
  const config = {
    get: (key: string, fallback?: unknown) =>
      key === 'app.publicUrl' ? 'https://www.kuybi.test' : fallback
  } as unknown as ConfigService
  const templates = new EmailTemplateService(config, logger as unknown as PinoLogger)
  const handlers = new EmailJobHandlers()
  new AccountEmailSender(emailService as never, config, templates, handlers)

  // Job data as the worker gets it: it has been through JSON, so dates are strings
  const to = { to: 'ann@example.com', userName: 'Ann' }
  const jobs: Record<AccountEmailJob, object> = {
    [AccountEmailJob.SEND_WELCOME]: { ...to, verificationLink: 'https://k.test/v' },
    [AccountEmailJob.SEND_VERIFICATION]: { ...to, verificationLink: 'https://k.test/v' },
    [AccountEmailJob.SEND_VERIFIED_SUCCESS]: { ...to, loginUrl: 'https://k.test/login' },
    [AccountEmailJob.SEND_PASSWORD_RESET]: { ...to, resetLink: 'https://k.test/r' },
    [AccountEmailJob.SEND_PASSWORD_CHANGED]: { ...to, changeTime: '2026-10-21T14:03:00.000Z' },
    [AccountEmailJob.SEND_ACCOUNT_LOCKED]: {
      ...to,
      lockedAt: '2026-10-18T10:00:00.000Z',
      lockedUntil: '2026-10-18T10:30:00.000Z',
      failedAttempts: 5
    },
    [AccountEmailJob.SEND_ACCOUNT_UNLOCKED]: {
      ...to,
      unlockedAt: '2026-10-18T10:30:00.000Z',
      unlockType: 'automatic',
      previousAttempts: 5
    }
  }

  const send = async (job: AccountEmailJob) => {
    emailService.sendTemplatedEmail.mockClear()
    await handlers.get(job)({ ...jobs[job] } as never)
    return emailService.sendTemplatedEmail.mock.calls[0][0]
  }

  it('keeps the names of jobs that may already be queued', () => {
    expect(Object.values(AccountEmailJob)).toEqual([
      'send-welcome',
      'send-verification',
      'send-verified-success',
      'send-password-reset',
      'send-password-changed',
      'send-account-locked',
      'send-account-unlocked'
    ])
  })

  it.each(Object.values(AccountEmailJob))('renders %s from its template file', async job => {
    const email = await send(job)
    expect(email.to).toBe('ann@example.com')
    const html = await templates.render(email.template, email.context)
    expect(html).toContain('Ann')
  })

  // The joining word ("at" or ",") depends on the ICU version
  it('states times in UTC, not in the server time zone', async () => {
    const changed = await send(AccountEmailJob.SEND_PASSWORD_CHANGED)
    expect(changed.context.changeTime).toMatch(/^21 October 2026\W+(at\W+)?14:03 UTC$/)

    const locked = await send(AccountEmailJob.SEND_ACCOUNT_LOCKED)
    expect(locked.context.lockedUntil).toMatch(/^18 October 2026\W+(at\W+)?10:30 UTC$/)
    expect(locked.context.failedAttempts).toBe('5')
  })

  it('says how an account was unlocked', async () => {
    const { context } = await send(AccountEmailJob.SEND_ACCOUNT_UNLOCKED)
    expect(context).toMatchObject({ wasAutomatic: true, previousAttempts: '5' })
  })
})
