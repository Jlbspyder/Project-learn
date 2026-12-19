import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api, useSession, type Session } from '../api'
import { ErrorMessage } from './ui'
import {
  FaArrowRight,
  FaBookOpen,
  FaCheck,
  FaHeadphones,
  FaMicrophone,
  FaSeedling,
} from 'react-icons/fa'
import { LearningVisual } from './LearningVisual'
import { Accordion } from './Accordion'

export function Welcome() {
  const { setSession } = useSession()
  const cache = useQueryClient()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const navigate = useNavigate()
  async function explore(role: 'TEACHER' | 'PUPIL') {
    setBusy(true)
    try {
      const result = await api<Session>('/auth/guest', 'POST', { role })
      cache.clear()
      setSession(result)
      navigate(result.user.role === 'TEACHER' ? '/teacher' : '/pupil')
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="welcome-page">
      <section className="welcome-hero">
        <p className="welcome-kicker">
          <span /> A little curiosity. A lot of possibility.
        </p>
        <h1>
          Make every lesson
          <br />
          <mark>an adventure.</mark>
        </h1>
        <p>
          Your voice. Their next discovery. Bring lessons to life with
          recordings, colourful activities and help grounded in what you teach.
        </p>
        <div className="welcome-actions">
          <Link className="primary-link" to="/demo/teacher">
            Try as a teacher <FaArrowRight aria-hidden="true" />
          </Link>
          <Link className="welcome-secondary" to="/demo/pupil">
            Try as a student <FaArrowRight aria-hidden="true" />
          </Link>
        </div>
        <p className="welcome-fine">
          No sign-up needed. Explore Learn as a teacher or student.
        </p>
      </section>

      <section className="welcome-preview" aria-labelledby="preview-heading">
        <div className="welcome-preview-bar">
          <span className="welcome-window-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span>A little look inside Learn</span>
          <span className="welcome-demo-tag">Interactive preview</span>
        </div>
        <div className="welcome-preview-body">
          <div className="welcome-preview-note">
            <span className="welcome-icon">
              <FaSeedling aria-hidden="true" />
            </span>
            <p className="eyebrow">Science · Plants around us</p>
            <h2 id="preview-heading">
              Big discoveries.
              <br />
              Small, happy steps.
            </h2>
            <p>
              Read a little. Explore a picture. Give it a go. Learning feels
              better when children can take part.
            </p>
            <div className="welcome-recording">
              <FaHeadphones aria-hidden="true" />
              <span>
                Your teacher’s voice
                <br />
                <small>Listen. Pause. Pick up where you left off.</small>
              </span>
            </div>
          </div>
          <div className="welcome-activity">
            <div className="welcome-mini-progress" aria-label="Sample activity">
              <span />
            </div>
            <p className="eyebrow">Your turn</p>
            <h3>Which picture shows a plant?</h3>
            <div className="welcome-picture-choices">
              {(['cat', 'tree', 'sun'] as const).map((assetId, index) => (
                <button
                  key={assetId}
                  className={selected === index ? 'is-selected' : ''}
                  aria-pressed={selected === index}
                  onClick={() => setSelected(index)}
                >
                  <LearningVisual
                    visual={{
                      type: 'illustration',
                      assetId,
                      alt: `A ${assetId}`,
                    }}
                  />
                  <span>{['Cat', 'Tree', 'Sun'][index]}</span>
                </button>
              ))}
            </div>
            <p
              className={`welcome-answer ${selected === 1 ? 'correct' : ''}`}
              role="status"
            >
              {selected === null
                ? 'Choose a picture to try it.'
                : selected === 1
                  ? 'That’s it! A tree is a plant. Its roots take in water.'
                  : 'Try again! Look for the living thing with roots and leaves.'}
            </p>
            <small>Prepared sample activity · No live AI</small>
          </div>
        </div>
      </section>

      <div className="welcome-capabilities" aria-label="Ways to learn">
        <span>
          <FaBookOpen aria-hidden="true" /> Read & discover
        </span>
        <span>
          <FaHeadphones aria-hidden="true" /> Listen & revisit
        </span>
        <span>
          <FaSeedling aria-hidden="true" /> Explore & practise
        </span>
      </div>

      <section className="welcome-benefits" aria-labelledby="benefits-heading">
        <div className="welcome-section-heading">
          <p className="eyebrow">More than a place to upload a lesson</p>
          <h2 id="benefits-heading">Your teaching, with room to grow.</h2>
          <p>
            One place to prepare thoughtful lessons and give every pupil a way
            in.
          </p>
        </div>
        <div className="welcome-feature-grid">
          <article>
            <span className="welcome-icon">
              <FaMicrophone aria-hidden="true" />
            </span>
            <h3>Start with what you know</h3>
            <p>
              Record an explanation in your own voice or upload the audio,
              documents and pictures you already use.
            </p>
          </article>
          <article>
            <span className="welcome-icon">
              <FaBookOpen aria-hidden="true" />
            </span>
            <h3>You stay in the picture</h3>
            <p>
              Organise subjects, review lesson content and choose what to
              publish and share with your classrooms.
            </p>
          </article>
          <article>
            <span className="welcome-icon">
              <FaSeedling aria-hidden="true" />
            </span>
            <h3>Make room for curiosity</h3>
            <p>
              Pupils can read, listen again and try visual activities with hints
              and feedback in the prepared demos.
            </p>
          </article>
        </div>
      </section>

      <section className="welcome-how" aria-labelledby="how-heading">
        <div className="welcome-section-heading">
          <p className="eyebrow">From an idea to an “I get it!”</p>
          <h2 id="how-heading">A simpler rhythm for learning.</h2>
        </div>
        <ol>
          {[
            [
              'Bring a lesson',
              'Add a recording or teaching material and organise it by subject.',
            ],
            [
              'Make it ready',
              'Review your lesson, publish it and assign it to a classroom.',
            ],
            [
              'Let curiosity lead',
              'Pupils read and listen. You follow their activity and progress.',
            ],
          ].map(([title, text], index) => (
            <li key={title}>
              <span>0{index + 1}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="everyone-heading">
        <div className="welcome-section-heading">
          <p className="eyebrow">Two perspectives. One learning journey.</p>
          <h2 id="everyone-heading">Made for teachers. Built for discovery.</h2>
        </div>
        <div className="welcome-options">
          <article className="card">
            <p className="eyebrow">For teachers</p>
            <h2>Bring your teaching to life</h2>
            <p>
              Create subjects and classrooms, upload materials or record your
              voice. Review AI-prepared content before sharing it with your
              pupils.
            </p>
            <Link className="welcome-inline-link" to="/demo/teacher">
              Explore the teacher demo <FaArrowRight aria-hidden="true" />
            </Link>
          </article>
          <article className="card">
            <p className="eyebrow">For students</p>
            <h2>Learn with curiosity</h2>
            <p>
              Join a classroom to read materials, listen at your own pace and
              practise through visual activities with lesson-based help.
            </p>
            <Link className="welcome-inline-link" to="/demo/pupil">
              Explore the student demo <FaArrowRight aria-hidden="true" />
            </Link>
          </article>
        </div>
      </section>

      <section className="welcome-faq" aria-labelledby="faq-heading">
        <div className="welcome-section-heading">
          <p className="eyebrow">A few things you might be wondering</p>
          <h2 id="faq-heading">Good questions.</h2>
        </div>
        <Accordion title="Do I need an account to try Learn?">
          <p>
            No. Both demos are available without signing up. You can also open a
            guest teacher workspace, then create an account to keep access to
            your work.
          </p>
        </Accordion>
        <Accordion title="Are the demo tutor replies live AI?">
          <p>
            No. The public demos use prepared explanations, hints and
            activities. Open a guest teacher workspace to generate lesson
            content without signing in. Guest pupils can also use live tutoring
            for lessons shared with their classroom. Server availability and
            usage limits apply.
          </p>
        </Accordion>
        <Accordion title="What can I add to a lesson?">
          <p>
            Record audio in your browser or upload existing recordings, PDFs,
            Word documents and images. Pupils in an authorised classroom can
            read materials and listen to recordings.
          </p>
        </Accordion>
        <Accordion title="Does the teacher review content before sharing?">
          <p>
            Yes. Teachers can save drafts, review prepared content and decide
            when a lesson is ready to publish and assign.
          </p>
        </Accordion>
      </section>

      <section className="welcome-final">
        <span className="welcome-final-spark" aria-hidden="true">
          <FaCheck />
        </span>
        <p className="eyebrow">Start with a little curiosity</p>
        <h2>
          Your next lesson could
          <br />
          spark something wonderful.
        </h2>
        <p>Explore the demos above, or bring an idea of your own.</p>
        <button
          className="welcome-workspace-button"
          disabled={busy}
          onClick={() => void explore('TEACHER')}
        >
          Open a teacher workspace <FaArrowRight aria-hidden="true" />
        </button>
        <p className="welcome-fine">
          Start as a guest. Create an account whenever you’re ready.
        </p>
        <ErrorMessage error={error} />
      </section>
    </div>
  )
}
