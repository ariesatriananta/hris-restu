import { EventEmitter } from 'node:events'
import type { Request, Response } from 'express'
import { expect, it, vi } from 'vitest'
import { createEndpointMetrics } from './endpoint-metrics.js'

it('aggregates latency, errors and aborts once per window without sensitive request data', () => {
  let time = 0
  const log = vi.fn()
  const metrics = createEndpointMetrics({ log, now: () => time })
  const request = (status: number, duration: number, aborted = false) => {
    const res = Object.assign(new EventEmitter(), { statusCode: status, writableFinished: !aborted })
    const next = vi.fn()
    metrics({ method: 'GET', path: '/employees', originalUrl: '/employees?query=DO-NOT-LOG', body: { secret: 'DO-NOT-LOG' } } as Request, res as unknown as Response, next)
    expect(next).toHaveBeenCalledOnce()
    time += duration
    res.emit(aborted ? 'close' : 'finish')
    res.emit('close') // A normal response also closes; never count it twice.
  }
  request(200, 50)
  request(422, 1_200)
  request(500, 100)
  request(200, 50, true)
  expect(log).not.toHaveBeenCalled()
  time = 61_000
  request(200, 20)
  expect(log).toHaveBeenCalledOnce()
  expect(JSON.parse(log.mock.calls[0][0])).toEqual({
    event: 'api.endpoint_metrics', endpoint: 'employees.list', windowMs: 60_970,
    requests: 4, errors4xx: 1, errors5xx: 1, aborted: 1, slow: 1, avgMs: 350, maxMs: 1_200,
  })
  expect(log.mock.calls[0][0]).not.toContain('DO-NOT-LOG')
})

it('ignores non-allowlisted routes and mutations; logger failures never break requests', () => {
  let time = 0
  const log = vi.fn(() => { throw new Error('Logger unavailable') })
  const metrics = createEndpointMetrics({ log, now: () => time })
  for (const [method, path] of [['GET', '/employees/private-uid'], ['POST', '/employees'], ['GET', '/attendance/terminal']]) {
    const res = new EventEmitter()
    metrics({ method, path } as Request, res as Response, vi.fn())
    expect(res.listenerCount('finish')).toBe(0)
  }
  for (const offset of [0, 61_000]) {
    time = offset
    const res = Object.assign(new EventEmitter(), { statusCode: 200, writableFinished: true })
    metrics({ method: 'GET', path: '/employees/summary' } as Request, res as unknown as Response, vi.fn())
    expect(() => res.emit('finish')).not.toThrow()
  }
  expect(log).toHaveBeenCalledOnce()
})
