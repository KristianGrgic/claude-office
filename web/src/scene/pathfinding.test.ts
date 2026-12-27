import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DESKS, DOOR, REPORT_SPOT, crossesGlass, isBlocked, type Cell } from './layout.ts'
import { findPath } from './pathfinding.ts'

function assertWalkable(start: Cell, path: Cell[]) {
  let previous = start
  path.forEach((cell, index) => {
    assert.equal(Math.abs(cell.x - previous.x) + Math.abs(cell.z - previous.z), 1, 'one step at a time')
    assert.equal(crossesGlass(previous, cell), false, 'never through glass')
    if (index < path.length - 1) assert.equal(isBlocked(cell), false, 'never through furniture')
    previous = cell
  })
}

test('door to every seat', () => {
  for (const { seat } of DESKS) {
    const path = findPath(DOOR, seat)
    assert.deepEqual(path.at(-1), seat)
    assertWalkable(DOOR, path)
  }
})

test('seat to the boss goes through the doorway of the boss office', () => {
  const seat = DESKS[5].seat
  const path = findPath(seat, REPORT_SPOT)
  assert.deepEqual(path.at(-1), REPORT_SPOT)
  assertWalkable(seat, path)
  assert.ok(path.some((c) => c.x === 3 && c.z === 3), 'passes the doorway cell')
})

test('boss office back to the door', () => {
  const path = findPath(REPORT_SPOT, DOOR)
  assert.deepEqual(path.at(-1), DOOR)
  assertWalkable(REPORT_SPOT, path)
})
