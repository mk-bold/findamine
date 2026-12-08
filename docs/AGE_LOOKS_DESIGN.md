# Age looks: implementation brief

Status (2026-12-08): built on branch `feat/age-looks`, stacked on
`feat/responsive-journal`. Off by default, not deployed. The gameplay release
hold remains in effect.

## What a look is

A look is paint: colours, fonts, corner shapes and the tab bar highlight. It
changes nothing about what a person may do. The age band is still decided on
the server from the account, and every safety rule reads the band, never the
look. A child who picks the adult look still has no journal, no open chat and
no adult hunts.

| Look | Made for | Feel |
| --- | --- | --- |
| Explorer (`kid`) | 12 and under | Warm paper ground, blue main button, rounded chunky headings, big touch targets |
| Pulse (`teen`, `teen-day`, `teen-night`) | 13 to 17 | Indigo and lime, a light and a dark palette, tighter type |
| Field Guide (`classic`) | 18 and over | The trail palette the app already had |

`teen` follows the phone's light or dark setting. `teen-day` and `teen-night`
pin one palette.

## How a look is chosen

1. With `FINDAMINE_LOOKS_ENABLED` unset, nothing here runs. The app paints the
   inline band tokens exactly as before.
2. With the flag set to `1`, the default comes from the age band: primary and
   intermediate get Explorer, teen gets Pulse, adult gets Field Guide.
3. A person may pick any look in Settings. The choice is kept in the
   `fm_look` cookie on that device. A cookie value that is not a known look is
   ignored.
4. `?look=<name>` previews a look for one page view without saving it.

The server reads the cookie and writes `data-look` on `<html>`, so the first
paint is already in the right colours.

## Fonts

Explorer uses Nunito. Pulse uses DM Sans for text and Space Grotesk for
headings. Field Guide keeps Inter and Fredoka. The font files are declared in
`globals.css` for every page, because a font declaration cannot be limited to
one look. A browser only downloads a declared font when a page uses it, so a
visitor with looks off downloads none of them.

The old band tokens named Nunito and DM Sans but the app never loaded them,
so the child and teen themes were really shown in the fallback font. Declaring
the fonts would have changed that with the flag off. `tokens.ts` therefore now
names the fonts that were actually shown, and a flag-off page is pixel-identical
to the page before this change.

## Where things live

- `src/lib/themes/looks.ts`: the palettes, the default-look rule, the contrast
  maths and the CSS generator.
- `src/app/looks.generated.css`: written by `npm run looks:build`. Do not edit
  it by hand. A test fails if it drifts from `looks.ts`.
- `src/app/looks.css`: shapes, and the bridges that bring older screens into
  a look (see below).
- `src/components/settings/look-picker.tsx`: the picker in Settings.
- `src/lib/themes/age-band-provider.tsx` and `src/app/(app)/layout.tsx`: read
  the flag and the cookie, and set `data-look`.

## Older screens

About 70 older creator, admin and account files still use stock Tailwind
greys, sky blue, green and amber instead of the design tokens. Editing every
file was out of scope, so `looks.css` bridges them: under any look, faint grey
text takes the palette's muted text colour, sky links and buttons take the
palette's link and brand colours, and green and amber status text takes the
success and warning colours. Stock green buttons are drawn one shade darker so
their white label passes AA.

The hunt screen's hot and cold label and arrow badge use dark colours made
for a white card. The night palette sets five `--heat-*` variables that swap
them for light ones. No other palette sets those variables, so the panel's
own colours apply everywhere else, including with the flag off.

One consequence: with the flag on, Field Guide is not pixel-identical to the
flag-off app on those older screens. Text that was too faint is now readable
and the hunt builder's blue buttons are brand-coloured. The newer player
screens keep the same palette as before.

## What is checked

- `src/__tests__/looks.test.ts`: the default look for each band, cookie
  handling, AA contrast for 24 text and ground pairs in each of the four
  palettes, that Field Guide keeps every colour the adult band had, that the
  generated stylesheet is current, and the night-palette rules.
- A browser sweep measures the contrast of every visible text run on the
  player, hunt, creator, teacher and admin screens in each palette. The
  scripts use local test accounts and are kept out of this public repo.
- The picker flow: a pick applies at once, survives a reload, never changes
  the age band, and a child on the adult look is still refused the journal by
  the page and by the API.

## Known limits

- The choice is per device, not per account.
- A title drawn over a banner photo cannot be measured by the sweep. It needs
  a look by eye when banner art changes.
- Signed-out pages (landing, login, register) do not take a look.
- The logo keeps its own colours in every look.

## Adding a look

Add a palette and a shape to `looks.ts`, add the name to `LookChoice`, run
`npm run looks:build`, and run the tests. The contrast test covers the new
palette without changes. Then run the browser sweep before turning it on.
