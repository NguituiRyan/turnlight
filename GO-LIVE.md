# From the mock to the real API

Do these in order. Steps 1 to 4 take about ten minutes and answer the open questions.

1. **Key.** Copy `.env.example` to `.env` and put the key after `SIGN_SPEAK_API_KEY=`. Leave `SIGN_SPEAK_BASE_URL` empty.
   `.env` is ignored by git.
2. **Sample signer.** `npm run samples` has Sign-Speak's avatar sign the two lines. Look at both clips. `--avatar=v2-subject-1` picks another.
3. **Hands-free.** `npm run check:live`. Does Sign Activity Detection notice an avatar? What did IRIS 5 read? The run is saved in `runs/`.
4. **By button.** `npm run check:live -- --button`. If step 3 failed and this works, make "With a button" the sample signer's setting and say so.
5. **A real signer**, if there is one: choose "Me" on the page and sign.
6. **Host it.** One Vercel project named `turnlight`:
   - `vercel link --project turnlight`
   - `vercel env add SIGN_SPEAK_API_KEY production` and `vercel env add ACCESS_CODE production`. Use a second key with its own credit budget here,
     so a busy page can't use up the testing credit.
   - `npm run build:vercel`, then `vercel deploy --prebuilt --prod`
   - `vercel domains add turnlight.rytrix.co.ke`, and at HostAfrica a CNAME `turnlight` to `cname.vercel-dns.com`.
     On another address, build with `TURNLIGHT_ORIGIN=https://...`, because the add-on only talks to the address it was built for.
7. **Check it live:** the page at desktop and 375 px, one full run with the sample signer, the add-on download, `/nothing-here` for the 404 page.
8. **Google Meet**, in a signed-in Chrome with a second device in the call: load the add-on, sign or play a clip through a virtual camera, and
   watch whether the tile lights up on the second device. Then mute in Meet: does the panel warn?
9. **Text.** Take the "Where it stands" note out of the README, the "stand-in for Meet" sentence off the page, and fill the gaps in `SUBMISSION.md` from
   `runs/`.
10. **Film** it, following `VIDEO.md`.
