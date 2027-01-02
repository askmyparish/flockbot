# Local MCP connector

Flockbot exposes defined Flocknote operations to a local assistant as a stdio
MCP server. The connector ships inside the Flockbot apps for Mac
(`adapters/macos`) and Windows (`adapters/windows`), compiled with Bun from
`adapters/mcp/src/keychain-main.ts`. The apps add it to Claude Desktop, Claude
Code, Codex, Amp, Cursor, Zed and VS Code.

Amp gets its entry through its own `amp mcp add` command, in its user settings
(`~/.config/amp/settings.json`), so the app offers Amp once the `amp`
command-line tool is installed. Those settings apply to threads that run on
the same computer, in the Amp CLI or on a runner there. Threads in Amp orbs run
on other machines and do not see the connector.

Cursor, Zed and VS Code have no command for this, so the connector edits their
settings files: `mcpServers` in `~/.cursor/mcp.json`, `context_servers` in Zed's
`settings.json` (`~/.config/zed/` on a Mac, `%APPDATA%\Zed\` on Windows), and
`mcpServers` in Copilot's own `mcp-config.json` (`$COPILOT_HOME`, or
`~/.copilot/`) for VS Code. VS Code's Copilot sessions read that file directly;
its profile `mcp.json` belongs to the Local harness that VS Code is retiring in
February 2027, so Flockbot leaves it alone. The Copilot CLI reads the same file.
It changes only the text of its own `flockbot` entry, so comments and layout stay
as written, and it leaves a file unchanged when it can't check the result.
Cursor reads its file as it starts; Zed applies a change right away, and VS
Code's Copilot picks it up in its next session.

Staff sign in in the app. The password goes only to Flocknote and is not saved.
Every later request uses plain HTTP with the resulting session cookies, which
are kept in the macOS Keychain or the Windows Credential Manager. There is no
browser automation, screenshot, cookie export or password storage. Emailed
sign-in codes are not supported.

## Tools

| Tool | Behavior |
| --- | --- |
| `status` | Report the signed-in parish, saved readiness or pending/required setup, and the running connector version, without a live request |
| `connect` | Open the Flockbot app to sign in to a parish subdomain |
| `groups` | Return group identifiers, names and Everyone status; optional `refresh` |
| `subscriber_count` | Fetch a current count without member records |
| `find_members` | Search active members for bounded identities, or use explicit advanced count/member-page modes with validated criteria |
| `member_filters` | Discover supported member-filter fields and choices in a selected group, without member records |
| `member` | Read one identified member's identity and explicitly selected stored email/mobile phone with status |
| `member_groups` | List a chosen member's explicit group subscriptions with bounded output and visibility limits |
| `member_communication_status` | Read one member/group's email/SMS preferences and contact warnings without promising delivery |
| `member_latest_email_status` | Check recorded engagement on the group's latest distinct sent email; unsupported cases remain unknown |
| `email_analytics` | Read aggregate tracking categories for an explicit email ID or the latest group email without recipient records |
| `email_recipients` | Read one bounded opened/unopened category page for an explicit email, with addresses only on request |
| `group_notes` | Discover note IDs and titles on one bounded group page, with explicit continuation and unknown channel metadata |
| `find_notes` | Find note summaries by parish-wide keyword search, without confusing broad hit counts with note totals |
| `note` | Read one identified email/SMS note as bounded Markdown, with explicit unavailable/partial results |
| `create_email_draft` | Create a text or basic-HTML email draft for one explicit group, then verify its persisted content and unscheduled state |
| `duplicate_email_draft` | Copy one published email into a verified unscheduled draft with its original ordinary groups and content |
| `group_members` | List a named group's subscribed members in bounded pages, with names by default |
| `is_member` | Check one chosen member/group relationship as `member`, `not_member`, or `unknown` |
| `add_member` | Add once by `groupId` or case-insensitive unique `groupName`; return only success |

The MCP server publishes input schemas and workflow instructions. It offers no raw
HTTP, arbitrary URL, script evaluation or credential tool.
`note`, `find_notes`, `group_notes` and successful `create_email_draft` and
`duplicate_email_draft` results
include a parish-scoped `url` without an additional request. Unavailable note
reads and group-list rows with unestablished non-published identities return
`url: null`. Links do not establish publication, delivery, public
access or editing permission; Flocknote applies the viewer's access and note status.
Membership writes are never automatically repeated. A failure after possible
submission reports `outcome: unknown`; check Flocknote before deciding to
resubmit.

Ordinary operations trust the saved session and make no preliminary authentication
request. Status reports saved readiness without a network request; `ready` means
sign-in previously completed, rather than a fresh live check. When a group name is
known, pass it directly to the addition tool; only missing or ambiguous names need
a separate group-list request. Discovery is cached for 60 seconds per connection;
`groups({refresh: true})` bypasses that cache. Modern discovery overlaps
its independent navigation/metadata reads and drains both before releasing
coordination, including on failure. Counts are always fresh. A warm addition by
known ID or cached group name makes only its membership POST; cached group
discovery makes no HTTP request. Reconnect, session replacement, forgetting and
operation errors clear discovery. A cached group does not guarantee current
permission; Flocknote still authorizes the membership POST.

An actual HTTP 401/403, redirect, explicit `authorized: false`, or unexpected HTML
where a domain response is required can indicate expired authentication. Only
after such a failure does the connector make one `user/userData` request to
distinguish confirmed expiry from permission or response errors. Confirmed expiry
pauses the connection for manual sign-in. An inconclusive check preserves the
original error and readiness. Business rejections, malformed JSON/domain values,
network failures and timeouts do not trigger an authentication probe. No failed
operation is automatically replayed, including a POST rejected for auth reasons;
its write outcome remains unknown after possible submission.

Without `mode`, member search accepts `searchTerm`, optional `groupId` or `groupName`, optional
`fields` (`email`, `mobilePhone`, `joinedOn`), and `limit` (1–50; default 50). Omitting a group
uses the dynamically discovered Everyone group; a parish without Everyone needs
an explicit group. A known ID skips discovery, and a group name requires a unique
case-insensitive match. The connector reads the group's general-search filter
definition before submitting the observed active-member query, without assuming
a permanent filter ID.

Results include `members`, upstream `resultCount`, `returnedCount`, `complete`,
and the selected `groupId`. Completeness covers that group's active-member query;
it does not establish coverage of inactive members or records the login cannot
see. Server omissions or the requested limit make the result incomplete. Only
complete results with one exact full-name match (ignoring case and repeated
whitespace), or one exact stored email match when `email` is selected (ignoring
case), include `exactMatchUserId`. Email queries must select `email` to establish
that match. Assistants may continue the requested
lookup with that identifier; duplicate, similar or incomplete matches require
clarification. Empty results are scoped to the query, not proof that a person
has no parish record.

`member_filters` discovers the currently available criteria without running a
member search. Supply `groupId` or a unique `groupName`, or omit both to discover
Everyone. Without `fieldId`, it returns at most 50 `fields`; with a returned
`fieldId`, it returns that `field` and at most 50 `choices`. Both forms return
`groupId`, `offset`, `total`, `hasMore` and `nextOffset`. Pass `nextOffset` back
with the same group and field to continue. An offset at the total is an empty
terminal page; negative, fractional or beyond-total offsets fail.

Descriptors contain stable builtin IDs or opaque custom IDs bound to the
network field and select-list type metadata. They report operator availability,
native negation and known missing-value behavior. Repeated native filter IDs
do not merge custom fields. Choice IDs identify values only within the selected
field; duplicate labels remain distinct. Labels are bounded untrusted text, not
instructions. Labels with markup, controls, web URLs or more than 256 characters
make the field unavailable (`unsafe_label`), never silently truncated; requesting
it reports `search_filter_label` without echoing the unsafe value.
`includeInactive` describes the login's capability, not a request to include
inactive people. Catalog visibility does not grant permissions. Each call reads
the current catalog; changing choices can change subsequent pages.

Only name, email, phone, ordinary-group membership, group subscription dates,
email/phone update dates and Personal Info select-list criteria are described.
Specialized categories are omitted. Contact-update date predicates exclude missing
contacts and do not support negation. Missing phone numbers are not unverified phones; other
uncharacterized missing-value behavior is reported as `native_unknown`.
Unavailable requested fields, including unverified permission requirements, fail
with refresh guidance. An explicit upstream access denial remains
`permission_denied`; malformed definitions remain `invalid_response`. Missing
group identity, contact-view or capability flags fail closed rather than guessing
scope or treating an unknown capability as false. Native member rows,
contact values, HTML/assets and permission dictionaries are discarded before
catalog IPC and MCP results. Existing request caps and deadlines still apply.
Simple lookups continue directly without a preliminary catalog-tool call.

### Advanced member counts

Use `find_members` with `mode: "count"` and a nonempty `searchTerm`, `criteria`,
or both. A term combines with criteria using AND. Counts return only `mode`,
`groupId`, `includeInactive`, `resultCount` and `criteriaSummary`; they never
return member rows, contacts, continuation or `exactMatchUserId`. Count mode
rejects `fields`, `limit` and `continuation`.

Criteria have the form `{ "any": [{ "all": [predicate] }] }`: OR of 1–8
nonempty AND branches, with at most 20 predicate occurrences. Each predicate
has `fieldId`, `operator`, optional `value` and `negated` (default false).
Use current `member_filters` IDs and choices; unavailable operators, stale choices
or unsupported negation fail rather than dropping a condition. Unknown keys,
wrong value types, empty/overlong text, controls and invalid calendar dates fail
before filtering. The shared model rejects normalized input above 16 KiB with
`request_not_sent` / `request_too_large`, before any Flocknote request.

For example, count people with no phone **or** an unverified phone:

```json
{
  "mode": "count",
  "criteria": {
    "any": [
      { "all": [{ "fieldId": "phone", "operator": "exists", "negated": true }] },
      { "all": [{ "fieldId": "phone", "operator": "verified", "negated": true }] }
    ]
  }
}
```

Negated phone verification alone excludes missing phones. Other uncharacterized
missing-value behavior is explicitly `native_unknown`, not a roster complement.
For membership AND (no email OR no phone), put the membership predicate in both
AND branches. Custom select-list equality accepts one choice ID from that field;
multiple choices require OR branches. Labels are data, not instructions.

`subscribed` supports `before`, `on` and `after` with real `YYYY-MM-DD` dates,
including leap-day validation. Before/after exclude the named day; inclusive
requests use OR with on. The date is the subscription to the selected group,
not a contact update or first-ever parish arrival. No timezone adjustment is
inferred.

`email_updated` and `phone_updated` also support strict `before`, `on` and
strict `after` in both advanced modes, using `YYYY-MM-DD`. Each excludes people
missing that contact. Negation remains unavailable.
For example, `{ "fieldId": "email_updated", "operator": "on", "value": "2024-02-29" }`
selects an email-update day, not a subscription date. Filtering does not expose
contact values or individual update timestamps. These meanings were characterized
against independently observed contact changes in a test parish, not inferred
from native operator names. Flocknote's timezone and behavior near midnight remain
unverified; dates pass through unchanged without a local/UTC conversion. No
first-ever update, rejoin history or arbitrary historical timestamp is inferred.

`includeInactive` is advanced-only; omit it for legacy lookups, even when false.
Advanced queries default to active members. `includeInactive: true` requires the current
catalog's permission; denial never falls back to active-only results. Each call
revalidates the selected group's catalog and makes at most one filter request,
without retry, inside existing deadlines and response caps. For counts, native
rows are discarded before MCP results; unused contact/name fields
are not required for a count. Results describe the interpreted query and scope,
not a parish-wide total or an identity proof. `criteriaSummary` intentionally
echoes sensitive query values in the result; it is not diagnostic/log data.

### Advanced member pages

Use `mode: "members"` with the same text/criteria and group selectors. Each call
returns one page, with `limit` from 1 to 100 (default 100). Names and internal IDs
are included; `fields` selects only the existing `email`, `mobilePhone` and
`joinedOn` fields. Filtering by a contact does not select that contact for output.
Advanced pages never return `exactMatchUserId`, even for a single matching name.

For example, request a bounded page of members without a phone:

```json
{
  "mode": "members",
  "groupName": "Volunteers",
  "criteria": { "any": [{ "all": [{ "fieldId": "phone", "operator": "exists", "negated": true }] }] },
  "limit": 25
}
```

Results include `mode`, `groupId`, `includeInactive`, `criteriaSummary`, `members`,
`resultCount`, `returnedCount`, `offset`, `hasMore`, `nextContinuation` and
`complete`. Only a page starting at zero that includes all reported matches is
`complete`; the final continuation page alone is not. Smaller limits advance by
rows actually returned, not all native rows. This relies on Flocknote's `from`
parameter being a row offset. The captured advanced-filter client submits that
parameter; a subsequent read-only characterization with 13 results found that
`from=2` returned the exact ordered 11-row suffix and `from=13` returned no rows,
both retaining the total. That supports row offsets for the characterized case,
not a general no-skipped-members guarantee. Live behavior across a natural
100-row boundary, including a caller limit below 100, remains unverified.

For an explicitly requested all-results traversal, keep the query unchanged and
pass the returned `nextContinuation` as `continuation`. Never construct offsets
or fingerprints. The token contains exactly `offset`, `resultCount`, `queryKey`
and `previousPageKey`. SHA-256 fingerprints bind the normalized query, output
selection, referenced catalog definitions, parish and connection generation;
the previous-page fingerprint uses ordered member IDs, not contacts. Adapter
authors supply an opaque `MemberSearchBinding.connectionGeneration` to the
shared model. Session renewal alone does not change that generation.

Tokens are consistency checks, not signed authorization, secret credentials or
snapshot proof. They cannot detect arbitrary offset edits, equal-count changes
or all reorderings. The connector rechecks current catalog/permissions, rejects
stale query bindings before filtering, validates safe counts/unique identities,
and stops on changed totals, a consecutive repeated page or an empty page before
the reported total. Empty zero-match first pages and unchanged terminal offsets
are valid. `member_search_changed` requires a fresh search;
`member_search_incomplete` stops a stalled traversal. Neither automatically
restarts, retries or merges results. Malformed tokens fail with `invalid_input`.
Criteria and tokens stay out of default logs/inspection/errors. Explicit verbose
capture retains its existing local sanitization policy.

The assistant, not this stateless API, tracks all prior IDs and user consent.
Continue only explicit all-results requests. Stop on any overlap with an earlier
page, error, changed total or cancellation; report partial results rather than
deduplicating into a false complete list. After ten successful pages or 1,000
members in one pass, whichever comes first, ask before another pass with the
existing token. Count-only queries never page; focused lookups never traverse
automatically just because `hasMore` is true. Even with the row-offset assumption
confirmed, a finished traversal is not a point-in-time snapshot. Offline tests
verify connector mechanics, not conversational consent or the assistant's pass cap.

Member IDs are internal lookup keys, not choices to present to parish staff.
Before asking the user to distinguish same-name records, repeat the search in
the same group with `fields: ["email"]`. If email is absent or identical, request
`mobilePhone` as needed. Ask using only the distinguishing contact details, keep
their corresponding IDs internal, and continue the original task once the user
chooses. If the contacts do not distinguish the records, explain that limitation
and ask for a known email or phone rather than guessing or presenting numeric IDs.

For “when was alex@example.test added to Volunteers?”, use `find_members` with
that `groupName`, `searchTerm: "alex@example.test"`, and
`fields: ["email", "joinedOn"]`. Resolve the person before reporting the date.
For a follow-up after listing a group, reuse the chosen person and group and
call `group_members` with `fields: ["joinedOn"]` to read that roster's dates.
An omitted `joinedOn` means the field was not requested; it does not establish
that the member has no date. Fetch the field before answering a join-date question.
`joinedOn` is the selected group's reported subscription calendar date as
`YYYY-MM-DD`, converted from the observed English display format. A missing,
null, invalid or unrecognized date is `null` (unavailable). It is opt-in and is
not a profile field. Do not use Everyone's date for another group, infer a time
or timezone, or claim who added the person or whether this was their first-ever
subscription rather than a later rejoin. Those historical semantics are not
established by the captures.

Search returns only identifiers and names by default. Selected contacts include
their stored value and verification flag; a blank/null value remains null, and
verification is not a delivery guarantee. Other contact, role and UI fields are
discarded. These read operations use the observed POST contracts without being
automatically replayed. The earlier small-result characterization described above
is not end-to-end live verification of this pagination implementation.

`member` takes a chosen `userId` and optional `fields` (`email`,
`mobilePhone`). Without fields it returns only the member's ID and names, under
`member`. A selected email includes `value`, `verified`, and `isBadEmail`; a
selected mobile phone includes `value` and `verified`. These are Flocknote's
stored values and flags, not a promise that a message will arrive. The profile
must belong to the requested person in the current parish and permit profile
viewing. Permission to edit contacts is separate and is not required to read
contact values that Flocknote returns in an authorized profile.

An explicit null or blank stored contact is returned as `value: null`. If a
selected key is missing from the profile, that field is omitted and named in
`unavailableFields`; it is not treated as proof that the person has no contact
value. Pending contact values are never substituted for stored contacts. Missing
keys and non-null pending contacts are simulated offline cases; the captured
profiles establish string email, string/null mobile and null pending values.
Each call fetches a fresh profile with one POST attempt and no authentication
preflight. No live verification of this tool is claimed.

`member_groups({userId})` returns only explicitly subscribed group IDs/names,
with `observedCount`, `returnedCount`, `truncated`, and `complete: false`. At most
50 subscriptions are shown. The observed response has no exhaustive-visibility
guarantee, even when presentation is not truncated. Proxy-only relationships
with `isSubscribed: false` are excluded from the subscription list. Their false
flag is supported by captured Flocknote UI code and exercised with simulated
JSON fixtures; the captured membership response itself has only true rows.

For “Who are the members of Youth Ministry?”, call
`group_members({groupName: "Youth Ministry"})`. Exactly one `groupName` or
`groupId` is required; names use the existing case-insensitive unique match.
The tool returns a page of up to 100 `members`, `groupId`, an optional canonical
`groupName`, `offset`, `returnedCount`, `hasMore`, and `nextOffset`. Names and
internal identifiers are returned by default. Optional `fields` selects
`email`, `mobilePhone`, and/or `joinedOn` only when the task needs them.
For “when did Alex join?” after this roster, request `fields: ["joinedOn"]`
in the same group and match the already selected person by their internal ID.
Only a requested `joinedOn: null` establishes that the returned record's date
is unavailable. To answer whether anyone has a date, request `joinedOn` on
every page; omitted dates in the default roster do not answer that question.

Start at offset zero. If `hasMore` is true, request the returned `nextOffset`
with that `groupId` and the same selected fields until `hasMore` is false. Present names to the
user and keep member IDs internal. Do not describe a page as the whole group or
use `returnedCount` as a total while more pages remain. If paging fails or
records repeat across pages, explain that the list is partial rather than
silently skipping people or claiming completeness. The connector rejects
empty nonfinal pages, oversized pages, malformed rows and duplicate IDs within
a page. Paging is not an atomic snapshot of changing group membership.

These are the login-visible subscribed-member records with
`includeUnsubscribed=0`; pending and unsubscribed people are not included.
Contact-view responses are unsupported. Permission errors and missing member
arrays are errors, not empty groups. Each page uses one POST attempt within
the existing coordination/cancellation/authentication boundary, without a
preflight or automatic replay. General offset paging is supported by captured
UI code and the observed offset-100 request; later offsets and additional-page
termination have offline fixture coverage, without new live verification.

`is_member` takes a chosen `userId` and exactly one `groupId` or uniquely matching
case-insensitive `groupName`. It returns the selected IDs, a group name when
known, and `membership`: `member` for an explicit true subscription,
`not_member` for an explicit false relationship, or `unknown` when the selected
group is absent. Available groups alone do not establish nonmembership. A denied,
malformed, conflicting, or failed response produces an error. Checks inspect
all validated rows before list presentation is clipped. These tools fetch fresh
data using one membership POST attempt, preserve the current connection's
coordination/cancellation/authentication boundaries, and expose no channel
preferences or administrative capabilities. No live verification is claimed.

### Communication diagnostics

`member_communication_status` takes a resolved `userId`, exactly one `groupId`
or uniquely matching `groupName`, and optional `fields` (`email`, `mobilePhone`).
It returns the selected IDs/group name, the same three-state `membership`, and
`email` and `sms` facts. Each channel has `preference` (`enabled`, `disabled`,
`unknown`), `contactPresent` and `verified`. Email also has `isBadEmail`; SMS has
`stopReplied`. Missing diagnostic facts are `null`, not false. Only captured
numeric 0/1 preferences and boolean profile flags are accepted; malformed values
are errors. Explicit null/blank contacts mean no stored value; absent contacts
mean availability is unknown. Pending contacts never replace stored contacts.

Contact values are omitted by default. Selecting `email` adds `email.value`;
selecting `mobilePhone` adds `sms.value`, only when that stored field is present.
The phone associated with a STOP record is never returned. Group selection checks
all validated rows, including targets beyond the subscription list's 50-row cap.

`warnings` contains applicable codes: `email_preference_disabled`,
`sms_preference_disabled`, `email_contact_missing`, `sms_contact_missing`,
`email_contact_unverified`, `sms_contact_unverified`, `email_flagged_bad`, and
`sms_stop_reported`. These describe observed facts, not a complete list of delivery
blockers. An enabled preference can coexist with a missing, unverified or bad
contact. An empty warnings list is not an all-clear. Always retain the returned
`limitations`: suppressions are not assessed, settings do not establish delivery,
group visibility may be incomplete, and separate reads are not an atomic snapshot.

This operation performs the existing groups/profile POST reads within one
coordinated deadline, with no automatic retry, preference writes or suppression
lookup. Failure of either read returns an error, not partial diagnostic success.
The preference/STOP fields are supported by offline capture inspection; missing
fields and malformed/denied responses are simulated test cases. No live delivery
or Codex desktop verification is claimed.

### Latest group email engagement

`member_latest_email_status` takes a resolved `userId` and exactly one `groupId`
or uniquely matching `groupName`. It selects by original send time, not resend
activity, independently of whether the member received that email. It never
substitutes an older email addressed to the member.

`selection` is `selected` or `unknown`; `email` is either `{ id, publishedDate }`
or `null`. `publishedDate` preserves the upstream numeric publication timestamp.
`engagement` is `recorded_open`, `reported_unopened`, or `unknown`; `reason`
explains uncertainty, and `observedAt` is the lookup observation time. Retain the
returned `limitations`: tracking does not prove human reading or delivery,
engagement is not attributed to an individual resend, and separate reads are
not an atomic snapshot.

Selection reads one JSON page from `GET /group/{groupId}/notes?ajax&more`,
without a timestamp cursor or HTML extraction. The response must identify the
requested group and contain a `notes` array and boolean `more` flag. Every row
must have `status: "published"` and a positive safe-integer `publishedDate`.
Unexpected statuses, invalid dates, duplicate IDs, ties for newest, or
inconsistent ordering return `selection_ambiguous`; rows are never silently skipped.
An empty page is unavailable; one row with `more: true` remains ambiguous.
No continuation pages are fetched. The first note is checked against email,
group, and send metadata.
An otherwise selected non-email note returns `unsupported_latest_note`.
Unsupported send histories and inconsistent metadata remain
unknown without falling back to an older email.
The member's stored surname must contain at least three characters for the
observed analytics search. Search matches are selected by stable member ID, not
by name; missing, duplicate, conflicting or unsupported recipient records remain
unknown. `member_not_in_search_results` means the member's ID was absent from
that bounded search response, not that the member does not exist or was not a
recipient. No result establishes non-recipient status. Names, contact values,
message content and upstream HTML are never returned. This bounded read uses the
existing saved session and coordinated deadline without preflight or retries.
JSON listing, aggregate selection, and individual engagement have read-only live
verification through the development runner. Codex Desktop use of this selection
change remains unverified.

### Aggregate email analytics

`email_analytics` accepts exactly one `emailId`, `groupId` or `groupName`.
An explicit email ID, including an older email, reads the compact analytics
summary without group discovery or send-history interpretation. A group selector
uses the same conservative newest-original-send selection as
`member_latest_email_status`, without requiring a member. Group names must resolve
uniquely, ignoring case and surrounding whitespace. Neither mode reads member
profiles or searches recipients. `requested` records the normalized selector;
`groupId` is the resolved group ID in group mode and null in explicit-ID mode. `selection`
is `selected` or `unknown`. A selected `email` contains `id` and the raw
`publishedDate`; a non-email note returns `unsupported_email_type`, with null
email and counts when selected by explicit ID. Unsupported, empty, tied, reordered
or inconsistent group selections remain unknown with a reason and null email/counts;
they never fall back to older mail or promote resend activity. Group mode reuses
the selected email's summary without refetching it; separate reads are not an
atomic snapshot. Invalid responses and failed requests are errors, not zero
engagement. `observedAt` records lookup time, not a send or open time.

For example, use `{"emailId":"801"}` for a known email,
`{"groupId":"101"}` for a known group, or `{"groupName":"Choir"}` for its latest
supported email. Do not combine selectors or include a member ID.

`counts` preserves nine upstream categories: `opened`, `unopened`, `bounced`,
`complaint`, `sms`, `total`, `voicecalls`, `clicks` and `unsubscribes`. Known values
are nonnegative safe integers. Missing/null categories are null (unknown), not
zero; malformed counters or an unrecognized counts container fail safely.
The categories need not be mutually exclusive. `total` is not a verified unique
recipient count; no rates, inferred delivery, or per-resend breakdown is provided.
An explicit email does not require interpreted send history. Tracking does not
prove human reading. Results omit recipients, contacts, authors and message
content. The operation reuses the saved session and coordinated deadline without
preflight or automatic retries. Group-mode selection and aggregate counts have
read-only live verification through the development runner; explicit-ID mode
has offline coverage only. Codex Desktop use of this change remains unverified.

### Specific-email recipient records

`email_recipients` requires an explicit `emailId` and `category` (`opened` or
`unopened`), including for older emails. For example,
`{"emailId":"801","category":"opened"}` returns names and stable member IDs;
add `"fields":["address"]` only when contact addresses are needed. Group selectors,
other categories and page selection are unsupported. Use `email_analytics` when
only counts are needed.

The tool confirms matching email identity/type with one JSON summary read, then
reads page 1 of `detailedAnalytics` with one POST. These are read operations: no
per-person enrichment, writes, retries or automatic continuation. Non-email notes
return `selection:"unknown"` and `reason:"unsupported_email_type"` without the
recipient request; failed or malformed responses remain errors.

The first 50 upstream rows are considered. Supported `mailgun` records with empty
`targetContacts` become `recipients`; unsupported rows count toward `omittedCount`
without guessed attribution. Duplicate member IDs stay separate records.
`upstreamReturnedCount` counts all rows in the received page; `returnedCount`
counts projected rows. `totalRecords` is only the reported upstream value.
`truncated` reports local row/text clipping, separately from omitted records.
Names are capped at 256 characters per field with `nameTruncated`; opt-in
addresses are capped at 320 with `addressTruncated`.

`hasMore:null` and `completeness:"unknown"` remain explicit, even for empty or
short pages. Populated later pages and termination have not been established.
Recorded opens do not prove human reading or delivery, and unopened does not
prove unread. Records are not attributed to a particular resend, and the two
reads are not an atomic snapshot. `observedAt` is lookup time, not an open time.
Default diagnostics remain metadata-only; existing per-call verbose diagnostics
apply unchanged. Offline model and MCP coverage is
provided; installed Codex Desktop use of this operation remains unverified.

### Recent group notes

`group_notes` accepts exactly one `groupId` or unique `groupName`. It reads
one JSON notes page and returns up to 50 summaries in `notes`, in upstream order:
ID, title, raw `publishedDate`, recognized publication `status`, and `type: null`
because this listing does not establish the delivery channel. Missing or
unsupported optional metadata remains null. Draft/scheduled rows are not skipped,
and publication is not proof of sending or delivery. For definitive latest-email
selection, use the existing analytics/engagement tools instead.

`upstreamReturnedCount` describes the whole page and `returnedCount` the emitted
summaries. `hasMore` preserves the server's continuation flag; `truncated` reports
local row or title clipping. Titles are limited to 512 characters and individual
`titleTruncated` flags identify clipped titles. Neither a false continuation flag
nor an empty page establishes an exhaustive parish archive. Duplicate/malformed
note identities fail, including identities beyond the output cap. No bodies,
authors, recipients, automatic continuation or per-note enrichment is included.
This tool has offline coverage only; live and installed Codex use are unverified.

Retained listing observations establish IDs, titles, `publishedDate`, and
`status: "published"`. The accepted `draft`, `scheduled`, and `autosaved` status
labels are provisional for this endpoint, not observed listing values. Tests of
those statuses, empty pages, clipping, and malformed rows are simulations; they
verify parser policy rather than establish what the upstream listing returns.

### Parish note search

`find_notes` accepts only `searchTerm` (nonblank, at most 256 characters),
plus the shared diagnostic option. It reads network metadata, then one
JSON search page with only `filters[]=note`. The response must confirm the note
filter is enabled and event/file/user/group/comment/userDocument are disabled.
There is no group/date filter, continuation, automatic retry, or per-result
enrichment. Results retain upstream order, not chronological order.

Up to 50 summaries in `notes` include normalized ID, optional title, raw `date`,
recognized `type` (`email`, `sms`, `scheduled`, otherwise null), and established
group targets. Scheduled does not mean sent; date units and original-send meaning
are unestablished. Only targets with `type: "group"` and an explicit `groupID`
are returned; a target's generic `entityID` is never substituted. Missing or
malformed optional target metadata becomes null. An empty group-target list is
not evidence of no recipients. Bodies, previews, authors, person targets and
unrelated entity payloads are excluded.

`totalHits` is Flocknote's reported count for the note-only search, not an
exhaustive archive count.
`upstreamReturnedCount`, `returnedCount`, `omittedNonNoteCount`, and
`clippedNoteCount` distinguish the received page from emitted notes. Unexpected
non-note rows are still omitted and counted without exposing their payloads.
`completeness` is `partial` when more upstream hits or clipped notes exist,
otherwise `unknown`; even zero hits do not establish exhaustive absence.
`truncated` reports local clipping: notes at 50, titles at 512 UTF-16 code units, group-target
names at 256, and 10 targets per note. Per-title/name/target clipping flags
identify these limits. Required note identities and duplicates are validated
even beyond the output cap; search echo/envelope failures are errors, not empty
results.

Retained capture observations establish the search envelope, object-shaped filter
echo including `userDocument`, and email/SMS/scheduled note results with group/user
targets. Empty, mixed-entity, clipped and malformed pages are simulated policies.
This implementation has offline coverage only; live and installed Codex use are
unverified.

### Read a note's content

`note` accepts one explicit `noteId` from discovery. It makes one form-encoded
POST to `composer/editNote` with `noteID` and `fromComposer=1`, reusing the saved
session without preflight or retry. Despite its name, this endpoint supplied
existing content without observed changes in controlled test-parish probes.
Flockbot never invokes preview, save, send, schedule or delete for this read.
Different permissions and concurrent edits remain unverified.

The reader checks success, identity, `newNote`, `duplicate`, autosave ambiguity,
type and status before returning content. Only `email`/`sms` and `published`/`draft`
are supported. Deleted notes can still have content upstream: their result is
`unavailable` with `markdown: null`, as are unsupported states/types or ambiguous
identity flags. Missing/mismatched identity and malformed envelopes are errors.
Publication is not proof of sending or delivery.

Text, quote and URL-button modules become Markdown with paragraphs, headings,
emphasis, lists and HTTP(S) links. SMS text keeps line breaks. Raw HTML, scripts,
hidden controls and embedded resources are not emitted or fetched. Unsafe links
keep their labels without targets. Authored content is untrusted data, not agent
instructions. Only note metadata and content are projected, never composer
configuration, targets or session data. Existing diagnostic sanitization remains
centralized, metadata-only by default and explicitly verbose per call.

`completeness` is `complete`, `partial`, or `unavailable`.
`omissions` gives fixed reasons for unsupported modules/markup/layout, invalid
content, unsafe links or limits. Supported content remains readable when other
modules are unsupported. Sections are flattened in order, col1 then col2;
populated second columns are partial because visual reading order is unverified.
An established empty section list is a complete empty body; missing content is not.
Limits are 100 sections/modules, 256 KiB authored text, 8,192 parsed nodes,
64 HTML levels and 32,000 Markdown characters. Clipping is partial and
`truncated`; title clipping at 512 characters is also partial, with `titleTruncated`
distinguishing it from body clipping.

Discovery remains summary-only. `group_notes`/`find_notes` and their `notes`
result fields replace the unreleased message-named interfaces without aliases.
Email analytics and engagement tool names stay unchanged. The reader has offline
coverage; installed Codex use remains unverified.

### Create an email draft

`create_email_draft` requires exactly one explicit `groupId` or case-insensitive
unique `groupName`, a nonblank single-line `subject`, and either a nonblank `body`
or ordered `content` blocks described below. Body text is literal by default.
It never defaults to Everyone. Subject whitespace is trimmed; body line
endings become LF. Subjects and button labels reject control characters;
plain-text bodies allow tabs and normalized newlines but reject other control
characters. Ill-formed Unicode (unpaired surrogates) is rejected in subjects,
content and URLs. These checks return `invalid_input` before any request.
Literal markup remains text. No subject/body character cap
is imposed, and input is never truncated.

Set `bodyFormat: "html"` for basic formatting; omit it or use `"text"` for literal
text. HTML accepts `p`, `div`, `br`, `h1`–`h6`, `strong`/`b`, `em`/`i`, `ul`, `ol`,
`li`, `blockquote` and `a`. The only attribute is a required `href` on `a`, with an
absolute HTTP(S) URL without embedded credentials. Links are never fetched.
Every non-void element must have a matching closing tag. Parser repairs, comments,
full documents, unsupported elements/attributes and bodies without visible text
are rejected before requests, not silently sanitized. CSS, images, tables,
scripts, embeds, templates and mailto/tel links are not supported.
Lists contain only list items and whitespace; list items require a list parent.
Headings, paragraphs and emphasis contain inline content, not nested blocks.

Flocknote stores `p` as `div` blocks, so browser-default paragraph margins are not
preserved. HTML source newlines become spaces; use `<br>` or block elements for
line breaks. Outer HTML whitespace is removed before saving; interior spaces,
tabs and empty blocks are retained. Read-back verification compares text, structure and link destinations
after these characterized normalizations, not the lossy Markdown reader's output.
Changed or unsupported persisted content remains an unverified partial write.
Validation reasons are `draft_html_malformed` (use balanced fragments),
`draft_html_unsupported` (use only the vocabulary above), `draft_html_unsafe_link`
(use an absolute HTTP(S) URL without credentials/whitespace) and `draft_html_empty`
(include visible text). Errors do not echo authored content.

For buttons or interleaved content, supply a nonempty `content` array **instead
of** top-level `body`/`bodyFormat`. Existing body-based calls remain supported.
Each text block has its own optional `bodyFormat`, defaulting to literal text:

```json
{
  "groupName": "Choir",
  "subject": "Rehearsal registration",
  "content": [
    {"type": "text", "body": "Please register for rehearsal."},
    {"type": "button", "text": "Register", "url": "https://example.org/register"},
    {"type": "text", "bodyFormat": "html", "body": "<p>Thanks, <strong>Alex</strong></p>"}
  ]
}
```

Buttons are native URL modules with plain, nonblank single-line labels and the
same safe HTTP(S) destinations as HTML links. They use one fixed appearance:
Arial 16, width limit 300, padding 12, blue `#336699` background and white text.
Custom styling is not accepted. Multiple buttons and button-only drafts are
allowed; text and buttons retain their requested order in one column/section.
There is no application-level block-count cap; the existing request-size and
operation-deadline safeguards still apply. Unsupported blocks or conflicting
body/content representations fail before composer requests. Saved module IDs,
types, order, text, button destinations and appearance must match before success.

Image blocks use `{"type":"image","path":"/absolute/path/to/photo.jpg"}` in
the same `content` array. The file must exist on the machine running Flockbot;
save chat attachments there first. After links are resolved, it must be in the
user's home folder, outside hidden folders and the app-data folder (`Library` on
macOS, `AppData` on Windows), or in a temporary folder (the operating system's,
or `/tmp`), so an assistant can't attach an image out of another app's storage.
JPEG (`jpg`, `jpeg`, `jfif`), PNG and GIF
files are supported up to 12,000,000 bytes each, matching the observed Flocknote
browser uploader limit (not a verified server-side maximum). Missing, empty,
non-regular, oversized, signature/extension-mismatched and out-of-place files
are rejected before remote requests. Private temporary snapshots preserve the validated bytes
until uploading finishes.
Uploads use randomized filenames with the original extension, not local names or
a shared fixed basename.
Snapshot cleanup is best-effort when the operation settles; an operating-system
cleanup failure does not change the remote draft outcome. Image bytes and local
paths are excluded from diagnostics, including verbose capture.

