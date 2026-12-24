# Memory-based AI Letter

Send an authenticated JSON POST to `/api/generate-letter`. This example shows the minimum input. Replace the example ID with the registered pet ID and use the matching life status.

```json
{
  "version": 2,
  "petId": "11111111-1111-4111-8111-111111111111",
  "locale": "ko",
  "mode": "living",
  "tone": "warm",
  "privacyConsent": true
}
```

The optional fields below can be added to the same request.

```json
{
  "memories": [
    {
      "source": "pet_first",
      "entryId": "22222222-2222-4222-8222-222222222222",
      "photoIds": ["33333333-3333-4333-8333-333333333333"]
    }
  ],
  "personalMessage": "오늘은 네 생각이 많이 났어.",
  "stream": true
}
```

- Choose `ko` or `en`, `living` or `memorial`, and `bright`, `calm`, or `warm`. The server sets the length from how much information exists.
- Omit memories or send an empty array for profile-only generation. No other entries are automatically selected. The optional guardian message accepts up to 2,000 characters.
- Select up to 10 entries. Use `pet_first` for timeline entries. Legacy sources are `legacy_text`, `legacy_photo` and `legacy_video`. Videos contribute caption and date only.
- Select up to five photos in total. Use timeline asset IDs or legacy photo IDs belonging to the selected entry. Omitted photo IDs authorize no images. The server checks account, pet, entry and storage location. Missing or inaccessible selections fail the request.
- The default response is JSON. Set `stream` to true for the existing SSE flow. Both use the same letter queue. Jobs contain normalized inputs including the optional message and a context hash. The worker reloads authorized source data and rejects changed context.
- Version 2 creates a new letter without questionnaire rows. The existing required scenery column receives an empty string. Unversioned requests and version 1 retain the questionnaire contract and legacy language reruns.

Selected timeline memories are read through `get_letter_timeline_memory`. Apply `supabase/migration_memory_letter_timeline_read.sql` before releasing this code; without it, requests that select a timeline memory fail.

## Prompt

`lib/memory-letter-prompt.ts` holds the prompts for memory letters only. The questionnaire letter keeps `lib/letter-voice.ts`.

- **Plan.** Code picks one focus and at most one optional background detail. Selected memories come first, then family story, habit, places and favourites. A rewrite moves to the next selected memory, or to the next profile detail when no memory was selected. Only photos of the memories in the letter are sent.
- **Length.** Empty, partial and complete profiles get increasing lengths.
- **Prompt.** One system prompt per language and life status fixes the speaker and reader, the situation, how details may be used, what may be added, the shape and the tone.
- **Closing line.** The model offers three. Code drops any with the pet's name, then prefers one that is not a stock phrase and does not repeat the letter. If none is usable the letter has no closing line. Sign-offs in the body are removed because the page prints "From. name".
- **Season.** Memorial "Seasonal greetings" uses the current season in Korea.

## Screens 16 and 24

The registered-pet entry points are `/living?petId=…` and `/memorial?petId=…`. The saved pet status determines which screen opens. Partner and service-channel questionnaires retain their existing entry path.

| Screen | First option (default) | Second option | Third option |
| --- | --- | --- | --- |
| Living | 다정한 일상 (`calm`) | 따뜻한 위로 (`warm`) | 장난스러운 (`bright`) |
| Memorial | 다정한 위로 (`warm`) | 함께한 감사 (`bright`) | 계절의 안부 (`calm`) |

Selecting a memory includes its text and date. Check individual photos to include them. View All Memories expands the list in place. Draft selections, message, tone, consent and queued job ID are scoped to the account, pet and mode in browser session storage.

## Screens 17 and 25

Results open at `/letter-result?letterId=…` and reload from the signed-in owner's saved submission. Screen 32 links to the same result. Rewrite opens the composer with the session draft and creates a new letter. Each letter the owner asks for has an `attemptId`; retries repeat it, so a retry never creates a second letter. `turn` counts the letters written in this session and moves the focus on. Both fields are optional. Without an `attemptId`, for example from a tab opened before an update, the server uses the ID of the account's latest saved letter, so a rewrite after a saved letter is always a new request. Rewrites count towards the existing limit of 2 letters in 10 minutes and 6 a day, and the composer shows a message when that limit is reached.

Edits update the existing letter body. The existing profile-to-submission trigger mirrors the body into the archive. The draft migration `supabase/drafts/20261223_letter_archive_state.sql` adds the stored tone and archive timestamp. With the migration applied, new version 2 letters appear in Screen 32 after Save to Archive. Existing letters retain their archive visibility. Before the migration, letters use the existing automatic archive behavior and new result tones fall back to the session that generated them.

