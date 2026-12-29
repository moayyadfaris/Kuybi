export interface EmailTemplateContext {
  // Common fields
  appName?: string
  appUrl?: string
  supportEmail?: string
  securityEmail?: string
  year?: number

  // User-specific
  userName?: string
  userEmail?: string

  // Action-specific
  verificationLink?: string
  verificationCode?: string
  expiresIn?: string
  resetLink?: string
  loginUrl?: string
  changeTime?: string
  ipAddress?: string

  // Additional context
  [key: string]: unknown
}

export interface EmailOptions {
  to: string
  subject: string
  /** A name given to EmailTemplateService.addTemplates */
  template: string
  context: EmailTemplateContext
  from?: string
}
