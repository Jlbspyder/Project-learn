# Teacher-led redesign implementation

Development branch: `dev-teacher-led-redesign`. No production changes, pushes, live AI calls or deployment are authorized.

## Inspection and plan

Existing architecture is React/Vite + TanStack Query (server state), Zustand (session/player preferences), Express controllers and Prisma/MongoDB. Subjects and lessons already carry explicit teacher ownership; classrooms are independent and assignments pin immutable LessonVersions. No ownership migration is needed. Existing `workflowClassroomId` is nullable and will remain compatible, but will no longer be required for draft creation or preparation. Grades are free text today, including historical age ranges; new creation offers Primary 1–6 while existing values remain readable/editable without rewriting history.

1. Preserve existing records; add optional profile fields and an optional teacher/subject/grade syllabus with embedded ordered topics. Document additive synchronization and rollback. Baseline: lint passed; 75 of 76 API/component tests passed. The failure was an unchanged classroom test expecting “Grade / age band” while the existing screen displayed “Age band”; its assertion now matches the screen.
2. Add a personal workspace with Overview, Materials and Classes, exact authorized totals, profile editing and searchable/filterable library. Reuse classroom/progress screens.
3. Combine subject/title/grade/manual text/uploads/recording in creation. Save sources without AI/publication; retain partial uploads for retry. Reuse existing preparation/review/publication controls and allow classroom selection at publication.
4. Add optional syllabus CRUD, ordered topics and compatible links. Pupil ordering must use only authorized published assignments and never reveal planned topics.
5. Add API/browser coverage, run regressions, type/lint/format/build checks and report actual outcomes and outstanding limitations.

Reuse the private recorder/player/readers, source review/editors, paid-call allowlist, processing deduplication, approved knowledge, assignment upserts, enrollment checks, tutor Learn/Practice restoration and teacher progress metric limitations. Local media remains private local storage; it is not durable Render Free storage. Default avatar avoids introducing unsafe public photo uploads. No caricatures or automatic syllabus import.

## Compatibility and development migration

Profile fields are nullable on User. Syllabus is a new collection with teacherId, subjectId, gradeBand, revision and bounded ordered JSON topics; lesson links reference existing IDs without changing Lesson/Version/Assignment/Progress/Asset records. No backfill is necessary. Apply `db:generate` and `db:push` only against a verified development database (automated tests use disposable replicas). Never reset or push the production database. Roll back application code while retaining additive fields/collection; do not delete lesson/source/history records. Existing non-primary grades remain unchanged and require explicit teacher selection when linking incompatible syllabus material.

Later scheme-of-work import can reuse private document validation/extraction to produce a teacher-reviewed topic proposal. Extraction, paid authorization, topic matching and review UX require a separate approved design; no importer is implemented here.

## Verification and report

### Implemented

- Teacher home has a default initial avatar, editable name/designation/teaching subjects, New lesson and Overview/Materials/Classes. Totals count all active authorized classrooms, non-archived lessons and distinct active enrolled pupils; a 51-lesson fixture verifies totals are not a 50-record page count. Classes reuses the current classroom/progress experience.
- Materials shows private drafts and published lessons as compact cards with subject, class level, source types, status, open/edit/delete actions, server-side title search and subject/grade filters. Subject and classroom selectors used by the new workflow retrieve every authorized page. Subject management remains inside Materials.
- Creation combines inline subject selection/creation, title, grade, written text, multiple uploads and the existing recorder. Modes stay mounted, written fields survive tab reload and switching modes retains staged sources. Saving creates a private draft and uploads originals, without preparation/publication. Recoverable upload failures keep completed uploads and reuse the draft on retry; the saved draft ID is account-scoped tab state. Staged file/recording blobs cannot survive reload; the page warns before unload. Progress is visible. Recorder controls cannot accidentally submit the enclosing form; saving while a recording is pending produces an actionable error.
- Preparation no longer requires a classroom. Source correction, explicit source review, generation, question approval/rejection, warnings, immutable versions and stale revision checks remain. Classroom selection happens at publication; the existing Share action reuses reviewed material in additional classrooms without another paid job. Publication remains explicit. Known incompatible Primary 1–6 classroom levels are rejected server-side by both assignment paths; historical age-band records are not reinterpreted.
- Optional syllabus planning lives in Materials. Teachers create a subject/grade plan, add/rename/reorder topics, attach compatible owned lessons, unlink/remove topics or delete a plan while keeping lessons and historical assignments. Save topics persists the order; Create lesson from topic prefills subject/grade/title and links the saved lesson. Ownership, compatibility, duplicate topic IDs, topic limits and optimistic revisions are checked server-side.
- Pupil lists show teacher identity/default avatar and sort only enrolled, active assignments by teacher/subject and available syllabus order before pagination. Planned titles and unpublished topics are not serialized. Lesson detail shows teacher identity too. Existing readers, private media, listening positions, tutor sessions, Learn/Practice and teacher progress remain in their existing components/controllers.

