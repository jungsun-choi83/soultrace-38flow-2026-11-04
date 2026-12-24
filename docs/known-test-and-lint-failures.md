# Known test and lint failures

Recorded 2026-12-24 on `feature/frontend-redesign` (last commit 4e72669 plus uncommitted work).
These failures were there before the icon, crypto and font optimizations and are the same after them.
Nothing listed here has been fixed. One test that was listed (pet-review-ui, line 19) passes since the My Pets fix and was removed.

## Tests: 93 failing

- 56 also fail in the last commit. 37 fail only with the uncommitted work.
- 59 of the 93 look for an exact piece of code or text (in a source file or in generated output) and do not find it. For each one, someone needs to decide whether the test is out of date or the feature was lost.
- Windows line endings are not the cause: the same number fail with LF endings.

Run them with `npm test`.

### lib/seasonal-polaroid-prompts.test.ts (13)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 248 | fallback memo keeps the pet's voice personal and owner-directed | expected code or text not found | yes |
| 381 | English birthday and Adoption Day fallbacks are affectionate, coherent keepsake notes | expected code or text not found | yes |
| 407 | fallback remains coherent and deterministic across regeneration | value differs | yes |
| 482 | memo system prompt locks the four-line JSON and memorial rules | expected code or text not found | yes |
| 540 | creative brief carries identity, occasion, pet facts, and an optional owner touch | value differs | yes |
| 561 | Church regression: habit and treat are supplied as facts, separate from image details | value differs | yes |
| 583 | Choke regression: the caption request never carries a second detail or the look | expected code or text not found | yes |
| 610 | creative brief is localized and the personal touch follows the same selection in Korean | value differs | yes |
| 768 | memo user data preserves every supplied questionnaire answer | value differs | yes |
| 797 | server generator reuses Visual Memory image fallback and chat safety utilities | expected code or text not found | yes |
| 838 | Choco regression: a line cut after a transitive participle or a determiner plus adjective is incomplete | value differs | yes |
| 880 | Korean completeness allows sentence-final syllables and rejects connective or particle endings | value differs | yes |
| 890 | every fallback and both prompt shape examples satisfy the completeness rule | expected code or text not found | yes |

### lib/polaroid-theme-catalog.test.ts (7)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 175 | Gouache plus a Christmas occasion stays Christmas in image and caption prompts | expected code or text not found | yes |
| 314 | New Year is enabled as an occasion but not registered as a frame theme | value differs | yes |
| 332 | the full 12-occasion catalog is implemented, with Christmas still behind its flag | value differs | yes |
| 365 | Birthday prompts and four-line fallbacks are frame-independent, bilingual, and avoid invented details | value differs | yes |
| 408 | New Year prompts and four-line fallbacks are frame-independent, bilingual, hopeful, and non-Halloween | value differs | yes |
| 448 | the four additional occasions stay frame-independent, personalized, bilingual, and fact-safe | valentine-letter occasion content must not depend on the art style | yes |
| 533 | Adoption Day prompts are frame-independent, bilingual, personalized, and non-Halloween | Error: seasonal_option_not_allowed | yes |

### lib/pet-memory-navigation.test.ts (5)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 7 | My Pets opens a pet profile and keeps profile details separate from the Memories workspace | expected code or text not found | no |
| 27 | the pet Memories route scopes by the selected owner pet and separates Album, Record, and Detail screens | expected code or text not found | yes |
| 66 | all four Memories sections stay available and active across screens without losing an edited record silently | expected code or text not found | yes |
| 85 | the Album uses real month-folder data in an accessible responsive carousel without the monthly progress section | expected code or text not found | yes |
| 142 | photo Record keeps one simple form and resolves EXIF or optional dates before save | expected code or text not found | yes |

### lib/seasonal-polaroid-occasion.test.ts (5)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 6 | reads a persisted Christmas occasion without treating the frame as the occasion | value differs | yes |
| 13 | reads an explicitly selected Halloween occasion | value differs | yes |
| 21 | reads Birthday from the saved generation metadata | value differs | yes |
| 25 | reads New Year from the saved generation metadata | value differs | yes |
| 29 | reads the four newly implemented occasions from saved generation metadata | value differs | yes |

