#!/usr/bin/env node
/*
  Card Benefits data check
  ------------------------
  Validates data/benefits/*.json (the Card Benefits page catalog) and reports which
  cards are due for a recheck. Plain Node, no packages, nothing sent anywhere.

    node scripts/check-benefits.js            check everything; exit code 1 on errors
    node scripts/check-benefits.js --due 6    also list the 6 most overdue cards (JSON)

  Recheck tiers (how long a card's facts are trusted after its "checked" date):
    A  annual fee $250+ or 3+ statement credits   3 months
    B  any other card with an annual fee           6 months
    C  no annual fee                              12 months
  A card with an empty "checked" has never been verified and is due now.

  Also compares each card's fee with data/cards.json (the weekly offer data) when
  both files have the card, so a fee change caught by the weekly offer check flags
  the card here without opening its page again.
*/

'use strict';

var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var DIR = path.join(ROOT, 'data', 'benefits');
var CADENCES = ['m', 'q', 'h', 'y', 'a', 'o'];
var SEGMENTS = ['personal', 'business'];
var TIER_MONTHS = { A: 3, B: 6, C: 12 };
var NETS = ['visa', 'mastercard', 'amex', 'discover'];
var CARD_KEYS = ['id', 'name', 'segment', 'offered', 'fee', 'net', 'ftf', 'image', 'source', 'checked',
  'earn', 'credits', 'perks', 'notes', 'ge', 'cert', 'act'];
var EARN_KEYS = ['r', 'u', 'what', 'cats', 'brand', 'rot', 'cap'];
var CREDIT_KEYS = ['id', 'name', 'amt', 'cad', 'dec', 'enroll', 'note', 'tip', 'end'];

var errors = [];
var warnings = [];

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    errors.push(path.relative(ROOT, file) + ': ' + e.message);
    return null;
  }
}

function isDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
}