### Key files

| Area                            | Files                                                                                                                       |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Workspace/profile               | `client/src/components/features/teacher-home.tsx`, `server/controller/dashboard.ts`                                         |
| Library and pupil discovery     | `client/src/components/features/lessons.tsx`, `server/controller/lesson.ts`                                                 |
| Creation/review/publication     | `client/src/components/features/lesson-workflow.tsx`, `client/src/components/Recorder.tsx`, `server/controller/workflow.ts` |
| Syllabus                        | `client/src/components/features/syllabus.tsx`, `server/controller/syllabus.ts`, `server/model/schema.prisma`                |
| Routing/authentication boundary | `client/src/components/App.tsx`, `server/src/app.ts`, existing session/origin/CSRF middleware                               |
| Regression coverage             | `server/tests/workflow.test.ts`, `e2e/upload-entry.spec.ts`, updated existing browser journeys                              |

### Actual verification (10 December 2026)

- `npm.cmd test`: **79 passed across 13 files**. The extended workflow file then passed **5/5** again after adding explicit grade-mismatch assertions. Tests use disposable real MongoDB replica sets, original API publication/assignment records and fake providers. New coverage includes no-classroom drafts/preparation, no automatic job/version/assignment on save, private media isolation, syllabus ownership/compatibility/CSRF/stale revisions/reordering/removal, exact totals beyond pagination and pupil ordering without planned-topic disclosure.
- Full Chromium suite with `E2E_REUSE_SERVERS=true`: **9 passed**, exit code 0. It covers existing enrollment/revocation, original audio upload/recording and independent resume, processing/manual approval, private PDF/Word/text/image readers, tutor checks/retry/restoration, both new creation/syllabus journeys, reviewed publication/reuse/progress, and invitation handoff. Following the final compact library refinement, the two creation/syllabus/combined-source journeys passed again (**2/2**), including keyboard tab/Enter interaction, mobile overflow assertions and interrupted second-upload recovery with one draft/two retained sources.
- The complete guided preparation/publication/pupil/progress/classroom-reuse journey was rerun after the final changes and passed again (**1/1**). Screenshots in this report come from those final targeted runs.
- `npm.cmd run build`: passed (client/server TypeScript and Vite production bundle). `npm.cmd run lint`: passed. `node node_modules/typescript/bin/tsc -p tsconfig.test.json`: passed. Prisma client generation and Prisma formatting passed. Prisma schema synchronization occurred only in disposable test databases; no configured application or production database was migrated.
- `npm.cmd run format:check`: **fails on four unchanged input/baseline files**: `client/src/App.test.tsx`, `client/src/components/features/classroom.tsx`, `server/tests/ai-controls.test.ts`, and the user-provided `LEARN_TEACHER_LED_REDESIGN.md`. Changed implementation/test files are formatted. Unrelated source and the supplied specification were left unchanged.
- The existing Windows runner-owned server shutdown hang reproduced after browser assertions. `playwright.config.ts` now supports opting into externally managed test servers; the clean full run reused independently started disposable servers. For that workaround, start `node --import tsx scripts/e2e-server.ts` and the configured Vite test server on ports 3002/5174, then set `$env:E2E_REUSE_SERVERS='true'` before running Playwright. Normal runs still manage their own servers by default. No production port, database, setting or provider was changed.
- Existing `ai-controls.test.ts` verifies guests and ordinary accounts cannot invoke paid routes or obtain entitlement from registration input. The allowlist/provider spending gates remain in place. Routine tests made no paid calls.