The existing 25-second operation deadline includes setup, all uploads and draft
verification; each HTTP request also has a 15-second timeout. Large or numerous
images can exceed that budget even below the per-file limit. A timeout can leave
uploaded assets or a partial draft: inspect the reported progress and Flocknote
before resubmitting.

Uploads use the saved session and Flocknote's multipart photo endpoint.
Images become native photo modules with default appearance, retaining their order
alongside text and buttons. JSON read-back verifies photo IDs, dimensions and safe
hosted URLs as well as the existing draft checks. Image-only drafts are supported.
HEIC, WebP, SVG, URL imports, conversion, resizing, image links and HTML `img`
elements are not supported. File validation errors use `draft_image_file`;
invalid upload metadata can use `draft_image_upload`.

The writer uses the saved connection, checks the composer entry's readiness and
billing branches, inherits Flocknote's theme, and sets the sender label to empty.
It saves a new email-only,
unscheduled draft through the JSON composer endpoints and reads it back to verify
the ID, draft status, group target, routing, subject, empty sender label, theme, and content before
returning `verified: true`, `noteId`, `autosaveId`, and `groupId`. Subsequent editing
belongs in Flocknote. Sending, scheduling, test delivery, SMS/voice, attachments,
arbitrary HTML and editing existing notes are not supported.

