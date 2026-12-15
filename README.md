# OmniSign

`npm ci` installs dependencies. Local and Vercel builds open the demo dashboard by default and save demo changes in the browser. `npm run build` type-checks the frontend and API and builds the Vercel application.

Run the cloud API and scheduling regression tests with Node.js 22 or newer using `node --experimental-transform-types --test tests/cloud.test.mjs`.

## Cloud setup

1. Set `VITE_OMNISIGN_DEMO=false` and the server variables from [.env.example](.env.example) in Vercel, then redeploy to enable admin login. Use an admin password of at least 16 characters. Configure Upstash Redis and use distinct `OMNISIGN_WORKSPACE_KEY` values for preview and production. For a cloud-backed local browser test, set the same variables in `.env.local` with a separate test workspace.
2. Configure an S3-compatible bucket that supports SigV4 browser POST policies and a separate HTTPS media origin that can read the objects. The admin API needs credentials scoped to `PutObject` under `omnisign/<workspace>/`. Allow POST from the app origin in the bucket CORS policy. The media origin must serve the corresponding object paths and support byte ranges for video. Media URLs are readable by anyone with the URL.
3. Set the Wizzo S3-compatible endpoint, bucket and credentials if the provider supplies them. The older Wizzo multipart upload API key cannot sign an S3 POST. Rotate that key if it was active when bundled in the frontend.
4. Sign in as admin. If this browser has data from the previous version, open the empty cloud workspace and use **Import OmniSign data saved in this browser**. Existing media URLs and display IDs are preserved.

## Pair and verify a display

1. Create a display, then open its settings and generate a pairing code. Open the permanent `/tv/<screen-id>` URL on the TV and enter that code within ten minutes.
2. Upload a JPG, PNG, WebP or MP4 up to 50 MB. Add it to the display playlist or a layout, then save. A connected player checks for changes about every five seconds. Reopen the player in the same TV browser to confirm it loads the saved assignment.
3. Test a schedule in the TV's local time zone. Publish a second layout, then roll it back to verify that the prior assignment is restored.

The browser player keeps its current configuration while retrying a dropped connection. Media delivery and playback after a browser restart require the app and media server to be reachable. A browser player restart reloads the page. Physical device controls and guaranteed offline media playback are separate deployment scope.
