# ayochillout.com system design

A static site on GitHub Pages (custom domain in `CNAME`). There is no server of its
own: every page is fixed HTML, and its script reads JSON files from `data/` and draws
the content. One weekly scheduled Claude task, the **weekly site refresh**, rechecks the
offers and the card catalog on the issuers' own pages, logs what changed, validates the
data and pushes it. A GitHub Action re-runs the checks on every push and deploys only
when they pass. The only outside service the browser talks to is Formspree (contact
form). The Card Benefits page keeps each visitor's card picks in their own browser.

## Architecture

```mermaid
flowchart LR
  subgraph Visitor["Visitor's browser"]
    Pages["HTML pages<br/>index, about, contact,<br/>credit-card-bonus, card-benefits,<br/>bank-account-bonus, referrals"]
    Head["js/theme.js + js/i18n.js (in head)<br/>i18n-zh-tw.js loaded only in Chinese"]
    Scripts["script.js (nav menu, reveal, theme button)<br/>js/card-catalog.js (shared)<br/>js/&lt;page&gt;.js"]
    LS[("localStorage<br/>theme, lang,<br/>card-benefits")]
  end

  subgraph GH["GitHub"]
    Repo[("main branch")]
    Action["Action: check data,<br/>then deploy"]
    subgraph Pages_["GitHub Pages (ayochillout.com)"]
      Static["HTML, CSS, JS, images"]
      Data[("data/*.json<br/>cards, transfers, banks, referrals,<br/>history, changes")]
      Benefits[("data/benefits/<br/>card catalog: index + one file per issuer")]
    end
  end

  subgraph Mac["Arthur's Mac (Claude app)"]
    Task["Weekly site refresh<br/>(Mon 1:30 AM)"]
    Checks["scripts/check-offers.js<br/>scripts/check-benefits.js"]
    Log["scripts/weekly-log.js<br/>(history + changes)"]
  end

  Formspree["Formspree<br/>(contact form)"]
  Issuers["Issuer and bank pages,<br/>Doctor of Credit, Roame"]
  Arthur["Arthur (by hand:<br/>referrals.json, site code)"]

  Pages --> Head
  Pages --> Scripts
  Scripts -- fetch --> Data
  Scripts -- fetch --> Benefits
  Static -- serves --> Pages
  Head <--> LS
  Scripts <--> LS
  Scripts -- POST message --> Formspree
  Task -- reads --> Issuers
  Task -- edits --> Data
  Task -- edits --> Benefits
  Task -- runs --> Log
  Task -- runs --> Checks
  Task -- "commit + push<br/>(weekly commits only)" --> Repo
  Task -. "phone/desktop notification<br/>only when Arthur must act" .-> Arthur
  Arthur -- commits --> Repo
  Repo -- push --> Action
  Action -- runs --> Checks
  Action -- "deploy if checks pass" --> Pages_
```

## Main flows

### Weekly site refresh (one task, three parts)

```mermaid
sequenceDiagram
  participant T as Weekly site refresh
  participant W as Issuer / bank sites
  participant C as data/benefits (catalog)
  participant L as weekly-log.js
  participant K as check scripts
  participant R as GitHub (main)
  participant A as GitHub Action
  participant P as GitHub Pages
  Note over T: Part A: card offers + transfer bonuses
  T->>W: Read each card's offer page and referral links
  T->>C: Fee / earn / credits differ on the offer page? Update that card, checked = today
  T->>T: Update cards.json, transfers.json
  Note over T: Part B: bank bonuses
  T->>W: Read each bank's offer page and referral links
  T->>T: Update banks.json
  Note over T: Part C: card benefits audit
  T->>K: check-benefits.js --due 8
  K-->>T: Most overdue cards (tiers A 3 mo, B 6 mo, C 12 mo)
  T->>W: Doctor of Credit headlines, then the due cards' own pages
  T->>C: Update those cards, checked = today
  Note over T: Write back once
  T->>L: weekly-log.js (compare with last commit)
  L-->>T: history.json gets this month's offers, changes.json gets this week's list
  T->>K: check-offers.js + check-benefits.js (must pass)
  T->>R: Commit "Weekly site refresh: date", push if every unpushed commit is a weekly one
  R->>A: push
  A->>K: Run both checks again
  A->>P: Deploy only if they pass
```

### Visitor on Credit Card Bonus

```mermaid
sequenceDiagram
  participant V as Visitor
  participant J as js/credit-card-bonus.js
  participant D as data/*.json
  participant C as js/card-catalog.js
  participant B as data/benefits/
  V->>J: Open /credit-card-bonus
  J->>D: fetch cards.json, transfers.json, referrals.json, history.json
  J->>C: load(issuers of the listed cards)
  C->>B: index.json + only those issuers' files
  C-->>J: Fee, earn rates, credits, perks by card id
  J-->>V: Ranked cards (details folded), chart, sparklines, transfer table
  V->>J: Answer the bonus checker (kept in memory only)
  J-->>V: Filter to cards that fit
```

### Visitor on Bank Bonus

```mermaid
sequenceDiagram
  participant V as Visitor
  participant J as js/bank-account-bonus.js
  participant D as data/banks.json + referrals.json
  V->>J: Open /bank-account-bonus
  J->>D: fetch
  J-->>V: Accounts ranked by what $3,000/mo direct deposit or a $25,000 deposit would earn
  V->>J: Answer the checker (kept in memory only)
  J-->>V: Re-rank by the bonus they could actually earn
```

### Visitor on Card Benefits

