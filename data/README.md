# Site data

The Credit Card Bonus page (`credit-card-bonus.html`), the Bank Account Bonus page
(`bank-account-bonus.html`), the Card Benefits page (`card-benefits.html`) and the
Referrals page (`referrals.html`) contain no offer content of their own. Their scripts in `js/` read
these files and draw everything. To update a page, change its data and leave the
HTML, CSS and JS alone.

| File | Who changes it | Used by |
|---|---|---|
| `cards.json` | Weekly site refresh, part A (welcome offers only) | Credit Card Bonus, Referrals, Home (bonus gallery) |
| `transfers.json` | Weekly site refresh, part A | Credit Card Bonus |
| `banks.json` | Weekly site refresh, part B. Nationwide offers only | Bank Account Bonus |
| `benefits/*.json` | Weekly site refresh: part C rechecks the most overdue cards; part A updates a card when its offer page shows a different fee, earn rate or credit | Card Benefits, Credit Card Bonus (fee, earn rates, credits, perks) |
| `history.json` | `scripts/weekly-log.js` only (run by the weekly site refresh) | Credit Card Bonus (offer-history sparkline) |
| `changes.json` | `scripts/weekly-log.js` only (run by the weekly site refresh) | Home ("What changed this week") |
| `referrals.json` | Arthur, by hand. The weekly refresh never edits it | Credit Card Bonus, Bank Account Bonus, Referrals |

The weekly site refresh is one scheduled Claude task (Mondays 1:30 AM). After writing
the week's data it runs `node scripts/weekly-log.js`, then both checks below, and
commits only data paths as "Weekly site refresh: <date>".

Checks (plain Node, no packages; exit code 1 on errors):

```bash
node scripts/check-offers.js
```

```bash
node scripts/check-benefits.js
```

The GitHub Action in `.github/workflows/deploy.yml` runs both on every push to `main`
and deploys to GitHub Pages only when they pass, so a broken file never goes live.

