import { useState } from 'react'
import type { OnChangeFn, RowSelectionState } from '@tanstack/react-table'

// Keep selected records when server-side filters/pagination replace the current page.
// Nothing is persisted outside the mounted table or written to browser storage.
export function usePersistentRowSelection<T>(
  rows: T[],
  getUid: (row: T) => string,
  options: {
    scopeKey?: string
    maxSelected?: number
    isSelectable?: (row: T) => boolean
  } = {}
) {
  const { scopeKey, maxSelected = Infinity, isSelectable } = options
  const [state, setState] = useState(() => ({
    scopeKey,
    selected: new Map<string, T>(),
  }))
  if (state.scopeKey !== scopeKey) {
    setState({ scopeKey, selected: new Map() })
  }
  const current = new Map(rows.map((row) => [getUid(row), row]))
  const eligible = (selected: Map<string, T>) =>
    new Map(
      [...selected]
        .map(([uid, cached]): [string, T] => [uid, current.get(uid) ?? cached])
        .filter(([, row]) => (isSelectable ? isSelectable(row) : true))
    )
  // A new business context must never expose or submit the old selection,
  // including the render before an effect would have cleared it.
  const selected = eligible(
    state.scopeKey === scopeKey ? state.selected : new Map()
  )
  // Keep refreshed records (and remove newly ineligible ones) even after they
  // disappear from the next page. A stale cached status must not return later.
  if (
    state.scopeKey === scopeKey &&
    (selected.size !== state.selected.size ||
      [...selected].some(([uid, row]) => row !== state.selected.get(uid)))
  ) {
    setState({ scopeKey, selected })
  }
  const rowSelection: RowSelectionState = Object.fromEntries(
    [...selected.keys()].map((uid) => [uid, true])
  )
  const onRowSelectionChange: OnChangeFn<RowSelectionState> = (updater) => {
    setState((previousState) => {
      const previous = eligible(
        previousState.scopeKey === scopeKey ? previousState.selected : new Map()
      )
      const before = Object.fromEntries(
        [...previous.keys()].map((uid) => [uid, true])
      )
      const next = typeof updater === 'function' ? updater(before) : updater
      const result = new Map<string, T>()
      for (const [uid, checked] of Object.entries(next)) {
        const row = current.get(uid) ?? previous.get(uid)
        if (
          checked &&
          row &&
          result.size < maxSelected &&
          (!isSelectable || isSelectable(row))
        )
          result.set(uid, row)
      }
      return { scopeKey, selected: result }
    })
  }
  return {
    rowSelection,
    onRowSelectionChange,
    selectedItems: [...selected].map(
      ([uid, cached]) => current.get(uid) ?? cached
    ),
  }
}
