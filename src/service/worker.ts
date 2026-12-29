// The import order matters here: tracing must start before the imports below load the
// libraries it instruments, so it is not sorted
/* eslint-disable simple-import-sort/imports */
import './tracing.worker'

import { runWorker } from '@core/app/run-worker'

import { WorkerModule } from './worker.module'

runWorker(WorkerModule)
