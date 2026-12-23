# Bonded Store

[![Downloads](https://img.shields.io/github/downloads/MrHakan/bonded-store/total?style=for-the-badge&logo=github&label=downloads&color=64748b)](https://github.com/MrHakan/bonded-store/releases)
[![Latest release](https://img.shields.io/github/v/release/MrHakan/bonded-store?style=for-the-badge&include_prereleases&label=release&color=1f2937)](https://github.com/MrHakan/bonded-store/releases/latest)

A slop chest on a phone. Add the crew, keep the stock, sell by name, and close the
month with every dollar accounted for. It never needs a network.

![Sell, stock, one person's month, and the account](docs/screens.png)

Built to feed **CREW DATA MASTER** in `MrHakan/SHIP-STUFF`, which prints the
deductions.

## Using it

**Sell.** Choose who is buying, tap what they want, charge it. Or scan labels one
after another. The name is on the button, because charging the wrong person is the
one mistake here that costs somebody money. If it happens, **Undo** puts the basket
back.

**Stock.** What is on the shelf and what it is worth. Tap a product to receive a
delivery, recount it, print its label, or see everything that ever moved it.

**People.** The crew. *Signing off is not deleting*: they stay on the list until the
month is closed, because what they bought is still coming off the final wage.
**MASTER ENTERTAINMENT** is always there and cannot be removed.

**Month.** What was sold, to whom, and the account. Any month that ever had a sale
stays in the list.

All times are UTC. The ship crosses zones, and a sale must not change month because
the clocks went back.

## The account

```
cash in hand = cash carried in + charged to crew − spent restocking
```

Master Entertainment is stock issued on the Master's account. It is reported
separately and never counted as cash. To move something there, open the person,
tick the lines, and move them. Stock does not change, because the goods left the
store either way, and the line can be sent back.

**Closing a month** carries its cash and stock worth into the next one, and takes
anyone who signed off that month off the list.

- It can be done late. September closed on 3 October closes at September's figures.
- It can be done early. Whatever is sold after that goes on the next month's account,
  still stamped with the day it really happened.
- A closed month is locked. Reopen it to change a line, then close it again.

## QR labels

Every product gets an id when it is created and keeps it for good. The label says:

```
BS1|<product id>|<code>|<name>|<price>
```

An ordinary scanner shows a person something readable, and the app reads the id. So
a new name or price does not spoil a label that is already on the shelf.

## Where the data lives

On Android the ledger is a file the app owns:

```
<app files>/data/state.json     written whole, on every change
<app files>/data/backups/       the last 20 copies, one a day for a month, one a month for a year
```

Each save writes a temporary file, flushes it, then renames it over the old one, so
a crash or a flat battery can never leave half a ledger. If the file ever will not
read, it is set aside rather than overwritten, and the last good copy opens with a
notice saying so.

**Settings → Save a backup file** writes everything as JSON and hands it to the share
sheet. Do it at every month end: the phone's own copies go when the phone does.
**Restore** takes a file, or any of the phone's own copies.

In a desktop browser there is no file, only that browser's storage, and the app says
so.

## Sending a month to CREW DATA MASTER

**Month → To Crew Data Master** hands over the same `slopx` payload
`slop-mobile.html` produces. On the ship PC: **Slop Chest · Sales → Import phone
entries**, then load the file or paste the code.

| here | there |
|---|---|
| crew purchase | `entries[<crew no>] = [product, qty, UTC time]` |
| Master Entertainment | `ent = [item, qty, price, note, UTC time]` |
| the product list | name, unit, price, and the code as the SKU |

**The ship PC adds what it receives. It does not reconcile.** Sending a line twice
charges the crew twice, so each line records when it went and only unsent lines go.
If a send never arrived, **It never arrived** puts it back in the queue.

**People are matched by crew number.** A line stays on the phone, with the reason,
when its buyer has no number, or shares one with somebody else on the list.

Crew lines carry no price, so the ship PC uses its own catalogue for them.

## Releasing a new version

There are two channels, and both publish the APK the same way.

**`release` — the tag that moves.** One link that is always the newest build.
Move the tag and its release is rebuilt and re-attached:

```sh
git tag -f release && git push -f origin release
```

**`v1.2.3` — a fixed version,** for a build worth keeping around to go back to:

```sh
git tag v1.2.3 && git push origin v1.2.3
```

Either can also be done from the browser, which needs no git at all: **Releases →
Draft a new release → Choose a tag → Publish release.** Or, on the `release`
tag, **Actions → Release → Run workflow → Use workflow from: `release`**.

The build stamps itself from the tag:

| tag | versionName |
|---|---|
| `release` | `2026.09.06-d7c1ef1` — the date and the commit it came from |
| `v1.2.3` | `1.2.3` |

**versionCode is minutes since 2020 for both, and that is deliberate.** Android
refuses an APK whose versionCode is lower than the installed one, so the two
channels cannot each count on their own — a `v1.2.3` at 10203 could never
install over a rolling build at 3.5 million. A clock only goes forward, so any
build installs over any older one whichever tag it came from.

Every ordinary push builds and checks an APK too — **Actions → Build APK →
`bonded-store-apk`** — it is just not published.

Each build runs the tests, then verifies that everything in `app/` is in the APK
byte for byte, that the APK is signed, and that its version matches the tag. Any
of those failing fails the build. Branch builds also start the APK on Android 7
and Android 14 emulators, over a version 1 ledger, and keep the screenshots.

**Write the version's section in `CHANGELOG.md` before tagging.** The release
notes are taken from it.

The build itself lives in one place, `build.yml`, which both workflows call:

```
build.yml     test, build, verify, upload   (called, never triggered on its own)
android.yml   every push                    -> build.yml, then try it on two Androids
release.yml   the release tag or a version  -> build.yml, then attach the APK
```

So a release is packaged by exactly the path CI proves. A check added to the
build cannot be missing from the release.

### Set up the signing key first — once

**An APK can only be installed over one signed with the same key.** Without a
stable key every release gets a fresh throwaway signature, so updating means
uninstalling first — and uninstalling erases the store's ledger. Five minutes
now avoids that forever.

Make the key and keep it somewhere safe (losing it means no more in-place
updates, ever):

```sh
keytool -genkeypair -v -keystore bonded-store.jks -alias bondedstore \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 bonded-store.jks       # macOS: base64 -i bonded-store.jks
```

Then add four repository secrets under **Settings → Secrets and variables →
Actions**:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the base64 output above |
| `ANDROID_KEYSTORE_PASSWORD` | the store password you chose |
| `ANDROID_KEY_ALIAS` | `bondedstore` |
| `ANDROID_KEY_PASSWORD` | the key password you chose |

Never commit `bonded-store.jks` — this repository is public. Until the secrets
exist the workflow still builds, but it warns, and the release notes say the APK
is debug-signed and cannot upgrade an earlier install.

## Building and testing

The app is plain files with no build step. Open `app/index.html` in a browser to try
a change.

```sh
npm ci
npm test              # ledger rules, QR labels, old-WebView support
npm run test:app      # the screens, in the Chrome you have

cd android
gradle testDebugUnitTest assembleRelease   # needs the Android SDK
```

The APK lands in `android/app/build/outputs/apk/release/`. Without a keystore in the
environment it is signed with the debug key, and will not install over a real
release.

```
app/js/book.js       every rule about money and stock; no DOM, no clock, no storage
app/js/disk.js       where the ledger is kept, and what to do when it will not read
app/js/qr.js         the label encoder
app/js/ui.js         sheet, questions, toast, tally marks
app/js/screens.js    the four screens
app/js/scan.js       the camera
app/js/main.js       what each button does
android/             a WebView shell: the ledger file, printing, sharing, the camera
tests/               and tests/on-device.sh, which CI runs on real Androids
```

**Android 7 is the floor, and its own WebView is Chrome 51.** A phone that never goes
online still has it, so the page is ES2015 with no grid, flex gap or sticky. `npm test`
fails on anything newer. That WebView has no camera access, so the Scan button is
hidden there, and the type is Roboto because it cannot read the bundled font.

## What the app may do

`CAMERA`, for reading labels, asked for the first time you scan. There is **no
INTERNET permission**, so the app itself cannot send anything anywhere. The ledger
leaves the phone in two ways only: a file you share, and Android's own phone backup,
if it is turned on in the phone's settings.

## Licence

CC0. Two things inside have their own: [jsQR](https://github.com/cozmo/jsQR)
(Apache 2.0), which reads labels on phones with no barcode reader, and the
[Barlow](https://github.com/jpt/barlow) typeface (SIL Open Font License).
