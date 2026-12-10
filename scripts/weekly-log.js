#!/usr/bin/env node
/*
  Weekly log: offer history and "what changed this week"
  ------------------------------------------------------
  Run by the weekly site refresh after it has written the week's data, before it
  commits. Compares the data files in the folder with the last commit (git HEAD) and:

    1. data/history.json   adds this month's offer to every card in data/cards.json and
                           every account in data/banks.json (one entry per month; this
                           month's entry follows the latest offer). Entries are never
                           removed, so a card that drops off the page keeps its history.
    2. data/changes.json   adds this week's list of changes (new and removed cards and
                           accounts, bonus changes, transfer bonuses, card benefit
                           updates), shown on the home page. Keeps the last 8 weeks.

  Plain Node, no packages. Safe to run twice: the second run gives the same result.

    node scripts/weekly-log.js                 today's date
    node scripts/weekly-log.js --date 2026-12-14
    node scripts/weekly-log.js --dry           print what would change, write nothing
    node scripts/weekly-log.js --since <commit>   compare with that commit instead of HEAD
*/

'use strict';

var fs = require('fs');
var path = require('path');
var cp = require('child_process');

var ROOT = path.join(__dirname, '..');
var KEEP_WEEKS = 8;

var args = process.argv.slice(2);
var dry = args.indexOf('--dry') >= 0;
var dateArg = args.indexOf('--date') >= 0 ? args[args.indexOf('--date') + 1] : null;
var today = dateArg || (function () {
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
})();
var month = today.slice(0, 7);
var base = args.indexOf('--since') >= 0 ? args[args.indexOf('--since') + 1] : 'HEAD';

