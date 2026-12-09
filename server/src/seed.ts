import bcrypt from 'bcryptjs'
import { db } from '../model/db.js'

export async function seed() {
  const password = process.env.DEMO_PASSWORD
  if (!password || password.length < 8 || Buffer.byteLength(password) > 72)
    throw new Error(
      'Set DEMO_PASSWORD (at least 8 characters, at most 72 UTF-8 bytes) before seeding',
    )
  const passwordHash = await bcrypt.hash(password, 12)
  const accounts = [
    ['teacher@demo.learn', 'Ms Ada (fictional)', 'TEACHER'],
    ['teacher2@demo.learn', 'Mr Ben (fictional)', 'TEACHER'],
    ['pupil@demo.learn', 'Alex (fictional)', 'PUPIL'],
    ['pupil2@demo.learn', 'Sam (fictional)', 'PUPIL'],
  ] as const
  const users = []
  for (const [email, displayName, role] of accounts)
    users.push(
      await db.user.upsert({
        where: { email },
        create: { email, displayName, role, passwordHash },
        update: {},
      }),
    )
  for (const name of ['English', 'Literature', 'Science', 'Mathematics'])
    await db.subject.upsert({
      where: { teacherId_name: { teacherId: users[0].id, name } },
      create: {
        teacherId: users[0].id,
        name,
        description: 'Synthetic demonstration subject',
      },
      update: {},
    })
  for (const [index, teacherId] of [users[0].id, users[1].id].entries()) {
    let classroom = await db.classroom.findFirst({
      where: { teacherId, name: 'Demo classroom' },
    })
    classroom ??= await db.classroom.create({
      data: { teacherId, name: 'Demo classroom', gradeBand: 'Demo ages 10–12' },
    })
    await db.enrollment.upsert({
      where: {
        classroomId_pupilId: {
          classroomId: classroom.id,
          pupilId: users[index + 2].id,
        },
      },
      create: { classroomId: classroom.id, pupilId: users[index + 2].id },
      update: {},
    })
  }
  console.log(
    'Fictional demo accounts seeded. Existing accounts and passwords were preserved.',
  )
}

seed().finally(() => db.$disconnect())
