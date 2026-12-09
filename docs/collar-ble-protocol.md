# Soul Trace ⇄ Collar communication contract (PROVISIONAL)

Status: **proposal, not confirmed by hardware.** No collar firmware, GATT layout or
Bluetooth specification existed when this was written. The only confirmed fact is the
board: **Seeed XIAO BLE nRF52840 Sense** (`docs/SOULTRACE_CONSUMER_REWORK_SPEC.md` §5).

Everything marked **[TO CONFIRM]** must be agreed with the hardware engineer. Until the
GATT UUIDs are confirmed, `COLLAR_BLE_PROFILE` in `lib/collar-protocol.ts` stays `null`
and the app does not offer real Bluetooth at all. The simulated collar keeps working for
development and is never uploaded.

Code that implements this contract:

| Part | File |
| --- | --- |
| Frames, commands, codes, device id format | `lib/collar-protocol.ts` |
| Validation, de-duplication, sequence tracking, walk summary | `lib/collar-activity.ts` |
| Web Bluetooth transport, platform detection, reconnects | `lib/collar-web-bluetooth.ts` |
| Simulated transport (development only) | `lib/collar-transport.ts` |
| Sync pass (read → upload → acknowledge) | `lib/collar-sync.ts` |
| Server storage and rules | `supabase/migration_collar_activity.sql` |

## 1. Device identification

* **Hardware id**: 8 bytes, sent as 16 lowercase hex characters (e.g. `a1b2c3d4e5f60718`).
  Proposed source: the nRF52840 FICR `DEVICEADDR` / `DEVICEID`. **[TO CONFIRM]** source,
  stability across firmware updates and factory resets, uniqueness.
* Read from the **device info** frame (0x30) on connect; never from the advertised name
  (names can change and are not unique).
* Web Bluetooth's own `device.id` is per-browser and random, so it is **not** used as the
  collar's identity.
* **Pairing** links one hardware id with one living pet, by the pet's owner, in the app
  (`pair_collar_device`). One active pet per collar and one active collar per pet.

## 2. Bluetooth services and characteristics

| Role | UUID | Properties | Frame |
| --- | --- | --- | --- |
| Primary service | **[TO CONFIRM]** 128-bit custom | — | — |
| Device info | **[TO CONFIRM]** | read | 0x30 |
| Status | **[TO CONFIRM]** | read, notify | 0x20 |
| Data | **[TO CONFIRM]** | notify | 0x10, 0x40, 0x41 |
| Control | **[TO CONFIRM]** | write with response | commands 0x01–0x05 |
| Battery service (standard 0x180F / 0x2A19) | standard | read, notify | optional **[TO CONFIRM]** whether exposed |

* The browser's device chooser filters on the primary service UUID (and optionally an
  advertised name prefix **[TO CONFIRM]**). The service UUID **must be advertised**.
* All custom frames fit in **20 bytes**, so they work with the default ATT MTU (23) without
  MTU negotiation. **[TO CONFIRM]** whether a larger MTU and batching several records per
  notification are wanted.
* Security: **[TO CONFIRM]** whether the firmware requires bonding/encryption (LE Secure
  Connections). Web Bluetooth supports the OS pairing prompt but not custom passkey UIs.

## 3. Frames (little-endian)

### 0x10 Activity record (collar → app, notify, 19 bytes)

| Offset | Size | Field |
| --- | --- | --- |
| 0 | 1 | `0x10` |
| 1 | 1 | activity class: 0 unknown, 1 walking, 2 stroller, 3 still (unknown codes → unknown) |
| 2 | 4 | boot id (u32) |
| 6 | 4 | sequence number (u32) |
| 10 | 4 | start time, Unix seconds UTC (u32) |
| 14 | 2 | duration seconds (u16), 1–3600 |
| 16 | 2 | step count (u16), `0xFFFF` = not measured |
| 18 | 1 | confidence 0–100, `0xFF` = none |

### 0x20 Status (collar → app, read + notify, 19 bytes)

| Offset | Size | Field |
| --- | --- | --- |
| 0 | 1 | `0x20` |
| 1 | 1 | battery % (0–100), `0xFF` = unknown |
| 2 | 1 | flags: bit 0 charging, bit 1 clock set |
| 3 | 4 | boot id |
| 7 | 4 | oldest stored seq, `0xFFFFFFFF` = none |
| 11 | 4 | newest stored seq, `0xFFFFFFFF` = none |
| 15 | 4 | collar clock, Unix seconds |

### 0x30 Device info (read, 13 bytes)

`0x30`, protocol version (u8), hardware id (8 bytes), firmware major, minor, patch (u8 each).

### 0x40 Command result (notify, 5 bytes)

`0x40`, command code, result (0 ok, 1 unsupported, 2 invalid, 3 busy, 4 storage error),
value (u16: for write-config, the applied config version).

### 0x41 End of records (notify, 9 bytes)

`0x41`, boot id (u32), last seq sent (u32, `0xFFFFFFFF` = none). Marks a complete transfer.

## 4. Commands (app → collar, write with response on Control)

| Code | Bytes | Meaning | Reply |
| --- | --- | --- | --- |
| 0x01 set time | `01` + u32 Unix seconds | Sets the collar clock on every connect | 0x40 |
| 0x02 request records | `02` + u32 boot id + u32 from seq | Stream records ≥ from seq | 0x40, then 0x10…, then 0x41 |
| 0x03 acknowledge | `03` + u32 boot id + u32 through seq | Collar may delete records ≤ through seq | 0x40 |
| 0x04 write config | `04` + u16 version + face, top, bottom, brightness, wake (u8 each) | Screen settings from Collar Studio | 0x40 with value = version |
| 0x05 get status | `05` | Refresh status | 0x40, then status notify |

