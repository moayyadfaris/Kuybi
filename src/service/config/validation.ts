import { ServiceEnvironment, validateService } from '@core/service-auth'

/** The variables this service reads: add the ones of your features here */
class Environment extends ServiceEnvironment {}

export const validate = (config: Record<string, unknown>) => validateService(Environment, config)
