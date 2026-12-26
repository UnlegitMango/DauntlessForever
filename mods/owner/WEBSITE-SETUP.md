# Putting the website online (once, about 5 minutes)

The website is a finished folder in `Dauntless-Website.zip`. It needs no programming, only a place on the internet. These
steps are for Netlify, which is free for a site of this size. Other hosts that take a folder of files work too.

1. Unzip `Dauntless-Website.zip`. You get a folder `Dauntless-Website` with `index.html` in it.
2. Make a free account at <https://app.netlify.com/signup>. Turn on two-factor login in the account's settings: what is on
   the website runs on the PCs of everybody who uses the mods.
3. Open <https://app.netlify.com/drop> and drag the folder into the box. After a moment the site is online.
4. In the site's settings, change the project name to one you like. The address becomes `https://your-name.netlify.app`.
   Choose it well: every copy of the mods has this address in it, so it must not change later.
5. Send me that address, together with the link of your leaderboard script (`LEADERBOARD-SETUP.md`). Both have to be built
   into the mods and the website. You get a new `Dauntless-Website.zip` back, with the download on
   it: put that online as described below.

## Every new version

Open your site on Netlify, go to **Deploys**, and drag the new `Dauntless-Website` folder into the box at the bottom. That is
all: the website is new at once, and everybody's `MODS.bat` gets the new version the next time it starts.

Runs on the leaderboards do not need this. They come straight from your Google Sheet.
