import { NestFactory } from '@nestjs/core'
import { AppModule } from '@app/app.module'

import { CountriesSeeder } from './countries.seeder'

/** `npm run db:seed:countries` resets edited countries; with `-- --keep` they stay */
async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule)

  const seeder = app.get(CountriesSeeder)

  try {
    await seeder.seed({ keepExisting: process.argv.includes('--keep') })
    console.log('✅ Countries seeding completed successfully')
  } catch (error) {
    console.error('❌ Countries seeding failed:', error)
    process.exit(1)
  } finally {
    await app.close()
  }
}

bootstrap()
