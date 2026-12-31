import { Injectable, OnModuleInit } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { errorMessage, errorProperty } from '@shared/utils/error.util'
import { maskEmail } from '@shared/utils/redact.util'
import { CircuitBreaker, withTimeout } from '@shared/utils/resilience'
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino'
import * as nodemailer from 'nodemailer'
import { Transporter } from 'nodemailer'
import SMTPTransport from 'nodemailer/lib/smtp-transport'

import { SendEmailDto } from '../dto/send-email.dto'
import { EmailOptions } from '../interfaces/email-template.interface'

import { EmailTemplateService } from './email-template.service'

@Injectable()
export class EmailService implements OnModuleInit {
  // Created in onModuleInit(); use the `mailer` getter, which fails clearly if it is missing
  private transporter?: Transporter<SMTPTransport.SentMessageInfo>

  private get mailer(): Transporter<SMTPTransport.SentMessageInfo> {
    if (!this.configured) {
      throw new Error('Email is not set up: set SMTP_HOST and its login')
    }
    if (!this.transporter) {
      throw new Error('Email transport is not initialized (EmailService.onModuleInit has not run)')
    }
    return this.transporter
  }
  private readonly configured: boolean
  private readonly defaultFrom: string
  private readonly timeoutMs: number
  private readonly breaker: CircuitBreaker

  constructor(
    private readonly configService: ConfigService,
    private readonly emailTemplateService: EmailTemplateService,
    @InjectPinoLogger(EmailService.name)
    private readonly logger: PinoLogger
  ) {
    this.configured = this.configService.get<boolean>('email.smtp.configured', true)
    this.defaultFrom = this.configService.get<string>('email.from', 'noreply@kuybi.dev')
    this.timeoutMs = this.configService.get<number>('resilience.smtp.timeoutMs', 15000)
    this.breaker = new CircuitBreaker({
      name: 'smtp',
      failureThreshold: this.configService.get<number>('resilience.smtp.failureThreshold', 5),
      resetTimeoutMs: this.configService.get<number>('resilience.smtp.resetTimeoutMs', 30000),
      halfOpenSuccesses: 2
    })
  }

  async onModuleInit() {
    await this.initializeTransporter()
  }

  /**
   * Initialize SMTP transporter
   */
  private async initializeTransporter(): Promise<void> {
    const host = this.configService.get<string>('email.smtp.host') ?? ''
    const port = this.configService.get<number>('email.smtp.port', 587)
    const secure = this.configService.get<boolean>('email.smtp.secure', false)
    const user = this.configService.get<string>('email.smtp.user')
    const pass = this.configService.get<string>('email.smtp.password')

    // Credentials and emailed links (reset, verification) travel over this connection:
    // a plain port must upgrade with STARTTLS (otherwise an attacker on the path can strip
    // the upgrade and read everything), and the server certificate is always verified.
    // Configuration refuses turning either off outside development/test.
    const requireTls = this.configService.get<boolean>('email.smtp.requireTls', true)
    const rejectUnauthorized = this.configService.get<boolean>(
      'email.smtp.tlsRejectUnauthorized',
      true
    )

    const smtpConfig: SMTPTransport.Options = {
      host,
      port,
      secure,
      requireTLS: !secure && requireTls,
      tls: { rejectUnauthorized },
      auth: {
        user,
        pass
      },
      // nodemailer chooses IPv4/IPv6 itself
      dnsTimeout: 30000,
      connectionTimeout: 30000,
      greetingTimeout: 30000,
      socketTimeout: 30000
    }

    this.logger.debug(
      { host, port, secure, requireTls, rejectUnauthorized },
      'Initializing SMTP transporter'
    )

    this.transporter = nodemailer.createTransport(smtpConfig)

    // Verify connection
    if (!this.configured) {
      this.logger.warn('Email is not set up: none will be sent. Set SMTP_HOST and its login')
    } else {
      await this.verifyAtStart(host, port)
    }

    // Preload templates in production
    if (this.configService.get<string>('NODE_ENV') === 'production') {
      await this.emailTemplateService.preloadTemplates()
    }
  }

  private async verifyAtStart(host: string, port: number): Promise<void> {
    try {
      await this.executeWithResilience('verify', () => this.mailer.verify())
      this.logger.info({ host, port }, 'SMTP connection verified successfully')
    } catch (error) {
      this.logger.error(
        {
          error: errorMessage(error),
          host,
          port,
          code: errorProperty<string>(error, 'code')
        },
        'Failed to verify SMTP connection - continuing anyway'
      )
      // Don't throw - allow app to start even if SMTP is misconfigured
    }
  }

  /**
   * Send email with raw content
   */
  async sendMail(dto: SendEmailDto): Promise<void> {
    try {
      const mailOptions = {
        from: dto.from || this.defaultFrom,
        to: dto.to,
        subject: dto.subject,
        text: dto.text,
        html: dto.html
      }

      // Outside the circuit breaker, which would hide why it fails when mail is not set up
      const mailer = this.mailer
      const result = await this.executeWithResilience('sendMail', () =>
        mailer.sendMail(mailOptions)
      )

      this.logger.info(
        {
          to: maskEmail(dto.to),
          subject: dto.subject,
          messageId: result.messageId
        },
        'Email sent successfully'
      )
    } catch (error) {
      this.logger.error(
        {
          to: maskEmail(dto.to),
          subject: dto.subject,
          error: errorMessage(error)
        },
        'Failed to send email'
      )
      throw error
    }
  }

  /**
   * Send email using template
   */
  async sendTemplatedEmail(options: EmailOptions): Promise<void> {
    try {
      // Render template
      const html = await this.emailTemplateService.render(options.template, options.context)

      // Send email
      await this.sendMail({
        to: options.to,
        subject: options.subject,
        html,
        from: options.from
      })

      this.logger.info(
        {
          to: maskEmail(options.to),
          template: options.template,
          subject: options.subject
        },
        'Templated email sent successfully'
      )
    } catch (error) {
      this.logger.error(
        {
          to: maskEmail(options.to),
          template: options.template,
          error: errorMessage(error)
        },
        'Failed to send templated email'
      )
      throw error
    }
  }

  /**
   * Test email configuration
   */
  async testConnection(): Promise<boolean> {
    try {
      await this.mailer.verify()
      return true
    } catch (error) {
      this.logger.error({ error: errorMessage(error) }, 'SMTP connection test failed')
      return false
    }
  }

  private async executeWithResilience<T>(
    operation: string,
    fn: (signal?: AbortSignal) => Promise<T>
  ): Promise<T> {
    return this.breaker.exec(() =>
      withTimeout(
        signal => fn(signal),
        this.timeoutMs,
        () =>
          this.logger.warn(
            { operation, timeoutMs: this.timeoutMs },
            `SMTP ${operation} timed out after ${this.timeoutMs}ms`
          )
      )
    )
  }
}