### lib/back-navigation.test.ts (4)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 28 | Family, Walks and Beam information get the existing back arrow | Invite falls back to Family | no |
| 46 | pet-aware fallbacks replace bare /dashboard and /choose backs | expected code or text not found | no |
| 63 | editing a pet returns to its profile; adding a pet still opens the new pet's Home | expected code or text not found | no |
| 75 | Create, Polaroid and Letter logos open the pet's Home and protect unsaved work | expected code or text not found | no |

### lib/family-sharing.test.ts (4)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 338 | shared pets keep their own Home, Memories and My Pets with owner-only controls hidden | expected code or text not found | yes |
| 373 | Settings > Family invites opens the selected pet's family once sharing is available | expected code or text not found | no |
| 387 | screens that know the pet open Settings for that pet | components/living-home.tsx | no |
| 395 | no duplicate family or walk entry points on My Pets and the profile | expected code or text not found | no |

### lib/memories-integration.test.ts (4)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 12 | only pet-memory read failures make the timeline unavailable; Letter and Polaroid fields stay separate | expected code or text not found | no |
| 29 | legacy memories do not offer a Favorites control that cannot be saved | expected code or text not found | yes |
| 35 | the pet Collection shows only favorites, including an actually empty result | expected code or text not found | yes |
| 41 | editable memory details save story text through the owner and pet scoped patch route | expected code or text not found | yes |

### lib/seasonal-polaroid-contract.test.ts (4)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 259 | accepts an art style plus an implemented special-day occasion | value differs | yes |
| 298 | accepts Birthday with all decorative frames | felt-doll should accept Birthday | yes |
| 311 | accepts New Year with all decorative frames | felt-doll should accept New Year | yes |
| 324 | accepts the four newly implemented occasions with all decorative frames | valentine-letter should accept living felt-doll | yes |

### lib/gallery-history.test.ts (3)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 128 | the gallery opens and closes the viewer through history and keeps its place | selection follows the address only | no |
| 151 | the photo folder's back follows `back` (Cancel to the Collar), else the month index | expected code or text not found | no |
| 155 | the Collar opens this pet's Photos marked as its own and chains its steps | expected code or text not found | no |

### lib/polaroid-art-style-pose.test.ts (3)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 44 | felt, gouache, and crayon each carry their own art medium instructions | crayon-diary must state its own render rule | yes |
| 81 | an occasion keeps the chosen medium instead of converting to a photograph | expected code or text not found | yes |
| 129 | no questionnaire question, option, or order was introduced or changed | expected code or text not found | yes |

### lib/seasonal-polaroid-guest-trial.test.ts (3)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 16 | account trial is server authoritative and atomic | expected code or text not found | yes |
| 101 | developer admissions do not reserve or finalize customer guest trials | expected code or text not found | yes |
| 112 | successful idempotent reuse carries remaining allowance without a new reservation | expected code or text not found | yes |

### lib/zip-screens.test.ts (3)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 20 | implemented ZIP screens stay on distinct consumer routes | expected code or text not found | no |
| 41 | 추억 and 내 아이 are no longer the same screen | expected code or text not found | yes |
| 53 | P2 ZIP screens stay planned cards without checkout or grief alerts | expected code or text not found | no |

### lib/auth-navigation.test.ts (2)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 154 | a new account starts the pet onboarding, keeping where it was going | expected code or text not found | no |
| 253 | the signed-in owner's Free Polaroid notice opens this pet's Polaroid, not the guest trial | expected code or text not found | no |

### lib/entry-branch.test.ts (2)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 16 | anonymous choice is session state and never a database write | text that should be gone is present | no |
| 113 | the two homes stay separate from the letter pages | expected code or text not found | no |

### lib/home-memory-preview.test.ts (2)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 54 | Living and Memorial homes keep each pet's memories and do not rebuild a month list on the home | expected code or text not found | no |
| 69 | Home photo-import shortcuts stay on the selected pet | expected code or text not found | no |

### lib/result-actions.test.ts (2)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 36 | offers an accessible result back arrow with a safe fallback | expected code or text not found | no |
| 123 | keeps social follow near the end of the result flow without Kickstarter | value differs | no |

