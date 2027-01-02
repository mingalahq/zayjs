export const SEED_PRODUCT_COUNT = 100;
export const VARIANTS_PER_PRODUCT = 3;
export const SEED_ORDER_COUNT = 500;
export const SEED_DRAFT_ORDER_COUNT = 10;

export const SEED_CURRENCIES = [
  { code: "mmk", symbol: "MMK", symbolNative: "Ks", name: "Myanmar Kyat", decimalDigits: 0 },
  { code: "thb", symbol: "THB", symbolNative: "฿", name: "Thai Baht", decimalDigits: 2 },
  { code: "sgd", symbol: "SGD", symbolNative: "S$", name: "Singapore Dollar", decimalDigits: 2 },
  { code: "jpy", symbol: "JPY", symbolNative: "¥", name: "Japanese Yen", decimalDigits: 0 },
  { code: "usd", symbol: "$", symbolNative: "$", name: "US Dollar", decimalDigits: 2 },
] as const;

export const SEED_REGIONS = [
  {
    name: "Myanmar (MMK)",
    currencyCode: "mmk",
    taxInclusive: true,
    iso2: "mm",
    iso3: "mmr",
    countryName: "MYANMAR",
    displayName: "Myanmar",
    taxRate: 5,
    taxLabel: "Myanmar Commercial Tax",
  },
  {
    name: "Thailand (THB)",
    currencyCode: "thb",
    taxInclusive: true,
    iso2: "th",
    iso3: "tha",
    countryName: "THAILAND",
    displayName: "Thailand",
    taxRate: 7,
    taxLabel: "Thailand VAT",
  },
  {
    name: "Singapore (SGD)",
    currencyCode: "sgd",
    taxInclusive: true,
    iso2: "sg",
    iso3: "sgp",
    countryName: "SINGAPORE",
    displayName: "Singapore",
    taxRate: 9,
    taxLabel: "Singapore GST",
  },
  {
    name: "Japan (JPY)",
    currencyCode: "jpy",
    taxInclusive: true,
    iso2: "jp",
    iso3: "jpn",
    countryName: "JAPAN",
    displayName: "Japan",
    taxRate: 10,
    taxLabel: "Japan Consumption Tax",
  },
  {
    name: "United States (USD)",
    currencyCode: "usd",
    taxInclusive: false,
    iso2: "us",
    iso3: "usa",
    countryName: "UNITED STATES",
    displayName: "United States",
    taxRate: 8,
    taxLabel: "US Sales Tax",
  },
] as const;

export const SEED_LOCATIONS = [
  {
    name: "Yangon Main Warehouse",
    address1: "100 Kabar Aye Pagoda Rd",
    city: "Yangon",
    countryCode: "mm",
  },
  { name: "Mandalay North Hub", address1: "45 78th Street", city: "Mandalay", countryCode: "mm" },
  {
    name: "Bangkok Fulfillment Center",
    address1: "88 Sukhumvit Rd",
    city: "Bangkok",
    countryCode: "th",
  },
  {
    name: "Singapore Regional Hub",
    address1: "12 Tuas South Ave",
    city: "Singapore",
    countryCode: "sg",
  },
  {
    name: "Los Angeles US Warehouse",
    address1: "720 S Alameda St",
    city: "Los Angeles",
    countryCode: "us",
  },
] as const;

export const SEED_SHIPPING_OPTIONS = [
  { name: "Standard Delivery", amount: 3000, currencyCode: "mmk" },
  { name: "Express Courier", amount: 7500, currencyCode: "mmk" },
  { name: "Same-Day Yangon", amount: 12000, currencyCode: "mmk" },
  { name: "Regional Economy", amount: 1500, currencyCode: "usd" },
  { name: "In-Store Pickup", amount: 0, currencyCode: "mmk" },
] as const;

export const SEED_RETURN_REASONS = [
  { value: "wrong_size", label: "Wrong Size", description: "Item does not fit as expected" },
  {
    value: "damaged_item",
    label: "Damaged on Arrival",
    description: "Product arrived damaged or broken",
  },
  {
    value: "defective",
    label: "Defective Product",
    description: "Manufacturing defect discovered after opening",
  },
  {
    value: "wrong_item",
    label: "Wrong Item Sent",
    description: "Received a different item than ordered",
  },
  {
    value: "not_as_described",
    label: "Not as Described",
    description: "Item differs from product listing",
  },
  {
    value: "changed_mind",
    label: "Changed Mind",
    description: "Customer no longer wants the item",
  },
  {
    value: "late_delivery",
    label: "Arrived Too Late",
    description: "Order missed the required delivery date",
  },
  {
    value: "missing_parts",
    label: "Missing Parts",
    description: "Accessories or components missing from box",
  },
  {
    value: "better_price",
    label: "Found Better Price",
    description: "Customer found a lower price elsewhere",
  },
  {
    value: "duplicate_order",
    label: "Duplicate Order",
    description: "Order was placed twice by mistake",
  },
] as const;