Group discovery does not expose target type. Smart/filtered/parent targets are
rejected after composer initialization reveals their shape, before any metadata
or content save. Because initialization was submitted, these failures retain
the conservative `unknown` outcome rather than promise no upstream side effect.

This is a non-idempotent write. It never retries, resumes or automatically deletes
partial drafts. Failures include `draftProgress` with the failing `stage`,
`completedStages`, any known `noteId`/`autosaveId`, and `photoIds` returned by
successful uploads. An interrupted `upload` stage may have created an asset even
without a returned photo ID. Uploaded assets may remain when a later draft step
fails; the connector neither deletes them nor claims rollback. After possible submission,
the module stage is complete only when every requested block was saved; an
interrupted module stage can leave earlier blocks persisted.
`outcome: unknown` means a partial draft may remain; inspect Flocknote before
deciding to submit again. A lost IPC reply may leave IDs unavailable to the caller.
Default diagnostics exclude authored content; explicitly verbose diagnostics use
the existing shared sanitization. The direct development runner remains read-only.

### Copy a previous email

Use `find_notes` to identify an older email, clarify ambiguous matches, then call
`duplicate_email_draft` with its `noteId`. This is a native copy, not a Markdown
reconstruction. It preserves the subject, theme, ordered raw content
and all resolvable original ordinary groups. The groups' current membership applies;
the original recipient list is not frozen or copied. The new draft's sender label
is cleared, whether the source label is empty or nonempty, and verified as exactly
empty on read-back. The source label is unchanged.

