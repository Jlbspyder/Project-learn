import type { Request, Response } from 'express'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { z } from 'zod'
import { db } from '../model/db.js'
import { auth, teacher, id, fail, publicUser, audit } from '../src/http.js'
import { putObject, deleteObject, sendObject } from '../src/storage.js'
import {
  avatarConfigured,
  generateAvatar,
  type AvatarGenerator,
} from '../intelligence/avatar.js'
import { assertLiveAccess } from '../intelligence/access.js'
import type { User } from '@prisma/client'

// Older MongoDB users may lack the revision field. Match their saved photo
// for the first update, then explicitly initialise the revision.
const avatarMatch = (user: User) =>
  user.avatarRevision > 0
    ? { avatarRevision: user.avatarRevision }
    : user.avatarPhotoKey
      ? { avatarPhotoKey: user.avatarPhotoKey }
      : { OR: [{ avatarPhotoKey: null }, { avatarPhotoKey: { isSet: false } }] }

// Check dimensions before decoding, then crop/re-encode to strip original metadata.
export async function profileImage(bytes: Buffer) {
  if (
    !Buffer.isBuffer(bytes) ||
    !bytes.length ||
    bytes.length > 5 * 1024 * 1024
  )
    fail(400, 'Please choose a PNG or JPEG photo smaller than 5 MB.')
  let width = 0,
    height = 0
  if (
    bytes.length >= 24 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    width = bytes.readUInt32BE(16)
    height = bytes.readUInt32BE(20)
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let at = 2; at + 9 < bytes.length;) {
      if (bytes[at] !== 0xff) break
      const marker = bytes[at + 1],
        length = bytes.readUInt16BE(at + 2)
      if (
        [
          0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd,
          0xce, 0xcf,
        ].includes(marker)
      ) {
        height = bytes.readUInt16BE(at + 5)
        width = bytes.readUInt16BE(at + 7)
        break
      }
      if (length < 2) break
      at += 2 + length
    }
  }
  if (
    !width ||
    !height ||
    width > 6000 ||
    height > 6000 ||
    width * height > 20_000_000
  )
    fail(
      400,
      'Please choose a clear PNG or JPEG photo no larger than 6000 pixels on either side.',
    )
  try {
    const image = await loadImage(bytes)
    const canvas = createCanvas(512, 512),
      context = canvas.getContext('2d')
    const side = Math.min(image.width, image.height)
    context.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      512,
      512,
    )
    return await canvas.encode('png')
  } catch {
    return fail(
      400,
      'This photo could not be opened. Please choose another PNG or JPEG.',
    )
  }
}

async function cleanup(keys: (string | null)[]) {
  for (const key of new Set(keys))
    if (key)
      await deleteObject(key).catch(() =>
        console.error('Profile image cleanup needs attention'),
      )
}
const pending = (user: { avatarGeneratingAt: Date | null }) =>
  !!user.avatarGeneratingAt &&
  Date.now() - user.avatarGeneratingAt.getTime() < 180000
const state = (
  user: Awaited<ReturnType<typeof db.user.findUniqueOrThrow>>,
) => ({
  user: publicUser(user),
  photoUrl: user.avatarPhotoKey
    ? `/api/profile/avatar/photo?v=${user.avatarRevision}`
    : null,
  caricatureUrl: user.avatarCaricatureKey
    ? `/api/profile/avatar/caricature?v=${user.avatarRevision}`
    : null,
  characterUrl: user.avatarCharacterKey
    ? `/api/profile/avatar/character?v=${user.avatarRevision}`
    : null,
  previewStyle: user.avatarPreviewStyle ?? 'CARICATURE',
  previewUrl: user.avatarPreviewKey
    ? `/api/profile/avatar/preview?v=${user.avatarRevision}`
    : null,
  generating: pending(user),
  kind: user.avatarKind ?? 'DEFAULT',
  generationAvailable: avatarConfigured(),
})

