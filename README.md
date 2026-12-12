# Upwork Job Quick Score

A Chrome extension that tells you in a few seconds whether an Upwork job is worth your Connects.

Open a job on Upwork and click the extension icon. It shows the client's details, the **exact** number of proposals (Upwork only shows a range like "20 to 50"), and a 0–100 score with a verdict: **APPLY**, **MAYBE** or **SKIP**.

<img width="341" height="609" alt="image" src="https://github.com/user-attachments/assets/2d8df77b-893b-49f1-a4fc-7c6c2c1f368b" />


> The data in the screenshot is made up.

## Features

- **Score on the icon.** The toolbar icon shows the score as a coloured badge: green = APPLY, amber = MAYBE, red = SKIP. You can see it without opening anything.
- **Exact proposal count**, read from Upwork's own job data instead of the rounded range.
- **Client details:** name (guessed from freelancer reviews), rating, location, payment and phone verification, hire rate, total spent, average hourly rate paid, and member since.
- **Live client clock** in the client's own timezone, with the difference from your time and whether they're likely awake (8am–9pm).
- **Job activity:** interviewing, already hired, invites sent, accepted invites, when the client last viewed the job, and Connects needed.
- **Green and red flags,** plus a "Why this score" breakdown.
- **Nothing is added to the page.** Everything is in the popup.
- **No permissions, no tracking, no servers.** Everything runs in your browser.

## Installation

The extension isn't on the Chrome Web Store, so you load it yourself. It takes about a minute.

### 1. Download it

**Option A: download a ZIP (no Git needed)**
1. On this repository's GitHub page, click the green **Code** button, then **Download ZIP**.
2. Unzip it somewhere you'll keep it, for example `Documents/upwork-job-quick-score`.

**Option B: clone with Git**
```bash
git clone https://github.com/abhishekanandok/upwork-job-quick-score.git
```

> Keep the folder where it is. Chrome loads the extension from that folder, so if you delete or move it, the extension stops working.

### 2. Load it in Chrome
1. Open `chrome://extensions` in the address bar.
2. Turn on **Developer mode** (top-right switch).
3. Click **Load unpacked**.
4. Select the folder that contains `manifest.json`.

   If you downloaded the ZIP, this is usually the inner folder, for example `upwork-job-quick-score-main`.

### 3. Pin the icon
Click the puzzle-piece icon in Chrome's toolbar and pin **Upwork Job Quick Score**, so the score badge is always visible.

### 4. Use it
1. Go to [upwork.com](https://www.upwork.com) and sign in.
2. Open a job. A full job page and the side panel on search or Best Matches both work.
3. The icon shows the score. Click it to see everything.

If Upwork tabs were already open before you installed the extension, reload them once.

### Other browsers
It works the same way in Edge, Brave, Opera and other Chromium browsers. In Edge, the page is `edge://extensions` and the toggle is called **Developer mode** in the left sidebar.

### Updating
- **ZIP:** download the new ZIP and replace the old folder's contents.
- **Git:** run `git pull`.

Then click the reload icon (↻) on the extension card in `chrome://extensions`.

## How the score works

Each signal earns points, and the total is scaled to 0–100.

| Signal | Max points | Full points when |
|---|---|---|
| Payment verified | 20 | verified |
| Phone verified | 5 | verified |
| Client rating | 15 | 4.8 or higher (new clients get half) |
| Hire rate | 15 | 70% or higher |
| Total spent | 10 | $10K or more |
| Competition (exact proposals) | 15 | 5 or fewer (more than 50 gets 0) |
| Nobody hired yet | 10 | 0 hires on this job |
| Interviews | 5 | none started yet |
| Account age | 5 | more than 1 year |

Two caps apply:
- If payment isn't verified, the score can't go above **40**.
- If someone is already hired, the score can't go above **45**.

The verdict follows the score: **70+ = APPLY**, **50–69 = MAYBE**, **below 50 = SKIP**.

To change the weights, edit `score()` in [`content.js`](content.js).

## How it works

Every Upwork job page includes its full job and client record inside the page, in a `<script id="__NUXT_DATA__">` tag. The data is in Nuxt 3's compressed "devalue" format. The extension decodes it and reads `vuex.jobDetails`:

| Shown as | Upwork field |
|---|---|
| Proposals (exact) | `job.clientActivity.totalApplicants` |
| Interviewing | `job.clientActivity.totalInvitedToInterview` |
| Already hired | `job.clientActivity.totalHired` |
| Invites sent / unanswered | `job.clientActivity.invitationsSent` / `unansweredInvites` |
| Last viewed | `job.clientActivity.lastBuyerActivity` |
| Payment / phone verified | `buyer.isPaymentMethodVerified` / `isPhoneVerified` |
| Rating, reviews, spent, hires | `buyer.stats.score`, `feedbackCount`, `totalCharges`, `totalAssignments` |
| Location and clock | `buyer.location.city`, `country`, `countryTimezone` |
| Member since | `buyer.company.contractDate` |
| Client name | guessed from `workHistory[].feedbackToClient.comment` |
| Connects | `connects.requiredConnects` |

- **Full job page:** the extension reads the data straight from the page.
- **Side panel on search or Best Matches:** it loads that job's page once in the background, using your own logged-in session, and caches it.
- **If that data isn't available:** it falls back to reading the visible page text, such as "Payment method verified" or "Proposals:". The popup's footer then says "From page text".

**Accepted invites** = invites sent − unanswered invites. Upwork doesn't show this number directly.

**Client name:** Upwork doesn't show it either, so the extension looks for names in what freelancers wrote about the client (for example, "Great working with Daniel"). It may be blank or wrong.

### Project files

```
manifest.json   Extension config (Manifest V3)
content.js      Runs on upwork.com: finds the job, decodes its data, scores it, updates the badge
popup.html/js   The popup shown when you click the icon
background.js   Sets the badge text and colour for each tab
icons/          Extension icons
```

## Privacy

- The extension requests **no Chrome permissions**.
- It only runs on `https://www.upwork.com/*`.
- Its only network request is to Upwork itself, to load the job page you're viewing.
- It sends nothing anywhere else, and stores nothing except Chrome's own badge state.

## Troubleshooting

| Problem | Fix |
|---|---|
| The popup says "Open an Upwork job" | Reload the Upwork tab. Tabs opened before installing don't have the extension yet. |
| There's no badge on the icon | Make sure a job's details are open, not just the job list. Then wait a second. |
| The footer says "From page text" | Upwork may have changed its data format. Basic info still works. Please open an issue. |
| Some fields show — | That field isn't on this job (for example, a new client with no reviews). |
| "Manifest file is missing" when loading | You selected the wrong folder. Pick the folder that directly contains `manifest.json`. |

The extension needs Upwork in **English** for the page-text fallback.

## Contributing

Issues and pull requests are welcome, especially if Upwork changes its page and something breaks. When you report a bug, include the job URL type (full page or side panel) and what the popup shows.

## Disclaimer

This is an independent project and isn't affiliated with or endorsed by Upwork. It only reads pages you open yourself while signed in, and doesn't automate any actions on Upwork. The score is a quick guide, not advice. Always read the job yourself before spending Connects.

## License

[MIT](LICENSE) © 2026 Abhishek Anand
