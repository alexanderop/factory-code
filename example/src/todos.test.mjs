import test from 'node:test'
import assert from 'node:assert/strict'
import { addTodo } from './todos.mjs'

test('adds a new todo', () => {
  const todo = { id: 1, title: 'Get milk' }
  assert.deepEqual(addTodo([], todo), [todo])
})

test('keeps distinct ids with the same title', () => {
  const list = [{ id: 1, title: 'Get milk' }]
  assert.equal(addTodo(list, { id: 2, title: 'Get milk' }).length, 2)
})
