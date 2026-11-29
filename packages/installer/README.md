# The installer

The installer each app's website offers ("Install SmartDoc"): a small native Mac app (`Installer.swift`,
SwiftUI, no dependencies) that downloads its app, and SmartDesktop if it isn't installed, from the
family's latest GitHub release (tw050x/smartdesktop, tags `v…`: every app released together at one
version, each app's zip `<app>-<version>-mac-<arch>.zip`); checks each against its release's `SHA256SUMS.txt` and that it's signed by the
installer's own developer team; installs it in `/Applications` (or `~/Applications`), an old copy to
the Bin; and opens the app.

    ./build.sh smartdoc SmartDoc [out folder]   # → "Install SmartDoc.app", Apple silicon and Intel

The build is unsigned: the release workflow signs and notarises it, as it does the apps. `--headless`
installs with no window, saying each step. For testing, the environment moves things:
`INSTALL_APP_RELEASES` and `INSTALL_DESKTOP_RELEASES` (`owner/repo:tag prefix`), `INSTALL_DIR`,
`INSTALL_TEAM` (an unsigned build has no team of its own), `INSTALL_OPEN=0`, `INSTALL_DESKTOP=1`
(SmartDesktop too, even if it's installed), `INSTALL_LOOK_IN` (folders, `:` between, to look for old
copies in) and `INSTALL_OLD` (`replace` or `remove`: what `--headless` does with old copies of
the other apps).

Old copies of the family's apps (older than 0.26.0, or updating from an app's own old repo by their
`app-update.yml`) can't update to the family's releases. The installer looks for them in the
Applications folders and wherever Launch Services knows of one (not the Bin or a disk image), and
its Older Versions step offers each Replace (installed again, new) or Remove (to the Bin): none is kept, so an installer run
to its end leaves no old copy. The
app being installed and an old SmartDesktop are always replaced. An old copy that's open is quit
first, and goes to the Bin only once its new version has downloaded and checked out. The apps' data
is in the user's Library, so it carries over.

It's a wizard, as a Mac installer is: Introduction, Older Versions (only when there are any),
Destination (Applications for everyone, or your own), Installation (a row for each app, its
progress) and Summary (Open).
