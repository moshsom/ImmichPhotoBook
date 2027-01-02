import test from 'node:test'
import assert from 'node:assert/strict'
import { swipeDirection } from '../src/utils/gestures.js'

test('a clear sideways swipe turns the page', () => {
  assert.equal(swipeDirection(-90, 12), 1)
  assert.equal(swipeDirection(90, -12), -1)
})
test('taps, scrolling and slanted movements do not turn the page', () => {
  for (const [dx, dy] of [[0, 0], [-20, 0], [10, 160], [-60, 55], [60, -58]]) assert.equal(swipeDirection(dx, dy), 0)
})
