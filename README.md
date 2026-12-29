# TCZ camps

A page where camp participants drag their name to a room and say what they eat and whether they rent skis.

- Site: `https://lhotea.github.io/tcz-camps/#<invitation key>`
- Organiser page: `https://lhotea.github.io/tcz-camps/admin.html#<invitation key>`

**This repo is public.** Never commit a Spond export or the invitation key. The participant list here holds names only, encrypted with the key.

## Changing things

Every commit to `main` runs the "Update site" action, which checks the files and republishes the site.

| To change | Do this |
| --- | --- |
| Rooms and beds | Edit [`data/rooms.md`](data/rooms.md) |
| Participants | Choose the new Spond export on the organiser page and follow the steps there |
| Title, dates, place | Edit [`data/config.json`](data/config.json) |

People who are no longer on the list give up their bed automatically. Their row stays in the Google Sheet.

## Setting up

1. In the repo's Settings, under Pages, set Source to "GitHub Actions".
2. Follow "Connect the Google Sheet" on the organiser page. Until then the site shows a notice and keeps choices on each visitor's own device only.

## How private it is

- Anyone with the invitation link sees the names and who sleeps where, and can act for any name. There are no passwords. One person can sign up several people this way.
- Food needs, body sizes and ID numbers go only to the Google Sheet and are never sent back to the site. The browser they were entered on remembers them, except ID numbers.
- Delete the ID numbers from the Google Sheet once the camp is over.
- To replace a leaked link, run `node tools/encrypt-list.mjs export.xlsx`, which creates a new key. Commit the new `participants.enc.json`, then paste the script from the organiser page into Apps Script again and deploy it as a new version of the existing deployment.

## Working on the code

`npm test` runs the tests and `npm run build` writes the site to `dist/`. Node 22, no dependencies.
