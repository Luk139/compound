# Compound landing page + waitlist

The page saves sign-ups to Firestore (collection `waitlist`) in the same Firebase
project as the app (iron-log-5324e). It runs on its own Hosting site, so the web app
in ../website is not touched.

## 1. Add the waitlist rule (once, in the browser)

1. Open https://console.firebase.google.com/project/iron-log-5324e/firestore/rules
2. Paste the block from `firestore-waitlist-rule.txt` inside
   `match /databases/{database}/documents { ... }`, next to your existing `users` rule.
   Do not delete anything that is already there.
3. Click Publish.

(Don't use `firebase deploy --only firestore`, that would replace your app's rules.)

## 2. Deploy the page (PowerShell, in this folder)

    cd C:\Users\Lukas\Desktop\LuksHealthProfile\workout-tracker_3\landing
    firebase hosting:sites:create getcompound
    firebase deploy --only hosting

The page is then live at https://getcompound.web.app
If "getcompound" is taken, pick another name and change "site" in firebase.json to match.

## 3. Test

Open the page, sign up with your own email, then check Firestore > waitlist in the console.
Signing up again with the same email shows "already on the list".

## Links for posts

Add ?src= so you can see where sign-ups came from:
- Instagram bio:  https://getcompound.web.app/?src=ig
- YouTube:        https://getcompound.web.app/?src=yt
- TikTok:         https://getcompound.web.app/?src=tt

## Updating

Edit and redeploy with `firebase deploy --only hosting`. Later phases (beta, Play Store,
web) are switched in the SITE block near the bottom of index.html ("phase").