Preview locally with the small server in `scripts/` (pages opened straight from the
file system can't load JSON). It maps clean addresses such as `/about` to `about.html`,
as GitHub Pages does:

```bash
node scripts/serve.js
```

## cards.json

Only the welcome offers. Each card's annual fee, earn rates, statement credits and perks
come from the card catalog (`benefits/`, same `id`), which the Credit Card Bonus page
joins in when it loads. Every card here must be in the catalog with the same issuer name
and segment (`check-offers.js` fails otherwise). Offer history is in `history.json`.

```jsonc
{
  "updated": "2026-11-14",          // date the offers were checked (YYYY-MM-DD); not shown on the page
  "cards": [ /* one object per card, below */ ]
}
```

Each card:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Stable snake_case id. Never rename it: referrals and images match on it |
| `segment` | `"personal"` or `"business"` | Which toggle tab shows the card |
| `card`, `short` | string | Full name and short name (charts, checkboxes) |
| `issuer`, `program`, `kind` | string | Bank, rewards currency, for example "Transferable points" |
| `url` | string | The card's own application page, which must show this offer (not a general list of cards) |
| `image` | string | `images/cards/<id>.jpg` or `.png`, or `""` to show a placeholder |
| `bonus_points` | number | Current public welcome bonus |
| `as_high_as` | boolean | Offer is "as high as" (Amex personalized offers) |
| `bonus_extra` | string | Extra terms, or `""` |
| `spend`, `months` | number | Minimum spend and the months to reach it |
| `ends` | string | Offer end date `YYYY-MM-DD`, or `""` |
| `best_ever`, `best_note` | number, string | Best public bonus before today, with a short note |
| `first_year_fee` | number or null | `null` when the first year costs the regular fee (the catalog's `fee`). A number only when the first year is waived or reduced (for example 0); the page then crosses out the regular fee |
| `fee_note` | string | Only extra fee facts, such as "$249 per authorized user", or `""`. Never "Not waived", "No annual fee" or the first-year waiver, which the page shows itself |
| `cpp` | number | Cents per point used for the estimated value |
| `rule_family` | string | Groups cards that share a bonus rule (for example `ihg_personal`) |
| `amex_credit`, `chase_524`, `barclays` | boolean | Card counts toward the Amex 5-card limit (kept for reference; the checker doesn't ask about it), is subject to Chase 5/24, or is a Barclays card |
| `verified` | string | Where and when the offer was checked (for the weekly refresh; not shown on the page) |

From the catalog, the page shows: `fee` as the annual fee; each `earn` entry as a rate row
(entries with the same rate share a row, highest first); each `credits` entry with its
wording and yearly value (plus a Global Entry / TSA PreCheck credit when the card has
`ge`), totalled per year; `perks` and `notes` as Highlights.

A card is a record-high offer when `bonus_points >= best_ever`.

The home page gallery reads `segment`, `short`, `issuer`, `image`, `bonus_points`,
`as_high_as`, `best_ever` and `cpp`, so keep those on every card.

## history.json

Past offers by month, written only by `scripts/weekly-log.js`. Entries are never removed,
so a card or account that leaves the page keeps its history if it comes back.

```jsonc
{
  "updated": "2026-12-07",
  "cards": {
    "amex_platinum": {
      "source": "Upgraded Points",        // where the older months came from (not shown)
      "offers": [ { "month": "2026-11", "points": 175000 } ]   // oldest first, one per month
    }
  },
  "banks": {
    "chase_total_checking": { "offers": [ { "month": "2026-11", "bonus": 900 } ] }  // top tier, dollars
  }
}
```

Each weekly run adds this month's offer for every card in `cards.json` and every account
in `banks.json`; a later run in the same month updates that month's entry. Two or more
card entries draw the sparkline on the Credit Card Bonus page. Bank history isn't shown yet.

## changes.json

The home page's "What changed this week", written only by `scripts/weekly-log.js`, which
compares the folder's data with the last commit. Keeps the last 8 weeks, newest first;
a week with no changes adds nothing.

```jsonc
{
  "updated": "2026-12-07",
  "weeks": [
    {
      "date": "2026-12-07",
      "items": [
        { "page": "credit-card-bonus", "text": "Amex Gold Card: bonus up from 60,000 to 100,000 points" }
      ]
    }
  ]
}
```

`page` is `credit-card-bonus`, `card-benefits` or `bank-account-bonus` (the item links
there). The text stays in English, like other offer details.

## transfers.json

```jsonc
{
  "updated": "2026-11-14",
  "note": "…",                      // shown under the transfer table
  "transfers": [
    {
      "id": "chase_ihg",
      "program": "Chase Ultimate Rewards",
      "partner": "IHG One Rewards",
      "bonus_pct": 80,
      "base_ratio": 1,              // the page assumes 1:1; say any other ratio in "note"
      "ends": "2026-12-03",
      "note": "When it is worth it…",
      "sweet_spot": "…",            // "" to leave it out of the sweet spots grid
      "partner_points": 40000       // award price in partner points, 0 if none
    }
  ]
}
```

Bonuses whose `ends` date has passed are hidden automatically.

## banks.json

```jsonc
{
  "updated": "2026-11-17",          // date the offers were checked; not shown on the page
  "accounts": [ /* one object per account, below */ ]
}
```

Each account:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Stable snake_case id. Referral links match on it |
| `segment` | `"personal"` or `"business"` | Which toggle tab shows the account |
| `type` | `"checking"` or `"savings"` | The Checking / Savings filter (shown when a tab has both) |
| `bank`, `account`, `short` | string | Bank name, full account name, short name for the chart |
| `logo` | string | `images/banks/<bank>.png` or `.svg`, the bank's square logo (shown on a white tile). Every bank needs one |
| `url` | string | The bank's own offer page, which must show this bonus |
| `referral_only` | boolean | The bonus only comes through a referral link; `url` is then the account's page |
| `requirement` | `"direct_deposit"` or `"deposit"` | Direct deposits within `days`, or a deposit kept in the account |
| `tiers` | array of `{ "need": number, "bonus": number }` | Dollars needed and the cash bonus, one per tier. For points, `bonus` is the estimated dollar value |
| `points`, `program`, `cpp` | number, string, number | Points bonuses only (else 0, "", 0): points, rewards program, cents per point |
| `days` | number | Days to complete the requirement |
| `hold_days` | number | Days the money stays in the account if deposited right away (0 for direct deposit). Used for the "like X% a year" figure |
| `steps` | array of string | How to earn it, in order |
| `monthly_fee`, `fee_waiver` | number, string | Monthly fee (0 for none) and how to avoid it |
| `ends` | string | Offer end date `YYYY-MM-DD`, or `""` |
| `rule_short`, `eligibility` | string | Who can get the bonus: a short chip text and the full sentence |
| `payout` | string | When the bonus is paid |
| `notes` | array of string | Other facts worth knowing, or `[]` |
| `verified` | string | Where and when the offer was checked (not shown on the page) |

The checker works out the tier a visitor can reach: monthly direct deposit times
`days / 30`, or the cash they could deposit.

## referrals.json

`groups` become the sections of the Referrals page, in order. A group with no
`items` is hidden, so `bank-accounts` stays hidden until you add one.

Each item:

| Field | Meaning |
|---|---|
| `id` | Unique id for the entry |
| `name`, `issuer`, `note` | Shown on the Referrals page |
| `image` | Card art path in `images/cards/`, or `""` for a placeholder |
| `logo` | Bank accounts only (optional): a logo in `images/banks/`, shown when there is no `image` |
| `url` | Your referral link, exactly as the bank gave it |
| `card_ids` | Ids from `cards.json` this link covers. When one of them appears on the Credit Card Bonus page, its Apply button uses this link. Use `[]` for bank accounts. One link often covers several cards (every Amex link except Hilton lists all Amex personal and business cards), so list each card under the link whose landing page fits it best, and only once: if an id is under two links, the later one wins |
| `account_ids` | Bank accounts only: ids from `banks.json` this link covers, used by the Bank Account Bonus page's Open button |

## benefits/ (Card Benefits catalog)

The card catalog for the Card Benefits page: every rewards card (points, miles or cash
back, personal and business) from the issuers listed in `index.json`, including cards
closed to new applicants that people still hold. Visitors tick the cards they have;
their picks stay in their own browser (localStorage key `card-benefits`), never here.

- `index.json`: `categories` (rows of "Which card to use", in order; `everything` is the
  base rate) and `issuers` (`{ "id", "name" }`; the page loads `<id>.json` for each).
  A category may also have `nets` (only cards on these networks are listed, even at their
  base rate, as for Costco, which takes only Visa in its warehouses and at its pumps),
  `also` (another category whose rates count too: Costco gas also earns the gas rate) and
  `note` (shown in the row's Note column).
- `<issuer>.json`: `{ "issuer": "Chase", "cards": [ … ] }`, one file per issuer so a
  recheck reads and changes one small file.

Check the data with `node scripts/check-benefits.js` (no packages needed). It fails on
schema errors, warns about unconfirmed foreign transaction fees or missing rotating
categories, and lists the cards whose network is `null`. `--due 6` also prints the 6 cards most overdue for a recheck.

### Keeping it current

Benefits change a few times a year, so cards are rechecked on a schedule, not weekly:

| Tier | Which cards | Recheck after |
|---|---|---|
| A | Annual fee $250+ or 3+ statement credits | 3 months |
| B | Other cards with a fee | 6 months |
| C | No annual fee | 12 months |

The weekly site refresh (Mondays, part C) rechecks the most overdue cards plus any card
that week's card news says changed. Part A also updates a card whenever its offer page
shows a different fee, earn rate or credit. A card with an empty `checked` is due now.

### Each card

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Stable snake_case id. Never rename it: visitors' saved picks match on it. Reuse the `cards.json` / `referrals.json` id when the card is there too |
| `name`, `segment` | string | Card name without the bank's name; `"personal"` or `"business"` |
| `offered` | boolean | `false` when the issuer no longer takes applications (shown as "No longer offered"); keep the card while accounts are open |
| `fee` | number | Regular annual fee in dollars (ignore first-year waivers), 0 for none |
| `net` | string or null | `"visa"`, `"mastercard"`, `"amex"` or `"discover"`, from the issuer's own wording. `null` when it varies by account (most Capital One cards) or can't be confirmed; Costco rows then tell visitors to check the logo on their card |
| `ftf` | boolean or null | Charges a foreign transaction fee. `null` = the issuer's pages don't say; the page then tells visitors to check |
| `image` | string | Card art in `images/cards/`, or `""` for a plain tile |
| `source` | string | The issuer's own page the facts were read from (linked on the tile) |
| `checked` | string | Date the facts were last read from `source` (YYYY-MM-DD), or `""` if never |
| `earn` | array | Earn rates, below |
| `credits` | array | Statement credits, below |
| `perks`, `notes` | array of string | Shown on the tile. `notes` are short heads-ups about coming changes |
| `ge`, `cert`, `act` | | Optional: Global Entry/PreCheck credit amount (shown on Credit Card Bonus as a credit every 4 years), certificate name, rotating-category calendar (`{ "rule": "chase" \| "disc", "cats": { "2026-Q4": "…" } }`). `cert` and `act` are kept for a later credit tracker |

Each `earn` entry: `r` (rate), `u` (`"x"` points or `"%"` cash), `what` (wording), optional
`cap`, and exactly one of: `cats` (category ids from `index.json`; `[]` for a category
with no id), `brand` (an airline, hotel or store; gets its own row in "Which card to use"),
or `rot` (`{ "2026-Q4": { "dining": 7, "groceries": 5 } }`, rotating categories by quarter).
Exactly one entry per card has `"cats": ["everything"]`. Travel booked through the card's
own travel site is `portal`, not `flights` or `hotels`.

Each `credits` entry: `id` (stable within the card), `name`, `amt` (dollars per period),
`cad` (`m` monthly, `q` quarterly, `h` twice a year, `y` yearly, `a` each card year,
`o` one time with `end`), and optionally `dec` (a different December amount), `enroll`
(needs enrollment first) and `note`. Only real statement credits with a dollar amount:
spend-triggered vouchers, fee refunds and free nights go in `perks`.
