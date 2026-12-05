# ბაზრობა — ონლაინ მარკეტპლეისი TBC Checkout გადახდებით

იყიდე-გაყიდე ტიპის მარკეტპლეისი: კატალოგი, ძიება და ფილტრები, განცხადების დამატება, კალათა, შეკვეთა და ბარათით გადახდა
[TBC Checkout (tpay)](https://developers.tbcbank.ge/docs/checkout-api-overview)-ით. მაღაზიის სამართავად თან ახლავს MCP სერვერი.

| ნაწილი | ტექნოლოგია |
|---|---|
| `server/` | Node 22 + Express, SQLite (`node:sqlite`, ნატიური დამოკიდებულებების გარეშე) |
| `web/` | React 18 + Vite + React Router |
| `mcp/` | MCP სერვერი (stdio), `@modelcontextprotocol/sdk` |

## გაშვება ლოკალზე

```powershell
npm install
copy server\.env.example server\.env   # შემდეგ ჩაწერე ADMIN_TOKEN
npm run dev
```

- საიტი: http://localhost:5173
- API: http://localhost:4610
- დემო გამყიდველის ანგარიში (მხოლოდ ლოკალური seed): `demo@bazroba.local` / `demo12345`
- ტესტები: `npm test`
- production build: `npm run build && npm start` (API ემსახურება `web/dist`-საც)

> **შენიშვნა:** `package.json`-ში `overrides.rollup` → `@rollup/wasm-node`. ზოგიერთ Windows აპარატზე Application Control ბლოკავს
> rollup-ის ნატიურ `.node` ფაილს; WASM ვერსია ყველგან მუშაობს.

## ინტერნეტში გამოქვეყნება (Render, უფასო დემო)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/kkvijo/bazroba)

1. დააჭირე ღილაკს ზემოთ და შედი Render-ში GitHub ანგარიშით.
2. Render წაიკითხავს [`render.yaml`](render.yaml)-ს. დააჭირე **Apply / Deploy**-ს.
3. 3-5 წუთში საიტი გაიხსნება მისამართზე `https://bazroba-xxxx.onrender.com` (Render-ის პანელში ჩანს).

ეს არის **დემო**:
- `DEMO_MODE=true`: გადახდა მიდის სიმულატორზე, რეალური თანხა არ ჩამოიჭრება; საიტის თავში ჩანს „სატესტო რეჟიმი“.
- უფასო პაკეტს მუდმივი დისკი არ აქვს: ყოველ restart-ზე/deploy-ზე მონაცემები ბრუნდება საწყის მდგომარეობაში.
- 15 წუთი უმოქმედობის შემდეგ სერვისი „იძინებს“; პირველი გახსნა ~1 წუთი დასჭირდება.
- `ADMIN_TOKEN` Render-ი თვითონ აგენერირებს (Environment გვერდზე), MCP-სთვის `SHOP_API_URL`-ად მიუთითე საიტის მისამართი.

**რეალური მაღაზიისთვის:** ფასიანი პაკეტი + Disk (`DB_FILE=/data/shop.db`), `DEMO_MODE=false`, `PAYMENT_RAIL=tbc`, TBC-ის გასაღებები,
საკუთარი დომენი და TBC dashboard-ში callback `https://<დომენი>/api/payments/tbc/callback`. seed-ის დემო ანგარიში და პროდუქტები უნდა მოიხსნას.
სერვისი მხოლოდ ერთ ინსტანსზე უნდა მუშაობდეს (SQLite).

## გადახდები

`PAYMENT_RAIL` (`server/.env`):

| მნიშვნელობა | ქცევა |
|---|---|
| `simulator` | ლოკალური სატესტო „ბანკი“ (`/pay/simulator/...`). production-ში (`NODE_ENV=production`) იბლოკება, თუ არ არის `DEMO_MODE=true`. |
| `tbc` | TBC Checkout. საჭიროა `TBC_API_KEY` (developers.tbcbank.ge), `TBC_CLIENT_ID` და `TBC_CLIENT_SECRET` (ecom.tbcpayments.ge). |
| ცარიელი | გადახდა გამორთულია: შეკვეთა ინახება, მომხმარებელი ხედავს „მიუწვდომელია“. |

როგორ მუშაობს (`server/src/payments/`):

1. `POST /api/orders` — ფასს სერვერი თავიდან ითვლის; კლიენტის ჯამი მხოლოდ შედარებისთვისაა.
2. `POST /api/orders/:id/pay` — იქმნება payment attempt, TBC-ზე იგზავნება `POST /v1/tpay/payments`, მომხმარებელი გადადის `approval_url`-ზე.
   create **არასოდეს მეორდება**: თუ პასუხი დაიკარგა, attempt ხდება `unresolved` და ხელახლა არ იგზავნება.
3. TBC callback (`POST /api/payments/tbc/callback`, body `{"PaymentId": "..."}`) მხოლოდ „გაღვიძების სიგნალია“: სერვერი სტატუსს თვითონ კითხულობს
   `GET /v1/tpay/payments/{payId}`-ით.
4. `settlement.js` — ერთადერთი კოდი, რომელსაც სტატუსის შეცვლა შეუძლია. ამოწმებს იდენტობას, სტატუსის ლექსიკონს, თანხას (თეთრებში, მთელი რიცხვით)
   და უზრუნველყოფს, რომ შეკვეთას მხოლოდ ერთი attempt „დაიჭერს“. საეჭვო შემთხვევა იწერება `flag`-ად და არ იცვლება.
5. sweep ყოველ ~1 წუთში ხელახლა ამოწმებს გაჭედილ გადახდებს (დაკარგული callback).
6. უარყოფილი გადახდის შემდეგ შეკვეთის ხელახლა გადახდა შეიძლება.

### TBC-ზე გადასვლამდე

- **sandbox-ის მისამართი** დოკუმენტაციაში ვერ ვიპოვე; `TBC_API_BASE` ნაგულისხმევად არის `https://api.tbcbank.ge`. დააზუსტე TBC-სთან / merchant dashboard-ში.
- callback-ს საჭიროებს საჯარო `API_PUBLIC_URL` (ლოკალზე, მაგ., tunnel). callback-ის გარეშეც მუშაობს: დაბრუნების გვერდი და sweep სტატუსს თვითონ ამოწმებს.
- TBC callback-ის IP-ები (firewall-ისთვის): 193.104.20.44, 193.104.20.45, 185.52.80.44, 185.52.80.45.
- ჩართული მეთოდები: `TBC_METHODS` (5 = ბარათი, 7 = ინტერნეტ ბანკი, 4 = QR, 9 = Apple Pay, 14 = Google Pay). ნაგულისხმევად მხოლოდ ბარათია.
- პირველი რეალური გადახდა და დაბრუნება — მცირე თანხით, შეთანხმებულად.

## MCP — გასაზიარებელი (remote, URL-ით)

საიტს თავად აქვს MCP endpoint: **`https://bazroba.onrender.com/mcp`** (Streamable HTTP). ინსტალაცია არ სჭირდება.

**ნებისმიერისთვის (ტოკენის გარეშე)** — `list_categories`, `search_products`, `get_product`, `place_order` (აბრუნებს გადახდის ბმულს),
`get_order_status`:

```powershell
claude mcp add --transport http bazroba https://bazroba.onrender.com/mcp
```

claude.ai-ში: Settings → Connectors → Add custom connector → URL: `https://bazroba.onrender.com/mcp`.

**ადმინისთვის** (პროდუქტების/შეკვეთების მართვა, დაბრუნება) — იგივე URL + `ADMIN_TOKEN`. ტოკენი არავის გაუზიარო:

```powershell
claude mcp add --transport http bazroba-admin https://bazroba.onrender.com/mcp --header "Authorization: Bearer <ADMIN_TOKEN>"
```

## MCP სერვერი (ლოკალური, stdio)

ინსტრუმენტები: `shop_stats`, `list_products`, `get_product`, `create_product`, `update_product`, `delete_product`, `list_orders`, `get_order`,
`refresh_payment`, `list_flagged_payments`, `refund_order` (რეალური თანხა; საჭიროებს `confirm: true`).

MCP ელაპარაკება საიტის ადმინ API-ს (`/api/admin`). `SHOP_ADMIN_TOKEN` უნდა ემთხვეოდეს სერვერის `ADMIN_TOKEN`-ს.

**Claude Code:**

```powershell
claude mcp add bazroba --env SHOP_API_URL=http://localhost:4610 --env SHOP_ADMIN_TOKEN=<ADMIN_TOKEN> -- node <პროექტის-გზა>\mcp\index.js
```

**Claude Desktop / სხვა კლიენტი** (`mcpServers` კონფიგი):

```json
{
  "mcpServers": {
    "bazroba": {
      "command": "node",
      "args": ["<პროექტის-გზა>/mcp/index.js"],
      "env": { "SHOP_API_URL": "http://localhost:4610", "SHOP_ADMIN_TOKEN": "<ADMIN_TOKEN>" }
    }
  }
}
```

## API მოკლედ

| მეთოდი | გზა | აღწერა |
|---|---|---|
| GET | `/api/products?q&category&min&max&condition&sort&page` | ძიება |
| GET | `/api/products/:id` | პროდუქტი + მსგავსები |
| POST/PATCH/DELETE | `/api/products[/:id]` | საკუთარი განცხადებები (ავტორიზაციით) |
| POST | `/api/auth/register`, `/api/auth/login` | ანგარიში |
| POST | `/api/orders` | შეკვეთის შექმნა |
| POST | `/api/orders/:id/pay?t=` | გადახდის დაწყება |
| POST | `/api/orders/:id/refresh?t=` | სტატუსის გადამოწმება |
| POST | `/api/payments/tbc/callback` | TBC callback |
| * | `/api/admin/*` | ადმინ API (`x-admin-token`) |
