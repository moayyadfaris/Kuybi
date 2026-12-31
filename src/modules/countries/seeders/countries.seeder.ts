import { Injectable, Logger } from '@nestjs/common'

import { enhancedCountries } from '../data/enhanced-countries'
import { CountryRepository } from '../repositories/country.repository'

@Injectable()
export class CountriesSeeder {
  private readonly logger = new Logger(CountriesSeeder.name)

  constructor(private readonly countryRepository: CountryRepository) {}

  /** @param keepExisting adds missing countries only, so that edited ones stay as they are */
  async seed({ keepExisting = false } = {}) {
    try {
      this.logger.log('Starting countries seeder...')
      for (const countryData of enhancedCountries) {
        const existing = await this.countryRepository.findOne({ iso: countryData.iso })

        if (existing && keepExisting) continue
        if (existing) {
          await this.countryRepository.update(existing.id, countryData)
          this.logger.debug(`Updated country ${countryData.iso}`)
        } else {
          await this.countryRepository.create(countryData)
          this.logger.debug(`Inserted country ${countryData.iso}`)
        }
      }

      this.logger.log('Country seed completed successfully')
    } catch (error) {
      this.logger.error('Failed to seed countries', error)
      throw error
    }
  }
}
