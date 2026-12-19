import type { Request, Response } from 'express'
import { db } from '../model/db.js'
import { auth, id, fail } from '../src/http.js'
import { sendObject } from '../src/storage.js'

async function authorizedAsset(req: Request, res: Response) {
  const asset = await db.asset.findUnique({
    where: { id: id.parse(req.params.id) },
  })
  const { user } = auth(res)
  if (!asset) fail(404, 'File not found')
  if (asset.ownerId !== user.id) {
    const assignment =
      user.role === 'PUPIL' &&
      (await db.assignment.findFirst({
        where: {
          status: 'ACTIVE',
          lessonVersion: {
            assetIds: { has: asset.id },
            lesson: { status: { in: ['PUBLISHED', 'ARCHIVED'] } },
          },
          classroom: {
            status: 'ACTIVE',
            enrollments: { some: { pupilId: user.id, status: 'ACTIVE' } },
          },
        },
      }))
    if (!assignment) fail(404, 'File not found')
  }
  return asset
}

export async function getAsset(req: Request, res: Response) {
  const asset = await authorizedAsset(req, res)
  res.json({
    id: asset.id,
    lessonId: asset.lessonId,
    originalName: asset.originalName,
    mimeType: asset.mimeType,
    kind: asset.kind,
    size: asset.size,
    durationMs: asset.durationMs,
  })
}

export async function streamAsset(req: Request, res: Response) {
  const asset = await authorizedAsset(req, res)
  const inline =
    req.query.view === '1' &&
    ['application/pdf', 'image/png', 'image/jpeg', 'text/plain'].includes(
      asset.mimeType,
    )
  if (inline) {
    res.set('X-Frame-Options', 'SAMEORIGIN')
    res.set('Content-Security-Policy', "frame-ancestors 'self'")
  }
  res.set('Content-Type', asset.mimeType)
  res.set(
    'Content-Disposition',
    `${asset.kind === 'AUDIO' || inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(asset.originalName)}`,
  )
  // Express sendFile implements HEAD, byte ranges (206/416) and streaming backpressure.
  try {
    await sendObject(req, res, asset.storageKey)
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'status' in error &&
      error.status === 416 &&
      !res.headersSent
    ) {
      res.status(416).end()
      return
    }
    if (error && !res.headersSent)
      res.status(404).json({
        error: {
          message: 'Stored file unavailable. Contact your teacher.',
        },
      })
    else if (error) res.destroy()
  }
}

export async function readAssetText(req: Request, res: Response) {
  const asset = await authorizedAsset(req, res)
  if (!asset.extractedText?.trim())
    fail(
      422,
      'No readable text was found. This file may contain only images; ask your teacher for a PDF or written notes.',
    )
  res.type('text/plain').send(asset.extractedText)
}
