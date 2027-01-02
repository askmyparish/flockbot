# dmgbuild settings for Flockbot.dmg, read by adapters/macos/dmg.sh, which
# passes the paths of the app and background.png with -D. dmgbuild runs this
# file without __file__ and provides `defines`.
app = defines["app"]  # noqa: F821

# UDZO with HFS+ matches what Sparkle and macOS 13 have always mounted here.
format = "UDZO"
filesystem = "HFS+"

files = [(app, "Flockbot.app")]
symlinks = {"Applications": "/Applications"}

# dmgbuild adds background@2x.png for Retina displays. The icon size and
# positions match the arrow and text drawn in background.svg. The window's
# height includes its title bar (28 points through macOS 15, 32 later), so
# 428 shows the whole 400-point picture, or all but 4 points of plain blue.
background = defines["background"]  # noqa: F821
window_rect = ((200, 120), (640, 428))
icon_size = 128
text_size = 14
icon_locations = {"Flockbot.app": (160, 200), "Applications": (480, 200)}
