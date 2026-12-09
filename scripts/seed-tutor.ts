import 'dotenv/config'
import { db } from '../server/model/db.js'
import { notesSource } from '../server/intelligence/sources.js'
import { emptyContent } from '../server/intelligence/contracts.js'

async function main() {
  const teacher = await db.user.findUnique({
    where: { email: 'teacher@demo.learn' },
  })
  const pupil = await db.user.findUnique({
    where: { email: 'pupil@demo.learn' },
  })
  if (!teacher || !pupil)
    throw new Error(
      'Run npm run db:seed first. This script only uses the fictional demo accounts.',
    )
  const classroom = await db.classroom.findFirst({
    where: { teacherId: teacher.id, name: 'Demo classroom' },
  })
  if (!classroom)
    throw new Error('Demo classroom not found; run npm run db:seed first.')
  const subject = await db.subject.upsert({
    where: { teacherId_name: { teacherId: teacher.id, name: 'Mathematics' } },
    create: {
      teacherId: teacher.id,
      name: 'Mathematics',
      description: 'Synthetic demonstration subject',
    },
    update: {},
  })
  let lesson = await db.lesson.findFirst({
    where: { teacherId: teacher.id, title: 'Synthetic demo: Sharing a pizza' },
  })
  lesson ??= await db.lesson.create({
    data: {
      teacherId: teacher.id,
      subjectId: subject.id,
      title: 'Synthetic demo: Sharing a pizza',
      description:
        'An original, manually authored demonstration of equal shares. No pupil data.',
      gradeBand: 'Primary 2',
      notes:
        'A fraction describes equal parts of a whole. A half is one of two equal parts. A quarter is one of four equal parts. Four quarters make a whole. The parts must be the same size.',
      objectives: ['Recognize one half and one quarter using equal parts.'],
      tutoringInstructions: '',
      manualQuestions: [],
      status: 'PUBLISHED',
      publishedVersion: 1,
    },
  })
  const version = await db.lessonVersion.upsert({
    where: { lessonId_version: { lessonId: lesson.id, version: 1 } },
    create: {
      lessonId: lesson.id,
      version: 1,
      title: lesson.title,
      description: lesson.description,
      subjectName: subject.name,
      gradeBand: lesson.gradeBand,
      notes: lesson.notes,
      objectives: lesson.objectives,
      tutoringInstructions: '',
      manualQuestions: [],
      assetIds: [],
    },
    update: {},
  })
  const source = notesSource(version)[0]
  await db.lessonKnowledge.upsert({
    where: {
      lessonVersionId_sequence: { lessonVersionId: version.id, sequence: 1 },
    },
    create: {
      lessonId: lesson.id,
      lessonVersionId: version.id,
      ownerId: teacher.id,
      sequence: 1,
      status: 'APPROVED',
      approvedAt: new Date(),
      instructions: 'manually-authored-synthetic-demo',
      sources: JSON.parse(JSON.stringify([source])),
      content: {
        ...emptyContent,
        summary: [
          {
            text: 'A half is one of two equal parts. A quarter is one of four equal parts.',
            sourceIds: [source.segments[0].id],
          },
        ],
      },
    },
    update: {},
  })
  const assignment = await db.assignment.upsert({
    where: {
      classroomId_lessonVersionId: {
        classroomId: classroom.id,
        lessonVersionId: version.id,
      },
    },
    create: { classroomId: classroom.id, lessonVersionId: version.id },
    update: {},
  })
  await db.enrollment.upsert({
    where: {
      classroomId_pupilId: { classroomId: classroom.id, pupilId: pupil.id },
    },
    create: { classroomId: classroom.id, pupilId: pupil.id },
    update: {},
  })
  console.log(
    `Synthetic tutor lesson ready at /pupil/lessons/${assignment.id}. No AI calls were made. Existing records were preserved.`,
  )
}
void main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : 'Demo setup failed')
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