### lib/seasonal-polaroid-pet-integration.test.ts (2)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 33 | year-round Polaroid presents art style and an optional occasion, not legacy scene selections | expected code or text not found | yes |
| 169 | missing or unauthorized memory photos leave the normal picker and blank preview in place | expected code or text not found | yes |

### lib/seasonal-polaroid-questionnaire.test.ts (2)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 15 | the questionnaire keeps its four-step flow and labels Step 3 for the occasion questions | expected code or text not found | no |
| 37 | the photo step has exactly one upload slot and sends only that photo | expected code or text not found | no |

### lib/seasonal-polaroid-queue.test.ts (2)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 119 | Seasonal worker generates from the primary photo only, even for a legacy two-photo job | expected code or text not found | yes |
| 125 | Seasonal worker finishes and stores the image before requesting the caption from it | value differs | no |

### lib/story-tabs.test.ts (2)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 74 | My Pets keeps account management separate from the active pet and preserves the selected pet in profiles | expected code or text not found | no |
| 98 | adding a pet preserves the old selection on cancel and opens the new pet after save | expected code or text not found | no |

### lib/unified-memories.test.ts (2)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 29 | the profile's album, the Memories tab and the homes open the same Memories page | expected code or text not found | no |
| 44 | the Memories page: Keep today's memory, the four folders, the timeline and Together | order: keep, folders, timeline, together | no |

### lib/account-name.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 104 | Settings shows the Name row once available; Family Sharing and joining reuse the name | expected code or text not found | no |

### lib/collar-contact.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 24 | Lost-pet contact opens a pet-scoped screen and remains owner-only | expected code or text not found | no |

### lib/collar-integration.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 516 | screens: Collar hub gets the connection panel; walk history shows only stored results | expected code or text not found | yes |

### lib/collar-isolation.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 219 | every Collar screen tells the provider which account is signed in; sign-out clears the session | expected code or text not found | no |

### lib/collar-notifications.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 115 | panel is fed from the selected Collar provider and has localized empty states | expected code or text not found | yes |

### lib/mood-journal-support.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 43 | Screen 23 submits selected fields and attachments then shows saved journal values | expected code or text not found | no |

### lib/network-failure.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 84 | Memories upload releases saving and shows the retryable error on a dropped connection | text that should be gone is present | yes |

### lib/no-crop-layout.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 57 | storybook pages scroll and do not clip under a fixed phone-height tab bar | expected code or text not found | no |

### lib/persistent-letter-result.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 23 | requires both session owner and the HTTP-only selected submission | expected code or text not found | no |

### lib/pet-first-archive.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 203 | P1 customer home, profile, memories, and settings stay on existing auth and archive routes | expected code or text not found | yes |

### lib/pet-walks.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 94 | walk links keep the selected pet | expected code or text not found | no |

### lib/seasonal-polaroid-ai.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 1 | lib/seasonal-polaroid-ai.test.ts | 'test failed' | yes |

### lib/seasonal-polaroid-api.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 64 | anonymous developer jobs remain preview-only and customer ownership checks stay strict | expected code or text not found | yes |

### lib/seasonal-polaroid-memo.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 35 | memo prompt carries questionnaire data and first-person rules | value differs | yes |

### lib/seasonal-polaroid-save.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 20 | Seasonal result offers Regenerate while Download remains wired | expected code or text not found | no |

### lib/seasonal-worker-image-first.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 1 | lib/seasonal-worker-image-first.test.ts | 'test failed' | yes |

### lib/trial-polaroid-ai.test.ts (1)

| Line | Test | Reason | In last commit |
|---|---|---|---|
| 182 | seasonal polaroid generation still uses only the pet photo | expected code or text not found | yes |

## Lint: 3 errors

All three are the same rule: calling `setState` directly inside an effect, which can cause extra renders.

| File | Line |
|---|---|
| components/collar-studio.tsx | 401 |
| components/collar-studio.tsx | 418 |
| components/home-entry.tsx | 26 |

There are also 59 lint warnings. Run lint with `npx eslint app components lib`.