export function createAvatarController(generator?: AvatarGenerator) {
  const create = generator ?? generateAvatar
  return {
    async get(_req: Request, res: Response) {
      const user = teacher(res)
      const allowed = await assertLiveAccess(user.id)
        .then(() => true)
        .catch(() => false)
      res.json({
        ...state(user),
        generationAvailable: allowed && (!!generator || avatarConfigured()),
      })
    },
    async upload(req: Request, res: Response) {
      const user = teacher(res)
      const bytes = await profileImage(req.body)
      const object = await putObject(bytes)
      try {
        const saved = await db.user.updateMany({
          where: {
            id: user.id,
            ...avatarMatch(user),
          },
          data: {
            avatarPhotoKey: object.key,
            avatarCaricatureKey: null,
            avatarCharacterKey: null,
            avatarPreviewKey: null,
            avatarPreviewStyle: null,
            avatarKind: 'PHOTO',
            avatarRevision: user.avatarRevision + 1,
            avatarRequestId: null,
            avatarGeneratingAt: null,
          },
        })
        if (!saved.count)
          fail(
            409,
            'Your profile picture could not be saved. Please try again.',
          )
      } catch (error) {
        await cleanup([object.key])
        throw error
      }
      await cleanup([
        user.avatarPhotoKey,
        user.avatarCaricatureKey,
        user.avatarCharacterKey,
        user.avatarPreviewKey,
      ])
      await db.auditEvent.create({
        data: audit(user.id, 'PROFILE_PHOTO_UPLOADED', user.id),
      })
      res.json(
        state(await db.user.findUniqueOrThrow({ where: { id: user.id } })),
      )
    },
    async generate(req: Request, res: Response) {
      const user = teacher(res)
      await assertLiveAccess(user.id)
      const input = z
        .object({
          requestId: z.uuid(),
          style: z.enum(['CARICATURE', 'CHARACTER']).default('CARICATURE'),
        })
        .parse(req.body)
      if (!user.avatarPhotoKey) fail(400, 'Please upload your photo first.')
      if (user.avatarRequestId === input.requestId && user.avatarPreviewKey)
        return res.json(state(user))
      if (pending(user))
        fail(409, 'Your caricature is still being created. Please wait.')
      if (user.avatarRequestId === input.requestId)
        fail(409, 'Please choose Create caricature again to retry.')
      const claim = await db.user.updateMany({
        where: { id: user.id, ...avatarMatch(user) },
        data: {
          avatarRequestId: input.requestId,
          avatarGeneratingAt: new Date(),
          avatarRevision: user.avatarRevision + 1,
        },
      })
      if (!claim.count)
        fail(409, 'Your profile picture could not be saved. Please try again.')
      let output: string | null = null
      let applied = false
      try {
        await db.auditEvent.create({
          data: audit(user.id, 'PROFILE_CARICATURE_REQUESTED', user.id),
        })
        output = (
          await putObject(
            await profileImage(
              await create(user.id, user.avatarPhotoKey, input.style),
            ),
          )
        ).key
        const saved = await db.user.updateMany({
          where: {
            id: user.id,
            avatarPhotoKey: user.avatarPhotoKey,
            avatarRequestId: input.requestId,
          },
          data: {
            avatarPreviewKey: output,
            avatarPreviewStyle: input.style,
            avatarGeneratingAt: null,
            avatarRevision: { increment: 1 },
          },
        })
        applied = saved.count > 0
        if (!saved.count) {
          fail(
            409,
            'This preview is no longer available. Please create a new one.',
          )
        }
        await cleanup([user.avatarPreviewKey])
        res.json(
          state(await db.user.findUniqueOrThrow({ where: { id: user.id } })),
        )
      } catch (error) {
        if (output && !applied) await cleanup([output])
        await db.user.updateMany({
          where: { id: user.id, avatarRequestId: input.requestId },
          data: { avatarGeneratingAt: null },
        })
        throw error
      }
    },
    async select(req: Request, res: Response) {
      const user = teacher(res)
      if (pending(user))
        fail(409, 'Your picture is still being created. Please wait.')
      const { kind, revision } = z
        .object({
          kind: z.enum([
            'DEFAULT',
            'PHOTO',
            'CARICATURE',
            'CHARACTER',
            'PREVIEW',
          ]),
          revision: z.number().int().min(0),
        })
        .parse(req.body)
      if (
        (kind === 'PHOTO' && !user.avatarPhotoKey) ||
        (kind === 'CARICATURE' && !user.avatarCaricatureKey) ||
        (kind === 'CHARACTER' && !user.avatarCharacterKey) ||
        (kind === 'PREVIEW' && !user.avatarPreviewKey)
      )
        fail(400, 'Please choose an available picture.')
      if (revision !== user.avatarRevision)
        fail(409, 'Your profile picture could not be saved. Please try again.')
      const result = await db.user.updateMany({
        where: { id: user.id, ...avatarMatch(user) },
        data: {
          avatarKind:
            kind === 'PREVIEW'
              ? (user.avatarPreviewStyle ?? 'CARICATURE')
              : kind,
          avatarRevision: user.avatarRevision + 1,
          ...(kind === 'PREVIEW'
            ? {
                ...(user.avatarPreviewStyle === 'CHARACTER'
                  ? { avatarCharacterKey: user.avatarPreviewKey }
                  : { avatarCaricatureKey: user.avatarPreviewKey }),
                avatarPreviewKey: null,
                avatarPreviewStyle: null,
              }
            : {}),
        },
      })
      if (!result.count)
        fail(409, 'Your profile picture could not be saved. Please try again.')
      if (kind === 'PREVIEW') {
        await cleanup([
          user.avatarPreviewStyle === 'CHARACTER'
            ? user.avatarCharacterKey
            : user.avatarCaricatureKey,
        ])
        await db.auditEvent.create({
          data: audit(user.id, 'PROFILE_CARICATURE_APPROVED', user.id),
        })
      }
      res.json(
        state(await db.user.findUniqueOrThrow({ where: { id: user.id } })),
      )
    },
    async remove(_req: Request, res: Response) {
      const user = teacher(res)
      const removed = await db.user.updateMany({
        where: {
          id: user.id,
          ...avatarMatch(user),
        },
        data: {
          avatarPhotoKey: null,
          avatarCaricatureKey: null,
          avatarCharacterKey: null,
          avatarPreviewKey: null,
          avatarPreviewStyle: null,
          avatarKind: 'DEFAULT',
          avatarGeneratingAt: null,
          avatarRequestId: null,
          avatarRevision: user.avatarRevision + 1,
        },
      })
      if (!removed.count)
        fail(
          409,
          'Your profile picture could not be removed. Please try again.',
        )
      await cleanup([
        user.avatarPhotoKey,
        user.avatarCaricatureKey,
        user.avatarCharacterKey,
        user.avatarPreviewKey,
      ])
      res.json(
        state(await db.user.findUniqueOrThrow({ where: { id: user.id } })),
      )
    },
    async source(req: Request, res: Response) {
      const user = teacher(res)
      const variant = z
        .enum(['photo', 'preview', 'caricature', 'character'])
        .parse(req.params.variant)
      const key =
        variant === 'photo'
          ? user.avatarPhotoKey
          : variant === 'preview'
            ? user.avatarPreviewKey
            : variant === 'character'
              ? user.avatarCharacterKey
              : user.avatarCaricatureKey
      if (!key) fail(404, 'Picture not found')
      res.type('image/png')
      await sendObject(req, res, key)
    },
    async selected(req: Request, res: Response) {
      const viewer = auth(res).user,
        teacherId = id.parse(req.params.id)
      if (
        viewer.id !== teacherId &&
        !(
          viewer.role === 'PUPIL' &&
          (await db.enrollment.findFirst({
            where: {
              pupilId: viewer.id,
              status: 'ACTIVE',
              classroom: { teacherId, status: 'ACTIVE' },
            },
          }))
        )
      )
        fail(404, 'Picture not found')
      const user = await db.user.findFirst({
        where: { id: teacherId, role: 'TEACHER', status: 'ACTIVE' },
      })
      const key =
        user?.avatarKind === 'PHOTO'
          ? user.avatarPhotoKey
          : user?.avatarKind === 'CARICATURE'
            ? user.avatarCaricatureKey
            : user?.avatarKind === 'CHARACTER'
              ? user.avatarCharacterKey
              : null
      if (!key) fail(404, 'Picture not found')
      res.type('image/png')
      await sendObject(req, res, key)
    },
  }
}
