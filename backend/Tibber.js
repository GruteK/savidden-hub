/**
 * Tibber-klient. Skickar ENDAST GraphQL-queries. Mutationer och subscriptions avvisas
 * innan något skickas, så klienten kan inte ändra något i Tibber.
 */
var TIBBER_URL_ = 'https://api.tibber.com/v1-beta/gql';

function tibberQuery_(query, variables) {
  if (/\bmutation\b/i.test(query) || /^\s*subscription\b/i.test(query)) {
    throw httpError_(500, 'Endast läsande Tibber-queries är tillåtna');
  }
  var json = fetchJson_(TIBBER_URL_, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + prop_('TIBBER_TOKEN', true) },
    payload: JSON.stringify({ query: query, variables: variables || {} })
  }, 'Tibber');
  if (json.errors && json.errors.length) {
    throw httpError_(502, 'Tibber: ' + json.errors.map(function (e) { return e.message; }).join('; '));
  }
  return json.data;
}

function tibberHomeId_() {
  var configured = prop_('TIBBER_HOME_ID');
  if (configured) return configured;
  return cached_('tibber:homeId', 21600, function () {
    var homes = tibberQuery_('{ viewer { homes { id } } }').viewer.homes;
    if (!homes || !homes.length) throw httpError_(502, 'Tibber: inga hem hittades');
    return homes[0].id;
  });
}

var TIBBER_PRICE_FIELDS_ = '{ total energy tax startsAt level currency }';

/** Priser för idag och imorgon. Försöker kvartspriser först, faller tillbaka på standard. */
function tibberPrices_() {
  return cached_('tibber:prices', 300, function () {
    var body = '{ current ' + TIBBER_PRICE_FIELDS_ + ' today ' + TIBBER_PRICE_FIELDS_ +
      ' tomorrow ' + TIBBER_PRICE_FIELDS_ + ' }';
    var q = function (priceInfoCall) {
      return 'query($id: ID!) { viewer { home(id: $id) { currentSubscription { ' +
        priceInfoCall + ' ' + body + ' } } } }';
    };
    var data;
    try {
      data = tibberQuery_(q('priceInfo(resolution: QUARTER_HOURLY)'), { id: tibberHomeId_() });
    } catch (err) {
      data = tibberQuery_(q('priceInfo'), { id: tibberHomeId_() });
    }
    var sub = data.viewer.home.currentSubscription;
    if (!sub || !sub.priceInfo) throw httpError_(502, 'Tibber: inget aktivt elavtal');
    var info = sub.priceInfo;
    return { current: info.current, today: info.today || [], tomorrow: info.tomorrow || [] };
  });
}

/** Förbrukning (och ev. såld el) per HOURLY/DAILY/MONTHLY, de senaste `last` perioderna. */
function tibberEnergy_(resolution, last) {
  var allowed = ['HOURLY', 'DAILY', 'MONTHLY'];
  if (allowed.indexOf(resolution) === -1) throw httpError_(400, 'Ogiltig upplösning');
  last = Math.max(1, Math.min(Number(last) || 1, 744));
  return cached_('tibber:energy:' + resolution + ':' + last, 1800, function () {
    var id = tibberHomeId_();
    var cons = tibberQuery_(
      'query($id: ID!, $last: Int!) { viewer { home(id: $id) { consumption(resolution: ' + resolution +
      ', last: $last, filterEmptyNodes: true) { nodes { from to consumption cost unitPrice } } } } }',
      { id: id, last: last }
    ).viewer.home.consumption;
    var prod = { nodes: [] };
    try {
      prod = tibberQuery_(
        'query($id: ID!, $last: Int!) { viewer { home(id: $id) { production(resolution: ' + resolution +
        ', last: $last, filterEmptyNodes: true) { nodes { from to production profit } } } } }',
        { id: id, last: last }
      ).viewer.home.production || prod;
    } catch (err) { /* Ingen försäljning via Tibber */ }
    return { consumption: (cons && cons.nodes) || [], production: prod.nodes || [] };
  });
}
