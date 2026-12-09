import { Prisma } from '@prisma/client'
import { db } from '../model/db.js'
import { HttpError } from '../src/http.js'
import { assertLiveAccess, positiveSetting } from './access.js'

export async function reserveCall(
  context: { ownerId: string; jobId: string },
  operation: string,
  model: string,
  reserve: number,
  instructions: string,
) {
  await assertLiveAccess(context.ownerId)
  const daily = positiveSetting('AI_DAILY_BUDGET_USD', 2)
  const monthly = positiveSetting('AI_MONTHLY_BUDGET_USD', 5)
  const userDaily = positiveSetting('AI_USER_DAILY_REQUEST_LIMIT', 10, true)
  const userMinute = positiveSetting('AI_USER_MINUTE_REQUEST_LIMIT', 2, true)
  const concurrent = positiveSetting('AI_USER_CONCURRENT_CALL_LIMIT', 1, true)
  if (
    !Number.isFinite(reserve) ||
    reserve <= 0 ||
    reserve > daily ||
    reserve > monthly
  )
    throw new HttpError(
      503,
      'This AI request needs a larger reservation than the configured budget allows. Please use the prepared demonstration or ask the administrator to review the limits.',
    )
  const now = new Date(),
    day = now.toISOString().slice(0, 10),
    month = day.slice(0, 7)
  try {
    return await db.$transaction(async (tx) => {
      const monthKey = `month:${month}`
      if (!(await tx.aIBudget.findUnique({ where: { day: monthKey } }))) {
        // Preserve this month's pre-deployment charges; do not reset a budget on rollout.
        const history = await tx.aIUsage.findMany({
          where: { createdAt: { gte: new Date(`${month}-01T00:00:00Z`) } },
          select: { status: true, estimatedUsd: true, reservedUsd: true },
        })
        const spent = history.reduce(
          (total, u) =>
            total +
            (u.status === 'SUCCEEDED' &&
            u.estimatedUsd !== null &&
            u.estimatedUsd >= 0
              ? u.estimatedUsd
              : u.reservedUsd),
          0,
        )
        await tx.aIBudget.create({
          data: { day: monthKey, reservedUsd: spent },
        })
      }
      for (const [key, limit] of [
        [day, daily],
        [monthKey, monthly],
      ] as const) {
        await tx.aIBudget.upsert({
          where: { day: key },
          create: { day: key },
          update: {},
        })
        const claim = await tx.aIBudget.updateMany({
          where: { day: key, reservedUsd: { lte: limit - reserve + 1e-10 } },
          data: { reservedUsd: { increment: reserve } },
        })
        if (!claim.count)
          throw new HttpError(
            429,
            `${key === day ? 'Daily' : 'Monthly'} AI allowance reached. Please use the prepared demonstration or return after the allowance resets.`,
          )
      }
      for (const [key, limit, since] of [
        [
          `user:${context.ownerId}:${day}`,
          userDaily,
          new Date(`${day}T00:00:00Z`),
        ],
        [
          `minute:${context.ownerId}:${now.toISOString().slice(0, 16)}`,
          userMinute,
          new Date(now.toISOString().slice(0, 16) + ':00Z'),
        ],
      ] as const) {
        if (!(await tx.aIBudget.findUnique({ where: { day: key } }))) {
          const existing = await tx.aIUsage.count({
            where: { ownerId: context.ownerId, createdAt: { gte: since } },
          })
          await tx.aIBudget.create({ data: { day: key, requests: existing } })
        }
        const claim = await tx.aIBudget.updateMany({
          where: { day: key, requests: { lt: limit } },
          data: { requests: { increment: 1 } },
        })
        if (!claim.count)
          throw new HttpError(
            429,
            key.startsWith('minute:')
              ? 'Please wait a minute before another live AI request. The prepared demonstration is still available.'
              : 'You have used your live AI allowance for today. The prepared demonstration and saved lessons are still available.',
          )
      }
      if (
        (await tx.aIUsage.count({
          where: { ownerId: context.ownerId, status: 'RESERVED' },
        })) >= concurrent
      )
        throw new HttpError(
          429,
          'Your AI request is still running. Please wait before starting another one.',
        )
      const usage = await tx.aIUsage.create({
        data: {
          ownerId: context.ownerId,
          jobId: context.jobId,
          operation,
          model,
          instructions,
          reservedUsd: reserve,
        },
      })
      return { ...usage, budgetDay: day, budgetMonth: monthKey }
    })
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2002', 'P2034'].includes(error.code)
    )
      throw new HttpError(
        429,
        'Another AI request is being reserved. Please wait, then try again. No provider request was sent for this attempt.',
      )
    throw error
  }
}
