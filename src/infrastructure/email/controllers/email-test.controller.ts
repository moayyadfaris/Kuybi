import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common'
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger'
import { DevelopmentOnlyGuard } from '@shared/guards/development-only.guard'

import { SendEmailDto } from '../dto/send-email.dto'
import { EmailService } from '../services/email.service'

@ApiTags('Email (Test)')
@Controller('v1/email-test')
// Unauthenticated: sends mail to any address / manages the email queue. Never expose.
@UseGuards(DevelopmentOnlyGuard)
export class EmailTestController {
  constructor(private readonly emailService: EmailService) {}

  @Get('health')
  @ApiOperation({ summary: 'Check SMTP connection' })
  @ApiResponse({ status: 200, description: 'Connection status' })
  async checkConnection() {
    const isConnected = await this.emailService.testConnection()
    return {
      status: isConnected ? 'connected' : 'disconnected',
      message: isConnected ? 'SMTP connection successful' : 'SMTP connection failed'
    }
  }

  @Post('send')
  @ApiOperation({ summary: 'Send test email' })
  @ApiResponse({ status: 200, description: 'Email sent successfully' })
  async sendTestEmail(@Body() dto: SendEmailDto) {
    await this.emailService.sendMail(dto)
    return {
      message: 'Email sent successfully',
      to: dto.to,
      subject: dto.subject
    }
  }
}
