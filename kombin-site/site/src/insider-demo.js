// Demo için gömülü Insider: ins.js olmadan InsiderQueue'yu işler ve system rules'u çalıştırır. Ağa hiçbir şey göndermez.
// Kuyruk davranışı insider/README.md'deki Web SDK v2 sözleşmesini izler; kampanya, öneri ve loglama yoktur.
export function createInsider(bodies, win = window) {
  const round = (n) => Math.round(n * 100) / 100;
  const io = {};
  const decorate = (p) => {
    const price = p.unit_sale_price || p.unit_price;
    return { ...p, notConvertedPrice: price, price, originalPrice: p.unit_price, img: p.product_image_url, cats: p.taxonomy };
  };
  let stored = { totalQuantity: 0, productList: [] };
  const store = (items) => { stored = { totalQuantity: items.reduce((n, i) => n + i.quantity, 0), productList: items }; };
  const changeCart = (p, sign) => {
    const basket = (io.basket ??= {});
    const items = (basket.line_items ??= []);
    const line = items.find((i) => i.id === p.id && i.size === p.size);
    if (!line && sign < 0) return;
    if (line) line.quantity += sign * p.quantity;
    else items.push(decorate(p));
    basket.line_items = items.filter((i) => i.quantity > 0);
    basket.total = Math.max(0, round((basket.total ?? 0) + sign * p.quantity * (p.unit_sale_price || p.unit_price)));
    store(basket.line_items);
  };
  const handlers = {
    currency: (v) => { (io.basket ??= {}).currency = v; },
    user: (v) => { io.user = { ...v }; },
    home: (v) => { io.page = { type: "Home", ...(v?.custom && { custom: v.custom }) }; },
    category: ({ breadcrumb, products }) => { io.page = { type: "Category", breadcrumb }; delete io.listing; if (products) io.listing = { items: products }; },
    product: (v) => { io.page = { type: "Product" }; io.product = v; },
    other: (v) => { io.page = { type: "Other", ...v }; },
    cart: (v) => {
      io.page = { type: "Cart" };
      Object.assign((io.basket ??= {}), { total: v.total, shipping_cost: v.shipping_cost, line_items: v.items.map(decorate) });
      store(io.basket.line_items);
    },
    purchase: (v) => { io.page = { type: "Confirmation" }; io.transaction = { ...v, items: v.items.map(decorate) }; store(io.transaction.items); },
    add_to_cart: (p) => changeCart(p, 1),
    remove_from_cart: (p) => changeCart(p, -1),
    init: () => { Insider.initialized = true; },
  };

  const Insider = {
    isDemo: true, initialized: false, insiderObject: io,
    utils: {
      getDataFromIO: (outer, inner, fallback = "") => io[outer]?.[inner] ?? fallback,
      getRawDataFromIO: (outer, inner) => io[outer]?.[inner],
      getSingleRawFromIO: (outer) => io[outer],
    },
    dom: (selector) => {
      const el = win.document?.querySelector(selector);
      return {
        exists: () => !!el,
        val: (v) => { if (v === undefined) return el?.value ?? ""; if (el) el.value = v; return v; },
        click: () => el?.click(),
      };
    },
    fns: { isUndefined: (v) => v === undefined, noop: () => {} },
    sdk: { addExtras: () => ({}), preferredLanguage: "tr_TR" },
    dateHelper: { now: () => Date.now() },
    // Tek para birimi: dönüşüm yok.
    currencyService: { preferredCurrency: "TRY", to: "TRY", getConvertedPrice: (_from, _to, value) => value },
    storageAccessor: { cartProductList: () => stored, totalCartAmount: () => 0 },
    systemRules: {
      call(name, fallback) {
        if (!Object.hasOwn(rules, name)) return fallback;
        try { return rules[name](Insider, win) ?? fallback; } catch (err) { console.error(`[Insider demo] ${name}`, err); return fallback; }
      },
    },
  };
  const rules = Object.fromEntries(Object.entries(bodies).map(([name, body]) => [name, new Function("Insider", "window", body)]));
  for (const name of Object.keys(rules)) Insider.systemRules[name] = () => Insider.systemRules.call(name);

  const handle = (e) => { handlers[e.type]?.(e.value); e.processed = true; };
  const queue = (win.InsiderQueue ??= []);
  // İlk taramada init en sona kalır; sonraki girdiler geldiği anda işlenir.
  [...queue.filter((e) => e.type !== "init"), ...queue.filter((e) => e.type === "init").slice(0, 1)].forEach(handle);
  queue.push = (...entries) => { entries.forEach((e) => { handle(e); Array.prototype.push.call(queue, e); }); return queue.length; };
  return (win.Insider = Insider);
}
