import { config } from './config.js';
import { hashPassword, randomToken } from './security.js';

// Local demo account (development seed only):
//   email:    demo@bazroba.local
//   password: demo12345
export const DEMO_SELLER = { email: 'demo@bazroba.local', password: 'demo12345' };

const CATEGORIES = [
  ['electronics', 'ტექნიკა', '📱'],
  ['home', 'სახლი და ბაღი', '🛋️'],
  ['fashion', 'ტანსაცმელი', '👕'],
  ['kids', 'საბავშვო', '🧸'],
  ['sport', 'სპორტი და ჰობი', '⚽'],
  ['beauty', 'სილამაზე', '💄'],
  ['auto', 'ავტონაწილები', '🚗'],
  ['books', 'წიგნები', '📚'],
];

// [category, title, price GEL, condition, stock, location, description, seller(1 store / 2 demo)]
const PRODUCTS = [
  ['electronics', 'iPhone 15 Pro 256GB, ტიტანი', 3299, 'new', 5, 'თბილისი', 'ახალი, დალუქული ყუთით. გარანტია 1 წელი. მიწოდება თბილისში უფასოდ.', 1],
  ['electronics', 'Samsung Galaxy S24 128GB', 2149, 'new', 8, 'თბილისი', 'ოფიციალური გარანტია, ორი SIM ბარათი, შავი ფერი.', 1],
  ['electronics', 'Lenovo ThinkPad T14 — i5, 16GB, 512GB SSD', 1450, 'used', 1, 'ბათუმი', 'ნახმარი 1 წელი, იდეალურ მდგომარეობაში. დამტენით.', 2],
  ['electronics', 'Sony WH-1000XM5 უსადენო ყურსასმენი', 899, 'new', 12, 'თბილისი', 'ხმაურის აქტიური ჩახშობა, 30 საათი ბატარეა.', 1],
  ['electronics', 'სმარტ საათი Xiaomi Watch 2', 389, 'new', 20, 'ქუთაისი', 'GPS, პულსომეტრი, 14 დღე ბატარეა.', 1],
  ['home', 'კუთხის დივანი, ნაცრისფერი', 1890, 'new', 3, 'თბილისი', 'იშლება საწოლად, ქსოვილი ადვილად იწმინდება. ზომა 260x170 სმ.', 1],
  ['home', 'ყავის აპარატი De\'Longhi Magnifica', 1150, 'used', 1, 'რუსთავი', 'მუშა მდგომარეობაში, გაწმენდილი, ცაფიანი ხსნარით დამუშავებული.', 2],
  ['home', 'LED ჭაღი, 60W, დისტანციური მართვით', 145, 'new', 30, 'თბილისი', 'სამი ფერის რეჟიმი, ჩამქრალი განათება.', 1],
  ['fashion', 'ტყავის ქურთუკი, მამაკაცის, ზომა L', 420, 'new', 6, 'თბილისი', 'ნატურალური ტყავი, შავი ფერი.', 1],
  ['fashion', 'სპორტული ფეხსაცმელი Nike Air, 42', 260, 'used', 1, 'ბათუმი', 'ჩაცმული რამდენჯერმე, ყუთით.', 2],
  ['kids', 'ბავშვის ველოსიპედი 16"', 310, 'new', 7, 'ქუთაისი', '4-7 წლის ბავშვისთვის, დამხმარე ბორბლებით.', 1],
  ['kids', 'LEGO Classic კონსტრუქტორი, 900 დეტალი', 189, 'new', 15, 'თბილისი', 'შემოქმედებითი ნაკრები 4+ ასაკისთვის.', 1],
  ['sport', 'ჰანტელების ნაკრები 2x10 კგ', 135, 'new', 10, 'თბილისი', 'რეგულირებადი წონა, კონტეინერით.', 1],
  ['sport', 'იოგას ხალიჩა 6 მმ', 49, 'new', 40, 'რუსთავი', 'არასრიალა ზედაპირი, ჩანთით.', 1],
  ['beauty', 'თმის საშრობი Dyson Supersonic', 1299, 'new', 2, 'თბილისი', 'ორიგინალი, ყველა საქშენით.', 1],
  ['auto', 'ზამთრის საბურავები R16, 4 ცალი', 760, 'used', 1, 'ქუთაისი', 'ერთი სეზონი ნავლი, პროტექტორი 7 მმ.', 2],
  ['auto', 'ვიდეორეგისტრატორი 4K, უკანა კამერით', 229, 'new', 18, 'თბილისი', 'Wi-Fi, ღამის ხედვა, 64GB ბარათით.', 1],
  ['books', 'ვეფხისტყაოსანი — სასაჩუქრე გამოცემა', 95, 'new', 25, 'თბილისი', 'ილუსტრირებული, მყარი ყდა.', 1],
];

export function seed(db, tx, nowIso) {
  if (db.prepare('SELECT COUNT(*) AS n FROM categories').get().n > 0) return;
  tx(() => {
    const ts = nowIso();
    const insCat = db.prepare('INSERT INTO categories (slug, name, icon, sort) VALUES (?, ?, ?, ?)');
    CATEGORIES.forEach(([slug, name, icon], i) => insCat.run(slug, name, icon, i));

    const insUser = db.prepare('INSERT INTO users (id, name, email, phone, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    // The store account cannot log in: its password is random and discarded.
    insUser.run(1, config.shop.name, 'store@bazroba.local', config.shop.phone || '—', hashPassword(randomToken()), ts);
    // The real shop starts empty: no demo account (its password is public) and no demo products.
    if (config.isProduction && !config.demoMode) return;
    insUser.run(2, 'გიორგი (დემო გამყიდველი)', DEMO_SELLER.email, '+995 555 12 34 56', hashPassword(DEMO_SELLER.password), ts);

    const catId = Object.fromEntries(db.prepare('SELECT slug, id FROM categories').all().map((r) => [r.slug, r.id]));
    const insProd = db.prepare(`INSERT INTO products
      (seller_id, category_id, title, description, price_minor, condition, stock, location, views, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    PRODUCTS.forEach(([cat, title, price, condition, stock, location, description, seller], i) => {
      const created = new Date(Date.now() - i * 3_600_000 * 7).toISOString();
      insProd.run(seller, catId[cat], title, description, Math.round(price * 100), condition, stock, location, (i * 37) % 250, created, created);
    });
  });
}