Config codes (PROVISIONAL, `CONFIG_CODES`): face video 0, steps 1, ring 2, minimal 3, photo 4;
metric name 0, steps 1, elapsed 2, distance 3, battery 4, heart 5, none 6; wake tap 0,
raise 1, always 2. The app shows "applied" only after the 0x40 reply carries the same version.
Photos/animation assets are **not** in this contract **[TO CONFIRM]** format and transfer.

Timeouts used by the app: command reply 5 s; a record transfer with 8 s of silence counts
as interrupted.

## 5. Timestamps and sequence numbers

* The collar has no confirmed real-time clock. The app sends **set time** on every
  connection **[TO CONFIRM]** clock source, drift and whether time survives sleep/reboot.
* Records with a start time before 2024-01-01 are rejected as "clock not set", more than
  5 minutes in the future as clock drift, older than 30 days as stale.
* **Boot id**: random or incrementing u32 that changes whenever the collar restarts or its
  sequence counter resets. **Sequence numbers** start at 0 per boot and increase by 1 per
  record with no reuse. A record is unique by (hardware id, boot id, seq).
* Records are written continuously while worn, including `still` and `unknown`, as fixed
  intervals **[TO CONFIRM]** interval length (the app accepts 1 s to 1 h; the simulation
  uses 60 s). Continuous records are what let the app say a walk is fully synced.

## 6. Activity classification

Classes: `walking`, `stroller` (carried in a stroller/bag while moving), `still`, `unknown`.
The classifier runs on the collar (LSM6DS3 IMU on the XIAO Sense) **[TO CONFIRM]**. It has
**not** been validated against real measurements, so the app labels the results as
provisional (`ACTIVITY_CLASSIFICATION_VALIDATED = false`). Flip it only after validation.

Results shown per walk (from stored records only, clipped to the walk's start and end):

* Actual walking = walking seconds
* Stroller movement = stroller seconds
* Total outing = the walk's own duration (Start Walk → End Walk)
* Resting or unclassified = still + unknown (shown only when > 0)

## 7. Data synchronization

1. Connect (user tap) → read device info → subscribe to notifications → set time →
   read status.
2. The app asks the server for this collar's acknowledged position (boot id, acked seq).
3. If the collar's boot id is the same, request records from `acked seq + 1`; otherwise
   from the collar's oldest stored seq.
4. Records are validated (same rules as the server), duplicates dropped, and uploaded in
   batches of at most 500.
5. The server stores new records, ignores ones it already has, links each record to the
   pet's walk that overlaps it, and returns `ack_through_seq`: the highest seq stored with
   **no gap** before it.
6. Only then does the app send **acknowledge** for that seq, so the collar never deletes a
   record the server does not have. If the connection drops at any point, nothing is lost:
   the next sync resumes from the server's position and repeats are ignored.

Sync status per walk:

* **pending**: no collar records for the walk yet.
* **partial**: some records, but the collar has not delivered everything up to the walk's
  end (or the walk is still going).
* **synced**: the walk ended, the collar was paired when it started, and every record up
  to its end has been delivered.

## 8. Battery and connection status

Battery comes from the status frame (or the standard battery service if exposed). The app
shows battery only for a real connected collar, never a guess. After an unexpected
disconnect the app tries to reconnect automatically after 1 s, 3 s and 8 s while the page
is open; then it shows "connection error" and the user can connect again.

## 9. Error handling

* Command results 1–4 are reported to the app as errors; config is then "could not send".
* Malformed frames are ignored. Records failing validation are counted as rejected and are
  not stored; they are still covered by the acknowledged range only if stored, so a
  rejected record leaves a gap and is requested again **[TO CONFIRM]** whether the collar
  should drop records it can never fix (e.g. no clock) after N attempts.
* Server errors: `device_not_paired` (409), `device_in_use` (409), `invalid_device` (400),
  `too_many_records` (413), `collar_unavailable` (503, migration not applied).

## 10. Platform limits (no native app or wrapper)

| Platform | Real Bluetooth | Notes |
| --- | --- | --- |
| Android Chrome / Edge / Samsung Internet | Yes | HTTPS, from a tap, page in foreground |
| Desktop Chrome / Edge | Yes | |
| iPhone / iPad (any browser) | **No** | All iOS browsers use WebKit, which has no Web Bluetooth. Needs a native app (not built; needs approval). |
| Firefox, desktop Safari | No | |
| Background / screen off / app closed | **No** | Web pages cannot sync in the background. The collar keeps records until acknowledged; the next foreground connection sends them. |

## 11. Questions for the hardware engineer

1. Primary service UUID and the four characteristic UUIDs (or your own layout).
2. Advertised name / prefix, and whether the service UUID is in the advertisement.
3. Hardware id source (FICR?) and confirmation it is stable and unique.
4. Bonding/encryption requirements.
5. Preferred MTU and whether several records per notification are wanted.
6. Clock: source, drift, behaviour across sleep and reboot; accept "set time" on connect?
7. Boot id and sequence number behaviour (reset rules, wrap-around).
8. Record interval length and whether records are written continuously while worn.
9. On-collar storage capacity (hours/days of records) and behaviour when full.
10. Activity classes the firmware can produce, how stroller movement is detected, expected
    accuracy, and a plan to validate against labelled real walks.
11. Step count: available and meaningful? (The app does not display steps today.)
12. Battery reporting: custom status frame, standard battery service, or both.
13. Config write: accepted fields, value ranges, and how photo/animation assets will be
    transferred (format, size, chunking).
14. Error codes the firmware can return, and retry expectations.
15. Firmware update path (DFU) and how the protocol version will change.
16. Any message authentication planned. Today the phone relays records and the server
    trusts a signed-in carer of the pet with that collar; records are not signed by the
    collar.