export const SEED_PRODUCT_TYPES = [
  "Apparel",
  "Footwear",
  "Bags",
  "Accessories",
  "Electronics",
  "Home Living",
  "Kitchen",
  "Beauty",
  "Stationery",
  "Outdoor",
] as const;

export const SEED_COLLECTIONS = [
  { title: "Essentials", handle: "essentials" },
  { title: "Summer Drop", handle: "summer-drop" },
  { title: "Monsoon Edit", handle: "monsoon-edit" },
  { title: "Minimal Studio", handle: "minimal-studio" },
  { title: "Everyday Carry", handle: "everyday-carry" },
  { title: "Work From Home", handle: "work-from-home" },
  { title: "Weekend Travel", handle: "weekend-travel" },
  { title: "Gift Guide", handle: "gift-guide" },
  { title: "Limited Craft", handle: "limited-craft" },
  { title: "Best Sellers", handle: "best-sellers" },
] as const;

export const SEED_CATEGORIES = [
  { name: "T-Shirts & Tops", handle: "t-shirts-tops" },
  { name: "Outerwear", handle: "outerwear" },
  { name: "Trousers & Shorts", handle: "trousers-shorts" },
  { name: "Sneakers & Shoes", handle: "sneakers-shoes" },
  { name: "Tote & Backpacks", handle: "tote-backpacks" },
  { name: "Watches & Eyewear", handle: "watches-eyewear" },
  { name: "Audio & Tech", handle: "audio-tech" },
  { name: "Desk & Workspace", handle: "desk-workspace" },
  { name: "Drinkware", handle: "drinkware" },
  { name: "Travel Gear", handle: "travel-gear" },
] as const;

export const SEED_CUSTOMER_GROUPS = [
  "VIP",
  "Wholesale",
  "Early Access",
  "Loyalty",
  "Corporate",
] as const;

export const SEED_CUSTOMERS = [
  {
    firstName: "Aung",
    lastName: "Kyaw",
    email: "aung.kyaw@example.com",
    city: "Yangon",
    countryCode: "mm",
  },
  {
    firstName: "Su",
    lastName: "Myat",
    email: "su.myat@example.com",
    city: "Mandalay",
    countryCode: "mm",
  },
  {
    firstName: "Min",
    lastName: "Thant",
    email: "min.thant@example.com",
    city: "Yangon",
    countryCode: "mm",
  },
  {
    firstName: "May",
    lastName: "Thu",
    email: "may.thu@example.com",
    city: "Naypyidaw",
    countryCode: "mm",
  },
  {
    firstName: "Somchai",
    lastName: "Prasert",
    email: "somchai.p@example.com",
    city: "Bangkok",
    countryCode: "th",
  },
  {
    firstName: "Nattapong",
    lastName: "Srisai",
    email: "nattapong.s@example.com",
    city: "Chiang Mai",
    countryCode: "th",
  },
  {
    firstName: "Wei",
    lastName: "Tan",
    email: "wei.tan@example.com",
    city: "Singapore",
    countryCode: "sg",
  },
  {
    firstName: "Haruto",
    lastName: "Sato",
    email: "haruto.sato@example.com",
    city: "Tokyo",
    countryCode: "jp",
  },
  {
    firstName: "Elena",
    lastName: "Vance",
    email: "elena.vance@example.com",
    city: "San Francisco",
    countryCode: "us",
  },
  {
    firstName: "Marcus",
    lastName: "Chen",
    email: "marcus.chen@example.com",
    city: "New York",
    countryCode: "us",
  },
] as const;

export const PRODUCT_ADJECTIVES = [
  "Essential",
  "Studio",
  "Heritage",
  "Classic",
  "Urban",
  "Craft",
  "Modern",
  "Travel",
  "Organic",
  "Signature",
] as const;

export const PRODUCT_NOUNS = [
  "Cotton Tee",
  "Canvas Tote",
  "Linen Shirt",
  "Everyday Backpack",
  "Ceramic Mug",
  "Insulated Bottle",
  "Desk Mat",
  "Running Sneaker",
  "Merino Hoodie",
  "Leather Cardholder",
] as const;

export const VARIANT_EDITIONS = [
  "Black / M",
  "Natural / OS",
  "Olive / L",
  "Navy / S",
  "Sand / M",
] as const;
