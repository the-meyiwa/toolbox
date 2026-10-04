/* ============================================================
   TOOLBOX — Cosmetics Database: everyday brands in Nigeria

   Brands found on ordinary Nigerian shelves (supermarkets, open
   markets, pharmacies), wherever they are made. The importer ranks
   their labels first, and "Common in Nigeria" in the tool finds them.
   ============================================================ */

export const COMMON_IN_NIGERIA_NAMES = [
  'Nivea', 'Nivea Men', 'Vaseline', 'Dove', 'Dove Men+Care', 'Colgate', 'Close Up', 'Closeup', 'Close-Up', 'Pepsodent', 'Oral-B', 'Sensodyne',
  'Aquafresh', 'Macleans', 'Signal', 'Garnier', "L'Oréal", "L'Oréal Paris", 'Loreal', "Johnson's", "Johnson's Baby", 'Johnson & Johnson',
  "Palmer's", 'Cantu', 'SheaMoisture', 'Shea Moisture', 'Dark and Lovely', 'Dark & Lovely', 'Pears', 'Lux', 'Rexona', 'Sure', 'Degree',
  'Axe', 'Lynx', 'Simple', 'Neutrogena', 'CeraVe', 'The Ordinary', 'Clean & Clear', 'Nice & Lovely', 'Gillette', 'Old Spice',
  'Head & Shoulders', 'Pantene', 'Sunsilk', 'TRESemmé', 'Tresemme', 'ORS', 'Organic Root Stimulator', 'Blue Magic', 'Eva', 'Maybelline',
  'Fenty Beauty', 'MAC', 'Mary Kay', 'Avon', 'Oriflame', 'Himalaya', 'Dettol', 'Lifebuoy', 'Protex', 'Imperial Leather', 'Carex',
  'Cussons', 'Cussons Baby', 'Joy', 'Premier', 'Jergens', 'St. Ives', 'St Ives', 'Veet', 'Nair', 'Clere', "Pond's", 'Ponds',
  'Fair & Lovely', 'Glow & Lovely', 'Olay', 'Vatika', 'Dabur', 'Parachute', 'Bio-Oil', 'Cetaphil', 'Eucerin', 'La Roche-Posay',
  'Schwarzkopf', 'Wella', 'Revlon', 'Black Opal', 'Sleek', 'Sleek MakeUP', 'Zaron', 'Fashion Fair', 'Ambi', 'Palmolive', 'Fogg',
  'Enchanteur', 'Aveeno', 'Mielle', "Carol's Daughter", 'Creme of Nature', "Africa's Best", "Dr. Miracle's", "Luster's", 'Motions',
  'Just for Me', 'Profectiv', 'Bigen', 'Darling', 'Kiss', 'L.A. Girl', 'Ruby Rose', 'Bioaqua', 'Dr. Rashel', 'Armaf', 'Al-Rehab',
  'Swiss Arabian', 'Lacoste', 'Hugo Boss', 'Calvin Klein', 'Versace', 'Davidoff', 'Elizabeth Arden', 'Adidas', 'Playboy', 'Nivea Sun',
  'Huggies', 'Pampers', 'Molfix', 'Always', 'Kotex', 'Carefree', 'Listerine', 'Durex', 'Fa', 'Lady Speed Stick', 'Mennen', 'Speed Stick',
  'Brut', 'Arrid', 'Ballet', 'Venus', 'Skala', 'Inecto', 'Hollywood Beauty', 'Ampro', 'Eco Style', 'Ecostyler', 'Murray\'s', 'Sta-Sof-Fro',
  'Pink Oil', 'Aunt Jackie\'s', 'As I Am', 'Camille Rose', 'Kinky-Curly', 'Taliah Waajid', 'Dax', 'Black Seed', 'Carmex', 'Labello',
  'Blistex', 'EOS', 'Bic', 'Wilkinson Sword', 'Schick', 'Sebamed', 'Mustela', 'Bepanthen', 'Sudocrem', 'E45', 'Elizabeth Anne\'s',
];

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
const SET = new Set(COMMON_IN_NIGERIA_NAMES.map(norm));

/** True when a brand name is an everyday name in Nigeria. */
export const isCommonInNigeria = (brand) => SET.has(norm(brand));
