import { expect, it } from 'vitest'
import { z } from 'zod'
import { importedPocokan, pocokanFields, pocokanFilter, resolvePocokan } from './employee-pocokan.js'

it('defaults old create/import payloads to non-Pocokan and removes orphan factory', () => {
  expect(resolvePocokan({})).toEqual({ isPocokan: false, originFactory: null })
  expect(resolvePocokan({ originFactory: 'Synthetic factory' })).toEqual({ isPocokan: false, originFactory: null })
})

it('preserves metadata when legacy clients omit fields, and clears factory on explicit false', () => {
  const current = { isPocokan: 1, originFactory: 'Synthetic factory' }
  expect(resolvePocokan({}, current)).toEqual({ isPocokan: true, originFactory: 'Synthetic factory' })
  expect(resolvePocokan({ isPocokan: false }, current)).toEqual({ isPocokan: false, originFactory: null })
  expect(resolvePocokan({ originFactory: '' }, current)).toEqual({ isPocokan: true, originFactory: null })
  expect(resolvePocokan({ originFactory: null }, current)).toEqual({ isPocokan: true, originFactory: null })
})

it('validates strict API booleans and optional factory length', () => {
  const input = z.object(pocokanFields)
  expect(input.parse({ isPocokan: true, originFactory: '  Synthetic  ' }).originFactory).toBe('Synthetic')
  expect(input.safeParse({ isPocokan: 'false' }).success).toBe(false)
  expect(input.safeParse({ originFactory: 'a'.repeat(151) }).success).toBe(false)
})

it('accepts spreadsheet true/false, ya/tidak, 1/0 without truthiness coercion', () => {
  for (const value of ['TRUE', ' Ya ', '1', true]) expect(importedPocokan.parse(value)).toBe(true)
  for (const value of ['false', ' TIDAK ', '0', false]) expect(importedPocokan.parse(value)).toBe(false)
  expect(importedPocokan.parse('')).toBeUndefined()
  expect(importedPocokan.parse(undefined)).toBeUndefined()
  expect(importedPocokan.safeParse('maybe').success).toBe(false)
})

it('validates and deduplicates faceted filters', () => {
  expect(pocokanFilter.parse(undefined)).toEqual([])
  expect(pocokanFilter.parse('true')).toEqual(['true'])
  expect(pocokanFilter.parse('true,false,true')).toEqual(['true', 'false'])
  expect(pocokanFilter.safeParse('true,anything').success).toBe(false)
})