function readNow(rel) {
  var file = path.join(ROOT, rel);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

// The file as of the last commit (or --since), or null if it wasn't committed then.
function readCommitted(rel) {
  try {
    return JSON.parse(cp.execFileSync('git', ['show', base + ':' + rel], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  } catch (e) {
    return null;
  }
}

function write(rel, obj) {
  if (!dry) fs.writeFileSync(path.join(ROOT, rel), JSON.stringify(obj, null, 2) + '\n');
}

function byId(list) {
  var out = {};
  (list || []).forEach(function (x) { out[x.id] = x; });
  return out;
}

function int(n) { return Math.round(n).toLocaleString('en-US'); }
function usd(n) { return '$' + int(n); }
function unit(card) { return /miles/i.test(card.program || '') ? 'miles' : 'points'; }
function topBonus(account) { return Math.max.apply(null, (account.tiers || [{ bonus: 0 }]).map(function (t) { return t.bonus; })); }
function day(s) {
  var p = s.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2])).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

var items = [];
function add(page, text) { items.push({ page: page, text: text }); }

/* ─── Credit card offers ─── */

var cardsNow = readNow('data/cards.json') || { cards: [] };
var cardsWas = readCommitted('data/cards.json') || { cards: [] };
var was = byId(cardsWas.cards);
var now = byId(cardsNow.cards);

cardsNow.cards.forEach(function (c) {
  var old = was[c.id];
  var amount = (c.as_high_as ? 'up to ' : '') + int(c.bonus_points) + ' ' + unit(c);
  if (!old) {
    add('credit-card-bonus', 'New on the list: ' + c.card + ', ' + amount + (c.bonus_points >= c.best_ever ? ' (a record high)' : ''));
  } else if (old.bonus_points !== c.bonus_points) {
    add('credit-card-bonus', c.card + ': bonus ' + (c.bonus_points > old.bonus_points ? 'up' : 'down') + ' from ' +
      int(old.bonus_points) + ' to ' + int(c.bonus_points) + ' ' + unit(c));
  } else if (c.ends && c.ends !== old.ends) {
    add('credit-card-bonus', c.card + ': offer ends ' + day(c.ends));
  }
});
cardsWas.cards.forEach(function (c) {
  if (!now[c.id]) add('credit-card-bonus', c.card + ' is no longer on the list');
});

/* ─── Transfer bonuses ─── */

var trNow = (readNow('data/transfers.json') || {}).transfers || [];
var trWas = byId((readCommitted('data/transfers.json') || {}).transfers);
var trNowIds = byId(trNow);
trNow.forEach(function (t) {
  var old = trWas[t.id];
  var what = t.program + ' to ' + t.partner;
  if (!old) add('credit-card-bonus', 'Transfer bonus: ' + what + ', ' + t.bonus_pct + '% extra' + (t.ends ? ' through ' + day(t.ends) : ''));
  else if (old.bonus_pct !== t.bonus_pct) add('credit-card-bonus', 'Transfer bonus: ' + what + ' now ' + t.bonus_pct + '% extra (was ' + old.bonus_pct + '%)');
});
Object.keys(trWas).forEach(function (id) {
  if (!trNowIds[id]) add('credit-card-bonus', 'Ended: ' + trWas[id].program + ' to ' + trWas[id].partner + ' transfer bonus');
});

/* ─── Bank account bonuses ─── */

var banksNow = readNow('data/banks.json') || { accounts: [] };
var banksWas = byId((readCommitted('data/banks.json') || {}).accounts);
var banksNowIds = byId(banksNow.accounts);
banksNow.accounts.forEach(function (a) {
  var old = banksWas[a.id];
  var name = a.bank + ' ' + a.account.replace(new RegExp('^' + a.bank + '\\s*'), '');
  if (!old) add('bank-account-bonus', 'New bank bonus: ' + name + ', up to ' + usd(topBonus(a)));
  else if (topBonus(old) !== topBonus(a)) add('bank-account-bonus', name + ': top bonus ' + (topBonus(a) > topBonus(old) ? 'up' : 'down') + ' from ' + usd(topBonus(old)) + ' to ' + usd(topBonus(a)));
});
Object.keys(banksWas).forEach(function (id) {
  var a = banksWas[id];
  if (!banksNowIds[id]) add('bank-account-bonus', a.bank + ' ' + a.account.replace(new RegExp('^' + a.bank + '\\s*'), '') + ' is no longer listed');
});

/* ─── Card benefits catalog ─── */

function catalog(read) {
  var index = read('data/benefits/index.json');
  var out = {};
  if (!index) return out;
  (index.issuers || []).forEach(function (iss) {
    var file = read('data/benefits/' + iss.id + '.json');
    ((file && file.cards) || []).forEach(function (c) { c.issuer = iss.name; out[c.id] = c; });
  });
  return out;
}
var catNow = catalog(readNow);
var catWas = catalog(readCommitted);
var rechecked = 0;
Object.keys(catNow).forEach(function (id) {
  var c = catNow[id];
  var old = catWas[id];
  var name = c.issuer + ' ' + c.name;
  if (!old) {
    if (Object.keys(catWas).length) add('card-benefits', 'Added to Card Benefits: ' + name);
    return;
  }
  if (old.checked !== c.checked) rechecked += 1;
  if (old.offered && !c.offered) add('card-benefits', name + ' is no longer offered to new applicants');
  if (old.fee !== c.fee) add('card-benefits', name + ': annual fee from ' + usd(old.fee) + ' to ' + usd(c.fee));
  var parts = [];
  if (!same(old.earn, c.earn)) parts.push('earn rates');
  if (!same(old.credits, c.credits)) parts.push('credits');
  if (!same(old.perks, c.perks)) parts.push('perks');
  if (parts.length) add('card-benefits', name + ': ' + parts.join(' and ').replace(/ and (?=.* and )/, ', ') + ' updated');
});
if (rechecked) add('card-benefits', 'Rechecked ' + rechecked + (rechecked === 1 ? ' card' : ' cards') + ' on the issuers’ own pages');

/* ─── 1. Offer history ─── */

var history = readNow('data/history.json') || { updated: '', cards: {}, banks: {} };
history.cards = history.cards || {};
history.banks = history.banks || {};
var historyChanged = false;

function record(entry, key, value) {
  var offers = entry.offers;
  var last = offers[offers.length - 1];
  if (last && last.month === month) {
    if (last[key] !== value) { last[key] = value; historyChanged = true; }
  } else if (!last || last.month < month) {
    var point = { month: month };
    point[key] = value;
    offers.push(point);
    historyChanged = true;
  }
}

cardsNow.cards.forEach(function (c) {
  var entry = history.cards[c.id] = history.cards[c.id] || { source: '', offers: [] };
  record(entry, 'points', c.bonus_points);
});
banksNow.accounts.forEach(function (a) {
  var entry = history.banks[a.id] = history.banks[a.id] || { offers: [] };
  record(entry, 'bonus', topBonus(a));
});
if (historyChanged) {
  history.updated = today;
  write('data/history.json', history);
}

/* ─── 2. This week's changes ─── */

var changes = readNow('data/changes.json') || { updated: '', weeks: [] };
var weeks = (changes.weeks || []).filter(function (w) { return w.date !== today; });
if (items.length) weeks.unshift({ date: today, items: items });
weeks = weeks.slice(0, KEEP_WEEKS);
var newChanges = { updated: items.length ? today : changes.updated, weeks: weeks };
var changesChanged = !same(newChanges.weeks, changes.weeks);
if (changesChanged) write('data/changes.json', newChanges);

console.log(JSON.stringify({
  date: today,
  dry: dry,
  history: historyChanged ? 'updated' : 'unchanged',
  changes: changesChanged ? 'updated' : 'unchanged',
  items: items
}, null, 2));
