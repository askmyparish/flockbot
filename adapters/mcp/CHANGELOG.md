# @askmyparish/flockbot-mcp

## 0.3.5

### Patch Changes

- 2bfd523: Flockbot no longer runs Bun settings or reads a `.env` file from the folder an assistant starts it in.
- e30adde: Images for email drafts must now come from your home folder, outside hidden folders and the Library or AppData folder, or from a temporary folder, so an assistant can't attach an image out of another app's storage.
- ebae1ea: Flockbot now tells your assistant about an update only when the update feed gives a well-formed version number, so a tampered feed can't put other text in front of it.
- 04bba52: On Windows, Flockbot now refuses an update whose package holds files under unexpected names, instead of leaving them unchecked.

## 0.3.4

### Patch Changes

- dd222ee: Opening the Mac download now shows what to do next: drag Flockbot into the Applications folder, then open it from there.
- dd222ee: On a Mac, the Help menu now offers to email Flockbot support at support@flockbot.app, as well as reporting a problem on GitHub.
- dd222ee: On Windows, Flockbot now always checks that its troubleshooting log folder is private before writing to it, instead of occasionally mistaking a new folder for one it had already checked.

## 0.3.3

### Patch Changes

- 0954ea5: On Windows, Flockbot no longer occasionally fails to record a problem for troubleshooting when two assistants use it at the same moment.

## 0.3.2

### Patch Changes

- 87cdc40: Flockbot for Mac now downloads as a disk image: open it and drag Flockbot into the Applications folder. Installed copies keep updating themselves as before.

## 0.3.1

### Patch Changes

- 44e4a55: The Mac app's About window now says Flockbot is by Ask My Parish, links to its source code on GitHub, and names Phad Digital Marketing, Ltd as its publisher.

## 0.3.0

### Minor Changes

- 1e02a48: Flockbot is now an app for Mac and Windows. Sign in to your parish's Flocknote once in the app, then connect Claude Desktop, Claude Code or ChatGPT (Codex) with a click. Your sign-in stays on your computer, in the Mac Keychain or the Windows Credential Manager, and your password is never saved. The apps update themselves, and your assistant tells you when an update is ready.
- e46fce7: Flockbot can now connect Amp, Cursor, Zed and VS Code with a click, the same way it connects Claude and ChatGPT. Look under More assistants, where less common assistants now live. Amp uses Flockbot in threads that run on your own computer, not in Amp's cloud machines. Cursor needs to be quit and reopened after connecting.
- 049e134: Assistants can now find Flockbot's status check more easily when you ask which parish it's connected to, and the check now also reports which version of Flockbot is running.
