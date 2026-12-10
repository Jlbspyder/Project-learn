import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { Visual } from '../../../../server/intelligence/tutor-contracts'
import { LearningVisual } from '../LearningVisual'

// Original, fixed demonstration material. These are NOT responses to visitor prompts.
const lessons: {
  title: string
  subject: string
  text: string
  explanation: string
  question: string
  hint: string
  choices: { label: string; visual: Visual }[]
  answer: number
}[] = [
  {
    title: 'Sharing quarters',
    subject: 'Mathematics',
    text: 'A quarter is one of four equal parts. All four parts must be the same size.',
    explanation:
      'Imagine a pizza cut into four equal slices. One slice is one quarter. Two of those slices are two quarters, which is the same amount as one half.',
    question: 'Which pizza shows one quarter?',
    hint: 'Look for four equal slices with just one highlighted.',
    answer: 1,
    choices: [2, 1, 3].map((numerator) => ({
      label: `${numerator} of 4 slices`,
      visual: { type: 'fraction', shape: 'pizza', numerator, denominator: 4 },
    })),
  },
  {
    title: 'Plants around us',
    subject: 'Science',
    text: 'Trees are plants. Their roots take in water from the ground, and their leaves use light to help the plant make food.',
    explanation:
      'A tree is a plant with roots, a stem called a trunk, and leaves. A cat is an animal. The sun gives light; it is not a plant.',
    question: 'Which picture shows a plant?',
    hint: 'Look for the living thing with leaves and a trunk.',
    answer: 1,
    choices: [
      {
        label: 'Cat',
        visual: { type: 'illustration', assetId: 'cat', alt: 'A cat' },
      },
      {
        label: 'Tree',
        visual: {
          type: 'illustration',
          assetId: 'tree',
          alt: 'A tree with leaves',
        },
      },
      {
        label: 'Sun',
        visual: { type: 'illustration', assetId: 'sun', alt: 'The sun' },
      },
    ],
  },
]
export function PublicDemo() {
  const { role } = useParams()
  const teacher = role === 'teacher'
  const [lessonIndex, setLessonIndex] = useState(0)
  const [example, setExample] = useState(false)
  const [choice, setChoice] = useState<number | null>(null)
  const [checked, setChecked] = useState(false)
  const [hint, setHint] = useState(false)
  const [approved, setApproved] = useState(false)
  const lesson = lessons[lessonIndex]
  function selectLesson(index: number) {
    setLessonIndex(index)
    setExample(false)
    setChoice(null)
    setChecked(false)
    setHint(false)
    setApproved(false)
  }
  return (
    <section className="public-demo">
      <p className="eyebrow">Prepared demonstration · No live AI</p>
      <h1>{teacher ? 'Try teaching with Learn' : 'Try learning with Learn'}</h1>
      <p>
        Explore original sample lessons and prepared tutor replies. Your choices
        are checked in your browser; nothing here sends an AI request or
        publishes real classroom work.
      </p>
      {teacher && (
        <p>
          <a className="primary-link" href="/teacher">
            Open teacher profile
          </a>
        </p>
      )}
      <nav aria-label="Demonstration role">
        <Link to="/demo/teacher">Teacher preview</Link>
        <Link to="/demo/pupil">Student preview</Link>
      </nav>
      <label>
        Sample lesson
        <select
          aria-label="Sample lesson"
          value={lessonIndex}
          onChange={(event) => selectLesson(Number(event.target.value))}
        >
          {lessons.map((item, index) => (
            <option key={item.title} value={index}>
              {item.title}
            </option>
          ))}
        </select>
      </label>
      <article className="card">
        <p className="eyebrow">{lesson.subject} · Primary 2</p>
        <h2>{lesson.title}</h2>
        <p>{lesson.text}</p>
        {teacher && (
          <>
            <h3>Prepared lesson review</h3>
            <p>
              Check this explanation and sample question before sharing a real
              lesson. In the full workspace, recordings and uploaded materials
              remain private to authorized classroom members.
            </p>
            <button onClick={() => setApproved(!approved)}>
              {approved ? 'Undo demo approval' : 'Approve demo lesson'}
            </button>
            <p role="status">
              {approved
                ? 'Approved in this demonstration only. No classroom assignment was created.'
                : 'Sample review awaiting your approval.'}
            </p>
          </>
        )}
        <button
          className="progress-text-action"
          onClick={() => setExample(!example)}
        >
          {example ? 'Hide prepared explanation' : 'Show prepared explanation'}
        </button>
        {example && (
          <div className="demo-explanation">
            <p>
              <strong>Prepared tutor response</strong>
            </p>
            <p>{lesson.explanation}</p>
            <LearningVisual
              visual={lesson.choices[lesson.answer].visual}
              context={lesson.explanation}
            />
          </div>
        )}
        <h3>{lesson.question}</h3>
        <div className="learning-choices">
          {lesson.choices.map((item, index) => (
            <button
              key={item.label}
              className={`learning-choice${choice === index ? ' selected' : ''}`}
              aria-pressed={choice === index}
              disabled={checked}
              onClick={() => setChoice(index)}
            >
              <LearningVisual visual={item.visual} context={item.label} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        <div className="actions">
          <button
            disabled={choice === null || checked}
            onClick={() => setChecked(true)}
          >
            Check
          </button>
          <button
            className="progress-text-action"
            onClick={() => setHint(true)}
          >
            Hint
          </button>
          {checked && (
            <button
              onClick={() => {
                setChecked(false)
                setChoice(null)
              }}
            >
              Try again
            </button>
          )}
        </div>
        {hint && <p>{lesson.hint}</p>}
        {checked && (
          <div role="status">
            <strong>
              {choice === lesson.answer
                ? 'Well done!'
                : 'Let’s try another way.'}
            </strong>
            <p>{choice === lesson.answer ? lesson.explanation : lesson.hint}</p>
            <small>Prepared feedback · practice only</small>
          </div>
        )}
      </article>
      <p>
        Live AI is reserved for approved test accounts. Creating an account does
        not unlock live AI.
      </p>
      <p>
        <a href={teacher ? '/teacher' : '/pupil'}>
          Open your own {teacher ? 'teaching' : 'learning'} workspace
        </a>{' '}
        · <Link to="/register">Create an account</Link>
      </p>
    </section>
  )
}
