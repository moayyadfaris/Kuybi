/**
 * Starts OpenTelemetry for the queue worker; worker.ts imports this first, for the same
 * reason as tracing.ts. The worker reports as its own service (OTEL_WORKER_SERVICE_NAME,
 * default kuybi-worker), not under the API's OTEL_SERVICE_NAME.
 */
import { initTracing } from '@core/observability/otel-sdk'

initTracing(process.env.OTEL_WORKER_SERVICE_NAME || 'kuybi-worker')
