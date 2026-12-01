# Privacy

DeviceDeck has **no telemetry, analytics, accounts, advertising or automatic updater**. It does not send usage data anywhere.

## What stays on your computer

- `settings.json` in the app's config folder: recent projects, per-project layout/command, language, GitHub folder and owner, whether you accepted the first-run notice.
- Screenshots, in the folder you choose.
- Terminal output is kept in memory only.

## Network traffic you should know about

| When | Who talks to whom |
|---|---|
| You preview a page | The preview proxy fetches it from your dev server (loopback by default). The page itself may request anything its code asks for (CDNs, APIs, fonts). That traffic is the page's, made from your computer. |
| You enable *external hosts* | The proxy contacts the host you type, on your network or the internet. |
| You run *Sync GitHub projects* | `gh` and `git` contact github.com with your existing GitHub login. DeviceDeck does not see your credentials. |
| You click a documentation link | Your system browser opens the page (Apple documentation links only). |
| Commands you run in the terminal | Whatever they do (for example `npm install`). |

## Outside DeviceDeck's control

The previews and the app UI run in the system web engine (WKWebView on macOS, Microsoft Edge WebView2 on Windows). Those components are maintained by Apple and Microsoft and follow your operating system's own diagnostic and update settings. DeviceDeck cannot inspect or switch those off.
