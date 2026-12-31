# Maintain the illustrated help centre

Run from the root of the public checkout with Node 24, npm dependencies installed and a Playwright Chromium browser (Chrome on Windows).

1. Update `scripts/handbook/topics.txt`. Chapter lines start with # and contain a title, introduction and scope. Topic fields are separated by pipes. Use a stable ID, title, steps separated by ~, expected result, advice, optional screenshot stem and optional reference. Use - for no screenshot. Asterisks mark controls and square brackets link to another topic ID.
2. Run `npm run build`. To update the pictures, run `node scripts/handbook/capture.mjs` or pass group names such as `look inbox`. This loads only built assets and fictional responses in an isolated browser. Never use a private checkout or actual customer records for screenshots. Review each capture including the orange outline and visible labels. Check the screenshots against the current version.
3. Run `node scripts/handbook/build.mjs` to generate the help page, GitHub chapters and ZIP. The web assets and CSS are under `apps/dashboard/public/help/`. Keep them together. To host the guide independently copy that directory to a static web server with index.html enabled.
4. Run `npm run build` again, then `node scripts/handbook/check.mjs`. To check a separately unpacked ZIP, pass its directory to the last command. Check the topic and image counts, update README links, confirm the installation commit exists on GitHub and review any count changes in the browser test.
5. Commit the reviewed sources, help directory, Markdown chapters and the specific guide ZIP. ZIPs are ignored by default. Keep other archives private.
