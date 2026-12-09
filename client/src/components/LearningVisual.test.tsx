// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { LearningVisual } from './LearningVisual'
afterEach(cleanup)
it('changes the object to oranges for both fractions and counted groups', () => {
  const { container, rerender } = render(
    <LearningVisual
      visual={{
        type: 'fraction',
        shape: 'orange',
        numerator: 1,
        denominator: 4,
      }}
    />,
  )
  expect(
    screen.getByRole('img', { name: '1 of 4 equal orange slices highlighted' }),
  ).toBeVisible()
  expect(container.querySelectorAll('[data-fruit-slice]')).toHaveLength(4)
  expect(container.querySelectorAll('[data-pizza-slice]')).toHaveLength(0)
  rerender(
    <LearningVisual
      visual={{ type: 'objects', assetId: 'orange', count: 6, highlighted: 2 }}
    />,
  )
  expect(
    screen.getByRole('img', { name: '6 orange objects, 2 highlighted' }),
  ).toBeVisible()
  expect(
    container.querySelectorAll('.learning-object-group > span'),
  ).toHaveLength(6)
  expect(container.querySelectorAll('.object-highlighted')).toHaveLength(2)
  rerender(
    <LearningVisual
      visual={{ type: 'objects', assetId: 'apple', count: 3, highlighted: 1 }}
    />,
  )
  expect(
    screen.getByRole('img', { name: '3 apple objects, 1 highlighted' }),
  ).toBeVisible()
})
it('shows equal pizza slices with toppings and highlights the requested fraction, including older pizza explanations', () => {
  const { container, rerender } = render(
    <LearningVisual
      visual={{
        type: 'fraction',
        shape: 'pizza',
        numerator: 1,
        denominator: 4,
      }}
    />,
  )
  expect(
    screen.getByRole('img', { name: '1 of 4 equal pizza slices highlighted' }),
  ).toBeVisible()
  expect(container.querySelectorAll('[data-pizza-slice]')).toHaveLength(4)
  expect(container.querySelectorAll('[data-highlighted="true"]')).toHaveLength(
    1,
  )
  expect(container.querySelectorAll('clipPath')).toHaveLength(4)
  rerender(
    <LearningVisual
      visual={{
        type: 'fraction',
        shape: 'circle',
        numerator: 2,
        denominator: 4,
      }}
      context="Share a pizza with friends"
    />,
  )
  expect(
    screen.getByRole('img', { name: '2 of 4 equal pizza slices highlighted' }),
  ).toBeVisible()
  expect(container.querySelectorAll('[data-highlighted="true"]')).toHaveLength(
    2,
  )
})
it('renders four equal sectors and shades exactly one for a quarter', () => {
  const { container } = render(
    <LearningVisual
      visual={{
        type: 'fraction',
        numerator: 1,
        denominator: 4,
        shape: 'circle',
      }}
    />,
  )
  expect(
    screen.getByRole('img', { name: '1 of 4 equal parts shaded' }),
  ).toBeVisible()
  expect(container.querySelectorAll('path')).toHaveLength(4)
  expect(container.querySelectorAll('path[fill="#d4417b"]')).toHaveLength(1)
})
it('renders equal fraction bars and original picture illustrations with text alternatives', () => {
  const { container, rerender } = render(
    <LearningVisual
      visual={{ type: 'fraction', numerator: 2, denominator: 3, shape: 'bar' }}
    />,
  )
  expect(container.querySelectorAll('rect')).toHaveLength(3)
  expect(container.querySelectorAll('rect[fill="#d4417b"]')).toHaveLength(2)
  rerender(
    <LearningVisual
      visual={{ type: 'illustration', assetId: 'dog', alt: 'A friendly dog' }}
    />,
  )
  expect(screen.getByRole('img', { name: 'A friendly dog' })).toBeVisible()
  expect(container.querySelector('img')).toBeNull()
})
