import { context, propagation, ROOT_CONTEXT, trace } from '@opentelemetry/api'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import { W3CTraceContextPropagator } from '@opentelemetry/core'

import { currentTraceContext } from '@core/outbox/outbox.service'

describe('outbox trace context', () => {
  const traceId = '0af7651916cd43dd8448eb211c80319c'
  const spanId = 'b7ad6b7169203331'
  const parent = trace.setSpanContext(ROOT_CONTEXT, { traceId, spanId, traceFlags: 1 })

  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable())
    propagation.setGlobalPropagator(new W3CTraceContextPropagator())
  })

  afterAll(() => {
    context.disable()
    propagation.disable()
  })

  it('captures the active span as a W3C traceparent', () => {
    const captured = context.with(parent, () => currentTraceContext())
    expect(captured).toEqual({ traceparent: `00-${traceId}-${spanId}-01` })
  })

  it('is null outside a trace, so untraced jobs store nothing', () => {
    expect(currentTraceContext()).toBeNull()
  })

  it('round-trips: the relay restores the same trace for the job', () => {
    const captured = context.with(parent, () => currentTraceContext())!
    const restored = trace.getSpanContext(propagation.extract(ROOT_CONTEXT, captured))
    expect(restored).toMatchObject({ traceId, spanId, isRemote: true })
  })
})
