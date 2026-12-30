import configuration from '@app/config/configuration'
import { parse } from 'dotenv'
import { readFileSync } from 'fs'
import { join } from 'path'

/** s3.configured: whether somebody set up file storage, so whether /health checks it */
describe('s3.configured', () => {
  const env = process.env
  const configured = (settings: Record<string, string>) => {
    process.env = { NODE_ENV: 'test', ...settings }
    return configuration().s3.configured
  }

  afterEach(() => {
    process.env = env
  })

  it('is false for an unchanged copy of .env.example', () => {
    const example = parse(readFileSync(join(__dirname, '../../../.env.example')))
    expect(example.S3_BUCKET).toBeDefined()

    expect(configured(example)).toBe(false)
  })

  it('is false without S3_BUCKET', () => {
    expect(configured({ S3_ACCESS: 'AKIA-TEST', S3_SECRET: 'secret' })).toBe(false)
  })

  it('is false while one of the two example keys is left', () => {
    const settings = { S3_BUCKET: 'assets', S3_ACCESS_KEY_ID: 'AKIA-TEST' }
    expect(configured({ ...settings, S3_SECRET_ACCESS_KEY: 'your-secret-access-key' })).toBe(false)
  })

  it('is true with a bucket and real keys', () => {
    expect(
      configured({ S3_BUCKET: 'assets', S3_ACCESS_KEY_ID: 'AKIA-TEST', S3_SECRET_ACCESS_KEY: 's' })
    ).toBe(true)
  })

  it('is true with a bucket and no keys: the AWS credential chain (IAM role) provides them', () => {
    expect(configured({ S3_BUCKET: 'assets' })).toBe(true)
  })
})
