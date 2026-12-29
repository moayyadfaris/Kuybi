import { Body, Controller, Post, UseGuards } from '@nestjs/common'
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger'
import { DevelopmentOnlyGuard } from '@shared/guards/development-only.guard'

import { AccountEmailSender } from './account-email-sender'
import { AccountEmails } from './account-emails.service'

@ApiTags('Email (Test)')
@Controller('v1/email-test')
// Unauthenticated: sends mail to any address. Never expose.
@UseGuards(DevelopmentOnlyGuard)
export class AccountEmailTestController {
  constructor(private readonly sender: AccountEmailSender) {}

  @Post('send-welcome')
  @ApiOperation({ summary: 'Send welcome email (test)' })
  @ApiResponse({ status: 200, description: 'Welcome email sent' })
  async sendWelcomeTest(
    @Body() data: { email: string; userName: string; verificationLink: string }
  ) {
    await this.sender.sendWelcomeEmail(data.email, data.userName, data.verificationLink)
    return {
      message: 'Welcome email sent successfully',
      to: data.email
    }
  }

  @Post('send-verification')
  @ApiOperation({ summary: 'Send verification email (test)' })
  @ApiResponse({ status: 200, description: 'Verification email sent' })
  async sendVerificationTest(
    @Body()
    data: {
      email: string
      userName: string
      verificationLink: string
      expiresIn?: string
    }
  ) {
    await this.sender.sendVerificationEmail(
      data.email,
      data.userName,
      data.verificationLink,
      data.expiresIn
    )
    return {
      message: 'Verification email sent successfully',
      to: data.email
    }
  }

  @Post('send-verified-success')
  @ApiOperation({ summary: 'Send email verified success notification (test)' })
  @ApiResponse({ status: 200, description: 'Success email sent' })
  async sendVerifiedSuccessTest(
    @Body() data: { email: string; userName: string; loginUrl: string }
  ) {
    await this.sender.sendEmailVerifiedSuccess(data.email, data.userName, data.loginUrl)
    return {
      message: 'Email verified success notification sent',
      to: data.email
    }
  }
}

@ApiTags('Email Queue Testing')
@Controller('v1/email-queue-test')
// Unauthenticated: sends mail to any address. Never expose.
@UseGuards(DevelopmentOnlyGuard)
export class AccountEmailQueueTestController {
  constructor(private readonly accountEmails: AccountEmails) {}

  /**
   * Queue a welcome email
   */
  @Post('queue-welcome')
  @ApiOperation({ summary: 'Queue a welcome email for background processing' })
  async queueWelcomeEmail(
    @Body()
    body: {
      email: string
      userName: string
      verificationLink: string
      priority?: number
      delay?: number
    }
  ) {
    const jobId = await this.accountEmails.queueWelcomeEmail(
      body.email,
      body.userName,
      body.verificationLink,
      {
        priority: body.priority,
        delay: body.delay
      }
    )

    return {
      success: true,
      data: {
        message: 'Welcome email queued successfully',
        jobId,
        to: body.email
      }
    }
  }

  /**
   * Queue a verification email
   */
  @Post('queue-verification')
  @ApiOperation({ summary: 'Queue a verification email for background processing' })
  async queueVerificationEmail(
    @Body()
    body: {
      email: string
      userName: string
      verificationLink: string
      expiresIn?: string
      priority?: number
      delay?: number
    }
  ) {
    const jobId = await this.accountEmails.queueVerificationEmail(
      body.email,
      body.userName,
      body.verificationLink,
      body.expiresIn,
      {
        priority: body.priority,
        delay: body.delay
      }
    )

    return {
      success: true,
      data: {
        message: 'Verification email queued successfully',
        jobId,
        to: body.email
      }
    }
  }

  /**
   * Queue a verified success email
   */
  @Post('queue-verified-success')
  @ApiOperation({ summary: 'Queue a verified success email for background processing' })
  async queueVerifiedSuccessEmail(
    @Body()
    body: {
      email: string
      userName: string
      loginUrl: string
      priority?: number
      delay?: number
    }
  ) {
    const jobId = await this.accountEmails.queueVerifiedSuccessEmail(
      body.email,
      body.userName,
      body.loginUrl,
      {
        priority: body.priority,
        delay: body.delay
      }
    )

    return {
      success: true,
      data: {
        message: 'Verified success email queued successfully',
        jobId,
        to: body.email
      }
    }
  }
}
