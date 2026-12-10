#!/usr/bin/env node
/*
  Offer data check
  ----------------
  Validates the weekly offer data against the formats in data/README.md, so a broken
  file is caught before it goes live (the weekly site refresh runs this before it
  commits, and the GitHub Action runs it again before every deploy).

    data/cards.json       Credit Card Bonus offers (each card must also be in the
                          card catalog, data/benefits/, which supplies its fee,
                          earn rates, credits and perks)
    data/transfers.json   transfer bonuses
    data/banks.json       Bank Account Bonus offers
    data/referrals.json   referral links (ids are only warned about: a card or account
                          can leave the offer pages while its link stays)
    data/history.json     past offers by month
    data/changes.json     the home page's "what changed this week"

  Plain Node, no packages. Exit code 1 on errors; warnings don't fail.

    node scripts/check-offers.js
*/

'use strict';

var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var errors = [];
var warnings = [];

function readJson(rel) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  } catch (e) {
    errors.push(rel + ': ' + e.message);
    return null;
  }
}

function isDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
}
function isMonth(s) { return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s); }
function isNum(n) { return typeof n === 'number' && isFinite(n); }
function isText(s) { return typeof s === 'string'; }
function isBool(b) { return typeof b === 'boolean'; }
function fileExists(rel) { return fs.existsSync(path.join(ROOT, rel)); }

/*
  Check one object against a field list. Each field is [name, test, description].
  Missing fields and fields not on the list are errors.
*/
function checkFields(obj, fields, where) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    errors.push(where + ': must be an object');
    return;
  }
  var names = fields.map(function (f) { return f[0]; });
  fields.forEach(function (f) {
    if (!(f[0] in obj)) errors.push(where + ': missing "' + f[0] + '"');
    else if (!f[1](obj[f[0]])) errors.push(where + ': "' + f[0] + '" must be ' + f[2]);
  });
  Object.keys(obj).forEach(function (k) {
    if (names.indexOf(k) < 0) errors.push(where + ': unknown field "' + k + '" (see data/README.md)');
  });
}

function uniqueIds(list, where) {
  var seen = {};
  list.forEach(function (x) {
    if (seen[x.id]) errors.push(where + ': id "' + x.id + '" is used twice');
    seen[x.id] = true;
  });
}

