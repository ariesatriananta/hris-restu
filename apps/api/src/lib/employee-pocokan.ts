import { z } from 'zod'

// Metadata only: never used to change employment, attendance or wage eligibility.
export const pocokanFields = {
  isPocokan: z.boolean().optional(),
  originFactory: z.string().trim().max(150, 'Asal pabrik maksimal 150 karakter.').nullable().optional(),
}
export const importedPocokan = z.preprocess((value) => {
  if (typeof value !== 'string') return value
  const flag = value.trim().toLowerCase()
  if (!flag) return undefined
  if (['true', 'ya', '1'].includes(flag)) return true
  if (['false', 'tidak', '0'].includes(flag)) return false
  return value
}, z.boolean().optional())

export const pocokanFilter = z.string().optional().transform(value => [...new Set(value?.split(',').filter(Boolean) ?? [])])
  .pipe(z.array(z.enum(['true', 'false'])))

export function resolvePocokan(
  input: { isPocokan?: boolean; originFactory?: string | null },
  current: Record<string, unknown> = {},
) {
  const isPocokan = input.isPocokan ?? (current.isPocokan === true || current.isPocokan === 1)
  const origin = input.originFactory === undefined ? current.originFactory : input.originFactory
  return { isPocokan, originFactory: isPocokan && typeof origin === 'string' ? origin.trim() || null : null }
}
