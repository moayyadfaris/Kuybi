import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { EmailJobHandlers, EmailService, EmailTemplateService } from '@infrastructure/email'
import * as path from 'path'

import {
  AccountEmailJob,
  AccountLockedEmailJobData,
  AccountUnlockedEmailJobData,
  PasswordChangedEmailJobData,
  PasswordResetEmailJobData,
  VerificationEmailJobData,
  VerifiedSuccessEmailJobData,
  WelcomeEmailJobData
} from './account-email-jobs'

export enum AccountEmailTemplate {
  WELCOME = 'welcome',
  EMAIL_VERIFICATION = 'verification',
  EMAIL_VERIFIED_SUCCESS = 'verified-success',
  PASSWORD_RESET = 'password-reset',
  PASSWORD_CHANGED = 'password-changed',
  ACCOUNT_LOCKED = 'account-locked',
  ACCOUNT_UNLOCKED = 'account-unlocked'
}

/**
 * A time for an email: the recipient's time zone is unknown and the server's is
 * arbitrary, so state it in UTC ("21 October 2026 at 14:03 UTC")
 */
const EMAIL_TIME = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'UTC'
})
const formatEmailTime = (date: Date) => `${EMAIL_TIME.format(date)} UTC`

/** Renders and sends account emails; the worker's email processor calls it for their jobs */
@Injectable()
export class AccountEmailSender {
  constructor(
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
    templates: EmailTemplateService,
    handlers: EmailJobHandlers
  ) {
    templates.addTemplates(path.join(__dirname, 'templates'), Object.values(AccountEmailTemplate))

    // Registered here, not in onModuleInit: the worker may take its first job by then
    handlers.add(AccountEmailJob.SEND_WELCOME, (data: WelcomeEmailJobData) =>
      this.sendWelcomeEmail(data.to, data.userName || 'User', data.verificationLink)
    )
    handlers.add(AccountEmailJob.SEND_VERIFICATION, (data: VerificationEmailJobData) =>
      this.sendVerificationEmail(
        data.to,
        data.userName || 'User',
        data.verificationLink,
        data.expiresIn
      )
    )
    handlers.add(AccountEmailJob.SEND_VERIFIED_SUCCESS, (data: VerifiedSuccessEmailJobData) =>
      this.sendEmailVerifiedSuccess(data.to, data.userName || 'User', data.loginUrl)
    )
    handlers.add(AccountEmailJob.SEND_PASSWORD_RESET, (data: PasswordResetEmailJobData) =>
      this.sendPasswordResetEmail(data.to, data.userName || 'User', data.resetLink, data.expiresIn)
    )
    // Dates are strings once the job data has been through JSON
    handlers.add(AccountEmailJob.SEND_PASSWORD_CHANGED, (data: PasswordChangedEmailJobData) =>
      this.sendPasswordChangedEmail(
        data.to,
        data.userName || 'User',
        new Date(data.changeTime),
        data.ipAddress
      )
    )
    handlers.add(AccountEmailJob.SEND_ACCOUNT_LOCKED, (data: AccountLockedEmailJobData) =>
      this.sendAccountLockedEmail(
        data.to,
        data.userName || 'User',
        new Date(data.lockedAt),
        new Date(data.lockedUntil),
        data.failedAttempts
      )
    )
    handlers.add(AccountEmailJob.SEND_ACCOUNT_UNLOCKED, (data: AccountUnlockedEmailJobData) =>
      this.sendAccountUnlockedEmail(
        data.to,
        data.userName || 'User',
        new Date(data.unlockedAt),
        data.unlockType,
        data.previousAttempts
      )
    )
  }

  /**
   * Send welcome email
   */
  async sendWelcomeEmail(email: string, userName: string, verificationLink: string): Promise<void> {
    return this.emailService.sendTemplatedEmail({
      to: email,
      subject: 'Welcome to Kuybi! Verify Your Email',
      template: AccountEmailTemplate.WELCOME,
      context: {
        userName,
        verificationLink,
        userEmail: email
      }
    })
  }

  /**
   * Send email verification
   */
  async sendVerificationEmail(
    email: string,
    userName: string,
    verificationLink: string,
    expiresIn: string = '24 hours'
  ): Promise<void> {
    return this.emailService.sendTemplatedEmail({
      to: email,
      subject: 'Verify Your Email Address',
      template: AccountEmailTemplate.EMAIL_VERIFICATION,
      context: {
        userName,
        verificationLink,
        userEmail: email,
        expiresIn
      }
    })
  }

