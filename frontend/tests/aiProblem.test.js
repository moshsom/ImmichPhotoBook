import test from 'node:test'
import assert from 'node:assert/strict'
import en from '../src/locales/en.js'
import { aiProblem, aiReason } from '../src/utils/aiProblem.js'

const failed = detail => ({ response: { data: { detail } } })

test('a failed AI request explains itself, and an unknown reason falls back', () => {
  assert.equal(aiProblem(failed({ reason: 'key' }), en.aiReasons, 'x'), en.aiReasons.key)
  assert.equal(aiProblem(failed('Try another prompt.'), en.aiReasons, 'x'), 'Try another prompt.')
  assert.equal(aiProblem(failed({ reason: 'constructor' }), en.aiReasons, 'x'), 'x')
  assert.equal(aiProblem(new Error('offline'), en.aiReasons, 'x'), 'x')
  assert.equal(aiReason(undefined, en.aiReasons), '')
})
