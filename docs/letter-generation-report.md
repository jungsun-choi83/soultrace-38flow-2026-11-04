# AI Letter generation: investigation report

> Outdated for memory letters: this describes the prompts before 24 December 2026. Both pet profile migrations have since been applied. See `docs/ai-letter-v2.md` for the current design.

Date: 24 December 2026. Branch: `feature/frontend-redesign`, including uncommitted work. No code, prompt, database or interface was changed. No letter was generated for this report.

The actual prompts, built for 12 invented examples, are in [letter-generation-prompts.md](letter-generation-prompts.md).

## 1. Conclusion

The weak letters come mainly from **missing pet information** combined with **prompts that contradict each other when information is scarce**. Fallback text is not a cause, because no fallback letter exists. The new model may contribute, but the evidence is too thin to say how much.

| Cause | Confidence | Evidence |
|---|---|---|
| Missing data | High | Three "Get to Know Your Pet" columns do not exist in the live database, so saving that screen should fail. Only 3 of 204 pets have any saved personality or favourites. |
| Prompt construction | High | The memory letter includes about 1,000 words of questionnaire rules that conflict with its own rules. |
| Model change | Unknown | Only two letters appear to have been written since the change. |
| Fallback logic | Ruled out | A failure shows an error message, never a substitute letter. |

## 2. The two letter flows

| | Memory letter (redesign) | Questionnaire letter (older) |
|---|---|---|
| Opens when | Pet-first setting is on and the link has no partner or service channel | Partner link, service channel, or setting off |
| Screen | `components/memory-letter-composer.tsx` | `components/soul-trace-flow.tsx` |
| Main input | Saved pet profile and selected memories | 5 living or 7 memorial questions |
| Recipient (Mom, Dad, name) | Not asked, not sent | Asked and sent |
| AI requests | One | Two when streaming: letter, then personality |

### From input to displayed letter (memory letter)

1. The composer collects memories (up to 10), photos (up to 5), tone and an optional message.
2. `components/use-memory-letter.ts` posts version 2 to `/api/generate-letter`.
3. The server checks the account, pet and life status, then loads the pet's profile row and the selected memories.
4. It builds a system prompt (`memoryLetterSystem`) and a user prompt (tone block, then a JSON block of facts). Photos follow as images.
5. `gpt-6-luna` returns the letter, closing line and three personality fields as JSON.
6. The server checks the shape, closing-line length and language. It may make one language-correction request.
7. The letter is saved, and `/letter-result` shows it with "From. (pet name)" added underneath.

If the system is busy, the request waits in a queue and follows the same steps later.

## 3. What reaches the model

| Information | Memory letter | Questionnaire letter |
|---|---|---|
| Pet name, species, birthday, adoption date | Yes | Yes, when a saved pet is linked |
| Personality and favourites | Yes, as one "Saved traits" line; favourites are not labelled | Same |
| Walking habits, special behaviours, family stories | Code sends them, but the live database has no such columns | Never loaded |
| Selected memories | Title, story, place, date, photo count | Not available |
| Photos | Only those ticked | No |
| Owner's message | Yes, up to 2,000 characters | Memorial question 7 only |
| Gender, recipient, years together | No | Yes |
| Occasion | No field; only if typed in the message | No field |
| Today's date or season | No | No |
| Tone | One of three | One of three, sent twice (tone block and answers) |
| Length | Always "normal", 15–20 lines | Short or normal |
| Language | Korean or English | Korean or English |

The memorial tone "Seasonal greetings" is told to mention only seasons found in the material. Because today's date is not sent, it usually has no season to use.

## 4. Missing or partial information

**Get to Know Your Pet.** The screen saves all five answers in one request. The live database lacks `walking_habits`, `special_behaviors` and `family_stories`, so the database should reject the whole update, including personality and favourites. The code then shows "could not be saved". This follows from the code and the missing columns; I did not attempt a save. The columns are defined in `supabase/migration_pet_walking_habits.sql` and `supabase/migration_pet_profile_preferences.sql`.

**Memory letter.** Empty fields are left out of the facts. The model is not told which facts are missing or how to handle that, beyond "a name alone is enough for a brief, tender letter".

**Questionnaire letter.** Required questions must be answered. A blank optional answer is still sent as a question with an empty answer, and the model is told to skip it.

**With only a name**, the memory letter receives these instructions together:

- "A name alone is enough for a brief, tender letter."
- "Aim for about 15-20 visually readable lines."
- "Every paragraph needs at least one concrete action, sensory cue, habit, shared scene, or relationship-specific expression."
- "The final 25-30% of the letter must contain at least one specific questionnaire-derived detail."
- "Could this exact line be sent to 10,000 other pet owners? If yes, rewrite it with a supplied personal detail."
- "Do not invent love, longing, comfort, grief, or affection unless supported by the guardian's answers." (memorial, Gentle comfort)

These cannot all be met. The likely results are a flat letter, an invented detail, or a letter that talks about what it does not know. Nothing forbids that last one: the rules ban mentioning AI or prompts, but not phrases such as "I don't remember".

## 5. Living and memorial differences

| | Living | Memorial |
|---|---|---|
| Role | A pet who is alive, writing today | "A letter recalling how this pet lived… not a message from a pet speaking from somewhere now" |
| Tense | Present, with past memories | Past |
| Forbidden | Death, goodbye, heaven, rainbow bridge | Heaven or reunion as fact, waiting, asking to be remembered |
| Closing | Life ahead, tied to a habit | Memory, what the pet enjoyed, one memorable line, pet's name |