  /**
   * Send email verified success notification
   */
  async sendEmailVerifiedSuccess(email: string, userName: string, loginUrl: string): Promise<void> {
    return this.emailService.sendTemplatedEmail({
      to: email,
      subject: 'Email Verified Successfully',
      template: AccountEmailTemplate.EMAIL_VERIFIED_SUCCESS,
      context: {
        userName,
        userEmail: email,
        loginUrl
      }
    })
  }

  /**
   * Send password reset email
   */
  async sendPasswordResetEmail(
    email: string,
    userName: string,
    resetLink: string,
    expiresIn: string = '1 hour'
  ): Promise<void> {
    return this.emailService.sendTemplatedEmail({
      to: email,
      subject: 'Reset Your Password - Kuybi',
      template: AccountEmailTemplate.PASSWORD_RESET,
      context: {
        userName,
        userEmail: email,
        resetLink,
        expiresIn
      }
    })
  }

  /**
   * Send password changed confirmation email
   */
  async sendPasswordChangedEmail(
    email: string,
    userName: string,
    changeTime: Date,
    ipAddress?: string
  ): Promise<void> {
    return this.emailService.sendTemplatedEmail({
      to: email,
      subject: 'Your Password Was Changed - Kuybi',
      template: AccountEmailTemplate.PASSWORD_CHANGED,
      context: {
        userName,
        userEmail: email,
        changeTime: formatEmailTime(changeTime),
        ipAddress: ipAddress || 'Unknown'
      }
    })
  }

  /**
   * Send account locked email
   */
  async sendAccountLockedEmail(
    email: string,
    userName: string,
    lockedAt: Date,
    lockedUntil: Date,
    failedAttempts: number,
    ipAddress?: string
  ): Promise<void> {
    const appName = 'Kuybi'
    const appUrl = this.configService.get<string>('app.publicUrl')
    const supportEmail = this.configService.get<string>('email.supportEmail', 'support@kuybi.dev')
    const securityEmail = this.configService.get<string>(
      'email.securityEmail',
      'security@kuybi.dev'
    )

    return this.emailService.sendTemplatedEmail({
      to: email,
      subject: `Account Locked - ${appName}`,
      template: AccountEmailTemplate.ACCOUNT_LOCKED,
      context: {
        userName,
        userEmail: email,
        appName,
        appUrl,
        supportEmail,
        securityEmail,
        lockedAt: formatEmailTime(lockedAt),
        lockedUntil: formatEmailTime(lockedUntil),
        failedAttempts: failedAttempts.toString(),
        ipAddress: ipAddress || 'Unknown',
        resetPasswordUrl: `${appUrl}/reset-password`,
        year: new Date().getFullYear()
      }
    })
  }

  /**
   * Send account unlocked email
   */
  async sendAccountUnlockedEmail(
    email: string,
    userName: string,
    unlockedAt: Date,
    unlockType: 'automatic' | 'manual',
    previousAttempts?: number
  ): Promise<void> {
    const appName = 'Kuybi'
    const appUrl = this.configService.get<string>('app.publicUrl')
    const supportEmail = this.configService.get<string>('email.supportEmail', 'support@kuybi.dev')
    const securityEmail = this.configService.get<string>(
      'email.securityEmail',
      'security@kuybi.dev'
    )

    return this.emailService.sendTemplatedEmail({
      to: email,
      subject: `Account Unlocked - ${appName}`,
      template: AccountEmailTemplate.ACCOUNT_UNLOCKED,
      context: {
        userName,
        userEmail: email,
        appName,
        appUrl,
        supportEmail,
        securityEmail,
        unlockedAt: formatEmailTime(unlockedAt),
        unlockType: unlockType === 'automatic' ? 'Automatic (Timer Expired)' : 'Manual (Admin)',
        wasAutomatic: unlockType === 'automatic',
        previousAttempts: previousAttempts?.toString() || undefined,
        loginUrl: `${appUrl}/login`,
        changePasswordUrl: `${appUrl}/change-password`,
        year: new Date().getFullYear()
      }
    })
  }
}
