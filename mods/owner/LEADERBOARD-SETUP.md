# Setting up the leaderboards (once, about 5 minutes)

German names of the buttons are in brackets.

1. Open <https://sheets.new> while signed in to the Google account the runs should be kept in. Give the sheet a name.
2. **Extensions > Apps Script** (Erweiterungen > Apps Script). Delete what is in the editor, paste the whole of
   `leaderboard.gs`, and press the save symbol.
3. **Deploy > New deployment** (Bereitstellen > Neue Bereitstellung). Press the gear, choose **Web app** (Web-App).
   - Execute as: **Me** (Ausführen als: Ich)
   - Who has access: **Anyone** (Zugriff: Jeder). Not "Anyone with a Google account".
4. Press **Deploy** and allow access. Google warns that it has not checked the app, because it is your own script:
   **Advanced > Go to ...** (Erweitert > ... öffnen). It may only touch this one sheet.
5. Copy the **web app URL**. It ends with `/exec`.
6. In the mods page, open the **Leaderboards** tab, paste it there and press **Connect**. That connects your own PC, to try
   it out. For everybody else, send
   me the address: it is built into the mods and the website.

## Every day

New runs show up on the sheet's **Runs** tab with the status `new`. Check them, then choose `approved` or `rejected` in the
first column. Approved runs show within about a minute. You can correct any field; the time is written like `3:27` or
`3:27.45`. "Sent from PC" is the sender's PC code, the one you made their key for. It is not shown to anybody else.

After changing the script: **Deploy > Manage deployments > pencil > Version: New version**
(Bereitstellungen verwalten > Stift > Neue Version), so the address stays the same.