### Screenshots and review

These are synthetic account screenshots from Chromium, inspected at 390px and 1280px; they are not device or live-school verification.

| Screen            | Mobile                                                     | Desktop                                                      |
| ----------------- | ---------------------------------------------------------- | ------------------------------------------------------------ |
| Teacher home      | [390px](screenshots/teacher-led/redesign-home-390.png)     | [1280px](screenshots/teacher-led/redesign-home-1280.png)     |
| Personal library  | [390px](screenshots/teacher-led/redesign-library-390.png)  | [1280px](screenshots/teacher-led/redesign-library-1280.png)  |
| Create lesson     | [390px](screenshots/teacher-led/redesign-create-390.png)   | [1280px](screenshots/teacher-led/redesign-create-1280.png)   |
| Optional syllabus | [390px](screenshots/teacher-led/redesign-syllabus-390.png) | [1280px](screenshots/teacher-led/redesign-syllabus-1280.png) |
| Pupil dashboard   | [390px](screenshots/teacher-led/workflow-pupil-390.png)    | [1280px](screenshots/teacher-led/workflow-pupil-1280.png)    |

For manual review, use a verified development database and synthetic/adult accounts. Open `/teacher`, edit the profile, create a written lesson with no classroom, inspect Materials after reload, plan/link/reorder syllabus topics, then create classrooms through Classes and exercise explicit preparation/review/publication. Share the same approved lesson with a second classroom and verify pupil discovery and the unchanged processing job count. Do not enable paid AI for this review without separate authorization; the disposable browser harness supplies mocked providers.

### Limits and deferred decisions

Startup/error follow-up: the local 502 was reproduced with the frontend running but no API on port 3001 and no MongoDB on port 27017. Existing local MongoDB data was reopened without reset, stale workspace development processes were stopped, and the API/frontend were restarted on 3001/5173. A real Chromium check opened the teacher workspace, Materials and Create lesson without 5xx responses. The API was started with live AI disabled for this local check; the environment file and production settings were not changed. Services were left running for review. Gateway/server failures now display “An error occurred. Please try again.”; validation uses readable field labels, upload errors share the same handler, and notices disappear after five seconds without a Dismiss button. Startup diagnostics stay in the terminal. Full API/component verification passed 96 tests across 15 files; the final message/timer checks passed 17 tests, and build, lint and test TypeScript checks passed. Browser regression expectations were updated for the new wording; the full nine-journey suite was not repeated for this follow-up.

- No deployment or push occurred. Production review/testing and approval remain required.
- Local private files on Render Free still have unresolved persistence. No S3 integration or durable photo upload is claimed; profiles use default avatars. Media must be backed up with its database. This remains a deployment decision, not a redesign migration.
- Older grade strings stay unchanged. Primary aliases `P3`/`Primary3` are normalized only when unambiguous for linking/prefill/comparison; age ranges/classroom names are not guessed. The library's All class levels view keeps legacy lessons accessible. Older assignment records are not rewritten.
- Pupil syllabus ordering is computed across the pupil's authorized assignments before returning a page; large-enrollment query optimization is deferred. Existing pupil subject/class filters remain page-local; totals are never derived from them. Topic editing uses an explicit Save topics; save edits before following lesson links.
- Unsaved browser blobs cannot survive refresh; saved draft/materials remain in the library. An ambiguous network failure before the client receives a successful draft/upload response still requires checking the saved library, rather than assuming exactly-once delivery.
- Automatic scheme-of-work import, ordinary photo storage, caricatures, terms/weeks/curriculum/reporting and Phase 4B–7 features remain deferred. No new framework, service, agent or dependency was added.
- Dependency vulnerabilities, Atlas network restrictions and credential rotation remain unverified and outside this redesign. Real-child readiness, physical devices, live AI quality/cost/latency and production behavior were not tested. Existing privacy/safeguarding, provider and storage deployment prerequisites remain unresolved; no educational mastery/official grading claims were added.
