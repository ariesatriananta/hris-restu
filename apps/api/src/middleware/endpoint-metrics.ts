import type { RequestHandler } from 'express'

// Fixed labels only: never retain URLs, query strings, identities or payloads.
const endpoints = new Map([
  ['/employees', 'employees.list'],
  ['/employees/summary', 'employees.summary'],
  ['/employees/onboarding-readiness', 'employees.onboarding-readiness'],
])
type Bucket = {
  startedAt: number
  requests: number
  errors4xx: number
  errors5xx: number
  aborted: number
  slow: number
  totalMs: number
  maxMs: number
}

export function createEndpointMetrics({
  // Intentional structured production diagnostics; no request data is logged.
  // eslint-disable-next-line no-console
  log = (message: string) => console.info(message),
  now = () => performance.now(),
  windowMs = 60_000,
}: {
  log?: (message: string) => void
  now?: () => number
  windowMs?: number
} = {}): RequestHandler {
  const buckets = new Map<string, Bucket>()
  return (req, res, next) => {
    const endpoint = req.method === 'GET' ? endpoints.get(req.path) : undefined
    if (!endpoint) return next()
    const startedAt = now()
    let recorded = false
    const record = (aborted: boolean) => {
      if (recorded) return
      recorded = true
      res.off('finish', finished)
      res.off('close', closed)
      const endedAt = now()
      let bucket = buckets.get(endpoint)
      if (bucket && endedAt - bucket.startedAt >= windowMs) {
        try {
          log(JSON.stringify({
            event: 'api.endpoint_metrics', endpoint,
            windowMs: Math.round(endedAt - bucket.startedAt),
            requests: bucket.requests, errors4xx: bucket.errors4xx,
            errors5xx: bucket.errors5xx, aborted: bucket.aborted,
            slow: bucket.slow,
            avgMs: Math.round(bucket.totalMs / bucket.requests),
            maxMs: Math.round(bucket.maxMs),
          }))
        } catch { /* Metrics must not interrupt operational requests. */ }
        bucket = undefined
      }
      bucket ??= { startedAt: endedAt, requests: 0, errors4xx: 0, errors5xx: 0,
        aborted: 0, slow: 0, totalMs: 0, maxMs: 0 }
      const duration = Math.max(0, endedAt - startedAt)
      bucket.requests++
      bucket.aborted += Number(aborted)
      bucket.errors4xx += Number(!aborted && res.statusCode >= 400 && res.statusCode < 500)
      bucket.errors5xx += Number(!aborted && res.statusCode >= 500)
      bucket.slow += Number(duration >= 1_000)
      bucket.totalMs += duration
      bucket.maxMs = Math.max(bucket.maxMs, duration)
      buckets.set(endpoint, bucket)
    }
    const finished = () => record(false)
    const closed = () => record(!res.writableFinished)
    res.once('finish', finished)
    res.once('close', closed)
    next()
  }
}