The separation is strong and should be kept. The memorial rules go further: they limit first-person feeling so much that little warmth is left when information is thin.

## 6. Rewrite and Edit

- **Rewrite** reopens the composer with the previous choices. The model is never told that this is a rewrite, and never sees the earlier letter.
- **Rewriting within 10 minutes with nothing changed returns the same letter**, because identical requests reuse the stored result (`AI_SUCCESS_REUSE_SECONDS = 600`). To an owner this looks as if Rewrite does nothing.
- **Edit** changes the saved letter text only. It makes no AI request and does not influence later letters. The closing line cannot be edited.
- **Changing language** on a new questionnaire letter writes a different letter from the answers; it is not a translation.

## 7. Effect of the model change

Counts were taken from stored results without displaying any letter text.

| | Letters | Median words | Contains a banned phrase | Pet's name at the end |
|---|---|---|---|---|
| Questionnaire, English (`gpt-4o`) | 41 | 145 | 7 | 9 |
| Questionnaire, Korean (`gpt-4o`) | 26 | 72 | 4 | 4 |
| Memory letter, English (`gpt-6-luna`) | 2 | 77.5 | 0 | 2 |

- **Which model:** the model is not recorded with each letter. The two memory letters were saved about 45 minutes after the code changed, so `gpt-6-luna` is inferred.
- **Not a fair comparison:** the two groups differ in flow, prompt and information as well as model.
- **Instruction following:** both new letters end with the pet's name, as the memorial rules ask. The page then adds "From. (pet name)", so the name appears twice.
- **Formatting:** both passed every format check. No Korean letter has been made with the new model here.
- **Emotional quality:** not judged. Both letters belong to an account other than the owner address I was given, so I did not read them. The shorter one (52 words) used one memory and no photo. It matched a search for phrases such as "I don't know", and 3 of its 7 sentences were negative. That fits section 4 but does not prove it.
- **Settings changed with the model:** reasoning is off, and `frequency_penalty` was removed.

## 8. Does the system meet the goal?

| Goal | Assessment |
|---|---|
| Natural, in the pet's voice | Partly. Voice rules are detailed, but very long: about 1,400–1,560 words of English system prompt for a memory letter, with 50 or more prohibitions. |
| Emotionally meaningful | Not reliably. It depends on details most pets do not have, and feelings are restricted when details are missing. |
| No invented memories | Strong instructions, but nothing checks the finished letter. |
| Does not expose AI limits | Partly. AI terms are banned; admitting missing information is not. |
| Consistent | No. Results depend heavily on how much was saved. |

## 9. Root causes, by priority

1. **Profile answers cannot be stored.** Missing database columns; the save fails as a whole.
2. **The memory letter reuses questionnaire rules** (`lib/memory-letter-server.ts`, `lib/letter-voice.ts`). They mention the survey or answers about 20 times. They also refer to Mom/Dad, while the memory rules say never to assume a recipient.
3. **There is no plan for sparse information.** The same length and detail rules apply to a full profile and a bare name.
4. **A hidden Korean limit.** Closing lines over 24 characters are rejected (`lib/generated-letter.ts`), but no prompt states this. The whole letter then fails.
5. **Unlabelled or missing context.** Favourites have no label; date, occasion and recipient are absent.
6. **Unused output can fail a letter.** The memory letter requires a personality type and summary that its result page never shows. If either is empty, the letter is rejected.
7. **Rewrite has no awareness** of the earlier letter and can return it unchanged.
8. **No record of model or prompt version**, which makes quality problems hard to trace.

## 10. Recommended improvements

| Order | Change | Files |
|---|---|---|
| 1 | Review and apply the two profile migrations, then confirm the screen saves | `supabase/migration_pet_walking_habits.sql`, `supabase/migration_pet_profile_preferences.sql` |
| 2 | Give memory letters their own short voice rules, with no survey or Mom/Dad wording | `lib/memory-letter-server.ts`, `lib/letter-voice.ts` |
| 3 | Set length and detail rules by how much information exists. For a bare name: 4–6 warm lines, no invented scene, and never mention what is missing | `lib/memory-letter-server.ts`, `lib/survey.ts` |
| 4 | Allow simple affection in both modes without treating it as an invented fact | `lib/letter-voice.ts`, `lib/survey.ts` |
| 5 | State the 24-character limit, and retry the closing line instead of failing the letter | `lib/memory-letter-server.ts`, `app/api/generate-letter/route.ts` |
| 6 | Label favourites; send today's date and an optional recipient or occasion | `lib/pet-letter-context.ts`, `app/api/generate-letter/route.ts` |
| 7 | Make Rewrite always produce a new letter and tell the model to take a different angle | `components/use-memory-letter.ts`, `lib/memory-letter.ts` |
| 8 | Stop requiring personality fields for memory letters; remove the pet's name from the closing rule | `app/api/generate-letter/route.ts`, `lib/letter-voice.ts` |
| 9 | Record the model and prompt version with each letter | `app/api/generate-letter/route.ts` |

Recipient and occasion choices would need a small interface change, so they need a separate decision.

Before changing prompts, compare the current and proposed versions on the invented examples, with `gpt-4o` and `gpt-6-luna`. `gpt-4o` is available only until 14 January 2027.

## 11. Limits of this investigation

- No letters were generated, so statements about likely output are predictions from the prompts.
- Two new-model letters are too few to judge quality.
- Counts describe the database configured in `.env.local`.
- The phrase counts use simple text searches and can miss or misread wording.
