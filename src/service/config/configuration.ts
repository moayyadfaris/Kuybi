import { baseConfiguration } from '@core/config/configuration'
import { signInSettings } from '@core/service-auth'

/** The service's settings: add the ones of your features here */
export default () => ({
  ...baseConfiguration({
    name: 'kuybi-service',
    database: 'kuybi_service',
    port: 4060,
    logDir: './logs/kuybi-service',
    namespace: 'kuybi-service'
  }),
  signIn: signInSettings()
})