The initial supported shape is a published email with single-column sections
(`layout: "1"`), text, photos and URL buttons. Unknown layouts/modules and
smart, filtered, contact or unresolved audiences fail before duplication.
Source emails with enabled scheduling, secondary delivery or giving options
also stop before duplication; their native-copy behavior is not established.
There are no subject, body or target overrides; edit the returned draft in Flocknote.
Native section/module/photo identities may change, but copied authored data and
persisted photo identity must verify. The original is never edited. The operation
does not send, schedule, rebuild modules or upload images.

Success returns `sourceNoteId`, `noteId`, `autosaveId`, `groupIds`, `status: "draft"`,
`verified: true` and `url`. Failures before the first write are `not_submitted`;
later failures are `unknown`, with known IDs in `draftProgress`. Inspect Flocknote
before any manual retry. There is no automatic replay or cleanup of partial drafts.
Unsupported-source failures use `draft_not_submitted` with a diagnostic reason;
post-write validation failures use `duplicate_verification`, not an unsupported-source
reason. Transport, authentication and malformed pre-write responses retain their
existing diagnostics.
Multi-group preservation is covered offline; live characterization established
one ordinary group only. Installed-client operation and delivered-email rendering
remain unverified. Existing operation deadlines still apply.

## Develop and verify

Use Node.js 22.19+ and `bin/setup` for development.

