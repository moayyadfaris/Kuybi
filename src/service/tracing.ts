/** Starts OpenTelemetry; main.ts imports this before the libraries it instruments */
import { initTracing } from '@core/observability/otel-sdk'

initTracing(process.env.OTEL_SERVICE_NAME || 'kuybi-service')
