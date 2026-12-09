# ayochillout.com system design

A static site on GitHub Pages (custom domain in `CNAME`). There is no server of its
own: every page is fixed HTML, and its script reads JSON files from `data/` and draws
the content. Offer data is refreshed by two weekly scheduled Claude tasks that commit
and push the JSON. The only outside service the browser talks to is Formspree (contact
form). The Card Benefits page keeps each visitor's card picks in their own browser; its
card catalog is rechecked by a third weekly task, only for cards that are due.

## Architecture

```mermaid
flowchart LR
  subgraph Visitor["Visitor's browser"]
    Pages["HTML pages<br/>index, about, blog, contact,<br/>credit-card-bonus, card-benefits,<br/>bank-account-bonus, referrals"]
    Scripts["script.js (theme, reveal, nav)<br/>js/i18n.js + i18n-zh-tw.js<br/>js/&lt;page&gt;.js"]
    LS[("localStorage<br/>theme, lang,<br/>card-benefits")]
  end

  subgraph GH["GitHub Pages (ayochillout.com)"]
    Static["HTML, CSS, JS, images"]
    Data[("data/*.json<br/>cards, transfers, banks, referrals")]
    Benefits[("data/benefits/<br/>index + one file per issuer")]
  end

  subgraph Tasks["Scheduled Claude tasks"]
    CardTask["Credit card bonus<br/>weekly offer check (Mon)"]
    BankTask["Bank bonus<br/>weekly check (Mon)"]
    AuditTask["Card benefits<br/>weekly audit (Mon)"]
  end

  Check["scripts/check-benefits.js<br/>(validate + list due cards)"]

  Formspree["Formspree<br/>(contact form)"]
  Issuers["Issuer and bank<br/>offer pages"]
  Arthur["Arthur (by hand)"]

  Pages --> Scripts
  Scripts -- fetch --> Data
  Scripts -- fetch --> Benefits
  GH -- serves --> Pages
  Scripts <--> LS
  Scripts -- POST message --> Formspree
  CardTask -- reads --> Issuers
  BankTask -- reads --> Issuers
  CardTask -- commit + push<br/>cards.json, transfers.json --> Data
  BankTask -- commit + push<br/>banks.json --> Data
  Arthur -- edits --> Data
  AuditTask -- runs --> Check
  Check -- reads --> Benefits
  AuditTask -- "reads due cards' pages" --> Issuers
  AuditTask -- commit + push<br/>changed issuer files --> Benefits
```

## Main flows

### Weekly offer refresh

```mermaid
sequenceDiagram
  participant T as Weekly task
  participant W as Issuer / bank sites
  participant R as GitHub repo (main)
  participant P as GitHub Pages
  T->>W: Check each offer, bonus history, terms
  T->>R: Replace data/cards.json + transfers.json (or banks.json)
  T->>R: Commit, then push if every unpushed commit is a weekly-check commit
  R->>P: Pages rebuilds the site
```

### Weekly card benefits audit

```mermaid
sequenceDiagram
  participant T as Audit task
  participant C as check-benefits.js
  participant N as Card news (one page)
  participant W as Issuer card pages
  participant R as GitHub repo (main)
  T->>C: --due 6
  C-->>T: Most overdue cards (tier A 3 mo, B 6 mo, C 12 mo) + fee mismatches
  T->>N: Headlines of the past 7 days
  N-->>T: Cards announced as changed
  T->>W: Read only those cards' own pages
  T->>R: Update data/benefits/<issuer>.json, set checked dates
  T->>C: Validate (must pass)
  T->>R: Commit "Weekly card benefits audit" and push
```

### Visitor on an offer page (Credit Card Bonus, Bank Bonus, Referrals)

```mermaid
sequenceDiagram
  participant V as Visitor
  participant H as Page HTML
  participant J as Page script
  participant D as data/*.json
  V->>H: Open /credit-card-bonus
  H->>J: Load script.js, then page script
  J->>D: fetch cards.json, transfers.json, referrals.json
  D-->>J: Offers and referral links
  J-->>V: Draw ranked cards, chart, tables
  V->>J: Answer the bonus checker (kept in memory only)
  J-->>V: Filter to cards that fit
```

### Visitor on Card Benefits

```mermaid
sequenceDiagram
  participant V as Visitor
  participant J as js/card-benefits.js
  participant D as data/benefits/
  participant L as localStorage "card-benefits"
  V->>J: Open /card-benefits
  J->>L: Load saved card picks
  J->>D: fetch index.json, then each issuer file
  D-->>J: Categories, cards, earn rates, credits, sources
  V->>J: Tick the cards they have
  J->>L: Save picks
  J-->>V: Which card to use (best rate per category),<br/>card tiles with earn rates, credits, perks
```

## Data model

```mermaid
erDiagram
  CARDS_JSON ||--o{ OFFER_CARD : cards
  OFFER_CARD ||--o{ HISTORY_POINT : history
  OFFER_CARD ||--o{ EARN_TEXT : earn
  OFFER_CARD ||--o{ CREDIT_TEXT : credits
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
    number annual_fee
    number cpp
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
