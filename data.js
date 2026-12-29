// Made-up sales for a made-up chai and snacks stall. Same numbers on every visit.
function sampleRows() {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const menu = [
    // item, category, price, how often it sells
    ['Masala chai', 'Drinks', 15, 30], ['Filter coffee', 'Drinks', 20, 18],
    ['Lemon soda', 'Drinks', 25, 8], ['Samosa', 'Snacks', 18, 20],
    ['Vada pav', 'Snacks', 30, 10], ['Onion bajji', 'Snacks', 25, 9],
    ['Veg puff', 'Bakery', 22, 8], ['Bun butter jam', 'Bakery', 35, 6],
  ];
  const total = menu.reduce((sum, m) => sum + m[3], 0);
  const hours = [7, 8, 8, 8, 9, 9, 10, 11, 12, 13, 14, 15, 16, 16, 17, 17, 17, 18, 18, 19, 20];
  const rows = [];
  const end = Date.UTC(2026, 11, 28);
  for (let back = 179; back >= 0; back--) {
    const date = new Date(end - back * 86400000);
    const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
    const growth = 1 + (179 - back) / 600;
    const count = Math.round((22 + random() * 12) * (weekend ? 1.35 : 1) * growth);
    for (let i = 0; i < count; i++) {
      let pick = random() * total;
      const item = menu.find((m) => (pick -= m[3]) <= 0) || menu[0];
      const quantity = 1 + Math.floor(random() * random() * 4);
      const p = random();
      rows.push({
        date: date.toISOString().slice(0, 10),
        hour: hours[Math.floor(random() * hours.length)],
        item: item[0], category: item[1], quantity, price: item[2],
        payment: p < 0.58 ? 'UPI' : p < 0.92 ? 'Cash' : 'Card',
      });
    }
  }
  return rows;
}