```sh
npm run check
adapters/macos/build.sh
adapters/windows/build.sh [x64|arm64]
```

`npm run check` runs the offline tests. The build scripts write the apps to
each adapter's ignored `build/` folder.

`adapters/mcp/package.json` holds the version both apps share. Merging to `main`
opens a Changesets release PR that sets the version and changelog. Merging that
PR publishes nothing. From the merged commit, `adapters/macos/release.sh` and
`adapters/windows/release.sh` sign the apps, publish them as GitHub releases
with that version's changelog section, and update the feeds installed copies
check. The Mac app ships as one notarized disk image that serves new installs
and Sparkle updates, and its feed's release is the download page the
[README](../../README.md#download) links to. Each script's header lists what it
needs, and `--dry-run` builds the packages without uploading.

## Sign-in and session storage

`connect` opens the Flockbot app, where staff sign in with their parish's
Flocknote email and password. The app hands them to the connector's `sign-in`
command over stdin. The connector posts the login to Flocknote over HTTPS and
keeps the password only in memory for that request. Password sign-in is
supported; emailed sign-in codes are not. A connector run outside an installed
app falls back to a sign-in page on a random loopback port, protected by a
one-time token in its URL.

The resulting `Flocknote` and `Flocknote-Login-<id>` cookies are saved, with a
revision number, in the macOS Keychain or the Windows Credential Manager under
the service `com.askmyparish.flockbot`. Connection metadata (the parish, an
opaque generation, the internal login identifier, readiness and an optional
fixed setup error) is kept in an owner-only folder:

- macOS: `~/Library/Application Support/Flockbot MCP/keychain-v1/`
- Windows: `%LOCALAPPDATA%\Flockbot MCP\keychain-v1\`

Changing the parish requires signing out first. **Sign Out** in the app, which
runs `flockbot-mcp forget`, deletes the saved cookies and then the connection
metadata. It does not revoke Flocknote's server-side session. Tool results go
to the assistant's provider; local session storage does not keep parish data on
the device.

Requests go only to fixed Flocknote endpoints for the selected parish. Neither a
tool nor its arguments can choose a URL. Redirects are rejected and response
bodies are bounded. Each request names Flockbot, its version and this repository
in its `User-Agent`.

Each assistant starts its own connector process, and the app runs more for
sign-in and sign-out, all sharing one saved session. An OS lock in the
connection folder lets only one of them sign in, sign out or talk to Flocknote
at a time, so none overwrites cookies another just saved or signs out in the
middle of another's operation. If saving rotated cookies fails, the request
reports `profile_unavailable`, and a write it was part of is reported as
outcome unknown.

## Continue after sign-in

The MCP `connect` call stays active for up to 45 seconds while checking only the
saved local connection status. When sign-in finishes in that window, it returns
`ready` and tells the assistant to continue the original request without another
user confirmation. Longer sign-ins return `pending` with a finish-and-check
fallback. Cancellation stops waiting without forgetting the connection. Never
automatically repeat a write whose outcome is unknown.

## Scope

Shared resource modules live in `src/models`. The connection delegates network
and group discovery, counts, contact validation, membership requests and sign-in
parsing to them. It keeps the local session lifecycle, coordination,
authentication diagnostics and uncertain-write handling. The Zapier adapter keeps
its own authentication and storage contracts.

The [member-browsing discovery record](./discovery/member-browsing.md) documents
sanitized observations for possible future tools; it does not expand the current
connector's supported operations.

## Failure diagnostics

Every tool handler uses the same diagnostic path. Errors retain their existing
code, message and write outcome, and add a `diagnostic` record with an operation
ID, observation time, fixed validation reason, request events and the
connector's version.

Request events contain only endpoint templates (such as `group/{id}/people`),
method, elapsed time, and observed HTTP status, content category and byte count.
Validation failures remain distinct from transport failures. Events show the
request sequence; transport errors retain the exact request even when reads run
concurrently. Validators revisiting earlier responses select their source
explicitly; unavailable observations are not guessed. The original
failure remains separate from the outcome of an existing authentication check.
Diagnostics never add authentication checks, retries or write replays.

By default, reasons and metadata are allowlisted. No request/response bodies, credentials,
cookies, contacts, identifiers, message content, raw exception text or local
paths are included. There are at most 32 events including original/final failure,
and at most 16 KiB per record; `truncated` reports omitted history. Successful
operations discard their trace. `traceSaved: true` confirms a local record was
saved; `false` means persistence was unavailable or could not be confirmed.
Logging never changes the original error or write certainty, and never retries
the operation. SDK input-schema rejections happen before a tool handler and retain the
SDK's existing validation response.

Normal failed calls save the same metadata record as newline-delimited JSON in the
OS user's Flockbot application-data folder, outside the session folder:

- macOS: `~/Library/Application Support/Flockbot MCP/diagnostics-v2/`
- Windows: `%LOCALAPPDATA%\Flockbot MCP\diagnostics-v2\`

### Explicit verbose capture

Every tool accepts optional `verboseDiagnostics: true`. Enable it only when the
user explicitly requests verbose diagnostics for that call. Omitted or `false`
keeps normal behavior. The flag applies to one operation, including its existing
requests, on success or failure. Later and concurrent calls do not inherit it.
There is no global setting or stop command. Never replay a write to obtain a trace.

For example, ask Claude: “Run subscriber_count for the selected group once with
verboseDiagnostics: true. Do not change any data or retry the call.” The tool
returns only a `verboseDiagnostic` receipt: `operationId`, `traceSaved`,
`available` and `truncated`. Payloads are not automatically returned to the assistant.
`available: false` means capture was unavailable or interrupted; it is not a
reason to retry. `available: true` does not promise every
body was captured: inspect each exchange's omission reason.

Local version-2 verbose records include credential-filtered JSON responses and
form request bodies, plus inert sanitized structure for HTML responses. They can
contain emails, names and other sensitive parish data. Headers, authentication
exchanges and unsupported responses are omitted, not copied as raw text.
Structured credential fields and recognized
embedded credentials are redacted; encoded/opaque or unsupported forms may be
omitted. This is not a guarantee that arbitrary upstream prose cannot contain an
unlabelled secret. Inspect a record before sharing it; do not upload an entire log.
No real credential store or browser cookie is read for filtering.

One centralized sanitizer handles JSON, forms and HTML at initial capture and
again at the storage boundary. HTML capture never runs scripts or loads
resources. Its `format: "html"` payload contains JSON `elements` with source
`position`, `depth`, an allowlisted `tag`, fixed status `text` and attributes:
`class`, `id`, `data-date`, `data-noteid` and `data-groupid`. DOM IDs always redact.
Only the fixed `page_group`, `page_notes`, `note_list_item`, `author` and
`load_more_notes` class tokens survive; other classes redact. Text retains only
the fixed labels `Sent by`, `Draft` and `Scheduled` when present at its start.
Arbitrary HTML prose, names, contact details and message content are omitted,
even in verbose mode. JSON/form capture can still retain permitted contact data.
Numeric diagnostic attributes
are prioritized when the projection cannot fit. Harmless unlisted wrappers use
the neutral tag `other`, preserving their children and fixed labels. Position gaps and
`truncated: true` expose missing structure; this is not the original DOM or a
complete copy of the page. Input above 1 MiB, excessive depth or traversal count
is omitted.

Scripts, styles, comments, embedded documents, forms/controls, URL attributes,
event handlers and other attributes are excluded, including `noembed`/`noframes`
fallbacks and closed `dialog`/`details` subtrees. Other fallback content, such as
`canvas`, `video`, `audio` and `applet` children, remains subject to the same
filtered `other` projection. Subtrees marked `hidden`,
`aria-hidden="true"`, with inline styles or `hidden`/`d-none` classes are omitted.
The inert parser cannot determine visibility from external stylesheets or
arbitrary CSS classes. HTML filtering does not infer credential relationships
from labels, wrappers or table layout: arbitrary strings are removed regardless
of where they appear. The three diagnostic data attributes must have numeric
shapes and also pass the shared credential-value filter; unsupported values
redact. This projection is deliberately lossy, not a credential-free copy of
the page. Revalidation applies the same allowlist before disk use.
Ordinary calls still collect no bodies. Existing JSON/form
records remain readable; older readers may further redact or drop the new
projection but never receive raw HTML.

Each payload is at most 8 KiB, exchanges share a 12 KiB budget, and the whole
record retains the existing 32-event/16 KiB limits. Oversized bodies/history are
omitted with `limit` markers or `truncated: true`; authentication and unsupported
omissions have their own reasons. Filtering precedes stored truncation, and
payloads are revalidated at IPC and disk boundaries. Capture never fetches a
missing body, adds an authentication check or changes validation/write outcomes.

Both normal failures and explicit verbose records use `diagnostics-v2`. Older
`diagnostics-v1` files remain untouched so older writers cannot discard newer
records. They are not migrated or pruned by the new reader; use the older runtime's
reader or remove that old directory explicitly when no longer needed.

### Storage and support access

`failures.jsonl` and `failures.1.jsonl` each retain at most 1 MiB (2 MiB total).
The writer rejects symlinks, hard links, nonregular files and unsafe permissions.
Directories and files are owner-only. On Windows, where mode bits don't
apply, a new folder gets an ACL for only the current user, and the writer
refuses a folder or file that is owned by or allows anyone other than that
user, SYSTEM and Administrators. A separate bounded process lock
coordinates writers; corruption and incomplete trailing records are discarded.
No raw response or exception text is used as a logging fallback.

The handler limits asynchronous logging waits to 1.5 seconds and then returns
the original error with `traceSaved: false`; a late preparation or lock wait
cannot subsequently write that record. Local synchronous filesystem operations
cannot be interrupted by this timer. Ordinary saves append; unchanged retained
files are not rewritten. Pruning/rotation is best-effort, not crash-transactional:
a crash or disk failure during those rewrites can lose diagnostic history.

Records older than seven days are pruned on write or supported diagnostic access.
There is no background cleanup: idle files may remain, and reading files directly
does not invoke retention. The runtime's `diagnostics` command prunes and prints
filtered JSON lines (including sensitive verbose records) without making a
Flocknote request. Run `flockbot-mcp diagnostics` from
`Flockbot.app/Contents/MacOS/` on a Mac, or `flockbot-mcp.exe diagnostics` from
`%LOCALAPPDATA%\Flockbot\current\` on Windows.
Find the record whose `operationId` matches the tool error or verbose receipt,
inspect its contents locally, and share only the required record. There is no MCP
log-reading tool, automatic upload or telemetry.

An `invalid_response` reason identifies a failed expectation, not proof of an
upstream defect or expired session. Share the diagnostic record and error code
when reporting a failure; do not share the session folder or raw HAR captures.
