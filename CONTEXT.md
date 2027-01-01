# Flocknote parish integration

Flockbot connects parish workflows to Flocknote. These terms describe parish networks and their members independently of any particular deployment.

## Language

**Parish network**:
A parish's space in Flocknote, containing its members and groups. A parish network is distinct from a person's Flocknote login.
_Avoid_: Account when referring to the parish's space

**Flocknote login**:
The identity and credentials a person uses to authenticate with Flocknote. Its permissions determine which parish information and actions are available.
_Avoid_: Parish account when referring to a person's identity

**Flockbot connection**:
A saved association between a parish network and the Flocknote login an integration uses. Its Flocknote session can be renewed without changing the configured parish or login.
_Avoid_: Account when referring to an integration's saved connection

**Local Flockbot connection**:
A Flockbot connection belonging to one operating-system user on one computer. That user's assistant applications share the connection; another operating-system user has a separate connection.
_Avoid_: Computer-wide account when referring to a local user's connection

**Saved Flocknote session**:
The Flocknote session a local Flockbot connection keeps between uses, held in the
operating system's credential store (the macOS Keychain or Windows Credential
Manager) rather than in a file. Sign-in happens in Flockbot's own sign-in on that
computer, which sends the password only to Flocknote; the password is never saved.
_Avoid_: Browser profile, which the connector no longer uses

**Flocknote session**:
An established authenticated interaction with Flocknote that can be reused until Flocknote no longer accepts it. Reusing a session is distinct from logging in again.

**Password login**:
Authentication using a Flocknote login's password. An authentication email sent during login does not necessarily mean a code must be entered.

**Code login**:
Authentication using a one-time code received through a channel registered with Flocknote.
_Avoid_: Password reset when referring to a one-time login code

**Group**:
A named collection of members within a parish network to which communications can be addressed.

**Note**:
A Flocknote communication, such as an email or SMS, distinct from remarks kept on a member's profile. A note may be a draft, scheduled, or published; finding it does not establish that it was sent or delivered.
_Avoid_: Message when naming this resource; unqualified note for a member-profile remark

**Email draft**:
An email note saved for further editing, not sent or scheduled for publication. Plain-text authoring describes the supplied content, not the eventual email's delivery format.

**Duplicated email draft**:
A new email draft copied from an existing email note, distinct from resending or editing the original. Reusing the original groups selects those groups, not a frozen list of the original recipients.

**Note link**:
A web address for opening a note in Flocknote. Having a link does not establish public access, permission to edit, or publication; Flocknote applies the note's status and the viewer's access.

**Latest group email**:
The email with the newest original send time for a group. Resending an older email does not make it latest, and selection does not depend on whether a particular user was a recipient.

**Email aggregate analytics**:
Flocknote's reported counts for an email across its tracking categories. These categories do not establish delivery or human reading, need not be mutually exclusive, and are not attributed to an individual resend attempt.

**User**:
A person associated with, or intended to join, a Flocknote parish network, distinct from the Flocknote login used to authenticate an integration. Supplied contact details alone do not establish that an existing parish record has been identified or created.
_Avoid_: Login or account when referring to the person represented in parish records

**Group membership**:
A relationship linking a user to a particular Flocknote group, with preferences and roles when established. A requested membership remains an intent until Flocknote confirms the addition.
_Avoid_: Group participation when describing the domain concept

**Group subscription date**:
The calendar date Flocknote reports for a user's subscription to a particular group. It is distinct from the date a contact field was updated and does not establish when the person first joined the parish.

**Contact verification status**:
Flocknote's reported verification state for an email address or phone number. An unverified contact is distinct from a missing contact; verification alone does not establish that a communication will be delivered.

**Test parish**:
A Flocknote parish network reserved for verifying integration behavior with test records, separate from networks used for real parish work.
_Avoid_: Fake account when referring to the test parish network

**Active parish network**:
A Flocknote parish network used for real parish communication and membership workflows. It is distinct from a test parish.
