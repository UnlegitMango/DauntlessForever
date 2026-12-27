# Setting up the leaderboard website (once, about 10 minutes)

German names of the buttons are in brackets.

## 1. The Google Sheet, where the runs are kept

If you already did this with the last `leaderboard.gs.txt`, keep your sheet and only copy its link (step 5).

1. Open <https://sheets.new> while signed in to the Google account the runs should be kept in. Give the sheet a name.
2. **Extensions > Apps Script** (Erweiterungen > Apps Script). Delete what is in the editor, paste the whole of
   `leaderboard.gs.txt`, and press the save symbol.
3. **Deploy > New deployment** (Bereitstellen > Neue Bereitstellung). Press the gear, choose **Web app** (Web-App).
   - Execute as: **Me** (Ausführen als: Ich)
   - Who has access: **Anyone** (Zugriff: Jeder). Not "Anyone with a Google account".
4. Press **Deploy** and allow access. Google warns that it has not checked the app, because it is your own script:
   **Advanced > Go to ...** (Erweitert > ... öffnen). It may only touch this one sheet.
5. Copy the **web app URL**. It ends with `/exec`.

## 2. The website

1. Unzip `Dauntless-Website.zip`. Open `SHEET-LINK.txt` in the `Dauntless-Website` folder, delete the text in it, paste
   your link and save.
2. Drag the `Dauntless-Website` folder onto your site on Netlify, on the **Deploys** page. No site yet? Make a free account
   at <https://app.netlify.com/signup>, then drag the folder into <https://app.netlify.com/drop>.
3. Open your website, press **Submit a run** and send a test run. It shows up in your sheet, in the **Runs** tab.

## Every day

New runs come in with the status `new`. Check them, then choose `approved` or `rejected` in the first column. Approved runs
show on the website within about a minute. You can correct any field; the time is written like `3:27` or `3:27.456`, and
`-0:12.345` for a Trial below zero.

A run can only be sent with a YouTube link, the exact time, and the name, weapon and omnicell of every Slayer. You can also
type a run into the sheet yourself, then the link may be missing.

Anybody with the website can send runs, so nothing shows before you approve it. If 300 runs are waiting, no more are taken
until you have worked through some. Delete rows you do not want.

After changing the script: **Deploy > Manage deployments > pencil > Version: New version**
(Bereitstellungen verwalten > Stift > Neue Version), so the link stays the same.