function today() {
  var d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

function quarterKey(d) {
  return d.getUTCFullYear() + '-Q' + (Math.floor(d.getUTCMonth() / 3) + 1);
}

function tierOf(card) {
  if (card.fee >= 250 || (card.credits || []).length >= 3) return 'A';
  return card.fee > 0 ? 'B' : 'C';
}

function dueDate(card) {
  if (!card.checked) return null; // never checked: due now
  var d = new Date(card.checked + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + TIER_MONTHS[tierOf(card)]);
  return d;
}

function unknownKeys(obj, allowed, where) {
  Object.keys(obj).forEach(function (k) {
    if (allowed.indexOf(k) < 0) errors.push(where + ': unknown field "' + k + '"');
  });
}

/* ─── Load ─── */

var index = readJson(path.join(DIR, 'index.json'));
if (!index) finish();

var categoryIds = (index.categories || []).map(function (c) { return c.id; });
if (categoryIds.indexOf('everything') < 0) errors.push('index.json: categories must include "everything"');
(index.categories || []).forEach(function (c) {
  // Optional: nets (only cards on these networks are shown), also (a category whose rates also apply), note.
  (c.nets || []).forEach(function (n) { if (NETS.indexOf(n) < 0) errors.push('index.json ' + c.id + ': unknown network "' + n + '"'); });
  if (c.also && categoryIds.indexOf(c.also) < 0) errors.push('index.json ' + c.id + ': "also" names unknown category "' + c.also + '"');
});
var noNet = [];

var offers = {};
var cardsJson = readJson(path.join(ROOT, 'data', 'cards.json'));
if (cardsJson) cardsJson.cards.forEach(function (c) { offers[c.id] = c; });

var all = [];
var seen = {};
var now = today();
var qNow = quarterKey(now);

(index.issuers || []).forEach(function (iss) {
  var rel = 'data/benefits/' + iss.id + '.json';
  var file = readJson(path.join(ROOT, rel));
  if (!file) return;
  if (file.issuer !== iss.name) errors.push(rel + ': "issuer" should be "' + iss.name + '"');
  (file.cards || []).forEach(function (card, n) {
    var where = rel + ' ' + (card.id || '#' + n);
    checkCard(card, where);
    if (seen[card.id]) errors.push(where + ': id also used in ' + seen[card.id]);
    seen[card.id] = rel;
    all.push({ card: card, file: rel, issuer: iss.name });
  });
});

fs.readdirSync(DIR).forEach(function (f) {
  if (f === 'index.json' || !/\.json$/.test(f)) return;
  if (!(index.issuers || []).some(function (i) { return i.id + '.json' === f; })) {
    errors.push('data/benefits/' + f + ': not listed in index.json "issuers", so the page never loads it');
  }
});

/* ─── Checks ─── */

function checkCard(c, where) {
  unknownKeys(c, CARD_KEYS, where);
  if (!/^[a-z0-9_]+$/.test(c.id || '')) errors.push(where + ': id must be snake_case');
  if (!c.name) errors.push(where + ': name missing');
  if (SEGMENTS.indexOf(c.segment) < 0) errors.push(where + ': segment must be personal or business');
  if (typeof c.offered !== 'boolean') errors.push(where + ': offered must be true or false');
  if (typeof c.fee !== 'number' || c.fee < 0) errors.push(where + ': fee must be a number');
  if (c.net === null) noNet.push(c.id);
  else if (NETS.indexOf(c.net) < 0) errors.push(where + ': net must be one of ' + NETS.join(', ') + ', or null (varies or not confirmed)');
  if (c.ftf === null) warnings.push(where + ': foreign transaction fee not confirmed (ftf null)');
  else if (typeof c.ftf !== 'boolean') errors.push(where + ': ftf must be true, false or null (not confirmed)');
  if (typeof c.image !== 'string') errors.push(where + ': image must be a string ("" for none)');
  else if (c.image && !fs.existsSync(path.join(ROOT, c.image))) errors.push(where + ': image file ' + c.image + ' not found');
  if (!/^https:\/\//.test(c.source || '')) errors.push(where + ': source must be the https page the facts were checked on');
  if (c.checked !== '' && !isDate(c.checked)) errors.push(where + ': checked must be YYYY-MM-DD or ""');
  if (isDate(c.checked) && new Date(c.checked + 'T00:00:00Z') > now) errors.push(where + ': checked is in the future');

  if (!Array.isArray(c.earn) || !c.earn.length) {
    errors.push(where + ': earn must list at least one rate');
  } else {
    var base = false;
    c.earn.forEach(function (e, i) {
      var w = where + ' earn[' + i + ']';
      unknownKeys(e, EARN_KEYS, w);
      if (typeof e.r !== 'number' || e.r <= 0) errors.push(w + ': r must be a positive number');
      if (e.u !== 'x' && e.u !== '%') errors.push(w + ': u must be "x" or "%"');
      if (!e.what) errors.push(w + ': what missing');
      var kinds = ['cats', 'brand', 'rot'].filter(function (k) { return e[k] != null; });
      if (kinds.length !== 1) errors.push(w + ': needs exactly one of cats, brand or rot');
      (e.cats || []).forEach(function (cat) {
        if (categoryIds.indexOf(cat) < 0) errors.push(w + ': unknown category "' + cat + '"');
        if (cat === 'everything') base = true;
      });
      if (e.rot) {
        Object.keys(e.rot).forEach(function (q) {
          if (!/^\d{4}-Q[1-4]$/.test(q)) errors.push(w + ': rot key "' + q + '" must look like 2027-Q1');
          Object.keys(e.rot[q]).forEach(function (cat) {
            if (categoryIds.indexOf(cat) < 0) errors.push(w + ': unknown category "' + cat + '" in ' + q);
          });
        });
        if (!e.rot[qNow]) warnings.push(where + ': rotating categories for ' + qNow + ' are missing');
      }
    });
    if (!base) errors.push(where + ': earn needs a base rate (cats ["everything"])');
  }

  var creditIds = {};
  (c.credits || []).forEach(function (cr, i) {
    var w = where + ' credits[' + i + ']';
    unknownKeys(cr, CREDIT_KEYS, w);
    if (!cr.id) errors.push(w + ': id missing');
    else if (creditIds[cr.id]) errors.push(w + ': credit id "' + cr.id + '" repeats');
    creditIds[cr.id] = true;
    if (!cr.name) errors.push(w + ': name missing');
    if (typeof cr.amt !== 'number' || cr.amt < 0) errors.push(w + ': amt must be a number');
    if (CADENCES.indexOf(cr.cad) < 0) errors.push(w + ': cad must be one of ' + CADENCES.join(', '));
    if (cr.cad === 'o' && !isDate(cr.end)) errors.push(w + ': one-time credits need an end date');
    if (cr.cad === 'o' && isDate(cr.end) && new Date(cr.end + 'T00:00:00Z') < now) warnings.push(w + ': ended ' + cr.end + '; remove it');
  });

  ['perks', 'notes'].forEach(function (k) {
    if (c[k] != null && !(Array.isArray(c[k]) && c[k].every(function (x) { return typeof x === 'string'; }))) {
      errors.push(where + ': ' + k + ' must be a list of text');
    }
  });

  if (c.act && !c.act.cats[qNow]) warnings.push(where + ': activation categories for ' + qNow + ' are missing');

  var offer = offers[c.id];
  if (offer && offer.annual_fee !== c.fee) {
    warnings.push(where + ': fee $' + c.fee + ' but the weekly offer data says $' + offer.annual_fee + ' (recheck this card)');
  }
}

/* ─── Report ─── */

function finish() {
  warnings.forEach(function (w) { console.log('warning: ' + w); });
  errors.forEach(function (e) { console.log('ERROR: ' + e); });
  process.exit(errors.length ? 1 : 0);
}

var due = all.map(function (x) {
  var d = dueDate(x.card);
  return {
    id: x.card.id, file: x.file, name: x.issuer + ' ' + x.card.name, source: x.card.source,
    checked: x.card.checked || 'never', tier: tierOf(x.card),
    due: d ? d.toISOString().slice(0, 10) : 'now',
    overdueDays: d ? Math.round((now - d) / 864e5) : 99999
  };
}).filter(function (x) { return x.overdueDays >= 0; })
  .sort(function (a, b) { return b.overdueDays - a.overdueDays; });

// A fee mismatch with the weekly offer data makes a card due now.
warnings.forEach(function (w) {
  var m = /^data\/benefits\/\S+ (\S+): fee /.exec(w);
  if (!m || due.some(function (x) { return x.id === m[1]; })) return;
  var hit = all.filter(function (x) { return x.card.id === m[1]; })[0];
  due.unshift({ id: hit.card.id, file: hit.file, name: hit.issuer + ' ' + hit.card.name, source: hit.card.source,
    checked: hit.card.checked, tier: tierOf(hit.card), due: 'now (fee mismatch)', overdueDays: 99999 });
});

console.log(all.length + ' cards in ' + (index.issuers || []).length + ' issuer files; ' + due.length + ' due for a recheck.');
if (noNet.length) console.log(noNet.length + ' cards have net null (network varies or not confirmed; Costco rows ask visitors to check their card): ' + noNet.join(', '));

var i = process.argv.indexOf('--due');
if (i > 0) {
  var n = parseInt(process.argv[i + 1], 10) || 6;
  console.log(JSON.stringify(due.slice(0, n), null, 2));
}

finish();