var snake = [function (s) { return /^[a-z0-9_]+$/.test(s || ''); }, 'snake_case text'];
var https = [function (s) { return /^https:\/\//.test(s || ''); }, 'an https address'];
var dateOrBlank = [function (s) { return s === '' || isDate(s); }, 'YYYY-MM-DD or ""'];
var text = [isText, 'text'];
var nonEmpty = [function (s) { return isText(s) && s.trim() !== ''; }, 'non-empty text'];
var num = [isNum, 'a number'];
var positive = [function (n) { return isNum(n) && n > 0; }, 'a number above 0'];
var bool = [isBool, 'true or false'];
var textList = [function (a) { return Array.isArray(a) && a.every(isText); }, 'a list of text'];
function oneOf(values) { return [function (v) { return values.indexOf(v) >= 0; }, 'one of ' + values.join(', ')]; }
function f(name, rule) { return [name, rule[0], rule[1]]; }

/* ─── Card catalog ids (data/benefits/) ─── */

var catalog = {};
var index = readJson('data/benefits/index.json');
if (index) {
  (index.issuers || []).forEach(function (iss) {
    var file = readJson('data/benefits/' + iss.id + '.json');
    ((file && file.cards) || []).forEach(function (c) { catalog[c.id] = { card: c, issuer: iss.name }; });
  });
}

/* ─── cards.json ─── */

var CARD_FIELDS = [
  f('id', snake), f('segment', oneOf(['personal', 'business'])), f('card', nonEmpty), f('short', nonEmpty),
  f('issuer', nonEmpty), f('program', nonEmpty), f('kind', nonEmpty), f('url', https), f('image', text),
  f('bonus_points', positive), f('as_high_as', bool), f('bonus_extra', text), f('spend', positive), f('months', positive),
  f('ends', dateOrBlank), f('best_ever', positive), f('best_note', text),
  f('first_year_fee', [function (v) { return v === null || (isNum(v) && v >= 0); }, 'null (regular fee) or a number']),
  f('fee_note', text), f('cpp', positive), f('rule_family', text),
  f('amex_credit', bool), f('chase_524', bool), f('barclays', bool), f('verified', nonEmpty)
];

var cardsFile = readJson('data/cards.json');
var cardIds = {};
if (cardsFile) {
  if (!isDate(cardsFile.updated)) errors.push('cards.json: "updated" must be YYYY-MM-DD');
  var cards = cardsFile.cards || [];
  if (!cards.length) errors.push('cards.json: no cards');
  uniqueIds(cards, 'cards.json');
  cards.forEach(function (c, i) {
    var where = 'cards.json ' + (c.id || '#' + i);
    checkFields(c, CARD_FIELDS, where);
    cardIds[c.id] = c;
    if (c.image && !fileExists(c.image)) errors.push(where + ': image ' + c.image + ' not found');
    var k = catalog[c.id];
    if (!k) {
      errors.push(where + ': not in the card catalog (data/benefits/). Add it there with the same id: the page takes its fee, earn rates, credits and perks from the catalog');
    } else {
      if (k.issuer !== c.issuer) errors.push(where + ': issuer "' + c.issuer + '" but the catalog files it under "' + k.issuer + '"');
      if (c.segment !== k.card.segment) errors.push(where + ': segment differs from the catalog (' + k.card.segment + ')');
      if (isNum(c.first_year_fee) && c.first_year_fee >= k.card.fee) {
        errors.push(where + ': first_year_fee ' + c.first_year_fee + ' is not below the regular fee ' + k.card.fee + '; use null when the first year costs the regular fee');
      }
    }
  });
}

/* ─── transfers.json ─── */

var TRANSFER_FIELDS = [
  f('id', snake), f('program', nonEmpty), f('partner', nonEmpty), f('bonus_pct', positive), f('base_ratio', positive),
  f('ends', dateOrBlank), f('note', text), f('sweet_spot', text),
  f('partner_points', [function (n) { return isNum(n) && n >= 0; }, 'a number, 0 if none'])
];
var transfers = readJson('data/transfers.json');
if (transfers) {
  if (!isDate(transfers.updated)) errors.push('transfers.json: "updated" must be YYYY-MM-DD');
  if (!isText(transfers.note)) errors.push('transfers.json: "note" must be text');
  uniqueIds(transfers.transfers || [], 'transfers.json');
  (transfers.transfers || []).forEach(function (t, i) {
    checkFields(t, TRANSFER_FIELDS, 'transfers.json ' + (t.id || '#' + i));
  });
}

/* ─── banks.json ─── */

var tiersRule = [function (list) {
  return Array.isArray(list) && list.length > 0 && list.every(function (t, i) {
    return t && isNum(t.need) && isNum(t.bonus) && Object.keys(t).length === 2 && (i === 0 || t.need > list[i - 1].need);
  });
}, 'a list of { "need", "bonus" }, smallest need first'];

var BANK_FIELDS = [
  f('id', snake), f('segment', oneOf(['personal', 'business'])), f('type', oneOf(['checking', 'savings'])),
  f('bank', nonEmpty), f('logo', nonEmpty), f('account', nonEmpty), f('short', nonEmpty), f('url', https),
  f('referral_only', bool), f('requirement', oneOf(['direct_deposit', 'deposit'])), f('tiers', tiersRule),
  f('points', num), f('program', text), f('cpp', num), f('days', positive),
  f('hold_days', [function (n) { return isNum(n) && n >= 0; }, 'a number, 0 for direct deposit offers']),
  f('steps', textList), f('monthly_fee', num), f('fee_waiver', text), f('ends', dateOrBlank),
  f('rule_short', nonEmpty), f('eligibility', nonEmpty), f('payout', nonEmpty), f('notes', textList), f('verified', nonEmpty)
];
var banks = readJson('data/banks.json');
var bankIds = {};
if (banks) {
  if (!isDate(banks.updated)) errors.push('banks.json: "updated" must be YYYY-MM-DD');
  uniqueIds(banks.accounts || [], 'banks.json');
  (banks.accounts || []).forEach(function (a, i) {
    var where = 'banks.json ' + (a.id || '#' + i);
    checkFields(a, BANK_FIELDS, where);
    bankIds[a.id] = a;
    if (a.logo && !fileExists(a.logo)) errors.push(where + ': logo ' + a.logo + ' not found');
    if (a.points > 0 && !(a.program && a.cpp > 0)) errors.push(where + ': points bonuses need "program" and "cpp"');
  });
}

/* ─── referrals.json ─── */

var referrals = readJson('data/referrals.json');
if (referrals) {
  var refIds = {};
  (referrals.groups || []).forEach(function (g, gi) {
    var gw = 'referrals.json group ' + (g.id || '#' + gi);
    if (!g.id || !isText(g.title) || !Array.isArray(g.items)) errors.push(gw + ': needs "id", "title" and "items"');
    (g.items || []).forEach(function (item, ii) {
      var where = gw + ' ' + (item.id || '#' + ii);
      if (refIds[item.id]) errors.push(where + ': id is used twice');
      refIds[item.id] = true;
      if (!/^https:\/\//.test(item.url || '')) errors.push(where + ': url must be an https address');
      if (item.image && !fileExists(item.image)) errors.push(where + ': image ' + item.image + ' not found');
      if (item.logo && !fileExists(item.logo)) errors.push(where + ': logo ' + item.logo + ' not found');
      (item.card_ids || []).forEach(function (id) {
        if (!cardIds[id] && !catalog[id]) warnings.push(where + ': card id "' + id + '" is in neither cards.json nor the card catalog');
      });
      (item.account_ids || []).forEach(function (id) {
        if (!bankIds[id]) warnings.push(where + ': account "' + id + '" is not in banks.json right now');
      });
    });
  });
}

/* ─── history.json ─── */

function checkOffers(list, key, where) {
  if (!Array.isArray(list)) { errors.push(where + ': "offers" must be a list'); return; }
  list.forEach(function (o, i) {
    if (!o || !isMonth(o.month) || !isNum(o[key]) || Object.keys(o).length !== 2) {
      errors.push(where + ' offers[' + i + ']: must be { "month": "YYYY-MM", "' + key + '": number }');
    } else if (i && o.month <= list[i - 1].month) {
      errors.push(where + ': months must be in order, one entry per month (' + o.month + ')');
    }
  });
}
var history = readJson('data/history.json');
if (history) {
  if (history.updated !== '' && !isDate(history.updated)) errors.push('history.json: "updated" must be YYYY-MM-DD');
  Object.keys(history.cards || {}).forEach(function (id) {
    var h = history.cards[id];
    if (!isText(h.source)) errors.push('history.json cards.' + id + ': "source" must be text');
    checkOffers(h.offers, 'points', 'history.json cards.' + id);
  });
  Object.keys(history.banks || {}).forEach(function (id) {
    checkOffers(history.banks[id].offers, 'bonus', 'history.json banks.' + id);
  });
  Object.keys(cardIds).forEach(function (id) {
    if (!(history.cards || {})[id]) warnings.push('history.json: no history for card ' + id + ' yet (scripts/weekly-log.js adds it)');
  });
}

/* ─── changes.json ─── */

var PAGES = ['credit-card-bonus', 'card-benefits', 'bank-account-bonus'];
var changes = readJson('data/changes.json');
if (changes) {
  if (changes.updated !== '' && !isDate(changes.updated)) errors.push('changes.json: "updated" must be YYYY-MM-DD');
  (changes.weeks || []).forEach(function (w, i) {
    var where = 'changes.json weeks[' + i + ']';
    if (!isDate(w.date)) errors.push(where + ': "date" must be YYYY-MM-DD');
    if (i && w.date >= changes.weeks[i - 1].date) errors.push(where + ': weeks must be newest first');
    (w.items || []).forEach(function (item, j) {
      if (PAGES.indexOf(item.page) < 0 || !isText(item.text) || !item.text) {
        errors.push(where + ' items[' + j + ']: must be { "page": one of ' + PAGES.join(', ') + ', "text" }');
      }
    });
  });
}

/* ─── Report ─── */

warnings.forEach(function (w) { console.log('warning: ' + w); });
errors.forEach(function (e) { console.log('ERROR: ' + e); });
console.log('Offer data: ' + Object.keys(cardIds).length + ' cards, ' + ((transfers && transfers.transfers) || []).length +
  ' transfer bonuses, ' + Object.keys(bankIds).length + ' bank accounts; ' + errors.length + ' errors, ' + warnings.length + ' warnings.');
process.exit(errors.length ? 1 : 0);
