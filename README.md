<p align="center">
  <img src="assets/flockbot.svg" alt="Flockbot robot sheep logo" width="160">
</p>

<h1 align="center">Flockbot</h1>

<p align="center">
  Connect your parish's <a href="https://www.flocknote.com/">Flocknote</a> to Claude, ChatGPT and other AI assistants.
</p>

<p align="center">
  <a href="#download"><b>Download</b></a> ·
  <a href="#what-you-can-ask">What you can ask</a> ·
  <a href="#privacy-and-security">Privacy</a> ·
  <a href="./DEVELOPERS.md">For developers</a>
</p>

<p align="center">
  <img src="docs/images/mac-app.png" alt="The Flockbot window on a Mac, signed in to a parish's Flocknote with Claude Desktop and ChatGPT connected" width="480">
</p>

Flockbot is a small app for parish staff. Sign in to your parish's Flocknote
once, connect the assistants you use, and then ask them about your groups,
members, emails and notes in plain words. Your assistant can also draft emails
and add people to groups for you, and everything it does goes through your own
Flocknote sign-in on your own computer.

## Download

| | Download | Requires |
| --- | --- | --- |
| **Mac** | [Flockbot.dmg](https://github.com/askmyparish/flockbot/releases/download/mac-appcast/Flockbot.dmg) | macOS 13 or later on a Mac with Apple silicon |
| **Windows** | [Flockbot-win-x64-Setup.exe](https://github.com/askmyparish/flockbot/releases/download/windows-feed/Flockbot-win-x64-Setup.exe) or the [Windows on Arm version](https://github.com/askmyparish/flockbot/releases/download/windows-feed/Flockbot-win-arm64-Setup.exe) | Windows 11 |

These links always serve the newest version, and Flockbot updates itself after
you install it. The [Mac](https://github.com/askmyparish/flockbot/releases/tag/mac-appcast)
and [Windows](https://github.com/askmyparish/flockbot/releases/tag/windows-feed)
download pages say which version that is, and the
[changelog](./adapters/mcp/CHANGELOG.md) lists what changed in each one.

## Get started

1. **Install Flockbot.** On a Mac, open `Flockbot.dmg` and drag Flockbot into
   the Applications folder. On Windows, run the setup program.
2. **Sign in.** Open Flockbot and enter your parish's Flocknote address with
   the email and password you already use for Flocknote. Flockbot can see and
   do only what your Flocknote login can.
3. **Connect your assistants.** Click **Connect** next to each assistant you
   use. Flockbot doesn't need to stay open after that.
4. **Ask.** Start a new chat in your assistant and ask about your parish.

Flockbot works with Claude Desktop, Claude Code, ChatGPT and Codex, Amp,
Cursor, Zed and VS Code. Amp, Cursor, Zed and VS Code are under
**More assistants**.

## What you can ask

**Groups and members**

- "How many people are in our Everyone group?"
- "Who's in the Lectors group?"
- "Is Alex Rivera in the Youth Choir?"
- "Add Alex Rivera, alex@example.org, to the Lectors group."

**Emails**

- "How many people opened the latest email to Everyone?"
- "Did Alex open the last email we sent the Lectors?"
- "Is Alex set up to get our emails and texts?"

**Notes and drafts**

- "Find our notes about the fish fry."
- "Show me what we sent parents about First Communion."
- "Draft an email to the Ushers about Sunday's schedule."
- "Copy last year's Advent email into a new draft."

Drafts stay unscheduled in Flocknote until you review and send them there.
Your assistant can't send an email on its own. See the
[full list of tools](./docs/mcp/README.md#tools) assistants get.

## Privacy and security

- **Your password goes only to Flocknote** and is never saved. Flockbot keeps
  the resulting sign-in in the Mac Keychain or the Windows Credential Manager.
- **Everything runs on your computer.** Your assistant talks to Flockbot on
  your computer, and Flockbot talks only to your parish's Flocknote. No
  Flockbot server sits in between.
- **Contact details stay out unless you ask.** Member searches return names,
  and emails or phone numbers only when a request needs them.
- **Changes happen once.** If Flockbot can't tell whether an addition or draft
  went through, it says so instead of trying again, so nothing gets added twice.
- **Assistants get defined actions only**, with no way to run arbitrary
  requests against Flocknote.
- **The apps are signed.** The Mac app is notarized by Apple, and the Windows
  setup programs are signed by Phad Digital Marketing, Ltd.

Signing out in Flockbot disconnects every assistant and removes the saved
sign-in from your computer.

## Limitations

- Flocknote logins that need an emailed sign-in code aren't supported yet.
- Intel Macs aren't supported.
- Windows 10 is supported only in its LTSC and Enterprise editions.

## Support

Report a problem or ask a question in
[GitHub issues](https://github.com/askmyparish/flockbot/issues). On a Mac,
**Help → Flockbot Support** opens the same page. Please leave member names and
contact details out of issues.

## For developers

Flockbot is built on a TypeScript client for Flocknote that you can use in your
own integrations. [DEVELOPERS.md](./DEVELOPERS.md) covers setting up the
repository, using the client, running the MCP connector, and building and
releasing the apps.

<p align="center">
  <img src="docs/images/terminal-quick-start.png" alt="A terminal running bin/setup and bin/test, with all test files passing" width="640">
</p>

## License

Flockbot is made by Ask My Parish and available under the
[MIT License](https://opensource.org/licenses/MIT). Flockbot is independent and
not affiliated with Flocknote.
