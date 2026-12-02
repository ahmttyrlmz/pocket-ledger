# Pocket Ledger

A mobile-first, offline-ready personal ledger built by **Ahmet Yorulmaz**. Track income and expenses, set category budgets, understand a month at a glance, and take your data with you.

**Open the app:** [Portfolio demo](https://ahmttyrlmz.github.io/apps/ledger/)

## What works

- Create, edit, search, filter, delete, and undo the deletion of income and expense entries.
- View calculated monthly income, expenses, balance, category shares, and average expense.
- Set or update a budget for a category and month. Overspending is shown explicitly, rather than capped to a misleading “100%”.
- Choose one of EUR, USD, TRY, or GBP before adding data. A ledger has one currency; there are no invented exchange rates or mixed-currency totals.
- Save in IndexedDB, with atomic writes and revision checks that reject stale updates from a second tab.
- Download a complete JSON backup, restore only after full validation and confirmation, or export entries to CSV.
- Explore an explicitly labelled sample ledger without automatically adding sample records to personal data.
- Install as a progressive web app in supporting browsers and reopen the cached app without a connection after its initial successful online load.
- Use a responsive interface with labelled inputs, keyboard-accessible dialogs, visible focus, reduced-motion support, and mobile bottom navigation.

## Run locally

There is no build step and no runtime framework dependency. Serve this folder over HTTP:

```bash
python -m http.server 8000
```

Open `http://localhost:8000`. Do not open `index.html` as a `file://` URL: ES modules and service workers require an HTTP origin. Deployment requires HTTPS for offline installation; localhost is allowed for development.

```bash
npm test
npm run check
```

Node.js 22 is used by the GitHub Actions checks. No package installation is required for these commands.

## Architecture

| File | Responsibility |
| --- | --- |
| `core.mjs` | Pure calculations, integer amount parsing, filtering, budgets, validation, CSV output, and labelled fixtures |
| `storage.mjs` | IndexedDB transactions and revision-based conflict prevention |
| `app.mjs` | DOM rendering, forms, accessible dialogs, file import/export, installation, and persistence state |
| `style.css` | Mobile-first app layout, responsive desktop layout, dark green and mint design |
| `sw.js` | Versioned, scope-specific app-shell cache and offline navigation |
| `manifest.webmanifest` | App identity, relative scope/start URL, installation icons, and standalone display |
| `core.test.mjs` | Data integrity and calculation regression tests |

The data schema is a versioned object containing `currency`, `transactions`, and `budgets`. A transaction amount is a positive integer in minor units (for example, `1250` means EUR 12.50); its `type` determines whether it contributes to income or expenses. This avoids cumulative floating-point errors in sums. Only two-decimal currencies are offered.

A single IndexedDB record stores the complete validated ledger. Each write reads the current revision in the same read/write transaction before replacing it. If another tab saved first, the write aborts and asks the user to reload. The interface only changes its committed state after IndexedDB confirms success. Invalid storage does not cause an automatic empty reset. Exports read the latest committed database snapshot, so another tab's saved entries are included even when the exporting tab's display is older.

All user-entered text is rendered through `textContent`. JSON imports reject unsupported schema fields, duplicate IDs, duplicate category/month budgets, impossible dates, invalid timestamps, unsafe integer amounts, and unknown currencies/categories before any write. CSV text is quoted and spreadsheet formula prefixes are escaped with an apostrophe.

## Offline behavior and updates

The app shell contains only local files; there are no fonts, scripts, analytics, or API calls to external runtime services. The service worker has a cache prefix derived from its registration scope, so it only removes this app's older shell caches. It does not cache transaction data: IndexedDB handles that separately.

The service worker serves its complete cached shell consistently. **Bump the shell version in `sw.js` whenever a release changes cached HTML, JavaScript, CSS, icons, or the manifest.** A new service-worker installation populates all required assets before activation. Opening the app once online is required before it can work offline. Installation menus and availability vary by browser; this project does not claim App Store or Play Store distribution.

## Data and practical limits

- Data is saved in the current browser profile on the current origin. There is no cloud backup, account, bank connection, or cross-device synchronization.
- Browser data can be cleared or evicted. Private browsing may limit or remove storage. The **Your data** screen provides a full JSON backup; export one before clearing data or changing devices.
- Browser-local storage is not encryption. People with access to the same unlocked browser profile may be able to access its data. No claim of a secure vault is made.
- Import size is limited to 10 MB to avoid loading an unexpectedly large file. A single amount must be between 0.01 and 99,999,999.99. Aggregate totals are checked against JavaScript's exact integer range. These are explicit validation limits, not subscription tiers.
- Categories are a fixed, documented list in this first version. Currency cannot change while a ledger has entries or budgets, because changing a label would not convert amounts.
- Undo applies to the last deleted entry or removed budget in the current session, until another successful write. Clearing the entire ledger and restoring a backup require confirmation.
- Financial figures are personal records, not investment, tax, or financial advice. The app does not verify bank balances.

## Verification

The core test suite covers exact decimal parsing, malformed amounts, leap days and invalid date rollover, month boundaries, income/expense separation, overspending, updating a budget, combined filters, backup round trips, invalid schemas, duplicate IDs, duplicate budgets, large files, CSV formula injection, empty reports, and integer overflow.

Browser integration tests are maintained in the portfolio repository, where this app is deployed alongside the other demos. Those checks exercise UI entry creation, reload persistence, budgets, backup validation, and offline reload. Passing a browser check is not a claim that every physical phone or browser version has been tested.

## References

- [MDN: Making PWAs installable](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)
- [MDN: Offline and background operation](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation)
- [MDN: Using IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB)

## License and development

MIT © 2026 Ahmet Yorulmaz. Preserve the copyright and license when reusing the code. Development is AI-assisted; see [NOTICE.txt](NOTICE.txt). The project is an educational implementation with a working application, not a claim of independently authored original financial research.