```mermaid
sequenceDiagram
  participant V as Visitor
  participant J as js/card-benefits.js
  participant C as js/card-catalog.js
  participant L as localStorage "card-benefits"
  V->>J: Open /card-benefits
  J->>L: Load saved card picks
  J->>C: load() every issuer file
  V->>J: Search, pick a bank chip, show closed cards, tick their cards
  J->>L: Save picks
  J-->>V: Which card to use (best rate per category), card tiles
```

### Home page

```mermaid
sequenceDiagram
  participant V as Visitor
  participant H as js/home.js
  participant D as data/changes.json + cards.json
  V->>H: Open /
  H->>D: fetch
  H-->>V: "What changed this week" (newest week), record-high bonus gallery
```

## Data model

```mermaid
erDiagram
  CARDS_JSON ||--o{ OFFER_CARD : cards
  OFFER_CARD ||--|| BENEFIT_CARD : "same id (fee, earn, credits, perks)"
  HISTORY_JSON ||--o{ CARD_HISTORY : cards
  HISTORY_JSON ||--o{ BANK_HISTORY : banks
  CARD_HISTORY }o--|| OFFER_CARD : "id"
  BANK_HISTORY }o--|| ACCOUNT : "id"
  CHANGES_JSON ||--o{ WEEK : weeks
  WEEK ||--o{ CHANGE : items
  TRANSFERS_JSON ||--o{ TRANSFER : transfers
  BANKS_JSON ||--o{ ACCOUNT : accounts
  ACCOUNT ||--o{ TIER : tiers
  REFERRALS_JSON ||--o{ GROUP : groups
  GROUP ||--o{ REFERRAL : items
  REFERRAL }o--o{ OFFER_CARD : "card_ids"
  REFERRAL }o--o{ ACCOUNT : "account_ids"
  BENEFITS_INDEX ||--o{ CATEGORY : categories
  BENEFITS_INDEX ||--o{ ISSUER_FILE : issuers
  ISSUER_FILE ||--o{ BENEFIT_CARD : cards
  BENEFIT_CARD ||--o{ EARN_RATE : earn
  BENEFIT_CARD ||--o{ CREDIT : credits
  EARN_RATE }o--o{ CATEGORY : cats
  VISITOR_STATE }o--o{ BENEFIT_CARD : "cards (ids)"

  OFFER_CARD {
    string id
    string segment
    number bonus_points
    number best_ever
    number first_year_fee "null = regular fee"
    number cpp
  }
  CARD_HISTORY {
    string source
    array offers "month, points"
  }
  BANK_HISTORY {
    array offers "month, bonus (top tier)"
  }
  WEEK {
    string date
  }
  CHANGE {
    string page "credit-card-bonus, card-benefits, bank-account-bonus"
    string text
  }
  BENEFIT_CARD {
    string id
    bool offered
    number fee
    string net "visa, mastercard, amex, discover or null"
    bool ftf "null if not confirmed"
    string source
    string checked
    array perks
  }
  CATEGORY {
    string id
    string label
    array nets "optional: networks accepted (Costco)"
    string also "optional: category whose rates also count"
  }
  EARN_RATE {
    number r
    string u
    string brand
    object rot
  }
  CREDIT {
    string id
    number amt
    string cad
    bool enroll
  }
  VISITOR_STATE {
    string storage "localStorage card-benefits"
    array cards "card ids"
  }
```

Field-by-field definitions are in [`data/README.md`](../data/README.md).

## Changelog

- 2026-12-08: Chart created. Added the Card Benefits page (`/card-benefits`, `data/benefits.json`, `js/card-benefits.js`).
- 2026-12-08: Simplified Card Benefits to the card picker, "Which card to use" and card tiles. The credit countdown, fee tracking, certificates and backup were removed for now (saved locally in `.claude/archive/`). Visitor storage now holds only card picks.
- 2026-12-09: Card catalog expanded to every rewards card from the 9 issuers (157 cards) and split into `data/benefits/index.json` plus one file per issuer, each card with its `source` page, `checked` date and `offered` flag. Added `scripts/check-benefits.js` and the weekly card benefits audit task, which rechecks only overdue cards (tiers A/B/C: 3/6/12 months) and cards named in the week's card news.
- 2026-12-09: Added Costco rows to "Which card to use" (warehouse, gas, Costco.com). Cards now carry their network (`net`), and categories can limit rows to the networks a store accepts (`nets`). All 21 unconfirmed foreign transaction fees were confirmed from issuer fee tables. The three weekly website tasks now run Mondays at 1:30 AM.
- 2026-12-09: The three weekly tasks merged into one **weekly site refresh** (Mon 1:30 AM; it notifies Arthur only when he must act). The card catalog is now the only home of each card's fee, earn rates, credits and perks: `cards.json` keeps the welcome offers and the Credit Card Bonus page joins the catalog in (`js/card-catalog.js`, shared with Card Benefits). Offer history moved to `data/history.json` (cards and banks, append-only), and `data/changes.json` feeds a new "What changed this week" section on Home; both written by `scripts/weekly-log.js`. Added `scripts/check-offers.js` and a GitHub Action that runs both checks and deploys only when they pass. Nav now has a Rewards menu; the Blog was removed. Theme follows the device until the visitor picks one (`js/theme.js`); the Chinese text loads only for Chinese visitors. Credit Card Bonus and Bank Bonus fold card details behind a Details row; Bank Bonus ranks by what a typical deposit earns; Card Benefits has bank chips and a closed-cards switch. Fixed the scroll reveal so tall blocks (the Card Benefits picker on phones) appear, and the first screen shows without a fade. Local preview: `node scripts/serve.js`.
