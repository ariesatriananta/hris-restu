import { useState } from 'react'
import { expect, it } from 'vitest'
import { render } from 'vitest-browser-react'
import { usePersistentRowSelection } from './use-persistent-row-selection'

it('caps all pages at 50, removes refreshed ineligible rows, and clears the entire selection', async () => {
  const first = Array.from({ length: 49 }, (_, index) => ({
    uid: `old-${index}`,
    pending: true,
  }))
  const second = [
    { uid: 'new-A', pending: true },
    { uid: 'new-B', pending: true },
  ]
  function Harness() {
    const [rows, setRows] = useState(first)
    const selection = usePersistentRowSelection(rows, (row) => row.uid, {
      maxSelected: 50,
      isSelectable: (row) => row.pending,
    })
    return (
      <>
        <output aria-label='count'>{selection.selectedItems.length}</output>
        <output aria-label='uids'>
          {selection.selectedItems.map((row) => row.uid).join(',')}
        </output>
        <button
          onClick={() =>
            selection.onRowSelectionChange((current) => ({
              ...current,
              ...Object.fromEntries(rows.map((row) => [row.uid, true])),
            }))
          }
        >
          Select page
        </button>
        <button onClick={() => setRows(second)}>Next</button>
        <button onClick={() => setRows([{ uid: 'old-0', pending: false }])}>
          Approved elsewhere
        </button>
        <button onClick={() => setRows([])}>Hide refreshed</button>
        <button onClick={() => selection.onRowSelectionChange({})}>
          Clear all
        </button>
      </>
    )
  }
  const screen = await render(<Harness />)
  await screen.getByRole('button', { name: 'Select page' }).click()
  await screen.getByRole('button', { name: 'Next', exact: true }).click()
  await screen.getByRole('button', { name: 'Select page' }).click()
  await expect.element(screen.getByLabelText('count')).toHaveTextContent('50')
  await expect.element(screen.getByLabelText('uids')).toHaveTextContent('old-0')
  await expect.element(screen.getByLabelText('uids')).toHaveTextContent('new-A')
  await expect
    .element(screen.getByLabelText('uids'))
    .not.toHaveTextContent('new-B')
  await screen.getByRole('button', { name: 'Approved elsewhere' }).click()
  await expect.element(screen.getByLabelText('count')).toHaveTextContent('49')
  await screen.getByRole('button', { name: 'Hide refreshed' }).click()
  await expect
    .element(screen.getByLabelText('uids'))
    .not.toHaveTextContent('old-0')
  await screen.getByRole('button', { name: 'Clear all' }).click()
  await expect.element(screen.getByLabelText('count')).toHaveTextContent('0')
})
